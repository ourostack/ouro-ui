// What to build next in the Apple, Android and Windows kits: the parts web has and a kit lacks with no reason recorded
// (scripts/parity-data/gaps.json), ordered by the apps that use them on web (the adoption ledger).
//
//   node scripts/part-needs.mjs --render                 fill in the parity page's "What to build next" (the Pages build)
//   node scripts/part-needs.mjs --file apple <checkout>  open issues in that kit's repository, from its own workflow
//
// --file reads the kit's source from <checkout>, the ledger from the adoption-data branch, and writes to
// GITHUB_REPOSITORY with GH_TOKEN. It opens an issue for a part only when a product uses the part on web and has an app
// on the kit's platform. Exit 1 says what to do.
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { componentMatrix, gapText, KIT_SOURCES, PAGE, readData } from "./parity-matrix.mjs";
import { treeFiles } from "./tree.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const LEDGER = "site/src/adoption/ledger.json";
const LEDGER_URL = "https://api.github.com/repos/ourostack/ouro-ui/contents/ledger.json?ref=adoption-data";
const SPECS = "https://api.github.com/repos/ourostack/ouro-ui-core/contents/standard/hx/components";
const START = "<!-- part-needs:start (filled in by node scripts/part-needs.mjs --render when the site is built) -->";
const END = "<!-- part-needs:end -->";
const KITS = { apple: "Apple", android: "Android", windows: "Windows" };
const LABEL = "part-needed";
export const BOT = "github-actions[bot]";
/** The most issues the workflow keeps open in one kit, so the list stays an order to build in. */
export const OPEN_AT_ONCE = 3;
const STALE_MS = 2 * 24 * 60 * 60 * 1000;

export const marker = (part) => `<!-- ouro-part: ${part} -->`;
const REOPENED = "<!-- ouro-part-reopened -->";

const needed = (need) => Object.keys(need.neededBy).length > 0;

/**
 * The gaps to build, in order: parts a product needs on a platform it has an app on, then by how many products use the
 * part on web, then the later part in web's registry order, which leaves no ties. A product counts once however
 * many web surfaces it has.
 */
export function partNeeds({ web, platforms, gaps, ledger }) {
  const rows = componentMatrix(web, platforms);
  const has = (part, id) => rows.some((row) => row.name === part && row[id]);
  const label = new Map();
  const uses = new Map();
  const apps = new Map(Object.keys(KITS).map((id) => [id, new Set()]));
  for (const surface of ledger.surfaces) {
    apps.get(surface.platform)?.add(surface.product);
    if (!Array.isArray(surface.parts?.value)) continue;
    if (!label.has(surface.product)) label.set(surface.product, surface.name);
    for (const part of surface.parts.value) uses.set(part, (uses.get(part) ?? new Set()).add(surface.product));
  }
  return rows
    .filter((row) => row.web)
    .map((row) => {
      const products = [...(uses.get(row.name) ?? [])];
      const missing = Object.keys(KITS).filter((id) => gapText(gaps, row.name, id, has) === "Not built yet" && !row[id]);
      return { name: row.name, missing, products: products.map((id) => label.get(id)), neededBy: Object.fromEntries(missing.map((id) => [id, products.filter((product) => apps.get(id).has(product)).map((product) => label.get(product))]).filter(([, names]) => names.length > 0)) };
    })
    .filter((need) => need.missing.length > 0)
    .sort((a, b) => Number(needed(b)) - Number(needed(a)) || b.products.length - a.products.length || web.names.indexOf(b.name) - web.names.indexOf(a.name));
}

/** The web products whose parts the ledger could not read, by name. */
export const unread = (ledger) => ledger.surfaces.filter((surface) => surface.platform === "web" && !Array.isArray(surface.parts?.value) && surface.parts?.value !== "n/a").map((surface) => surface.name);

