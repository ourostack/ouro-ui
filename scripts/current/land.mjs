// Lands Ouro Current's update pull requests once every check on them has passed, the ones nothing requires included.
//
// Auto-merge waits only for the checks a branch requires, so an update whose own check failed, or had not finished,
// could merge as soon as the required ones passed, or at once where none are (ourostack/ouro-ui#7772). So Ouro Current
// opens an update with auto-merge off, and this lands it: it looks every half minute while Ouro Current runs and while
// a recent update waits (.github/workflows/ouro-current-merge.yml). It never merges past what a repository requires.
//
//   OURO_CURRENT_APP_ID=… OURO_CURRENT_PRIVATE_KEY=… GH_TOKEN=… node scripts/current/land.mjs
import { resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { BRANCH, MARK, PACKAGES_HOLD, autoMerge, checksOn, createSources, disarm, newestChecks, privateReason, turnedOffBySomeone, verdict } from "./current.mjs";
import { appJwt, createGitHub } from "./github.mjs";
import { RULES_PATH, reviewTeam } from "./rules.mjs";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
/** How often it looks. */
const EVERY = 30 * SECOND;
/** GitHub calls a pull request clean before its first check starts, so one with no check to see is given this long. */
const FIRST_CHECK = 2 * MINUTE;
/** One quick check can pass before another workflow's first check is listed, so no commit lands younger than this. */
const YOUNGEST = MINUTE;
/** Between two jobs of one workflow a pull request can look clean too, so checks that can't be read must stay clean this long. */
const SETTLED = MINUTE;
/** After a refusal, or a look that needs more calls to repeat. */
const REST = 5 * MINUTE;
/** A merge queue that threw an update out gets it back no sooner than Ouro Current's own next run would have. */
const QUEUE_REST = 30 * MINUTE;
/** An update waiting longer than this is looked at once each time Ouro Current runs. */
const RECENT = 180 * MINUTE;
/** An installation's token lasts an hour. */
const LONGEST = 50 * MINUTE;
const BATCH = 20;

const text = (value) => JSON.stringify(value);

function updateQuery(repos) {
  const parts = repos.map((repo, index) => {
    const [owner, name] = repo.split("/");
    return `r${index}: repository(owner: ${text(owner)}, name: ${text(name)}) {
      defaultBranchRef { name }
      rules: object(expression: ${text(`HEAD:${RULES_PATH}`)}) { ... on Blob { text } }
      pullRequests(states: OPEN, headRefName: ${text(BRANCH)}, first: 5) { nodes {
        id number title body isDraft isInMergeQueue isCrossRepository mergeStateStatus headRefOid baseRefName
        autoMergeRequest { enabledBy { login } }
        first: commits(first: 1) { nodes { commit { message } } }
        last: commits(last: 1) { nodes { commit { committedDate } } }
        timelineItems(last: 1, itemTypes: [REMOVED_FROM_MERGE_QUEUE_EVENT, AUTO_MERGE_DISABLED_EVENT]) { nodes {
          ... on RemovedFromMergeQueueEvent { createdAt reason actor { login } }
          ... on AutoMergeDisabledEvent { reasonCode actor { login } }
        } }
        comments(last: 100) { nodes { url body authorAssociation author { login } } }
      } }
    }`;
  });
  return `query { ${parts.join("\n")} }`;
}

/** Each repository's open update pull request, as `{ repo, pr, team }`, or `{ repo, error }`; one with none is left out. */
async function readUpdates(gh, repos) {
  const out = [];
  for (let start = 0; start < repos.length; start += BATCH) {
    const some = repos.slice(start, start + BATCH);
    let data;
    try {
      data = await gh.graphql(updateQuery(some), {});
    } catch (error) {
      // One repository GitHub won't answer for fails the whole query, so each is asked for alone.
      if (some.length > 1) for (const repo of some) out.push(...(await readUpdates(gh, [repo])));
      else out.push({ repo: some[0], error });
      continue;
    }
    some.forEach((repo, index) => {
      const found = data[`r${index}`];
      const pr = found?.pullRequests.nodes.find((item) => !item.isCrossRepository);
      if (!pr) return;
      try {
        out.push({ repo, pr, base: found.defaultBranchRef.name, team: reviewTeam(JSON.parse(found.rules?.text ?? "null"), repo.split("/")[0]) });
      } catch (error) {
        out.push({ repo, error });
      }
    });
  }
  return out;
}

/** A comment's lines outside its code blocks. `plain` is false when a fence is indented, quoted, in a list or never closed, or when there is HTML: then
 * nobody can tell here what is code, so every line is given, and that doubt leaves a hold standing. Desk reads it the same way (relays.js). */
function outsideCode(body) {
  const all = body.split(/\r\n?|\n/);
  const lines = [];
  let open = null;
  for (const line of all) {
    const fence = /^(?:`{3,}(?=[^`]*$)|~{3,})/.exec(line)?.[0];
    if (/^[\s>*+\-\d.)]+(?:`{3}|~{3})/.test(line) || (!open && /^[\s>*+\-\d.)]*</.test(line) && !/^ {0,3}<!-- [^<>]* -->[ \t]*$/.test(line))) return { lines: all, plain: false };
    if (open) {
      if (fence?.startsWith(open) && /^[ \t]*$/.test(line.slice(fence.length))) open = null;
    } else if (fence) open = fence;
    else lines.push(line);
  }
  return open ? { lines: all, plain: false } : { lines, plain: true };
}
/** Whether a comment holds a merge. "Waiting for" does only with a time to look again, passed or not, and in no claim. */
function holds(said, body) {
  if (!/^waiting for(?![a-z])/i.test(said)) return /^waiting on/i.test(said);
  const { lines, plain } = outsideCode(body);
  return lines.some((line) => /^ {0,3}Look again by:[ \t]*\d{4}-\d\d-\d\dT\d\d:\d\dZ[ \t]*$/.test(line)) && !(plain && lines.some((line) => /^ {0,3}<!-- ouro-claim: [\w.-]+ -->[ \t]*$/.test(line)));
}
const MARKER = /^ {0,3}<!-- ouro-hold-ended: (\d+) -->[ \t]*$/;
/** The hold that comment `id` ends: null for the only one standing, "" when it may mean another than it shows, or undefined when it ends none. What
 * somebody typed stands above the marker and can hold an open code block, so the two forms `gh ouro-pr` writes are known by what else they say. */
function holdEnded(id, said, body) {
  if (!/^no longer waiting( (?:on|for)(?![a-z])|:|$)/i.test(said)) return undefined;
  const all = body.trimEnd().split(/\r\n?|\n/);
  if (all[0].startsWith("No longer waiting: ")) {
    if (all.includes(`<!-- ouro-hold-ended: ${id} -->`)) return String(id);
    const last = MARKER.exec(all.at(-1))?.[1];
    if (last && all.at(-2) === "" && all.at(-3)?.startsWith("That ends [this wait](") && all.at(-3).endsWith(`#issuecomment-${last}).`)) return last;
  }
  const { lines, plain } = outsideCode(body);
  const named = lines.map((line) => MARKER.exec(line)?.[1]).find(Boolean);
  if (named && plain) return named;
  if (body.includes("ouro-hold-ended:")) return "";
  return /^no longer waiting for/i.test(said) ? undefined : null;
}

