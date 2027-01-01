// The pages an app has on one platform and still has to draw from its shared description (Ouro's composed tree), each as
// an issue in the app's repository, so agents can take them side by side. scripts/part-needs.mjs does the same for a
// kit's parts. .github/workflows/page-needs.yml runs it in an app's repository.
//
//   node scripts/page-needs.mjs <checkout>           say what is missing
//   node scripts/page-needs.mjs <checkout> --file    also keep the issues, in GITHUB_REPOSITORY with GH_TOKEN
//
// The app says where to look in pages/pages.json:
//
//   {
//     "app": "Sources/App",                 today's app, in SwiftUI
//     "shared": "Packages/Pages/Sources",   the shared description, in Swift
//     "platforms": { "web": ["pages/web/press"], "Android": ["pages/android/press"] },   what presses each platform's pages
//     "guide": "pages/README.md",           how to add a page, linked from each issue
//     "why": "Noor asked for the web app.",  who asked for it, first in each issue, which also gets the label asked-for; optional
//     "pages": { "The log": { "views": ["LogPage", "EarlierSheet"], "file": "Log.swift", "note": "It stays on the phone." } },
//     "notPages": { "RootView": "chooses between the pages" }
//   }
//
// Nobody lists the pages: they are the app's views named …View, …Page, …Screen or …Sheet, and any other view it opens as
// a sheet, a cover, a tab or a pushed page. A new one is found the day it is on main. `pages` joins views that are one
// piece of work, and can name any view of the app. `notPages` says why one is not a page.
//
// A page is finished when a type in `shared` has a line `/// Draws: LogPage, EarlierSheet` above it, which goes in with
// the last of what the page does, and when each platform's presses keep a picture of it: `log-light` for a type `Log`,
// or a file `LogTest`, `LogTests` or `log.mjs`.
import { appendFileSync, existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { BOT, gitHubCalls } from "./part-needs.mjs";
import { treeFiles } from "./tree.mjs";

export const CONFIG = "pages/pages.json";
const LABEL = "page-needed";
/** Whatever hands out work puts issues with this label first, because a person asked for them. */
const ASKED = "asked-for";
const START = "<!-- page-needs:start (rewritten by each run; write below the end) -->";
const END = "<!-- page-needs:end -->";
export const marker = (view) => `<!-- ouro-page: ${view} -->`;

const VIEW = /^[ \t]*(?:(?:public|private|fileprivate|internal|final|@\w+)\s+)*(?:struct|class)\s+(\w+)\s*(?:<[^>{]*>)?\s*:\s*([^{]*)\{/gm;
const DRAWS_ITSELF = /\b(?:View|UIViewRepresentable|UIViewControllerRepresentable)\b/;
const NAMED = /(?:View|Page|Screen|Sheet)$/;
const OPENS = /\.(?:\w*[sS]heet|fullScreenCover|navigationDestination|popover)\([^\n]*?\)\s*\{|\bNavigationLink\s*\{|\bTab\([^\n]*?\)\s*\{/g;
const BUILDS = /\b([A-Z]\w*)\s*[({]/g;
const DRAWS = /^[ \t]*\/\/\/ Draws: ([\w, ]+?)\.?[ \t]*\n(?:[ \t]*(?:\/\/\/.*|@.*)\n)*[ \t]*(?:(?:public|private|fileprivate|internal|final)\s+)*(?:struct|class|enum|actor)\s+(\w+)/gm;

const withoutComments = (text) => text.replace(/^[ \t]*\/\/.*$/gm, "");

/** The Swift files under `folder` in `root`, by path from `root`, without tests. */
function swift(root, folder) {
  if (!existsSync(join(root, folder))) throw new Error(`${folder} is not in this repository. Fix it in ${CONFIG}.`);
  return Object.fromEntries(
    treeFiles(join(root, folder))
      .filter((path) => path.endsWith(".swift") && !/Tests?\//.test(path))
      .sort()
      .map((path) => [`${folder}/${path}`, readFileSync(join(root, folder, path), "utf8")]),
  );
}

/** Every view the app has, and its file. */
function viewsOf(files) {
  const views = new Map();
  for (const [path, text] of Object.entries(files)) {
    for (const [, name, kinds] of withoutComments(text).matchAll(VIEW)) if (DRAWS_ITSELF.test(kinds)) views.set(name, path);
  }
  return views;
}

/** Every page of the app, `{ view, path }`, in the order of its files. */
export function pagesOf(files) {
  const views = viewsOf(files);
  const opened = new Set();
  for (const text of Object.values(files).map(withoutComments)) {
    for (const found of text.matchAll(OPENS)) {
      const from = found.index + found[0].length;
      // The first view of the app's own inside: what it opens, past any wrapper named in `notPages`.
      for (const [, name] of [...text.slice(from, from + 300).matchAll(BUILDS)].slice(0, 3)) if (views.has(name)) opened.add(name);
    }
  }
  return [...views].filter(([view]) => NAMED.test(view) || opened.has(view)).map(([view, path]) => ({ view, path }));
}

/** Whether a platform's presses keep a picture of what a shared type draws, or have a test named after it. */
const pressed = (text, type) => new RegExp(`(?:^|["'\`/])${type.toLowerCase()}(?:-|\\.[cm]?[jt]sx?$)|\\b${type}Tests?\\b`, "m").test(text);

/** Which shared type draws each of today's views. */
export function drawnBy(files) {
  const by = new Map();
  for (const text of Object.values(files)) {
    for (const [, views, type] of text.matchAll(DRAWS)) for (const view of views.split(",")) by.set(view.trim(), type);
  }
  return by;
}

/**
 * The pages still to draw, `{ title, views, note, missing }`: `views` are the ones nothing shared draws, with their files,
 * and `missing` the platforms whose presses never name what draws the rest. `wrong` says what in the config or the shared
 * code names a view the app no longer has.
 */
export function pageNeeds({ config, app, shared, presses }) {
  const pages = pagesOf(app);
  const known = viewsOf(app);
  const by = drawnBy(shared);
  const skipped = config.notPages ?? {};
  const joined = Object.entries(config.pages ?? {});
  const wrong = [
    ...joined.flatMap(([title, page]) => page.views.filter((view) => !known.has(view)).map((view) => `${CONFIG} has ${view} in "${title}"`)),
    ...Object.keys(skipped).filter((view) => !known.has(view)).map((view) => `${CONFIG} says why ${view} is not a page`),
    ...[...by].filter(([view]) => !known.has(view)).map(([view, type]) => `${type} says it draws ${view}`),
  ].map((what) => `${what}, and ${config.app} has no view of that name.`);
  const placed = new Set(joined.flatMap(([, page]) => page.views));
  const pieces = [
    ...joined.map(([title, page]) => ({ title, note: page.note, file: page.file, views: page.views.filter((view) => known.has(view) && !(view in skipped)) })),
    ...pages.filter((page) => !placed.has(page.view) && !(page.view in skipped)).map((page) => ({ title: page.view, views: [page.view] })),
  ].filter((piece) => piece.views.length > 0);
  const needs = [];
  for (const piece of pieces) {
    const undrawn = piece.views.filter((view) => !by.has(view)).map((view) => ({ view, path: known.get(view) }));
    const types = [...new Set(piece.views.map((view) => by.get(view)).filter(Boolean))];
    const missing = Object.keys(config.platforms).filter((platform) => types.some((type) => !pressed(presses[platform] ?? "", type)));
    if (undrawn.length > 0 || missing.length > 0) needs.push({ title: piece.title, note: piece.note, file: piece.file, all: piece.views, views: undrawn, missing, types });
  }
  return { pages, needs, wrong };
}

const list = (words) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);

export function issueFor(need, config, repo) {
  const link = (path) => `https://github.com/${repo}/blob/main/${path}`;
  const platforms = Object.keys(config.platforms);
  return {
    title: `Draw "${need.title}" from the shared pages, on ${list(platforms)}`,
    labels: [LABEL, ...(config.why ? [ASKED] : [])],
    body: [
      `${need.all.map(marker).join("")}\n${START}`,
      ...(config.why ? [config.why] : []),
      need.views.length > 0
        ? `Today's app has ${need.views.length === 1 ? "this page" : "these"}, and the shared pages don't have all of ${need.views.length === 1 ? "it" : "them"} yet:\n\n${need.views.map(({ view, path }) => `- [\`${view}\`](${link(path)})`).join("\n")}`
        : `The shared pages have this one, as ${list(need.types.map((type) => `\`${type}\``))}.`,
      ...(need.missing.length > 0 ? [`Nothing presses ${list(need.types.map((type) => `\`${type}\``))} on ${list(need.missing)} yet, so nobody knows it works there.`] : []),
      ...(need.note ? [need.note] : []),
      "**To do**",
      [
        "1. List what the page does today: every button, message, rule and state, each marked keep, change or drop. Put the list in the pull request.",
        `2. Describe it once, in ${need.file ? `[\`${need.file}\`](${link(`${config.shared}/${need.file}`)})` : `a file of its own in \`${config.shared}\``}. Use made-up people and words. When everything marked keep is there, put \`/// Draws: ${need.all.join(", ")}\` above its type: that line says it's finished.`,
        `3. Press it on ${list(platforms)}, in light and dark, and put the pictures beside today's page in the pull request.`,
      ].join("\n"),
      `${config.guide ? `[How to add a page](${link(config.guide)}) says how. ` : ""}[Claim this issue](https://github.com/ourostack/.github/blob/main/agents/claim-before-building.md) and start now: no page waits for another, and no platform for another. When a kit doesn't draw a part yet, land what the others can draw. Write "Part of" this issue in each pull request, never "Closes": it closes by itself once nothing is missing. When core has no such part, open one issue for it in [ouro-ui-core](https://github.com/ourostack/ouro-ui-core/issues), for any app, after looking for one that's there.`,
      `**Done when** everything marked keep is on all of them. If this isn't a page, say why under \`notPages\` in [${CONFIG}](${link(CONFIG)}) instead. The text above is kept up to date by [page-needs](https://github.com/ourostack/ouro-ui/blob/main/scripts/page-needs.mjs).`,
      END,
    ].join("\n\n"),
  };
}

const ours = (issue) => issue.user?.login === BOT && issue.labels.some((label) => label.name === LABEL);
/** Somebody who can change the repository wrote it. The workflow's token sees a member whose membership is private as a contributor, so `fileIssues` asks about those. */
const trusted = (issue) => issue.user?.login === BOT || issue.canWrite === true || ["OWNER", "MEMBER", "COLLABORATOR"].includes(issue.author_association);
const about = (issue, need, text) => trusted(issue) && (need.all.some((view) => (issue.body ?? "").includes(marker(view))) || (ours(issue) && issue.title === text.title));

/** The issue's text with this run's part in place of the last one's, and whatever anybody added around it kept. */
export function withText(old, fresh) {
  const from = old.indexOf(START);
  const to = old.indexOf(END);
  if (from < 0 || to < from) return old; // somebody rewrote it, so it's theirs now
  const head = fresh.indexOf(START);
  const before = old.slice(0, from).replace(/<!-- ouro-page: \w+ -->/g, "").trim();
  return `${fresh.slice(0, head)}${before ? `${before}\n` : ""}${fresh.slice(head)}${old.slice(to + END.length)}`;
}

/**
 * What to do to the app's issues. An open one about any of a page's views, whoever opened it, is enough, and one of the
 * workflow's own is kept up to date, with any label it lacks. One that was closed with the page still missing is opened again: a page that needn't
 * be drawn goes in `notPages`. An issue is used for one page, so a page split in two gets a second.
 */
export function planIssues({ needs, issues, issueOf }) {
  const plan = { create: [], update: [], label: [], reopen: [], close: [] };
  const used = new Set();
  const addLabels = (issue, { labels }) => {
    const lacking = labels.filter((name) => !issue.labels.some((label) => label.name === name));
    if (lacking.length > 0) plan.label.push({ issue, labels: lacking });
  };
  const free = (need, text, state) => issues.filter((issue) => issue.state === state && !used.has(issue.number) && about(issue, need, text));
  for (const need of needs) {
    const text = issueOf(need);
    const open = free(need, text, "open");
    if (open.length > 0) {
      const keep = open.find((issue) => !ours(issue)) ?? open[0];
      used.add(keep.number);
      const body = ours(keep) ? withText(keep.body, text.body) : keep.body;
      if (body !== keep.body) plan.update.push({ issue: keep, text: { body } });
      if (ours(keep)) addLabels(keep, text);
      continue;
    }
    const closed = free(need, text, "closed").filter(ours).sort((a, b) => b.number - a.number)[0];
    if (closed) {
      used.add(closed.number);
      plan.reopen.push({ issue: closed, text: { body: withText(closed.body, text.body) } });
      addLabels(closed, text);
    } else plan.create.push(text);
  }
  plan.close = issues.filter((issue) => issue.state === "open" && ours(issue) && !used.has(issue.number) && (issue.body ?? "").includes("<!-- ouro-page: "));
  return plan;
}

export async function fileIssues({ needs, config, repo, token, request, log = console.log }) {
  const { call, all } = gitHubCalls(token, request);
  const base = `https://api.github.com/repos/${repo}/issues`;
  const issues = [...(await all(`${base}?state=open`)), ...(await all(`${base}?state=closed&labels=${LABEL}`))].filter((issue) => !issue.pull_request);
  for (const issue of issues.filter((issue) => issue.author_association === "CONTRIBUTOR" && issue.user?.login !== BOT && /<!-- ouro-page: /.test(issue.body ?? ""))) {
    const answer = await call(`https://api.github.com/repos/${repo}/collaborators/${issue.user.login}/permission`, { allow404: true });
    issue.canWrite = ["admin", "write"].includes(answer?.permission);
  }
  const plan = planIssues({ needs, issues, issueOf: (need) => issueFor(need, config, repo) });
  for (const issue of plan.close) {
    await call(`${base}/${issue.number}`, { method: "PATCH", body: { state: "closed", state_reason: "completed" } });
    await call(`${base}/${issue.number}/comments`, { method: "POST", body: { body: "Closed: the shared pages draw this on every platform now, it's in another issue, or it's no longer a page of the app." } });
    log(`Closed ${issue.html_url}.`);
  }
  for (const { issue, text } of plan.update) {
    await call(`${base}/${issue.number}`, { method: "PATCH", body: text });
    log(`Updated ${issue.html_url}.`);
  }
  for (const { issue, labels } of plan.label) {
    await call(`${base}/${issue.number}/labels`, { method: "POST", body: { labels } }); // adds, where a PATCH would drop everybody else's
    log(`Labelled ${issue.html_url} ${list(labels)}.`);
  }
  for (const { issue, text } of plan.reopen) {
    await call(`${base}/${issue.number}`, { method: "PATCH", body: { ...text, state: "open" } });
    await call(`${base}/${issue.number}/comments`, { method: "POST", body: { body: `Opened again: the page is still missing, and the text above says where. If it isn't a page to draw, say why under \`notPages\` in ${CONFIG} and this closes by itself.` } });
    log(`Reopened ${issue.html_url}.`);
  }
  for (const text of plan.create) log(`Opened ${(await call(base, { method: "POST", body: text })).html_url}.`);
  return plan;
}

/** What the run says: each page and what is missing. */
export function report({ pages, needs, wrong }, config) {
  const platforms = Object.keys(config.platforms);
  return [
    `Today's app has ${pages.length} pages and sheets. ${needs.length === 0 ? "The shared pages draw all of them." : `Pieces of work left to draw them all from the shared pages: ${needs.length}.`}`,
    ...(needs.length === 0 ? [] : ["", "| Page | Not described yet | Not pressed yet on |", "|---|---|---|", ...needs.map((need) => `| ${need.title} | ${need.views.map(({ view }) => view).join(", ")} | ${(need.types.length === 0 ? platforms : need.missing).join(", ")} |`)]),
    ...wrong.map((line) => `\n${line}`),
  ].join("\n");
}

function read(root) {
  const config = JSON.parse(readFileSync(join(root, CONFIG), "utf8"));
  const text = (path) => {
    const full = join(root, path);
    if (!existsSync(full)) return "";
    return statSync(full).isDirectory() ? treeFiles(full).filter((file) => /\.(?:[cm]?[jt]sx?|java|kt|swift|sh)$/.test(file)).map((file) => `${file}\n${readFileSync(join(full, file), "utf8")}`).join("\n") : readFileSync(full, "utf8");
  };
  for (const [platform, paths] of Object.entries(config.platforms)) {
    if (!paths.some((path) => existsSync(join(root, path)))) throw new Error(`Nothing presses ${platform}'s pages: none of ${paths.join(", ")} is in this repository. Fix it in ${CONFIG}.`);
  }
  const presses = Object.fromEntries(Object.entries(config.platforms).map(([platform, paths]) => [platform, paths.map(text).join("\n")]));
  return { config, app: swift(root, config.app), shared: swift(root, config.shared), presses };
}

async function main([root, flag]) {
  if (!root || (flag && flag !== "--file")) {
    console.log("Usage: node scripts/page-needs.mjs <the app's checkout> [--file], with GITHUB_REPOSITORY and GH_TOKEN set for --file.");
    return 1;
  }
  const log = (line) => {
    console.log(line);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line.replace(/^::\w+::/, "")}\n\n`);
  };
  try {
    const data = read(root);
    const found = pageNeeds(data);
    if (found.pages.length === 0) throw new Error(`No pages found in ${data.config.app}. Check "app" in ${CONFIG}.`);
    log(report(found, data.config));
    if (found.wrong.length > 0) throw new Error(`No issue was changed, because a page that was renamed looks like one that is finished. Fix ${CONFIG} or the \`Draws:\` line first.`);
    if (flag) await fileIssues({ needs: found.needs, config: data.config, repo: process.env.GITHUB_REPOSITORY, token: process.env.GH_TOKEN, log });
    return 0;
  } catch (error) {
    log(`::error::${error.message}`);
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