export function renderNeeds(data) {
  const { ledger } = data;
  if (!ledger.surfaces.some((surface) => Array.isArray(surface.parts?.value))) return "The newest adoption ledger has no list of the parts our apps use, so there is no order to show. The next hourly ledger brings one.";
  const needs = partNeeds(data);
  const missed = unread(ledger);
  const names = (ids) => ids.map((id) => KITS[id]).join(", ");
  const used = needs.filter((need) => need.products.length > 0);
  const rest = needs.filter((need) => need.products.length === 0);
  return [
    `Read from our apps at ${ledger.generatedAt.slice(0, 16).replace("T", " ")} UTC.${missed.length > 0 ? ` Not read this time, so not counted: ${missed.join(", ")}.` : ""}`,
    "",
    "| Part | Apps that use it on web | Needed now on | Not built yet on |",
    "|---|---|---|---|",
    ...used.map((need) => `| [${need.name}](https://ui.ouroboros.bot/docs/${need.name}/) | ${need.products.join(", ")} | ${names(Object.keys(need.neededBy))} | ${names(need.missing)} |`),
    ...(rest.length > 0 ? ["", `None of the apps read here uses these yet: ${rest.map((need) => `${need.name} (${names(need.missing)})`).join("; ")}.`] : []),
  ].join("\n");
}

export function renderPage(page, data) {
  const start = page.indexOf(START);
  const end = page.indexOf(END);
  if (start < 0 || end < start) throw new Error(`${PAGE} has lost the markers "What to build next" is written between. Put them back: ${START} and ${END}.`);
  return `${page.slice(0, start)}${START}\n\n${renderNeeds(data)}\n\n${page.slice(end)}`;
}

const pascal = (part) => part.split("-").map((word) => word[0].toUpperCase() + word.slice(1)).join("");
const ouroName = (part) => `Ouro${pascal(part)}`;
/** One of us wrote it. A workflow's token sees a member whose membership is private as a contributor. */
export const trusted = (issue) => issue.user?.login === BOT || ["OWNER", "MEMBER", "COLLABORATOR", "CONTRIBUTOR"].includes(issue.author_association);
const mine = (issue) => issue.user?.login === BOT && issue.labels.some((label) => label.name === LABEL);
/** How a title names a part. A one-word part needs its Ouro prefix, because "Menu" or "Link" in a title can mean anything. */
const titled = (part) => new RegExp(`\\b(?:${[ouroName(part), ...(part.includes("-") ? [pascal(part), part] : [])].join("|")})\\b`);
/** Whether an issue is about a part: it carries the part's marker or names the component in its title, and one of us wrote it. */
const about = (issue, part) => trusted(issue) && ((issue.body ?? "").includes(marker(part)) || titled(part).test(issue.title));

export function issueFor(need, kit, spec) {
  const start = spec
    ? `Its spec and cases are in core: ${spec}`
    : `Core has no spec for it yet, so that comes first: write \`standard/hx/components/${need.name}.spec.json\` with its cases in [ouro-ui-core](https://github.com/ourostack/ouro-ui-core).`;
  return {
    title: `Build ${ouroName(need.name)}: our apps need it on ${KITS[kit]}`,
    labels: [LABEL],
    body: [
      `${need.neededBy[kit].join(" and ")} has [${need.name}](https://ui.ouroboros.bot/docs/${need.name}/) on web, and the same product has an app here, where this kit has no such part.`,
      start,
      "**Done when** the part is here and the spec's cases pass in this repository's tests.",
      `If ${KITS[kit]}'s own control does the job, or the part has no use here, say so in [gaps.json](https://github.com/ourostack/ouro-ui/blob/main/scripts/parity-data/gaps.json) instead. This issue then closes by itself.`,
      `The order for the rest is on the [parity page](https://ui.ouroboros.bot/docs/platforms/parity/#what-to-build-next).`,
      marker(need.name),
    ].join("\n\n"),
  };
}

