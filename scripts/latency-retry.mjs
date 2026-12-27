import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { stripVTControlCharacters } from "node:util";

const SLOW = /^ {4}Error: infrastructure: runner too slow to judge/;

/** Both verdicts site/e2e/latency.ts gives of a runner rather than of the page: steadily too slow, or loaded on every read of its probe. */
const UNJUDGED = /^ {4}Error: (?:infrastructure: runner too slow to judge|.+?: runner too loaded to judge: probe )/;

/** The lines Playwright adds to that verdict: the matcher, its two values, the source with its pointer, and the stack. */
const DETAIL = /^(?: {5}| {4}(?:expect\(received\)\.|Expected: |Received: |> +\d+ \|))/;

/** The verdict one failure's lines hold, from Playwright's list of failures, when they hold it and no other error. */
function onlyVerdict(lines, verdict) {
  const end = lines.findIndex((line) => /^ {4}(?:attachment #\d+: |Error Context: )/.test(line));
  const [first = "", ...rest] = lines.slice(0, end === -1 ? undefined : end).filter((line) => line.trim() !== "");
  return verdict.test(first) && rest.every((line) => DETAIL.test(line)) ? first.trim().replace(/^Error: /, "") : undefined;
}

/**
 * The verdict of each failed test in a Playwright list log, when every one is the harness's own verdict of its runner,
 * which says nothing about the code; none when any is not. Each test marked ✘ must have its own entry in the list of failures Playwright prints at the end, holding
 * that verdict and no other error, and the closing count must agree. A log that leaves a failure unexplained is not one.
 */
function verdicts(log, verdict) {
  const lines = stripVTControlCharacters(log).split(/\r?\n/);
  const marked = lines.flatMap((line) => line.match(/^ {2}✘ +\d+ (.+) \([^()]+\)$/)?.[1] ?? []);
  const closing = lines.findLastIndex((line) => /^ {2}\d+ failed$/.test(line));
  const starts = lines.flatMap((line, index) => (index < closing && /^ {2}\d+\) /.test(line) ? [index] : []));
  if (starts.length === 0 || marked.length !== starts.length || Number.parseInt(lines[closing], 10) !== starts.length) return [];
  if (lines.slice(closing).some((line) => /^ {2}\d+ (?:interrupted$|flaky$|errors? (?:was|were) not a part of any test)/.test(line))) return [];

  const unexplained = new Set(marked);
  const found = starts.map((start, index) => {
    // An entry's heading is its test's title, then the step that failed when one did, then a rule.
    const heading = lines[start].replace(/^ {2}\d+\) /, "").replace(/ ─*$/, "");
    const title = [...unexplained].find((name) => heading === name || heading.startsWith(`${name} › `));
    return title !== undefined && unexplained.delete(title) ? onlyVerdict(lines.slice(start + 1, starts[index + 1] ?? closing), verdict) : undefined;
  });
  return found.includes(undefined) ? [] : found;
}

/** Whether every failed test in a Playwright list log is the "runner too slow" verdict, which this runner measures once more itself. */
export const onlyStarvedRunner = (log) => verdicts(log, SLOW).length > 0;

/**
 * What a shard says last when all that failed it was its runner, too slow or too loaded to judge a control (#6980), or
 * undefined. scripts/quarantine.mjs reads this line and runs the job once more on another runner; the shard still fails.
 */
export function unjudgedLine(log) {
  const found = verdicts(log, UNJUDGED);
  return found.length === 0 ? undefined : `Latency could not judge every control: ${found.join(" | ")}. Run this job again on another runner.`;
}

/**
 * Runs the command; when only starved-runner verdicts failed, runs it once more, and a real miss fails the second run as
 * it would the first. When only its runner failed the last run, says so in one line.
 */
export function run(command, args, spawn = spawnSync) {
  const once = () => {
    const result = spawn(command, args, { encoding: "utf8", maxBuffer: 1 << 28 });
    process.stdout.write(result.stdout ?? "");
    process.stderr.write(result.stderr ?? "");
    return result;
  };
  let last = once();
  if (last.status !== 0 && onlyStarvedRunner(last.stdout ?? "")) {
    console.log("latency-retry: only the runner-too-slow verdict failed; measuring once more");
    last = once();
  }
  const unjudged = last.status === 0 ? undefined : unjudgedLine(last.stdout ?? "");
  if (unjudged !== undefined) console.log(`::error::${unjudged.replaceAll("%", "%25")}`);
  return last.status ?? 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) process.exit(run(process.argv[2], process.argv.slice(3)));
