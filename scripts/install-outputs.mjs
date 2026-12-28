// The checksums of the files `pnpm install` writes and git ignores, for each commit on main, published on the
// `install-outputs` branch by .github/workflows/install-outputs.yml. Main commits no such list, because two queued pull
// requests that change a generated file would conflict in it (scripts/generated-files.mjs, #7356). Housesitter reads the
// lists to tell a finished worktree's generated files from unsaved work, so a list names only what a clean install wrote.
//
//   node scripts/install-outputs.mjs list [folder]          the list for an installed checkout
//   node scripts/install-outputs.mjs build <out> [options]  install each unlisted commit on main afresh and write its list
//       --days 14    how far back to look
//       --limit 40   how many commits to list at most, newest first
//       --minutes 40 when to stop starting installs, so the lists made so far are still published
//   node scripts/install-outputs.mjs publish <out> <bundle> commit the lists in <out> to the branch, each with the signed proof
//                                                           that this workflow on main made it: <bundle>, whose subjects name them
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

export const branch = "install-outputs";
const remoteBranch = `refs/remotes/origin/${branch}`;

/** Where the branch keeps `sha`'s list. */
export const listPath = (sha) => `${sha.slice(0, 2)}/${sha}.sha256`;

/** Where the branch keeps the proof that the workflow made `sha`'s list. */
export const proofPath = (sha) => `${sha.slice(0, 2)}/${sha}.sigstore.json`;

const git = (cwd, args, options = {}) => execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, ...options });

/** The list for `root`, a checkout whose only ignored files are the ones its install wrote: `<sha256>  <path>` lines in byte order. */
export function checksums(root) {
  const paths = git(root, ["ls-files", "-z", "--others", "--ignored", "--exclude-standard"])
    .split("\0")
    .filter((path) => path && !path.split("/").includes("node_modules"));
  const lines = paths.map((path) => {
    if (/[\n\\]/.test(path)) throw new Error(`${JSON.stringify(path)} can't be listed: a path has no newline or backslash.`);
    if (!lstatSync(join(root, path)).isFile()) throw new Error(`${path} can't be listed: it isn't a regular file.`);
    return { path, line: `${createHash("sha256").update(readFileSync(join(root, path))).digest("hex")}  ${path}\n` };
  });
  return lines
    .sort((a, b) => Buffer.compare(Buffer.from(a.path), Buffer.from(b.path)))
    .map(({ line }) => line)
    .join("");
}

/** The commits on main's first-parent history in the last `days` days that the branch has no list for, newest first. */
export function unlisted(root, { days, limit }) {
  const published = git(root, ["for-each-ref", remoteBranch]).trim() !== "";
  const listed = new Set(published ? git(root, ["ls-tree", "-r", "-z", "--name-only", remoteBranch]).split("\0") : []);
  return git(root, ["log", "--first-parent", `--since=${days} days ago`, "--format=%H", "refs/remotes/origin/main"])
    .split("\n")
    .filter((sha) => sha && !listed.has(listPath(sha)))
    .slice(0, limit);
}

/** `sha`'s list, from a clean checkout and install of it in a folder of its own, or null when its install fails twice. */
function installAndList(root, sha) {
  const dir = join(mkdtempSync(join(tmpdir(), "install-outputs-")), "checkout");
  git(root, ["worktree", "add", "--quiet", "--detach", dir, sha]);
  try {
    // The registry's feed answers some installs with HTTP 429 (#1914).
    for (let attempt = 1; attempt <= 2; attempt++) {
      if (spawnSync("pnpm", ["i", "--frozen-lockfile"], { cwd: dir, stdio: "inherit" }).status === 0) return checksums(dir);
    }
    return null;
  } finally {
    git(root, ["worktree", "remove", "--force", dir]);
  }
}

