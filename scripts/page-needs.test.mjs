import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { fileIssues, issueFor, marker, pageNeeds, pagesOf, planIssues, withText } from "./page-needs.mjs";
import { scratchDir } from "./scratch.mjs";

const REPO = "example/app";
const app = {
  "App/Root.swift": `struct RootView: View {\n  var body: some View { TabView { Tab("Log", systemImage: "book", value: 1) {\n    LogPage()\n  } } }\n}\n`,
  "App/Log.swift": [
    "@MainActor struct LogPage: View {",
    "  var body: some View {",
    "    List { Row() }",
    "      .appSheet(isPresented: $adding, title: words(1)) {",
    "        if let day { Adder(day: day) }",
    "      }",
    "      // .sheet(isPresented: $old) { Gone() }",
    "      .navigationDestination(isPresented: $open) { Wrapped { Details() } }",
    "  }",
    "}",
    "private struct Row: View {}",
    "struct Adder: View {}",
    "struct Gone: View {}",
    "struct Wrapped<Content: View>: View {}",
    "struct Details: View {}",
    "struct Preview: Codable {}",
    "struct LogScreen: UIViewControllerRepresentable {}",
  ].join("\n"),
};
const config = { app: "App", shared: "Shared", platforms: { iPhone: ["i"], web: ["w"] }, notPages: { RootView: "chooses", Wrapped: "a frame", LogScreen: "a bridge" } };
const shared = (text) => ({ "Shared/Log.swift": text });
const drawn = "/// The log.\n///\n/// Draws: LogPage, Adder\n@MainActor\nstruct Log: Page {}\n/// Draws: Details\nstruct Me: Page {}\n";

test("the pages are the views named as one, and what the app opens; not rows, comments or data", () => {
  assert.deepEqual(pagesOf(app).map((page) => page.view).sort(), ["Adder", "Details", "LogPage", "LogScreen", "RootView", "Wrapped"]);
});

test("a page is missing until something shared draws it and every platform presses that", () => {
  const none = pageNeeds({ config, app, shared: shared(""), presses: {} });
  assert.deepEqual(none.needs.map((need) => [need.title, need.missing]), [["LogPage", []], ["Adder", []], ["Details", []]]);

  const half = pageNeeds({ config, app, shared: shared(drawn), presses: { iPhone: "class LogTests {} picture('me-light')", web: "console.log('a me too for Log in')" } });
  assert.deepEqual(half.needs.map((need) => [need.title, need.views, need.missing]), [["LogPage", [], ["web"]], ["Adder", [], ["web"]], ["Details", [], ["web"]]], "words that only start like a page's name don't count");

  assert.deepEqual(pageNeeds({ config, app, shared: shared(drawn), presses: { iPhone: "LogTests MeTest", web: "log.mjs\npicture(name)\nme.mjs" } }).needs, []);
});

test("joined views are one piece, a page with a reason is none, and a name the app has lost is said", () => {
  const joined = { ...config, pages: { "The log": { views: ["LogPage", "Adder", "OldPage"], note: "It stays on the phone." } }, notPages: { ...config.notPages, NeverSheet: "?" } };
  const { needs, wrong } = pageNeeds({ config: joined, app, shared: shared("/// Draws: Adder, LostPage\nstruct Adding {}"), presses: {} });
  assert.deepEqual(needs.map((need) => [need.title, need.views.map(({ view }) => view)]), [["The log", ["LogPage"]], ["Details", ["Details"]]]);
  assert.equal(wrong.length, 3);
  assert.match(wrong.join(" "), /OldPage.*NeverSheet.*LostPage/);
  const { title, body } = issueFor(needs[0], { ...joined, why: "Noor asked for it." }, REPO);
  assert.match(body, /^<!-- ouro-page: LogPage -->.*\n.*\n\nNoor asked for it\.\n\n/);
  assert.equal(title, 'Draw "The log" from the shared pages, on iPhone and web');
  assert.match(body, /blob\/main\/App\/Log\.swift/);
  assert.match(body, /It stays on the phone\./);
  assert.ok(body.includes(marker("Adder")), "it's found again by any of its views");
});

