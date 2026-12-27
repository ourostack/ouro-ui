import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { stripVTControlCharacters } from "node:util";

const SLOW = "Error: infrastructure: runner too slow to judge";

/** The lines Playwright adds to that verdict: the matcher, its two values, the source with its pointer, and the stack. */
const DETAIL = /^(?: {5}| {4}(?:expect\(received\)\.|Expected: |Received: |> +\d+ \|))/;

/** Whether one failure's lines, from Playwright's list of failures, hold the "runner too slow" verdict and no other error. */
function onlySlowVerdict(lines) {
  const end = lines.findIndex((line) => /^ {4}(?:attachment #\d+: |Error Context: )/.test(line));
  const [first = "", ...rest] = lines.slice(0, end === -1 ? undefined : end).filter((line) => line.trim() !== "");
  return first.startsWith(`    ${SLOW}`) && rest.every((line) => DETAIL.test(line));
}

/**
 * Whether every failed test in a Playwright list log is the harness's own "runner too slow" verdict, which says nothing
 * about the code. Each test marked ✘ must have its own entry in the list of failures Playwright prints at the end, holding
 * that verdict and no other error, and the closing count must agree. A log that leaves a failure unexplained is not one.
 */
export function onlyStarvedRunner(log) {
  const lines = stripVTControlCharacters(log).split(/\r?\n/);
  const marked = lines.flatMap((line) => line.match(/^ {2}✘ +\d+ (.+) \([^()]+\)$/)?.[1] ?? []);
  const closing = lines.findLastIndex((line) => /^ {2}\d+ failed$/.test(line));
  const starts = lines.flatMap((line, index) => (index < closing && /^ {2}\d+\) /.test(line) ? [index] : []));
  if (starts.length === 0 || marked.length !== starts.length || Number.parseInt(lines[closing], 10) !== starts.length) return false;
  if (lines.slice(closing).some((line) => /^ {2}\d+ (?:interrupted$|flaky$|errors? (?:was|were) not a part of any test)/.test(line))) return false;

  const unexplained = new Set(marked);
  return starts.every((start, index) => {
    // An entry's heading is its test's title, then the step that failed when one did, then a rule.
    const heading = lines[start].replace(/^ {2}\d+\) /, "").replace(/ ─*$/, "");
    const title = [...unexplained].find((name) => heading === name || heading.startsWith(`${name} › `));
    return title !== undefined && unexplained.delete(title) && onlySlowVerdict(lines.slice(start + 1, starts[index + 1] ?? closing));
  });
}

/** Runs the command; when only starved-runner verdicts failed, runs it once more, and a real miss fails the second run as it would the first. */
export function run(command, args, spawn = spawnSync) {
  const once = () => {
    const result = spawn(command, args, { encoding: "utf8", maxBuffer: 1 << 28 });
    process.stdout.write(result.stdout ?? "");
    process.stderr.write(result.stderr ?? "");
    return result;
  };
  const first = once();
  if (first.status === 0 || !onlyStarvedRunner(first.stdout ?? "")) return first.status ?? 1;
  console.log("latency-retry: only the runner-too-slow verdict failed; measuring once more");
  return once().status ?? 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exit(run(process.argv[2], process.argv.slice(3)));
