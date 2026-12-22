import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import { scratchDir } from "../scratch.mjs";
import { join } from "node:path";
import { test } from "node:test";
import { tarball } from "./fake-github.mjs";
import { TITLE, issueBody, keepIssue, lineOf, main, owedOf, publicView, summaryOf, sweep } from "./owed.mjs";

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

/** A GitHub in memory: repositories by name, each with its files and issues, and every write recorded. */
function fakeGitHub(repos, { issuesStatus = {}, tarballStatus = {}, installationStatus = null } = {}) {
  const writes = [];
  const fail = (status) => Object.assign(new Error(`refused ${status}`), { status });
  const api = {
    writes,
    make: () => ({
      async all(path) {
        if (path === "app/installations") return [{ id: 1, account: { login: "o" } }];
        if (path === "installation/repositories") {
          if (installationStatus) throw fail(installationStatus);
          return Object.entries(repos).map(([full_name, repo]) => ({ full_name, private: Boolean(repo.private), archived: Boolean(repo.archived), default_branch: "main" }));
        }
        const name = /^repos\/(.+)\/issues\?/.exec(path)[1];
        if (issuesStatus[name]) throw fail(issuesStatus[name]);
        return repos[name].issues ?? [];
      },
      async get(path) {
        const name = /^repos\/(.+)\/tarball\//.exec(path)[1];
        if (tarballStatus[name]) throw fail(tarballStatus[name]);
        return tarball(repos[name].files);
      },
      async post(path, body) {
        if (path.startsWith("app/installations/")) {
          if (installationStatus === "token") throw fail(500);
          return { token: "t" };
        }
        writes.push(["POST", path, body]);
        return { number: 7, html_url: `https://github.test/${path}/7` };
      },
      async patch(path, body) {
        writes.push(["PATCH", path, body]);
        return {};
      },
    }),
  };
  return api;
}

const run = (github, options = {}) => {
  const lines = [];
  return sweep({ appId: 1, privateKey, makeGitHub: github.make, log: (line) => lines.push(line), now: () => new Date("2026-12-22T20:00:00Z"), ...options }).then((report) => ({ report, lines }));
};

test("owed: an iPhone app with no fold layout and no walk owes both, and one with a fold layout, a Duo run and a walk owes nothing", () => {
  assert.deepEqual(owedOf(files(bare)).map((item) => item.rule), ["no-duo-layout", "no-walk"]);
  assert.deepEqual(owedOf(files(walked)), []);
});