/**
 * What to do to a kit's issues. An open issue about a part, whoever opened it, is enough. One of the workflow's own that
 * was closed with the gap still there is reopened once; closed again, it stays closed and is reported, and the parity
 * page still lists the gap. One whose gap now has a reason is closed. One whose part the kit now has takes up no room and
 * is reported, because only its spec's cases say whether it is done.
 */
export function planIssues({ needs, issues, kit, gapOf, reopenedBefore }) {
  const plan = { create: [], reopen: [], close: [], leftClosed: [], built: [] };
  for (const issue of issues.filter((issue) => issue.state === "open" && mine(issue))) {
    const part = /<!-- ouro-part: ([a-z0-9-]+) -->/.exec(issue.body ?? "")?.[1];
    if (!part) continue;
    const gap = gapOf(part);
    if (gap === null) plan.built.push(issue);
    else if (gap !== "Not built yet") plan.close.push({ issue, reason: gap });
  }
  let room = OPEN_AT_ONCE - (issues.filter((issue) => issue.state === "open" && mine(issue)).length - plan.close.length - plan.built.length);
  for (const need of needs.filter((need) => kit in need.neededBy)) {
    if (room <= 0) break;
    if (issues.some((issue) => issue.state === "open" && about(issue, need.name))) continue;
    const closed = issues.find((issue) => issue.state === "closed" && mine(issue) && issue.body.includes(marker(need.name)));
    if (closed && reopenedBefore(closed)) {
      plan.leftClosed.push({ issue: closed, need });
      continue;
    }
    if (closed) plan.reopen.push({ issue: closed, need });
    else plan.create.push(need);
    room -= 1;
  }
  return plan;
}

function kitFiles(checkout, pattern) {
  const files = {};
  for (const path of treeFiles(checkout)) {
    if (pattern.test(path)) files[path] = readFileSync(join(checkout, path), "utf8");
  }
  return files;
}

