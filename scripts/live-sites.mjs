// Finds a served site's pages for Ouro check, and keeps one issue with what the check found. The check action
// (.github/actions/check) runs the first two on a build served inside CI, where a site is crawled at every size:
//
//   node scripts/live-sites.mjs pages <address> <config file> [waivers file]   the pages, and the check's config with the site's waivers
//   node scripts/live-sites.mjs issue <name> <report.json> <exit code> <run url>   the issue, from the check's report
//
// Live sites (.github/workflows/live-sites.yml) opens the deployed sites in .github/live-sites.json, and only for what a
// build can't show: the host's HTTPS answers, a file that never deployed, the page at a wrong address. That is two pages
// at one size each. It also counts the past week's requests per sender (scripts/live-site-requests.mjs).
//
//   node scripts/live-sites.mjs look <folder> <run url>
//   node scripts/live-sites.mjs requests <YYYY-MM-DD>   that day's requests, printed only: no issue changes
/* global AbortSignal, fetch, URL */
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { askCloudflare, countRequests, daysBefore, requestsPart, TOKEN, toldIn, toldMark, untold } from "./live-site-requests.mjs";

/** The label Slugger and the site's own lane watch. */
export const LABEL = "ouro-check";
/** Labels that keep an issue from being offered as work. They were put on for what it said before, not for what is new. */
export const HOLDS = ["waiting", "blocked", "on-hold"];
/** Pages with the same folder (recipes, posts) that are checked: they are the same layout with other words. */
export const ALIKE = 8;
/** An address no site has, so the page a person sees at a wrong address is checked too. */
export const MISSING = "ouro-check-no-such-page";
const LIMIT = 80;
const REFRESH = /<meta\s+http-equiv="refresh"\s+content="[^"]*?url=([^"]+)"/i;

export const readSites = () => JSON.parse(readFileSync(new URL("../.github/live-sites.json", import.meta.url), "utf8")).sites;

/** What names a site in its issue and its folder: its address without the scheme. */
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

/** The site's pages: the start, its sitemap's, and those its pages link to, breadth first, and a wrong address. */
export async function findPages(site, { get }) {
  const pages = new Set();
  const elsewhere = new Set();
  const alike = new Map();
  const queue = [];
  const add = (href, from) => {
    const page = pageOf(href, from, site);
    if (!page || pages.has(page) || pages.size >= LIMIT) return;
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
  // A build's sitemap names the address it deploys to, so only the paths count.
  for (const [, address] of ((await get(new URL("sitemap.xml", site.url).href))?.html ?? "").matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)) add(address.replace(/^https?:\/\/[^/]+/, ""), site.url);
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

/** The site's own ouro-check.json with its page keys on the address's paths, and the wrong address's status let pass. */
export function configFor(site, text, sites = []) {
  const url = new URL(site.url);
  const prefix = url.pathname.replace(/\/$/, "");
  const missing = { "http-error": "An address the site doesn't have, opened on purpose to check the page a person sees there." };
  // GitHub Pages' own host answers plain HTTP and sends no HSTS, which no repository can set.
  const host = url.hostname.endsWith(".github.io") ? { https: "This is GitHub Pages' host, which the repository can't configure." }
    : prefix && sites.some(({ url: address }) => { const root = new URL(address); return root.origin === url.origin && root.pathname === "/"; })
      ? { https: "The listed site at this host's root reports host-wide findings." } : null;
  const config = text ? JSON.parse(text) : {};
  const moved = Object.fromEntries(Object.entries(config.waive ?? {}).map(([key, rules]) => [key.startsWith("/") && !key.startsWith(`${prefix}/`) ? `${prefix}${key}` : key, rules]));
  return { ...config, waive: { ...moved, [`${prefix}/${MISSING}`]: missing, ...(host && { "/": { ...moved["/"], ...host } }) } };
}

const cell = (text) => String(text).replace(/\s+/g, " ").replaceAll("|", "\\|").replace(/@(?=\w)/g, "@\u200b");

/** A page's path, with one name for the pages of a folder: a seeded row's id is new each run, and the layout is the same. */
const routeOf = (page) => page.replace(/^https?:\/\/[^/]+/, "").replace(/^(\/[^/]+)\/[^/]+/, "$1/*");

/** What an issue tells its next reader the last run found: each rule on each route, so a new one is news and a repeat is not. */
const keysOf = (findings) => [...new Set(findings.map((finding) => (finding.page ? `${finding.rule} ${routeOf(finding.page)}` : [finding.rule, finding.name].filter(Boolean).join(" "))))].sort();

/** The issue's text: a line per rule, the worst first, with one finding of each to start from, then what its requests came to. */
export function issueBody(site, findings, run, counted = [], told = []) {
  const requests = requestsPart(site, counted, run);
  const parts = findings === null ? [requests, COULD_NOT_RUN] : [findings.length > 0 && checkPart(site, findings, run), requests];
  return `${parts.filter(Boolean).join("\n\n")}

Each run brings this issue up to date and closes it when the site is clean.

<!-- ouro-check ${JSON.stringify(keysOf([...(findings ?? []), ...counted.flatMap((one) => one.findings)]))} -->
${toldMark(counted, told)}`;
}
const COULD_NOT_RUN = "The check of its pages could not run, so this says nothing about them.";

/** An issue's text as it was, but for its hidden lists, which now hold what a comment has told. */
function withLists(body, seen, mark) {
  const text = (body ?? "").replace(/<!-- ouro-(check|requests) \[.*\] -->\n?/g, "").trimEnd();
  return `${text}\n\n<!-- ouro-check ${JSON.stringify([...seen])} -->\n${mark}`;
}

function checkPart(site, findings, run) {
  const byRule = Map.groupBy(findings, (finding) => finding.rule);
  const rows = [...byRule].sort((a, b) => b[1].length - a[1].length).map(([rule, found]) => {
    const [first] = found;
    const pages = new Set(found.map((finding) => finding.page));
    return `| \`${rule}\` | ${found.length} | ${pages.size} | \`${cell(first.page)}\` at ${first.width}×${first.height} ${first.theme}: ${cell(first.element)}: ${cell(first.detail)} |`;
  });
  return `The Ouro check of ${site.url} finds ${findings.length === 1 ? "1 thing" : `${findings.length} things`} to fix in ${site.repo}. [The run](${run}) has the pictures.

| Rule | Findings | Pages | One of them |
| --- | ---: | ---: | --- |
${rows.join("\n")}

Fix each in the shared layer it comes from (a token, the page's column, a component), then check your build of the page before you open a pull request: \`curl -fsSL https://ui.ouroboros.bot/check.sh | bash -s -- <built folder or localhost address>\`. [What each rule means](https://ui.ouroboros.bot/docs/guardrails/#the-screen-check).`;
}

const seenIn = (body) => new Set(JSON.parse(/<!-- ouro-check (\[.*\]) -->/.exec(body ?? "")?.[1] ?? "[]"));

/**
 * Brings the site's one issue in step with what the check found. gh(...args) runs the GitHub CLI and returns its output.
 * findings is null when the check could not run: the issue then keeps what it says, and only news of its requests is added.
 * days is what countRequests found, the newest day first.
 */
export function report(site, findings, run, gh, days = []) {
  const noted = (counted) => counted.map(({ line }) => `; ${line}`).join("");
  const stuck = `${nameOf(site)}: the check could not run, so its issue stays as it is: ${run}`;
  if (findings === null && days.every((one) => one.findings.length === 0)) return stuck + noted(days.slice(0, 1));
  const title = titleOf(site);
  const issue = JSON.parse(gh("issue", "list", "--label", LABEL, "--state", "all", "--limit", "200", "--json", "number,title,state,body,labels")).find((item) => item.title === title);
  const told = toldIn(issue?.body);
  const counted = untold(days, told);
  const note = noted(counted);
  // With no look to report, a day the issue has told is no news, the newest too: a failed run is often run again.
  const news = findings === null ? counted.filter(({ day }) => !told.includes(day)) : counted;
  const all = [...(findings ?? []), ...news.flatMap((one) => one.findings)];
  const seen = seenIn(issue?.body);
  const isNew = keysOf(all).some((key) => !seen.has(key));
  // Before the news goes out: if a later step fails, the next run may find nothing new and would leave the hold on for good.
  const offer = () => {
    const holds = (issue.labels ?? []).map(({ name }) => name).filter((name) => HOLDS.includes(name));
    if (holds.length > 0) gh("issue", "edit", String(issue.number), "--remove-label", holds.join(","));
  };
  if (findings === null && (issue?.state === "OPEN" || all.length === 0)) {
    if (all.some(({ rule }) => rule === "request-flood") || isNew) {
      if (isNew) offer();
      gh("issue", "comment", String(issue.number), "--body", `${requestsPart(site, news, run)}\n\n${COULD_NOT_RUN}`);
      gh("issue", "edit", String(issue.number), "--body", withLists(issue.body, new Set([...seen, ...keysOf(all)]), toldMark(news, told)));
    }
    return stuck + note;
  }
  if (all.length === 0) {
    if (issue?.state === "OPEN") gh("issue", "close", String(issue.number), "--comment", `${note ? "The check found nothing" : "Clean"}: ${run}${note}`);
    return `${nameOf(site)}: ${note ? "the check found nothing" : "clean"}${note}`;
  }
  const blind = findings === null ? "; the check could not run" : "";
  const body = issueBody(site, findings, run, news, told);
  if (!issue) {
    try {
      gh("label", "create", LABEL);
    } catch {
      // The repository has the label already.
    }
    return gh("issue", "create", "--title", title, "--label", LABEL, "--body", body).trim() + blind + note;
  }
  const number = String(issue.number);
  const fresh = issue.state === "OPEN" ? keysOf(all).filter((key) => !seen.has(key)) : [];
  if (issue.state !== "OPEN" || isNew) offer();
  if (issue.state !== "OPEN") gh("issue", "reopen", number, "--comment", `Found again: ${run}`);
  else if (fresh.length > 0) gh("issue", "comment", number, "--body", `New since the last run (${run}):\n\n${fresh.slice(0, 20).map((key) => `- \`${key}\``).join("\n")}`);
  // Last, so a flood whose news failed to go out is still untold on the next run.
  gh("issue", "edit", number, "--body", body);
  return `${nameOf(site)}: issue #${number}, ${all.length} findings, ${fresh.length} new${blind}${note}`;
}

/** The check's gated findings, or null when it could not finish: it can write its report first, without the pages it never judged. */
export const readFindings = (file, code) => ([0, 3].includes(code) && existsSync(file) ? JSON.parse(readFileSync(file, "utf8")).findings.filter((finding) => finding.gated) : null);

/** The addresses a look at a live site opens. */
export const lookAt = (site) => [site.url, site.url + MISSING];

/* node:coverage disable */
const run = (command) => (...args) => {
  const { status, stdout, stderr } = spawnSync(command, args, { encoding: "utf8" });
  if (status !== 0) throw new Error(`${command} ${args.slice(0, 3).join(" ")}: ${stderr}`);
  return stdout;
};
/** An address's answer, redirects followed only on its own origin: a build that sends people to its live site must not take the crawl there. */
const get = async (url, hops = 5) => {
  const response = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(20_000) }).catch(() => null);
  const to = response?.status >= 300 && response.status < 400 && response.headers.get("location");
  if (to) {
    const next = new URL(to, url);
    return next.origin !== new URL(url).origin ? { url: next.href, html: "" } : hops > 0 ? get(next.href, hops - 1) : null;
  }
  return response?.ok ? { url, html: await response.text() } : null;
};

