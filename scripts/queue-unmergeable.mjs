// An UNMERGEABLE merge queue entry stalls every entry behind it until a lane rebases it
// (.github/workflows/queue-unmergeable.yml runs this every 10 minutes). One entry per run: dequeue it, check with
// `git merge-tree` whether main merges into it cleanly, and when it does, merge main into its branch locally, authored and
// committed as the pull request's author (a bot-authored commit makes the squash add a Co-authored-by line the org ruleset
// refuses, which drops the whole merge group), pushed with the app token, and re-arm
// auto-merge only once the update succeeded and GitHub reports the pull request MERGEABLE. Otherwise it stays
// disarmed, and on a conflict its author is pinged once with the conflicting files. Each action is logged on #2469.
//
//   node scripts/queue-unmergeable.mjs run
//       needs gh with GH_TOKEN, GITHUB_REPOSITORY, and a checkout with full history. A read that
//       fails changes nothing: the run stops before it dequeues anything.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** The issue each action is logged on. */
export const LOG_ISSUE = 2469;

/**
 * How many entries at the front of the queue build a merge group at once (main's ruleset max_entries_to_build = 3).
 * Inside this window, GitHub also reports state UNMERGEABLE when a merge-group check fails while earlier entries are
 * still running (#6333, #6316); dequeuing a clean-merging entry there cancels groups behind it and silently re-arms a
 * failing pull request.
 */
export const BUILD_WINDOW = 3;

/** The first queue entry whose state is UNMERGEABLE, or undefined. `entries` come in queue order. */
export function pickUnmergeable(entries) {
  return entries.find((entry) => entry.state === "UNMERGEABLE");
}

/**
 * Whether an UNMERGEABLE queue entry should be dequeued given its position and `git merge-tree` verdict against main.
 * A real conflict with main always needs dequeuing so it does not stall the queue; inside the building window, a clean
 * (or unchecked) entry is left in the queue so GitHub evicts or rebuilds it on its own checks.
 */
export function shouldDequeue({ position, verdict, window = BUILD_WINDOW }) {
  if (verdict === "conflict") return true;
  return position > window;
}

/** What a `git merge-tree --write-tree` exit code means: 0 merges cleanly, 1 has conflicts, anything else is unknown. */
export function mergeVerdict(exitCode) {
  if (exitCode === 0) return "clean";
  if (exitCode === 1) return "conflict";
  return "unknown";
}

/** The conflicted paths in `git merge-tree --write-tree --name-only` output: the lines after the tree id, up to the blank line. */
export function conflictedPaths(output) {
  const lines = output.split("\n");
  const blank = lines.indexOf("");
  const paths = lines.slice(1, blank === -1 ? lines.length : blank);
  return [...new Set(paths.filter(Boolean))];
}

/**
 * The entry to act on: `first` when `second`, read after a pause, is still UNMERGEABLE on the same pull request and
 * head. A queue entry reads UNMERGEABLE for a moment while the entries ahead of it change, and removing it then sends
 * it to the back and cancels every group behind it (#4573 at 11:42Z, queued 55 minutes, updated and re-armed 15 s later).
 */
export function settledUnmergeable(first, second) {
  if (!first || !second || second.state !== "UNMERGEABLE") return undefined;
  const same = first.pullRequest.id === second.pullRequest.id && first.pullRequest.headRefOid === second.pullRequest.headRefOid;
  return same ? first : undefined;
}

/** What to do with a dequeued entry: re-arm only when the branch update succeeded, PR checks started, and GitHub says MERGEABLE. */
export function outcome({ verdict, updated, mergeable, checks = "started" }) {
  if (verdict === "conflict") return "conflict";
  if (verdict !== "clean") return "unchecked";
  if (!updated) return "update-failed";
  if (checks === "none") return "no-checks";
  return mergeable === "MERGEABLE" ? "rearmed" : "not-mergeable";
}

/** The API path that counts pull_request workflow runs on `head`, excluding non-PR events. */
export function prRunsUrl(repo, head) {
  return `repos/${repo}/actions/runs?head_sha=${head}&event=pull_request`;
}