/** GitHub's API with one token: `call` for one answer, `all` for every page of a list. `request` is `fetch`. */
export function gitHubCalls(token, request = globalThis.fetch) {
  const call = async (url, { method = "GET", body, raw = false, allow404 = false } = {}) => {
    const response = await request(url, { method, headers: { accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    if (allow404 && response.status === 404) return null;
    if (!response.ok) throw new Error(`${method} ${url} answered ${response.status}. Run this workflow again; if it says 403, the job needs "issues: write".`);
    return response.json();
  };
  const all = async (url) => {
    const out = [];
    for (let page = 1; ; page++) {
      const batch = await call(`${url}${url.includes("?") ? "&" : "?"}per_page=100&page=${page}`);
      out.push(...batch);
      if (batch.length < 100) return out;
    }
  };
  return { call, all };
}

/** Opens, reopens and closes one kit's issues, and says what it did. `request` is `fetch`. */
export async function fileIssues({ kit, checkout, repo, token, request, now = Date.now(), log = console.log, data = readData() }) {
  const { call, all } = gitHubCalls(token, request);
  const components = KIT_SOURCES[kit].components(kitFiles(checkout, KIT_SOURCES[kit].files));
  if (components.length === 0) throw new Error(`No ${KITS[kit]} parts found in ${checkout}. Check out the kit's main there; if its sources moved, update KIT_SOURCES in ourostack/ouro-ui's scripts/parity-matrix.mjs.`);
  const platforms = { ...data.platforms, [kit]: { ...data.platforms[kit], components } };
  const ledger = await call(LEDGER_URL, { raw: true });
  if (!(now - Date.parse(ledger.generatedAt) < STALE_MS)) throw new Error(`The adoption ledger is from ${ledger.generatedAt}. Fix ourostack/ouro-ui's adoption-ledger.yml, then run this again.`);
  const missed = unread(ledger);
  if (missed.length > 0) log(`::warning::The ledger could not read the parts of ${missed.join(", ")} this time, so what they need waits for the next run.`);

  const needs = partNeeds({ web: data.web, platforms, gaps: data.gaps, ledger });
  const rows = componentMatrix(data.web, platforms);
  const gapOf = (part) => (rows.some((row) => row.name === part && row[kit]) ? null : gapText(data.gaps, part, kit, (other, id) => rows.some((row) => row.name === other && row[id])));
  const base = `https://api.github.com/repos/${repo}/issues`;
  const open = await all(`${base}?state=open`);
  const closed = await all(`${base}?state=closed&labels=${LABEL}`);
  const issues = [...open, ...closed].filter((issue) => !issue.pull_request);
  const reopened = new Set();
  for (const issue of issues.filter((issue) => issue.state === "closed" && mine(issue))) {
    if ((await all(`${base}/${issue.number}/comments`)).some((comment) => comment.user?.login === BOT && comment.body.includes(REOPENED))) reopened.add(issue.number);
  }
  const plan = planIssues({ needs, issues, kit, gapOf, reopenedBefore: (issue) => reopened.has(issue.number) });

  for (const { issue, reason } of plan.close) {
    await call(`${base}/${issue.number}/comments`, { method: "POST", body: { body: `Closed: the parity page now records why this isn't work to do here. ${reason}.` } });
    await call(`${base}/${issue.number}`, { method: "PATCH", body: { state: "closed", state_reason: "not_planned" } });
    log(`Closed ${issue.html_url}: ${reason}.`);
  }
  for (const { issue, need } of plan.reopen) {
    await call(`${base}/${issue.number}/comments`, { method: "POST", body: { body: `Reopened: this kit still has no ${ouroName(need.name)}, and [gaps.json](https://github.com/ourostack/ouro-ui/blob/main/scripts/parity-data/gaps.json) gives no reason for that. Build it, or record the reason there and this closes by itself. It won't be reopened again.\n\n${REOPENED}` } });
    await call(`${base}/${issue.number}`, { method: "PATCH", body: { state: "open" } });
    log(`Reopened ${issue.html_url}.`);
  }
  for (const need of plan.create) {
    const spec = await call(`${SPECS}/${need.name}.spec.json`, { allow404: true });
    const issue = await call(base, { method: "POST", body: issueFor(need, kit, spec?.html_url) });
    log(`Opened ${issue.html_url}.`);
  }
  for (const { issue, need } of plan.leftClosed) log(`::warning::${issue.html_url} was closed twice and ${ouroName(need.name)} still isn't here. Record why in ourostack/ouro-ui's scripts/parity-data/gaps.json.`);
  for (const issue of plan.built) log(`${issue.html_url}: the part is here now. Close it once its spec's cases pass.`);
  if (plan.close.length + plan.reopen.length + plan.create.length === 0) log("Nothing to change: the parts our apps need here have issues, or the kit has as many open as it takes at once.");
  return plan;
}

async function main(args) {
  if (args[0] === "--render") {
    const page = join(root, PAGE);
    writeFileSync(page, renderPage(readFileSync(page, "utf8"), { ...readData(), ledger: JSON.parse(readFileSync(join(root, LEDGER), "utf8")) }));
    console.log(`Filled in "What to build next" in ${PAGE}.`);
    return 0;
  }
  if (args[0] === "--file" && args[1] in KITS && args[2] && process.env.GITHUB_REPOSITORY) {
    const log = (line) => {
      console.log(line);
      if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line.replace(/^::warning::/, "")}\n\n`);
    };
    try {
      await fileIssues({ kit: args[1], checkout: args[2], repo: process.env.GITHUB_REPOSITORY, token: process.env.GH_TOKEN, log });
      return 0;
    } catch (error) {
      log(`::error::${error.message}`);
      return 1;
    }
  }
  console.log("Usage: node scripts/part-needs.mjs --render, or --file <apple|android|windows> <the kit's checkout> with GITHUB_REPOSITORY and GH_TOKEN set.");
  return 1;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