test("owed: the issue lists each finding under its rule with the fix once, and names no commit", () => {
  const body = issueBody(owedOf(files(bare)));
  assert.match(body, /### No iPhone Duo layout\n\n- \[ \] iPhone app \(project\.yml\): /);
  assert.match(body, /### No walked evidence\n\n- \[ \] app \(project\.yml\): /);
  assert.equal(body.match(/Fix: /g).length, 2);
  assert.match(body, /apple\/start\/#iphone-duo/);
  assert.match(body, /#walked-evidence/);
  assert.equal(issueBody(owedOf(files(bare))), body);
  assert.doesNotMatch(issueBody([{ rule: "no-walk", element: "site (index.html)", detail: "no walk" }]), /No iPhone Duo layout/);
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
  assert.deepEqual(done.writes.map(([method, path]) => `${method} ${path}`), ["POST repos/o/app/issues/3/comments", "PATCH repos/o/app/issues/3"]);
  assert.deepEqual(done.writes[1][2], { state: "closed", state_reason: "completed" });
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
  assert.equal(second.report.repos[0].issue.state, "dry-run");
  assert.equal(second.report.repos[0].owed.length, 2);
  assert.deepEqual((await run(dry, { only: ["o/other"] })).report.repos, []);
});

test("owed: where the app may not write issues the repository is still read, and the report says the issue was denied", async () => {
  for (const [options, at] of [[{ issuesStatus: { "o/app": 403 } }, "list"], [{ issuesStatus: { "o/app": 410 } }, "list"]]) {
    const { report } = await run(fakeGitHub({ "o/app": { files: bare } }, options));
    assert.deepEqual(report.repos[0].issue, { state: "denied", status: options.issuesStatus["o/app"] }, at);
    assert.equal(report.repos[0].owed.length, 2);
  }
  const refusing = fakeGitHub({ "o/app": {} });
  const gh = refusing.make();
  gh.post = async () => {
    throw Object.assign(new Error("Resource not accessible by integration"), { status: 403 });
  };
  assert.deepEqual(await keepIssue(gh, "o/app", owedOf(files(bare))), { state: "denied", status: 403 });
  gh.post = async () => {
    throw Object.assign(new Error("boom"), { status: 500 });
  };
  await assert.rejects(keepIssue(gh, "o/app", owedOf(files(bare))), /boom/);
  gh.all = async () => {
    throw Object.assign(new Error("boom"), { status: 500 });
  };
  await assert.rejects(keepIssue(gh, "o/app", []), /boom/);
});

test("owed: a private repository's name, paths and findings reach no log line, no published file and no summary, and its list goes to its own issue", async () => {
  const github = fakeGitHub({ [SECRET]: { files: bare, private: true }, "hidden-owner/broken": { files: bare, private: true }, "o/app": { files: bare }, "o/broken": { files: bare } }, { tarballStatus: { "hidden-owner/broken": 500, "o/broken": 404 } });
  const { report, lines } = await run(github);
  const view = publicView(report);
  const out = [lines.join("\n"), JSON.stringify(view), summaryOf(view)].join("\n");
  for (const secret of ["hidden-owner", "secret-app", "hidden-owner/broken", "refused"]) assert.equal(out.includes(secret), false, secret);
  assert.doesNotMatch(lines.filter((line) => line.startsWith("a private")).join("\n"), /project\.yml|Duo|walk/);
  assert.deepEqual(lines, ["a private repository: read", "a private repository: could not be read (500)", "o/app: 1 no iPhone Duo layout, 1 no walked evidence; issue opened https://github.test/repos/o/app/issues/7", "o/broken: could not be read (404)"]);
  assert.deepEqual({ ...view, repos: view.repos.map((repo) => repo.repo) }, { schema: 1, generatedAt: "2026-12-22T20:00:00.000Z", installations: 1, privateRepos: 2, privateReposOwing: 1, privateIssuesDenied: 0, privateFailed: 1, repos: ["o/app", "o/broken"] });
  // The private repository's own issue carries its list.
  assert.deepEqual(github.writes.map(([method, path]) => `${method} ${path}`), [`POST repos/${SECRET}/issues`, "POST repos/o/app/issues"]);
  assert.match(summaryOf(view), /2 public and 2 private repositories read\. 1 public and 1 private owe something\./);
  assert.match(summaryOf(view), /\| o\/app \| 1 \| 1 \| https:\/\/github\.test\/repos\/o\/app\/issues\/7 \|/);
  assert.match(summaryOf(view), /2 repositories could not be read\./);
});

test("owed: the summary counts the repositories whose issue was denied, private ones included, and a quiet run says only the counts", async () => {
  const { report } = await run(fakeGitHub({ [SECRET]: { files: bare, private: true }, "o/app": { files: bare } }, { issuesStatus: { [SECRET]: 403, "o/app": 403 } }));
  const text = summaryOf(publicView(report));
  assert.match(text, /could not write an issue in 2 repositories/);
  assert.match(text, /\| o\/app \| 1 \| 1 \| denied \|/);
  assert.equal(lineOf(report.repos.find((repo) => !repo.private)), "o/app: 1 no iPhone Duo layout, 1 no walked evidence; issue denied (403)");
  const quiet = summaryOf(publicView((await run(fakeGitHub({ "o/fine": { files: walked } }))).report));
  assert.doesNotMatch(quiet, /\| Repository|could not/);
});

test("owed: an installation that cannot be read is counted without a name, and the others still run", async () => {
  for (const installationStatus of [500, "token"]) {
    const { report, lines } = await run(fakeGitHub({ "o/app": { files: bare } }, { installationStatus }));
    assert.equal(lines.length, 1);
    assert.match(lines[0], /^an installation could not be read: (500|error)$/);
    assert.equal(publicView(report).privateFailed, 1);
  }
});

test("owed: the command writes the public view and the step summary, always exits 0, and refuses without the app's key or with an unknown argument", async () => {
  const dir = scratchDir("owed-");
  try {
    const env = { OURO_CURRENT_APP_ID: "1", OURO_CURRENT_PRIVATE_KEY: privateKey, GITHUB_STEP_SUMMARY: join(dir, "summary.md") };
    const github = fakeGitHub({ "o/app": { files: bare }, "o/broken": { files: bare } }, { tarballStatus: { "o/broken": 500 } });
    assert.equal(await main(["--out", join(dir, "deep", "owed.json"), "--dry-run", "--only", "o/app,o/broken"], env, { makeGitHub: github.make, log: () => {} }), 0);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, "deep", "owed.json"), "utf8")).repos.map((repo) => [repo.repo, repo.state, repo.owed.length]), [["o/app", "read", 2], ["o/broken", "failed", 0]]);
    assert.match(readFileSync(env.GITHUB_STEP_SUMMARY, "utf8"), /What each repository still owes/);
    assert.equal(await main([], { OURO_CURRENT_APP_ID: "1", OURO_CURRENT_PRIVATE_KEY: privateKey }, { makeGitHub: github.make, log: () => {} }), 0);
    await assert.rejects(main([], {}, { makeGitHub: github.make }), /OURO_CURRENT_APP_ID/);
    await assert.rejects(main(["--nope"], env, { makeGitHub: github.make }), /unknown argument --nope/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
