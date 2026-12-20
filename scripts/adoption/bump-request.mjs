// What the hourly ledger run asks for in its "Products are more than a day behind Ouro UI" issue: the products to bump, and
// separately the one product the team deliberately holds. The ledger itself is never changed; this only reads it.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const OPT_OUT_FILE = ".github/ouro-current.json";

/**
 * The only hold: m365crawl was put in maintenance mode (commit 55b8fb1f9f in ourostack/m365crawl), so Ouro Current leaves its
 * vendored lock file alone. It counts only while that repository's own opt-out file still excludes this exact file; any other
 * product, file or source stays a request to bump.
 */
export const HOLDS = [{ id: "m365crawl", repo: "ourostack/m365crawl", file: "upstream-sources.lock.json", source: "ourostack-ouro-ui-ax" }];

const describe = (item) => `${item.name} (${item.late} of ${item.behind} releases)`;

/**
 * Reads a repository's opt-out file with `gh`. `absent` is a 404 (there is no such file); `error` is anything else, including
 * a body that isn't a JSON object with an `ignore` list, so a failed read is never mistaken for a missing file.
 */
export function readOptOut(repo, run = (args) => execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] })) {
  let raw;
  try {
    raw = run(["api", "-H", "Accept: application/vnd.github.raw", `repos/${repo}/contents/${OPT_OUT_FILE}`]);
  } catch (error) {
    const text = `${error.stderr ?? ""}${error.message ?? ""}`;
    return /\(HTTP 404\)|HTTP 404\b/.test(text) ? { status: "absent" } : { status: "error", message: text.trim().split("\n")[0] };
  }
  try {
    const ignore = JSON.parse(raw)?.ignore;
    if (!Array.isArray(ignore) || !ignore.every((path) => typeof path === "string")) return { status: "error", message: `${OPT_OUT_FILE} needs an ignore list of string paths` };
    return { status: "ok", ignore };
  } catch {
    return { status: "error", message: `${OPT_OUT_FILE} is not valid JSON` };
  }
}

/**
 * Splits the ledger's late products into those to bump and those held. `held` needs: the product is a known hold, every one of
 * its late pins is the held lock file (by config and by the ledger's own source link), and `readOpt` still shows that exact
 * file excluded. Anything else is actionable; a failed or absent read adds a line to `diagnostics` saying which.
 */
export function bumpRequest(ledger, config, readOpt = readOptOut) {
  const actionable = [];
  const held = [];
  const diagnostics = [];
  const reads = new Map();
  for (const item of ledger.summary?.late ?? []) {
    const hold = HOLDS.find((candidate) => candidate.id === item.id);
    const surface = (ledger.surfaces ?? []).find((candidate) => candidate.id === item.id);
    const configured = (config.surfaces ?? []).find((candidate) => candidate.id === item.id);
    const pins = Array.isArray(surface?.cells?.pins?.value) ? surface.cells.pins.value : [];
    const heldLock = (pin) => {
      const pinConfig = (configured?.pins ?? []).find((candidate) => candidate.label === pin.label);
      return pinConfig?.from === "lock" && pinConfig.file === hold.file && pinConfig.source === hold.source && pin.source === `https://github.com/${hold.repo}/blob/HEAD/${hold.file}`;
    };
    const latePins = pins.filter((pin) => pin.late > 0);
    if (!hold || configured?.repo !== hold.repo || latePins.length === 0 || !latePins.every(heldLock)) {
      actionable.push(item);
      continue;
    }
    if (!reads.has(hold.repo)) reads.set(hold.repo, readOpt(hold.repo));
    const read = reads.get(hold.repo);
    if (read.status === "ok" && read.ignore.includes(hold.file)) held.push(item);
    else {
      actionable.push(item);
      diagnostics.push(
        read.status === "ok"
          ? `${hold.repo} no longer excludes ${hold.file} in ${OPT_OUT_FILE}, so ${item.name} is asked to bump.`
          : read.status === "absent"
            ? `${hold.repo} has no ${OPT_OUT_FILE}, so ${item.name} is asked to bump.`
            : `Could not read ${OPT_OUT_FILE} in ${hold.repo} (${read.message}), so ${item.name} is asked to bump.`,
      );
    }
  }
  return { actionable: actionable.map(describe).join(", "), held: held.map(describe).join(", "), diagnostics };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const ledger = JSON.parse(readFileSync(process.argv[2], "utf8"));
  const config = JSON.parse(readFileSync(resolve(here, "ledger.config.json"), "utf8"));
  console.log(JSON.stringify(bumpRequest(ledger, config)));
}
