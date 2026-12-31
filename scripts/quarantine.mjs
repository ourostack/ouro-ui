// The quarantine: tests known to fail now and then (.github/quarantine.json), each with the open
// issue that tracks it, an owner and an expiry. Release and its rehearsal, CI's own run (push, a
// pull request and the merge queue alike, through .github/workflows/quarantine-retry.yml), and
// nothing else, retry a run's failed jobs once when every check they judge failed only because of
// quarantined, unexpired tests: each failed job either failed in one step only, a test step, whose
// Vitest or Playwright run names only listed tests (and the failed count it reports is exactly
// those), or is a gate (ci, install (variant, preset)) whose failing step only read the result of
// such jobs, none of them skipped, or is a job skipped because a job it needs failed so. Any other
// failure, a listed test without an open issue, an entry whose expiry has passed, a run already
// attempted more than once, or a second failure, is not retried, so the run still stops on it. Each
// retry is written to the step summary and the log, and commented on the entry's issue, once its
// rerun has started; Release repeats its rehearsal's retries in its own summary. An entry whose
// issue is closed is stale: a warning asks to remove it. An entry whose expiry has passed is also
// warned about and is treated as if it were not quarantined, so the test's own failure still stops
// the run, because the 24 hour deadline that quarantined it has not been kept.
//
// `retry` also runs once more a job that failed for its runner alone: an image that could not be
// pulled, a runner GitHub shut down, or an Ouro check or a latency shard whose runner was too slow
// to judge (#7199, #6980). None of them passes anything: the rerun has to pass, and `judge` forgives none.
//
// A retry through quarantine-retry.yml comes after CI's run has already completed, too late for
// the merge queue: GitHub drops a dropped merge group entry the moment a required check reports
// failure, and rerunning afterwards does not put it back. So ci.yml's own `ci` job also judges
// itself from inside the still-running job, before it reports anything, through `judge` below;
// explained the same way, but with no rerun and no comment, since the later retry (for push and for
// a pull request, where a dropped queue entry is not at stake) still runs too and must not record
// the same forgiven test twice.
//
//   node scripts/quarantine.mjs check
//       fails when an entry lacks its test (project, file, title), its issue URL, its owner or
//       its expiry (an ISO 8601 date-time)
//   node scripts/quarantine.mjs retry [--also <check>]... <run id>...
//       after scripts/required-ci.sh (or CI's own run) failed on these runs: starts the retry when
//       one is allowed, and otherwise says why not. Exits 0 either way, since not retrying a real
//       failure is the right answer (the caller judges the runs again); 1 only when the retry
//       itself breaks (a bad quarantine file, a rerun GitHub refused). Needs gh with GH_TOKEN and
//       GITHUB_REPOSITORY.
//   node scripts/quarantine.mjs plan [--also <check>]... <run id>...
//       says what retry would do for these runs, and does nothing
//   node scripts/quarantine.mjs judge <run id> <job id>...
//       from inside that same run (ci.yml's own `ci` job, once these ids, its own `needs`, have all
//       concluded): exits 0 when every one of them is explained by quarantined, open, unexpired
//       tests alone, warning of each test forgiven, 1 otherwise. Nothing is reran or commented.
//   node scripts/quarantine.mjs shard [<report>]
//       after a browser shard's Vitest run failed, from inside its own job: judges the run's own report
//       (scripts/quarantine-reporter.mts, .tmp/quarantine/report.json by default) and exits 0 when the
//       run failed only on tests quarantined under open issues and unexpired entries, warning of each
//       test forgiven, 1 otherwise. So a quarantined test fails no shard, which ci-fail-fast.mjs would
//       otherwise cancel the run for before the ci job could forgive it (#5678). Reads the issues with
//       fetch (GH_TOKEN when set), not gh, which Playwright's image lacks.
//   node scripts/quarantine.mjs stale
//       warns of each entry whose issue is closed (or cannot be read) or whose expiry has passed;
//       never fails
//   node scripts/quarantine.mjs rehearsed <run id>
//       repeats, in the log and the step summary, the retries a rehearsal run recorded
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { jobGraph } from "./ci-budget.mjs";
import { JOBS_PER_PAGE } from "./run-jobs.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
// OURO_QUARANTINE_FILE lets the tests hand it a list of their own.
export const quarantineFile = process.env.OURO_QUARANTINE_FILE ?? join(root, ".github/quarantine.json");

const issuePattern = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues\/\d+$/;

/** What is wrong with the quarantine's entries: each needs a project, a file, a title, an issue URL, an owner and an expiry. */
export function entryProblems(entries) {
  if (!Array.isArray(entries)) return ["the quarantine must be a JSON array of entries"];
  return entries.flatMap((entry, index) => {
    const label = `entry ${index + 1}${typeof entry?.title === "string" ? ` (${entry.title})` : ""}`;
    const problems = [];
    for (const key of ["project", "file", "title", "owner"]) {
      if (typeof entry?.[key] !== "string" || entry[key].trim() === "") problems.push(`${label} has no ${key}`);
    }
    if (typeof entry?.issue !== "string" || !issuePattern.test(entry.issue)) problems.push(`${label} has no issue URL (https://github.com/<owner>/<repo>/issues/<number>)`);
    if (typeof entry?.expiry !== "string" || Number.isNaN(Date.parse(entry.expiry))) problems.push(`${label} has no expiry (an ISO 8601 date-time)`);
    return problems;
  });
}

/** Whether an entry's expiry has passed. */
export const isExpired = (entry, now = new Date()) => new Date(entry.expiry).getTime() <= now.getTime();

/** The warning for an entry whose expiry has passed. */
export const expiredWarning = (entry) => `::warning title=Expired quarantine entry::${entry.expiry} has passed for ${entry.project} ${entry.file} > ${entry.title}. Remove the entry or renew its expiry.`;

/** The Vitest test a `FAIL` line names: `{ project, file, title }`, or undefined for a file-level failure. */
const failLine = /^\s*FAIL\s+(\S+) \((\w+)\)\s+(\S+\.[cm]?[jt]sx?) > (.+?)\s*$/;

// Playwright lists a failure twice: once in its run-through as "✘  N [project] › file:line:col ›
// describe › title (duration)", and once in its failure detail as "N) [project] › file:line:col ›
// describe › title". Both carry the same project, file and describe-chain title, so either matches.
const playwrightFailLine = /^\s*(?:[✘x]|\d+\))\s*\d*\s*\[(\S+)\]\s*›\s*(\S+\.spec\.[cm]?[jt]sx?):\d+:\d+\s*›\s*(.+?)\s*(?:\(\d[\d.,]*\s*m?s\))?\s*$/;

