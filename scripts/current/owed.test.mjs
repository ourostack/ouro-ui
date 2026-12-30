import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { generateKeyPairSync } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { scratchDir } from "../scratch.mjs";
import { join } from "node:path";
import { test } from "node:test";
import { URL } from "node:url";
import { tarball } from "./fake-github.mjs";
import { MAX_NEW, TITLE, feelLines, findIssue, incompleteOf, issueBody, keepIssue, lineOf, listMark, main, owedOf, publicView, readPrevious, summaryOf, sweep, usesOuroUi } from "./owed.mjs";

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });

// An iPhone app with no fold layout and no Duo run, and one that has both and a walk on record.
const IPHONE = "targets:\n  App:\n    type: application\n    platform: iOS\n";
const bare = { "project.yml": IPHONE, "App/Home.swift": "import SwiftUI\nstruct Home: View { var body: some View { Text(\"hi\") } }\n" };
const walked = {
  "project.yml": IPHONE,
  "App/Home.swift": "import OuroHX\nstruct Home: View { var body: some View { OuroFoldReader { posture, _ in Text(\"hi\") } } }\n",
  ".github/workflows/ci.yml": "jobs:\n  duo:\n    uses: ourostack/ouro-ui-apple/.github/workflows/duo-tour.yml@main\n",
  "walks/home.png": "png",
  "ouro-check.json": JSON.stringify({
    walks: [{ surface: "app", flow: "open the app", seats: { "new person": "found it", "returning person": "found it", "agent": "found it" }, copy: [{ where: "title", candidates: ["a", "b", "c"], chosen: "c" }], walked: ["walks/home.png"] }],
  }),
};
const files = (record) => new Map(Object.entries(record).map(([path, text]) => [path, Buffer.from(text)]));

const SECRET = "hidden-owner/secret-app";
const SECRET_ID = 71003;

// The file that says a repository uses Ouro UI: the components it installed, at a release.
const PIN = "ouro-hx-installed.json";
const PIN_TEXT = JSON.stringify({ tag: "v1.0.0", files: {} });

/**
 * A GitHub in memory: repositories by name, each with its files and issues, and every write recorded. A repository
 * uses Ouro UI unless it is `plain`; `slow` never answers, and `empty` has no branch. A repository is public unless
 * it is `private`, and `unsaid` leaves its visibility out of the list. `paths` holds every request's path, and
 * `writeStatus` refuses a write by its method and path.
 */
function fakeGitHub(repos, { issuesStatus = {}, tarballStatus = {}, installationStatus = null, writeStatus = {} } = {}) {
  const writes = [];
  const fail = (status) => Object.assign(new Error(`refused ${status}`), { status });
  const api = {
    writes,
    asked: [],
    paths: [],
    listedBy: [],
    // The public repositories here that use Ouro UI: the list a run is given unless the test gives its own.
    listed: Object.entries(repos).filter(([, repo]) => !(repo.plain || repo.fork || repo.archived || repo.empty || repo.private || repo.unsaid)).map(([name]) => name),
    // Like the Ouro Current app, a client made with an installation's token ("t") has no Issues permission: its list
    // of a repository's issues comes back with the issues left out and no error. The workflow's token (READ) lists them.
    make: ({ token = null } = {}) => ({
      async all(path) {
        api.paths.push(path);
        if (path === "app/installations") return [{ id: 1, account: { login: "o" } }];
        if (path === "installation/repositories") {
          if (installationStatus) throw fail(installationStatus);
          return Object.entries(repos).map(([full_name, repo], index) => ({ id: repo.id ?? index + 1, full_name, ...(repo.unsaid ? {} : { private: Boolean(repo.private) }), archived: Boolean(repo.archived), fork: Boolean(repo.fork), default_branch: "main" }));
        }
        const name = /^repos\/(.+)\/issues\?/.exec(path)[1];
        if (issuesStatus[name]) throw fail(issuesStatus[name]);
        api.listedBy.push(token);
        if (token === "t") return [];
        return (repos[name].issues ?? []).map((issue) => ({ state: "open", ...issue }));
      },
      async get(path) {
        api.paths.push(path);
        const tree = /^repos\/(.+)\/git\/trees\//.exec(path);
        if (tree) {
          const repo = repos[tree[1]];
          api.asked.push(tree[1]);
          if (repo.slow) return new Promise(() => {});
          if (repo.empty) throw fail(409);
          if (repo.treeStatus) throw fail(repo.treeStatus);
          const paths = [...Object.keys(repo.files ?? {}), ...(repo.plain ? [] : [PIN])];
          return { tree: [{ type: "tree", path: "App", sha: "t" }, ...paths.map((file) => ({ type: "blob", path: file, sha: file }))] };
        }
        const blob = /^repos\/(.+)\/git\/blobs\/(.+)$/.exec(path);
        if (blob) return { content: Buffer.from(blob[2] === PIN ? PIN_TEXT : (repos[blob[1]].files[blob[2]] ?? "")).toString("base64") };
        const one = /^repos\/(.+)\/issues\/(\d+)$/.exec(path);
        if (one) return { closed_by: { login: repos[one[1]].issues.find((issue) => issue.number === Number(one[2])).closedBy } };
        const name = /^repos\/(.+)\/tarball\//.exec(path)[1];
        if (tarballStatus[name]) throw fail(tarballStatus[name]);
        return tarball(repos[name].files);
      },
      async post(path, body) {
        api.paths.push(path);
        if (path.startsWith("app/installations/")) {
          if (installationStatus === "token") throw fail(500);
          return { token: "t" };
        }
        if (writeStatus[`POST ${path}`]) throw fail(writeStatus[`POST ${path}`]);
        writes.push(["POST", path, body]);
        return { number: 7, html_url: `https://github.test/${path}/7` };
      },
      async patch(path, body) {
        api.paths.push(path);
        if (writeStatus[`PATCH ${path}`]) throw fail(writeStatus[`PATCH ${path}`]);
        writes.push(["PATCH", path, body]);
        return {};
      },
    }),
  };
  return api;
}

const READ = "the-workflow-token";
const run = (github, options = {}) => {
  const lines = [];
  return sweep({ appId: 1, privateKey, makeGitHub: github.make, log: (line) => lines.push(line), now: () => new Date("2026-12-22T20:00:00Z"), issuesIn: github.listed, readToken: READ, ...options }).then((report) => ({ report, lines }));
};

test("owed: an iPhone app with no fold layout and no walk owes both, and one with a fold layout, a Duo run and a walk owes nothing", () => {
  assert.deepEqual(owedOf(files(bare)).map((item) => item.rule), ["no-duo-layout", "no-walk"]);
  assert.deepEqual(owedOf(files(walked)), []);
});