/**
 * The first "Waiting on …" comment nobody has ended, or "Waiting for …" one with a `Look again by:` time on its own line, or null. `gh ouro-pr wait` holds a pull request with one, and it is
 * the hold's only trace on an update, whose auto-merge is off already. Read as that command reads them (its `holds`).
 */
function standingWait(comments) {
  let standing = [];
  let named = false;
  for (const { url, body, authorAssociation, author } of comments) {
    if (!["OWNER", "MEMBER", "COLLABORATOR"].includes(authorAssociation) && author?.login !== "arimendelow") continue;
    const said = body.split("\n")[0].replace(/\*\*|^[\s*_]+|\s+$/g, "");
    if (holds(said, body)) standing.push({ id: url.split("-").at(-1), said });
    else if (holdEnded(url.split("-").at(-1), said, body) !== undefined) {
      const id = holdEnded(url.split("-").at(-1), said, body);
      if (id) standing = standing.filter((hold) => hold.id !== id);
      else if (id === null && standing.length === 1 && !named) standing = [];
      named ||= id !== null;
    }
  }
  return standing[0]?.said ?? null;
}

/** What an update's checks say, required or not: running, red, green, none, or unreadable when neither token may read them. */
async function readChecks(gh, publicGh, repo, pr) {
  const checks = await checksOn([gh, publicGh], repo, pr.headRefOid, pr.number);
  if (checks.error) return "unreadable";
  const verdicts = [...newestChecks(checks.nodes).values()].map(verdict);
  // A workflow lists a job only once the jobs it needs have finished, so an unfinished run counts as well.
  if (verdicts.includes("pending") || (await createSources(publicGh).ciPending(gh, repo, pr.headRefOid))) return "running";
  if (verdicts.includes("red")) return "red";
  return verdicts.length ? "green" : "none";
}

