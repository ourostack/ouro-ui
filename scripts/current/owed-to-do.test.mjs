import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { URL } from "node:url";
import { MAX_AGE_MS, main } from "./owed-to-do.mjs";
import { TITLE, WRITERS, issueBody } from "./owed.mjs";

const REPO = "o/app";
const NOW = new Date("2026-12-30T11:17:00Z");
const [APP, OWN] = WRITERS;
const walk = { rule: "no-walk", element: "The app (`project.yml`)", detail: "no walk is recorded" };
const duo = { rule: "no-duo-layout", element: "`project.yml`", detail: "no fold layout" };
const listOf = (owed, more = {}) => ({ generatedAt: "2026-12-30T09:42:00Z", repos: [{ repo: REPO, state: "read", owed }], ...more });

/** GitHub with the published list and one repository's issues, which its workflow token writes. `refuse` answers every issue request with that status. */
function fake(list, issues = [], { refuse = null } = {}) {
  const writes = [];
  const comments = [];
  const guard = () => {
    if (refuse) throw Object.assign(new Error("refused"), { status: refuse });
  };
  const number = (path) => issues.find((issue) => path.startsWith(`repos/${REPO}/issues/${issue.number}`));
  const gh = {
    get: async (path) => (path === "repos/ourostack/ouro-ui/contents/owed.json?ref=adoption-data" ? list : { closed_by: { login: number(path).closedBy } }),
    all: async (path) => {
      guard();
      return issues.filter((issue) => issue.by === decodeURIComponent(/creator=(.+)$/.exec(path)[1]));
    },
    post: async (path, body) => {
      guard();
      writes.push("POST");
      if (path.endsWith("/comments")) return comments.push(body.body);
      const issue = { number: issues.length + 1, state: "open", by: OWN, html_url: `https://github.test/${issues.length + 1}`, ...body };
      issues.push(issue);
      return issue;
    },
    patch: async (path, body) => {
      guard();
      writes.push("PATCH");
      Object.assign(number(path), body, body.state === "closed" ? { closedBy: OWN } : {});
    },
  };
  const run = async (owed = null) => {
    if (owed) list.repos[0].owed = owed;
    const lines = [];
    const code = await main({ GITHUB_REPOSITORY: REPO, GITHUB_TOKEN: "t" }, { makeGitHub: () => gh, now: NOW, log: (line) => lines.push(line) });
    return { code, line: lines.join("\n") };
  };
  return { run, issues, writes, comments };
}

test("owed to-do: a repository keeps one issue from the published list: opened, left alone, edited, closed and opened again", async () => {
  const github = fake(listOf([walk, duo]));
  assert.match((await github.run()).line, /^Opened the issue\. https:\/\/github\.test\/1$/);
  assert.deepEqual(github.issues.map(({ title, body, state }) => ({ title, body, state })), [{ title: TITLE, body: issueBody([walk, duo]), state: "open" }]);
  await github.run();
  assert.deepEqual(github.writes, ["POST"]);
  await github.run([walk]);
  assert.equal(github.issues[0].body, issueBody([walk]));
  await github.run([]);
  assert.deepEqual([github.issues[0].state, github.comments.length], ["closed", 1]);
  await github.run([]);
  assert.equal(github.comments.length, 1);
  await github.run([duo]);
  assert.deepEqual([github.issues.length, github.issues[0].state, github.issues[0].body], [1, "open", issueBody([duo])]);
});

test("owed to-do: the issue the app opened before is the one that is kept, and no second is opened", async () => {
  const before = issueBody([walk, duo]).replace(/\n<!-- ouro-check-owed-list: .*\n$/, "");
  const github = fake(listOf([walk]), [{ number: 1, title: TITLE, body: before, state: "open", by: APP }]);
  assert.match((await github.run()).line, /^Updated the issue\./);
  assert.deepEqual([github.issues.length, github.issues[0].body], [1, issueBody([walk])]);
});

test("owed to-do: an issue a person closed stays closed while the list is the same, even with its lines edited, and opens again when the list changes", async () => {
  const github = fake(listOf([walk]));
  await github.run();
  Object.assign(github.issues[0], { state: "closed", closedBy: "a-person", body: github.issues[0].body.replace(/^- \[ \] .*$/m, "- [x] done, see the wiki") });
  assert.match((await github.run()).line, /stays closed/);
  assert.deepEqual(github.writes, ["POST"]);
  await github.run([walk, duo]);
  assert.deepEqual([github.issues.length, github.issues[0].state], [1, "open"]);
});

test("owed to-do: a list that says nothing sure about the repository changes nothing, and the run says why", async () => {
  const open = () => [{ number: 1, title: TITLE, body: issueBody([walk]), state: "open", by: OWN }];
  const cases = [
    [listOf([], { generatedAt: new Date(NOW.getTime() - MAX_AGE_MS - 1).toISOString() }), /too old to go by/],
    [listOf([], { repos: [] }), /has no entry for o\/app/],
    [listOf([], { repos: [{ repo: REPO, state: "failed", owed: [] }] }), /could not read o\/app/],
  ];
  for (const [list, why] of cases) {
    const github = fake(list, open());
    const { code, line } = await github.run();
    assert.match(line, why);
    assert.match(line, /^::warning::Nothing was changed/);
    assert.deepEqual([code, github.writes], [0, []]);
  }
  await assert.rejects(fake({ repos: "gone" }).run(), /not one this script can read/);
});

test("owed to-do: a token that may not write issues fails the run and says what the caller has to grant", async () => {
  const { code, line } = await fake(listOf([walk]), [], { refuse: 403 }).run();
  assert.equal(code, 1);
  assert.match(line, /^::error::.*`issues: write`/);
});

test("owed to-do: the shared workflow is only ever called, grants itself nothing but issues: write and a read, and runs this script from main", () => {
  const text = readFileSync(new URL("../../.github/workflows/owed-to-do.yml", import.meta.url), "utf8");
  assert.match(text, /\non:\n {2}workflow_call:\npermissions:\n {2}contents: read\n/);
  assert.match(text, /\n {4}permissions:\n {6}contents: read\n {6}issues: write\n {4}steps:/);
  assert.match(text, /repository: ourostack\/ouro-ui\n {10}ref: main\n/);
  assert.match(text, /run: node scripts\/current\/owed-to-do\.mjs\n/);
});