const issue = (number, views, extra = {}) => ({ number, title: "Draw", body: views.map(marker).join("\n"), state: "open", user: { login: "github-actions[bot]" }, author_association: "NONE", labels: [{ name: "page-needed" }], html_url: `https://example.test/${number}`, ...extra });
const need = (...all) => ({ title: all[0], all, views: [], missing: [], types: [] });
const textOf = (one) => issueFor(one, config, REPO);
const plan = (needs, issues) => planIssues({ needs, issues, issueOf: textOf });
const filed = (number, one, extra = {}) => issue(number, [], { ...textOf(one), labels: [{ name: "page-needed" }], ...extra });

test("every missing page gets an issue at once, and one somebody already has is left alone", () => {
  const theirs = issue(1, ["A"], { user: { login: "sam" }, author_association: "MEMBER", labels: [], body: `Ours.\n${marker("A")}` });
  const strangers = issue(2, ["B"], { user: { login: "eve" }, labels: [] });
  const made = plan([need("A"), need("B"), need("C"), need("D"), need("E")], [theirs, strangers]);
  assert.deepEqual(made.create.map((text) => text.title.match(/"(.)"/)[1]), ["B", "C", "D", "E"]);
  assert.deepEqual([made.update, made.reopen, made.close], [[], [], []]);
  assert.deepEqual(plan([need("A")], [filed(3, need("A")), theirs]).close.map((one) => one.number), [3], "the workflow's own gives way to theirs");
});

test("the workflow's own issue is kept true, closed when nothing is missing, and opened again if the page is", () => {
  const same = plan([need("A")], [filed(1, need("A"))]);
  assert.deepEqual([same.create, same.update, same.reopen, same.close], [[], [], [], []]);
  assert.equal(plan([{ ...need("A"), note: "New." }], [filed(1, need("A"))]).update.length, 1);
  assert.deepEqual(plan([], [filed(1, need("A")), issue(2, ["B"], { user: { login: "sam" }, author_association: "OWNER" })]).close.map((one) => one.number), [1], "never a person's issue");
  assert.equal(plan([need("A")], [filed(1, need("A"), { state: "closed" })]).reopen.length, 1);
});

test("a page split in two keeps its issue and gets a second, and two joined keep one", () => {
  const split = plan([need("A"), need("B")], [filed(1, need("A", "B"))]);
  assert.deepEqual([split.update.map(({ issue }) => issue.number), split.create.length, split.close.length], [[1], 1, 0]);
  const joined = plan([need("A", "B")], [filed(1, need("A")), filed(2, need("B"))]);
  assert.deepEqual([joined.update.map(({ issue }) => issue.number), joined.create.length, joined.close.map((one) => one.number)], [[1], 0, [2]]);
});

test("what a person adds to an issue stays, and one they rewrote is theirs", () => {
  const old = textOf(need("A")).body;
  const fresh = textOf({ ...need("A"), note: "New." }).body;
  assert.equal(withText(`${old}\n\nNoor: mind the fold.`, fresh), `${fresh}\n\nNoor: mind the fold.`);
  const rewritten = `${marker("A")}\nOnly the top half.`;
  const theirs = plan([need("A")], [filed(1, need("A"), { body: rewritten })]);
  assert.deepEqual([theirs.create, theirs.update, theirs.close], [[], [], []]);
  const bare = plan([need("A")], [filed(1, need("A"), { body: "Only the top half." })]);
  assert.deepEqual([bare.create, bare.update, bare.close], [[], [], []], "also without its hidden name");
  assert.deepEqual(plan([{ ...need("A"), note: "New." }], [filed(1, need("A"), { title: "The first page" })]).update.map(({ text }) => text.title), [undefined], "and so does their title");
});

test("a run opens, reopens and closes through GitHub, and a pull request is no issue", async () => {
  const sent = [];
  const request = async (url, { method, body }) => {
    const said = body && JSON.parse(body);
    if (method !== "GET") sent.push([method, url.split("/issues")[1], said.state ?? (said.title ? "issue" : "comment")]);
    const list = url.includes("state=open") ? [filed(1, need("Gone")), issue(2, ["LogPage"], { pull_request: {} })] : url.includes("state=closed") ? [filed(3, need("Adder"), { state: "closed" })] : { html_url: "https://example.test/new" };
    return { ok: true, status: 200, json: async () => list };
  };
  await fileIssues({ needs: [need("LogPage"), need("Adder")], config, repo: REPO, token: "t", request, log: () => {} });
  assert.deepEqual(sent, [["PATCH", "/1", "closed"], ["POST", "/1/comments", "comment"], ["PATCH", "/3", "open"], ["POST", "/3/comments", "comment"], ["POST", "", "issue"]]);
});

