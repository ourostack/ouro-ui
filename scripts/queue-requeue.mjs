// The merge queue drops an entry when its group's `ci` check fails, and a rerun does not put it back. So an
// entry that failed only because of its runner (an Ouro check or a latency shard too slow to judge, an Ouro
// check that found only pages out of time, an image that could not be pulled, a runner GitHub shut down or lost)
// lost its place until a person noticed (#7199: ourostack/ouro-ui#7344 waited eight hours in the queue, and one slow runner dropped it). This turns the pull
// request's auto-merge on again, which queues it, once for each head commit. Nothing passes unjudged: its new
// group runs every check again.
//
// It stays out, with nothing done, when anything else failed: a finding, a failed test, a cancelled job whose log
// shows a failure or cannot be read, or a required check of another workflow. So does an entry a person took out, one
// already back in the queue, one whose branch has moved since, and one this has put back before.
//
//   node scripts/queue-requeue.mjs run <run id>
//       by .github/workflows/queue-requeue.yml when a merge group's CI run ends, or by hand for one it missed.
//       Needs gh with GH_TOKEN (reads, and the comment), QUEUE_TOKEN (turns auto-merge on: a token GitHub
//       Actions made for itself starts no merge group run) and GITHUB_REPOSITORY.
//   node scripts/queue-requeue.mjs plan <run id>
//       says what run would do, and does nothing but write requeue=true to $GITHUB_OUTPUT when run would queue it.
//       Needs GH_TOKEN only, so the workflow makes the queue's token after it, for the few runs that need one.
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { RELEASE_RESERVE } from "./api-reserve.mjs";
import { buildRun, runnerFailure } from "./quarantine.mjs";

/** The pull request a merge group's branch is for, or undefined. */
export const pullOf = (branch) => /^gh-readonly-queue\/main\/pr-(\d+)-[0-9a-f]+$/.exec(branch ?? "")?.[1];

/** The mark on the comment that says a head commit was queued again. */
export const marker = (head) => `<!-- ouro-queue-requeue ${head} -->`;

/** Who GitHub names when the queue itself takes an entry out. */
const QUEUE = "github-merge-queue";

/**
 * Whether the queue dropped this group's entry for a failed check and nothing has changed since: `{ dropped, why, wait }`.
 * `wait` says the answer may still change, because GitHub has not recorded the removal yet.
 *
 * pull: { state, isDraft, isInMergeQueue, headRefOid, comments: [{ body, author }], events: [{ type, reason, actor, group }] }, oldest first.
 * group: { sha, parents } of the merge group's commit.
 */
export function entryState(pull, group) {
  if (pull.state !== "OPEN") return { dropped: false, why: `it is ${pull.state.toLowerCase()}` };
  if (pull.isDraft) return { dropped: false, why: "it is a draft" };
  if (pull.isInMergeQueue) return { dropped: false, wait: true, why: "it is in the queue" };
  const last = pull.events.at(-1);
  if (last?.type !== "RemovedFromMergeQueueEvent") return { dropped: false, wait: true, why: "the queue has not recorded taking it out" };
  if (last.group !== group.sha) return { dropped: false, why: "it was last taken out of the queue in another group" };
  if (last.actor !== QUEUE || last.reason !== "failed_checks") return { dropped: false, why: `${last.actor ?? "somebody"} took it out (${last.reason}), not a failed check` };
  if (!group.parents.includes(pull.headRefOid)) return { dropped: false, why: "its branch has a newer commit than the one that was queued" };
  if (pull.comments.some((comment) => comment.author === "github-actions" && comment.body.includes(marker(pull.headRefOid)))) return { dropped: false, why: "this commit was already queued again once after its runner failed" };
  return { dropped: true };
}

/** The failed required checks of the group's other workflows, which CI's own run says nothing about. */
export const otherFailures = (checks, required, ciJobs) =>
  checks.filter((check) => required.includes(check.name) && !ciJobs.includes(check.name) && ["failure", "timed_out", "action_required", "startup_failure"].includes(check.conclusion)).map((check) => check.name);

/** The comment that says why the pull request goes back in the queue. */
export function comment({ head, run, jobs }) {
  const list = jobs.map(({ job, url, why }) => `- [${job}](${url}): ${why}`).join("\n");
  return `${marker(head)}\nThe merge queue dropped this because a runner failed or a check ran out of time, and nothing else failed, so it is going back in the queue. Every check runs again there. ([the run](${run}))\n\n${list}\n\nThis happens once for each commit. If a runner fails it again, queue it with \`gh ouro-pr merge\`.`;
}

