// What each repository still owes: Ouro check's repository rules (no iPhone Duo layout, no walked evidence), run on
// the default branch of every repository the Ouro Current app is installed on, so no app has to set anything up. Each
// repository that owes something gets one issue of its own, updated in place and closed when nothing is owed. It only
// reports: it fails no build, and a private repository's name, paths and findings go nowhere but that repository.
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { repositoryIssues } from "../../registry/ouro/check/repository-check.ts";
import { appJwt, createGitHub } from "./github.mjs";
import { readTarball } from "./tar.mjs";

export const TITLE = "Ouro check: what this repository still owes";
const MARK = "<!-- ouro-check-owed -->";
const GUIDE = "https://ui.ouroboros.bot/docs/guardrails/";
const LABELS = { "no-duo-layout": "No iPhone Duo layout", "no-walk": "No walked evidence" };
const FIXES = {
  "no-duo-layout": `read the fold with \`OuroFoldReader\` (OuroHX), lay the screen out open, half-open and closed, and call ouro-ui-apple's \`duo-tour.yml\` from this repository's workflows. Steps with code: https://ui.ouroboros.bot/apple/start/#iphone-duo`,
  "no-walk": `look at it from three seats or more, write three candidates for each piece of copy and keep one, walk it for real (pictures of a screen; a transcript of an agent doing a real job for a command-line tool or an MCP server), and record that under \`walks\` in an \`ouro-check.json\`. The entry's shape: ${GUIDE}#walked-evidence`,
};

/** What a repository owes, from its tracked files (a Map of path to bytes): each finding with its rule's fix. */
export function owedOf(files) {
  const repo = { files: [...files.keys()], read: (file) => files.get(file)?.toString("utf8") ?? "" };
  return repositoryIssues(repo).map(({ rule, element, detail }) => ({ rule, element, detail }));
}

/** The issue's text: one line a finding, the fix once a rule. It names no commit, so it changes only when the list does. */
export function issueBody(owed) {
  const lines = [MARK, "Ouro check read this repository's default branch and found what it still owes. Nothing here fails a build. This issue is updated in place, and closes when the list is empty.", ""];
  for (const rule of Object.keys(LABELS)) {
    const mine = owed.filter((item) => item.rule === rule);
    if (!mine.length) continue;
    lines.push(`### ${LABELS[rule]}`, "", ...mine.map((item) => `- [ ] ${item.element}: ${item.detail}`), "", `Fix: ${FIXES[rule]}`, "");
  }
  lines.push(`To see the same list here, run Ouro check's \`repository\` command at this repository's root. A finding filed under \`known\` in \`ouro-check.json\` stops failing a check, and stays on this list until it is fixed. Why these two rules: ${GUIDE}#the-repository-itself`);
  return `${lines.join("\n")}\n`;
}

const denied = (error) => [403, 404, 410].includes(error.status);

/**
 * Keeps a repository's one issue in step with what it owes: opened when something is owed and none is open, edited
 * when the list changed, closed when nothing is owed. `denied` says the app may not write issues there (or the
 * repository has none), with GitHub's status.
 */
export async function keepIssue(gh, repo, owed) {
  let open;
  try {
    open = (await gh.all(`repos/${repo}/issues?state=open&creator=${encodeURIComponent("ouro-current[bot]")}`)).find((issue) => !issue.pull_request && issue.title === TITLE);
  } catch (error) {
    if (denied(error)) return { state: "denied", status: error.status };
    throw error;
  }
  try {
    if (!owed.length) {
      if (!open) return { state: "none" };
      await gh.post(`repos/${repo}/issues/${open.number}/comments`, { body: "Nothing is owed any more: every surface here has a walk on record, and the iPhone app lays out for iPhone Duo." });
      await gh.patch(`repos/${repo}/issues/${open.number}`, { state: "closed", state_reason: "completed" });
      return { state: "closed", number: open.number, url: open.html_url };
    }
    const body = issueBody(owed);
    if (!open) {
      const made = await gh.post(`repos/${repo}/issues`, { title: TITLE, body });
      return { state: "opened", number: made.number, url: made.html_url };
    }
    if (open.body === body) return { state: "unchanged", number: open.number, url: open.html_url };
    await gh.patch(`repos/${repo}/issues/${open.number}`, { body });
    return { state: "updated", number: open.number, url: open.html_url };
  } catch (error) {
    if (denied(error)) return { state: "denied", status: error.status };
    throw error;
  }
}

/** One repository: what its default branch owes, and its issue. `dryRun` reads only. */
export async function sweepRepo(gh, item, { dryRun = false } = {}) {
  const files = readTarball(await gh.get(`repos/${item.full_name}/tarball/${encodeURIComponent(item.default_branch)}`, { raw: true }));
  const owed = owedOf(files);
  const issue = dryRun ? { state: "dry-run" } : await keepIssue(gh, item.full_name, owed);
  return { repo: item.full_name, private: Boolean(item.private), state: "read", owed, issue };
}

/**
 * Every repository of every installation. `log` gets one line a repository: a public one by name with its counts, a
 * private one as "a private repository" with nothing else, and a failure of a private one with its status alone.
 */
