import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { ALIKE, configFor, findPages, issueBody, MISSING, nameOf, pageOf, plan, readFindings, readSites, report, SHARE, titleOf } from "./live-sites.mjs";
import { scratchDir } from "./scratch.mjs";

const SITE = { url: "https://a.example/", repo: "o/a" };
const links = (...hrefs) => hrefs.map((href) => `<a class="x" href="${href}">x</a>`).join("");
/** A web of pages: an address's HTML, or `{ to }` for one that sends a person on. */
const web = (pages) => async (url) => {
  const page = pages[url];
  if (page === undefined) return null;
  return typeof page === "string" ? { url, html: page } : { url: page.to, html: pages[page.to] ?? "" };
};

test("every live site is listed once, over https, with the repository its fixes go to", () => {
  const sites = readSites();
  assert.equal(new Set(sites.map(nameOf)).size, sites.length);
  for (const site of sites) {
    assert.match(site.url, /^https:\/\/[^?#]+\/$/);
    assert.match(site.repo, /^[\w.-]+\/[\w.-]+$/);
  }
});

test("a site's pages are its start, its entry's, its sitemap's and those its pages link to, each once, and a wrong address", async () => {
  const get = web({
    "https://a.example/": links("/one", "two/", "/one#part", "/one/", "https://other.example/", "mailto:x", "/file.pdf", "http://[", "/in", "/out", "/old/", "/gone/"),
    "https://a.example/sitemap.xml": "<url><loc>https://a.example/mapped</loc></url>",
    "https://a.example/one": links("/deep.html"),
    "https://a.example/in": { to: "https://a.example/login" },
    "https://a.example/out": { to: "https://other.example/" },
    "https://a.example/old/": '<meta http-equiv="refresh" content="0; url=../new">',
    "https://a.example/gone/": '<meta http-equiv="refresh" content="0; url=https://other.example/">',
    "https://a.example/two/": { to: "https://a.example/two" },
  });
  assert.deepEqual(await findPages({ ...SITE, pages: ["/hidden"] }, { get, others: [SITE] }), [
    "https://a.example/", "https://a.example/hidden", "https://a.example/mapped", "https://a.example/one", "https://a.example/two/", "https://a.example/deep.html", "https://a.example/login", "https://a.example/new",
    `https://a.example/${MISSING}`,
  ]);
});

test("a site leaves out the paths it skips, another site inside it, and more than a few pages of one kind", async () => {
  const posts = Array.from({ length: ALIKE + 3 }, (_, i) => `/posts/${i}`);
  const get = web({ "https://a.example/": links("/people/ann", "/app/x", ...posts) });
  const site = { ...SITE, pages: ["/people/me"], skip: ["/people/"] };
  const pages = await findPages(site, { get, others: [site, { url: "https://a.example/app/" }] });
  assert.deepEqual(pages.filter((page) => !page.includes("/posts/")), ["https://a.example/", "https://a.example/people/me", `https://a.example/${MISSING}`]);
  assert.equal(pages.filter((page) => page.includes("/posts/")).length, ALIKE);
  assert.equal(pageOf("/elsewhere", "https://a.example/app/", { url: "https://a.example/app/" }), null);
});

test("the plan gives a job at most SHARE pages, and each share a name of its own", async () => {
  const get = web({ "https://a.example/": links(...Array.from({ length: SHARE }, (_, i) => `/p${i}`)) });
  const { include } = await plan({ get, sites: [SITE] });
  assert.deepEqual(include.map((share) => [share.site, share.id, share.targets.split(" ").length]), [["a.example", "a-example-1", SHARE], ["a.example", "a-example-2", 2]]);
});

test("a site is checked with its own waivers, on its own paths, and the wrong address may answer 404", () => {
  const text = JSON.stringify({ waive: { "**": { axe: "why" }, "/x": { overlap: "why" } } });
  const own = configFor(SITE, text).waive;
  assert.deepEqual(Object.keys(own), ["**", "/x", `/${MISSING}`]);
  const nested = configFor({ url: "https://o.github.io/app/" }, text).waive;
  assert.deepEqual(Object.keys(nested), ["**", "/app/x", `/app/${MISSING}`, "/"]);
  assert.deepEqual(Object.keys(nested["/"]), ["https"]);
  assert.deepEqual(Object.keys(configFor(SITE, undefined).waive), [`/${MISSING}`]);
});

const finding = (rule, page = "/") => ({ rule, page, width: 390, height: 844, theme: "light", element: "main > p", detail: "sits 0px from the left | side of @page", gated: true });
/** gh with an issue list, keeping what it is asked to do. */
const fakeGh = (issues) => {
  const calls = [];
  const gh = (...args) => {
    if (args[1] === "list") return JSON.stringify(issues);
    calls.push(args.map(String));
    return "https://github.com/o/r/issues/1\n";
  };
  return { gh, calls };
};

test("a site's issue opens on the first finding, comments on what is new, and closes when the site is clean", () => {
  const run = "https://run";
  const first = fakeGh([]);
  assert.equal(report(SITE, [finding("edge-gutter")], run, first.gh), "https://github.com/o/r/issues/1");
  assert.deepEqual(first.calls.map((call) => call.slice(0, 6)), [["issue", "create", "--title", titleOf(SITE), "--label", "ouro-check"]]);

  const open = (state = "OPEN") => fakeGh([{ number: 7, title: titleOf(SITE), state, body: issueBody(SITE, [finding("edge-gutter")], run) }]);
  const same = open();
  assert.match(report(SITE, [finding("edge-gutter"), finding("edge-gutter")], run, same.gh), /#7, 2 findings, 0 new/);
  assert.deepEqual(same.calls.map((call) => call[1]), ["edit"], "a repeat updates the issue and pings nobody");

  const more = open();
  report(SITE, [finding("edge-gutter"), finding("overlap", "/x")], run, more.gh);
  assert.deepEqual(more.calls.map((call) => call[1]), ["edit", "comment"]);
  assert.match(more.calls[1].at(-1), /- `overlap \/x`$/);

  const back = open("CLOSED");
  report(SITE, [finding("edge-gutter")], run, back.gh);
  assert.deepEqual(back.calls.map((call) => call[1]), ["edit", "reopen"]);

  const clean = open();
  assert.equal(report(SITE, [], run, clean.gh), "a.example: clean");
  assert.deepEqual(clean.calls.map((call) => call[1]), ["close"]);
  const stillClean = open("CLOSED");
  report(SITE, [], run, stillClean.gh);
  assert.deepEqual(stillClean.calls, []);

  const broken = open();
  assert.match(report(SITE, null, run, broken.gh), /could not run/);
  assert.deepEqual(broken.calls, [], "a check that could not run closes nothing");
});

test("an issue names each rule once with a finding to start from, and mentions nobody", () => {
  const body = issueBody(SITE, [finding("overlap"), finding("edge-gutter"), finding("edge-gutter", "/x")], "https://run");
  assert.match(body, /finds 3 things to fix in o\/a/);
  assert.ok(body.indexOf("| `edge-gutter` | 2 | 2 |") < body.indexOf("| `overlap` | 1 | 1 |"));
  assert.match(body, /left \\\| side/);
  assert.doesNotMatch(body, /@\w/);
});

test("a site's findings are its shares' gated ones, and none at all when a share sent no report", () => {
  const folder = scratchDir("live-sites-");
  const put = (id, findings) => {
    mkdirSync(join(folder, `report-live-${id}`));
    writeFileSync(join(folder, `report-live-${id}`, "report.json"), JSON.stringify({ findings }));
  };
  put("a-1", [finding("overlap"), { ...finding("axe"), gated: false }]);
  put("a-2", [finding("edge-gutter")]);
  put("b-1", []);
  const include = [{ site: "a", id: "a-1" }, { site: "a", id: "a-2" }, { site: "b", id: "b-1" }, { site: "b", id: "b-2" }];
  const found = Object.fromEntries(readFindings(include, folder));
  assert.deepEqual(found.a.map((item) => item.rule), ["overlap", "edge-gutter"]);
  assert.equal(found.b, null);
});