const GATES = new Set(["required_status_checks", "workflows", "code_scanning", "code_quality", "required_deployments"]);

/** Whether a branch makes a pull request pass anything before it merges, by its rulesets or its classic protection. */
async function requiresSomething(gh, repo, base) {
  const [owner, name] = repo.split("/");
  try {
    const rules = await gh.get(`repos/${repo}/rules/branches/${encodeURIComponent(base)}?per_page=100`);
    if (rules.some(({ type, parameters = {} }) => GATES.has(type) || (type === "pull_request" && (parameters.required_approving_review_count > 0 || parameters.require_code_owner_review || parameters.required_review_thread_resolution)))) return true;
  } catch {
    // no rulesets here, or none this token may read: classic protection is asked next
  }
  try {
    const { repository } = await gh.graphql(
      "query($owner: String!, $name: String!, $ref: String!) { repository(owner: $owner, name: $name) { ref(qualifiedName: $ref) { refUpdateRule { requiredStatusCheckContexts requiredApprovingReviewCount requiresConversationResolution } } } }",
      { owner, name, ref: `refs/heads/${base}` },
    );
    const rule = repository?.ref?.refUpdateRule;
    return Boolean(rule && (rule.requiredStatusCheckContexts?.length || rule.requiredApprovingReviewCount > 0 || rule.requiresConversationResolution));
  } catch {
    return false;
  }
}

/** What the merge commit says: what the update moved, from the commit Ouro Current wrote. */
function mergeText(pr) {
  const message = pr.first.nodes[0]?.commit.message ?? "";
  const at = message.indexOf(MARK);
  return at < 0 ? "" : message.slice(at).trim();
}

/** Brings an update behind its base up to date, which starts its checks again. */
async function updateBranch(gh, repo, pr) {
  try {
    await gh.put(`repos/${repo}/pulls/${pr.number}/update-branch`, { expected_head_sha: pr.headRefOid });
    return "behind its base, so its branch was updated";
  } catch {
    // GitHub refuses the app when main's workflows changed, since it holds no `workflows` permission.
    return "behind its base, so Ouro Current's next run builds it on the newest one";
  }
}

