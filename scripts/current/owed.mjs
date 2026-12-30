// What each repository still owes: Ouro check's repository rules (no iPhone Duo layout, Ouro Feel checks that never run, no walked evidence), run on
// the default branch of every public repository that uses Ouro UI among those the Ouro Current app can see, so no app
// has to set anything up. One that is not public is never asked about, and one that does not use Ouro UI, a fork and an
// archived one are left alone. Each repository that owes something gets one issue of its own, updated in place and
// closed when nothing is owed. What a repository owes fails nothing. Work the sweep could not do is in the report it
// writes, and `--verdict` on that report exits 1 for it, which is how the workflow fails its run after publishing.
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { clearTimeout, setTimeout } from "node:timers";
import { fileURLToPath, URL } from "node:url";
import { repositoryIssues, repositorySurfaces } from "../../registry/ouro/check/repository-check.ts";
import { appJwt, createGitHub } from "./github.mjs";
import { REPOS, findPins, isCandidate } from "./pins.mjs";
import { readTarball } from "./tar.mjs";

export const TITLE = "Ouro check: what this repository still owes";
export const MARK = "<!-- ouro-check-owed -->";
const GUIDE = "https://ui.ouroboros.bot/docs/guardrails/";
/** The most new issues one run opens. A run that would open more opens none and lists them, so a wrong scope cannot spread. */
export const MAX_NEW = 3;
/** How long one repository may take, in milliseconds, before the run moves on and counts it as skipped. */
export const REPO_LIMIT_MS = 90_000;
const LABELS = { "no-duo-layout": "No iPhone Duo layout", "no-feel-look": "Ouro Feel checks that never run", "no-walk": "No walked evidence" };
const FIXES = {
  "no-duo-layout": `read the fold with \`OuroFoldReader\` (OuroHX), lay the screen out open, half-open and closed, and call ouro-ui-apple's \`duo-tour.yml\` from this repository's workflows. Steps with code: https://ui.ouroboros.bot/apple/start/#iphone-duo`,
  "no-feel-look": `in the UI tests, call \`feel.expect(feel.look())\` on each main screen, once it has settled, and each other line this list gives. \`look()\` runs the checks that need only a look at the screen, and those added later. Keep any other check you call, such as \`clockStaysReadable()\`. Fix in the app what they find. Where the app has nothing a line could check, say why in a comment in those tests, such as \`// No feel.keepsMoving: nothing here slides.\` More: ${GUIDE}#look-at-your-screens-with-ouro-feel`,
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
// The command-line tools a manifest builds, by the name a person types: a Swift package's executable targets, or an
// npm package's `bin`. Another manifest names none here, and the issue gives its path alone.
const toolsIn = (file, text) => {
  if (file.endsWith("Package.swift")) return [...text.matchAll(/\.executableTarget\(\s*name:\s*"([^"]+)"/g)].map((match) => match[1]);
  if (!file.endsWith("package.json")) return [];
  try {
    const { name, bin } = JSON.parse(text);
    return typeof bin === "string" ? [String(name ?? "").replace(/^@[^/]+\//, "")].filter(Boolean) : Object.keys(bin ?? {});
  } catch {
    return [];
  }
};
// A surface in words a newcomer can act on, naming all of its files or folders: the issue has room the check's line does not.
const SURFACE = {
  app: (places) => `The app (${paths(places)})`,
  site: (places) => `The site in ${folders(places)}`,
  email: (places) => `The email this repository sends (set up in ${paths(places)})`,
  cli: (places, read) => {
    const tools = places.flatMap((file) => toolsIn(file, read(file)));
    if (tools.length < 2) return `The command-line tool${tools.length ? ` \`${tools[0]}\`` : ""} (${paths(places)})`;
    return `The command-line tools ${tools.map((tool) => `\`${tool}\``).join(", ")} (${paths(places)}; this check cannot tell which of them people outside the repository use, so it names them all)`;
  },
  mcp: (places) => `The MCP server (${paths(places)})`,
};

// The Ouro Feel checks each app has to call for itself, from the newest kit release's own list (scripts/kit-pin.mjs copies it).
const FEEL_LINES = feelLines(JSON.parse(readFileSync(new URL("../../site/src/apple/feel-checks.json", import.meta.url), "utf8")));
/** The lines a list of Ouro Feel's checks says every app needs, each with the call it is found by. */
export function feelLines({ principles }) {
  return principles.flatMap(({ checks }) => checks).filter((check) => check.everyApp).map(({ calls, everyApp }) => ({ call: /^feel\.(\w+)\(/.exec(calls[0])[1], line: everyApp }));
}

/** What a repository owes, from its tracked files (a Map of path to bytes): each finding with its rule's fix, a surface named by all of its files. */
export function owedOf(files, lines = FEEL_LINES) {
  const repo = { files: [...files.keys()], read: (file) => files.get(file)?.toString("utf8") ?? "" };
  const names = new Map(repositorySurfaces(repo).map(({ surface, element, places }) => [element, SURFACE[surface](places, repo.read)]));
  return repositoryIssues(repo, false, undefined, lines).map(({ rule, element, detail }) => ({ rule, element: rule === "no-walk" ? names.get(element) : element, detail }));
}

// Names in a repository's own files are written into an issue, where GitHub would tell the people they mention and link
// the issues they number. A character nobody sees after each sign stops that, inside code and outside it.
const quiet = (text) => text.replace(/\s+/g, " ").replace(/@(?=[\w-])|#(?=\d)|\bGH-(?=\d)|:(?=\/\/)|<(?=!)|&(?=#?\w+;)/gi, "$&\u200b");

/** The issue's text: one line a finding, the fix once a rule. It names no commit, so it changes only when the list does. */
export function issueBody(owed) {
  const lines = [MARK, "Ouro check read this repository's default branch and found what it still owes. Nothing here fails a build. This issue is updated in place, and closes when the list is empty. If you close it yourself, it stays closed until the list changes.", ""];
  for (const rule of Object.keys(LABELS)) {
    const mine = owed.filter((item) => item.rule === rule);
    if (!mine.length) continue;
    lines.push(`### ${LABELS[rule]}`, "", ...mine.map((item) => `- [ ] ${quiet(`${item.element}: ${item.detail}`)}`), "", `Fix: ${FIXES[rule]}`, "");
  }
  lines.push(`To see the same list here, run Ouro check's \`repository\` command at this repository's root. A finding filed under \`known\` in \`ouro-check.json\` stops failing a check, and stays on this list until it is fixed. Why these rules: ${GUIDE}#the-repository-itself`);
  return `${lines.join("\n")}\n`;
}

export const denied = (error) => [403, 404, 410].includes(error.status);

export const APP = "ouro-current[bot]";
// A person ticking a box changes the issue's text and not what is owed, so text is compared with its boxes empty.
export const unticked = (text) => (text ?? "").replace(/\r\n/g, "\n").trim().replace(/^- \[[xX]\]/gm, "- [ ]");
// A line as a person reads it: without what `quiet` adds, which older issues lack, and without a browser's line ending.
const plain = (text) => (text ?? "").replace(/[\u200b\r]/g, "");
const listOf = (text) => unticked(text).split("\n").filter((line) => line.startsWith("- [ ] ")).join("\n");
// New text with the boxes a person ticked in the old text still ticked, where the line is still owed.
export const withTicks = (body, old) => {
  const ticked = new Set(plain(old).split("\n").filter((line) => /^- \[[xX]\] /.test(line)).map((line) => line.slice(6)));
  return body.replace(/^- \[ \] (.*)$/gm, (line, text) => (ticked.has(plain(text)) ? `- [x] ${text}` : line));
};

// A short mark of a list of findings, so the published record of what the sweep last wrote stays small.
const markOf = (list) => createHash("sha256").update(list).digest("hex").slice(0, 16);
/** The mark of what a repository owes: the finding lines the sweep writes for it. */
export const listMark = (owed) => markOf(listOf(issueBody(owed)));

/**
 * The app's one issue in a repository, open or closed, if any. It is the app's own issue whose number the last run
 * recorded (`known`), or else the newest of the app's issues that has the sweep's marker in its text or the sweep's
 * title: a person may change the title, the text or both, and it is still found. A closed one says whether the app
 * closed it (`byApp`). `denied` when the app may not read issues there (or the repository has none).
 */
export async function findIssue(gh, repo, known = null) {
  try {
    const mine = (await gh.all(`repos/${repo}/issues?state=all&creator=${encodeURIComponent(APP)}`)).filter((issue) => !issue.pull_request);
    const recorded = known === null ? undefined : mine.find((issue) => issue.number === known);
    // A number on record that the list does not have: the lookup cannot be trusted, so nothing is decided from it.
    if (known !== null && !recorded) return { missing: known };
    const found = recorded ?? mine.find((issue) => (issue.body ?? "").includes(MARK) || issue.title === TITLE);
    if (found?.state !== "closed") return { issue: found ?? null };
    return { issue: { ...found, byApp: (await gh.get(`repos/${repo}/issues/${found.number}`)).closed_by?.login === APP } };
  } catch (error) {
    if (denied(error)) return { denied: error.status };
    throw error;
  }
}

/**
 * What the issue needs: nothing, opening, an edit because the text changed, closing because nothing is owed, or
 * reopening. A closed issue is reopened when the app closed it and something is owed again, or when a person closed it
 * and the findings have changed since. A person's close of unchanged findings stands (`closed-by-person`). "Changed"
 * is against `wrote`, the mark of the list the sweep itself last wrote there, so a person's edit of the text is not a
 * change; the issue's own text is read only when no run has recorded one.
 */
export function planOf(owed, issue, wrote = null) {
  const shut = issue?.state === "closed";
  if (!owed.length) return issue && !shut ? "close" : "none";
  if (!issue) return "open";
  const body = issueBody(owed);
  if (shut) return issue.byApp || (wrote ?? markOf(listOf(issue.body))) !== listMark(owed) ? "reopen" : "closed-by-person";
  return unticked(issue.body) === body.trim() ? "unchanged" : "update";
}

/**
 * Keeps a repository's one issue in step with what it owes: opened when something is owed and there is none, edited
 * when the text changed, closed when nothing is owed, reopened as {@link planOf} says. `denied` says the app may not
 * write issues there (or the repository has none), with GitHub's status. With `hold` an issue is neither opened nor
 * reopened (`held`); with `dryRun` nothing is written, and the state says what would be (`would-open`). The title
 * is set only when the issue is opened, so one a person renamed keeps its name.
 */
export async function keepIssue(gh, repo, owed, { found = null, hold = false, dryRun = false, wrote = null } = {}) {
  const { issue, denied: status, missing } = found ?? (await findIssue(gh, repo));
  if (status) return { state: "denied", status, action: "read" };
  if (missing) return { state: "missing", number: missing };
  const plan = planOf(owed, issue, wrote);
  const where = issue ? { number: issue.number, url: issue.html_url } : {};
  if (plan === "none" || plan === "unchanged" || plan === "closed-by-person") return { state: plan, ...where };
  if ((plan === "open" || plan === "reopen") && hold) return { state: "held", ...where };
  if (dryRun) return { state: `would-${plan}`, ...where };
  try {
    if (plan === "close") {
      // Closed first: if the comment then fails, the next run has nothing left to do and adds no second comment.
      await gh.patch(`repos/${repo}/issues/${issue.number}`, { state: "closed", state_reason: "completed" });
      try {
        await gh.post(`repos/${repo}/issues/${issue.number}/comments`, { body: "Nothing is owed any more: Ouro check's repository rules find nothing here." });
      } catch (error) {
        return { state: "closed", ...where, comment: "failed", status: error.status ?? null };
      }
      return { state: "closed", ...where };
    }
    if (plan === "open") {
      const made = await gh.post(`repos/${repo}/issues`, { title: TITLE, body: issueBody(owed) });
      return { state: "opened", number: made.number, url: made.html_url };
    }
    const body = withTicks(issueBody(owed), issue.body);
    await gh.patch(`repos/${repo}/issues/${issue.number}`, plan === "reopen" ? { state: "open", body } : { body });
    return { state: plan === "reopen" ? "reopened" : "updated", ...where };
  } catch (error) {
    if (denied(error)) return { state: "denied", status: error.status, action: plan, ...where };
    throw Object.assign(error, { action: plan, where });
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
    // A repository never follows itself, and a Desk pin is not Ouro UI.
    if (pins.some((pin) => REPOS[pin.follows] && REPOS[pin.follows] !== item.full_name)) return true;
  }
  return false;
}

/** One repository, read only: whether it uses Ouro UI, and if so what its default branch owes and its open issue. */
export async function readRepo(gh, item, known = null, reader = null) {
  const base = { id: item.id ?? null, repo: item.full_name };
  if (!(await usesOuroUi(gh, item))) return { ...base, state: "unused", owed: [], issue: { state: "none" } };
  const files = readTarball(await gh.get(`repos/${item.full_name}/tarball/${encodeURIComponent(item.default_branch)}`, { raw: true }));
  return { ...base, state: "read", owed: owedOf(files), found: reader ? await findIssue(reader, item.full_name, known) : { issue: null } };
}

const within = (ms, work) => {
  let timer;
  const late = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error("took too long"), { status: "timeout" })), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
};

/**
 * Every public repository of every installation that is not archived and not a fork: one GitHub lists with `private`
 * exactly false, so a repository with no visibility value is left out like a private one, before any request about
 * it. First each is read, the ones the last run skipped before the rest; then the issues are written, unless more
 * than {@link MAX_NEW} would be new or reopened, in which case none is. An issue is written only in a repository
 * `issuesIn` names, so with no list nothing is written anywhere. One `own` names keeps its own from the published list. `log` gets one line a repository that uses Ouro UI.
 */
export async function sweep({ appId, privateKey, makeGitHub = createGitHub, only = null, dryRun = false, now = () => new Date(), log = console.log, previous = null, limitMs = REPO_LIMIT_MS, issuesIn = [], own = [], skip = [], known = {}, readToken = null } = {}) {
  // Issues are read with the workflow's own token, not the app's: the app has no Issues permission, and GitHub then
  // answers its list with the issues left out and no error. The app's token is used only to read code and to write.
  if (issuesIn.length && !readToken) throw new Error("give readToken (the workflow's own token, with issues: read): the app's token cannot list issues, so no issue is written without it");
  const reader = issuesIn.length ? makeGitHub({ token: readToken }) : null;
  const app = () => makeGitHub({ token: appJwt(appId, privateKey, now().getTime()), scheme: "Bearer" });
  const installations = await app().all("app/installations");
  const before = new Map((previous?.skipped ?? []).map((entry) => [entry.id, entry.runs]));
  // What the sweep last wrote in each repository: its issue's number and the mark of its list. An entry changes only
  // when this run finds or writes the issue, so a repository this run cannot read keeps its record. Only a repository
  // the list names has one, so the published record names nothing the list does not.
  const kept = Object.fromEntries(Object.entries(previous?.kept ?? {}).filter(([repo]) => issuesIn.includes(repo)));
  const repos = [];
  const read = [];
  const seen = new Set();
  let left = 0;
  let unread = 0;
  for (const installation of installations) {
    let gh;
    let list;
    try {
      const { token } = await app().post(`app/installations/${installation.id}/access_tokens`, {});
      gh = makeGitHub({ token });
      list = await gh.all("installation/repositories", "repositories");
    } catch (error) {
      log(`an installation could not be read: ${error.status ?? "error"}`);
      unread += 1;
      continue;
    }
    const mine = list.filter((item) => item.private === false && !item.archived && !item.fork && !skip.includes(item.full_name) && (!only || only.includes(item.full_name)));
    // The ones the last run skipped come first, so one slow repository cannot be missed run after run.
    mine.sort((a, b) => Number(before.has(b.id)) - Number(before.has(a.id)));
    for (const item of mine) {
      let swept;
      try {
        // The number the last run recorded, or else the one the list gives for an issue opened before there was a record.
        const number = kept[item.full_name]?.number ?? known[item.full_name] ?? null;
        swept = await within(limitMs, readRepo(gh, item, number, issuesIn.includes(item.full_name) ? reader : null));
      } catch (error) {
        swept = { id: item.id ?? null, repo: item.full_name, state: "failed", status: error.status ?? null, owed: [], issue: { state: "none" } };
      }
      if (swept.state !== "unused") seen.add(swept.repo);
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
  const mayWrite = (repo) => issuesIn.includes(repo);
  const fresh = read.filter(({ swept }) => mayWrite(swept.repo) && !swept.found.denied && !swept.found.missing && ["open", "reopen"].includes(planOf(swept.owed, swept.found.issue, kept[swept.repo]?.list))).length;
  const hold = fresh > MAX_NEW;
  for (const { gh, swept } of read) {
    const { found, ...rest } = swept;
    try {
      rest.issue = mayWrite(rest.repo) ? await keepIssue(gh, rest.repo, rest.owed, { found, hold, dryRun, wrote: kept[rest.repo]?.list }) : { state: own.includes(rest.repo) ? "keeps-its-own" : "report-only" };
    } catch (error) {
      rest.issue = { state: "failed", status: error.status ?? null, action: error.action ?? "read", ...error.where };
    }
    // The issue now says what is owed today; or it was found with no record yet, and its text is the list to go by.
    if (["opened", "updated", "reopened", "unchanged", "closed"].includes(rest.issue.state)) kept[rest.repo] = { number: rest.issue.number, list: listMark(rest.owed) };
    else if (mayWrite(rest.repo) && found.issue && !kept[rest.repo]) kept[rest.repo] = { number: found.issue.number, list: markOf(listOf(found.issue.body)) };
    repos.push(rest);
    log(lineOf(rest));
  }
  return { schema: 3, generatedAt: now().toISOString(), installations: installations.length, installationsUnread: unread, notUsingOuroUi: left, held: hold ? fresh : 0, unseen: only ? [] : [...issuesIn, ...own].filter((repo) => !seen.has(repo)), kept, repos };
}

/** One log line for a repository. */
export function lineOf(swept) {
  if (swept.state === "failed") return `${swept.repo}: could not be read (${swept.status ?? "error"})`;
  const count = (rule) => swept.owed.filter((item) => item.rule === rule).length;
  return `${swept.repo}: ${swept.owed.length ? Object.entries(LABELS).filter(([rule]) => count(rule)).map(([rule, label]) => `${count(rule)} ${label.replace(/^No /, "no ")}`).join(", ") : "nothing owed"}; issue ${swept.issue.state}${swept.issue.url ? ` ${swept.issue.url}` : ""}${swept.issue.status ? ` (${swept.issue.status})` : ""}`;
}

/** What is published: each repository read, with what it owes, and the ones skipped by GitHub's number for them, which the next run reads first. */
export function publicView(report) {
  return {
    schema: 3,
    generatedAt: report.generatedAt,
    installations: report.installations,
    installationsUnread: report.installationsUnread,
    notUsingOuroUi: report.notUsingOuroUi,
    held: report.held,
    unseen: report.unseen,
    kept: report.kept,
    skipped: report.repos.filter((repo) => repo.state === "failed").map((repo) => ({ id: repo.id, runs: repo.runs })),
    repos: report.repos.map((repo) => ({ repo: repo.repo, state: repo.state, ...(repo.state === "failed" ? { status: repo.status } : {}), owed: repo.owed, issue: repo.issue })).sort((a, b) => a.repo.localeCompare(b.repo)),
  };
}

const DOING = { open: "opened", reopen: "reopened", update: "updated", close: "closed", read: "read" };
/**
 * What the run could not do and a person has to look at, one line each, from the public view: an installation or a
 * repository it could not read, a repository the list names that it did not read, an issue it could not write, and an
 * issue held by the limit. What a repository owes, an issue a person closed and a report-only repository are not here.
 */
export function incompleteOf(view) {
  const lines = [];
  if (view.installationsUnread) lines.push(`${view.installationsUnread} of the app's installations could not be read, so their repositories are missing`);
  for (const repo of view.unseen ?? []) lines.push(`${repo}: \`.github/owed-issues.json\` names it, and it was not read (the app cannot see it, it is not public, or it does not use Ouro UI)`);
  for (const repo of view.repos) {
    const where = repo.issue.url ? ` ${repo.issue.url}` : "";
    if (repo.state === "failed") lines.push(`${repo.repo}: could not be read (${repo.status ?? "error"})`);
    else if (repo.issue.state === "failed" || repo.issue.state === "denied") lines.push(`${repo.repo}: its issue${where} could not be ${DOING[repo.issue.action]} (${repo.issue.status ?? "error"})`);
    else if (repo.issue.comment === "failed") lines.push(`${repo.repo}: its issue${where} was closed, and the comment saying why could not be posted (${repo.issue.status ?? "error"}); no run tries that comment again`);
    else if (repo.issue.state === "missing") lines.push(`${repo.repo}: issue #${repo.issue.number} is on record as its issue, and the lookup did not find it, so nothing was written there and no other issue was opened`);
    else if (repo.issue.state === "held") lines.push(`${repo.repo}: its issue${where} was not opened, held by the limit of ${MAX_NEW} a run`);
  }
  return lines;
}

/** The run's summary, as Markdown, from the public view. */
export function summaryOf(view) {
  const owing = view.repos.filter((repo) => repo.owed.length);
  const lines = ["### What each repository still owes", "", `${view.repos.length} public repositories use Ouro UI and were read. ${owing.length} owe something. ${view.notUsingOuroUi} more do not use Ouro UI and were left alone, as forks and archived repositories are. A repository that is not public is not read.`, ""];
  if (view.held) {
    const held = view.repos.filter((repo) => repo.issue.state === "held").map((repo) => repo.repo);
    lines.push(`**No new issue was opened.** This run would have opened ${view.held}, over the limit of ${MAX_NEW} a run, which is there so a wrong scope cannot spread: ${held.join(", ")}. Check the list, then open them a few at a time with \`--only\`.`, "");
  }
  if (owing.length) lines.push(`| Repository | ${Object.values(LABELS).join(" | ")} | Issue |`, `|---|${Object.keys(LABELS).map(() => "---|").join("")}---|`, ...owing.map((repo) => `| ${repo.repo} | ${Object.keys(LABELS).map((rule) => repo.owed.filter((item) => item.rule === rule).length).join(" | ")} | ${repo.issue.url ?? repo.issue.state} |`), "");
  const reported = view.repos.filter((repo) => repo.owed.length && repo.issue.state === "report-only").length;
  if (reported) lines.push(`${reported} of them are reported here only: an issue is kept just in the repositories \`.github/owed-issues.json\` lists.`, "");
  const theirs = view.repos.filter((repo) => repo.owed.length && repo.issue.state === "keeps-its-own").length;
  if (theirs) lines.push(`${theirs} of them keep their own issue from this list, with \`owed-to-do.yml\`.`, "");
  const shut = view.repos.filter((repo) => repo.issue.state === "closed-by-person").length;
  if (shut) lines.push(`${shut} of them have an issue a person closed. It stays closed until that repository's list changes.`, "");
  const deniedCount = view.repos.filter((repo) => repo.issue.state === "denied").length;
  if (deniedCount) lines.push(`The app could not write an issue in ${deniedCount} repositories: it lacks the Issues permission there, or the repository has issues turned off.`, "");
  if (view.installationsUnread) lines.push(`${view.installationsUnread} of the app's installations could not be read, so their repositories are missing here.`, "");
  const failed = view.repos.filter((repo) => repo.state === "failed").length;
  const again = view.skipped.filter((entry) => entry.runs > 1).length;
  if (failed) lines.push(`${failed} repositories were skipped: they could not be read, or took too long. The next run reads them first.${again ? ` ${again} of them were skipped on the run before too.` : ""}`, "");
  const gaps = incompleteOf(view);
  if (gaps.length) lines.push("**This run is not complete, so its workflow run fails.** What it could not do:", "", ...gaps.map((gap) => `- ${gap}`), "");
  return `${lines.join("\n")}\n`;
}

/**
 * The list of where an issue may be kept, from its file: `issues`, `own` and `skip`, each a list of `owner/name`. Anything
 * else (no file, text that is not JSON, no `issues`, an entry of another shape, a name in two of them) throws, saying what is
 * wrong, so a broken list writes nothing.
 */
export function readList(path) {
  const bad = (what) => new Error(`${path}: ${what}, so no issue is written`);
  let list;
  try {
    list = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw bad(error.code === "ENOENT" ? "the file is missing" : "it is not JSON");
  }
  if (!list || typeof list !== "object" || Array.isArray(list)) throw bad("it is not an object");
  const { issues, own = [], skip = [], known = {} } = list;
  for (const [key, names] of Object.entries({ issues, own, skip })) {
    if (!Array.isArray(names)) throw bad(`\`${key}\` is not a list`);
    const odd = names.find((name) => typeof name !== "string" || !/^[\w.-]+\/[\w.-]+$/.test(name));
    if (odd !== undefined) throw bad(`\`${key}\` has ${JSON.stringify(odd)}, which is not owner/name`);
  }
  for (const [one, names, other, others] of [["issues", issues, "skip", skip], ["issues", issues, "own", own], ["own", own, "skip", skip]]) {
    const both = names.find((name) => others.includes(name));
    if (both) throw bad(`${both} is in both \`${one}\` and \`${other}\``);
  }
  // `known`: the number of an issue the sweep opened before it kept a record, so the first run with a record looks for it.
  if (!known || typeof known !== "object" || Array.isArray(known)) throw bad("`known` is not an object");
  for (const [repo, number] of Object.entries(known)) {
    if (!issues.includes(repo)) throw bad(`\`known\` names ${JSON.stringify(repo)}, which is not in \`issues\``);
    if (!Number.isInteger(number) || number < 1) throw bad(`\`known\` has ${JSON.stringify(number)} for ${repo}, which is not an issue number`);
  }
  return { issuesIn: issues, own, skip, known };
}

/**
 * The last run's published report, from its file: what the sweep goes by for the issues it wrote (`kept`) and the
 * repositories it skipped (`skipped`). A report from before either was recorded has neither, and is read as it is.
 * Anything else (no file, text that is not JSON, a `kept` or `skipped` of another shape) throws, saying what is wrong,
 * so a run never writes from a record it could not read.
 */
export function readPrevious(path) {
  const bad = (what) => new Error(`${path}: ${what}, so the sweep does not run`);
  let report;
  try {
    report = JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    throw bad(error.code === "ENOENT" ? "the last run's report is missing" : "the last run's report is not JSON");
  }
  if (!report || typeof report !== "object" || Array.isArray(report)) throw bad("the last run's report is not an object");
  const { kept = {}, skipped = [] } = report;
  if (!kept || typeof kept !== "object" || Array.isArray(kept)) throw bad("its `kept` is not an object");
  for (const [repo, entry] of Object.entries(kept)) {
    const fine = /^[\w.-]+\/[\w.-]+$/.test(repo) && entry && typeof entry === "object" && Number.isInteger(entry.number) && entry.number > 0 && typeof entry.list === "string";
    if (!fine) throw bad(`its \`kept\` entry for ${JSON.stringify(repo)} is not an issue number and the list written there`);
  }
  if (!Array.isArray(skipped) || skipped.some((entry) => !entry || !Number.isInteger(entry.id) || !Number.isInteger(entry.runs))) throw bad("its `skipped` is not a list of repository ids and run counts");
  return report;
}

export async function main(argv = process.argv.slice(2), env = process.env, { makeGitHub = createGitHub, log = console.log, limitMs = REPO_LIMIT_MS } = {}) {
  const args = { out: null, only: null, dryRun: false, previous: null, noPrevious: false, config: null, verdict: null };
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--out") args.out = resolve(argv[++index]);
    else if (argv[index] === "--dry-run") args.dryRun = true;
    else if (argv[index] === "--only") args.only = argv[++index].split(",");
    else if (argv[index] === "--previous") args.previous = resolve(argv[++index]);
    else if (argv[index] === "--no-previous") args.noPrevious = true;
    else if (argv[index] === "--config") args.config = resolve(argv[++index]);
    else if (argv[index] === "--verdict") args.verdict = resolve(argv[++index]);
    else throw new Error(`unknown argument ${argv[index]}`);
  }
  if (args.verdict) {
    // After the report is published: 1 when it lists work the run could not do, each as an error on the run's page.
    const gaps = incompleteOf(JSON.parse(readFileSync(args.verdict, "utf8")));
    for (const gap of gaps) log(`::error::${gap}`);
    return gaps.length ? 1 : 0;
  }
  // No list, no writes: without --config only a dry run goes on, and a list that is wrong stops the run before any request.
  if (!args.config && !args.dryRun) throw new Error("give --config <the list of where an issue may be kept>, or --dry-run to read only");
  const list = args.config ? readList(args.config) : {};
  if (!env.OURO_CURRENT_APP_ID || !env.OURO_CURRENT_PRIVATE_KEY) throw new Error("set OURO_CURRENT_APP_ID and OURO_CURRENT_PRIVATE_KEY (the app's ID and private key)");
  if (list.issuesIn?.length && !env.OWED_READ_TOKEN) throw new Error("set OWED_READ_TOKEN (the workflow's own token, with issues: read): the app's token cannot list issues, so no issue is written without it");
  // The last run's published report is the sweep's memory of what it wrote. A writing run says which it has: the
  // report (--previous) or none yet (--no-previous). A report that cannot be read stops the run before any request.
  if (args.previous && args.noPrevious) throw new Error("give --previous <the last run's report> or --no-previous, not both");
  if (!args.previous && !args.noPrevious && !args.dryRun) throw new Error("give --previous <the last run's report>, or --no-previous when none is published yet, or --dry-run to read only");
  const previous = args.previous ? readPrevious(args.previous) : null;
  const report = await sweep({ appId: env.OURO_CURRENT_APP_ID, privateKey: env.OURO_CURRENT_PRIVATE_KEY, makeGitHub, only: args.only, dryRun: args.dryRun, log, previous, limitMs, readToken: env.OWED_READ_TOKEN ?? null, ...list });
  const view = publicView(report);
  if (args.out) {
    mkdirSync(dirname(args.out), { recursive: true });
    writeFileSync(args.out, `${JSON.stringify(view, null, 2)}\n`);
  }
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, summaryOf(view));
  // 0 once the report is written, whatever it says: `--verdict` on it is what fails a run for work left undone.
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
