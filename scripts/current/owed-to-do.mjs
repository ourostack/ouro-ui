// A repository's own copy of what it owes: reads the list the Owed sweep (owed.mjs) publishes and keeps this
// repository's one issue in step with it, with this repository's own workflow token. So the Ouro Current app needs no
// permission to write issues. .github/workflows/owed-to-do.yml runs it for a repository that calls it once a day.
import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createGitHub, retryable } from "./github.mjs";
import { APP, MARK, TITLE, denied, issueBody, listMark, showsOther, unticked, withTicks } from "./owed.mjs";

const HOME = "ourostack/ouro-ui";
/** How old the published list may be before nothing is decided from it: a list is still used after two missed daily sweeps, and after no more. */
export const MAX_AGE_MS = 50 * 60 * 60 * 1000;
/** On the issue so it is found again whatever a person does to its title and text. GitHub makes it on first use. */
export const LABEL = "ouro-check-owed";
/** Who may have opened the issue: this script with the repository's own token, or the sweep before it. */
export const WRITERS = ["github-actions[bot]", APP];

// The list this script last saw, kept in the issue's text. A closed issue opens again only when the list is another one,
// whoever closed it: this script closes on an empty list, so anything owed after that is another list.
const SEEN = /\n*<!-- ouro-check-owed-list: ([0-9a-f]{16}) -->\n*/g;
const seenIn = (text) => [...(text ?? "").matchAll(SEEN)].at(-1)?.[1] ?? null;
const withSeen = (text, owed) => `${(text ?? "").replace(SEEN, "\n").trimEnd()}\n\n<!-- ouro-check-owed-list: ${listMark(owed)} -->\n`;
/** The issue's whole text: the sweep's, and the mark of its list. */
export const bodyOf = (owed) => withSeen(issueBody(owed), owed);

const SAYS = {
  none: "Nothing is owed, and no issue is open.",
  opened: "Opened the issue.",
  updated: "Updated the issue.",
  reopened: "Opened the issue again: the list has changed, or something is owed again.",
  unchanged: "The issue already says what is owed.",
  closed: "Closed the issue: nothing is owed any more.",
  "stays-closed": "The issue was closed, and the list is the same, so it stays closed.",
};

/** What the published list says a repository owes, or why nothing can be decided from it (`unknown`). */
export function owedIn(view, repo, now) {
  const age = now.getTime() - Date.parse(view?.generatedAt);
  if (!Array.isArray(view?.repos) || Number.isNaN(age)) throw new Error("the published list is not one this script can read");
  if (age > MAX_AGE_MS) return { unknown: `the published list is from ${view.generatedAt}, too old to go by` };
  const entry = view.repos.find((item) => item.repo.toLowerCase() === repo.toLowerCase());
  if (!entry) return { unknown: `the published list has no entry for ${repo}` };
  if (entry.state !== "read") return { unknown: `the last sweep could not read ${repo}` };
  return { owed: entry.owed };
}

const isOurs = (issue) => !issue.pull_request && (issue.labels?.some((label) => label.name === LABEL) || (issue.body ?? "").includes(MARK) || seenIn(issue.body) !== null || issue.title === TITLE);

/**
 * Keeps a repository's one issue in step with what it owes. `once` is a client that asks once: a request to open an
 * issue can be done and its answer lost, and asking again would open a second. The run fails instead, and the next one
 * finds the issue.
 */
export async function keepOwn(gh, once, repo, owed) {
  let action = "read";
  let where = {};
  try {
    const found = [];
    for (const writer of WRITERS) found.push(...(await gh.all(`repos/${repo}/issues?state=all&creator=${encodeURIComponent(writer)}`)).filter(isOurs));
    const issue = found.sort((a, b) => b.number - a.number)[0];
    action = "write";
    if (!issue) {
      if (!owed.length) return { state: "none" };
      const made = await once.post(`repos/${repo}/issues`, { title: TITLE, body: bodyOf(owed), labels: [LABEL] });
      return { state: "opened", url: made.html_url };
    }
    const path = `repos/${repo}/issues/${issue.number}`;
    where = { url: issue.html_url };
    if (!issue.labels?.some((label) => label.name === LABEL)) await gh.post(`${path}/labels`, { labels: [LABEL] });
    const seen = seenIn(issue.body);
    if (issue.state === "closed") {
      // An issue from before the mark is judged by the list it still shows. When it shows none, today's list is the one
      // the close stands for.
      const changed = seen === null ? showsOther(issue.body, owed) : seen !== listMark(owed);
      if (owed.length && changed) {
        // After an empty list every finding is a new one, so a box ticked for the last one says nothing about it.
        const body = bodyOf(owed);
        await gh.patch(path, { state: "open", body: seen === listMark([]) ? body : withTicks(body, issue.body) });
        return { state: "reopened", ...where };
      }
      if (seen !== listMark(owed)) await gh.patch(path, { body: withSeen(issue.body, owed) });
      return owed.length ? { state: "stays-closed", ...where } : { state: "none" };
    }
    if (owed.length) {
      if (unticked(issue.body) === bodyOf(owed).trim()) return { state: "unchanged", ...where };
      await gh.patch(path, { body: withTicks(bodyOf(owed), issue.body) });
      return { state: "updated", ...where };
    }
    // Closed first: if the comment then fails, the next run has nothing left to do and adds no second comment.
    await gh.patch(path, { state: "closed", state_reason: "completed", body: withSeen(issue.body, owed) });
    try {
      await once.post(`${path}/comments`, { body: "Nothing is owed any more: Ouro check's repository rules find nothing here." });
    } catch (error) {
      return { state: "closed", ...where, comment: "failed", status: error.status ?? null };
    }
    return { state: "closed", ...where };
  } catch (error) {
    if (denied(error) && !retryable(error.status, error.message)) return { state: "denied", status: error.status, action, ...where };
    throw error;
  }
}

/** Keeps `repo`'s issue in step with the published list. A list that says nothing sure about `repo` changes nothing. */
export async function ownToDo({ repo, token, makeGitHub = createGitHub, now = new Date() }) {
  const gh = makeGitHub({ token });
  const file = await gh.get(`repos/${HOME}/contents/owed.json?ref=adoption-data`, { accept: "application/vnd.github.raw+json" });
  const { owed, unknown } = owedIn(file, repo, now);
  if (unknown) return { state: "unknown", unknown };
  return keepOwn(gh, makeGitHub({ token, attempts: 1 }), repo, owed);
}

export async function main(env = process.env, options = {}) {
  const log = options.log ?? console.log;
  if (!env.GITHUB_REPOSITORY || !env.GITHUB_TOKEN) throw new Error("set GITHUB_REPOSITORY and GITHUB_TOKEN (this repository's workflow token, with issues: write)");
  const done = await ownToDo({ repo: env.GITHUB_REPOSITORY, token: env.GITHUB_TOKEN, ...options });
  const where = done.url ? ` ${done.url}` : "";
  let line = `${SAYS[done.state]}${where}`;
  let code = 0;
  if (done.state === "unknown") line = `Nothing was changed: ${done.unknown}.`;
  if (done.state === "denied") {
    line = `The issue could not be ${done.action === "read" ? "read" : "written"} (${done.status}). The job that calls this needs \`issues: write\`, and the repository needs issues turned on.`;
    code = 1;
  }
  if (done.comment === "failed") line += ` The comment saying why could not be posted (${done.status}).`;
  log(done.state === "unknown" ? `::warning::${line}` : code ? `::error::${line}` : line);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${line}\n`);
  return code;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(`::error::${error.message}`);
      process.exitCode = 1;
    },
  );
}
