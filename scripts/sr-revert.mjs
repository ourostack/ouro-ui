// Which commit broke the screen-reader lane? (.github/workflows/screen-reader-revert.yml, the decide job.)
// Main's pushes take turns on the lane, one at a time, and a newer push takes the place of one still waiting
// (screen-reader.yml), so a run answers for every commit since the last one that passed. A failed run therefore
// says that one of those commits broke the lane, not that its own did. This reads main's recent commits, what
// the lane said about each, and does the one next thing that brings the answer closer:
//
//   - rerun a commit whose failed step has failed there only once, since a failure can be the runner's;
//   - run the lane on a commit it skipped, going back from a failure one commit at a time. Going back by halves would be
//     quicker, but a skipped commit can fix an earlier break, and then halves lead to that one and not to today's;
//   - name the pull request to revert, once the commit right before the broken one has passed and a commit from an hour
//     after the break was certain, or main's newest until then, still fails, so none before it fixed the break;
//   - open an issue for a person, when the runs can't say which commit it was, before anything else it does;
//   - or nothing: a run it needs is still going, or a revert is open already.
//
// It follows one failed step at a time, by the spec and test the lane's log names: a run that fails only elsewhere passed
// that step, if the step ran there. One that didn't run, such as a test renamed since, says nothing. So a second break neither hides the first one's fix nor is taken for the first. It does take a step that
// fails on two commits for one break, though a commit between them could have fixed it and another broken it again: to
// know, it would have to run every commit between, and a busy main lands them faster than that.
//
// It starts one run at a time, so the search never holds more than one Mac beside the pushes' own.
//
// Each run it starts comes back here when it ends, so it never waits for one.
//
//   node scripts/sr-revert.mjs   in GitHub Actions: GH_REPO, RUN_ID, and GH_TOKEN with actions: write and issues: write
import { execFileSync } from "node:child_process";
import { appendFileSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { classify } from "./sr-classify.mjs";

const lane = "screen-reader.yml";
const stuckLabel = "screen-reader-stuck";

/** How many of main's commits it looks back over, and how many of the lane's runs it lists. */
export const WINDOW = 100;

/** How long after a break is certain a commit still counts as one that may have fixed it. Without a limit, a busy main, which always has a newer commit, would never be judged. */
const GRACE = 60 * 60 * 1000;

/** The name screen-reader.yml gives a dispatched run, whose own commit is main's tip and not the one it tests. */
export const dispatchTitle = (sha) => `Screen reader at ${sha}`;

/** The commit a run of the lane tested. */
export const testedSha = (run) => (run.event === "workflow_dispatch" ? (/^Screen reader at ([0-9a-f]{40})$/.exec(run.display_title ?? "")?.[1] ?? null) : run.head_sha);

const failed = (conclusion) => ["failure", "timed_out", "startup_failure"].includes(conclusion);

/**
 * What the lane's runs say about one commit: `{ state, run }`, where `run` is the run to rerun or to point at.
 * Each run carries `failures`, how many of its attempts failed (a cancelled one says nothing), and `finding`,
 * whether its last attempt had an accessibility finding.
 *
 * - `passed`: a run passed.
 * - `running`: a run is going or waiting.
 * - `broken`: it failed twice, the last time on an accessibility finding.
 * - `failed-once`: it failed, and nothing has tried it again.
 * - `unclear`: it failed twice, the last time for another reason, or a run asked for it ended with no verdict.
 * - `untested`: no run, or only one that a newer push took the place of.
 */
export function stateOf(runs) {
  const done = runs.filter((run) => run.status === "completed");
  const pick = (state, test, from = done) => {
    const run = from.find(test);
    return run && { state, run };
  };
  return (
    pick("passed", (run) => run.conclusion === "success") ??
    pick("running", () => true, runs.filter((run) => run.status !== "completed")) ??
    pick("broken", (run) => failed(run.conclusion) && run.failures > 1 && run.finding) ??
    pick("failed-once", (run) => failed(run.conclusion) && run.failures <= 1) ??
    pick("unclear", (run) => failed(run.conclusion) || run.event === "workflow_dispatch") ?? { state: "untested", run: null }
  );
}

/** The steps that failed on an accessibility finding in any attempt: a runner's failure after one doesn't answer it. */
const findingsOf = (run) => (run.reports ?? []).flatMap((report) => report.failed);

/**
 * What the lane says about one step on a commit: the commit's state, but `passed` when the step ran and passed in a run
 * that failed elsewhere, `broken` only when that step itself had an accessibility finding in two attempts, and `once`
 * when three failed attempts gave it one finding.
 */
export function stateOfStep({ state, run }, step) {
  if (!["broken", "unclear", "failed-once"].includes(state) || !run?.reports) return state;
  const reports = run.reports.filter(({ reader }) => step.startsWith(`[${reader}]`)).sort((a, b) => b.attempt - a.attempt);
  const ran = reports.find((report) => report.passed.includes(step) || report.failed.includes(step));
  if (ran?.passed.includes(step)) return "passed";
  if (ran) return reports.filter((report) => report.failed.includes(step)).length > 1 ? "broken" : run.failures < 3 ? "failed-once" : "once";
  return state === "failed-once" && !reports.some((report) => report.complete) ? state : "unclear";
}

/** The next step towards knowing what the lane says about `commit`, which has not passed; null when its runs are done. */
function settle(commit) {
  if (commit.state === "running") return { action: "none", why: `the lane is still running on ${commit.sha}` };
  if (commit.state === "failed-once") return { action: "rerun", commit };
  if (commit.state === "untested") return { action: "check", commit };
  return null;
}

/**
 * What to do next about one failed step, from main's commits oldest first, each `{ sha, state, run, landed }` with that step's state:
 * `{ action: "rerun", commit }`, `{ action: "check", commit }`, `{ action: "revert", commit, before }`,
 * `{ action: "stuck", commits, why }` when the runs can't say which of `commits` it was, or `{ action: "none", why }`.
 *
 * `reverted` is where the merged revert of the first break since the last pass is. It needs no pass before it: a later
 * commit is judged from it, and when the lane fails on the revert itself, nothing here can say why.
 */
export function decide(commits, { reverted = -1 } = {}) {
  const passed = commits.findLastIndex((commit) => commit.state === "passed");
  const from = reverted === -1 ? passed + 1 : reverted;
  const at = commits.findIndex((commit, index) => index >= from && commit.state === "broken");
  if (at === -1) {
    const first = commits.slice(from).find((commit) => ["running", "failed-once"].includes(commit.state));
    if (first) return settle(first);
    const once = commits.findLastIndex((commit, index) => index >= from && commit.state === "once");
    if (once !== -1) return { action: "stuck", commits: commits.slice(from, once + 1), why: `three attempts on ${commits[once].sha} failed, and it only in one of them` };
    return { action: "none", why: "no commit since the last pass has failed the lane twice on an accessibility finding" };
  }
  // A revert undoes only the first break, so any commit after that one can be why the lane still fails.
  const suspects = commits.slice(reverted === -1 ? from : passed + 2, at + 1);
  const unjudged = (commit) => `its run on ${commit.sha} ended with no verdict on it`;
  if (passed === -1) return { action: "stuck", commits: suspects, why: "it has not passed on any commit that this looks back to, so an older one may have broken it" };
  if (at > from) return settle(commits[at - 1]) ?? { action: "stuck", commits: suspects, why: unjudged(commits[at - 1]) };
  if (reverted !== -1) return { action: "stuck", commits: suspects, why: `it still fails on ${commits[at].sha}, the revert of the commit that broke it first` };

  // A later commit may have fixed this break, so a run that covers every commit up to the limit has to fail on it too.
  const broken = commits[at];
  const limit = Date.parse(broken.run?.updated_at) + GRACE;
  const last = commits.findLastIndex((commit, index) => index === at || (index > at && !(commit.landed > limit)));
  const covering = commits.slice(last);
  if (covering.some((commit) => commit.state === "broken")) return { action: "revert", commit: broken, before: commits[passed] };
  const next = covering.find((commit) => ["running", "failed-once"].includes(commit.state)) ?? covering.findLast((commit) => commit.state === "untested");
  return next ? settle(next) : { action: "stuck", commits: commits.slice(at, last + 1), why: unjudged(commits[last]) };
}

/** The pull requests among `pulls` that revert `number`, by the words GitHub's revert and this workflow's put in their bodies. */
export const revertsOf = (pulls, number) => pulls.filter((pull) => new RegExp(`\\breverts (?:[\\w.-]+/[\\w.-]+)?#${number}\\b`, "i").test(pull.body ?? ""));

/** The step a line of the lane's log names after `mark`, as `[reader] spec › test`, without the line number, which moves between commits. */
const stepIn = (line, mark) => {
  const [, project, file, title] = new RegExp(`^\\s+${mark}(\\[\\w+\\]) › (.+?):\\d+:\\d+ › (.+?)(?: \\([\\d.]+[a-z]+\\))?[\\s─]*$`).exec(line) ?? [];
  return project && `${project} ${basename(file.replaceAll("\\", "/"))} › ${title}`;
};

/**
 * The reports in the lane's downloaded `sr-attempt-` artifacts, one for each screen reader and attempt:
 * `{ reader, attempt, class, failed, passed, complete }`. `failed` are the steps with an accessibility finding and
 * `passed` those that ran and passed. `complete` is whether the lane got through all its steps, so that one it doesn't
 * name isn't there.
 */
export function reportsIn(folder) {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name === "sr-class.txt")
    .map((entry) => {
      const [, artifact] = entry.parentPath.slice(folder.length).split(/[\\/]/);
      const text = readFileSync(join(entry.parentPath, entry.name), "utf8");
      const log = join(entry.parentPath, "sr.log");
      const lines = existsSync(log) ? readFileSync(log, "utf8").split(/\r?\n/) : [];
      const reader = artifact.split("-")[2];
      // The setup's steps belong to neither reader.
      const named = (mark, from = lines) => [...new Set(from.map((line) => stepIn(line, mark)).filter(Boolean).map((step) => (step.startsWith(`[${reader}]`) ? step : `[${reader}] ${step}`)))];
      const all = named("");
      const verdict = /^SR_CLASS=(.*)$/m.exec(text)?.[1].trim();
      // One finding makes the whole log `accessibility`, so a step the runner failed beside it is told apart by its own error.
      const starts = lines.flatMap((line, index) => (stepIn(line, "\\d+\\) ") ? [index] : []));
      // A step's own output, with its first utterance, comes between the result line before it and its own.
      const spoke = (step) => {
        const at = lines.findIndex((line) => stepIn(line, "(?:✘|x)\\s+\\d+ ") === step);
        const before = lines.slice(0, at).findLastIndex((line) => stepIn(line, "\\S+\\s+\\d+ "));
        return at === -1 || lines.slice(before + 1, at).some((line) => line.includes("[sr] first utterance:"));
      };
      const byRunner = (start, next) => {
        const block = lines.slice(start, next ?? lines.findIndex((line, at) => at > start && /^ {2}\d+ failed$/.test(line)));
        return classify([...block, ...(spoke(stepIn(lines[start], "\\d+\\) ")) ? ["[sr] first utterance:"] : [])].join("\n"), 1) === "infrastructure";
      };
      const runners = new Set(starts.flatMap((start, n) => (byRunner(start, starts[n + 1]) ? named("\\d+\\) ", [lines[start]]) : [])));
      const findings = all.filter((step) => !runners.has(step));
      return {
        reader,
        class: verdict,
        attempt: Number(/^SR_ATTEMPT=(\d+)/m.exec(text)?.[1]),
        // A finding the log doesn't name is a step of its own.
        failed: verdict !== "accessibility" ? [] : findings.length ? findings : all.length ? all : [`[${reader}] a step the log doesn't name`],
        passed: named("(?:✓|ok)\\s+\\d+ "),
        complete: ["accessibility", "pass"].includes(verdict) && lines.length > 0 && !runners.size && !lines.some((line) => /^\s+\d+ (did not run|interrupted)\b/.test(line)),
      };
    });
}