// eslint-disable-next-line no-control-regex -- strips the colours in a log, as escapes or as gh prints them (^[[31m)
const colours = /\x1b\[[0-9;]*m|\^\[\[[0-9;]*m/g;

/** A job log line's text, without the job and step columns of `gh run view --log` and the timestamp. */
const text = (line) =>
  line
    .replace(colours, "")
    .replace(/^[^\t]*\t[^\t]*\t/, "")
    .replace(/^\uFEFF?\d{4}-\d\d-\d\dT[\d:.]+Z ?/, "");

/**
 * The failed tests a job's log shows: `{ tests: [{ project, file, title }], failed, unexplained }`,
 * where `failed` adds up Vitest's "Tests  n failed" summaries and Playwright's own bare "n failed"
 * summary, and `unexplained` lists what fails without naming a test (a file that did not load, an
 * unhandled error).
 */
export function failedTests(log) {
  const tests = new Map();
  const unexplained = [];
  let failed = 0;
  for (const line of log.split("\n").map(text)) {
    const match = failLine.exec(line);
    const pw = match ? undefined : playwrightFailLine.exec(line);
    if (match) tests.set(`${match[1]}\t${match[3]}\t${match[4]}`, { project: match[1], file: match[3], title: match[4] });
    else if (pw) tests.set(`${pw[1]}\t${pw[2]}\t${pw[3]}`, { project: pw[1], file: pw[2], title: pw[3] });
    else if (/^\s*FAIL\s/.test(line)) unexplained.push(line.trim());
    const summary = /^\s*Tests\s+(\d+) failed\b/.exec(line);
    if (summary) failed += Number(summary[1]);
    const pwSummary = /^\s*(\d+) failed\s*$/.exec(line);
    if (pwSummary) failed += Number(pwSummary[1]);
    if (/^\s*Errors\s+\d+ errors?\b/.test(line)) unexplained.push(line.trim());
  }
  return { tests: [...tests.values()], failed, unexplained };
}

// A page the watchdog found unresponsive, and the tests its "no test finished" line says were running.
const hangLine = /a page did not answer at the warn check, so failing now/;
const inFlightLine = /Vitest has had no test finish for .*? In flight: /;
const inFlightTest = /(\S+) \((\w+)\) (\S+\.[cm]?[jt]sx?) > .+? \(running [^)]*\)/g;

/**
 * The tests a job's log says were in flight when the hang watchdog failed it, `[{ project, file,
 * title }]` (title is the whole in-flight description), or undefined when the watchdog did not fire.
 * An in-flight list that is not only tests, or no list at all, gives `[]`.
 */
export function hungTests(log) {
  const lines = log.split("\n").map(text);
  if (!lines.some((line) => hangLine.test(line))) return undefined;
  const flight = lines.filter((line) => inFlightLine.test(line)).at(-1);
  if (!flight) return [];
  const segment = flight.split(/In flight: /)[1].split(/\. Not started: /)[0];
  const tests = [...segment.matchAll(inFlightTest)].map((match) => ({ project: match[1], file: match[3], title: match[0] }));
  return segment.replace(inFlightTest, "").replace(/[;,.\s]/g, "") === "" ? tests : [];
}

/**
 * Whether a quarantine entry names this test (a title of "*" names every test in its file): the same project and title, and the same file, or
 * the copy an installed app runs (registry/ouro/<path> installs to src/<path>).
 */
export function names(entry, test) {
  if (entry.project !== test.project || (entry.title !== "*" && entry.title !== test.title)) return false;
  if (entry.file === test.file) return true;
  return entry.file.startsWith("registry/ouro/") && test.file === `src/${entry.file.slice("registry/ouro/".length)}`;
}

/**
 * Judges a Vitest run's own failures from its report (scripts/quarantine-reporter.mts), with each entry marked `open` and `expired`:
 * explained when every failed test is named by an entry whose issue is open and whose expiry has not passed, and nothing else
 * failed: no report (the run ended before Vitest reported), a run that did not end in failed tests, or a failure no test names.
 * `forgiven` lists each test with its entry; `problems` says why it is not explained.
 */
export function judgeShard({ report, entries }) {
  if (!report) return { explained: false, forgiven: [], problems: ["the run left no report, so it ended before Vitest reported"] };
  const problems = [...report.unexplained];
  if (report.reason !== "failed") problems.push(`the run ended ${report.reason}, not on failed tests`);
  const forgiven = [];
  for (const test of report.failed) {
    const named = entries.filter((entry) => names(entry, test));
    const live = named.find((entry) => entry.open && !entry.expired);
    const label = `${test.project} ${test.file} > ${test.title}`;
    if (live) forgiven.push({ test, entry: live });
    else if (named.length === 0) problems.push(`${label} failed and is not quarantined`);
    else problems.push(`${label} failed, quarantined under ${named.map((entry) => `${entry.issue} (${entry.open ? "" : "not open, "}${entry.expired ? "expired" : "unexpired"})`).join(", ")}`);
  }
  return { explained: problems.length === 0, forgiven, problems };
}

/** Whether a check passed in one of its jobs, as scripts/required-ci.sh judges it. */
const passes = (context, conclusions) => conclusions.some((conclusion) => conclusion === "success" || (conclusion === "skipped" && (context === "install-latest" || context === "install-github")));

/** The required checks the plan skips when a change reaches none of what they test, as scripts/required-ci.sh lists them. */
const PLAN_SCOPED = ["install-current", "install-upgrade", "latency", "lighthouse", "theme-install", "visual"];

/**
 * Whether the plan skipped this check, in every run that has it: the plan passed, and no job the
 * check needs failed or was cancelled. Nothing failed there, so it is no reason against a retry.
 */
const planSkipped = (context, runs) =>
  PLAN_SCOPED.includes(context) &&
  runs.every((run) => {
    const own = run.jobs.filter((job) => job.name === context);
    if (own.length === 0) return true;
    const graph = jobGraph(run.workflow);
    const needs = graph.find((node) => node.id === context)?.needs ?? [];
    const read = graph.filter((node) => needs.includes(node.id));
    const upstream = run.jobs.filter((job) => read.some((node) => node.pattern.test(job.name) || node.template === job.name));
    return (
      own.every((job) => job.conclusion === "skipped") &&
      upstream.some((job) => job.name === "plan" && job.conclusion === "success") &&
      upstream.every((job) => job.conclusion === "success" || job.conclusion === "skipped")
    );
  });

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The text of a job's step of this name in a workflow's job block: its `name:`, or the name GitHub
 * gives a step without one, "Run " and its script's first line, expressions expanded.
 */
export function stepBlock(block, name) {
  const steps = block.split(/\n(?= {6}- )/).filter((step) => /^ {6}- /.test(step));
  return (
    steps.find((step) => {
      const named = step.match(/^ {6}(?:- | {2})name: (.+)$/m)?.[1];
      if (named !== undefined) return named === name;
      const script = step.match(/^ {6}(?:- | {2})run: (.*)$/m)?.[1];
      const first = script === "|" ? step.split(/^ {6}(?:- | {2})run: \|\n/m)[1]?.split("\n")[0].trim() : script?.trim();
      if (!first) return false;
      const pattern = `Run ${first}`.split(/(\$\{\{[^}]*\}\})/).map((part) => (/^\$\{\{/.test(part) ? ".+" : escape(part))).join("");
      return new RegExp(`^${pattern}$`).test(name);
    }) ?? ""
  );
}

/** Whether a step runs tests: Vitest or Playwright, directly or through the impact plan, or the install test. */
const runsTests = (step) => /\bvitest\b|\bplaywright\b|scripts\/install-test\.sh/.test(step.replace(/^ {6}(?:- | {2})name: .*$/m, ""));

/** Read the shared install job fields from the run's own workflow, even when the failed step is in an alias. */
export function expandInstallAliases(workflow) {
  const anchors = new Map();
  return workflow
    .replace(/^ {4}(container|env|steps): &(install-[\w-]+)\n((?: {6}.*\n)+)/gm, (_, key, name, body) => {
      anchors.set(name, body);
      return `    ${key}:\n${body}`;
    })
    .replace(/^ {4}(container|env|steps): \*(install-[\w-]+)\n/gm, (line, key, name) =>
      anchors.has(name) ? `    ${key}:\n${anchors.get(name)}` : line,
    );
}

/** A job's block in a workflow's text. */
const jobBlock = (workflow, id) => expandInstallAliases(workflow).split("\njobs:\n")[1]?.split(/\n(?= {2}[\w-]+:\n)/).find((candidate) => candidate.startsWith(`  ${id}:`));

/** A step that runs one of the repository's own actions, which is not there to run until checkout has. */
const ownAction = /^Run \.\/\.github\/actions\//;

/**
 * Whether a job failed because the runner could not pull its container image from the registry (a
 * timeout reaching mcr.microsoft.com, say), before any of its steps ran: its first failed step is
 * "Initialize containers" and its log says the last try failed (a try before it only warns). An upload that runs whatever happened then
 * fails too, for want of a checkout, so later failures of the repository's own actions don't count.
 */
export function failedPull(job) {
  const [first, ...later] = job.failedSteps ?? [];
  return job.conclusion === "failure" && first === "Initialize containers" && later.every((step) => ownAction.test(step)) && /##\[error\]Docker pull failed with exit code/.test(job.log ?? "");
}

/** GitHub Actions runner error line emitted when a hosted runner is evicted or loses server communication (#6131). */
export const RUNNER_SHUTDOWN_LOG = /##\[error\](?:The runner has received a shutdown signal\.|The runner has lost communication with the server\.)/;

/**
 * Whether a job aborted because GitHub's hosted runner received a shutdown signal or lost
 * communication with the server, with no failed step and no failed or hung test in its log: a
 * single rerun of the evicted job tests what the first attempt never got to finish (#6131).
 */
export function runnerShutdown(job) {
  if (job.conclusion !== "failure" || job.failedSteps.length !== 0) return false;
  const log = job.log ?? "";
  if (!RUNNER_SHUTDOWN_LOG.test(log)) return false;
  const found = failedTests(log);
  return found.failed === 0 && found.tests.length === 0 && found.unexplained.length === 0 && hungTests(log) === undefined;
}

/**
 * How long a job in a workflow may run, in minutes, or undefined when its `timeout-minutes` is missing or an expression
 * other than one number for `event` and another for the rest, which needs the run's event.
 */
function minutesAllowed(workflow, id, event) {
  const limit = /^ {4}timeout-minutes: (.+)$/m.exec(jobBlock(workflow, id) ?? "")?.[1].trim() ?? "";
  if (/^\d+$/.test(limit)) return Number(limit);
  const [, only, its, others] = /^\$\{\{ github\.event_name == '(\w+)' && (\d+) \|\| (\d+) \}\}$/.exec(limit) ?? [];
  return event === undefined || only === undefined ? undefined : Number(event === only ? its : others);
}

/** The minutes a run's job may run, by the job of its workflow with its name. */
function limitOf(run, job, graph) {
  const node = graph.find((candidate) => candidate.pattern.test(job.name) || candidate.template === job.name);
  return node && minutesAllowed(run.workflow, node.id, run.event);
}

/**
 * Whether a job's runner went silent and never came back (#4293). GitHub then cancels the job once its
 * time is up, with no log and none of its steps, so nothing says what it had tested. A job that only ran
 * too long still lists its steps, one cancelled for a newer push ends before its time is up, and one
 * that never left the queue has no runner.
 */
export function runnerLost(job, minutes) {
  if (job.conclusion !== "cancelled" || job.steps !== 0 || !job.runner || minutes === undefined) return false;
  return Date.parse(job.completedAt) - Date.parse(job.startedAt) >= minutes * 60_000;
}

/** Whether a run's job is one whose runner GitHub lost, by the time its workflow allows it. */
const isLost = (run, job, graph) => runnerLost(job, limitOf(run, job, graph));

/** Whether a job that had started its steps was ended by its own time limit, which GitHub calls cancelled: it may have hung. */
function ranOut(run, job, graph) {
  if (job.conclusion !== "cancelled" || job.steps === 0) return false;
  if (/The job has exceeded the maximum execution time of /.test(job.log ?? "")) return true;
  return Date.parse(job.completedAt) - Date.parse(job.startedAt) >= limitOf(run, job, graph) * 60_000;
}

/**
 * The steps that say their runner was too slow to judge, with no finding beside it, and what each says: Ouro check's
 * action (.github/actions/check/unjudged.mjs) and a latency shard's measurement (scripts/latency-retry.mjs). The line
 * counts from its own step only: a script test prints it too, and says nothing of why that job failed.
 */
const UNJUDGED_STEPS = [
  { step: /^Run \.\/\.github\/actions\/check$/, line: /^##\[error\]Ouro check could not judge every page: (.*)$/ },
  { step: /^Run node scripts\/latency-retry\.mjs /, line: /^##\[error\]Latency could not judge every control: (.*)$/ },
];

/**
 * Why a job's Ouro check or latency shard could not judge, when its runner being too slow is all that
 * failed the job (#7199, #6980), or undefined. Each ends on one line, which a finding beside it makes
 * another one or none; no other step may have failed the job.
 */
export function unjudgedCheck(job) {
  if (job.conclusion !== "failure" || job.failedSteps.length !== 1) return undefined;
  const said = UNJUDGED_STEPS.find(({ step }) => step.test(job.failedSteps[0]))?.line;
  if (said === undefined) return undefined;
  for (const line of (job.log ?? "").split("\n")) {
    const why = said.exec(text(line).trimEnd())?.[1];
    if (why !== undefined) return why;
  }
  return undefined;
}

/** What ci-budget says of a critical path past its bar that no earlier run confirms, with the path's jobs (scripts/ci-budget.mjs, judge's "confirm"). */
const UNCONFIRMED_LOG = /^##\[error\]The critical path took .* with no earlier attempt or full run of this pull request to confirm it: (.*)\. Re-run all jobs to confirm /;

/**
 * The jobs on the critical path of a ci-budget job that failed only to ask for a second measurement,
 * or none. A runner too slow to judge takes the path past the budget as well, and a
 * rerun of the failed jobs measures it again (#7199).
 */
export function unconfirmedPath(job) {
  if (job.conclusion !== "failure" || job.failedSteps.length !== 1 || job.failedSteps[0] !== "Critical path") return [];
  const errors = (job.log ?? "").split("\n").map((line) => text(line).trimEnd()).filter((line) => line.startsWith("##[error]") && !/^##\[error\]Process completed with exit code \d+\.$/.test(line));
  const path = errors.length === 1 ? UNCONFIRMED_LOG.exec(errors[0])?.[1] : undefined;
  return path === undefined ? [] : path.split(" → ").map((one) => one.replace(/ [\d.]+ min$/, ""));
}

/**
 * The parts a gate's own log says did not pass ("The design jobs did not pass (failure)"), as ci's
 * does. A skipped job of any other part did not fail it: the plan skips some on nearly every run.
 */
const partsNamed = (log) => log.split("\n").map(text).flatMap((line) => /^##\[error\]The ([\w-]+) jobs did not pass \(/.exec(line)?.[1] ?? []);

/** The text of a job's step with this `id:` in a workflow's job block. */
function stepById(block, id) {
  const steps = block.split(/\n(?= {6}- )/).filter((step) => /^ {6}- /.test(step));
  return steps.find((step) => new RegExp(`^ {6}(?:- | {2})id: ${escape(id)}$`, "m").test(step)) ?? "";
}

/**
 * Upstream job ids that a failed gate step directly reads (`needs.<id>.result`), or reads through
 * a `continue-on-error: true` step (`steps.<stepId>.outcome`, such as ci's "Every part passed, or
 * was forgiven as quarantined" reading `steps.parts.outcome`). With `jobEnv`, also those it reads
 * through a variable of its job's own `env` (`$RESULT` in latency, themes, conformance and mutation).
 */
function gateStepNeeds(block, stepName, needs, { jobEnv = false } = {}) {
  const text = stepBlock(block, stepName);
  const env = (jobEnv && /^ {4}env:\n((?: {6}.*\n)+)/m.exec(block)?.[1]) || "";
  const read = [...env.matchAll(/^ {6}(\w+): (.*)$/gm)].filter(([, name]) => new RegExp(`\\$(?:${name}\\b|\\{${name}\\})`).test(text)).map(([, , value]) => value);
  const direct = needs.filter((need) => [text, ...read].some((one) => one.includes(`needs.${need}.result`)));
  if (direct.length > 0) return direct;
  const seen = new Set();
  const found = new Set();
  for (const [, stepId] of text.matchAll(/\bsteps\.([\w-]+)\.outcome\b/g)) {
    if (seen.has(stepId)) continue;
    seen.add(stepId);
    const ref = stepById(block, stepId);
    if (!/^ {6}(?:- | {2})continue-on-error:\s*true$/m.test(ref)) continue;
    for (const need of needs) if (ref.includes(`needs.${need}.result`)) found.add(need);
  }
  return [...found];
}

/**
 * A job is explained when its failure is quarantined, open, unexpired tests alone, or a gate (a
 * job whose failing step reads only such jobs' results) on such jobs. Shared by `retryPlan`, which
 * explains a failure across one or more completed runs so it may rerun them, and `judgeOwnRun`,
 * which explains one run's own failing jobs from inside that same run, before it (and a required
 * check reading it) reports failure: the merge queue drops an entry the instant that happens, too
 * late for a later retry to put it back, so this is read mid-run instead.
 *
 * Returns `{ explain, problems, retried }`: `explain(run, job, graph, seen)` is the recursive
 * check; `problems` and `retried` accumulate across every call made with the same explainer, so a
 * caller that judges several failing jobs collects every reason and every quarantined failure
 * found, together.
 */
function makeExplainer(entries, { pullRetry = false } = {}) {
  const problems = [];
  const retried = [];
  const pulls = [];
  const shutdowns = [];
  const lost = [];
  const unjudged = [];
  const explained = new Map();
  const explain = (run, job, graph, seen = new Set()) => {
    const key = `${run.id}/${job.id}`;
    if (explained.has(key)) return explained.get(key);
    if (seen.has(key)) return false;
    seen.add(key);
    let ok = false;
    const found = failedTests(job.log ?? "");
    const node = graph.find((candidate) => candidate.pattern.test(job.name) || candidate.template === job.name);
    // The failed instances, in this run, of the jobs with these ids, each of which must be explained.
    const upstreamExplained = (ids, { gate = false, named = [] } = {}) => {
      const upstream = run.jobs.filter((other) => graph.some((candidate) => ids.has(candidate.id) && (candidate.pattern.test(other.name) || candidate.template === other.name)));
      // A gate fails on a skipped job it reads as surely as on a failed one, and no test explains that.
      // One whose part the gate's log leaves out, where it names the parts that did not pass, was the plan's skip.
      const passedOver = (other) => named.length > 0 && !graph.some((candidate) => named.includes(candidate.id) && (candidate.pattern.test(other.name) || candidate.template === other.name));
      const skipped = gate ? upstream.filter((other) => other.conclusion === "skipped" && !passedOver(other)) : [];
      if (skipped.length > 0) {
        problems.push(...skipped.map((other) => `${job.name} (run ${run.id}) read ${other.name}, which was skipped`));
        return false;
      }
      const failedUpstream = upstream.filter((other) => other.conclusion !== "success" && other.conclusion !== "skipped");
      if (failedUpstream.length === 0) problems.push(`${job.name} (run ${run.id}) is ${job.conclusion}, but no job it needs failed`);
      return failedUpstream.length > 0 && failedUpstream.map((other) => explain(run, other, graph, seen)).every(Boolean);
    };
    if (job.conclusion === "skipped" && node && node.needs.length > 0) {
      // Skipped because a job it needs failed: a rerun of the failed jobs runs it again too.
      ok = upstreamExplained(new Set(node.needs));
    } else if (pullRetry && isLost(run, job, graph)) {
      // GitHub lost the job's runner: a single rerun tests what the lost one never reported (#4293).
      ok = true;
      lost.push({ run: run.id, job: job.name, url: job.url });
    } else if (job.conclusion !== "failure") {
      problems.push(`${job.name} (run ${run.id}) is ${job.conclusion || "not finished"}, not a test failure`);
    } else if (pullRetry && failedPull(job)) {
      // The runner could not pull the job's container image: no step of the job ran, so a rerun of it tests exactly what the first attempt would have.
      ok = true;
      pulls.push({ run: run.id, job: job.name, url: job.url });
    } else if (pullRetry && runnerShutdown(job)) {
      // GitHub's runner received a shutdown signal with no failed step or failed test: a single rerun tests what the evicted attempt never finished (#6131).
      ok = true;
      shutdowns.push({ run: run.id, job: job.name, url: job.url });
    } else if (pullRetry && unjudgedCheck(job) !== undefined) {
      // The job's runner was too slow to judge: a rerun judges the whole job again, on another runner (#7199, #6980).
      ok = true;
      unjudged.push({ run: run.id, job: job.name, url: job.url, why: unjudgedCheck(job) });
    } else if (pullRetry && job.name === "ci-budget" && run.jobs.some((other) => unconfirmedPath(job).includes(other.name) && (unjudgedCheck(other) !== undefined || isLost(run, other, graph)))) {
      // The slow or lost runner's own time took the critical path past the budget: the rerun measures it again.
      ok = true;
    } else if (found.tests.length > 0) {
      const block = node ? jobBlock(run.workflow, node.id) : undefined;
      const step = block && job.failedSteps.length === 1 ? stepBlock(block, job.failedSteps[0]) : "";
      const unlisted = found.tests.filter((test) => !entries.some((entry) => names(entry, test)));
      const closed = found.tests.filter((test) => entries.some((entry) => names(entry, test) && !entry.open));
      const expired = found.tests.filter((test) => entries.some((entry) => names(entry, test) && entry.open && entry.expired));
      if (job.failedSteps.length !== 1) problems.push(`${job.name} (run ${run.id}) failed in ${job.failedSteps.length} steps (${job.failedSteps.join(", ")}), not in its test step alone`);
      else if (!runsTests(step)) problems.push(`${job.name} (run ${run.id}) failed in "${job.failedSteps[0]}", which is not a step that runs the tests`);
      else if (found.unexplained.length > 0) problems.push(`${job.name} (run ${run.id}) failed beyond a test: ${found.unexplained.join("; ")}`);
      else if (found.failed !== found.tests.length) problems.push(`${job.name} (run ${run.id}) reports ${found.failed} failed tests but names ${found.tests.length}`);
      else if (unlisted.length > 0) problems.push(...unlisted.map((test) => `${test.project} ${test.file} > ${test.title} failed in ${job.name} (run ${run.id}) and is not quarantined`));
      else if (closed.length > 0) problems.push(...closed.map((test) => `${test.project} ${test.file} > ${test.title} is quarantined, but its issue is not open`));
      else if (expired.length > 0) problems.push(...expired.map((test) => `${test.project} ${test.file} > ${test.title} is quarantined, but its entry has expired`));
      else {
        ok = true;
        for (const test of found.tests) retried.push({ entry: entries.find((entry) => names(entry, test)), test, run: run.id, job: job.name, url: job.url });
      }
    } else if (hungTests(job.log ?? "") !== undefined) {
      // The hang watchdog failed the job: forgiven only when every test in flight is in a file an
      // open, unexpired entry quarantines whole (title "*"), and nothing else failed in the job.
      const hung = hungTests(job.log);
      const block = node ? jobBlock(run.workflow, node.id) : undefined;
      const step = block && job.failedSteps.length === 1 ? stepBlock(block, job.failedSteps[0]) : "";
      const whole = (test) => entries.find((entry) => entry.title === "*" && entry.open && !entry.expired && names(entry, test));
      if (job.failedSteps.length !== 1) problems.push(`${job.name} (run ${run.id}) failed in ${job.failedSteps.length} steps (${job.failedSteps.join(", ")}), not in its test step alone`);
      else if (!runsTests(step)) problems.push(`${job.name} (run ${run.id}) failed in "${job.failedSteps[0]}", which is not a step that runs the tests`);
      else if (found.unexplained.length > 0 || found.failed > 0) problems.push(`${job.name} (run ${run.id}) hung and also failed beyond a hang: ${found.unexplained.join("; ") || `${found.failed} failed tests`}`);
      else if (hung.length === 0) problems.push(`${job.name} (run ${run.id}) hung with no in-flight test named`);
      else if (!hung.every(whole)) problems.push(`${job.name} (run ${run.id}) hung with a test in flight outside a file quarantined whole: ${hung.filter((test) => !whole(test)).map((test) => test.title).join("; ")}`);
      else {
        ok = true;
        for (const test of hung) retried.push({ entry: whole(test), test, run: run.id, job: job.name, url: job.url });
      }
    } else {
      // A gate: each failed step reads the result of a job it needs (directly or through a
      // continue-on-error step), and every failed instance of that job is explained.
      const block = node ? jobBlock(run.workflow, node.id) : undefined;
      const upstream = node && block && job.failedSteps.length > 0
        ? job.failedSteps.map((step) => gateStepNeeds(block, step, node.needs, { jobEnv: pullRetry }))
        : [];
      if (upstream.length === 0 || upstream.some((needs) => needs.length === 0)) {
        problems.push(`${job.name} (run ${run.id}) failed without a test failure in its log`);
      } else {
        const read = upstream.flat();
        ok = upstreamExplained(new Set(read), { gate: true, named: partsNamed(job.log ?? "") });
      }
    }
    explained.set(key, ok);
    return ok;
  };
  return { explain, problems, retried, pulls, shutdowns, lost, unjudged };
}

/**
 * Whether the runs' failures may be retried once: `{ retry, problems, retried }`.
 *
 * runs: [{ id, attempt, workflow (its text), jobs: [{ id, name, conclusion, url, failedSteps, log }] }]
 * contexts: the checks the release judges (main's rules', and --also's). entries: the quarantine,
 * each with `open` (its issue's state) and `expired` (whether its expiry has passed). `retried`
 * lists each quarantined failure as `{ entry, test, run, job, url }`.
 */
export function retryPlan({ runs, contexts, entries }) {
  // A check no run has a job for comes from another workflow's run (conformance exemptions,
  // release note), which is not given here: scripts/required-ci.sh judges it, not this.
  const conclusions = (context) => runs.flatMap((run) => run.jobs.filter((job) => job.name === context).map((job) => job.conclusion));
  const failing = contexts.filter((context) => conclusions(context).length > 0 && !passes(context, conclusions(context)) && !planSkipped(context, runs));
  if (failing.length === 0) return { retry: false, problems: ["no check failed"], retried: [] };
  const { explain, problems, retried, pulls, shutdowns, lost, unjudged } = makeExplainer(entries, { pullRetry: true });
  for (const context of failing) {
    for (const run of runs) for (const job of run.jobs) if (job.name === context && job.conclusion !== "success") explain(run, job, jobGraph(run.workflow));
  }
  for (const run of runs) {
    if (run.attempt > 1 && (retried.some((entry) => entry.run === run.id) || pulls.some((pull) => pull.run === run.id) || shutdowns.some((shutdown) => shutdown.run === run.id) || lost.some((one) => one.run === run.id) || unjudged.some((one) => one.run === run.id))) problems.push(`run ${run.id} is already on attempt ${run.attempt}: a quarantined test is retried only once (a failed image pull, a runner shutdown, a lost runner or a runner too slow to judge too)`);
  }
  return { retry: problems.length === 0 && retried.length + pulls.length + shutdowns.length + lost.length + unjudged.length > 0, problems, retried, pulls, shutdowns, lost, unjudged };
}

/**
 * Whether these job ids (ci.yml's `needs` keys the caller read as not having succeeded, like
 * "design" or "browser", never a required-check context name) are, in this one run, explained by
 * quarantined, open, unexpired tests alone: `{ explained, problems, retried }`, same shape as
 * `retryPlan`'s but for one run judging itself, with no rerun and nothing written anywhere. Meant
 * to be called from inside the still-running `ci` job, before it (and so a required check) reports
 * failure: by the time a later retry could run, the merge queue has already dropped the entry for
 * good, so this is the one chance to forgive a quarantined-only failure before that happens. A
 * push or a pull request still gets the later retry too, through quarantine-retry.yml, in case the
 * explained failure needs its one rerun to actually pass rather than being accepted outright here.
 *
 * run: { id, workflow (its text), jobs: [{ id, name, conclusion, url, failedSteps, log }] }.
 */
export function judgeOwnRun({ run, ids, entries }) {
  const { explain, problems, retried } = makeExplainer(entries);
  const graph = jobGraph(run.workflow);
  for (const id of ids) {
    const node = graph.find((candidate) => candidate.id === id);
    if (!node) {
      problems.push(`${id} is not a job id in this run's workflow`);
      continue;
    }
    const instances = run.jobs.filter((job) => (node.pattern.test(job.name) || node.template === job.name) && job.conclusion !== "success");
    if (instances.length === 0) problems.push(`${id} has no job instance in run ${run.id}`);
    for (const job of instances) explain(run, job, graph);
  }
  return { explained: problems.length === 0, problems, retried };
}

/** node --test's line for a failed test, as its spec reporter prints it. */
const NODE_FAILURE = /^\s*✖ .+ \([\d.]+ms\)\s*$/;
/** A failed test as it is printed while its job still runs: Vitest's file line and test line, and node --test's, as spec and as TAP. */
const EARLY_FAILURES = [/^\s*❯ .*\(\d+ tests?\b.*\| \d+ failed\b/, /^\s*× \S/, NODE_FAILURE, /^\s*not ok \d+(?!.*# (?:TODO|SKIP)\b)/i];
/** Playwright's line for one try of a test: whether it passed, and the test, without the retry's number or the time. */
const playwrightTry = /^\s*([✓✘])\s+\d+\s+(\[\S+\] › .+?)(?: \(retry #\d+\))?(?: \([\d.]+(?:ms|s|m|h)\))?\s*$/;

/**
 * Whether a cancelled job's log shows that a test had already failed. The cancel cuts off the summary at the end, so this
 * reads the lines printed as each test ends too. A script shard's own tests print other runners' failures on purpose,
 * so only node --test's line counts there.
 */
export function failedEarly(job) {
  const lines = (job.log ?? "").split("\n").map(text);
  if (/^scripts \(/.test(job.name)) return lines.some((line) => NODE_FAILURE.test(line));
  // A test that passed on its retry has not failed.
  const tries = lines.map((line) => playwrightTry.exec(line));
  const passed = new Set(tries.filter((one) => one?.[1] === "✓").map((one) => one[2]));
  const found = failedTests(lines.filter((_, at) => !passed.has(tries[at]?.[2])).join("\n"));
  return found.tests.length + found.failed + found.unexplained.length > 0 || hungTests(job.log ?? "") !== undefined || lines.some((line) => EARLY_FAILURES.some((one) => one.test(line)));
}

/**
 * Whether a merge group's run failed for its runners alone: `{ runner, problems, jobs }`, where `jobs` says
 * each such job and why. Every failed job must be one `retry` would run again for its runner (an unjudged
 * check, a failed image pull, a runner shutdown or a lost runner), or a gate on those. A quarantined test is no runner's
 * fault, so none is forgiven here. Fail-fast cancels the rest of a merge group's run, so a cancelled job is
 * no reason against it by itself. One that had already failed a step is judged as a failed job is, and one that ran
 * out of its own time, or whose log shows a failed test or cannot be read, counts against it.
 */
export function runnerFailure(group) {
  const run = { ...group, event: "merge_group" };
  const graph = jobGraph(run.workflow);
  const gone = run.jobs.filter((job) => isLost(run, job, graph));
  if (gone.length === 0 && !run.jobs.some((job) => job.conclusion === "failure" || job.conclusion === "timed_out")) return { runner: false, problems: ["no job failed"], jobs: [] };
  const { explain, problems, pulls, shutdowns, lost, unjudged } = makeExplainer([], { pullRetry: true });
  const cancelled = run.jobs.filter((job) => job.conclusion === "cancelled" && job.failedSteps.length === 0 && !gone.includes(job));
  const settled = { ...run, jobs: run.jobs.filter((job) => !cancelled.includes(job)).map((job) => (job.conclusion === "cancelled" && !gone.includes(job) ? { ...job, conclusion: "failure" } : job)) };
  for (const job of settled.jobs) if (job.conclusion === "failure" || job.conclusion === "timed_out" || gone.includes(job)) explain(settled, job, graph);
  for (const job of run.jobs) if (ranOut(run, job, graph)) problems.push(`${job.name} ran past its own time limit`);
  for (const job of cancelled) {
    if (job.steps > 0 && !job.log?.trim()) problems.push(`the log of ${job.name}, which was cancelled, could not be read`);
    else if (failedEarly(job)) problems.push(`${job.name} had a failed test before it was cancelled`);
  }
  const jobs = [
    ...unjudged.map(({ job, url, why }) => ({ job, url, why })),
    ...pulls.map(({ job, url }) => ({ job, url, why: "its container image could not be pulled" })),
    ...shutdowns.map(({ job, url }) => ({ job, url, why: "GitHub shut its runner down" })),
    ...lost.map(({ job, url }) => ({ job, url, why: "GitHub lost its runner" })),
  ];
  return { runner: problems.length === 0 && jobs.length > 0, problems, jobs };
}

/** The record of one retry, for the step summary, the log and the entry's issue. */
export const record = ({ entry, test, job, url }, by) =>
  `Retried once, as quarantined: ${test.project} ${test.file} > ${test.title} failed in ${job} (${url}). Issue ${entry.issue}, owner @${entry.owner}.${by ? ` By ${by}.` : ""}`;

/** The record of a retry whose rerun GitHub refused, for the log and the step summary. */
export const refused = ({ entry, test, job, url }, by) =>
  `Retry requested but the rerun failed: ${test.project} ${test.file} > ${test.title} failed in ${job} (${url}). Issue ${entry.issue}, owner @${entry.owner}.${by ? ` By ${by}.` : ""}`;

/** The warning for an entry whose issue is closed. */
export const staleWarning = (entry) => `::warning title=Stale quarantine entry::${entry.issue} is closed: remove the quarantine entry for ${entry.project} ${entry.file} > ${entry.title}.`;

/** Each entry's issue state: "OPEN", "CLOSED", or undefined when it cannot be read. Warns of each closed one. */
function issueStates(entries, log = console.log) {
  return entries.map((entry) => {
    const state = gh(["issue", "view", entry.issue, "--json", "state", "--jq", ".state"], { allowFail: true })?.trim() || undefined;
    if (state === "CLOSED") log(staleWarning(entry));
    else if (state === undefined) log(`::notice::Could not read the state of ${entry.issue}; its quarantine entry does not apply.`);
    return state;
  });
}

function gh(args, { allowFail = false } = {}) {
  const result = spawnSync("gh", args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (result.status !== 0 && !allowFail) throw new Error(`gh ${args.slice(0, 3).join(" ")} failed: ${result.stderr.trim()}`);
  return result.status === 0 ? result.stdout : undefined;
}

function ghWithError(args) {
  const result = spawnSync("gh", args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
  if (result.status === 0) return { text: result.stdout };
  const detail = (result.stderr || result.error?.message || `exit ${result.status}`).trim().split("\n")[0];
  return { text: undefined, error: detail };
}

/**
 * A failed job's log. The log of a job that just ended can be unreadable for a moment (the stream is
 * cancelled, or it comes back empty or cut short before its test failures), and an empty log reads as "failed without a test failure", which
 * the judge never forgives. So an unreadable log is read again, each try logged (with gh's stderr when
 * the call failed), and still unreadable after the last one is said so, never taken for a log with nothing in it.
 * A failed "Initialize containers" step always logs an error, so a log of one without any was cut short too.
 */
export async function readJobLog(job, read, { tries = 5, delayMs = 10_000, log = console.log, sleep = wait } = {}) {
  let lastError = "";
  for (let attempt = 1; attempt <= tries; attempt++) {
    const raw = read(job);
    const text = typeof raw === "object" && raw !== null ? raw.text : raw;
    const error = typeof raw === "object" && raw !== null ? raw.error : undefined;
    if (error) lastError = error;
    const seen = failedTests(text ?? "");
    const cutShort = job.failedSteps?.[0] === "Initialize containers" && !text?.includes("##[error]");
    if (text?.trim() && !cutShort && (!/^browser \(/.test(job.name) || seen.tests.length + seen.unexplained.length > 0 || RUNNER_SHUTDOWN_LOG.test(text) || failedPull({ ...job, log: text }))) return text;
    const why = error ? ` (${error})` : "";
    log(`::notice::The log of ${job.name} (job ${job.id}) was unreadable on try ${attempt} of ${tries}${why}.`);
    if (attempt < tries) await sleep(delayMs);
  }
  const why = lastError ? ` (${lastError})` : "";
  log(`::warning::The log of ${job.name} (job ${job.id}) stayed unreadable${why}, so its failures cannot be judged.`);
  return "";
}

/**
 * Reads one run's own jobs (and, for each failed one, its log) and the workflow text it ran. `cancelled` reads the log of
 * each cancelled job that had started too. `first` reads the run's first attempt, whatever has been run again since.
 */
export async function buildRun(repo, id, { cancelled = false, first = false } = {}) {
  const [attempt, path] = gh(["api", `repos/${repo}/actions/runs/${id}`, "--jq", "[.run_attempt, .path] | @tsv"]).trim().split("\t");
  const jobs = gh(["api", `repos/${repo}/actions/runs/${id}${first ? "/attempts/1" : ""}/jobs?per_page=${JOBS_PER_PAGE}`, "--paginate", "--jq", ".jobs[] | {id, name, conclusion, url: .html_url, startedAt: .started_at, completedAt: .completed_at, runner: .runner_name, steps: (.steps | length), failedSteps: [.steps[] | select(.conclusion == \"failure\") | .name]} | tojson"])
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  for (const job of jobs) {
    // From the jobs API, not `gh run view --log`: that refuses while the run is still going, which
    // is always so for `judge`, called from inside the run it judges, and would leave the log empty.
    // gh refuses a log with colours in it, which every job's has, without --allow-escape-sequences.
    const read = () => ghWithError(["api", `repos/${repo}/actions/jobs/${job.id}/logs`, "--allow-escape-sequences"]);
    if (job.conclusion === "failure") job.log = await readJobLog(job, read);
    // A cancelled browser shard names no failed test, which readJobLog would take for a log cut short.
    else if (cancelled && job.conclusion === "cancelled" && job.steps > 0) job.log = await readJobLog({ ...job, name: `cancelled ${job.name}` }, read, { tries: 3, delayMs: 5000 });
  }
  return { id, attempt: first ? 1 : Number(attempt), workflow: readFileSync(join(root, path), "utf8"), jobs };
}

/**
 * Marks each entry `open` (its issue's state) and `expired` (its expiry has passed), reading the
 * issue only for an entry a failed test in these runs actually names; warns of an expired one.
 * Mutates and returns `entries`.
 */
function prepareEntries(entries, runs) {
  const listed = entries.filter((entry) => runs.some((run) => run.jobs.some((job) => failedTests(job.log ?? "").tests.some((test) => names(entry, test)))));
  const states = issueStates(listed);
  for (const entry of entries) {
    entry.open = states[listed.indexOf(entry)] === "OPEN";
    entry.expired = isExpired(entry);
    if (entry.expired) console.log(expiredWarning(entry));
  }
  return entries;
}

/** A check suite's cancelled jobs, for `lostJobs`. */
const CANCELLED_QUERY = `query($suite: ID!, $endCursor: String) { node(id: $suite) { ... on CheckSuite { checkRuns(first: 100, after: $endCursor, filterBy: { checkType: LATEST, conclusions: [CANCELLED] }) { pageInfo { hasNextPage endCursor } nodes { name steps(first: 1) { totalCount } annotations(first: 5) { nodes { message } } } } } } }`;

/** The jobs of a cancelled run that GitHub ended at their time limit with no steps, in a GraphQL request for each 100 cancelled jobs. */
function lostJobs(suite) {
  return gh(["api", "graphql", "--paginate", "-f", `query=${CANCELLED_QUERY}`, "-f", `suite=${suite}`, "--jq", '.data.node.checkRuns.nodes[] | select(.steps.totalCount == 0 and any(.annotations.nodes[]; .message | startswith("The job has exceeded the maximum execution time of "))) | .name'])
    .split("\n")
    .filter(Boolean);
}

async function retry(args, { dryRun = false } = {}) {
  // Every push to a pull request cancels the run before it, and only a lost runner makes one worth a full read.
  const suite = process.env["CANCELLED_SUITE"];
  if (suite && lostJobs(suite).length === 0) {
    console.log("Not retried: the run was cancelled, and GitHub lost none of its runners.");
    return 0;
  }
  const also = [];
  while (args[0] === "--also") {
    also.push(args[1]);
    args = args.slice(2);
  }
  const repo = process.env["GITHUB_REPOSITORY"];
  const entries = JSON.parse(readFileSync(quarantineFile, "utf8"));
  const problems = entryProblems(entries);
  if (problems.length > 0) {
    console.log(`::error::.github/quarantine.json: ${problems.join("; ")}`);
    return 1;
  }
  const contexts = [
    ...gh(["api", `repos/${repo}/rules/branches/main`, "--jq", '[.[] | select(.type == "required_status_checks") | .parameters.required_status_checks[].context] | unique | .[]'])
      .split("\n")
      .filter(Boolean),
    ...also,
  ];
  const runs = await Promise.all(args.map((id) => buildRun(repo, id)));
  // A test is quarantined only while its issue is open and its expiry has not passed.
  prepareEntries(entries, runs);
  const plan = retryPlan({ runs, contexts, entries });
  if (!plan.retry) {
    console.log(`Not retried: ${plan.problems.join("; ")}`);
    return 0;
  }
  if (dryRun) {
    for (const retried of plan.retried) console.log(`Would record: ${record(retried)}`);
    for (const shutdown of plan.shutdowns) console.log(`Would retry runner shutdown: ${shutdown.job} (${shutdown.url}).`);
    for (const one of plan.lost) console.log(`Would retry lost runner: ${one.job} (${one.url}).`);
    for (const one of plan.unjudged) console.log(`Would retry unjudged job: ${one.job} (${one.url}): ${one.why}`);
    return 0;
  }
  const by = process.env["GITHUB_RUN_ID"] ? `${process.env["GITHUB_SERVER_URL"]}/${repo}/actions/runs/${process.env["GITHUB_RUN_ID"]}` : undefined;
  const summary = process.env["GITHUB_STEP_SUMMARY"];
  for (const id of new Set([...plan.retried, ...plan.pulls, ...plan.shutdowns, ...plan.lost, ...plan.unjudged].map((retried) => retried.run))) {
    const before = runs.find((run) => run.id === id).attempt;
    const ofRun = plan.retried.filter((retried) => retried.run === id);
    const pullsOfRun = plan.pulls.filter((pull) => pull.run === id);
    const shutdownsOfRun = plan.shutdowns.filter((shutdown) => shutdown.run === id);
    const lostOfRun = plan.lost.filter((one) => one.run === id);
    const unjudgedOfRun = plan.unjudged.filter((one) => one.run === id);
    // Recorded as retried only once GitHub has accepted the rerun.
    if (gh(["run", "rerun", id, "--repo", repo, "--failed"], { allowFail: true }) === undefined) {
      for (const retried of ofRun) {
        const line = refused(retried, by);
        console.log(`::error title=Quarantined test not retried::${line}`);
        if (summary) appendFileSync(summary, `- ${line}\n`);
      }
      for (const pull of pullsOfRun) console.log(`::error title=Image pull not retried::Retry requested but the rerun failed: ${pull.job} could not pull its image (${pull.url}).`);
      for (const shutdown of shutdownsOfRun) console.log(`::error title=Runner shutdown not retried::Retry requested but the rerun failed: ${shutdown.job} received a runner shutdown signal (${shutdown.url}).`);
      for (const one of lostOfRun) console.log(`::error title=Lost runner not retried::Retry requested but the rerun failed: GitHub lost the runner of ${one.job} (${one.url}).`);
      for (const one of unjudgedOfRun) console.log(`::error title=Unjudged job not retried::Retry requested but the rerun failed: ${one.job} (${one.url}): ${one.why}`);
      return 1;
    }
    for (const pull of pullsOfRun) {
      const line = `Retried once, as its container image could not be pulled: ${pull.job} (${pull.url}).${by ? ` By ${by}.` : ""}`;
      console.log(`::warning title=Image pull retried::${line}`);
      if (summary) appendFileSync(summary, `- ${line}\n`);
    }
    for (const shutdown of shutdownsOfRun) {
      const line = `Retried once, as GitHub's runner received a shutdown signal: ${shutdown.job} (${shutdown.url}).${by ? ` By ${by}.` : ""}`;
      console.log(`::warning title=Runner shutdown retried::${line}`);
      if (summary) appendFileSync(summary, `- ${line}\n`);
    }
    for (const one of lostOfRun) {
      const line = `Retried once, as GitHub lost its runner and kept no log: ${one.job} (${one.url}).${by ? ` By ${by}.` : ""}`;
      console.log(`::warning title=Lost runner retried::${line}`);
      if (summary) appendFileSync(summary, `- ${line}\n`);
    }
    for (const one of unjudgedOfRun) {
      const line = `Retried once, as its runner was too slow to judge: ${one.job} (${one.url}): ${one.why}${by ? ` By ${by}.` : ""}`;
      console.log(`::warning title=Unjudged job retried::${line}`);
      if (summary) appendFileSync(summary, `- ${line}\n`);
    }
    for (const retried of ofRun) {
      const line = record(retried, by);
      console.log(`::warning title=Quarantined test retried::${line}`);
      if (summary) appendFileSync(summary, `- ${line}\n`);
      if (gh(["issue", "comment", retried.entry.issue, "--body", line], { allowFail: true }) === undefined) console.log(`::warning::Could not comment on ${retried.entry.issue}.`);
    }
    // Until the new attempt has started, so scripts/required-ci.sh does not read the old one.
    for (let tries = 0; ; tries++) {
      const attempt = Number(gh(["api", `repos/${repo}/actions/runs/${id}`, "--jq", ".run_attempt"], { allowFail: true }) ?? 0);
      if (attempt > before) break;
      if (tries >= 60) throw new Error(`run ${id} did not start its retry`);
      await wait(Number(process.env["POLL_SECONDS"] ?? 5) * 1000);
    }
    console.log(`Retrying the failed jobs of run ${id} once.`);
  }
  return 0;
}

/**
 * Judges this run's own named job ids from inside the run itself (ci.yml's `ci` job, once every
 * job it needs has concluded): exits 0 (the step summary and log note each test forgiven) when
 * every one of them is explained by quarantined, open, unexpired tests alone, 1 otherwise, naming
 * why in the log. Does nothing to the run, the quarantine or its issues: unlike `retry`, nothing is
 * rerun and nothing is commented, so `ci.yml` may call this on every failure with no duplicate
 * record of the same test's quarantine.
 */
async function judge(id, ids) {
  const repo = process.env["GITHUB_REPOSITORY"];
  const entries = JSON.parse(readFileSync(quarantineFile, "utf8"));
  const problems = entryProblems(entries);
  if (problems.length > 0) {
    console.log(`::error::.github/quarantine.json: ${problems.join("; ")}`);
    return 1;
  }
  for (const entry of entries) if (isExpired(entry)) console.log(expiredWarning(entry));
  if (!entries.some((entry) => !isExpired(entry))) {
    console.log("Not forgiven: .github/quarantine.json has no live unexpired entry.");
    return 1;
  }
  const run = await buildRun(repo, id);
  prepareEntries(entries, [run]);
  const plan = judgeOwnRun({ run, ids, entries });
  const summary = process.env["GITHUB_STEP_SUMMARY"];
  if (!plan.explained) {
    console.log(`Not forgiven: ${plan.problems.join("; ")}`);
    return 1;
  }
  for (const retried of plan.retried) {
    const line = `Quarantined, open and unexpired, so this run's own failure is forgiven without a retry: ${retried.test.project} ${retried.test.file} > ${retried.test.title} failed in ${retried.job} (${retried.url}). Issue ${retried.entry.issue}, owner @${retried.entry.owner}.`;
    console.log(`::warning title=Quarantined failure forgiven::${line}`);
    if (summary) appendFileSync(summary, `- ${line}\n`);
  }
  return 0;
}

/**
 * Each entry's issue state, as `issueStates` reads it, from the REST API with Node's own fetch (GH_TOKEN when set): the browser and
 * mutation jobs run in Playwright's image, which has no gh.
 */
async function issueStatesFetched(entries, log = console.log) {
  return Promise.all(
    entries.map(async (entry) => {
      const [, owner, repo, number] = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/issues\/(\d+)$/.exec(entry.issue) ?? [];
      const token = process.env["GH_TOKEN"];
      // OURO_GITHUB_API lets the tests answer in GitHub's place.
      const response = await globalThis.fetch(`${process.env["OURO_GITHUB_API"] ?? "https://api.github.com"}/repos/${owner}/${repo}/issues/${number}`, {
        headers: { accept: "application/vnd.github+json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      }).catch(() => undefined);
      const state = response?.ok ? String((await response.json()).state).toUpperCase() : undefined;
      if (state === "CLOSED") log(staleWarning(entry));
      else if (state !== "OPEN") log(`::notice::Could not read the state of ${entry.issue}; its quarantine entry does not apply.`);
      return state === "OPEN" || state === "CLOSED" ? state : undefined;
    }),
  );
}

/** The entries with each one's issue state (`open`) and expiry (`expired`) read, for those `wanted` keeps; warns of each expired one. */
async function liveness(entries, wanted = () => true) {
  const listed = entries.filter(wanted);
  const states = await issueStatesFetched(listed);
  for (const entry of entries) {
    entry.open = states[listed.indexOf(entry)] === "OPEN";
    entry.expired = isExpired(entry);
    if (entry.expired && listed.includes(entry)) console.log(expiredWarning(entry));
  }
  return entries;
}

/** Reads the quarantine, or undefined (with the problems logged) when an entry is malformed. */
function readEntries() {
  const entries = JSON.parse(readFileSync(quarantineFile, "utf8"));
  const problems = entryProblems(entries);
  if (problems.length === 0) return entries;
  console.log(`::error::.github/quarantine.json: ${problems.join("; ")}`);
  return undefined;
}

/**
 * The entries that apply now, their issue open and their expiry not passed, read with gh (GH_TOKEN): what a mutation run skips,
 * since a Stryker dry run aborts on any failure and cannot be judged after it. Throws on a malformed quarantine.
 */
export async function liveEntries() {
  const entries = readEntries();
  if (!entries) throw new Error(".github/quarantine.json has a malformed entry");
  return (await liveness(entries, (entry) => !isExpired(entry))).filter((entry) => entry.open && !entry.expired);
}

/** `shard`: a browser shard's own failures, judged from its report; see the header. */
async function shard(path = ".tmp/quarantine/report.json") {
  const entries = readEntries();
  if (!entries) return 1;
  const report = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : undefined;
  await liveness(entries, (entry) => report?.failed.some((test) => names(entry, test)) ?? false);
  const plan = judgeShard({ report, entries });
  if (!plan.explained) {
    console.log(`Not forgiven: ${plan.problems.join("; ")}`);
    return 1;
  }
  const summary = process.env["GITHUB_STEP_SUMMARY"];
  for (const { test, entry } of plan.forgiven) {
    const line = `Quarantined, open and unexpired, so this shard's failure is forgiven: ${test.project} ${test.file} > ${test.title}. Issue ${entry.issue}, owner @${entry.owner}, expiry ${entry.expiry}.`;
    console.log(`::warning title=Quarantined failure forgiven::${line}`);
    if (summary) appendFileSync(summary, `- ${line}\n`);
  }
  return 0;
}

/**
 * Repeats a rehearsal run's retries (its jobs' "Quarantined test retried" warnings) in this run's log
 * and step summary, so the release shows what its rehearsal passed only on a retry.
 */
function rehearsed(id) {
  if (!/^\d+$/.test(id)) {
    console.log(`::warning::"${id}" is not a rehearsal run's id, so its retries are not shown here.`);
    return 0;
  }
  const repo = process.env["GITHUB_REPOSITORY"];
  const url = `${process.env["GITHUB_SERVER_URL"] ?? "https://github.com"}/${repo}/actions/runs/${id}`;
  const jobs = gh(["api", `repos/${repo}/actions/runs/${id}/jobs?per_page=${JOBS_PER_PAGE}`, "--paginate", "--jq", ".jobs[].id"], { allowFail: true });
  if (jobs === undefined) {
    console.log(`::warning::Could not read the jobs of the rehearsal ${url}, so its retries are not shown here.`);
    return 0;
  }
  const lines = [];
  for (const job of jobs.split("\n").filter(Boolean)) {
    const annotations = gh(["api", `repos/${repo}/check-runs/${job}/annotations?per_page=100`, "--paginate", "--jq", '.[] | select(.title == "Quarantined test retried" or .title == "Quarantined test not retried") | "\\(.title): \\(.message)"'], { allowFail: true });
    if (annotations === undefined) console.log(`::warning::Could not read the annotations of the rehearsal's job ${job} (${url}).`);
    else lines.push(...annotations.split("\n").filter(Boolean));
  }
  const summary = process.env["GITHUB_STEP_SUMMARY"];
  if (lines.length === 0) {
    if (summary) appendFileSync(summary, `The rehearsal (${url}) retried no quarantined test.\n`);
    return 0;
  }
  for (const line of lines) {
    console.log(`::warning title=Rehearsal retried a quarantined test::${line} (rehearsal ${url})`);
    if (summary) appendFileSync(summary, `- The rehearsal (${url}): ${line}\n`);
  }
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, ...args] = process.argv.slice(2);
  if (command === "check") {
    const problems = entryProblems(JSON.parse(readFileSync(quarantineFile, "utf8")));
    for (const problem of problems) console.error(`::error::.github/quarantine.json: ${problem}`);
    process.exit(problems.length > 0 ? 1 : 0);
  } else if (command === "stale") {
    const entries = JSON.parse(readFileSync(quarantineFile, "utf8"));
    issueStates(entries);
    for (const entry of entries) if (isExpired(entry)) console.log(expiredWarning(entry));
  } else if (command === "rehearsed" && args.length === 1) {
    process.exit(rehearsed(args[0]));
  } else if ((command === "retry" || command === "plan") && args.length > 0) {
    process.exit(await retry(args, { dryRun: command === "plan" }));
  } else if (command === "shard" && args.length <= 1) {
    process.exit(await shard(args[0]));
  } else if (command === "judge" && args.length > 1) {
    process.exit(await judge(args[0], args.slice(1)));
  } else {
    console.error("usage: quarantine.mjs check | stale | shard [<report>] | rehearsed <run id> | retry|plan [--also <check>]... <run id>... | judge <run id> <job id>...");
    process.exit(2);
  }
}
