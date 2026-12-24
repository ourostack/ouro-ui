// npm and npx as the registry stood a day ago (npm's `before`), at a moment the registry was whole (#5129). A family that
// publishes over a few minutes and pins its own packages exactly (typescript-eslint, Babel) leaves a window in which a parent is
// out and the exact version it names is not yet: a cutoff inside that window picks the parent and cannot find the child
// ("No matching version found for <name>@<version> with a date before <cutoff>"), because npm filters each package by date and
// never backtracks. So on that error, and only on it, the cutoff steps back an hour, past the window, and the command runs
// again: a resolution error writes nothing first. With npm_config_prefer_offline npm trusts a cached version list of any age, so a
// version newer than the cache looks unpublished too: the command first runs again at the same cutoff, asking the registry. At most 6 steps, each logged with the package that forced it; any other
// failure is the command's own. The stepped cutoff is kept in OURO_NPM_BEFORE_FILE when set, so the run's later commands start
// from it and resolve against one cutoff.
//
//   node scripts/npm-cutoff.mjs <npm|npx> <args>...   what scripts/npm-cutoff/npm and npx run, first on the PATH
import { spawn } from "node:child_process";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const MAX_STEPS = 6;
const HOUR_MS = 60 * 60 * 1000;
const unpublished = /No matching version found for (\S+) with a date before /;
// When a family publishes a peer across the cutoff (e.g. @storybook/react-vite before storybook, #5220),
// npm reports ERESOLVE with `Found: <pkg>@undefined` and `peer <pkg>@"<range>"`.
const missingPeer = /Found:\s+(\S+)@undefined[\s\S]*?Could not resolve dependency:\s*(?:npm (?:error|ERR!)\s+)?peer\s+(\S+)@"([^"]+)"/;

/** The package a resolution could not find at the cutoff, when that is why it failed: `<name>@<version>`. */
export function tooNew(output) {
  const direct = unpublished.exec(output)?.[1];
  if (direct) return direct;
  const peer = missingPeer.exec(output);
  if (peer && peer[1] === peer[2]) return `${peer[2]}@${peer[3]}`;
  return undefined;
}

/** The cutoff an hour before `before`, as npm writes a date. */
export const stepBack = (before) => new Date(new Date(before).getTime() - HOUR_MS).toISOString().replace(/\.\d{3}Z$/, "Z");

/** The cutoff to start from: the run's stepped one when it is earlier than the environment's. */
export function startingCutoff(env, file) {
  const own = env.npm_config_before;
  const kept = file && existsSync(file) ? readFileSync(file, "utf8").trim() : "";
  if (!kept) return own;
  if (!own) return kept;
  return new Date(kept) < new Date(own) ? kept : own;
}

/**
 * Runs `run(before, online)` (a promise of `{ status, output }`), stepping the cutoff back an hour while it fails only because a package
 * was published after it, at most MAX_STEPS times; with `cached`, it first asks the registry at the same cutoff. `log` names each step. Returns the last status and the cutoff it ran at.
 */
export async function withCutoff(before, run, log = console.error, cached = false) {
  let cutoff = before;
  let online = false;
  for (let step = 0; ; step++) {
    let { status, output } = await run(cutoff, online);
    if (cached && !online && status !== 0 && cutoff && tooNew(output)) {
      online = true;
      log(`::notice title=npm cutoff::${tooNew(output)} is not in the cached version lists: npm asks the registry.`);
      ({ status, output } = await run(cutoff, online));
    }
    const missing = status === 0 || !cutoff ? undefined : tooNew(output);
    if (!missing) return { status, before: cutoff };
    if (step === MAX_STEPS) {
      log(`::error title=npm cutoff::${missing} was published after ${cutoff}, still, after ${MAX_STEPS} steps back an hour each (#5129).`);
      return { status, before: cutoff };
    }
    const earlier = stepBack(cutoff);
    log(`::notice title=npm cutoff::${missing} was published after the cutoff ${cutoff}, while a package that names it was out before it: npm resolves again as of ${earlier} (#5129).`);
    cutoff = earlier;
  }
}

/**
 * The real `name`: the first on the PATH after this script's own shims, however the PATH spells their folder. An npm ahead of
 * them is one that ran them (install-test.sh's serial npm runs the npm it found first, a shim), so taking it would loop.
 */
function realBinary(name, shims) {
  const own = realpathSync(shims);
  const folders = (process.env.PATH ?? "").split(delimiter).filter(Boolean);
  const at = folders.findIndex((folder) => existsSync(folder) && realpathSync(folder) === own);
  for (const folder of folders.slice(at + 1)) {
    const candidate = join(folder, name);
    if (existsSync(candidate) && dirname(realpathSync(candidate)) !== own) return candidate;
  }
  throw new Error(`no ${name} on the PATH after ${shims}`);
}

/** Runs the real binary with `before` as npm's cutoff, checking cached version lists with the registry when `online`, passing its output through and keeping the last of it. */
function runOnce(binary, args, before, online) {
  return new Promise((done) => {
    const env = { ...process.env, ...(before ? { npm_config_before: before } : {}), ...(online ? { npm_config_prefer_offline: "false", npm_config_prefer_online: "true" } : {}) };
    const child = spawn(binary, args, { stdio: ["inherit", "pipe", "pipe"], env });
    let output = "";
    const keep = (chunk) => (output = (output + chunk).slice(-65_536));
    child.stdout.on("data", (chunk) => (process.stdout.write(chunk), keep(chunk)));
    child.stderr.on("data", (chunk) => (process.stderr.write(chunk), keep(chunk)));
    child.on("close", (code, signal) => done({ status: code ?? (signal ? 1 : 0), output }));
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [name, ...args] = process.argv.slice(2);
  const shims = join(dirname(fileURLToPath(import.meta.url)), "npm-cutoff");
  const file = process.env.OURO_NPM_BEFORE_FILE;
  const binary = realBinary(name, shims);
  const { status, before } = await withCutoff(startingCutoff(process.env, file), (cutoff, online) => runOnce(binary, args, cutoff, online), console.error, process.env.npm_config_prefer_offline === "true");
  if (file && before && before !== process.env.npm_config_before) writeFileSync(file, `${before}\n`);
  process.exit(status);
}
