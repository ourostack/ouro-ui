// A repository's own copy of what it owes: reads the list the Owed sweep (owed.mjs) publishes and keeps this
// repository's one issue in step with it, with this repository's own workflow token. So the Ouro Current app needs no
// permission to write issues. .github/workflows/owed-to-do.yml runs it for a repository that calls it once a day.
import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createGitHub } from "./github.mjs";
import { keepIssue } from "./owed.mjs";

const HOME = "ourostack/ouro-ui";
/** How old the published list may be before nothing is decided from it: two daily sweeps missed. */
export const MAX_AGE_MS = 50 * 60 * 60 * 1000;

const SAYS = {
  none: "Nothing is owed, and no issue is open.",
  opened: "Opened the issue.",
  updated: "Updated the issue.",
  reopened: "Opened the issue again: the list has changed, or something is owed again.",
  unchanged: "The issue already says what is owed.",
  closed: "Closed the issue: nothing is owed any more.",
  "closed-by-person": "A person closed the issue, and the list is the same, so it stays closed.",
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

/** Keeps `repo`'s issue in step with the published list. A list that says nothing sure about `repo` changes nothing. */
export async function ownToDo({ repo, token, makeGitHub = createGitHub, now = new Date() }) {
  const gh = makeGitHub({ token });
  const file = await gh.get(`repos/${HOME}/contents/owed.json?ref=adoption-data`, { accept: "application/vnd.github.raw+json" });
  const { owed, unknown } = owedIn(file, repo, now);
  if (unknown) return { state: "unknown", unknown };
  return keepIssue(gh, repo, owed);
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
