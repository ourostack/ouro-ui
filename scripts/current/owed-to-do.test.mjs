import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { URL } from "node:url";
import { createGitHub } from "./github.mjs";
import { LABEL, MAX_AGE_MS, WRITERS, bodyOf, main } from "./owed-to-do.mjs";
import { MARK, TITLE, issueBody } from "./owed.mjs";

const REPO = "o/app";
const NOW = new Date("2026-12-30T11:17:00Z");
const [OWN, APP] = WRITERS;
const walk = { rule: "no-walk", element: "The app (`project.yml`)", detail: "no walk is recorded" };
const duo = { rule: "no-duo-layout", element: "`project.yml`", detail: "no fold layout" };
const listOf = (owed, more = {}) => ({ generatedAt: "2026-12-30T09:42:00Z", repos: [{ repo: REPO, state: "read", owed }], ...more });

/** GitHub with the published list and one repository's issues, which its workflow token writes. `refuse` answers every issue request with that status, and `says`. */
function fake(list, issues = [], { refuse = null, says = "refused" } = {}) {
  const writes = [];
  const comments = [];
  const guard = () => {
    if (refuse) throw Object.assign(new Error(says), { status: refuse });
  };
  const number = (path) => issues.find((issue) => path.startsWith(`repos/${REPO}/issues/${issue.number}`));
  const gh = {
    get: async (path) => (path === "repos/ourostack/ouro-ui/contents/owed.json?ref=adoption-data" ? list : assert.fail(path)),
    all: async (path) => {
      guard();
      const asked = new URL(path, "https://api.test/").searchParams;
      return issues.filter((issue) => issue.by === asked.get("creator") && (asked.get("state") === "all" || issue.state === (asked.get("state") ?? "open")));
    },
    post: async (path, body) => {
      guard();
      if (path.endsWith("/labels")) return (number(path).labels = body.labels.map((name) => ({ name })));
      writes.push("POST");
      if (path.endsWith("/comments")) return comments.push(body.body);
      const issue = { number: issues.length + 1, state: "open", by: OWN, html_url: `https://github.test/${issues.length + 1}`, ...body, labels: body.labels.map((name) => ({ name })) };
      issues.push(issue);
      return issue;
    },
    patch: async (path, body) => {
      guard();
      writes.push("PATCH");
      Object.assign(number(path), body);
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
  assert.deepEqual(github.issues.map(({ title, body, state }) => ({ title, body, state })), [{ title: TITLE, body: bodyOf([walk, duo]), state: "open" }]);
  await github.run();
  assert.deepEqual(github.writes, ["POST"]);
  await github.run([walk]);
  assert.equal(github.issues[0].body, bodyOf([walk]));
  await github.run([]);
  assert.deepEqual([github.issues[0].state, github.comments.length], ["closed", 1]);
  await github.run([]);
  assert.equal(github.comments.length, 1);
  await github.run([duo]);
  assert.deepEqual([github.issues.length, github.issues[0].state, github.issues[0].body], [1, "open", bodyOf([duo])]);
});

test("owed to-do: the issue the app opened before is the one that is kept, and no second is opened", async () => {
  const github = fake(listOf([walk]), [{ number: 1, title: TITLE, body: issueBody([walk, duo]), state: "open", by: APP }]);
  assert.match((await github.run()).line, /^Updated the issue\./);
  assert.deepEqual([github.issues.length, github.issues[0].body], [1, bodyOf([walk])]);
  assert.deepEqual(github.issues[0].labels, [{ name: LABEL }]);
});

test("owed to-do: a closed issue stays closed while the list is the same, whoever closed it and whatever they did to its title and text, and opens again when the list changes", async () => {
  const texts = { kept: (body) => body, "a line edited": (body) => body.replace(/^- \[ \] .*$/m, "- [x] done"), replaced: () => "done, see the wiki", emptied: () => null };
  for (const [name, edit] of Object.entries(texts)) {
    for (const title of [TITLE, "Our own name for it"]) {
      for (const before of [bodyOf([walk]), issueBody([walk])]) {
        const says = `text ${name}, titled ${title}, ${before === bodyOf([walk]) ? "with" : "without"} the mark`;
        const github = fake(listOf([walk]), [{ number: 1, title: TITLE, body: before, state: "open", by: APP }]);
        await github.run();
        Object.assign(github.issues[0], { state: "closed", title, body: edit(github.issues[0].body) });
        assert.match((await github.run()).line, /stays closed/, says);
        await github.run();
        assert.deepEqual([github.issues.length, github.issues[0].state], [1, "closed"], says);
        await github.run([walk, duo]);
        assert.deepEqual([github.issues.length, github.issues[0].state, github.issues[0].title], [1, "open", title], says);
      }
    }
  }
});

test("owed to-do: an issue a person closed opens again when its list empties and the same finding comes back", async () => {
  // The second is one the sweep opened, closed before this script first ran.
  for (const [body, labels] of [[bodyOf([walk]), [{ name: LABEL }]], [issueBody([walk]), []]]) {
    const github = fake(listOf([walk]), [{ number: 1, title: TITLE, body, labels, state: "closed", by: APP }]);
    await github.run();
    await github.run([]);
    assert.equal(github.issues[0].state, "closed");
    await github.run([walk]);
    assert.deepEqual([github.issues.length, github.issues[0].state, github.comments], [1, "open", []]);
  }
});

test("owed to-do: a close stands while the list is the same, when the text lost its mark and lists something else", async () => {
  const texts = ["- [x] Walked it, see the wiki", issueBody([walk, duo]).replace("no walk is recorded", "walked"), issueBody([walk, duo]).replace(/^- \[ \] .*\n/m, ""), "done, see the wiki"];
  for (const body of texts) {
    const github = fake(listOf([walk, duo]), [{ number: 1, title: TITLE, body, state: "closed", by: APP }]);
    await github.run();
    assert.deepEqual([github.issues.length, github.issues[0].state], [1, "closed"], body);
    await github.run([duo]);
    assert.deepEqual([github.issues.length, github.issues[0].state], [1, "open"], body);
  }
});

test("owed to-do: a box a person ticked stays ticked while its finding is owed, and one that was fixed and came back is not ticked", async () => {
  const ticked = (body) => body.replace(/^- \[ \] (.*no walk is recorded)$/m, "- [x] $1");
  for (const state of ["open", "closed"]) {
    const github = fake(listOf([walk, duo]), [{ number: 1, title: TITLE, body: ticked(bodyOf([walk])).replaceAll("\n", "\r\n"), state, by: APP }]);
    await github.run();
    assert.deepEqual([github.issues[0].state, github.issues[0].body], ["open", ticked(bodyOf([walk, duo]))]);
    await github.run([]);
    assert.equal(github.issues[0].state, "closed");
    await github.run([walk]);
    assert.deepEqual([github.issues[0].state, github.issues[0].body], ["open", bodyOf([walk])]);
    github.issues[0].body = ticked(github.issues[0].body);
    await github.run([]);
    github.issues[0].state = "open";
    await github.run([walk]);
    assert.equal(github.issues[0].body, bodyOf([walk]), "a person reopened it");
  }
});

test("owed to-do: an issue is found by its label, its title or its text alone, and one with all three replaced is left alone and a new one opened", async () => {
  const mine = { number: 1, title: "Our own", body: "Our own words", labels: [], state: "open", by: OWN };
  for (const [kept, count] of [[{ labels: [{ name: LABEL }] }, 1], [{ title: TITLE }, 1], [{ body: `Ours\n${MARK}` }, 1], [{}, 2]]) {
    const github = fake(listOf([walk]), [{ ...mine, ...kept }]);
    await github.run();
    assert.equal(github.issues.length, count, JSON.stringify(kept));
    if (count === 2) assert.equal(github.issues[0].body, mine.body);
  }
});

test("owed to-do: an issue GitHub opened without saying so fails the run, and the next run finds it", async () => {
  const issues = [];
  const answer = (body, status = 200) => new globalThis.Response(JSON.stringify(body), { status });
  const fetch = async (url, { method, body }) => {
    if (url.includes("owed.json")) return answer(listOf([walk]));
    if (method === "GET") return answer(issues.filter((issue) => url.includes(encodeURIComponent(issue.by))));
    issues.push({ number: 1, state: "open", by: OWN, ...JSON.parse(body), labels: [{ name: LABEL }] });
    return answer({}, 502);
  };
  const run = () => main({ GITHUB_REPOSITORY: REPO, GITHUB_TOKEN: "t" }, { makeGitHub: (options) => createGitHub({ ...options, fetch, sleep: async () => {} }), now: NOW, log: () => {} });
  await assert.rejects(run());
  assert.equal(await run(), 0);
  assert.equal(issues.length, 1);
});

test("owed to-do: a list that says nothing sure about the repository changes nothing, and the run says why", async () => {
  const open = () => [{ number: 1, title: TITLE, body: bodyOf([walk]), state: "open", by: OWN }];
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

test("owed to-do: a rate limit fails the run without blaming the token's permission", async () => {
  const says = "GET repos/o/app/issues: 403 You have exceeded a secondary rate limit.";
  await assert.rejects(fake(listOf([walk]), [], { refuse: 403, says }).run(), (error) => error.message === says);
});

test("owed to-do: the shared workflow is only ever called, grants itself nothing but issues: write and a read, runs one at a time in a repository, and runs this script from main", () => {
  const text = readFileSync(new URL("../../.github/workflows/owed-to-do.yml", import.meta.url), "utf8");
  assert.match(text, /\non:\n {2}workflow_call:\npermissions:\n {2}contents: read\n/);
  assert.match(text, /\n {4}permissions:\n {6}contents: read\n {6}issues: write\n {4}steps:/);
  assert.match(text, /\n {4}concurrency:\n {6}group: owed-to-do-shared-\$\{\{ github\.repository \}\}\n {6}cancel-in-progress: false\n/);
  assert.match(text, /repository: ourostack\/ouro-ui\n {10}ref: main\n/);
  assert.match(text, /run: node scripts\/current\/owed-to-do\.mjs\n/);
});
