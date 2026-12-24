import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { isSeq, parse, parseDocument } from "yaml";
import { withRetry } from "./raw-fetch-retry.mjs";

const week = 7 * 24 * 60;
const exact = /^((?:@[\w.-]+\/)?[\w.-]+)@(\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?)$/;
const reference = /^https:\/\/github\.com\/(?:[\w.-]+\/[\w.-]+\/pull\/\d+|(?:[\w.-]+\/[\w.-]+\/security\/)?advisories\/GHSA-[\w-]+)$/;

function packages(lock) {
  const entries = parse(lock)?.packages;
  if (!entries || typeof entries !== "object" || Array.isArray(entries)) throw new Error("Expected a packages map in pnpm-lock.yaml.");
  return new Set(Object.keys(entries));
}

function exceptions(workspace, locked) {
  const doc = parseDocument(workspace);
  if (doc.errors.length) throw doc.errors[0];
  if (doc.get("minimumReleaseAge") !== week) throw new Error(`Set minimumReleaseAge: ${week} in pnpm-workspace.yaml.`);
  const list = doc.get("minimumReleaseAgeExclude");
  const allowed = new Set();
  if (list === undefined) return allowed;
  if (!isSeq(list)) throw new Error("minimumReleaseAgeExclude must be a list of exact package versions.");
  for (const item of list.items) {
    const id = item?.value;
    if (!locked.has(id) || !exact.test(id) || !reference.test(item.comment?.trim() ?? "")) {
      throw new Error(`minimumReleaseAgeExclude: name an exact locked package@version and link the security advisory or pull request in a trailing comment (${id}).`);
    }
    allowed.add(id);
  }
  return allowed;
}

// A frozen install can use an existing resolution without consulting its publication date.
export async function checkLockAge({ before, after, workspace, now = Date.now(), fetch = globalThis.fetch }) {
  const previous = packages(before);
  const current = packages(after);
  const allowed = exceptions(workspace, current);
  const request = withRetry(fetch, { hosts: ["registry.npmjs.org"], timeoutMs: 15_000, log: console.warn });
  const times = new Map();
  const problems = [];
  for (const id of current) {
    if (previous.has(id) || allowed.has(id)) continue;
    const match = exact.exec(id);
    if (!match) throw new Error(`Cannot verify the npm release date of ${id}.`);
    const [, name, version] = match;
    if (!times.has(name)) {
      const response = await request(`https://registry.npmjs.org/${name.replace("/", "%2f")}`);
      if (!response.ok) throw new Error(`Cannot verify ${id}: npm returned HTTP ${response.status}.`);
      times.set(name, (await response.json()).time);
    }
    const stamp = times.get(name)?.[version];
    const published = typeof stamp === "string" ? Date.parse(stamp) : NaN;
    if (!Number.isFinite(published)) throw new Error(`Cannot verify ${id}: npm did not return its publication date.`);
    const eligible = published + week * 60_000;
    if (eligible > now) problems.push(`${id} is too new until ${new Date(eligible).toISOString()}.`);
  }
  if (problems.length) throw new Error([...problems, "Use an older version or document an exact security exception in pnpm-workspace.yaml."].join("\n"));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const base = process.argv[2];
  if (!base) throw new Error("Usage: node scripts/lockfile-age.mjs <base commit>");
  await checkLockAge({
    before: execFileSync("git", ["show", `${base}:pnpm-lock.yaml`], { encoding: "utf8" }),
    after: readFileSync("pnpm-lock.yaml", "utf8"),
    workspace: readFileSync("pnpm-workspace.yaml", "utf8"),
  });
}