test("when a person asked for the pages, each issue says so with a label, and keeps the labels it has", async () => {
  const asked = { ...config, why: "Noor asked for it." };
  const old = (number, one, labels, extra) => filed(number, one, { body: issueFor(one, asked, REPO).body, labels: ["page-needed", ...labels].map((name) => ({ name })), ...extra });
  const theirs = issue(4, ["D"], { user: { login: "sam" }, author_association: "MEMBER", labels: [] });
  const open = [old(1, need("A"), ["waiting"]), old(2, need("B"), ["asked-for"]), theirs];
  const run = async (config) => {
    const sent = [];
    const request = async (url, { method, body }) => {
      if (method !== "GET") sent.push([method, url.split("/issues")[1], JSON.parse(body).labels]);
      return { ok: true, status: 200, json: async () => (url.includes("state=open") ? open : url.includes("state=closed") ? [old(3, need("C"), [], { state: "closed" })] : { html_url: "" }) };
    };
    await fileIssues({ needs: ["A", "B", "C", "D", "E"].map((name) => need(name)), config, repo: REPO, token: "t", request, log: () => {} });
    return sent.filter(([, , labels]) => labels);
  };
  assert.deepEqual(await run(asked), [["POST", "/1/labels", ["asked-for"]], ["POST", "/3/labels", ["asked-for"]], ["POST", "", ["page-needed", "asked-for"]]]);
  assert.deepEqual(await run(config), [["POST", "", ["page-needed"]]]);
});

test("a contributor's issue counts only when they can change the repository", async () => {
  for (const [permission, opened] of [["write", 0], ["read", 1]]) {
    const sent = [];
    const theirs = issue(7, ["LogPage"], { user: { login: "sam" }, author_association: "CONTRIBUTOR", labels: [] });
    const request = async (url, { method }) => {
      if (method !== "GET") sent.push(url);
      return { ok: true, status: 200, json: async () => (url.endsWith("/collaborators/sam/permission") ? { permission } : url.includes("state=open") ? [theirs] : url.includes("state=closed") ? [] : { html_url: "" }) };
    };
    await fileIssues({ needs: [need("LogPage")], config, repo: REPO, token: "t", request, log: () => {} });
    assert.equal(sent.length, opened, permission);
  }
});

test("from a checkout it says what is left, and what is wrong with a config that points nowhere", () => {
  const root = scratchDir("page-needs-");
  const write = (path, text) => (mkdirSync(dirname(join(root, path)), { recursive: true }), writeFileSync(join(root, path), text));
  for (const [path, text] of Object.entries(app)) write(path, text);
  write("Shared/Log.swift", drawn);
  write("i/LogTests.swift", "");
  write("w/log.mjs", "picture('log-light')");
  write("pages/pages.json", JSON.stringify(config));
  const run = () => spawnSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), "page-needs.mjs"), root], { encoding: "utf8", env: { ...process.env, GITHUB_STEP_SUMMARY: "" } });
  const good = run();
  assert.equal(good.status, 0, good.stdout);
  assert.match(good.stdout, /\| Details \| {2}\| iPhone, web \|/);
  assert.doesNotMatch(good.stdout, /\| LogPage \|/, "a file named after the page counts as pressing it");
  write("pages/pages.json", JSON.stringify({ ...config, platforms: { ...config.platforms, Android: ["a"] } }));
  assert.match(run().stdout, /Nothing presses Android's pages: none of a is in this repository/);
  write("pages/pages.json", JSON.stringify({ ...config, notPages: { ...config.notPages, OldPage: "gone" } }));
  const renamed = run();
  assert.equal(renamed.status, 1);
  assert.match(renamed.stdout, /OldPage[^]*No issue was changed/);
  write("pages/pages.json", JSON.stringify({ ...config, app: "Nowhere" }));
  const bad = run();
  assert.equal(bad.status, 1);
  assert.match(bad.stdout, /Nowhere is not in this repository\. Fix it in pages\/pages\.json/);
});
