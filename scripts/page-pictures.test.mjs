import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { newest, newestToday, pageText, shotOf, sideBySide } from "./page-pictures.mjs";
import { scratchDir } from "./scratch.mjs";

const TODAY = "Today's app";
const config = {
  app: "Hopscotch",
  platforms: { iPhone: ["a"], web: ["b"] },
  pages: { "The log": { file: "LogBook.swift", today: "log" }, Hops: { file: "Hops.swift" }, Pals: { file: "Pals.swift" } },
};
const run = (id, jobs, artifacts = Object.keys(jobs)) => ({
  id,
  sha: `sha${id}`,
  jobs: Object.entries(jobs).map(([name, conclusion]) => ({ name: `Shared pages (${name})`, conclusion, started_at: "2026-12-31T13:00:00Z", completed_at: "2026-12-31T13:20:00Z" })),
  artifacts: artifacts.map((name) => ({ id: id * 10 + name.length, name: name.toLowerCase(), expired: false, created_at: "2026-12-31T13:19:00Z" })),
});

test("a picture's name says its page, its look and its state", () => {
  assert.deepEqual(shotOf("hops-dark"), { type: "hops", look: "dark", state: "" });
  assert.deepEqual(shotOf("hops-light-no-pals"), { type: "hops", look: "light", state: "no-pals" });
  assert.equal(shotOf("hops"), null);
});

test("each platform's pictures are from the newest run that has them, and the newest try without any is said", () => {
  const two = (id, first, second) => {
    const tries = [first, second].map((conclusion) => run(id, { iPhone: conclusion }));
    for (const part of [...tries[1].jobs, ...tries[1].artifacts]) for (const key of ["started_at", "completed_at", "created_at"]) part[key] &&= part[key].replace("T13", "T15");
    tries[1].artifacts[0].id += 1;
    return { ...tries[0], jobs: tries.flatMap((one) => one.jobs), artifacts: tries.flatMap((one) => one.artifacts) };
  };
  const good = run(1, { iPhone: "success" });
  const said = (newer, held) => {
    const { found, missed } = newest(["iPhone"], [newer, good], held);
    return [found.iPhone?.run, missed.iPhone?.run, missed.iPhone?.how];
  };
  assert.deepEqual(said(run(2, { iPhone: "failure" })), [1, 2, "failed"]);
  assert.deepEqual(said(run(2, { iPhone: "timed_out" })), [1, 2, "ran out of time"]);
  assert.deepEqual(said(run(2, { iPhone: "cancelled" })), [1, 2, "was cancelled"]);
  assert.deepEqual(said(two(2, "failure", "cancelled")), [1, 2, "failed"]);
  assert.deepEqual(said(run(2, { iPhone: "success" }, [])), [1, 2, "passed, but its pictures are gone"]);
  assert.deepEqual(said(run(2, { iPhone: "skipped" })), [1, undefined, undefined]);
  assert.deepEqual(said(run(2, { iPhone: null })), [1, undefined, undefined]);
  assert.deepEqual(said(two(2, "failure", "success")), [2, undefined, undefined]);
  // Both tries left an artifact, 26 and then 27, and only a try that passed counts.
  for (const [first, second, artifact] of [["success", "failure", 26], ["success", "cancelled", 26], ["failure", "success", 27], ["success", "success", 27]]) {
    for (const held of [{}, { iPhone: { run: 2, artifact: 26 } }]) {
      const { found, missed } = newest(["iPhone"], [two(2, first, second), good], held);
      assert.deepEqual([found.iPhone.artifact, missed.iPhone], [artifact, undefined], `${first}, then ${second}`);
    }
  }
  const gone = two(2, "success", "failure");
  gone.artifacts.shift();
  assert.deepEqual(said(gone), [1, 2, "failed"]);
  assert.deepEqual(said(gone, { iPhone: { run: 2 } }), [undefined, undefined, undefined]);
  // The page has that run's pictures already, or newer ones.
  assert.deepEqual(said(run(2, { iPhone: "success" }, []), { iPhone: { run: 2 } }), [undefined, undefined, undefined]);
  assert.deepEqual(said(run(2, { iPhone: "success" }), { iPhone: { run: 3 } }), [undefined, undefined, undefined]);
});