/** The log line for #2469, naming the pull request, what was done and why. */
export function logLine({ number, position, result, paths = [] }) {
  const where = `#${number} (queue position ${position})`;
  if (result === "rearmed") return `${where} was UNMERGEABLE: dequeued, its branch updated from main, and re-armed on auto-merge once GitHub reported it MERGEABLE.`;
  if (result === "conflict") return `${where} was UNMERGEABLE: dequeued and left disarmed, main conflicts with ${paths.length} file(s): ${paths.map((path) => `\`${path}\``).join(", ") || "unknown"}.`;
  if (result === "update-failed") return `${where} was UNMERGEABLE: dequeued and left disarmed, updating its branch from main failed.`;
  if (result === "no-checks") return `${where} was UNMERGEABLE: dequeued and its branch updated, but no pull_request workflow run started on the new head, so it is left disarmed.`;
  if (result === "not-mergeable") return `${where} was UNMERGEABLE: dequeued and its branch updated, but GitHub did not report it MERGEABLE, so it is left disarmed.`;
  return `${where} was UNMERGEABLE: dequeued and left disarmed, the merge check could not run.`;
}

/** The comment that pings a pull request's author when main conflicts with it. */
export function conflictComment({ author, paths }) {
  const list = paths.map((path) => `- \`${path}\``).join("\n");
  return `@${author} this pull request was removed from the merge queue because main conflicts with it, which stalled the entries behind it. Rebase it, resolve these files, and re-arm auto-merge:\n\n${list}`;
}

const gh = (args, input) => execFileSync("gh", args, { encoding: "utf8", input, stdio: ["pipe", "pipe", "pipe"] });
const git = (args) => {
  try {
    return { code: 0, out: execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }) };
  } catch (error) {
    return { code: error.status ?? 2, out: String(error.stdout ?? "") };
  }
};

/** The noreply identity GitHub credits for a user: the login as name, `<id>+<login>@users.noreply.github.com` as email. */
export function authorIdentity({ login, id }) {
  return { name: login, email: `${id}+${login}@users.noreply.github.com` };
}

/** The environment that makes git author and commit as `identity`. */
export function identityEnv(identity, env = process.env) {
  return { ...env, GIT_AUTHOR_NAME: identity.name, GIT_AUTHOR_EMAIL: identity.email, GIT_COMMITTER_NAME: identity.name, GIT_COMMITTER_EMAIL: identity.email };
}

/**
 * Merges origin/main into the pull request's head as `identity` and pushes it, leased on the head it read.
 * `ref` is the head branch, `sha` the head commit read, `local` the ref holding it. Throws when git fails.
 */
export function mergeMainAsAuthor({ ref, sha, local, identity, cwd, env = process.env }) {
  const options = { encoding: "utf8", cwd, env: identityEnv(identity, env), stdio: ["ignore", "pipe", "pipe"] };
  execFileSync("git", ["checkout", "--quiet", "--detach", local], options);
  execFileSync("git", ["merge", "--quiet", "--no-ff", "-m", `Merge branch 'main' into ${ref}`, "origin/main"], options);
  execFileSync("git", ["push", "--quiet", "origin", `HEAD:refs/heads/${ref}`, `--force-with-lease=refs/heads/${ref}:${sha}`], options);
}

const QUEUE = `query($owner:String!,$name:String!){repository(owner:$owner,name:$name){mergeQueue{entries(first:100){nodes{state position pullRequest{id number headRefOid author{login}}}}}}}`;

function readQueue(repo) {
  const [owner, name] = repo.split("/");
  const data = JSON.parse(gh(["api", "graphql", "-f", `query=${QUEUE}`, "-F", `owner=${owner}`, "-F", `name=${name}`]));
  return data.data.repository.mergeQueue?.entries.nodes ?? [];
}

// Comments go out on COMMENT_TOKEN when it is set: the app token that pushes has no issues permission (403, run 45873164491).
const comment = (repo, number, body) =>
  execFileSync("gh", ["api", "-X", "POST", `repos/${repo}/issues/${number}/comments`, "-f", `body=${body}`], {
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
    env: commentEnv(process.env),
  });

/** The environment a comment is posted with: GH_TOKEN is COMMENT_TOKEN when that is set, else unchanged. */
export function commentEnv(env) {
  return env.COMMENT_TOKEN ? { ...env, GH_TOKEN: env.COMMENT_TOKEN } : env;
}

const MERGEABLE_QUERY = `query($id:ID!){node(id:$id){... on PullRequest{mergeable}}}`;

function waitMergeable(id, attempts = 12) {
  for (let i = 0; i < attempts; i++) {
    const state = JSON.parse(gh(["api", "graphql", "-f", `query=${MERGEABLE_QUERY}`, "-F", `id=${id}`])).data.node.mergeable;
    if (state !== "UNKNOWN") return state;
    execFileSync("sleep", ["10"]);
  }
  return "UNKNOWN";
}

/**
 * Makes sure the updated head's checks started. A push made while GitHub is still settling a dequeued pull request
 * can start no workflow at all, which leaves the pull request unqueueable (#5533, #5632). Looks `attempts` times with a
 * `wait` between, and when none ran, `restart`s the pull request (close and reopen fire the pull_request event) and
 * looks again. Returns "started", "restarted" or "none".
 */
