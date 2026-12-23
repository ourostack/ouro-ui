// What each repository still owes: Ouro check's repository rules (no iPhone Duo layout, no walked evidence), run on
// the default branch of every repository that uses Ouro UI among those the Ouro Current app can see, so no app has to
// set anything up. A repository that does not use Ouro UI, a fork and an archived one are left alone. Each repository
// that owes something gets one issue of its own, updated in place and closed when nothing is owed. It only reports: it
// fails no build, and a private repository's name, paths and findings go nowhere but that repository.
import { Buffer } from "node:buffer";
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { clearTimeout, setTimeout } from "node:timers";
import { fileURLToPath } from "node:url";
import { repositoryIssues, repositorySurfaces } from "../../registry/ouro/check/repository-check.ts";
import { appJwt, createGitHub } from "./github.mjs";
import { REPOS, findPins, isCandidate } from "./pins.mjs";
import { readTarball } from "./tar.mjs";

export const TITLE = "Ouro check: what this repository still owes";
const MARK = "<!-- ouro-check-owed -->";
const GUIDE = "https://ui.ouroboros.bot/docs/guardrails/";
/** The most new issues one run opens. A run that would open more opens none and lists them, so a wrong scope cannot spread. */
export const MAX_NEW = 3;
/** How long one repository may take, in milliseconds, before the run moves on and counts it as skipped. */
export const REPO_LIMIT_MS = 90_000;
const LABELS = { "no-duo-layout": "No iPhone Duo layout", "no-walk": "No walked evidence" };
const FIXES = {
  "no-duo-layout": `read the fold with \`OuroFoldReader\` (OuroHX), lay the screen out open, half-open and closed, and call ouro-ui-apple's \`duo-tour.yml\` from this repository's workflows. Steps with code: https://ui.ouroboros.bot/apple/start/#iphone-duo`,
  "no-walk": `go through it as each person or agent who will meet it, such as a first-time user, someone invited, someone using VoiceOver, or an agent calling it. The check asks for at least three of them. Draft at least three versions of its main words and keep the best. Then use it for real and keep the proof: pictures of a screen, or a transcript of an agent doing a real job with a command-line tool or MCP server. Record that under \`walks\` in \`ouro-check.json\`. The entry's shape: ${GUIDE}#walked-evidence`,
};

// The folders that hold the files, by name and each once, without a folder inside another one named: a site's own page
// folders are that site. The root, when it holds one, comes first.
const folders = (places) => {
  const all = [...new Set(places.map((file) => file.slice(0, Math.max(0, file.lastIndexOf("/")))))].sort();
  const top = all.filter((folder) => folder && !all.some((other) => other && folder.startsWith(`${other}/`)));
  return [...(all.includes("") ? ["the repository's root"] : []), ...top.map((folder) => `\`${folder}\``)].join(", ");
};
const paths = (places) => places.map((file) => `\`${file}\``).join(", ");
// A surface in words a newcomer can act on, naming all of its files or folders: the issue has room the check's line does not.
const SURFACE = {
  app: (places) => `The app (${paths(places)})`,
  site: (places) => `The site in ${folders(places)}`,
  email: (places) => `The email this repository sends (set up in ${paths(places)})`,
  cli: (places) => `The command-line tool (${paths(places)})`,
  mcp: (places) => `The MCP server (${paths(places)})`,
};