test("a platform isn't taken for another whose name has it inside", () => {
  assert.equal(newest(["web"], [run(1, { webhooks: "success" }, ["web"])]).found.web, undefined);
});

test("today's pictures are as old as the newest run that took them, whatever a pull request's did", () => {
  const runs = [["success", "pull_request"], [null, "push"], ["failure", "push"], ["success", "push"]].map(([conclusion, event], at) => ({ id: 9 - at, head_sha: `sha${9 - at}`, conclusion, event }));
  const { found, missed } = newestToday(runs);
  assert.deepEqual([found.run, missed.run, missed.how], [6, 7, "failed"]);
  assert.equal(newestToday(runs.slice(3)).missed, undefined);
  // The branch names the commit of the failed one: it saved its pictures and failed after that.
  assert.deepEqual([newestToday(runs, "sha7").found.run, newestToday(runs, "sha7").missed], [7, undefined]);
  assert.deepEqual([newestToday(runs, "sha6").found.run, newestToday(runs, "sha6").missed.run], [6, 7]);
});

test("today's pictures show with or without a platform's, by night and in a state", () => {
  const { drawn, undrawn, loose } = sideBySide({ ...config, pages: { ...config.pages, "A week": { file: "Week.swift", today: "log-week" } } }, {
    [TODAY]: ["log", "log-night", "log-empty-night", "log-week", "hops", "logo"].map((name) => `today/${name}.webp`),
    iPhone: ["iphone/logbook-dark-empty.webp", "iphone/trouble-light.webp"],
    web: [],
  });
  assert.deepEqual(Object.fromEntries(drawn.map((page) => [page.title, page.shots])), {
    "The log": {
      "": { light: { [TODAY]: ["today/log.webp"] }, dark: { [TODAY]: ["today/log-night.webp"] } },
      empty: { dark: { [TODAY]: ["today/log-empty-night.webp"], iPhone: ["iphone/logbook-dark-empty.webp"] } },
    },
    Hops: { "": { light: { [TODAY]: ["today/hops.webp"] } } },
    "A week": { "": { light: { [TODAY]: ["today/log-week.webp"] } } },
  });
  assert.deepEqual(undrawn.map((page) => page.title), ["Pals"]);
  assert.deepEqual(loose, [{ column: TODAY, file: "today/logo.webp" }, { column: "iPhone", file: "iphone/trouble-light.webp" }]);
});

test("every version is named in light and dark, with its picture or as missing", () => {
  const text = pageText({ config, pictures: { [TODAY]: [], iPhone: ["iphone/hops-light-sent.webp"], web: [] }, taken: {}, repo: "example/app" });
  const rows = text.split(/^### /m).slice(1).map((row) => [row.split("\n")[0], ...[...row.matchAll(/<th[^>]*>(.*?)<\/th>.*?src="([^"]+)"/g)].map(([, name, file]) => `${name}: ${file}`), /^\*\*No picture:\*\* (.*)$/m.exec(row)?.[1]]);
  const nobody = "Today's app, iPhone, web.";
  assert.deepEqual(rows, [["Light", nobody], ["Dark", nobody], ["Sent, light", "iPhone: iphone/hops-light-sent.webp", "Today's app, web."], ["Sent, dark", nobody]]);
});

const git = (cwd, ...args) => {
  const done = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd, encoding: "utf8" });
  assert.equal(done.status, 0, done.stderr);
  return done.stdout.trim();
};

