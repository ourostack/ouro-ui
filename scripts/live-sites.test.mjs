/* global URL */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { ALIKE, configFor, findPages, issueBody, lookAt, MISSING, nameOf, pageOf, readFindings, readSites, report, titleOf } from "./live-sites.mjs";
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
    if (site.zone) assert.equal(new Date(site.since ?? 0).toISOString().slice(0, 10), site.since, `${site.url} needs "since", the first day its requests are counted: the day after you add it`);
  }
});

test("a site's pages are its start, its sitemap's and those its pages link to, each once, and a wrong address", async () => {
  const get = web({
    "https://a.example/": links("/one", "two/", "/one#part", "/one/", "https://other.example/", "mailto:x", "/file.pdf", "http://[", "/in", "/out", "/old/", "/gone/"),
    "https://a.example/sitemap.xml": "<url><loc>https://deployed.example/mapped</loc></url>",
    "https://a.example/one": links("/deep.html"),
    "https://a.example/in": { to: "https://a.example/login" },
    "https://a.example/out": { to: "https://other.example/" },
    "https://a.example/old/": '<meta http-equiv="refresh" content="0; url=../new">',
    "https://a.example/gone/": '<meta http-equiv="refresh" content="0; url=https://other.example/">',
    "https://a.example/two/": { to: "https://a.example/two" },
  });
  assert.deepEqual(await findPages(SITE, { get }), [
    "https://a.example/", "https://a.example/mapped", "https://a.example/one", "https://a.example/two/", "https://a.example/deep.html", "https://a.example/login", "https://a.example/new",
    `https://a.example/${MISSING}`,
  ]);
});

test("no more than a few pages of one kind are checked, and none outside the site's own folder", async () => {
  const get = web({ "https://a.example/": links(...Array.from({ length: ALIKE + 3 }, (_, i) => `/posts/${i}`)) });
  assert.equal((await findPages(SITE, { get })).filter((page) => page.includes("/posts/")).length, ALIKE);
  assert.equal(pageOf("/elsewhere", "https://a.example/app/", { url: "https://a.example/app/" }), null);
});

test("a look at a live site opens its home page and a wrong address, and nothing else", () => {
  assert.deepEqual(lookAt(SITE), ["https://a.example/", `https://a.example/${MISSING}`]);
});

test("a site is checked with its own waivers, on its own paths, and the wrong address may answer 404", () => {
  const text = JSON.stringify({ waive: { "**": { axe: "why" }, "/x": { overlap: "why" } } });
  const own = configFor(SITE, text).waive;
  assert.deepEqual(Object.keys(own), ["**", "/x", `/${MISSING}`]);
  const nested = configFor({ url: "https://o.github.io/app/" }, text).waive;
  assert.deepEqual(Object.keys(nested), ["**", "/app/x", `/app/${MISSING}`, "/"]);
  assert.deepEqual(Object.keys(configFor({ url: "https://o.github.io/app/" }, JSON.stringify({ waive: { "/app/x": { overlap: "why" } } })).waive), ["/app/x", `/app/${MISSING}`, "/"], "a key that already has the folder keeps it");
  assert.deepEqual(Object.keys(nested["/"]), ["https"]);
  assert.deepEqual(Object.keys(configFor(SITE, undefined).waive), [`/${MISSING}`]);
});