/** Lands a pull request whose checks have all passed, at that commit and no later one. */
async function merge(gh, repo, pr) {
  const body = mergeText(pr);
  const armed = await autoMerge(gh, { node_id: pr.id, number: pr.number, title: pr.title }, body, pr.headRefOid);
  if (armed.on) return { state: "landing", reason: "every check passed, so auto-merge is on" };
  // GitHub refuses auto-merge for a pull request with nothing left to wait for, so that one is merged directly. Where
  // the branch requires nothing at all, Ouro Current has never merged by itself, and still leaves it to a person.
  if (!/clean status/i.test(armed.note)) return { state: "refused", reason: armed.note };
  if (!(await requiresSomething(gh, repo, pr.baseRefName))) return { state: "refused", reason: `${pr.baseRefName} requires no check, so a person merges it` };
  let refused;
  for (const method of ["squash", "merge", "rebase"]) {
    try {
      await gh.put(`repos/${repo}/pulls/${pr.number}/merge`, { sha: pr.headRefOid, merge_method: method, commit_title: `${pr.title} (#${pr.number})`, commit_message: body });
      return { state: "merged", reason: "every check passed" };
    } catch (error) {
      refused = error;
      if (error.status !== 405 || !/not allowed/i.test(error.message)) break;
    }
  }
  return { state: "refused", reason: refused.message };
}

/**
 * One look at one open update: lands it when every check on it has passed, and otherwise leaves it open. `seen` keeps
 * what earlier looks learned. `explain` also reads a waiting update's checks, to tell one that failed from one still running.
 */
export async function landUpdate(gh, publicGh, { repo, pr, base = pr.baseRefName, team = null }, { now = Date.now(), seen = new Map(), explain = false } = {}) {
  const left = (reason) => ({ state: "left", reason });
  if (pr.isInMergeQueue) return { state: "landing", reason: "in the merge queue" };
  const armed = Boolean(pr.autoMergeRequest);
  if (armed && pr.autoMergeRequest.enabledBy?.login?.replace(/\[bot\]$/, "") !== "ouro-current") return left("someone turned auto-merge on");
  const waits = async (reason, state = "waits") => {
    // Auto-merge that Ouro Current turned on would merge it without the checks nothing requires.
    if (armed && !(await disarm(gh, { node_id: pr.id }))) return { state: "refused", reason: `${reason}, and GitHub would not turn auto-merge off` };
    return { state, reason };
  };
  if (pr.baseRefName !== base) return waits(`somebody pointed it at ${pr.baseRefName}`, "left");
  if (pr.isDraft) return waits("a draft", "left");
  if (team) return waits(`left to ${team}`, "left");
  if (pr.body.includes(PACKAGES_HOLD)) return waits("package update needed", "left");
  const held = standingWait(pr.comments.nodes);
  if (held) return waits(held, "left");
  const [last] = pr.timelineItems.nodes;
  if (turnedOffBySomeone(last)) return left("someone turned auto-merge off");

  const committed = Date.parse(pr.last.nodes[0].commit.committedDate);
  const key = `${pr.id}@${pr.headRefOid}`;
  const known = seen.get(key) ?? {};
  seen.set(key, known);
  const clean = pr.mergeStateStatus === "CLEAN" || pr.mergeStateStatus === "HAS_HOOKS";
  if (!clean) known.cleanSince = null;
  else known.cleanSince ??= now;
  if (!clean && pr.mergeStateStatus !== "BEHIND") {
    if (pr.mergeStateStatus === "DIRTY") return waits("it conflicts with its base", "failed");
    if (explain && (await readChecks(gh, publicGh, repo, pr)) === "red") return waits("a check failed", "failed");
    return waits("its checks have not all passed");
  }
  if (known.rest > now && !armed) return known.result;
  const rest = (result, time = REST) => {
    known.rest = now + time;
    known.result = result;
    return known.result;
  };
  if (last?.createdAt && Date.parse(last.createdAt) > committed && now - Date.parse(last.createdAt) < QUEUE_REST) return waits("the merge queue took it out, so it goes back later");

  const checks = await readChecks(gh, publicGh, repo, pr);
  if (!clean) {
    if (checks === "red") return rest(await waits("a check failed", "failed"));
    if (checks === "running") return waits("behind its base, and its checks have not all passed");
    // Where the checks can't be read, being behind hides whether they passed. Ouro Current's next run builds it on the newest base.
    return rest(await waits(checks === "green" ? await updateBranch(gh, repo, pr) : "behind its base"));
  }
  if (checks === "running") return waits("its checks have not all passed");
  if (checks === "red") return rest(await waits("a check failed", "failed"));
  if (now - committed < YOUNGEST || (checks !== "green" && (now - committed < FIRST_CHECK || now - known.cleanSince < SETTLED))) return waits("its checks may not have started");
  if (armed) return { state: "landing", reason: "auto-merge is on" };
  const result = await merge(gh, repo, pr);
  return result.state === "refused" ? rest(result) : result;
}