export async function sweep({ appId, privateKey, makeGitHub = createGitHub, only = null, dryRun = false, now = () => new Date(), log = console.log } = {}) {
  const app = () => makeGitHub({ token: appJwt(appId, privateKey, now().getTime()), scheme: "Bearer" });
  const installations = await app().all("app/installations");
  const repos = [];
  for (const installation of installations) {
    let gh;
    let list;
    try {
      const { token } = await app().post(`app/installations/${installation.id}/access_tokens`, {});
      gh = makeGitHub({ token });
      list = await gh.all("installation/repositories", "repositories");
    } catch (error) {
      log(`an installation could not be read: ${error.status ?? "error"}`);
      repos.push({ repo: null, private: true, state: "failed", owed: [], issue: { state: "none" } });
      continue;
    }
    for (const item of list) {
      if (item.archived || (only && !only.includes(item.full_name))) continue;
      let swept;
      try {
        swept = await sweepRepo(gh, item, { dryRun });
      } catch (error) {
        swept = { repo: item.full_name, private: Boolean(item.private), state: "failed", status: error.status ?? null, owed: [], issue: { state: "none" } };
      }
      repos.push(swept);
      log(lineOf(swept));
    }
  }
  return { schema: 1, generatedAt: now().toISOString(), installations: installations.length, repos };
}

/** One log line for a repository, safe for a public log. */
export function lineOf(swept) {
  if (swept.private) return swept.state === "failed" ? `a private repository: could not be read (${swept.status ?? "error"})` : "a private repository: read";
  if (swept.state === "failed") return `${swept.repo}: could not be read (${swept.status ?? "error"})`;
  const count = (rule) => swept.owed.filter((item) => item.rule === rule).length;
  return `${swept.repo}: ${swept.owed.length ? `${count("no-duo-layout")} no iPhone Duo layout, ${count("no-walk")} no walked evidence` : "nothing owed"}; issue ${swept.issue.state}${swept.issue.url ? ` ${swept.issue.url}` : ""}${swept.issue.status ? ` (${swept.issue.status})` : ""}`;
}

/** What is published: a public repository with what it owes; private ones as counts alone, never named. */
export function publicView(report) {
  const shown = report.repos.filter((repo) => !repo.private);
  const hidden = report.repos.filter((repo) => repo.private);
  return {
    schema: 1,
    generatedAt: report.generatedAt,
    installations: report.installations,
    privateRepos: hidden.length,
    privateReposOwing: hidden.filter((repo) => repo.owed.length).length,
    privateIssuesDenied: hidden.filter((repo) => repo.issue.state === "denied").length,
    privateFailed: hidden.filter((repo) => repo.state === "failed").length,
    repos: shown
      .map((repo) => ({ repo: repo.repo, state: repo.state, owed: repo.owed, issue: repo.issue }))
      .sort((a, b) => a.repo.localeCompare(b.repo)),
  };
}

/** The run's summary, as Markdown, from the public view. */
export function summaryOf(view) {
  const owing = view.repos.filter((repo) => repo.owed.length);
  const lines = ["### What each repository still owes", "", `${view.repos.length} public and ${view.privateRepos} private repositories read. ${owing.length} public and ${view.privateReposOwing} private owe something. A private repository's list is in its own issue only.`, ""];
  if (owing.length) lines.push("| Repository | No iPhone Duo layout | No walked evidence | Issue |", "|---|---|---|---|", ...owing.map((repo) => `| ${repo.repo} | ${repo.owed.filter((item) => item.rule === "no-duo-layout").length} | ${repo.owed.filter((item) => item.rule === "no-walk").length} | ${repo.issue.url ?? repo.issue.state} |`), "");
  const deniedCount = view.repos.filter((repo) => repo.issue.state === "denied").length + view.privateIssuesDenied;
  if (deniedCount) lines.push(`The app could not write an issue in ${deniedCount} repositories: it lacks the Issues permission there, or the repository has issues turned off.`, "");
  const failed = view.repos.filter((repo) => repo.state === "failed").length + view.privateFailed;
  if (failed) lines.push(`${failed} repositories could not be read.`, "");
  return `${lines.join("\n")}\n`;
}

export async function main(argv = process.argv.slice(2), env = process.env, { makeGitHub = createGitHub, log = console.log } = {}) {
  const args = { out: null, only: null, dryRun: false };
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--out") args.out = resolve(argv[++index]);
    else if (argv[index] === "--dry-run") args.dryRun = true;
    else if (argv[index] === "--only") args.only = argv[++index].split(",");
    else throw new Error(`unknown argument ${argv[index]}`);
  }
  if (!env.OURO_CURRENT_APP_ID || !env.OURO_CURRENT_PRIVATE_KEY) throw new Error("set OURO_CURRENT_APP_ID and OURO_CURRENT_PRIVATE_KEY (the app's ID and private key)");
  const report = await sweep({ appId: env.OURO_CURRENT_APP_ID, privateKey: env.OURO_CURRENT_PRIVATE_KEY, makeGitHub, only: args.only, dryRun: args.dryRun, log });
  const view = publicView(report);
  if (args.out) {
    mkdirSync(dirname(args.out), { recursive: true });
    writeFileSync(args.out, `${JSON.stringify(view, null, 2)}\n`);
  }
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summaryOf(view));
  // Report-only: a repository that owes something, or could not be read, is in the summary and never a red run.
  return 0;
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