test("owed: the issue lists each finding under its rule with the fix once, and names no commit", () => {
  const body = issueBody(owedOf(files(bare)));
  assert.match(body, /### No iPhone Duo layout\n\n- \[ \] iPhone app \(project\.yml\): /);
  assert.match(body, /### No walked evidence\n\n- \[ \] The app \(`project\.yml`\): /);
  assert.equal(body.match(/Fix: /g).length, 2);
  assert.match(body, /apple\/start\/#iphone-duo/);
  assert.match(body, /#walked-evidence/);
  assert.equal(issueBody(owedOf(files(bare))), body);
  assert.doesNotMatch(issueBody([{ rule: "no-walk", element: "site (index.html)", detail: "no walk" }]), /No iPhone Duo layout/);
});

test("owed: an app whose Ouro Feel tests never call look() is told so in the log, the summary and its issue, with the line to add", async () => {
  const app = { ...walked, "AppUITests/FeelUITests.swift": "import OuroFeel\nfeel.expect(feel.clearOfChrome())" };
  const { report, lines } = await run(fakeGitHub({ "o/app": { files: app } }));
  assert.match(lines[0], /^o\/app: 1 Ouro Feel checks that never run; issue opened /);
  assert.match(summaryOf(publicView(report)), /\| Repository \| No iPhone Duo layout \| Ouro Feel checks that never run \| No walked evidence \| Issue \|\n\|---\|---\|---\|---\|---\|\n\| o\/app \| 0 \| 1 \| 0 \| /);
  const body = issueBody(owedOf(files(app)));
  assert.match(body, /### Ouro Feel checks that never run\n\n- \[ \] iPhone app \(project\.yml\): its Ouro Feel tests \(AppUITests\/FeelUITests\.swift\) never call look\(\)/);
  assert.match(body, /Fix: in the UI tests, call `feel\.expect\(feel\.look\(\)\)` on each main screen/);
});

test("owed: an app that lacks a check Ouro Feel's list says every app needs is told the line, and a check that needs none is not asked for", () => {
  const lines = feelLines({ principles: [{ checks: [
    { name: "nothing opens unasked", calls: ["feel.nothingOpensUnasked(for:ignoring:)"], everyApp: "Straight after `app.launch()`: `feel.expect(feel.nothingOpensUnasked())`" },
    { name: "words are whole", calls: ["feel.wordsAreWhole()"] },
  ] }] });
  const app = { ...walked, "AppUITests/FeelUITests.swift": "import OuroFeel\nfeel.expect(feel.look())" };
  assert.deepEqual(owedOf(files(app), lines), [{ rule: "no-feel-look", element: "iPhone app (project.yml)", detail: "its Ouro Feel tests never call nothingOpensUnasked(), which look() can't run for it. Straight after `app.launch()`: `feel.expect(feel.nothingOpensUnasked())`" }]);
  // The list the sweep reads by default is the site's copy of the kit's own.
  assert.ok(Array.isArray(owedOf(files(app))));
});

test("owed: the issue names a surface in plain words with all of its files or folders, and its fix says who to go through it as, how many, and what proof to keep", () => {
  const wrangler = 'send_email = [{ name = "MAIL" }]';
  const many = { "api/wrangler.toml": wrangler, "sites/com/wrangler.toml": "", "sites/com/index.html": "", "sites/org/index.html": "", "sites/net/index.html": "", "sites/net/about/index.html": "", "index.html": "", "tool/package.json": '{"name":"@o/tool","bin":"x.js"}', "src/mcp/server.ts": "" };
  const owed = owedOf(files(many));
  assert.deepEqual(owed.map((item) => item.element), [
    "The site in the repository's root, `api`, `sites/com`, `sites/net`, `sites/org`",
    "The email this repository sends (set up in `api/wrangler.toml`)",
    "The command-line tool `tool` (`tool/package.json`)",
    "The MCP server (`src/mcp/server.ts`)",
  ]);
  // A package that builds several tools names each, since nothing in it says which one ships.
  const swift = '.executableTarget(name: "AppVerifier", dependencies: []),\n.executableTarget(\n  name: "app-reins")';
  const tools = (record) => owedOf(files(record)).map((item) => item.element);
  assert.deepEqual(tools({ "Package.swift": swift }), ["The command-line tools `AppVerifier`, `app-reins` (`Package.swift`; this check cannot tell which of them people outside the repository use, so it names them all)"]);
  assert.deepEqual(tools({ "package.json": '{"bin":{"a":"a.js"}}' }), ["The command-line tool `a` (`package.json`)"]);
  assert.deepEqual(tools({ "package.json": '{"bin":"a.js"}', "Cargo.toml": "[[bin]]" }), ["The command-line tool (`package.json`, `Cargo.toml`)"]);
  const body = issueBody(owed);
  assert.doesNotMatch(body, / more\b|seats/);
  assert.match(body, /Fix: go through it as each person or agent who will meet it, such as a first-time user, someone invited, someone using VoiceOver, or an agent calling it\. The check asks for at least three of them\. Draft at least three versions of its main words and keep the best\. Then use it for real and keep the proof: pictures of a screen, or a transcript of an agent doing a real job with a command-line tool or MCP server\. Record that under `walks` in `ouro-check\.json`\. The entry's shape: https:\/\/ui\.ouroboros\.bot\/docs\/guardrails\/#walked-evidence\n/);
});

test("owed: a repository that owes something gets one issue, opened once, edited when the list changes and closed when nothing is owed", async () => {
  const owed = owedOf(files(bare));
  const opened = fakeGitHub({ "o/app": {} });
  assert.deepEqual(await keepIssue(opened.make(), "o/app", owed), { state: "opened", number: 7, url: "https://github.test/repos/o/app/issues/7" });
  assert.deepEqual(opened.writes, [["POST", "repos/o/app/issues", { title: TITLE, body: issueBody(owed) }]]);

  const issue = { number: 3, title: TITLE, html_url: "https://github.test/3", body: issueBody(owed) };
  const same = fakeGitHub({ "o/app": { issues: [{ number: 2, title: TITLE, pull_request: {} }, { number: 1, title: "Another issue" }, issue] } });
  assert.deepEqual(await keepIssue(same.make(), "o/app", owed), { state: "unchanged", number: 3, url: "https://github.test/3" });
  assert.deepEqual(same.writes, []);

  const changed = fakeGitHub({ "o/app": { issues: [issue] } });
  assert.equal((await keepIssue(changed.make(), "o/app", owed.slice(1))).state, "updated");
  assert.deepEqual(changed.writes, [["PATCH", "repos/o/app/issues/3", { body: issueBody(owed.slice(1)) }]]);

  const done = fakeGitHub({ "o/app": { issues: [issue] } });
  assert.equal((await keepIssue(done.make(), "o/app", [])).state, "closed");
  assert.deepEqual(done.writes.map(([method, path]) => `${method} ${path}`), ["PATCH repos/o/app/issues/3", "POST repos/o/app/issues/3/comments"]);
  assert.deepEqual(done.writes[0][2], { state: "closed", state_reason: "completed" });
});

// An issue of the sweep's that someone closed: `by` is who, and `ticked` ticks its first box as a person would.
const BOT = "ouro-current[bot]";
const closedIssue = (owed, by, { ticked = false } = {}) => ({ number: 3, title: TITLE, html_url: "https://github.test/3", state: "closed", closedBy: by, body: ticked ? issueBody(owed).replace("- [ ]", "- [x]") : issueBody(owed) });

test("owed: an issue a person closed stays closed while its list is the same, with a box ticked or not, and the report still says what is owed", async () => {
  const owed = owedOf(files(bare));
  for (const ticked of [false, true]) {
    const github = fakeGitHub({ "o/app": { files: bare, issues: [closedIssue(owed, "a-person", { ticked })] } });
    assert.deepEqual(await keepIssue(github.make(), "o/app", owed), { state: "closed-by-person", number: 3, url: "https://github.test/3" });
    const { report, lines } = await run(github);
    assert.deepEqual(github.writes, []);
    assert.deepEqual(lines, ["o/app: 1 no iPhone Duo layout, 1 no walked evidence; issue closed-by-person https://github.test/3"]);
    const view = publicView(report);
    assert.equal(view.repos[0].owed.length, 2);
    assert.match(summaryOf(view), /1 of them have an issue a person closed\. It stays closed until that repository's list changes\./);
  }
  assert.match(issueBody(owed), /^.*\n.*closes when the list is empty\. If you close it yourself, it stays closed until the list changes\.\n/);
});

test("owed: an issue a person closed is reopened, the same one with the new text, when its list has changed", async () => {
  const owed = owedOf(files(bare));
  const github = fakeGitHub({ "o/app": { issues: [closedIssue(owed, "a-person", { ticked: true })] } });
  assert.deepEqual(await keepIssue(github.make(), "o/app", owed.slice(1)), { state: "reopened", number: 3, url: "https://github.test/3" });
  assert.deepEqual(github.writes, [["PATCH", "repos/o/app/issues/3", { state: "open", body: issueBody(owed.slice(1)) }]]);
  assert.equal((await keepIssue(github.make(), "o/app", owed.slice(1), { dryRun: true })).state, "would-reopen");
});

test("owed: an issue the app closed because nothing was owed is reopened, the same one, when something is owed again", async () => {
  const owed = owedOf(files(bare));
  const github = fakeGitHub({ "o/app": { issues: [closedIssue(owed, BOT)] } });
  assert.deepEqual(await keepIssue(github.make(), "o/app", owed), { state: "reopened", number: 3, url: "https://github.test/3" });
  assert.deepEqual(github.writes, [["PATCH", "repos/o/app/issues/3", { state: "open", body: issueBody(owed) }]]);
  // While nothing is owed it stays closed, and an older issue is never used once a newer one exists.
  assert.equal((await keepIssue(github.make(), "o/app", [])).state, "none");
  const two = fakeGitHub({ "o/app": { issues: [closedIssue(owed, "a-person"), { number: 1, title: TITLE, body: "old", html_url: "https://github.test/1" }] } });
  assert.equal((await keepIssue(two.make(), "o/app", owed)).state, "closed-by-person");
});

test("owed: two runs after a person's close write nothing, where a run each day would otherwise open a copy each day", async () => {
  const github = fakeGitHub({ "o/app": { files: bare, issues: [closedIssue(owedOf(files(bare)), "a-person")] } });
  const first = await run(github);
  const second = await run(github, { previous: publicView(first.report) });
  assert.deepEqual(github.writes, []);
  assert.deepEqual([first, second].map(({ report }) => report.repos[0].issue.state), ["closed-by-person", "closed-by-person"]);
});

test("owed: a box a person ticked is not a changed list, and an edit keeps the tick on a line still owed", async () => {
  const owed = owedOf(files(bare));
  const ticked = { number: 3, title: TITLE, html_url: "https://github.test/3", body: issueBody(owed).replace(/- \[ \]/g, "- [x]") };
  const same = fakeGitHub({ "o/app": { issues: [ticked] } });
  assert.equal((await keepIssue(same.make(), "o/app", owed)).state, "unchanged");
  assert.deepEqual(same.writes, []);
  const fewer = fakeGitHub({ "o/app": { issues: [ticked] } });
  assert.equal((await keepIssue(fewer.make(), "o/app", owed.slice(1))).state, "updated");
  assert.deepEqual(fewer.writes[0][2], { body: issueBody(owed.slice(1)).replace("- [ ]", "- [x]") });
});

// Two ways a person can change the sweep's issue so that one of its two signs is gone: a new title, or the marker cut from the text.
const MARKER = "<!-- ouro-check-owed -->\n";
const EDITS = { "a new title": (issue) => ({ ...issue, title: "Walks we owe (mine)" }), "the marker removed": (issue) => ({ ...issue, body: issue.body.replace(MARKER, "") }) };

test("owed: an open issue a person retitled, or cut the marker from, is the one that is edited, with no second issue, and it keeps the person's title", async () => {
  const owed = owedOf(files(bare));
  for (const [what, edit] of Object.entries(EDITS)) {
    const issue = edit({ number: 3, title: TITLE, html_url: "https://github.test/3", body: issueBody(owed) });
    const github = fakeGitHub({ "o/app": { issues: [issue] } });
    assert.deepEqual(await keepIssue(github.make(), "o/app", owed.slice(1)), { state: "updated", number: 3, url: "https://github.test/3" }, what);
    assert.deepEqual(github.writes, [["PATCH", "repos/o/app/issues/3", { body: issueBody(owed.slice(1)) }]], what);
    // Nothing to change is still no write, and with nothing owed it is this issue that is closed.
    if (what === "a new title") assert.equal((await keepIssue(fakeGitHub({ "o/app": { issues: [issue] } }).make(), "o/app", owed)).state, "unchanged");
    const done = fakeGitHub({ "o/app": { issues: [issue] } });
    assert.equal((await keepIssue(done.make(), "o/app", [])).state, "closed", what);
    assert.deepEqual(done.writes.map(([method, path]) => `${method} ${path}`), ["PATCH repos/o/app/issues/3", "POST repos/o/app/issues/3/comments"], what);
  }
});

test("owed: an issue a person retitled, or cut the marker from, and then closed stays closed over two runs while the findings are the same, and is reopened under their title when the findings change", async () => {
  const owed = owedOf(files(bare));
  for (const [what, edit] of Object.entries(EDITS)) {
    const issue = edit(closedIssue(owed, "a-person"));
    const github = fakeGitHub({ "o/app": { files: bare, issues: [issue] } });
    const first = await run(github);
    const second = await run(github, { previous: publicView(first.report) });
    assert.deepEqual([github.writes, first.report.repos[0].issue.state, second.report.repos[0].issue.state], [[], "closed-by-person", "closed-by-person"], what);
    const changed = fakeGitHub({ "o/app": { issues: [issue] } });
    assert.equal((await keepIssue(changed.make(), "o/app", owed.slice(1))).state, "reopened", what);
    assert.deepEqual(changed.writes, [["PATCH", "repos/o/app/issues/3", { state: "open", body: issueBody(owed.slice(1)) }]], what);
  }
});

test("owed: an issue with both its title and its marker changed is still found by the number the last run recorded, and without that record a new one would open", async () => {
  const owed = owedOf(files(bare));
  const both = Object.values(EDITS).reduce((issue, edit) => edit(issue), closedIssue(owed, "a-person"));
  const github = fakeGitHub({ "o/app": { files: bare, issues: [both] } });
  const { report } = await run(github, { previous: { kept: { "o/app": { number: 3, list: listMark(owed) } } } });
  assert.deepEqual([github.writes, report.repos[0].issue.state], [[], "closed-by-person"]);
  assert.equal((await run(fakeGitHub({ "o/app": { files: bare, issues: [both] } }), { dryRun: true })).report.repos[0].issue.state, "would-open");
});

test("owed: an issue whose finding lines a person edited and then closed stays closed, because the list the sweep last wrote is what it is compared with, and it is reopened when the real findings change", async () => {
  const owed = owedOf(files(bare));
  const edited = { ...closedIssue(owed, "a-person"), body: issueBody(owed).replace(/^- \[ \] .*$/m, "- [x] done, see the wiki") };
  // The run before wrote this list, and its record is published with the report.
  const opened = await run(fakeGitHub({ "o/app": { files: bare } }));
  const record = publicView(opened.report);
  assert.deepEqual(record.kept, { "o/app": { number: 7, list: listMark(owed) } });
  const previous = { kept: { "o/app": { number: 3, list: record.kept["o/app"].list } } };
  const github = fakeGitHub({ "o/app": { files: bare, issues: [edited] } });
  const first = await run(github, { previous });
  const second = await run(github, { previous: publicView(first.report) });
  assert.deepEqual([github.writes, first.report.repos[0].issue.state, second.report.repos[0].issue.state], [[], "closed-by-person", "closed-by-person"]);
  // With no record the text is all there is to go by, and it is kept from then on, so a later edit changes nothing.
  const unrecorded = fakeGitHub({ "o/app": { files: bare, issues: [closedIssue(owed, "a-person")] } });
  const seen = publicView((await run(unrecorded)).report);
  assert.deepEqual(seen.kept, { "o/app": { number: 3, list: listMark(owed) } });
  // The real findings change: the same issue is reopened, and the record moves to the new list.
  const fewer = { "project.yml": bare["project.yml"], "ouro-check.json": walked["ouro-check.json"] };
  const now = owedOf(files(fewer));
  assert.notEqual(listMark(now), listMark(owed));
  const changed = fakeGitHub({ "o/app": { files: fewer, issues: [edited] } });
  const after = await run(changed, { previous: publicView(second.report) });
  assert.deepEqual(changed.writes.map(([method, path, body]) => [method, path, body.state]), [["PATCH", "repos/o/app/issues/3", "open"]]);
  assert.deepEqual(publicView(after.report).kept, { "o/app": { number: 3, list: listMark(now) } });
});

test("owed: a reopening that fails is tried again on the next run, and the record of what was last written does not move until it works", async () => {
  const owed = owedOf(files(bare));
  const repos = { "o/app": { files: bare, issues: [closedIssue(owed.slice(1), "a-person")] } };
  const previous = { kept: { "o/app": { number: 3, list: listMark(owed.slice(1)) } } };
  const failing = fakeGitHub(repos, { writeStatus: { "PATCH repos/o/app/issues/3": 502 } });
  const first = await run(failing, { previous });
  assert.deepEqual(first.report.repos[0].issue, { state: "failed", status: 502, action: "reopen", number: 3, url: "https://github.test/3" });
  const view = publicView(first.report);
  assert.deepEqual(view.kept, previous.kept);
  assert.deepEqual(incompleteOf(view), ["o/app: its issue https://github.test/3 could not be reopened (502)"]);
  const working = fakeGitHub(repos);
  const second = await run(working, { previous: view });
  assert.equal(second.report.repos[0].issue.state, "reopened");
  assert.deepEqual(working.writes.map(([method, path]) => `${method} ${path}`), ["PATCH repos/o/app/issues/3"]);
  assert.deepEqual(publicView(second.report).kept, { "o/app": { number: 3, list: listMark(owed) } });
  // A repository this run could not read keeps its record too, and one the list no longer names loses it.
  const unread = await run(fakeGitHub(repos, { tarballStatus: { "o/app": 500 } }), { previous });
  assert.deepEqual(publicView(unread.report).kept, previous.kept);
  assert.deepEqual(publicView((await run(fakeGitHub(repos), { previous, issuesIn: [] })).report).kept, {});
});

test("owed: when an issue is closed and only the comment saying why fails, the report says the comment failed, not the close", async () => {
  const open = { number: 3, title: TITLE, html_url: "https://github.test/3", body: "old" };
  const { code, errors, summary, view } = await verdictOf({ "o/done": { files: walked, issues: [open] } }, { writeStatus: { "POST repos/o/done/issues/3/comments": 500 } });
  assert.equal(code, 1);
  assert.deepEqual(view.repos[0].issue, { state: "closed", number: 3, url: "https://github.test/3", comment: "failed", status: 500 });
  assert.deepEqual(errors, ["::error::o/done: its issue https://github.test/3 was closed, and the comment saying why could not be posted (500); no run tries that comment again"]);
  assert.match(summary, /- o\/done: its issue https:\/\/github\.test\/3 was closed, and the comment saying why could not be posted \(500\)/);
  assert.doesNotMatch(summary, /could not be closed/);
});

test("owed: a repository that owes nothing gets no issue, and neither does any repository on a dry run", async () => {
  const github = fakeGitHub({ "o/fine": { files: walked }, "o/old": { files: bare, archived: true } });
  const { report, lines } = await run(github);
  assert.deepEqual(github.writes, []);
  assert.deepEqual(report.repos.map((repo) => [repo.repo, repo.issue.state]), [["o/fine", "none"]]);
  assert.deepEqual(lines, ["o/fine: nothing owed; issue none"]);

  const dry = fakeGitHub({ "o/app": { files: bare } });
  const second = await run(dry, { dryRun: true });
  assert.deepEqual(dry.writes, []);
  assert.equal(second.report.repos[0].issue.state, "would-open");
  assert.equal(second.report.repos[0].owed.length, 2);
  assert.deepEqual((await run(dry, { only: ["o/other"] })).report.repos, []);
});

test("owed: where the app may not write issues the repository is still read, and the report says the issue was denied", async () => {
  for (const [options, at] of [[{ issuesStatus: { "o/app": 403 } }, "list"], [{ issuesStatus: { "o/app": 410 } }, "list"]]) {
    const { report } = await run(fakeGitHub({ "o/app": { files: bare } }, options));
    assert.deepEqual(report.repos[0].issue, { state: "denied", status: options.issuesStatus["o/app"], action: "read" }, at);
    assert.equal(report.repos[0].owed.length, 2);
  }
  const refusing = fakeGitHub({ "o/app": {} });
  const gh = refusing.make();
  gh.post = async () => {
    throw Object.assign(new Error("Resource not accessible by integration"), { status: 403 });
  };
  assert.deepEqual(await keepIssue(gh, "o/app", owedOf(files(bare))), { state: "denied", status: 403, action: "open" });
  gh.post = async () => {
    throw Object.assign(new Error("boom"), { status: 500 });
  };
  await assert.rejects(keepIssue(gh, "o/app", owedOf(files(bare))), /boom/);
  gh.all = async () => {
    throw Object.assign(new Error("boom"), { status: 500 });
  };
  await assert.rejects(keepIssue(gh, "o/app", []), /boom/);
});

// A run with the invented repository beside public ones, after a run whose list carried its number.
async function hiddenRun(hidden) {
  const github = fakeGitHub({ [SECRET]: { files: bare, id: SECRET_ID, ...hidden }, "o/app": { files: bare, id: 1 }, "o/broken": { files: bare, id: 2 } }, { tarballStatus: { "o/broken": 404 } });
  const { report, lines } = await run(github, { previous: { skipped: [{ id: SECRET_ID, runs: 4 }], kept: { [SECRET]: { number: SECRET_ID, list: "0" } } } });
  const view = publicView(report);
  const out = [lines.join("\n"), JSON.stringify(report), JSON.stringify(view), summaryOf(view)].join("\n");
  for (const secret of ["hidden-owner", "secret-app", String(SECRET_ID)]) assert.equal(out.includes(secret), false, secret);
  assert.deepEqual(github.paths.filter((path) => path.includes("hidden-owner")), []);
  assert.deepEqual(lines, ["o/broken: could not be read (404)", "o/app: 1 no iPhone Duo layout, 1 no walked evidence; issue opened https://github.test/repos/o/app/issues/7"]);
  assert.deepEqual({ ...view, repos: view.repos.map((repo) => repo.repo) }, { schema: 3, generatedAt: "2026-12-22T20:00:00.000Z", installations: 1, installationsUnread: 0, notUsingOuroUi: 0, held: 0, unseen: [], kept: { "o/app": { number: 7, list: listMark(owedOf(files(bare))) } }, skipped: [{ id: 2, runs: 1 }], repos: ["o/app", "o/broken"] });
  assert.deepEqual(github.writes.map(([method, path]) => `${method} ${path}`), ["POST repos/o/app/issues"]);
  assert.match(out, /2 public repositories use Ouro UI and were read\. 1 owe something\./);
}
test("owed: a repository that is not public, whose read would fail, is never asked about, and its name and number reach no log line, no published list and no summary", () => hiddenRun({ private: true, treeStatus: 500 }));
test("owed: a repository that is not public, whose read would never answer, is never asked about, and its name and number reach no log line, no published list and no summary", () => hiddenRun({ private: true, slow: true }));
test("owed: a repository GitHub gives no visibility for is never asked about, and its name and number reach no log line, no published list and no summary", () => hiddenRun({ unsaid: true }));

test("owed: the summary counts the repositories whose issue was denied, and a quiet run says only the counts", async () => {
  const { report } = await run(fakeGitHub({ "o/tool": { files: bare }, "o/app": { files: bare } }, { issuesStatus: { "o/tool": 403, "o/app": 403 } }));
  const text = summaryOf(publicView(report));
  assert.match(text, /could not write an issue in 2 repositories/);
  assert.match(text, /\| o\/app \| 1 \| 0 \| 1 \| denied \|/);
  assert.equal(lineOf(report.repos.find((repo) => repo.repo === "o/app")), "o/app: 1 no iPhone Duo layout, 1 no walked evidence; issue denied (403)");
  const quiet = summaryOf(publicView((await run(fakeGitHub({ "o/fine": { files: walked } }))).report));
  assert.doesNotMatch(quiet, /\| Repository|could not/);
});

test("owed: an installation that cannot be read is counted without a name, and the others still run", async () => {
  for (const installationStatus of [500, "token"]) {
    const { report, lines } = await run(fakeGitHub({ "o/app": { files: bare } }, { installationStatus }));
    assert.equal(lines.length, 1);
    assert.match(lines[0], /^an installation could not be read: (500|error)$/);
    assert.deepEqual(report.repos, []);
    assert.match(summaryOf(publicView(report)), /1 of the app's installations could not be read/);
  }
});

test("owed: the command writes the public view and the step summary, exits 0 once the report is written, and refuses without the app's key or with an unknown argument", async () => {
  const dir = scratchDir("owed-");
  try {
    const env = { OURO_CURRENT_APP_ID: "1", OURO_CURRENT_PRIVATE_KEY: privateKey, GITHUB_STEP_SUMMARY: join(dir, "summary.md") };
    const github = fakeGitHub({ "o/app": { files: bare }, "o/broken": { files: bare } }, { tarballStatus: { "o/broken": 500 } });
    assert.equal(await main(["--out", join(dir, "deep", "owed.json"), "--dry-run", "--only", "o/app,o/broken"], env, { makeGitHub: github.make, log: () => {} }), 0);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, "deep", "owed.json"), "utf8")).repos.map((repo) => [repo.repo, repo.state, repo.owed.length]), [["o/app", "read", 2], ["o/broken", "failed", 0]]);
    assert.match(readFileSync(env.GITHUB_STEP_SUMMARY, "utf8"), /What each repository still owes/);
    assert.equal(await main(["--dry-run"], { OURO_CURRENT_APP_ID: "1", OURO_CURRENT_PRIVATE_KEY: privateKey }, { makeGitHub: github.make, log: () => {} }), 0);
    await assert.rejects(main(["--dry-run"], {}, { makeGitHub: github.make }), /OURO_CURRENT_APP_ID/);
    await assert.rejects(main(["--nope"], env, { makeGitHub: github.make }), /unknown argument --nope/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("owed: a repository the app can see that does not use Ouro UI gets no issue and no line, and neither does a fork, an archived one or an empty one", async () => {
  const github = fakeGitHub({
    "o/plain": { files: bare, plain: true },
    "o/fork": { files: bare, fork: true },
    "o/old": { files: bare, archived: true },
    "o/empty": { empty: true },
    "o/app": { files: bare },
  });
  const { report, lines } = await run(github);
  assert.deepEqual(github.writes.map(([method, path]) => `${method} ${path}`), ["POST repos/o/app/issues"]);
  assert.deepEqual(report.repos.map((repo) => repo.repo), ["o/app"]);
  assert.equal(report.notUsingOuroUi, 2);
  assert.deepEqual(lines.map((line) => line.split(":")[0]), ["o/app"]);
  // A fork and an archived repository are not even read.
  assert.deepEqual(github.asked, ["o/plain", "o/empty", "o/app"]);
  assert.match(summaryOf(publicView(report)), /2 more do not use Ouro UI and were left alone/);
});

test("owed: using Ouro UI means a pin of another repository's release, so a pin file that does not parse, a workflow with no pin and Ouro UI's own pin of itself do not count", async () => {
  const gh = (files) => ({
    get: async (path) => (path.includes("/git/trees/") ? { tree: Object.keys(files).map((file) => ({ type: "blob", path: file, sha: file })) } : { content: Buffer.from(files[/blobs\/(.+)$/.exec(path)[1]]).toString("base64") }),
  });
  const item = (full_name) => ({ full_name, default_branch: "main" });
  assert.equal(await usesOuroUi(gh({ [PIN]: PIN_TEXT }), item("o/app")), true);
  assert.equal(await usesOuroUi(gh({ [PIN]: "{ not json", ".github/workflows/ci.yml": "jobs: {}\n", "README.md": "hi" }), item("o/app")), false);
  assert.equal(await usesOuroUi(gh({ [PIN]: PIN_TEXT }), item("ourostack/ouro-ui")), false);
  const refused = { get: async () => { throw Object.assign(new Error("boom"), { status: 500 }); } };
  await assert.rejects(usesOuroUi(refused, item("o/app")), /boom/);
});

test("owed: a run that would open more new issues than the limit opens none, names them in the summary, counts a reopening with them, and still edits and closes", async () => {
  const stale = { number: 3, title: TITLE, body: "old", html_url: "https://github.test/o/known/issues/3" };
  const done = { number: 4, title: TITLE, body: "old", html_url: "https://github.test/o/done/issues/4" };
  const many = Object.fromEntries(Array.from({ length: MAX_NEW }, (_, index) => [`o/app${index}`, { files: bare }]));
  const github = fakeGitHub({ ...many, "o/more": { files: bare }, "o/known": { files: bare, issues: [stale] }, "o/done": { files: walked, issues: [done] } });
  const { report, lines } = await run(github);
  assert.deepEqual(github.writes.map(([method, path]) => `${method} ${path}`), ["PATCH repos/o/known/issues/3", "PATCH repos/o/done/issues/4", "POST repos/o/done/issues/4/comments"]);
  assert.equal(report.held, MAX_NEW + 1);
  assert.ok(lines.includes("o/app0: 1 no iPhone Duo layout, 1 no walked evidence; issue held"));
  const summary = summaryOf(publicView(report));
  assert.match(summary, /\*\*No new issue was opened\.\*\* This run would have opened 4, over the limit of 3 a run.*: o\/app0, o\/app1, o\/app2, o\/more\./);

  // A reopening counts toward the limit like a new issue, and is held with them.
  const reopening = fakeGitHub({ ...many, "o/back": { files: bare, issues: [closedIssue(owedOf(files(bare)), BOT)] } });
  const over = await run(reopening);
  assert.equal(over.report.held, MAX_NEW + 1);
  assert.deepEqual(reopening.writes, []);
  assert.equal(over.report.repos.find((repo) => repo.repo === "o/back").issue.state, "held");

  // At the limit, each is opened.
  const few = fakeGitHub(many);
  assert.equal((await run(few)).report.held, 0);
  assert.equal(few.writes.length, MAX_NEW);
});

test("owed: a repository that takes too long or cannot be read is skipped and counted, the run goes on, and the next run reads it first", async () => {
  const repos = { "o/app": { files: bare, id: 1 }, "o/slow": { files: bare, slow: true, id: 2 }, "o/broken": { files: bare, treeStatus: 502, id: 3 } };
  const first = await run(fakeGitHub(repos), { limitMs: 20 });
  assert.deepEqual(first.report.repos.map((repo) => [repo.repo, repo.state, repo.status ?? null]), [["o/slow", "failed", "timeout"], ["o/broken", "failed", 502], ["o/app", "read", null]]);
  const view = publicView(first.report);
  assert.deepEqual(view.skipped, [{ id: 2, runs: 1 }, { id: 3, runs: 1 }]);
  assert.match(summaryOf(view), /2 repositories were skipped: they could not be read, or took too long\. The next run reads them first\.\n/);

  const github = fakeGitHub(repos);
  const second = await run(github, { limitMs: 20, previous: view });
  assert.deepEqual(github.asked, ["o/slow", "o/broken", "o/app"]);
  const again = publicView(second.report);
  assert.deepEqual(again.skipped, [{ id: 2, runs: 2 }, { id: 3, runs: 2 }]);
  assert.match(summaryOf(again), /The next run reads them first\. 2 of them were skipped on the run before too\./);
});

test("owed: an issue that cannot be written is recorded for its repository, and the others are still written", async () => {
  const github = fakeGitHub({ "o/app": { files: bare }, "o/other": { files: bare } });
  const make = github.make;
  github.make = () => {
    const gh = make();
    const post = gh.post;
    gh.post = async (path, body) => {
      if (path === "repos/o/app/issues") throw Object.assign(new Error("boom"), { status: 500 });
      return post(path, body);
    };
    return gh;
  };
  const { report } = await run(github);
  assert.deepEqual(report.repos.map((repo) => [repo.repo, repo.issue.state]), [["o/app", "failed"], ["o/other", "opened"]]);
});

test("owed: a name from a repository's files mentions nobody and links no issue, and its words stay as they were", () => {
  const text = "&#x40;someone and &commat;someone & co. Invite @octocat or @org/team to o/app#1, #2 and GH-3 `to`@x`ol` https://github.com/o/app/issues/4 <!-- x -->\n- [ ] more";
  const line = issueBody([{ rule: "no-walk", element: text, detail: text }]).split("\n").filter((row) => row.startsWith("- [ ]"));
  assert.equal(line.length, 1);
  assert.doesNotMatch(line[0], /@\w|#\d|GH-\d|:\/\/|<!|&#?\w+;/);
  assert.equal(line[0].replaceAll("\u200b", ""), `- [ ] ${`${text}: ${text}`.replace("\n", " ").replace("\n", " ")}`);
});

test("owed: an issue is kept only in the repositories the list names, the others that use Ouro UI are reported in the summary, and a skipped one is not read", async () => {
  const github = fakeGitHub({ "o/app": { files: bare }, "o/tool": { files: bare }, "o/fixture": { files: bare } });
  const { report } = await run(github, { issuesIn: ["o/app"], skip: ["o/fixture"] });
  assert.deepEqual(github.writes.map(([method, path]) => `${method} ${path}`), ["POST repos/o/app/issues"]);
  assert.deepEqual(report.repos.map((repo) => [repo.repo, repo.issue.state]), [["o/app", "opened"], ["o/tool", "report-only"]]);
  assert.deepEqual(github.asked, ["o/app", "o/tool"]);
  const summary = summaryOf(publicView(report));
  assert.match(summary, /\| o\/tool \| 1 \| 0 \| 1 \| report-only \|/);
  assert.match(summary, /1 of them are reported here only/);
});

test("owed: a repository that keeps its own issue is read and never written to, its issue there is not looked up, and it is missed like a listed one when it is not read", async () => {
  const github = fakeGitHub({ "o/app": { files: bare, issues: [{ number: 3, title: TITLE, body: "old" }] } });
  const { report } = await run(github, { issuesIn: [], own: ["o/app", "o/gone"] });
  const view = publicView(report);
  assert.deepEqual([github.writes, github.listedBy], [[], []]);
  assert.deepEqual(view.repos.map((repo) => [repo.repo, repo.owed.length, repo.issue]), [["o/app", 2, { state: "keeps-its-own" }]]);
  assert.deepEqual(view.unseen, ["o/gone"]);
  assert.match(summaryOf(view), /1 of them keep their own issue from this list/);
});

test("owed: the workflow's list names the app repositories where an issue is kept and the fixtures it skips, and the command reads it", async () => {
  const list = JSON.parse(readFileSync(new URL("../../.github/owed-issues.json", import.meta.url), "utf8"));
  assert.deepEqual(list.issues, ["ourostack/drift-remote", "ourostack/housesitter"]);
  assert.deepEqual(list.own, ["ourostack/poopalz", "ourostack/anyhoo", "spoonjoy/spoonjoy-apple", "spoonjoy/spoonjoy-v2"]);
  assert.deepEqual(list.skip, ["ourostack/ouro-current-fixture-android", "ourostack/ouro-current-fixture-windows"]);
  const dir = scratchDir("owed-list-");
  const config = join(dir, "list.json");
  writeFileSync(config, JSON.stringify({ issues: ["o/app"], skip: ["o/tool"] }));
  const github = fakeGitHub({ "o/app": { files: bare }, "o/tool": { files: bare }, "o/site": { files: bare } });
  const lines = [];
  assert.equal(await main(["--config", config, "--no-previous"], { OURO_CURRENT_APP_ID: "1", OURO_CURRENT_PRIVATE_KEY: privateKey, OWED_READ_TOKEN: READ }, { makeGitHub: github.make, log: (line) => lines.push(line) }), 0);
  assert.deepEqual(lines.map((line) => line.replace(/ https.*/, "").split("; ")[1]), ["issue opened", "issue report-only"]);
  rmSync(dir, { recursive: true, force: true });
});

const KEYS = { OURO_CURRENT_APP_ID: "1", OURO_CURRENT_PRIVATE_KEY: privateKey, OWED_READ_TOKEN: READ };

test("owed: a list that is missing, is not JSON, has no issues, is no list, or has an entry that is not owner/name makes no request, writes nothing and fails, and so does a writing run with no list", async () => {
  const dir = scratchDir("owed-bad-list-");
  const cases = [
    [null, /the file is missing, so no issue is written/],
    ["{ issues: [", /it is not JSON/],
    ["[]", /it is not an object/],
    ['{"skip":[]}', /`issues` is not a list/],
    ['{"issues":"o/app"}', /`issues` is not a list/],
    ['{"issues":["o/app","app"]}', /`issues` has "app", which is not owner\/name/],
    ['{"issues":["o/app",7]}', /`issues` has 7, which is not owner\/name/],
    ['{"issues":["o/app"],"skip":"o/tool"}', /`skip` is not a list/],
    ['{"issues":["o/app"],"skip":["o/a/b"]}', /`skip` has "o\/a\/b"/],
    ['{"issues":["o/app"],"skip":["o/app"]}', /o\/app is in both `issues` and `skip`/],
    ['{"issues":["o/app"],"own":["o/app"]}', /o\/app is in both `issues` and `own`/],
    ['{"issues":[],"own":["o/app"],"skip":["o/app"]}', /o\/app is in both `own` and `skip`/],
    ['{"issues":["o/app"],"known":[3]}', /`known` is not an object/],
    ['{"issues":["o/app"],"known":{"o/tool":3}}', /`known` names "o\/tool", which is not in `issues`/],
    ['{"issues":["o/app"],"known":{"o/app":"3"}}', /`known` has "3" for o\/app, which is not an issue number/],
    ['{"issues":["o/app"],"known":{"o/app":0}}', /`known` has 0 for o\/app/],
  ];
  try {
    for (const [text, message] of cases) {
      const config = join(dir, "list.json");
      rmSync(config, { force: true });
      if (text !== null) writeFileSync(config, text);
      for (const more of [[], ["--dry-run"]]) {
        const github = fakeGitHub({ "o/app": { files: bare } });
        await assert.rejects(main(["--config", config, "--no-previous", "--out", join(dir, "owed.json"), ...more], KEYS, { makeGitHub: github.make, log: () => {} }), message);
        assert.deepEqual([github.paths, github.writes, existsSync(join(dir, "owed.json"))], [[], [], false], String(text));
      }
    }
    // With no list at all, a writing run stops before any request, and a run given none writes nowhere.
    const github = fakeGitHub({ "o/app": { files: bare } });
    await assert.rejects(main([], KEYS, { makeGitHub: github.make, log: () => {} }), /give --config/);
    assert.deepEqual(github.paths, []);
    const { report } = await run(github, { issuesIn: undefined });
    assert.deepEqual([github.writes, report.repos.map((repo) => repo.issue.state)], [[], ["report-only"]]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// One writing run of the command over a list of every repository given, then the verdict on the report it wrote.
async function verdictOf(repos, options = {}, { names = Object.keys(repos) } = {}) {
  const dir = scratchDir("owed-verdict-");
  try {
    const github = fakeGitHub(repos, options);
    const [config, out, summary] = ["list.json", "owed.json", "summary.md"].map((name) => join(dir, name));
    writeFileSync(config, JSON.stringify({ issues: names }));
    assert.equal(await main(["--config", config, "--no-previous", "--out", out], { ...KEYS, GITHUB_STEP_SUMMARY: summary }, { makeGitHub: github.make, log: () => {}, limitMs: 20 }), 0);
    const errors = [];
    const code = await main(["--verdict", out], {}, { log: (line) => errors.push(line) });
    return { code, errors, summary: readFileSync(summary, "utf8"), view: JSON.parse(readFileSync(out, "utf8")), writes: github.writes };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("owed: a run that could not do all of its work still writes its report and summary, and then the verdict fails, naming an unread installation, a failed read, a slow read, an issue action that failed or was denied, an issue held by the limit, and a listed repository that was not read", async () => {
  const owed = owedOf(files(bare));
  const open = { number: 3, title: TITLE, html_url: "https://github.test/3", body: "old" };
  const many = Object.fromEntries(Array.from({ length: MAX_NEW + 1 }, (_, index) => [`o/app${index}`, { files: bare }]));
  const cases = [
    [{ "o/app": { files: bare } }, { installationStatus: 500 }, ["1 of the app's installations could not be read, so their repositories are missing", /o\/app: `\.github\/owed-issues\.json` names it, and it was not read/]],
    [{ "o/app": { files: bare } }, { tarballStatus: { "o/app": 502 } }, ["o/app: could not be read (502)"]],
    [{ "o/app": { files: bare, slow: true } }, {}, ["o/app: could not be read (timeout)"]],
    [{ "o/app": { files: bare } }, { writeStatus: { "POST repos/o/app/issues": 500 } }, ["o/app: its issue could not be opened (500)"]],
    [{ "o/app": { files: bare } }, { writeStatus: { "POST repos/o/app/issues": 403 } }, ["o/app: its issue could not be opened (403)"]],
    [{ "o/app": { files: bare, issues: [open] } }, { writeStatus: { "PATCH repos/o/app/issues/3": 500 } }, ["o/app: its issue https://github.test/3 could not be updated (500)"]],
    [{ "o/app": { files: bare, issues: [closedIssue(owed, BOT)] } }, { writeStatus: { "PATCH repos/o/app/issues/3": 403 } }, ["o/app: its issue https://github.test/3 could not be reopened (403)"]],
    [{ "o/app": { files: bare } }, { issuesStatus: { "o/app": 403 } }, ["o/app: its issue could not be read (403)"]],
    [many, {}, Object.keys(many).map((name) => `${name}: its issue was not opened, held by the limit of ${MAX_NEW} a run`)],
    [{ "o/app": { files: bare }, "o/plain": { plain: true } }, {}, [/o\/plain: `\.github\/owed-issues\.json` names it, and it was not read \(the app cannot see it, it is not public, or it does not use Ouro UI\)/]],
  ];
  for (const [repos, options, gaps] of cases) {
    const { code, errors, summary, view } = await verdictOf(repos, options);
    const label = JSON.stringify([Object.keys(repos), options]);
    assert.equal(code, 1, label);
    assert.equal(errors.length, gaps.length, label);
    for (const [index, gap] of gaps.entries()) {
      if (gap instanceof RegExp) assert.match(errors[index], gap, label);
      else assert.equal(errors[index], `::error::${gap}`, label);
    }
    assert.equal(view.schema, 3, label);
    assert.match(summary, /\*\*This run is not complete, so its workflow run fails\.\*\* What it could not do:\n\n- /, label);
    for (const error of errors) assert.ok(summary.includes(`- ${error.slice("::error::".length)}`), label);
    assert.deepEqual(incompleteOf(view).map((gap) => `::error::${gap}`), errors, label);
  }
});

test("owed: a close that fails is in the summary with its repository and its issue, though that repository owes nothing", async () => {
  const open = { number: 3, title: TITLE, html_url: "https://github.test/3", body: "old" };
  const { code, summary, view } = await verdictOf({ "o/done": { files: walked, issues: [open] } }, { writeStatus: { "PATCH repos/o/done/issues/3": 500 } });
  assert.equal(code, 1);
  assert.deepEqual(view.repos.map((repo) => [repo.repo, repo.owed.length, repo.issue]), [["o/done", 0, { state: "failed", status: 500, action: "close", number: 3, url: "https://github.test/3" }]]);
  assert.match(summary, /- o\/done: its issue https:\/\/github\.test\/3 could not be closed \(500\)\n/);
});

test("owed: a run that did all of its work is complete whatever it found: findings, an issue a person closed, a repository reported only, and one that owes nothing", async () => {
  const owed = owedOf(files(bare));
  const repos = { "o/app": { files: bare }, "o/shut": { files: bare, issues: [closedIssue(owed, "a-person")] }, "o/tool": { files: bare }, "o/fine": { files: walked } };
  const { code, errors, summary, view, writes } = await verdictOf(repos, {}, { names: ["o/app", "o/shut", "o/fine"] });
  assert.deepEqual([code, errors], [0, []]);
  assert.deepEqual(view.repos.map((repo) => [repo.repo, repo.owed.length, repo.issue.state]), [["o/app", 2, "opened"], ["o/fine", 0, "none"], ["o/shut", 2, "closed-by-person"], ["o/tool", 2, "report-only"]]);
  assert.deepEqual(writes.map(([method, path]) => `${method} ${path}`), ["POST repos/o/app/issues"]);
  assert.doesNotMatch(summary, /not complete/);
  // A dry run over the limit is held too, so the run that would write is not a surprise.
  const many = Object.fromEntries(Array.from({ length: MAX_NEW + 1 }, (_, index) => [`o/app${index}`, { files: bare }]));
  const dry = await run(fakeGitHub(many), { dryRun: true });
  assert.equal(incompleteOf(publicView(dry.report)).length, MAX_NEW + 1);
});

test("owed: issues are read with the workflow's token, because the app's own list leaves issues out: the app's token alone finds none, the run refuses to start without the workflow's token, and with it an existing issue is edited and none is opened", async () => {
  const owed = owedOf(files(bare));
  const open = { number: 3, title: TITLE, html_url: "https://github.test/3", body: issueBody(owed.slice(1)) };
  const repos = { "o/app": { files: bare, issues: [open] }, "o/site": { files: bare } };
  // The workflow gives the sweep its own token, with leave to read issues.
  const workflow = readFileSync(new URL("../../.github/workflows/owed-sweep.yml", import.meta.url), "utf8");
  assert.match(workflow, /\n {4}permissions:\n {6}contents: write[^\n]*\n {6}issues: read[^\n]*\n {4}steps:/);
  assert.match(workflow, /\n {10}OWED_READ_TOKEN: \$\{\{ github\.token \}\}\n/);
  // What the app sees: a list with no issue in it, and no error.
  const blind = fakeGitHub(repos);
  assert.deepEqual(await findIssue(blind.make({ token: "t" }), "o/app"), { issue: null });
  assert.equal((await findIssue(blind.make({ token: READ }), "o/app")).issue.number, 3);
  // So a run with issues to keep does not start on the app's token alone, and asks GitHub nothing.
  const refused = fakeGitHub(repos);
  await assert.rejects(run(refused, { readToken: null }), /give readToken \(the workflow's own token, with issues: read\)/);
  assert.deepEqual([refused.paths, refused.writes], [[], []]);
  const dir = scratchDir("owed-read-token-");
  try {
    const config = join(dir, "list.json");
    writeFileSync(config, JSON.stringify({ issues: ["o/app"] }));
    for (const more of [[], ["--dry-run"]]) await assert.rejects(main(["--config", config, "--no-previous", ...more], { ...KEYS, OWED_READ_TOKEN: "" }, { makeGitHub: refused.make, log: () => {} }), /set OWED_READ_TOKEN/);
    assert.deepEqual([refused.paths, refused.writes], [[], []]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  // With it, every list of issues is asked with the workflow's token, only in a listed repository, and the issue is edited.
  const github = fakeGitHub(repos);
  const { report } = await run(github, { issuesIn: ["o/app"] });
  assert.deepEqual(github.listedBy, [READ]);
  assert.deepEqual(github.paths.filter((path) => /\/issues\?/.test(path)), [`repos/o/app/issues?state=all&creator=${encodeURIComponent(BOT)}`]);
  assert.deepEqual(github.writes.map(([method, path]) => `${method} ${path}`), ["PATCH repos/o/app/issues/3"]);
  assert.deepEqual(report.repos.map((repo) => repo.issue.state), ["updated", "report-only"]);
  assert.deepEqual(report.kept, { "o/app": { number: 3, list: listMark(owed) } });
});

test("owed: when the record or the list's known number names an issue and the lookup does not find it, nothing is written in that repository, no other issue is opened, the record is kept, it does not count toward the limit, and the run is not complete", async () => {
  const owed = owedOf(files(bare));
  const previous = { kept: { "o/app": { number: 3, list: listMark(owed) } } };
  // The lookup comes back empty, as the app's own did, while the record names #3.
  for (const dryRun of [false, true]) {
    const github = fakeGitHub({ "o/app": { files: bare } });
    const { report, lines } = await run(github, { previous, dryRun });
    assert.deepEqual(github.writes, []);
    assert.deepEqual(report.repos.map((repo) => repo.issue), [{ state: "missing", number: 3 }]);
    assert.deepEqual(report.kept, previous.kept);
    assert.equal(report.held, 0);
    assert.match(lines[0], /issue missing/);
    const view = publicView(report);
    assert.deepEqual(incompleteOf(view), ["o/app: issue #3 is on record as its issue, and the lookup did not find it, so nothing was written there and no other issue was opened"]);
    assert.match(summaryOf(view), /\*\*This run is not complete, so its workflow run fails\.\*\*[\s\S]*- o\/app: issue #3 is on record/);
  }
  // With no record yet, the number the list gives is the one looked for: missing stops the write, found is edited and recorded.
  const unseen = fakeGitHub({ "o/app": { files: bare } });
  const first = await run(unseen, { known: { "o/app": 3 } });
  assert.deepEqual([unseen.writes, first.report.repos[0].issue, first.report.kept], [[], { state: "missing", number: 3 }, {}]);
  const open = { number: 3, title: "A person's title", html_url: "https://github.test/3", body: "A person rewrote this." };
  const other = { number: 9, title: TITLE, html_url: "https://github.test/9", body: issueBody(owed) };
  const seeded = fakeGitHub({ "o/app": { files: bare, issues: [other, open] } });
  const second = await run(seeded, { known: { "o/app": 3 } });
  assert.deepEqual(seeded.writes.map(([method, path]) => `${method} ${path}`), ["PATCH repos/o/app/issues/3"]);
  assert.deepEqual(second.report.kept, { "o/app": { number: 3, list: listMark(owed) } });
  // The record, once there is one, is what counts: the list's number is only for the run before it.
  const moved = await run(fakeGitHub({ "o/app": { files: bare, issues: [other, open] } }), { known: { "o/app": 3 }, previous: { kept: { "o/app": { number: 9, list: listMark(owed) } } } });
  assert.deepEqual(moved.report.repos[0].issue, { state: "unchanged", number: 9, url: "https://github.test/9" });
  // Several missing at once open nothing and hold nothing else: a repository with no number on record still gets its issue.
  const many = fakeGitHub({ "o/a": { files: bare }, "o/b": { files: bare }, "o/c": { files: bare }, "o/d": { files: bare } });
  const all = await run(many, { known: { "o/a": 1, "o/b": 2, "o/c": 3 } });
  assert.deepEqual(all.report.repos.map((repo) => repo.issue.state), ["missing", "missing", "missing", "opened"]);
  assert.deepEqual(many.writes.map(([method, path]) => `${method} ${path}`), ["POST repos/o/d/issues"]);
});

// A step's script from the workflow, by the step's name: the lines under its `run: |`.
const stepScript = (name) => {
  const text = readFileSync(new URL("../../.github/workflows/owed-sweep.yml", import.meta.url), "utf8");
  const step = text.slice(text.indexOf(`      - name: ${name}\n`)).split(/\n {6}- /)[0];
  assert.doesNotMatch(step, /continue-on-error/);
  return step.slice(step.indexOf("        run: |\n") + "        run: |\n".length).replace(/^ {10}/gm, "");
};
// Runs a step's script with stand-ins for the commands it calls, each recording that it was called.
const runStep = (script, commands, env = {}, files = {}) => {
  const dir = scratchDir("owed-step-");
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  for (const [name, body] of Object.entries(commands)) writeFileSync(join(dir, name), `#!/bin/sh\necho ${name} >> "${dir}/called"\n${body}\n`, { mode: 0o755 });
  const result = spawnSync("bash", ["-c", script], { env: { PATH: `${dir}:${process.env.PATH}`, RUNNER_TEMP: dir, GITHUB_OUTPUT: join(dir, "outputs"), REPO: "o/r", ...env }, encoding: "utf8" });
  const outputs = existsSync(join(dir, "outputs")) ? readFileSync(join(dir, "outputs"), "utf8") : "";
  const called = existsSync(join(dir, "called")) ? readFileSync(join(dir, "called"), "utf8").trim().split("\n") : [];
  rmSync(dir, { recursive: true, force: true });
  return { status: result.status, output: result.stdout + result.stderr, called, outputs };
};

test("owed: the workflow fails its run, before the list is published, when the sweep command fails", () => {
  const sweepStep = stepScript("Read what each repository owes");
  assert.equal(runStep(sweepStep, { node: "exit 1" }, { DRY_RUN: "true", WRITE: "", BEFORE: "no" }).status, 1);
  const fine = runStep(sweepStep, { node: 'echo "$@"' }, { DRY_RUN: "false", WRITE: "", BEFORE: "no" });
  assert.equal(fine.status, 0);
  assert.match(fine.output, /Reading only: no issue is written\.\n.* --dry-run\n$/);
  assert.doesNotMatch(runStep(sweepStep, { node: 'echo "$@"' }, { DRY_RUN: "false", WRITE: "true", BEFORE: "no" }).output, /--dry-run/);
});

test("owed: the workflow goes on from a 404 for the last run's list, saying that none is published, and stops before the sweep on any other failure, an empty answer, or a step that did not say which", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/owed-sweep.yml", import.meta.url), "utf8");
  assert.ok(workflow.indexOf("      - name: Fetch the last run's list\n        ") < workflow.indexOf("      - name: Read what each repository owes\n"));
  assert.match(workflow, /\n {8}id: before\n/);
  assert.match(workflow, /\n {10}BEFORE: \$\{\{ steps\.before\.outputs\.found \}\}\n/);
  const fetch = stepScript("Fetch the last run's list");
  const sweepStep = stepScript("Read what each repository owes");
  const write = { DRY_RUN: "false", WRITE: "true" };
  const missing = runStep(fetch, { gh: 'echo "{\\"message\\":\\"Not Found\\"}"; echo "gh: Not Found (HTTP 404)" >&2; exit 1' });
  assert.deepEqual([missing.status, missing.outputs, missing.called], [0, "found=no\n", ["gh"]]);
  const none = runStep(sweepStep, { node: 'echo "$@"' }, { ...write, BEFORE: "no" });
  assert.equal(none.status, 0);
  assert.match(none.output, / --no-previous /);
  assert.doesNotMatch(none.output, /--previous \S|--dry-run/);
  const found = runStep(fetch, { gh: 'echo "{\\"schema\\":3}"' });
  assert.deepEqual([found.status, found.outputs], [0, "found=yes\n"]);
  assert.match(runStep(sweepStep, { node: 'echo "$@"' }, { ...write, BEFORE: "yes" }).output, / --previous \S+\/owed-before\.json --config /);
  // Anything but a 404 says nothing to the next step, which then never starts the sweep.
  for (const gh of ['echo "gh: Server Error (HTTP 500)" >&2; exit 1', 'echo "gh: Forbidden (HTTP 403)" >&2; exit 1', "exit 1", "exit 0"]) {
    const failed = runStep(fetch, { gh });
    assert.deepEqual([failed.status, failed.outputs], [1, ""], gh);
    assert.match(failed.output, /::error::The last run's list (could not be fetched|came back empty), so the sweep does not run\./, gh);
  }
  for (const BEFORE of ["", "maybe"]) {
    const unsaid = runStep(sweepStep, { node: 'echo "$@"' }, { ...write, BEFORE });
    assert.deepEqual([unsaid.status, unsaid.called], [1, []], BEFORE);
    assert.match(unsaid.output, /::error::The step before did not say whether a list is published/);
  }
});

test("owed: a last report that is missing, is not JSON, is no object, or has a kept or skipped of another shape makes no request and fails, and so does a writing run that names neither a report nor none, while a report from before kept was recorded is read", async () => {
  const dir = scratchDir("owed-previous-");
  const [config, before, out] = ["list.json", "before.json", "owed.json"].map((name) => join(dir, name));
  writeFileSync(config, JSON.stringify({ issues: ["o/app"] }));
  const cases = [
    [null, /the last run's report is missing, so the sweep does not run/],
    ["", /the last run's report is not JSON/],
    ['{"message":"Server Error"', /the last run's report is not JSON/],
    ["[]", /the last run's report is not an object/],
    ["null", /the last run's report is not an object/],
    ['{"kept":[]}', /its `kept` is not an object/],
    ['{"kept":"o/app"}', /its `kept` is not an object/],
    ['{"kept":{"o/app":3}}', /its `kept` entry for "o\/app" is not an issue number and the list written there/],
    ['{"kept":{"o/app":{"number":"3","list":"0"}}}', /its `kept` entry for "o\/app"/],
    ['{"kept":{"o/app":{"number":3}}}', /its `kept` entry for "o\/app"/],
    ['{"kept":{"app":{"number":3,"list":"0"}}}', /its `kept` entry for "app"/],
    ['{"skipped":{}}', /its `skipped` is not a list of repository ids and run counts/],
    ['{"skipped":[{"id":"7","runs":1}]}', /its `skipped` is not a list/],
  ];
  try {
    for (const [text, message] of cases) {
      rmSync(before, { force: true });
      if (text !== null) writeFileSync(before, text);
      for (const more of [[], ["--dry-run"]]) {
        const github = fakeGitHub({ "o/app": { files: bare } });
        await assert.rejects(main(["--config", config, "--previous", before, "--out", out, ...more], KEYS, { makeGitHub: github.make, log: () => {} }), message);
        assert.deepEqual([github.paths, github.writes, existsSync(out)], [[], [], false], String(text));
      }
    }
    // A writing run says which it has: a report, or none yet. A dry run may go on without saying.
    const quiet = { log: () => {} };
    const unsaid = fakeGitHub({ "o/app": { files: bare } });
    await assert.rejects(main(["--config", config], KEYS, { makeGitHub: unsaid.make, ...quiet }), /give --previous <the last run's report>, or --no-previous when none is published yet/);
    await assert.rejects(main(["--config", config, "--previous", before, "--no-previous"], KEYS, { makeGitHub: unsaid.make, ...quiet }), /not both/);
    assert.deepEqual([unsaid.paths, unsaid.writes], [[], []]);
    assert.equal(await main(["--config", config, "--dry-run"], KEYS, { makeGitHub: unsaid.make, ...quiet }), 0);
    assert.deepEqual(unsaid.writes, []);
    // The report published before `kept` was recorded has none, and the run goes on from it.
    writeFileSync(before, JSON.stringify({ schema: 3, held: 0, skipped: [], repos: [{ repo: "o/app", state: "read", owed: [], issue: { state: "report-only" } }] }));
    const older = fakeGitHub({ "o/app": { files: bare } });
    assert.equal(await main(["--config", config, "--previous", before, "--out", out], KEYS, { makeGitHub: older.make, ...quiet }), 0);
    assert.deepEqual(older.writes.map(([method, path]) => `${method} ${path}`), ["POST repos/o/app/issues"]);
    // And the report this run wrote is one the next run reads.
    const next = fakeGitHub({ "o/app": { files: bare } });
    assert.equal(await main(["--config", config, "--previous", out, "--dry-run"], KEYS, { makeGitHub: next.make, ...quiet }), 0);
    assert.deepEqual(Object.keys(readPrevious(out).kept), ["o/app"]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("owed: the workflow publishes a new file only when the lookup of the published one is a 404, replaces it by its sha, and publishes nothing when the lookup fails another way or has no sha", () => {
  const publish = stepScript("Publish the public list");
  const gh = (lookup) => ({ gh: `case "$*" in *PUT*) echo "PUT $*" >&2 ;; *) ${lookup} ;; esac` });
  const report = { "owed.json": "{}\n" };
  const fresh = runStep(publish, gh('echo "gh: Not Found (HTTP 404)" >&2; exit 1'), {}, report);
  assert.deepEqual([fresh.status, fresh.called], [0, ["gh", "gh"]]);
  assert.match(fresh.output, /PUT api -X PUT repos\/o\/r\/contents\/owed\.json /);
  assert.doesNotMatch(fresh.output, /sha=/);
  const replaced = runStep(publish, gh("echo abc123"), {}, report);
  assert.equal(replaced.status, 0);
  assert.match(replaced.output, /PUT .* -f sha=abc123\n/);
  for (const lookup of ['echo "gh: Server Error (HTTP 500)" >&2; exit 1', "exit 1", "exit 0"]) {
    const failed = runStep(publish, gh(lookup), {}, report);
    assert.deepEqual([failed.status, failed.called], [1, ["gh"]], lookup);
    assert.match(failed.output, /::error::The published list (could not be looked up, so nothing is published|has no sha, so it is not replaced)\./, lookup);
    assert.doesNotMatch(failed.output, /PUT/, lookup);
  }
});

test("owed: the workflow's last step fails the run for work the sweep could not do, after the list is published, and no step is allowed to fail quietly", () => {
  const workflow = readFileSync(new URL("../../.github/workflows/owed-sweep.yml", import.meta.url), "utf8");
  const names = [...workflow.matchAll(/\n {6}- name: (.+)\n/g)].map((match) => match[1]);
  assert.deepEqual(names.slice(-3), ["Read what each repository owes", "Publish the public list", "Fail when the sweep could not do all of its work"]);
  const last = workflow.slice(workflow.indexOf("      - name: Fail when the sweep could not do all of its work\n"));
  assert.match(last, /\n {8}run: node scripts\/current\/owed\.mjs --verdict "\$RUNNER_TEMP\/owed\.json"\n$/);
  assert.doesNotMatch(workflow, /continue-on-error|\n {8}if:|\|\| true\n/);
});

test("owed: the workflow fails its run and publishes nothing when the sweep wrote no report, and it runs once a day and when dispatched, never for a push or a pull request", () => {
  const publish = stepScript("Publish the public list");
  const none = runStep(publish, { gh: "exit 0" });
  assert.equal(none.status, 1);
  assert.match(none.output, /::error::The sweep wrote no report/);
  assert.deepEqual(none.called, []);
  const workflow = readFileSync(new URL("../../.github/workflows/owed-sweep.yml", import.meta.url), "utf8");
  assert.match(workflow, /\non:\n {2}schedule:\n {4}- cron: "\d+ \d+ \* \* \*"\n {2}workflow_dispatch:\n/);
  assert.doesNotMatch(workflow, /\n {2}push:|\n {2}pull_request/);
});