/** Writes the missing lists under `out`. Fails when main's newest commit still has none, so a broken install is seen. */
export function build(root, out, { minutes = Infinity, ...options }, list = installAndList, now = Date.now) {
  const stop = now() + minutes * 60_000;
  const todo = unlisted(root, options);
  const tip = git(root, ["rev-parse", "refs/remotes/origin/main"]).trim();
  mkdirSync(out, { recursive: true });
  let written = 0;
  for (const sha of todo) {
    if (now() >= stop) {
      console.log(`Stopped after ${minutes} minutes. The next run lists the rest.`);
      break;
    }
    let text = null;
    let why = "it did not install or wrote no files";
    try {
      text = list(root, sha);
    } catch (error) {
      why = error.message.split("\n")[0];
    }
    if (!text) {
      console.log(`::warning title=No install list::${sha} has no list, so its worktrees are kept: ${why}`);
      if (sha === tip) process.exitCode = 1;
      continue;
    }
    writeFileSync(join(out, `${sha}.sha256`), text);
    written++;
  }
  console.log(`Wrote ${written} of ${todo.length} missing lists.`);
}

const ghApi = (path, body, method = "POST") => {
  const args = body ? ["api", "-X", method, path, "--input", "-"] : ["api", path];
  return JSON.parse(execFileSync("gh", args, { input: body && JSON.stringify(body), encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }));
};

/** Adds the lists in `out`, and `bundle`, which proves who made them, to the branch as one commit, through GitHub's API so that GitHub signs it. */
export function publish(out, bundle, repo, api = ghApi) {
  const names = readdirSync(out).filter((name) => /^[0-9a-f]{40}\.sha256$/.test(name)).sort();
  if (names.length === 0) {
    console.log("There is no new list to publish.");
    return;
  }
  const proof = readFileSync(bundle, "utf8");
  const { subject } = JSON.parse(Buffer.from(JSON.parse(proof).dsseEnvelope.payload, "base64").toString());
  const lists = names.map((name) => ({ name, content: readFileSync(join(out, name), "utf8") }));
  for (const { name, content } of lists) {
    const digest = createHash("sha256").update(content).digest("hex");
    if (!subject.some((one) => one.name === name && one.digest.sha256 === digest)) throw new Error(`The proof does not cover ${name}, so nothing is published.`);
  }
  // matching-refs answers with an empty list, not a 404, when the branch does not exist yet.
  const ref = api(`repos/${repo}/git/matching-refs/heads/${branch}`).find((found) => found.ref === `refs/heads/${branch}`);
  const parent = ref?.object.sha;
  const { sha: proofSha } = api(`repos/${repo}/git/blobs`, { content: proof, encoding: "utf-8" });
  const file = { mode: "100644", type: "blob" };
  const tree = lists.flatMap(({ name, content }) => [
    { path: listPath(name.slice(0, 40)), ...file, content },
    { path: proofPath(name.slice(0, 40)), ...file, sha: proofSha },
  ]);
  const base = parent && api(`repos/${repo}/git/commits/${parent}`).tree.sha;
  const { sha: treeSha } = api(`repos/${repo}/git/trees`, { tree, ...(base && { base_tree: base }) });
  const message = `List what pnpm install writes at ${names.length === 1 ? names[0].slice(0, 9) : `${names.length} commits`}`;
  const { sha } = api(`repos/${repo}/git/commits`, { message, tree: treeSha, parents: parent ? [parent] : [] });
  if (parent) api(`repos/${repo}/git/refs/heads/${branch}`, { sha, force: false }, "PATCH");
  else api(`repos/${repo}/git/refs`, { ref: `refs/heads/${branch}`, sha });
  console.log(`Published ${names.length} lists to ${branch} at ${sha}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { days: { type: "string", default: "14" }, limit: { type: "string", default: "40" }, minutes: { type: "string", default: "40" } } });
  const [command, folder, bundle] = positionals;
  const [days, limit, minutes] = [Number(values.days), Number(values.limit), Number(values.minutes)];
  if (command === "list") process.stdout.write(checksums(resolve(folder ?? ".")));
  else if (command === "build" && folder && days > 0 && limit > 0 && minutes > 0) build(resolve("."), resolve(folder), { days, limit, minutes });
  else if (command === "publish" && folder && bundle && process.env.GITHUB_REPOSITORY) publish(resolve(folder), resolve(bundle), process.env.GITHUB_REPOSITORY);
  else {
    process.stderr.write("Use: node scripts/install-outputs.mjs list [folder] | build <out> [--days n] [--limit n] [--minutes n] | publish <out> <bundle> (with GITHUB_REPOSITORY set)\n");
    process.exitCode = 2;
  }
}
