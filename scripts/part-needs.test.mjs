import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileIssues, issueFor, marker, partNeeds, planIssues, renderPage } from "./part-needs.mjs";
import { scratchDir } from "./scratch.mjs";
import { drawnBy, screenNeeds, screenParts, usesOf } from "./screen-parts.mjs";

const NOW = Date.parse("2026-12-30T12:00:00Z");
const web = (id, product, parts) => ({ id, name: `${product} web`, product, platform: "web", parts: { value: parts } });
const app = (product, platform) => ({ id: `${product}-${platform}`, name: `${product} app`, product, platform, parts: { value: "n/a" } });
const data = {
  web: { names: ["alert", "badge", "card", "dial", "email"] },
  platforms: { apple: { components: [] }, android: { components: [] }, windows: { components: [] } },
  gaps: [{ component: "email", platforms: ["apple", "android", "windows"], kind: "not-needed", why: "mail draws no native part" }],
};
const ledger = (surfaces) => ({ generatedAt: "2026-12-30T11:00:00Z", surfaces });
const issue = (number, part, extra = {}) => ({ number, title: `Build ${part}`, body: marker(part), state: "open", user: { login: "github-actions[bot]" }, author_association: "NONE", labels: [{ name: "part-needed" }], html_url: `https://example.test/${number}`, ...extra });

test("a part an app needs now comes first, then the parts more products use, then the later in web's order", () => {
  const needs = partNeeds({ ...data, ledger: ledger([web("a", "one", ["alert"]), app("one", "apple"), web("b", "two", ["badge", "email"]), web("b2", "two", ["badge"]), web("c", "three", ["badge", "card"]), web("d", "four", ["badge"])]) });
  assert.deepEqual(needs.map((need) => need.name), ["alert", "badge", "card", "dial"], "a part with a recorded reason is no gap to build");
  assert.deepEqual(needs[0].neededBy, { apple: ["one web"] });
  assert.deepEqual(needs[1].products, ["two web", "three web", "four web"], "a product with two web surfaces counts once");
  const newest = partNeeds({ ...data, ledger: ledger([web("a", "one", [])]) });
  assert.deepEqual(newest.map((need) => need.name), ["dial", "card", "badge", "alert"]);
});

test("an issue names only the product that needs the part there, and says when core has no spec", () => {
  const [need] = partNeeds({ ...data, ledger: ledger([web("a", "one", ["alert"]), app("one", "apple"), web("b", "two", ["alert"])]) });
  const { title, body } = issueFor(need, "apple", undefined);
  assert.equal(title, "Build OuroAlert: our apps need it on Apple");
  assert.match(body, /^one web has /);
  assert.doesNotMatch(body, /two web/);
  assert.match(body, /Core has no spec for it yet, so that comes first/);
  assert.match(issueFor(need, "apple", "https://example.test/spec").body, /in core: https:\/\/example\.test\/spec/);
});

test("the page names the products it could not read, and a ledger with no parts gives no order", () => {
  const page = "before\n<!-- part-needs:start (filled in by node scripts/part-needs.mjs --render when the site is built) -->\nold\n<!-- part-needs:end -->\nafter";
  const read = renderPage(page, { ...data, ledger: ledger([web("a", "one", ["alert"]), web("b", "two", null)]) });
  assert.match(read, /Not read this time, so not counted: two web\./);
  assert.match(read, /\| \[alert\]\([^)]+\) \| one web \| {2}\| Apple, Android, Windows \|/);
  assert.match(read, /^before\n[^]*\nafter$/);
  assert.doesNotMatch(read, /old/);
  assert.match(renderPage(page, { ...data, ledger: ledger([{ id: "a", name: "one" }]) }), /no order to show/);
  assert.throws(() => renderPage("no markers", { ...data, ledger: ledger([]) }), /has lost the markers/);
});