/**
 * Opens one issue for a person when the runs can't name the commit, or brings the open one up to date in place, so a
 * main that keeps failing adds no comment for each push. Once the lane has passed since that issue, the failure is a new
 * one and gets an issue of its own. With no pass in view, the open issue still names the older suspects, so it keeps its
 * text and gains only the steps it doesn't list.
 * Returns its URL.
 */
async function tellPerson({ gh, read, repo, trigger, passed, stuck }) {
  const since = `The last commit it passed on: ${passed ?? "none that this looks back to"}`;
  const title = "Screen-reader lane: main is failing and no commit could be named";
  const section = ({ step, commits, why }) =>
    [`### ${step}`, `Why: ${why}.`, `It is one of these commits, oldest first:\n${commits.map((commit) => `- ${commit.sha}${commit.run ? ` (${commit.state}: ${commit.run.html_url})` : ""}`).join("\n")}`].join("\n\n");
  const body = [
    "The screen-reader lane fails on main, and its runs can't say which commit broke it. Nothing was reverted for what is listed here.",
    ...stuck.map(section),
    since,
    `The newest run judged: ${trigger.html_url}`,
    "Find the commit from the runs' reports and revert or fix it (docs/guides/screen-reader-lane.md), then close this issue once the lane passes on main.",
  ].join("\n\n");
  const headings = (text) => text.split("\n").filter((line) => line.startsWith("### ")).sort().join("\n");
  gh(["label", "create", stuckLabel, "--repo", repo, "--force", "--color", "D93F0B", "--description", "The screen-reader lane fails on main and a person has to find the commit"]);
  const [open] = await read(["issue", "list", "--repo", repo, "--state", "open", "--label", stuckLabel, "--json", "url,number,body"]);
  const create = () => gh(["issue", "create", "--repo", repo, "--title", title, "--label", stuckLabel, "--body", body]).trim();
  if (!open) return create();
  const update = (text) => {
    gh(["issue", "edit", String(open.number), "--repo", repo, "--body", text]);
    // An edit notifies no one, so a change in what fails says so.
    if (headings(open.body.replaceAll("\r", "")) !== headings(text)) gh(["issue", "comment", String(open.number), "--repo", repo, "--body", `What fails has changed, and the description is up to date:\n\n${headings(text).replaceAll("### ", "- ")}`]);
    return open.url;
  };
  if (!passed) {
    const listed = headings(open.body.replaceAll("\r", "")).split("\n");
    const added = stuck.filter(({ step }) => !listed.includes(`### ${step}`));
    return added.length ? update([open.body, ...added.map(section)].join("\n\n")) : open.url;
  }
  if (!open.body.includes(since)) {
    const url = create();
    gh(["issue", "close", String(open.number), "--repo", repo, "--comment", `The lane has passed on main since. What fails now is ${url}.`]);
    return url;
  }
  return update(body);
}

