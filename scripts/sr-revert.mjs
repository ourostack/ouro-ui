// Which commit broke the screen-reader lane? (.github/workflows/screen-reader-revert.yml, the decide job.)
// Main's pushes take turns on the lane, one at a time, and a newer push takes the place of one still waiting
// (screen-reader.yml), so a run answers for every commit since the last one that passed. A failed run therefore
// says that one of those commits broke the lane, not that its own did. This reads main's recent commits, what
// the lane said about each, and does the one next thing that brings the answer closer:
//
//   - rerun a commit that has failed only once, since a failure can be the runner's;
//   - run the lane on a commit it skipped, going back from a failure one commit at a time. Going back by halves would be
//     quicker, but a skipped commit can fix an earlier break, and then halves lead to that one and not to today's;
//   - name the pull request to revert, once the commit right before the broken one has passed and every commit that landed
//     up to an hour after the break was certain is broken too, so none of them fixed it;
//   - open an issue for a person, when the runs can't say which commit it was;
//   - or nothing: a run it needs is still going, or a revert is open already.
//
// It starts one run at a time, so the search never holds more than one Mac beside the pushes' own.
//
// Each run it starts comes back here when it ends, so it never waits for one.
//
//   node scripts/sr-revert.mjs   in GitHub Actions: GH_REPO, RUN_ID, and GH_TOKEN with actions: write and issues: write
import { execFileSync } from "node:child_process";
import { appendFileSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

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

/** The next step towards knowing what the lane says about `commit`, which has not passed; null when it is broken, and so known. */
function settle(commit) {
  if (commit.state === "running") return { action: "none", why: `the lane is still running on ${commit.sha}` };
  if (commit.state === "failed-once") return { action: "rerun", commit };
  if (commit.state === "untested") return { action: "check", commit };
  return null;
}

/**
 * The next step, from main's commits oldest first, each `{ sha, state, run, landed }`:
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
    return (first && settle(first)) ?? { action: "none", why: "no commit since the last pass has failed the lane twice on an accessibility finding" };
  }
  // A revert undoes only the first break, so any commit after that one can be why the lane still fails.
  const suspects = commits.slice(reverted === -1 ? from : passed + 2, at + 1);
  const unjudged = (commit) => `its run on ${commit.sha} twice ended with no verdict on the components`;
  if (passed === -1) return { action: "stuck", commits: suspects, why: "it has not passed on any commit before them that this looks back to" };
  if (at > from) return settle(commits[at - 1]) ?? { action: "stuck", commits: suspects, why: unjudged(commits[at - 1]) };
  if (reverted !== -1) return { action: "stuck", commits: suspects, why: `it still fails on ${commits[at].sha}, the revert of the commit that broke it first` };

  // A later commit may have fixed this break. The newest goes first, since a pass there ends the search at once.
  const broken = commits[at];
  const limit = Date.parse(broken.run?.updated_at) + GRACE;
  const later = commits.slice(at + 1).filter((commit) => !(commit.landed > limit));
  for (const commit of later.toReversed()) {
    const step = settle(commit);
    if (step) return step;
  }
  const unclear = later.find((commit) => commit.state === "unclear");
  if (unclear) return { action: "stuck", commits: [broken, ...later], why: unjudged(unclear) };
  return { action: "revert", commit: broken, before: commits[passed] };
}

/** The pull request among `pulls` that reverts `number`, by the words GitHub's revert and this workflow's put in its body. */
export const revertOf = (pulls, number) => pulls.find((pull) => new RegExp(`\\breverts (?:[\\w.-]+/[\\w.-]+)?#${number}\\b`, "i").test(pull.body ?? ""));

/** Whether a report of `attempt` in the lane's downloaded artifacts has an accessibility finding: one an earlier attempt left says nothing. */
export function hasFinding(folder, attempt) {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name === "sr-class.txt")
    .map((entry) => readFileSync(join(entry.parentPath, entry.name), "utf8").split(/\r?\n/))
    .some((lines) => lines.includes(`SR_ATTEMPT=${attempt}`) && lines.includes("SR_CLASS=accessibility"));
}

/**
 * Opens one issue for a person when the runs can't name the commit, or brings the open one up to date in place, so a
 * main that keeps failing adds no comment for each push. Once the lane has passed since that issue, the failure is a new
 * one and gets an issue of its own. Returns its URL.
 */