/**
 * Looks at every repository's update until none is waiting: `groups` is `[{ gh, repos: [{ full_name, private }] }]`,
 * and `more()` says whether another update may still open. Returns the repositories whose last look failed.
 */
export async function landAll(groups, publicGh, { more = async () => false, now = Date.now, sleep = wait, log = console.log, explain = false } = {}) {
  const started = now();
  const seen = new Map();
  const said = new Map();
  for (;;) {
    // Asked before the look, so an update that opened just before Ouro Current ended is still seen.
    const opening = await more();
    const failed = [];
    let waiting = false;
    for (const { gh, repos } of groups) {
      const isPrivate = new Map(repos.map((item) => [item.full_name, item.private]));
      for (const update of await readUpdates(gh, [...isPrivate.keys()])) {
        const { repo, pr } = update;
        const hidden = isPrivate.get(repo);
        let line;
        try {
          if (update.error) throw update.error;
          const result = await landUpdate(gh, publicGh, update, { now: now(), seen, explain });
          if (["waits", "landing"].includes(result.state) && now() - Date.parse(pr.last.nodes[0].commit.committedDate) < RECENT) waiting = true;
          line = hidden ? `a private repository: ${result.state}` : `${repo}#${pr.number}: ${result.state}: ${result.reason}`;
        } catch (error) {
          const reason = hidden ? privateReason(error, repo) : error.message;
          failed.push(hidden ? `a private repository: ${reason}` : `${repo}: ${reason}`);
          line = `${failed.at(-1)} (will look again)`;
        }
        if (said.get(repo) !== line) log(line);
        said.set(repo, line);
      }
    }
    if ((!opening && !waiting && !failed.length) || now() - started + EVERY > LONGEST) return failed;
    await sleep(EVERY);
  }
}

export async function main(env = process.env, { makeGitHub = createGitHub, now = Date.now, sleep = wait, log = console.log } = {}) {
  if (!env.OURO_CURRENT_APP_ID || !env.OURO_CURRENT_PRIVATE_KEY) throw new Error("set OURO_CURRENT_APP_ID and OURO_CURRENT_PRIVATE_KEY (the app's ID and private key)");
  const app = () => makeGitHub({ token: appJwt(env.OURO_CURRENT_APP_ID, env.OURO_CURRENT_PRIVATE_KEY, now()), scheme: "Bearer" });
  const publicGh = makeGitHub({ token: env.GH_TOKEN ?? null });
  const groups = [];
  const failed = [];
  for (const installation of await app().all("app/installations")) {
    try {
      const { token } = await app().post(`app/installations/${installation.id}/access_tokens`, {});
      const gh = makeGitHub({ token });
      groups.push({ gh, repos: (await gh.all("installation/repositories", "repositories")).filter((item) => !item.archived) });
    } catch (error) {
      failed.push(`could not read an installation (${error.status ?? "no answer"})`);
    }
  }
  const more = async () => {
    if (!env.CURRENT_RUN) return false;
    try {
      return (await publicGh.get(`repos/${env.GITHUB_REPOSITORY}/actions/runs/${env.CURRENT_RUN}`)).status !== "completed";
    } catch {
      return true;
    }
  };
  failed.push(...(await landAll(groups, publicGh, { more, now, sleep, log })));
  for (const line of failed) log(`Failed: ${line}`);
  return failed.length ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(error.message);
      process.exitCode = 1;
    },
  );
}