/**
 * Reads the runs, decides and acts. `gh` and `git` run a command with an argument list and return its output,
 * or throw. Returns `{ action, pr, sha }`, with a pull request only for a revert, and throws when GitHub doesn't answer.
 */
export async function run({ gh, git, repo, runId, sleep = (seconds) => delay(seconds * 1000), log = console.log }) {
  const read = async (args) => {
    for (let tries = 1; ; tries += 1) {
      try {
        return JSON.parse(gh(args));
      } catch (error) {
        if (tries === 3) throw error;
        await sleep(5);
      }
    }
  };
  const api = (path) => read(["api", `repos/${repo}/${path}`]);
  /** Asks `ask` again every ten seconds, up to `tries` times, until it answers. */
  const until = async (what, tries, ask) => {
    for (let n = 1; n <= tries; n += 1) {
      const answer = await ask();
      if (answer) return answer;
      if (n < tries) await sleep(10);
    }
    throw new Error(`Gave up waiting for ${what}.`);
  };

  // A dispatched run starts this from its own last job, so it is about to end.
  const trigger = await until(`run ${runId} to end`, 30, async () => {
    const found = await api(`actions/runs/${runId}`);
    return found.status === "completed" && found;
  });
  if (!trigger.path?.startsWith(`.github/workflows/${lane}`) || trigger.head_branch !== "main" || !["push", "workflow_dispatch"].includes(trigger.event)) {
    log(`Run ${runId} is no push or dispatched run of the lane on main, so there is nothing to decide.`);
    return { action: "none" };
  }

  const landed = new Map(git(["log", "--first-parent", "-n", String(WINDOW), "--format=%H %ct"]).trim().split("\n").reverse().map((line) => [line.split(" ")[0], Number(line.split(" ")[1]) * 1000]));
  const shas = [...landed.keys()];
  const newest = new Set(shas.slice(-20));
  const list = async (event) => (await api(`actions/workflows/${lane}/runs?branch=main&event=${event}&per_page=${WINDOW}`)).workflow_runs;
  // GitHub now and then answers with a list weeks old (#7816), in which every recent commit looks skipped.
  const pushes = await until("a current list of the lane's runs", 4, async () => {
    const runs = await list("push");
    return runs.some((found) => newest.has(found.head_sha)) && runs;
  });
  const runs = new Map([...pushes, ...(await list("workflow_dispatch")), trigger].map((found) => [found.id, found]));
  const history = shas.map((sha) => ({ sha, runs: [...runs.values()].filter((found) => testedSha(found) === sha) }));
  const passed = history.findLastIndex((commit) => stateOf(commit.runs).state === "passed");

  /** A failed run, read again by its id, with how often it failed and what its reports say. */
  const detail = async (listed) => {
    if (listed.status !== "completed" || !failed(listed.conclusion)) return listed;
    const found = await api(`actions/runs/${listed.id}`);
    if (found.status !== "completed" || !failed(found.conclusion)) return found;
    let failures = 1;
    for (let n = 1; n < found.run_attempt; n += 1) if (failed((await api(`actions/runs/${found.id}/attempts/${n}`)).conclusion)) failures += 1;
    const folder = mkdtempSync(join(tmpdir(), "sr-revert-"));
    try {
      const { artifacts } = await api(`actions/runs/${found.id}/artifacts?per_page=100`);
      const reports = artifacts.some((artifact) => artifact.name.startsWith("sr-attempt-") && !artifact.expired);
      if (reports) gh(["run", "download", String(found.id), "--repo", repo, "--pattern", "sr-attempt-*", "--dir", folder]);
      const read = reportsIn(folder);
      return { ...found, failures, reports: read, finding: read.some((report) => report.class === "accessibility") };
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  };
  const commits = [];
  for (const [index, { sha, runs: found }] of history.entries()) {
    const read = [];
    for (const one of found) read.push(index > passed ? await detail(one) : one);
    commits.push({ sha, landed: landed.get(sha), ...stateOf(read) });
  }
  log(`Since the last pass (${shas[passed] ?? `none in main's last ${shas.length} commits`}):`);
  for (const { sha, state, run: found } of commits.slice(passed + 1)) log(`- ${sha} ${state}${found ? ` ${found.html_url}` : ""}`);

  /** What to do next about one step: decide's answer, with the pull request, once GitHub's list of reverts has been read too. */
  const nextFor = async (step) => {
    const states = commits.map((commit) => ({ ...commit, state: stateOfStep(commit, step) }));
    const next = decide(states);
    const last = states.findLastIndex((commit) => commit.state === "passed");
    const broken = states[last + 1];
    if (last === -1 || broken?.state !== "broken") return next;
    const merged = (await api(`commits/${broken.sha}/pulls`)).filter((pull) => pull.merged_at);
    const pr = (merged.find((pull) => pull.merge_commit_sha === broken.sha) ?? merged[0])?.number;
    if (!pr) return next.action === "revert" ? { action: "stuck", commits: [broken], why: "no merged pull request made this commit, so there is none to revert" } : next;
    const fields = ["--state", "all", "--limit", "100", "--json", "number,state,body,mergeCommit"];
    const reverts = revertsOf([...(await read(["pr", "list", "--repo", repo, "--label", "red-main-fix", ...fields])), ...(await read(["pr", "list", "--repo", repo, ...fields]))], pr);
    const open = reverts.find((pull) => pull.state === "OPEN");
    if (open) return { action: "none", why: `#${open.number} already reverts #${pr}` };
    const done = reverts.filter((pull) => pull.state === "MERGED");
    const at = Math.max(-1, ...done.map((pull) => shas.indexOf(pull.mergeCommit?.oid)));
    if (at !== -1) return decide(states, { reverted: at });
    if (done.length) return { action: "none", why: `#${done[0].number} already reverts #${pr}` };
    if (reverts.length && next.action === "revert") return { action: "stuck", commits: [broken], why: `#${reverts[0].number}, which reverts #${pr}, was closed without merging, and the break is still there` };
    return { ...next, pr };
  };

  const recent = commits.slice(passed + 1);
  const steps = new Set(recent.filter(({ state }) => state === "broken").flatMap(({ run: found }) => findingsOf(found)));
  const answers = [];
  for (const step of steps) {
    const answer = { ...(await nextFor(step)), step };
    log(`${step}: ${answer.action}${answer.why ? `, ${answer.why}` : ""}`);
    answers.push(answer);
  }
  // A person hears of a step nobody can place at once: on a busy main there is always one more thing to try.
  const stuck = answers.filter(({ action }) => action === "stuck");
  if (stuck.length) {
    const url = await tellPerson({ gh, read, repo, trigger, passed: shas[passed], stuck });
    log(`::warning::The lane's runs can't say which commit broke it, so nothing is reverted for ${stuck.map(({ step }) => step).join(", ")}: ${url}`);
  }
  // A newer failure still gets its retry, unless every step that failed there has its answer above.
  const retry = recent.findLast(({ state, run: found }) => state === "failed-once" && !(findingsOf(found).length && findingsOf(found).every((step) => steps.has(step))));
  const pick = (...actions) => answers.find(({ action }) => actions.includes(action));
  let next = pick("revert") ?? pick("rerun", "check") ?? (answers.length && retry ? settle(retry) : stuck[0]) ?? answers[0] ?? decide(commits);

  // One a newer pass made pointless still holds its Mac, and its end starts this again.
  const going = [...runs.values()].find((found) => found.status !== "completed" && (found.event === "workflow_dispatch" || found.run_attempt > 1));
  if (going && ["rerun", "check"].includes(next.action)) next = { action: "none", why: `${going.html_url} is still going, and one run at a time is enough` };

  if (next.action === "none") {
    log(`::notice::Nothing to revert now: ${next.why}.`);
  } else if (next.action === "rerun") {
    const { sha, run: once } = next.commit;
    gh(["run", "rerun", String(once.id), "--repo", repo, "--failed"]);
    await until(`the rerun of ${once.id} to show`, 12, async () => (await api(`actions/runs/${once.id}`)).run_attempt > once.run_attempt);
    log(`::notice::The lane failed on ${sha}; its failed jobs run once more, and their end decides.`);
  } else if (next.action === "check") {
    const { sha } = next.commit;
    gh(["workflow", "run", lane, "--repo", repo, "--ref", "main", "-f", `source_sha=${sha}`]);
    // The next decision has to see this run, or it would start another for the same commit.
    await until(`the lane's run on ${sha} to show`, 12, async () => (await list("workflow_dispatch")).some((found) => testedSha(found) === sha && !runs.has(found.id)));
    log(`::notice::The lane skipped ${sha} and fails on a later commit, so it runs there now, and its end decides.`);
  } else if (next.action === "revert") {
    return { action: "revert", step: next.step, pr: next.pr, sha: next.commit.sha, before: next.before.sha, url: next.commit.run.html_url };
  }
  return { action: next.action, sha: next.commit?.sha };
}

async function main() {
  const command = (name) => (args) => execFileSync(name, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "inherit"] });
  try {
    const result = await run({ gh: command("gh"), git: command("git"), repo: process.env["GH_REPO"], runId: process.env["RUN_ID"] });
    if (result.action === "revert") {
      for (const key of ["pr", "sha", "before", "url", "step"]) appendFileSync(process.env["GITHUB_OUTPUT"], `${key}=${result[key]}\n`);
      const line = `A step of the lane failed twice on ${result.sha} after passing on ${result.before}, the commit before: reverting #${result.pr}. The step: ${result.step}.`;
      console.log(line);
      appendFileSync(process.env["GITHUB_STEP_SUMMARY"], `${line}\n`);
    }
    return 0;
  } catch (error) {
    console.log(`::error::${String(error?.message ?? error).split("\n")[0]}`);
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main();