/** What a repository owes, from its tracked files (a Map of path to bytes): each finding with its rule's fix, a surface named by all of its files. */
export function owedOf(files) {
  const repo = { files: [...files.keys()], read: (file) => files.get(file)?.toString("utf8") ?? "" };
  const names = new Map(repositorySurfaces(repo).map(({ surface, element, places }) => [element, SURFACE[surface](places)]));
  return repositoryIssues(repo).map(({ rule, element, detail }) => ({ rule, element: rule === "no-walk" ? names.get(element) : element, detail }));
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

/** The app's open issue in a repository, if any; `denied` when the app may not read issues there (or the repository has none). */
export async function findIssue(gh, repo) {
  try {
    const open = (await gh.all(`repos/${repo}/issues?state=open&creator=${encodeURIComponent("ouro-current[bot]")}`)).find((issue) => !issue.pull_request && issue.title === TITLE);
    return { open: open ?? null };
  } catch (error) {
    if (denied(error)) return { denied: error.status };
    throw error;
  }
}

/** What the issue needs: nothing, opening, an edit because the list changed, or closing because nothing is owed. */
export function planOf(owed, open) {
  if (!owed.length) return open ? "close" : "none";
  if (!open) return "open";
  return open.body === issueBody(owed) ? "unchanged" : "update";
}

/**
 * Keeps a repository's one issue in step with what it owes: opened when something is owed and none is open, edited
 * when the list changed, closed when nothing is owed. `denied` says the app may not write issues there (or the
 * repository has none), with GitHub's status. With `hold` a new issue is not opened (`held`); with `dryRun` nothing is
 * written, and the state says what would be (`would-open`).
 */
export async function keepIssue(gh, repo, owed, { found = null, hold = false, dryRun = false } = {}) {
  const { open, denied: status } = found ?? (await findIssue(gh, repo));
  if (status) return { state: "denied", status };
  const plan = planOf(owed, open);
  const where = open ? { number: open.number, url: open.html_url } : {};
  if (plan === "none" || plan === "unchanged") return { state: plan, ...where };
  if (dryRun) return { state: `would-${plan}`, ...where };
  if (plan === "open" && hold) return { state: "held" };
  try {
    if (plan === "close") {
      await gh.post(`repos/${repo}/issues/${open.number}/comments`, { body: "Nothing is owed any more: every surface here has a walk on record, and the iPhone app lays out for iPhone Duo." });
      await gh.patch(`repos/${repo}/issues/${open.number}`, { state: "closed", state_reason: "completed" });
      return { state: "closed", ...where };
    }
    if (plan === "open") {
      const made = await gh.post(`repos/${repo}/issues`, { title: TITLE, body: issueBody(owed) });
      return { state: "opened", number: made.number, url: made.html_url };
    }
    await gh.patch(`repos/${repo}/issues/${open.number}`, { body: issueBody(owed) });
    return { state: "updated", ...where };
  } catch (error) {
    if (denied(error)) return { state: "denied", status: error.status };
    throw error;
  }
}

/**
 * Whether a repository uses Ouro UI: its default branch pins a release of Ouro UI (an installed component, the Swift
 * package, a vendored file, a shared workflow), by the test Ouro Current uses to decide who gets update pull requests.
 * It reads the file list and the few files that can hold a pin, never the whole repository.
 */
export async function usesOuroUi(gh, item) {
  let tree;
  try {
    tree = await gh.get(`repos/${item.full_name}/git/trees/${encodeURIComponent(item.default_branch)}?recursive=1`);
  } catch (error) {
    if ([404, 409].includes(error.status)) return false; // an empty repository
    throw error;
  }
  for (const node of tree.tree) {
    if (node.type !== "blob" || !isCandidate(node.path)) continue;
    const blob = await gh.get(`repos/${item.full_name}/git/blobs/${node.sha}`);
    let pins;
    try {
      pins = findPins(node.path, Buffer.from(blob.content, "base64").toString("utf8"));
    } catch {
      continue; // a file of that name that is not a pin file
    }
    // A repository never follows itself.
    if (pins.some((pin) => REPOS[pin.follows] !== item.full_name)) return true;
  }
  return false;
}

/** One repository, read only: whether it uses Ouro UI, and if so what its default branch owes and its open issue. */
export async function readRepo(gh, item) {
  const base = { id: item.id ?? null, repo: item.full_name, private: Boolean(item.private) };
  if (!(await usesOuroUi(gh, item))) return { ...base, state: "unused", owed: [], issue: { state: "none" } };
  const files = readTarball(await gh.get(`repos/${item.full_name}/tarball/${encodeURIComponent(item.default_branch)}`, { raw: true }));
  return { ...base, state: "read", owed: owedOf(files), found: await findIssue(gh, item.full_name) };
}

const within = (ms, work) => {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error("took too long"), { status: "timeout" })), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
};

