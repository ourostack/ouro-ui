// The daily Ouro check of the live sites in .github/live-sites.json (.github/workflows/live-sites.yml), so a page nobody
// has touched in weeks is still looked at. A site needs only its address: this finds its pages from its sitemap and its
// links. Each site has one issue, opened when the check finds something, kept up to date, and closed when it is clean.
//
//   node scripts/live-sites.mjs plan                        the workflow's matrix, one entry per share of a site's pages
//   node scripts/live-sites.mjs config <site> <file>        the site's own ouro-check.json, its waivers moved onto its paths
//   node scripts/live-sites.mjs report <plan file> <folder> <run url>   each site's issue, from the shares' reports in the folder
/* global AbortSignal, fetch, URL */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { liveConfig } from "./current/live.mjs";

/** The label Slugger and the site's own lane watch. */
export const LABEL = "ouro-check";
/** Pages one job checks; the plan gives a bigger site more jobs. */
export const SHARE = 10;
/** Pages with the same folder (recipes, posts) that are checked: they are the same layout with other words. */
export const ALIKE = 8;
/** An address no site has, so the page a person sees at a wrong address is checked too. */
export const MISSING = "ouro-check-no-such-page";
const LIMIT = 80;
const REFRESH = /<meta\s+http-equiv="refresh"\s+content="[^"]*?url=([^"]+)"/i;

export const readSites = () => JSON.parse(readFileSync(new URL("../.github/live-sites.json", import.meta.url), "utf8")).sites;

/** What names a site in the matrix, its artifacts and its issue: its address without the scheme. */
export const nameOf = (site) => site.url.replace(/^https:\/\/|\/$/g, "");
export const titleOf = (site) => `Ouro check: ${nameOf(site)}`;

/** A page's address on the site, without its query or fragment, or null for a link that leaves it or is no page. */
export function pageOf(href, from, site) {
  let url;
  try {
    url = new URL(href, from);
  } catch {
    return null;
  }
  const root = new URL(site.url);
  if (url.origin !== root.origin || !url.pathname.startsWith(root.pathname)) return null;
  if (/\.(?!html?$)[a-z\d]+$/i.test(url.pathname)) return null;
  return url.origin + url.pathname;
}

/** The site's pages: the start, those its entry names, its sitemap's, and those its pages link to, breadth first. */
export async function findPages(site, { get, others = readSites() }) {
  // A site inside another (ourostack.github.io/factory/) is checked under its own name.
  const nested = others.filter((other) => other.url !== site.url && other.url.startsWith(site.url));
  const pages = new Set();
  const elsewhere = new Set();
  const alike = new Map();
  const queue = [];
  let skipping = [];
  const add = (href, from) => {
    const page = pageOf(href, from, site);
    if (!page || pages.has(page) || pages.size >= LIMIT || skipping.some((path) => page.startsWith(path)) || nested.some((other) => page.startsWith(other.url))) return;
    // /docs and /docs/ are one page.
    if (pages.has(page.endsWith("/") ? page.slice(0, -1) : `${page}/`)) return;
    const folder = page.replace(/\/$/, "").replace(/[^/]*$/, "");
    if (folder !== site.url) {
      if ((alike.get(folder) ?? 0) >= ALIKE) return;
      alike.set(folder, (alike.get(folder) ?? 0) + 1);
    }
    pages.add(page);
    queue.push(page);
  };
  add(site.url, site.url);
  for (const page of site.pages ?? []) add(page, site.url);
  // People's own pages: their names stay out of a public issue. An entry's `pages` are still checked.
  skipping = (site.skip ?? []).map((path) => new URL(path, site.url).href);
  for (const [, address] of ((await get(new URL("sitemap.xml", site.url).href))?.html ?? "").matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) add(address, site.url);
  while (queue.length > 0) {
    const page = queue.shift();
    const answer = await get(page);
    // A page that sends a person on (a sign-in, an old address, a refresh) is checked where it lands, if that is on the site.
    const landed = answer && pageOf(REFRESH.exec(answer.html)?.[1] ?? answer.url, answer.url, site);
    if (answer && landed?.replace(/\/$/, "") !== page.replace(/\/$/, "")) {
      elsewhere.add(page);
      if (landed) add(landed, page);
      continue;
    }
    // A link that opens nothing is the site's own to fix, and the check's http-error names it.
    for (const [, , href] of (answer?.html ?? "").matchAll(/<a\b[^>]*?\shref=(["'])(.*?)\1/g)) add(href, page);
  }
  return [...pages, site.url + MISSING].filter((page) => !elsewhere.has(page));
}

/** The workflow's matrix: each site's pages, SHARE to a job. */
export async function plan({ get, sites = readSites() }) {
  const include = [];
  for (const site of sites) {
    const pages = await findPages(site, { get, others: sites });
    for (let start = 0; start < pages.length; start += SHARE) {
      include.push({ site: nameOf(site), id: `${nameOf(site).replace(/\W+/g, "-")}-${start / SHARE + 1}`, targets: pages.slice(start, start + SHARE).join(" ") });
    }
  }
  return { include };
}

/** The site's own ouro-check.json as the live check reads it, with the missing page's status let pass. */
export function configFor(site, text) {
  const prefix = new URL(site.url).pathname.replace(/\/$/, "");
  const missing = { "http-error": "An address the site doesn't have, opened on purpose to check the page a person sees there." };
  // GitHub Pages' own host answers plain HTTP and sends no HSTS, which no repository can set.
  const host = new URL(site.url).hostname.endsWith(".github.io") ? { https: "This is GitHub Pages' host, which the repository can't configure." } : null;
  return liveConfig(text, { prefix, hostWaive: { [`${prefix}/${MISSING}`]: missing, ...(host && { "/": host }) } });
}

const cell = (text) => String(text).replace(/\s+/g, " ").replaceAll("|", "\\|").replace(/@(?=\w)/g, "@\u200b");

/** What an issue tells its next reader the last run found: each rule on each page, so a new one is news and a repeat is not. */
const keysOf = (findings) => [...new Set(findings.map((finding) => `${finding.rule} ${finding.page}`))].sort();

/** The issue's text: a line per rule, the worst first, with one finding of each to start from. */
export function issueBody(site, findings, run) {
  const byRule = Map.groupBy(findings, (finding) => finding.rule);
  const rows = [...byRule].sort((a, b) => b[1].length - a[1].length).map(([rule, found]) => {
    const [first] = found;
    const pages = new Set(found.map((finding) => finding.page));
    return `| \`${rule}\` | ${found.length} | ${pages.size} | \`${cell(first.page)}\` at ${first.width}×${first.height} ${first.theme}: ${cell(first.element)}: ${cell(first.detail)} |`;
  });
  return `The daily Ouro check of ${site.url} finds ${findings.length === 1 ? "1 thing" : `${findings.length} things`} to fix in ${site.repo}. [The run](${run}) has the pictures.

| Rule | Findings | Pages | One of them |
| --- | ---: | ---: | --- |
${rows.join("\n")}

Fix each in the shared layer it comes from (a token, the page's column, a component), then check the page before you open a pull request: \`curl -fsSL https://ui.ouroboros.bot/check.sh | bash -s -- <folder or address>\`. [What each rule means](https://ui.ouroboros.bot/docs/guardrails/#the-screen-check).

This issue is kept up to date each day and closes itself when the site is clean.

<!-- ouro-check ${JSON.stringify(keysOf(findings))} -->
`;
}

const seenIn = (body) => new Set(JSON.parse(/<!-- ouro-check (\[.*\]) -->/.exec(body ?? "")?.[1] ?? "[]"));

/**
 * Brings the site's one issue in step with what the check found. gh(...args) runs the GitHub CLI and returns its output.
 * findings is null when the check could not run: the issue then stays as it is.
 */
export function report(site, findings, run, gh) {
  if (findings === null) return `${nameOf(site)}: the check could not run, so its issue stays as it is: ${run}`;
  const title = titleOf(site);
  const issue = JSON.parse(gh("issue", "list", "--label", LABEL, "--state", "all", "--limit", "200", "--json", "number,title,state,body")).find((item) => item.title === title);
  if (findings.length === 0) {
    if (issue?.state === "OPEN") gh("issue", "close", String(issue.number), "--comment", `Clean: ${run}`);
    return `${nameOf(site)}: clean`;
  }
  const body = issueBody(site, findings, run);
  if (!issue) return gh("issue", "create", "--title", title, "--label", LABEL, "--body", body).trim();
  const number = String(issue.number);
  gh("issue", "edit", number, "--body", body);
  const seen = seenIn(issue.body);
  const fresh = issue.state === "OPEN" ? keysOf(findings).filter((key) => !seen.has(key)) : [];
  if (issue.state !== "OPEN") gh("issue", "reopen", number, "--comment", `Found again: ${run}`);
  else if (fresh.length > 0) gh("issue", "comment", number, "--body", `New since the last run (${run}):\n\n${fresh.slice(0, 20).map((key) => `- \`${key}\``).join("\n")}`);
  return `${nameOf(site)}: issue #${number}, ${findings.length} findings, ${fresh.length} new`;
}

/** Each site's gated findings from its shares' reports (`report-live-<id>/report.json`), or null when a share has none. */
export function readFindings(include, folder) {
  return Map.groupBy(include, (share) => share.site).entries().map(([name, shares]) => {
    const files = shares.map((share) => join(folder, `report-live-${share.id}`, "report.json"));
    const findings = files.every((file) => existsSync(file)) ? files.flatMap((file) => JSON.parse(readFileSync(file, "utf8")).findings.filter((finding) => finding.gated)) : null;
    return [name, findings];
  }).toArray();
}

/* node:coverage disable */
const run = (command) => (...args) => {
  const { status, stdout, stderr } = spawnSync(command, args, { encoding: "utf8" });
  if (status !== 0) throw new Error(`${command} ${args.slice(0, 3).join(" ")}: ${stderr}`);
  return stdout;
};
const get = async (url) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
  return response?.ok ? { url: response.url, html: await response.text() } : null;
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, first, second, link] = process.argv.slice(2);
  const siteOf = (name) => readSites().find((item) => nameOf(item) === name);
  if (command === "plan") console.log(JSON.stringify(await plan({ get })));
  else if (command === "config" && siteOf(first)) {
    const site = siteOf(first);
    // A repository with no ouro-check.json is checked with no waivers.
    const text = await get(`https://raw.githubusercontent.com/${site.repo}/HEAD/${site.config ?? "ouro-check.json"}`);
    writeFileSync(second, `${JSON.stringify(configFor(site, text?.html), null, 2)}\n`);
  } else if (command === "report" && link) {
    const { include } = JSON.parse(readFileSync(first, "utf8"));
    for (const [name, findings] of readFindings(include, second)) console.log(`- ${report(siteOf(name), findings, link, run("gh"))}`);
  } else {
    console.error("usage: live-sites.mjs plan | config <site> <file> | report <plan file> <folder> <run url>");
    process.exit(2);
  }
}