test("a gap gets one issue: an open one is enough, a closed one reopens once, and a recorded reason closes it", () => {
  const needs = ["alert", "badge", "card"].map((name) => ({ name, neededBy: { apple: ["one"] } }));
  const plan = (issues, reopened = [], gapOf = () => "Not built yet") => planIssues({ needs, issues, kit: "apple", gapOf, reopenedBefore: (closed) => reopened.includes(closed.number) });
  const names = (list) => list.map((item) => item.name ?? item.need.name);

  const person = issue(1, "x", { title: "OuroAlert is missing", body: "", user: { login: "someone" }, author_association: "MEMBER", labels: [] });
  assert.deepEqual(names(plan([person]).create), ["badge", "card"]);
  assert.deepEqual(names(plan([{ ...person, author_association: "NONE" }]).create), ["alert", "badge", "card"], "a stranger's issue can't hold a part back");

  const port = { ...person, title: "Port MessageList from Ouro HX for web" };
  const list = planIssues({ needs: [{ name: "message-list", neededBy: { apple: ["one"] } }], issues: [port], kit: "apple", gapOf: () => "Not built yet", reopenedBefore: () => false });
  assert.deepEqual(list.create, [], "a title may leave out Ouro when the name has several words");
  assert.deepEqual(names(plan([{ ...person, title: "Alert people sooner" }]).create), ["alert", "badge", "card"], "one plain word is no name");

  const closed = issue(2, "alert", { state: "closed" });
  assert.deepEqual(names(plan([closed]).reopen), ["alert"]);
  assert.deepEqual([names(plan([closed], [2]).reopen), names(plan([closed], [2]).leftClosed)], [[], ["alert"]]);

  const built = plan([issue(3, "alert")], [], (part) => (part === "alert" ? null : "Not built yet"));
  assert.deepEqual([built.built.map(({ number }) => number), built.close], [[3], []]);
  const reasoned = plan([issue(3, "one-a")], [], (part) => (part === "one-a" ? "Covered by the system's own" : "Not built yet"));
  assert.deepEqual([reasoned.close.map(({ issue: { number } }) => number), names(reasoned.create)], [[3], ["alert", "badge", "card"]], "every part an app needs has its issue at once");
});

const CORE = ["Button", "TextField", "TabView", "Tab", "Item"].map((name) => `  "Screen.${name}": {\n  },\n`).join("");
const PAGES = { shared: "Pages", platforms: { iPhone: [], web: [] }, pages: { "The brain": { file: "Brain.swift" } } };
const SWIFT = { "Pages/Brain.swift": '// Node("Screen.Item") comes later\nNode("Screen.TabView", "tabs", [:], [Node(\n  "Screen.Tab"), Node("Screen.Button")])', "Pages/Frame.swift": 'if node.component == "Screen.Item" {', "Pages/SignIn.swift": 'Node("Screen.TextField")' };
/** GitHub with one app, core's parts and this kit's issues. `sent` keeps each change. */
function gitHub({ open = [], comments = [], labels = [], permission = "read", sent = [], data = [] }) {
  const reply = (value, status = 200) => ({ ok: status < 400, status, json: async () => value });
  return async (url, { method, body }) => {
    const said = body && JSON.parse(body);
    if (url.endsWith("/graphql")) {
      if (said.query.includes("organization(")) return reply({ data: { organization: { repositories: { nodes: [{ nameWithOwner: "o/plain", object: null }, { nameWithOwner: "o/app", object: { text: JSON.stringify(PAGES) } }], pageInfo: {} } } } });
      const texts = said.query.includes("screen.mts") ? [CORE] : Object.values(SWIFT);
      return reply({ data: { repository: Object.fromEntries(texts.map((text, i) => [`f${i}`, { text }])) } });
    }
    if (url.includes("/git/trees/")) return reply({ tree: (url.includes("ouro-ui-core") ? ["src/screen.mts"] : [...Object.keys(SWIFT), "Pages/Tests/Old.swift"]).map((path) => ({ type: "blob", path })) });
    if (url.includes("/collaborators/")) return reply({ permission });
    if (method !== "GET") {
      sent.push([method, url.split("/o/kit")[1], said]);
      return reply({ html_url: "https://example.test/new" });
    }
    if (url.includes("/comments")) return reply(comments);
    if (url.includes("/labels/")) return labels.length > 0 ? reply({}) : reply(null, 404);
    return reply(url.includes("state=open") ? open : data);
  };
}
function webKit() {
  const checkout = scratchDir("part-needs-");
  const folder = join(checkout, "registry/ouro/components/ouro/ouro-screen");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "ouro-screen.tsx"), 'case "Screen.Button":');
  writeFileSync(join(folder, "ouro-screen.test.tsx"), 'node("Screen.TextField")');
  return checkout;
}
const file = (options, more = {}) => fileIssues({ kit: "web", checkout: webKit(), repo: "o/kit", token: "t", log: () => {}, request: gitHub(options), ...more });