const gh = (args, token) => execFileSync("gh", args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"], env: token ? { ...process.env, GH_TOKEN: token } : process.env });

const PULL = `query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){pullRequest(number:$number){
  id state isDraft isInMergeQueue headRefOid
  comments(last:100){nodes{body author{login}}}
  timelineItems(last:20,itemTypes:[ADDED_TO_MERGE_QUEUE_EVENT,REMOVED_FROM_MERGE_QUEUE_EVENT]){nodes{type:__typename ... on RemovedFromMergeQueueEvent{reason actor{login} beforeCommit{oid}}}}}}}`;

function readPull(repo, number) {
  const [owner, name] = repo.split("/");
  const pull = JSON.parse(gh(["api", "graphql", "-f", `query=${PULL}`, "-f", `owner=${owner}`, "-f", `name=${name}`, "-F", `number=${number}`])).data.repository.pullRequest;
  return {
    ...pull,
    comments: pull.comments.nodes.map((one) => ({ body: one.body, author: one.author?.login })),
    events: pull.timelineItems.nodes.map((event) => ({ type: event.type, reason: event.reason, actor: event.actor?.login, group: event.beforeCommit?.oid })),
  };
}

const ENABLE = "mutation($id:ID!,$head:GitObjectID!){enablePullRequestAutoMerge(input:{pullRequestId:$id,mergeMethod:MERGE,expectedHeadOid:$head}){clientMutationId}}";

/** Reads the run and its pull request, and queues it again when only its runner failed. Says what it did, or why not. */
export async function requeue(id, { repo, dryRun = false, queueToken, log = console.log, sleep = wait, looks = 4 } = {}) {
  const run = JSON.parse(gh(["api", `repos/${repo}/actions/runs/${id}`]));
  const number = pullOf(run.head_branch);
  if (run.event !== "merge_group" || run.path !== ".github/workflows/ci.yml" || !number) return log(`Run ${id} is not a CI run of an entry in main's merge queue.`);
  const group = JSON.parse(gh(["api", `repos/${repo}/commits/${run.head_sha}`, "--jq", "{sha, parents: [.parents[].sha]}"]));
  let pull;
  let state;
  for (let look = 1; ; look++) {
    pull = readPull(repo, number);
    state = entryState(pull, group);
    if (state.dropped || !state.wait || look >= looks) break;
    await sleep(15_000);
  }
  if (!state.dropped) return log(`#${number} is left as it is: ${state.why}.`);
  if (dryRun) {
    // A drop missed is a pull request out of the queue, so this waits for Release's share of the API rather than skip.
    // Only a plan waits: run holds a token that lasts an hour.
    const { remaining, reset } = JSON.parse(gh(["api", "rate_limit", "--jq", ".resources.core"]));
    if (remaining < RELEASE_RESERVE) {
      log(`Waiting for GitHub's API allowance: ${remaining} calls are left, and Release keeps ${RELEASE_RESERVE}.`);
      await sleep(Math.max(0, reset * 1000 - Date.now()) + 5000);
    }
  }
  // The first attempt is the one that dropped the entry: quarantine-retry.yml may have started another by now.
  const built = await buildRun(repo, id, { cancelled: true, first: true });
  const verdict = runnerFailure(built);
  if (!verdict.runner) return log(`#${number} stays out of the queue: ${verdict.problems.join("; ")}.`);
  const required = gh(["api", `repos/${repo}/rules/branches/main`, "--jq", '.[] | select(.type == "required_status_checks") | .parameters.required_status_checks[].context']).split("\n").filter(Boolean);
  const checks = gh(["api", `repos/${repo}/commits/${group.sha}/check-runs?per_page=100`, "--paginate", "--jq", ".check_runs[] | {name, conclusion} | tojson"]).split("\n").filter(Boolean).map((line) => JSON.parse(line));
  const others = otherFailures(checks, required, built.jobs.map((job) => job.name));
  if (others.length > 0) return log(`#${number} stays out of the queue: ${others.join(", ")} failed too.`);
  const said = verdict.jobs.map(({ job, why }) => `${job}: ${why}`).join("; ");
  if (dryRun) {
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, "requeue=true\n");
    return log(`Would queue #${number} again, because only its runner failed: ${said}`);
  }
  // Reading the logs takes a while, and a person may have acted meanwhile.
  pull = readPull(repo, number);
  state = entryState(pull, group);
  if (!state.dropped) return log(`#${number} is left as it is: ${state.why}.`);
  // The comment first: it is what stops a second time, so an entry is never queued again without it.
  const say = (body) => gh(["api", "-X", "POST", `repos/${repo}/issues/${number}/comments`, "-f", `body=${body}`]);
  say(comment({ head: pull.headRefOid, run: run.html_url, jobs: verdict.jobs }));
  try {
    gh(["api", "graphql", "-f", `query=${ENABLE}`, "-f", `id=${pull.id}`, "-f", `head=${pull.headRefOid}`], queueToken);
  } catch (error) {
    if (readPull(repo, number).isInMergeQueue) return log(`#${number} is back in the queue already.`);
    // The app may not queue a pull request that changes a workflow file, so its owner has to.
    const reason = String(error.stderr || error.message).trim().split("\n")[0];
    say(`GitHub refused to queue this again (${reason}), so it is still out of the queue. Queue it with \`gh ouro-pr merge\`.`);
    throw new Error(`#${number} could not be queued again: ${reason}`, { cause: error });
  }
  log(`::notice::Queued #${number} again, because only its runner failed: ${said}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, id] = process.argv.slice(2);
  if (!["run", "plan"].includes(command) || !/^\d+$/.test(id ?? "")) {
    console.error("usage: queue-requeue.mjs run|plan <run id>");
    process.exit(2);
  }
  if (command === "run" && !process.env.QUEUE_TOKEN) {
    console.error("::error::QUEUE_TOKEN is missing: a pull request queued with GITHUB_TOKEN starts no merge group run.");
    process.exit(1);
  }
  await requeue(id, { repo: process.env.GITHUB_REPOSITORY, dryRun: command === "plan", queueToken: process.env.QUEUE_TOKEN });
}