async function tellPerson({ gh, read, repo, trigger, passed, commits, why }) {
  const since = `The last commit it passed on: ${passed ?? "none that this looks back to"}`;
  const title = "Screen-reader lane: main is failing and no commit could be named";
  const body = [
    `The screen-reader lane fails on main, and its runs can't say which commit broke it: ${why}. Nothing was reverted.`,
    `It is one of these commits, oldest first:\n${commits.map((commit) => `- ${commit.sha}${commit.run ? ` (${commit.state}: ${commit.run.html_url})` : ""}`).join("\n")}`,
    since,
    `The newest run judged: ${trigger.html_url}`,
    "Find the commit from the runs' reports and revert or fix it (docs/guides/screen-reader-lane.md), then close this issue once the lane passes on main.",
  ].join("\n\n");
  gh(["label", "create", stuckLabel, "--repo", repo, "--force", "--color", "D93F0B", "--description", "The screen-reader lane fails on main and a person has to find the commit"]);
  const [open] = await read(["issue", "list", "--repo", repo, "--state", "open", "--label", stuckLabel, "--json", "url,number,body"]);
  const create = () => gh(["issue", "create", "--repo", repo, "--title", title, "--label", stuckLabel, "--body", body]).trim();
  if (!open) return create();
  if (!open.body.includes(since)) {
    const url = create();
    gh(["issue", "close", String(open.number), "--repo", repo, "--comment", `The lane has passed on main since. What fails now is ${url}.`]);
    return url;
  }
  gh(["issue", "edit", String(open.number), "--repo", repo, "--body", body]);
  return open.url;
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

  /** A failed run, read again by its id, with how often it failed and whether its last attempt had a finding. */
  const detail = async (listed) => {
    if (listed.status !== "completed" || !failed(listed.conclusion)) return listed;
    const found = await api(`actions/runs/${listed.id}`);
    if (found.status !== "completed" || !failed(found.conclusion)) return found;
    let failures = 1;
    for (let n = 1; n < found.run_attempt; n += 1) if (failed((await api(`actions/runs/${found.id}/attempts/${n}`)).conclusion)) failures += 1;
    if (failures === 1) return { ...found, failures };
    const folder = mkdtempSync(join(tmpdir(), "sr-revert-"));
    try {
      const { artifacts } = await api(`actions/runs/${found.id}/artifacts?per_page=100`);
      const reports = artifacts.some((artifact) => artifact.name.startsWith("screen-reader-") && !artifact.expired);
      if (reports) gh(["run", "download", String(found.id), "--repo", repo, "--pattern", "screen-reader-*", "--dir", folder]);
      return { ...found, failures, finding: hasFinding(folder, found.run_attempt) };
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

  let next = decide(commits);
  let pr = null;
  // The commit this comes down to if its break is still there: broken, with a pass right before it.
  const broken = passed !== -1 && commits[passed + 1]?.state === "broken" ? commits[passed + 1] : null;
  if (broken) {
    const merged = (await api(`commits/${broken.sha}/pulls`)).filter((pull) => pull.merged_at);
    pr = (merged.find((pull) => pull.merge_commit_sha === broken.sha) ?? merged[0])?.number;
    const fields = ["--state", "all", "--limit", "100", "--json", "number,state,body,mergeCommit"];
    const pulls = pr ? [...(await read(["pr", "list", "--repo", repo, "--label", "red-main-fix", ...fields])), ...(await read(["pr", "list", "--repo", repo, ...fields]))] : [];
    const existing = pr && revertOf(pulls, pr);
    const at = existing ? shas.indexOf(existing.mergeCommit?.oid) : -1;
    if (existing) log(`::notice::#${existing.number} (${existing.state.toLowerCase()}) already reverts #${pr}.`);
    if (at !== -1) next = decide(commits, { reverted: at });
    else if (existing && existing.state !== "CLOSED") next = { action: "none", why: `#${existing.number} already reverts #${pr}` };
    else if (existing && next.action === "revert") next = { action: "stuck", commits: [broken], why: `#${existing.number}, which reverts #${pr}, was closed without merging, and the break is still there` };
    else if (!pr && next.action === "revert") next = { action: "stuck", commits: [broken], why: "no merged pull request made this commit, so there is none to revert" };
  }

  // One a newer pass made pointless still holds its Mac, and its end starts this again.
  const going = [...runs.values()].find((found) => found.status !== "completed" && (found.event === "workflow_dispatch" || found.run_attempt > 1));
  if (going && ["rerun", "check"].includes(next.action)) next = { action: "none", why: `${going.html_url} is still going, and one run at a time is enough` };

  if (next.action === "none") {
    log(`::notice::Nothing to revert now: ${next.why}.`);
  } else if (next.action === "stuck") {
    const url = await tellPerson({ gh, read, repo, trigger, passed: shas[passed], ...next });
    log(`::warning::The lane's runs can't say which commit broke it, so nothing is reverted: ${url}`);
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
  } else {
    return { action: "revert", pr, sha: next.commit.sha, before: next.before.sha, url: next.commit.run.html_url };
  }
  return { action: next.action, sha: next.commit?.sha };
}

async function main() {
  const command = (name) => (args) => execFileSync(name, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, stdio: ["ignore", "pipe", "inherit"] });
  try {
    const result = await run({ gh: command("gh"), git: command("git"), repo: process.env["GH_REPO"], runId: process.env["RUN_ID"] });
    if (result.action === "revert") {
      for (const key of ["pr", "sha", "before", "url"]) appendFileSync(process.env["GITHUB_OUTPUT"], `${key}=${result[key]}\n`);
      const line = `The lane failed twice on ${result.sha} after passing on ${result.before}, the commit before: reverting #${result.pr}.`;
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