test("a host's https finding belongs to its listed root, while nested pages and hosts without a listed root keep their findings", () => {
  const root = { url: "https://a.example/", repo: "o/root" };
  const anyhoo = { url: "https://a.example/anyhoo/", repo: "o/anyhoo" };
  const drift = { url: "https://a.example/drift/", repo: "o/drift" };
  const other = { url: "https://b.example/app/", repo: "o/other" };
  const otherPort = { url: "https://a.example:8443/app/", repo: "o/port" };
  const sites = [root, anyhoo, drift, other, otherPort];
  const text = JSON.stringify({ waive: { "/page": { overlap: "own waiver" } } });

  assert.equal(configFor(root, text, sites).waive["/"]?.https, undefined);
  for (const site of [anyhoo, drift]) {
    const config = configFor(site, text, sites);
    assert.ok(config.waive["/"].https);
    assert.deepEqual(config.waive[`${new URL(site.url).pathname}page`], { overlap: "own waiver" });
    assert.equal(config.waive["/"].overlap, undefined);
  }
  for (const site of [other, otherPort]) assert.equal(configFor(site, text, sites).waive["/"]?.https, undefined);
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
  assert.deepEqual(first.calls.map((call) => call.slice(0, 6)), [["label", "create", "ouro-check"], ["issue", "create", "--title", titleOf(SITE), "--label", "ouro-check"]]);

  const open = (state = "OPEN") => fakeGh([{ number: 7, title: titleOf(SITE), state, body: issueBody(SITE, [finding("edge-gutter")], run) }]);
  const same = open();
  assert.match(report(SITE, [finding("edge-gutter"), finding("edge-gutter")], run, same.gh), /#7, 2 findings, 0 new/);
  assert.deepEqual(same.calls.map((call) => call[1]), ["edit"], "a repeat updates the issue and pings nobody");

  const more = open();
  report(SITE, [finding("edge-gutter"), finding("overlap", "/x")], run, more.gh);
  assert.deepEqual(more.calls.map((call) => call[1]), ["comment", "edit"]);
  assert.match(more.calls[0].at(-1), /- `overlap \/x`$/);

  const back = open("CLOSED");
  report(SITE, [finding("edge-gutter")], run, back.gh);
  assert.deepEqual(back.calls.map((call) => call[1]), ["reopen", "edit"]);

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

test("news takes the hold labels off a site's issue before it goes out, and a repeat leaves them", () => {
  const run = "https://run";
  const held = (state, ...names) => fakeGh([{ number: 7, title: titleOf(SITE), state, body: issueBody(SITE, [finding("edge-gutter")], run), labels: ["ouro-check", ...names].map((name) => ({ name })) }]);
  const old = [finding("edge-gutter")];
  const more = [...old, finding("overlap", "/x")];
  const removed = (calls) => calls.filter((call) => call.includes("--remove-label")).map((call) => call.at(-1));

  const back = held("CLOSED", "waiting", "blocked", "on-hold", "bug");
  report(SITE, old, run, back.gh);
  assert.deepEqual(back.calls[0], ["issue", "edit", "7", "--remove-label", "waiting,blocked,on-hold"]);
  assert.deepEqual(back.calls.map((call) => call[1]), ["edit", "reopen", "edit"]);

  const added = held("OPEN", "waiting");
  report(SITE, more, run, added.gh);
  assert.deepEqual(added.calls.map((call) => call[1]), ["edit", "comment", "edit"]);
  assert.deepEqual(removed(added.calls), ["waiting"], "only a label the issue has is named, since gh fails on one the repository lacks");

  const same = held("OPEN", "waiting", "blocked");
  report(SITE, old, run, same.gh);
  assert.deepEqual(removed(same.calls), []);

  for (const [state, found] of [["CLOSED", old], ["OPEN", more]]) {
    const free = held(state);
    report(SITE, found, run, free.gh);
    assert.deepEqual(removed(free.calls), []);
  }
});

test("an issue names each rule once with a finding to start from, and mentions nobody", () => {
  const body = issueBody(SITE, [finding("overlap"), finding("edge-gutter"), finding("edge-gutter", "/x")], "https://run");
  assert.match(body, /finds 3 things to fix in o\/a/);
  assert.ok(body.indexOf("| `edge-gutter` | 2 | 2 |") < body.indexOf("| `overlap` | 1 | 1 |"));
  assert.match(body, /left \\\| side/);
  assert.doesNotMatch(body, /@\w/);
});

test("a seeded page's new id each run is no news: its folder's pages share one line", () => {
  const { gh, calls } = fakeGh([{ number: 7, title: titleOf(SITE), state: "OPEN", body: issueBody(SITE, [finding("overlap", "http://localhost:8787/recipes/ab1/edit")], "https://run") }]);
  assert.match(report(SITE, [finding("overlap", "http://localhost:8787/recipes/zz9/edit")], "https://run", gh), /1 findings, 0 new/);
  assert.deepEqual(calls.map((call) => call[1]), ["edit"]);
});

test("a check's findings are its report's gated ones, and null when it could not finish", () => {
  const file = join(scratchDir("live-sites-"), "report.json");
  assert.equal(readFindings(file, 0), null, "no report");
  writeFileSync(file, JSON.stringify({ findings: [finding("overlap"), { ...finding("axe"), gated: false }] }));
  assert.deepEqual(readFindings(file, 3).map((item) => item.rule), ["overlap"]);
  assert.equal(readFindings(file, 1), null, "a report written before the check failed");
  assert.equal(readFindings(file, null), null, "a check that was killed");
});

/** `live-sites.mjs pages` against servers of this process: what it printed, and the config it wrote. */
const pagesOf = async (address, ...waivers) => {
  const config = join(scratchDir("live-sites-"), "config.json");
  const child = spawn(process.execPath, [fileURLToPath(new URL("live-sites.mjs", import.meta.url)), "pages", address, config, ...waivers], { cwd: scratchDir("live-sites-") });
  let out = "";
  child.stdout.on("data", (text) => (out += text));
  const [code] = await once(child, "close");
  return { code, pages: out.trim().split(" "), config: JSON.parse(readFileSync(config, "utf8")) };
};
const serve = async (t, answer) => {
  const seen = [];
  const server = createServer((request, response) => (seen.push(request.url), answer(request, response))).listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  return { address: `http://127.0.0.1:${server.address().port}`, seen };
};

test("a crawl follows a redirect on its own address, takes the waivers file it is given, and reads an address without its last slash", async (t) => {
  const { address } = await serve(t, (request, response) => (request.url === "/app/" ? response.writeHead(302, { location: "/app/home" }).end() : request.url === "/app/home" ? response.end("hi") : response.writeHead(404).end()));
  const waivers = join(scratchDir("live-sites-"), "own.json");
  writeFileSync(waivers, JSON.stringify({ waive: { "**": { overlap: "why" } } }));
  const { code, pages, config } = await pagesOf(`${address}/app`, waivers);
  assert.equal(code, 0);
  assert.deepEqual(pages, [`${address}/app/home`, `${address}/app/${MISSING}`]);
  assert.deepEqual(config.waive["**"], { overlap: "why" });
});

test("a crawl never follows a build to its live site, and fails when that leaves no page to check", async (t) => {
  const live = await serve(t, (_, response) => response.end("live"));
  const { address } = await serve(t, (_, response) => response.writeHead(301, { location: `${live.address}/` }).end());
  assert.equal((await pagesOf(address)).code, 1);
  assert.deepEqual(live.seen, []);
});