test("a kit draws the screen parts its drawing names, and needs the ones an app on its platform uses", () => {
  const parts = screenParts(CORE);
  assert.deepEqual(parts, ["Screen.Button", "Screen.TextField", "Screen.TabView", "Screen.Item"], "a tab is drawn with its tab view");
  const drawn = drawnBy("apple", { "a.swift": 'case "Screen.Button":\n  // "Screen.TextField" comes later' });
  const uses = usesOf([{ repo: "o/app", config: PAGES, files: SWIFT }]);
  const needs = screenNeeds({ kit: "apple", parts, drawn, uses });
  assert.deepEqual(needs.map((need) => [need.name, need.apps[0].pages.map((page) => page.name)]), [["Screen.TextField", ["SignIn.swift"]], ["Screen.TabView", ["The brain"]]], "a comment or a comparison is no use, and a part no page uses is no need");
  assert.deepEqual(screenNeeds({ kit: "windows", parts, drawn, uses }), [], "the app has no Windows app");
  assert.throws(() => drawnBy("apple", { "a.swift": "" }), /update SCREEN_SOURCES/);
  assert.throws(() => screenParts("moved"), /update scripts\/screen-parts\.mjs/);
});

test("a screen part an app waits for gets an issue that names the pages, or its open issue says so and goes first", async () => {
  const sent = [];
  const theirs = issue(4, "", { title: "Draw an app's main pages with the platform's own tabs: Screen.TabView", body: null, user: { login: "sam" }, author_association: "CONTRIBUTOR", labels: [] });
  const smaller = { ...theirs, number: 3, title: "Keep the caret: Screen.TextField's cursor" };
  await file({ open: [smaller, theirs], permission: "write", sent });
  assert.deepEqual(sent.map(([method, path]) => `${method} ${path}`), ["POST /labels", "POST /issues", "POST /issues/4/labels", "POST /issues/4/comments"]);
  const opened = sent[1][2];
  assert.deepEqual([opened.title, opened.labels], ["Draw Screen.TextField on the web: an app's shared pages need it", ["part-needed", "priority"]]);
  assert.match(opened.body, /\[App\]\(https:\/\/github\.com\/o\/app\): \[SignIn\.swift\]\(.+\/blob\/main\/Pages\/SignIn\.swift\)/);
  assert.match(sent[3][2].body, /\[The brain\]/);

  const again = [];
  const comment = { id: 9, user: { login: "github-actions[bot]" }, body: sent[3][2].body };
  const own = issue(5, "", { title: opened.title, body: opened.body });
  await file({ open: [theirs, own], permission: "write", labels: ["priority"], comments: [comment], sent: again });
  assert.deepEqual(again, [], "the next run has nothing to add");
  await file({ open: [theirs, own], permission: "write", labels: ["priority"], comments: [{ ...comment, body: comment.body.replace("The brain", "Another page") }], sent: again });
  assert.deepEqual(again.map(([method, path]) => `${method} ${path}`), ["PATCH /issues/comments/9"], "other pages change the comment, and the label stays as people left it");

  const unlabelled = [];
  await file({ open: [theirs, { ...own, body: own.body.replace("SignIn.swift", "Old.swift") }], permission: "write", labels: ["priority"], comments: [], sent: unlabelled });
  assert.deepEqual(unlabelled.map(([method, path]) => `${method} ${path}`), ["POST /issues/5/comments", "POST /issues/4/labels", "POST /issues/4/comments"], "its own issue was opened with the label, so it never puts it back");
});

test("a stranger's issue or pull request holds no screen part back, and ours that draws it does", async () => {
  const pull = issue(6, "", { title: "Draw a text field", body: "An app couldn't draw `Screen.TextField`.\n\nIt has `Screen.TabView` beside it.", pull_request: {}, user: { login: "eve" }, author_association: "CONTRIBUTOR", labels: [] });
  const titles = async (permission) => {
    const sent = [];
    await file({ open: [pull], permission, labels: ["priority"], sent });
    return sent.map(([, , said]) => said.title.split(" ")[1]);
  };
  assert.deepEqual(await titles("read"), ["Screen.TextField", "Screen.TabView"]);
  assert.deepEqual(await titles("write"), ["Screen.TabView"]);
  const sent = [];
  await file({ open: [], sent }, { say: true });
  assert.deepEqual(sent, [], "saying what it would do changes nothing");
});