if (process.argv[1] && existsSync(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  const [command, first, second, third, fourth] = process.argv.slice(2);
  // Kept out of the environment, so the browser the look starts never has it.
  const token = process.env[TOKEN]?.trim();
  delete process.env[TOKEN];
  const ask = token && ((path, body) => askCloudflare(path, body, token));
  const write = (file, site, text, sites) => writeFileSync(file, `${JSON.stringify(configFor(site, text, sites), null, 2)}\n`);
  if (command === "pages" && second) {
    const site = { url: new URL(first).href.replace(/\/?$/, "/") };
    write(second, site, third || existsSync("ouro-check.json") ? readFileSync(third || "ouro-check.json", "utf8") : undefined);
    const pages = await findPages(site, { get });
    if (pages.length === 1) throw new Error(`${site.url} sends people to another address, so there is no page here to check. Start the app with this address as its own.`);
    console.log(pages.join(" "));
  } else if (command === "issue" && fourth) {
    console.log(report({ url: first, repo: process.env.GH_REPO }, readFindings(second, Number(third)), fourth, run("gh")));
  } else if (command === "requests" && first) {
    const sites = readSites();
    for (const site of sites) {
      const counted = await countRequests({ ...site, since: undefined }, [first], ask, sites);
      console.log([`${nameOf(site)}: ${counted[0].line}`, counted[0].findings.length > 0 && requestsPart(site, counted, "https://github.com/ourostack/ouro-ui/actions")].filter(Boolean).join("\n\n"));
    }
  } else if (command === "look" && second) {
    const days = daysBefore(Date.now());
    const sites = readSites();
    for (const site of sites) {
      const out = join(first, nameOf(site).replace(/\W+/g, "-"));
      const counted = await countRequests(site, days, ask, sites);
      let line;
      try {
        // A repository with no ouro-check.json is checked with no waivers.
        write(`${out}.json`, site, (await get(`https://raw.githubusercontent.com/${site.repo}/HEAD/${site.config ?? "ouro-check.json"}`))?.html, readSites());
        const { status } = spawnSync(process.execPath, ["registry/ouro/check/check.ts", ...lookAt(site), "--sizes", "390x844", "--themes", "light", "--config", `${out}.json`, "--out", out], { stdio: "inherit" });
        const findings = readFindings(join(out, "report.json"), status);
        if (findings === null) process.exitCode = 1;
        line = report(site, findings, second, run("gh"), counted);
      } catch (error) {
        process.exitCode = 1;
        line = `${nameOf(site)}: its look failed: ${error.message}; ${counted[0].line}`;
      }
      console.log(line);
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `- ${line}\n`);
    }
  } else {
    console.error("usage: live-sites.mjs pages <address> <config file> [waivers file] | issue <name> <report.json> <exit code> <run url> | look <folder> <run url> | requests <YYYY-MM-DD>");
    process.exit(2);
  }
}