test("the branch has one commit with the page, and keeps a platform's pictures while its newest try fails", () => {
  const root = scratchDir("page-pictures-test-");
  const origin = join(root, "origin.git"), app = join(root, "app"), bin = join(root, "bin"), answers = join(root, "answers");
  for (const folder of [join(app, "pages"), bin, answers]) mkdirSync(folder, { recursive: true });
  git(root, "init", "-q", "--bare", "-b", "main", origin);
  git(app, "init", "-q", "-b", "trunk");
  git(app, "remote", "add", "origin", origin);
  writeFileSync(join(app, "pages/pages.json"), JSON.stringify({ ...config, guide: "pages/README.md" }));
  git(app, "add", ".");
  git(app, "commit", "-qm", "The app");
  git(app, "push", "-q", "origin", "trunk");

  // `gh` answers from files, an artifact is a file of picture names, and `cwebp` copies.
  const command = (name, text) => { writeFileSync(join(bin, name), `#!${process.execPath}\n${text}`); chmodSync(join(bin, name), 0o755); };
  command("gh", `process.stdout.write(require("node:fs").readFileSync(${JSON.stringify(answers)} + "/" + process.argv[3].replace(/[?].*/, "").replaceAll("/", "_")));`);
  command("unzip", `const fs = require("node:fs"), [, , , zip, , out] = process.argv; fs.mkdirSync(out); for (const name of fs.readFileSync(zip, "utf8").split(" ")) fs.writeFileSync(out + "/" + name + ".png", zip.length + name);`);
  command("cwebp", `const fs = require("node:fs"), a = process.argv; fs.writeFileSync(a.at(-1), a[a.length - 3].split("/").at(-1));`);
  const answer = (path, value) => writeFileSync(join(answers, `repos/example/app${path}`.replaceAll("/", "_")), typeof value === "string" ? value : JSON.stringify(value));
  const answerRuns = (...runs) => {
    answer("/actions/workflows/pages.yml/runs", { workflow_runs: runs.map(({ id, sha }) => ({ id, head_sha: sha })) });
    for (const { id, jobs, artifacts } of runs) { answer(`/actions/runs/${id}/jobs`, { jobs }); answer(`/actions/runs/${id}/artifacts`, { artifacts }); }
  };
  const publish = () => {
    const done = spawnSync(process.execPath, [join(dirname(fileURLToPath(import.meta.url)), "page-pictures.mjs"), app, join(root, "page"), "--publish"], {
      encoding: "utf8",
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, GITHUB_REPOSITORY: "example/app", PRESSED_BY: "pages.yml", TODAY: "", GITHUB_STEP_SUMMARY: "" },
    });
    assert.equal(done.status, 0, done.stdout + done.stderr);
    return done.stdout;
  };
  const branch = () => ({ commits: git(root, `--git-dir=${origin}`, "rev-list", "--count", "pages-side-by-side"), files: git(root, `--git-dir=${origin}`, "ls-tree", "-r", "--name-only", "pages-side-by-side").split("\n"), page: git(root, `--git-dir=${origin}`, "show", "pages-side-by-side:README.md") });

  answer("", { default_branch: "trunk" });
  const first = run(1, { iPhone: "success", web: "success" });
  answerRuns(first);
  for (const { id } of first.artifacts) answer(`/actions/artifacts/${id}/zip`, "hops-light hops-dark");
  assert.match(publish(), /new pictures/);
  assert.deepEqual(branch().files, ["README.md", "iphone/hops-dark.webp", "iphone/hops-light.webp", "taken.json", "web/hops-dark.webp", "web/hops-light.webp"]);
  assert.match(branch().page, /blob\/trunk\/pages\/README\.md/);
  assert.match(publish(), /up to date/);

  // The first run's pictures are gone from GitHub, the web has new ones, and the iPhone's failed.
  const second = run(2, { iPhone: "failure", web: "success" });
  for (const artifact of first.artifacts) artifact.expired = true;
  answerRuns(second, first);
  answer(`/actions/artifacts/${second.artifacts.find(({ name }) => name === "web").id}/zip`, "hops-light");
  publish();
  const { commits, files, page } = branch();
  assert.equal(commits, "1");
  assert.deepEqual(files, ["README.md", "iphone/hops-dark.webp", "iphone/hops-light.webp", "taken.json", "web/hops-light.webp"]);
  assert.match(page, /\*\*iPhone:\*\* 31 December at 13:20 UTC, \[`sha1`\].*These are old: a newer try, at \[`sha2`\].*\[failed\]/);
  assert.equal(existsSync(join(app, "README.md")), false);
  assert.equal(git(app, "status", "--porcelain"), "");
  assert.equal(JSON.parse(readFileSync(join(root, "page/taken.json"), "utf8")).web.run, 2);
});