test("the page lists each screen part with the platforms that draw it and the pages that use it", () => {
  const page = "<!-- part-needs:start (filled in by node scripts/part-needs.mjs --render when the site is built) -->\n<!-- part-needs:end -->";
  const drawn = Object.fromEntries(["web", "apple", "android", "windows"].map((kit) => [kit, new Set(kit === "apple" ? ["Screen.Button", "Screen.TabView"] : ["Screen.Button"])]));
  const screens = { parts: screenParts(CORE), uses: usesOf([{ repo: "o/app", config: PAGES, files: SWIFT }]), drawn };
  const shown = (value) => renderPage(page, { ...data, ledger: ledger([web("a", "one", ["alert"])]), screens: value });
  assert.match(shown(screens), /\| `Screen\.TabView` \| Not yet \| Draws it \| Not yet \| Not yet \| \[App\]\([^)]+\): \[The brain\]/);
  assert.match(shown(null), /GitHub couldn't be read when this page was built/);
});

/** A kit that draws only the button, and no app that uses a screen part. */
const noApps = async (url, options) => (options.body?.includes("organization(") ? { ok: true, status: 200, json: async () => ({ data: { organization: { repositories: { nodes: [], pageInfo: {} } } } }) } : gitHub({})(url, options));
function drawButton(checkout) {
  mkdirSync(join(checkout, "Sources/OuroA2UI"), { recursive: true });
  writeFileSync(join(checkout, "Sources/OuroA2UI/OuroScreenDrawing.swift"), 'case "Screen.Button":');
}

test("filing reads the kit's own source, opens only what is missing, and stops on an old ledger or an empty checkout", async () => {
  const checkout = scratchDir("part-needs-");
  const components = join(checkout, "Sources/OuroHX/Components");
  mkdirSync(components, { recursive: true });
  drawButton(checkout);
  const posted = [];
  const run = (generatedAt) => fileIssues({
    kit: "apple", checkout, repo: "o/kit", token: "t", now: NOW, log: () => {}, data,
    request: async (url, { method, body }) => {
      if (url.endsWith("/graphql") || url.includes("/git/trees/")) return noApps(url, { method, body });
      const reply = (status, value) => ({ ok: status < 400, status, json: async () => value });
      if (url.includes("ledger.json")) return reply(200, { ...ledger([web("a", "one", ["alert", "badge"]), app("one", "apple")]), generatedAt });
      if (url.includes(".spec.json")) return reply(404);
      if (method === "GET") return reply(200, []);
      posted.push(JSON.parse(body).title);
      return reply(201, { html_url: "https://example.test/new" });
    },
  });
  await assert.rejects(run("2026-12-30T11:00:00Z"), /No Apple parts found/);
  writeFileSync(join(components, "OuroAlert.swift"), "public struct OuroAlert: View {\n  public var body: some View { EmptyView() }\n}\n");
  await assert.rejects(run("2026-12-27T11:00:00Z"), /Fix ourostack\/ouro-ui's adoption-ledger\.yml/);
  await run("2026-12-30T11:00:00Z");
  assert.deepEqual(posted, ["Build OuroBadge: our apps need it on Apple"]);
});

test("a closed issue is reopened once, and the next runs remember that from the comment", async () => {
  const checkout = scratchDir("part-needs-");
  mkdirSync(join(checkout, "Sources/OuroHX/Components"), { recursive: true });
  writeFileSync(join(checkout, "Sources/OuroHX/Components/OuroAlert.swift"), "public struct OuroAlert: View {\n  public var body: some View { EmptyView() }\n}\n");
  drawButton(checkout);
  const badge = issue(7, "badge", { state: "closed" });
  const comments = [];
  const run = () => fileIssues({
    kit: "apple", checkout, repo: "o/kit", token: "t", now: NOW, log: () => {}, data,
    request: async (url, { method, body }) => {
      if (url.endsWith("/graphql") || url.includes("/git/trees/")) return noApps(url, { method, body });
      const reply = (value) => ({ ok: true, status: 200, json: async () => value });
      if (url.includes("ledger.json")) return reply(ledger([web("a", "one", ["badge"]), app("one", "apple")]));
      if (url.includes("/7/comments")) {
        if (method === "POST") comments.push({ user: { login: "github-actions[bot]" }, body: JSON.parse(body).body });
        return reply(comments);
      }
      if (method === "PATCH") badge.state = JSON.parse(body).state;
      return reply(method === "GET" && url.includes(`state=${badge.state}`) ? [badge] : []);
    },
  });
  await run();
  assert.deepEqual([badge.state, comments.length], ["open", 1]);
  badge.state = "closed";
  const second = await run();
  assert.deepEqual([badge.state, comments.length, second.leftClosed.length], ["closed", 1, 1]);
});