/**
 * Every repository of every installation that is not archived and not a fork. First each is read, the ones the last
 * run skipped before the rest; then the issues are written, unless more than {@link MAX_NEW} would be new, in which
 * case none is opened. `log` gets one line a repository that uses Ouro UI: a public one by name with its counts, a
 * private one as "a private repository" with nothing else, and a failure of a private one with its status alone.
 */
export async function sweep({ appId, privateKey, makeGitHub = createGitHub, only = null, dryRun = false, now = () => new Date(), log = console.log, previous = null, limitMs = REPO_LIMIT_MS, issuesIn = null, skip = [] } = {}) {
  const app = () => makeGitHub({ token: appJwt(appId, privateKey, now().getTime()), scheme: "Bearer" });
  const installations = await app().all("app/installations");
  const before = new Map((previous?.skipped ?? []).map((entry) => [entry.id, entry.runs]));
  const repos = [];
  const read = [];
  let left = 0;
  for (const installation of installations) {
    let gh;
    let list;
    try {
      const { token } = await app().post(`app/installations/${installation.id}/access_tokens`, {});
      gh = makeGitHub({ token });
      list = await gh.all("installation/repositories", "repositories");
    } catch (error) {
      log(`an installation could not be read: ${error.status ?? "error"}`);
      repos.push({ id: null, repo: null, private: true, state: "failed", owed: [], issue: { state: "none" } });
      continue;
    }
    const mine = list.filter((item) => !item.archived && !item.fork && !skip.includes(item.full_name) && (!only || only.includes(item.full_name)));
    // The ones the last run skipped come first, so one slow repository cannot be missed run after run.
    mine.sort((a, b) => Number(before.has(b.id)) - Number(before.has(a.id)));
    for (const item of mine) {
      let swept;
      try {
        swept = await within(limitMs, readRepo(gh, item));
      } catch (error) {
        swept = { id: item.id ?? null, repo: item.full_name, private: Boolean(item.private), state: "failed", status: error.status ?? null, owed: [], issue: { state: "none" } };
      }
      if (swept.state === "unused") {
        left += 1;
        continue;
      }
      if (swept.state === "failed") {
        swept.runs = (before.get(swept.id) ?? 0) + 1;
        repos.push(swept);
        log(lineOf(swept));
      } else read.push({ gh, swept });
    }
  }
  // Where an issue may be kept (.github/owed-issues.json); anywhere else the repository is reported and left alone.
  const mayWrite = (repo) => !issuesIn || issuesIn.includes(repo);
  const fresh = read.filter(({ swept }) => mayWrite(swept.repo) && !swept.found.denied && planOf(swept.owed, swept.found.open) === "open").length;
  const hold = fresh > MAX_NEW;
  for (const { gh, swept } of read) {
    const { found, ...rest } = swept;
    try {
      rest.issue = mayWrite(rest.repo) ? await keepIssue(gh, rest.repo, rest.owed, { found, hold, dryRun }) : { state: "report-only" };
    } catch (error) {
      rest.issue = { state: "failed", status: error.status ?? null };
    }
    repos.push(rest);
    log(lineOf(rest));
  }
  return { schema: 2, generatedAt: now().toISOString(), installations: installations.length, notUsingOuroUi: left, held: hold ? fresh : 0, repos };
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
    schema: 2,
    generatedAt: report.generatedAt,
    installations: report.installations,
    notUsingOuroUi: report.notUsingOuroUi,
    held: report.held,
    privateHeld: hidden.filter((repo) => repo.issue.state === "held").length,
    // By GitHub's number for the repository, which names nothing: the next run reads these first.
    skipped: report.repos.filter((repo) => repo.state === "failed" && repo.id !== null).map((repo) => ({ id: repo.id, runs: repo.runs })),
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
  const lines = ["### What each repository still owes", "", `${view.repos.length} public and ${view.privateRepos} private repositories use Ouro UI and were read. ${owing.length} public and ${view.privateReposOwing} private owe something. A private repository's list is in its own issue only. ${view.notUsingOuroUi} more do not use Ouro UI and were left alone, as forks and archived repositories are.`, ""];
  if (view.held) {
    const held = view.repos.filter((repo) => repo.issue.state === "held").map((repo) => repo.repo);
    lines.push(`**No new issue was opened.** This run would have opened ${view.held}, over the limit of ${MAX_NEW} a run, which is there so a wrong scope cannot spread: ${[...held, ...(view.privateHeld ? [`${view.privateHeld} private`] : [])].join(", ")}. Check the list, then open them a few at a time with \`--only\`.`, "");
  }
  if (owing.length) lines.push("| Repository | No iPhone Duo layout | No walked evidence | Issue |", "|---|---|---|---|", ...owing.map((repo) => `| ${repo.repo} | ${repo.owed.filter((item) => item.rule === "no-duo-layout").length} | ${repo.owed.filter((item) => item.rule === "no-walk").length} | ${repo.issue.url ?? repo.issue.state} |`), "");
  const reported = view.repos.filter((repo) => repo.owed.length && repo.issue.state === "report-only").length;
  if (reported) lines.push(`${reported} of them are reported here only: an issue is kept just in the repositories \`.github/owed-issues.json\` lists.`, "");
  const deniedCount = view.repos.filter((repo) => repo.issue.state === "denied").length + view.privateIssuesDenied;
  if (deniedCount) lines.push(`The app could not write an issue in ${deniedCount} repositories: it lacks the Issues permission there, or the repository has issues turned off.`, "");
  const failed = view.repos.filter((repo) => repo.state === "failed").length + view.privateFailed;
  const again = view.skipped.filter((entry) => entry.runs > 1).length;
  if (failed) lines.push(`${failed} repositories were skipped: they could not be read, or took too long. The next run reads them first.${again ? ` ${again} of them were skipped on the run before too.` : ""}`, "");
  return `${lines.join("\n")}\n`;
}

