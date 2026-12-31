import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { fileIssues, issueFor, marker, partNeeds, planIssues, renderPage } from "./part-needs.mjs";
import { scratchDir } from "./scratch.mjs";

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

  const full = [issue(3, "one-a"), issue(4, "one-b"), issue(5, "one-c")];
  assert.deepEqual(plan(full).create, [], "three open is the most");
  const built = plan(full, [], (part) => (part === "one-a" ? null : "Not built yet"));
  assert.deepEqual([built.built.map(({ number }) => number), built.close, names(built.create)], [[3], [], ["alert"]], "a part that is here makes room for the next");
  const reasoned = plan(full, [], (part) => (part === "one-a" ? "Covered by the system's own" : "Not built yet"));
  assert.deepEqual([reasoned.close.map(({ issue: { number } }) => number), names(reasoned.create)], [[3], ["alert"]]);
});

test("filing reads the kit's own source, opens only what is missing, and stops on an old ledger or an empty checkout", async () => {
  const checkout = scratchDir("part-needs-");
  const components = join(checkout, "Sources/OuroHX/Components");
  mkdirSync(components, { recursive: true });
  const posted = [];
  const run = (generatedAt) => fileIssues({
    kit: "apple", checkout, repo: "o/kit", token: "t", now: NOW, log: () => {}, data,
    request: async (url, { method, body }) => {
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
  const badge = issue(7, "badge", { state: "closed" });
  const comments = [];
  const run = () => fileIssues({
    kit: "apple", checkout, repo: "o/kit", token: "t", now: NOW, log: () => {}, data,
    request: async (url, { method, body }) => {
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
