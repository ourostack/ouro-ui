// The headroom rule for Vitest browser shards: a test that takes more than half its own timeout
// fails the run, so a test near its budget shows on the pull request that adds it, not later on a
// loaded shard (a home headline test took about 17 s against a 15 s budget, passed on a quiet
// runner and timed out on main's shards). The tests that already exceed it are named in
// .github/headroom.json, each with a reason and an owner; the run fails a test over half that
// is not named there, and a name whose test file or title is gone from the source is stale.
// Run times are too noisy to judge staleness from, so staleness is read from the source.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const exemptionsPath = join(dirname(fileURLToPath(import.meta.url)), "..", ".github", "headroom.json");

/** The named exemptions, `[{ test, reason, owner }]`, where `test` is `<project> <file> > <full name>`. */
export const readExemptions = (path = exemptionsPath) => JSON.parse(readFileSync(path, "utf8"));

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The exemptions whose test file is gone, or whose title no longer appears in it. */
export function staleExemptions(exemptions, base = root) {
  return exemptions.flatMap(({ test }) => {
    const file = test.match(/(\S+\.test\.(?:tsx?|mjs))/)?.[1];
    const title = test.split(" > ").at(-1).split("*").sort((a, b) => b.length - a.length)[0];
    const parts = [title.slice(0, 20), title.slice(-20)];
    const source = file && existsSync(join(base, file)) ? readFileSync(join(base, file), "utf8") : null;
    return source && parts.some((part) => source.includes(part)) ? [] : [`[ouro-ui] Headroom: ${test} names a test that is gone. Fix: remove its exemption from .github/headroom.json.`];
  });
}

const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`;
export const MAX_RUNNER_FACTOR = 1.5;

/** The runner's relative speed from the reporter's timer intervals, capped like the latency harness. */
export function runnerFactor(intervals, intervalMs = 250) {
  const measured = intervals.filter((value) => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
  if (measured.length < 3 || !Number.isFinite(intervalMs) || intervalMs <= 0) return 1;
  const middle = measured.length / 2;
  const median = measured.length % 2 ? measured[Math.floor(middle)] : (measured[middle - 1] + measured[middle]) / 2;
  return Math.round(Math.min(MAX_RUNNER_FACTOR, Math.max(1, median / intervalMs)) * 100) / 100;
}

// Vitest names a browser project's tests with the browser in parentheses after the project's own
// name (a project named "site" reports as "site (chromium)"), so an exemption naming an explicit
// project has to carry that suffix or it never matches a real test name and silently stops working.
/** The exemptions whose explicit (non-`*`) project name is missing Vitest's own `(browser)` suffix. */
export function unsuffixedProjectExemptions(exemptions) {
  return exemptions.flatMap(({ test }) => {
    const file = test.match(/(\S+\.test\.(?:tsx?|mjs))/)?.[1];
    if (!file) return [];
    const project = test.slice(0, test.indexOf(file)).trim();
    return project === "*" || /\s\([a-z]+\)$/.test(project)
      ? []
      : [`${test} in .github/headroom.json names the project "${project}", which Vitest never reports as is for a browser project. Fix: add the browser Vitest appends, such as "${project} (chromium)".`];
  });
}

const issuePattern = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/issues\/\d+$/;

/** Whether an exemption names its test, a reason and an owner, and has a well-formed issue URL and expiry where given. */
export const exemptionProblems = (exemptions) =>
  exemptions.flatMap((entry) => {
    const problems = ["test", "reason", "owner"].filter((field) => typeof entry[field] !== "string" || entry[field].trim() === "").map((field) => `${entry.test ?? "An exemption"} in .github/headroom.json has no ${field}.`);
    if (entry.issue !== undefined && (typeof entry.issue !== "string" || !issuePattern.test(entry.issue))) problems.push(`${entry.test ?? "An exemption"} in .github/headroom.json has an issue that is not a GitHub issue URL (https://github.com/<owner>/<repo>/issues/<number>).`);
    if (entry.expiry !== undefined && (typeof entry.expiry !== "string" || Number.isNaN(Date.parse(entry.expiry)))) problems.push(`${entry.test ?? "An exemption"} in .github/headroom.json has an expiry that is not an ISO 8601 date-time.`);
    return problems;
  });

/** Whether an exemption's expiry has passed. An exemption with no expiry never does. */
export const isExpired = (entry, now = new Date()) => typeof entry.expiry === "string" && !Number.isNaN(Date.parse(entry.expiry)) && new Date(entry.expiry).getTime() <= now.getTime();