export function ensureChecks({ started, restart, wait, attempts = 6 }) {
  const look = () => {
    for (let i = 0; i < attempts; i++) {
      if (started()) return true;
      wait();
    }
    return false;
  };
  if (look()) return "started";
  restart();
  return look() ? "restarted" : "none";
}

export function run(repo) {
  const candidates = readQueue(repo).filter((node) => node.state === "UNMERGEABLE");
  if (candidates.length === 0) return console.log("No UNMERGEABLE entry in the queue.");
  for (const seen of candidates) {
    const { number } = seen.pullRequest;
    git(["fetch", "--quiet", "origin", "main", `pull/${number}/head:refs/pr/${number}`]);
    const initial = git(["merge-tree", "--write-tree", "--name-only", "origin/main", `refs/pr/${number}`]);
    const initialVerdict = mergeVerdict(initial.code);
    if (!shouldDequeue({ position: seen.position, verdict: initialVerdict })) {
      console.log(`#${number} (queue position ${seen.position}) has no conflict with main (${initialVerdict}) inside the building window: left in the queue.`);
      continue;
    }
    execFileSync("sleep", [process.env.QUEUE_UNMERGEABLE_SETTLE_SECONDS ?? "180"]);
    const second = readQueue(repo).find((node) => node.pullRequest.id === seen.pullRequest.id);
    const entry = settledUnmergeable(seen, second);
    if (!entry) {
      console.log(`#${number} was UNMERGEABLE only briefly: left in the queue.`);
      return;
    }
    git(["fetch", "--quiet", "origin", "main", `pull/${number}/head:refs/pr/${number}`]);
    const merge = git(["merge-tree", "--write-tree", "--name-only", "origin/main", `refs/pr/${number}`]);
    const verdict = mergeVerdict(merge.code);
    if (!shouldDequeue({ position: second.position, verdict })) {
      console.log(`#${number} (queue position ${second.position}) has no conflict with main (${verdict}) inside the building window: left in the queue.`);
      return;
    }
    const { id, author } = entry.pullRequest;
    gh(["api", "graphql", "-f", `query=mutation($id:ID!){dequeuePullRequest(input:{id:$id}){clientMutationId}}`, "-F", `id=${id}`]);
    console.log(`Dequeued #${number}.`);
    const paths = verdict === "conflict" ? conflictedPaths(merge.out) : [];
    let updated = false;
    let mergeable;
    let checks;
    if (verdict === "clean") {
      try {
        const pull = JSON.parse(gh(["api", `repos/${repo}/pulls/${number}`]));
        if (pull.head.repo?.full_name !== repo) throw new Error("the head is in a fork, which the app token cannot push to");
        mergeMainAsAuthor({ ref: pull.head.ref, sha: pull.head.sha, local: `refs/pr/${number}`, identity: authorIdentity(pull.user) });
        updated = true;
        const head = git(["rev-parse", "HEAD"]).out.trim();
        checks = ensureChecks({
          started: () => Number(gh(["api", prRunsUrl(repo, head), "--jq", ".total_count"]).trim()) > 0,
          restart: () => {
            gh(["api", "-X", "PATCH", `repos/${repo}/pulls/${number}`, "-f", "state=closed"]);
            gh(["api", "-X", "PATCH", `repos/${repo}/pulls/${number}`, "-f", "state=open"]);
          },
          wait: () => execFileSync("sleep", ["10"]),
        });
        console.log(`Checks on #${number}'s updated head: ${checks}.`);
        mergeable = waitMergeable(id);
      } catch (error) {
        console.log(`Updating #${number} failed: ${String(error.stderr ?? error.message).trim()}`);
      }
    }
    const result = outcome({ verdict, updated, mergeable, checks });
    if (result === "rearmed") {
      gh(["api", "graphql", "-f", `query=mutation($id:ID!){enablePullRequestAutoMerge(input:{pullRequestId:$id,mergeMethod:SQUASH}){clientMutationId}}`, "-F", `id=${id}`]);
    } else if (result === "conflict") {
      comment(repo, number, conflictComment({ author: author?.login ?? "author", paths }));
    }
    const line = logLine({ number, position: second.position, result, paths });
    console.log(line);
    try {
      comment(repo, LOG_ISSUE, line);
    } catch (error) {
      console.log(`The log comment on #${LOG_ISSUE} failed: ${String(error.stderr ?? error.message).trim()}`);
    }
    return;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === "run") run(process.env.GITHUB_REPOSITORY);