export async function main(argv = process.argv.slice(2), env = process.env, { makeGitHub = createGitHub, log = console.log } = {}) {
  const args = { out: null, only: null, dryRun: false, previous: null, config: null };
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--out") args.out = resolve(argv[++index]);
    else if (argv[index] === "--dry-run") args.dryRun = true;
    else if (argv[index] === "--only") args.only = argv[++index].split(",");
    else if (argv[index] === "--previous") args.previous = resolve(argv[++index]);
    else if (argv[index] === "--config") args.config = resolve(argv[++index]);
    else throw new Error(`unknown argument ${argv[index]}`);
  }
  if (!env.OURO_CURRENT_APP_ID || !env.OURO_CURRENT_PRIVATE_KEY) throw new Error("set OURO_CURRENT_APP_ID and OURO_CURRENT_PRIVATE_KEY (the app's ID and private key)");
  // The last run's published file, for the repositories it skipped; a missing or unreadable one means none.
  let previous = null;
  try {
    if (args.previous && existsSync(args.previous)) previous = JSON.parse(readFileSync(args.previous, "utf8"));
  } catch {
    previous = null;
  }
  const report = await sweep({ appId: env.OURO_CURRENT_APP_ID, privateKey: env.OURO_CURRENT_PRIVATE_KEY, makeGitHub, only: args.only, dryRun: args.dryRun, log, previous, ...(args.config ? (({ issues, skip }) => ({ issuesIn: issues, skip }))(JSON.parse(readFileSync(args.config, "utf8"))) : {}) });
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
      // A read that ran past its time limit may still be open; the run is over all the same.
      process.exit(code);
    },
    (error) => {
      console.error(error.message);
      process.exitCode = 1;
    },
  );
}