/** The warning for an exemption whose expiry has passed: it stops exempting its test. */
export const expiredWarning = (entry) => `[ouro-ui] Headroom: ${entry.test} in .github/headroom.json has an expiry (${entry.expiry}) that has passed. Fix: renew the expiry or remove the exemption.`;

/** The exemptions whose expiry has passed, as `expiredWarning` messages: reported wherever this runs, like a stale exemption. */
export const expiredExemptions = (exemptions, now = new Date()) => exemptions.filter((entry) => isExpired(entry, now)).map(expiredWarning);

/**
 * The problems of one run. `tests` are `{ name, durationMs, timeoutMs }`; a test over half its timeout
 * fails unless exempt. A stale exemption is found by `staleExemptions`. An exemption whose expiry has
 * passed (`expiredExemptions`) no longer exempts its test either, so a breach it once covered shows again.
 */
export function headroomProblems(tests, exemptions, now = new Date(), speed = 1) {
  const current = exemptions.filter((entry) => !isExpired(entry, now));
  const patterns = current.map(({ test }) => new RegExp(`^${test.split("*").map((piece) => piece.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`));
  const named = { has: (name) => patterns.some((pattern) => pattern.test(name)) };
  const problems = exemptionProblems(exemptions);
  for (const { name, durationMs, timeoutMs } of tests) {
    const adjusted = durationMs / speed;
    const over = adjusted > timeoutMs / 2;
    if (over && !named.has(name)) {
      const calibration = speed > 1 ? ` (${seconds(adjusted)} at runner speed ${speed}×)` : "";
      problems.push(`[ouro-ui] Headroom: ${name} took ${seconds(durationMs)}${calibration} against a budget of ${seconds(timeoutMs)}; a test over half its budget can time out on a loaded shard. Fix: make it faster, or name it in .github/headroom.json with a reason and an owner.`);
    }
  }
  return problems;
}

/** The reason on a `headroom: <reason>` line of the description, or null when there is none or it is under ten characters. */
export function headroomReason(body) {
  for (const [, reason] of body.matchAll(/^[ \t]*headroom:[ \t]*(.*?)[ \t]*$/gim)) if (reason.length >= 10) return reason;
  return null;
}

/**
 * The exemption count only goes down: a head file with more entries than the base's (a wildcard entry counts once)
 * fails unless the pull request's description has a `headroom: <reason>` line.
 */
export function ratchetProblems({ base, head, body }) {
  if (head.length <= base.length || headroomReason(body) !== null) return [];
  return [`[ouro-ui] Headroom: .github/headroom.json grows from ${base.length} to ${head.length} exemptions. Fix: make the test faster instead, or put "headroom: <why it cannot be>" on its own line in the pull request's description.`];
}

/** The files a pull request changes, from `HEADROOM_CHANGED` (one path per line), or null where the run judges every test. */
export function changedFiles(value) {
  const files = (value ?? "").split("\n").map((line) => line.trim()).filter(Boolean);
  return files.length === 0 ? null : new Set(files);
}

/** The events whose runs only report a breach: a pull request fails it, and the others (main, the merge queue, a schedule) file it. */
export const reportOnly = (event) => event !== undefined && event !== "" && event !== "pull_request";

/**
 * Judges one run. `tests` are `{ name, file, durationMs, timeoutMs }`; on a pull request (`changed` set) only tests in
 * its changed files count. `failures` fail the run; on a report-only `event` a breach is a `warnings` annotation
 * (and one `breaches` line) instead, while a malformed, stale, unsuffixed or expired exemption fails everywhere.
 */
export function judge({ tests, exemptions, event, changed, now = new Date(), speed = 1 }) {
  const judged = changed ? tests.filter(({ file }) => changed.has(file)) : tests;
  const breaches = headroomProblems(judged, exemptions, now, speed).filter((problem) => !exemptionProblems(exemptions).includes(problem));
  const failures = [...exemptionProblems(exemptions), ...staleExemptions(exemptions), ...unsuffixedProjectExemptions(exemptions), ...expiredExemptions(exemptions, now)];
  if (!reportOnly(event)) return { failures: [...failures, ...breaches], warnings: [], breaches: [] };
  return { failures, warnings: breaches.map((breach) => `::warning title=Headroom::${breach}`), breaches };
}
