// Runs the script tests, the longest first (scripts/shard-timings.json), with a temp folder of their own, which is removed
// after the run whatever happens, so no script test, nor anything it imports or starts, can leave
// copies in the system's temp folder. What was left in it is reported as a warning, so the test that
// left it can be fixed; the run's result is the tests' own. OURO_STRICT_TMPDIR=1 fails the run on it
// instead, to hunt a leak locally.
//
// With no test file among the arguments, every script test runs (scriptTestFiles). Give an option's
// value with `=` (`--test-reporter=spec`): a value in its own argument would count as a test file.
// With an option that scripts/run-tests-in-order.mjs doesn't take, `node --test` runs them, by name.
//
//   node scripts/run-script-tests.mjs [node --test options] [<test files>]
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { scriptTestFiles } from "./script-tests.mjs";
import { readTimings } from "./shard.mjs";

/**
 * What the tools under test leave in a temp folder of their own accord, which this removes with the
 * folder: Node's compile cache, and the folders Chromium leaves on Linux for each browser launched.
 */
export const toolLeftovers = (name) => name === "node-compile-cache" || name.startsWith(".org.chromium.Chromium.");

/** The arguments for `node --test`: the ones given, plus every script test when none names a file. */
export const withScriptTests = (args) => (args.some((arg) => !arg.startsWith("-")) ? args : [...args, ...scriptTestFiles()]);

/** `files` with the longest first, so none is left running alone at the end. One with no recorded time may be long, so it goes before them. */
export const longestFirst = (files, timings) => {
  const time = (file) => timings[file] ?? Number.MAX_VALUE;
  return [...files].sort((a, b) => time(b) - time(a));
};

const inOrder = join(dirname(fileURLToPath(import.meta.url)), "run-tests-in-order.mjs");

/** Node's arguments for a run of `args` (withScriptTests). */
function nodeArguments(args, timings) {
  const options = args.filter((arg) => arg.startsWith("-"));
  if (!options.every((option) => /^--test-(?:concurrency|reporter|reporter-destination)=/.test(option))) return ["--test", ...args];
  return [inOrder, ...options, ...longestFirst(args.filter((arg) => !arg.startsWith("-")), timings)];
}

/**
 * Runs the script tests `args` name with TMPDIR set to a new folder, and returns its exit status; with
 * `strict` (OURO_STRICT_TMPDIR=1), 1 when it left anything in that folder.
 */
export function runScriptTests(args, { log = console.error, strict = process.env["OURO_STRICT_TMPDIR"] === "1", timings = readTimings("scripts") } = {}) {
  const temp = mkdtempSync(join(tmpdir(), "ouro-script-tests-"));
  try {
    const env = { ...process.env, TMPDIR: temp, TMP: temp, TEMP: temp };
    // This run is its own test runner, even when a test starts it.
    delete env["NODE_TEST_CONTEXT"];
    const result = spawnSync(process.execPath, nodeArguments(withScriptTests(args), timings), { stdio: "inherit", env });
    const left = readdirSync(temp).filter((name) => !toolLeftovers(name));
    if (left.length > 0) {
      log(`::warning::The script tests left ${left.length} item(s) in their temp folder, removed with it: ${left.join(", ")}. Make each in its test with scratchDir (scripts/scratch.mjs), which removes it.`);
      if (strict) return 1;
    }
    return result.status ?? 1;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = runScriptTests(process.argv.slice(2));
