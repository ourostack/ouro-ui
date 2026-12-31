import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { decide, dispatchTitle, revertOf, run, stateOf } from "./sr-revert.mjs";

const shaOf = (name) => Buffer.from(name).toString("hex").padStart(40, "0");
const REPO = "o/r";

/**
 * A main of `names`, oldest first, whose lane fails on each commit `breaks` names. Commit `n` was merged by
 * pull request `n + 1`. `gh` and `git` answer the script as GitHub and Git would, a run started here ends at
 * once, and `starts` and `reruns` list what the script started.
 */
function world(names, { breaks = () => false, finding = () => true, pulls = [], direct = false, dispatched = () => "completed" } = {}) {
  const runs = [];
  const starts = [];
  const reruns = [];
  const issues = [];
  const nameOf = (sha) => names.find((name) => shaOf(name) === sha);
  const add = (name, event, attempts, more = {}) => {
    const sha = shaOf(name);
    const made = { id: runs.length + 1, event, name, attempts, findings: attempts.map((conclusion) => conclusion === "failure" && finding(name)), status: "completed", head_branch: "main", path: ".github/workflows/screen-reader.yml", head_sha: event === "push" ? sha : shaOf(names.at(-1)), display_title: event === "push" ? `Merge ${name}` : dispatchTitle(sha), ...more };
    runs.push(made);
    return made;
  };
  const view = (one, attempt = one.attempts.length) => ({ id: one.id, event: one.event, status: one.status, head_branch: one.head_branch, path: one.path, head_sha: one.head_sha, display_title: one.display_title, html_url: `https://run/${one.id}`, run_attempt: attempt, conclusion: one.status === "completed" ? one.attempts[attempt - 1] : null });
  const verdict = (name) => (breaks(name) ? "failure" : "success");
  const gh = (args) => {
    const [command, sub] = args;
    if (command === "run" && sub === "rerun") {
      const one = runs.find((found) => String(found.id) === args[2]);
      assert.ok(args.includes("--failed"));
      reruns.push(one.name);
      one.attempts.push(verdict(one.name));
      one.findings.push(verdict(one.name) === "failure" && finding(one.name));
      return "";
    }
    if (command === "run" && sub === "download") {
      const one = runs.find((found) => String(found.id) === args[2]);
      const folder = join(args[args.indexOf("--dir") + 1], "screen-reader-voiceover-macos-26");
      mkdirSync(folder);
      const attempt = one.findings.findLastIndex(Boolean) + 1 || one.attempts.length;
      writeFileSync(join(folder, "sr-class.txt"), `SR_CLASS=${one.findings.some(Boolean) ? "accessibility" : "infrastructure"}\nSR_ATTEMPT=${attempt}\n`);
      return "";
    }
    if (command === "workflow") {
      assert.deepEqual(args.slice(1, 3), ["run", "screen-reader.yml"]);
      assert.equal(args[args.indexOf("--ref") + 1], "main");
      const name = nameOf(args.at(-1).replace("source_sha=", ""));
      starts.push(name);
      add(name, "workflow_dispatch", dispatched(name) === "completed" ? [verdict(name)] : [dispatched(name)]);
      return "";
    }
    if (command === "label") return "";
    if (command === "issue") {
      const body = args.at(-1);
      if (sub === "list") return JSON.stringify(issues.map((_, index) => ({ number: index + 1, url: `https://issue/${index + 1}` })));
      if (sub === "create") return `https://issue/${issues.push(body)}\n`;
      issues[Number(args[2]) - 1] = body;
      return "";
    }
    if (command === "pr") return JSON.stringify(args.includes("--label") ? pulls.filter((pull) => pull.labelled) : pulls);
    const path = args[1].replace(`repos/${REPO}/`, "");
    const listed = /event=(\w+)&/.exec(path)?.[1];
    if (listed) return JSON.stringify({ workflow_runs: runs.filter((one) => one.event === listed).map((one) => view(one)).reverse() });
    if (/\/pulls$/.test(path)) {
      const sha = path.split("/")[1];
      if (direct) return "[]";
      const number = names.indexOf(nameOf(sha)) + 1;
      return JSON.stringify([{ number: 900, merged_at: "2026-12-31", merge_commit_sha: shaOf("other") }, { number, merged_at: "2026-12-31", merge_commit_sha: sha }]);
    }
    const [, id, attempt] = /^actions\/runs\/(\d+)(?:\/attempts\/(\d+))?/.exec(path);
    const one = runs.find((found) => String(found.id) === id);
    if (path.includes("/artifacts")) return JSON.stringify({ artifacts: [{ name: "screen-reader-voiceover-macos-26", expired: false }] });
    return JSON.stringify(view(one, attempt ? Number(attempt) : undefined));
  };
  const git = () => `${[...names].reverse().map(shaOf).join("\n")}\n`;
  const log = [];
  const once = (runId) => run({ gh, git, repo: REPO, runId: String(runId), sleep: async () => {}, log: (line) => log.push(line) });
  /** Decides for `runId`, then again for each run that starts, as each run's end does, until nothing more starts. */
  const settle = async (runId) => {
    for (let steps = 0; steps < 40; steps += 1) {
      const result = await once(runId);
      if (!["rerun", "check"].includes(result.action)) return result;
      runId = result.action === "check" ? runs.at(-1).id : runs.find((one) => one.name === nameOf(result.sha) && one.attempts.length > 1).id;
    }
    assert.fail("it never settled");
  };
  return { add, once, settle, starts, reruns, issues, log };
}

const letters = "abcdefghij".split("");

test("sr-revert: a failed run that covers several commits reverts the one that broke the lane, wherever it is among them", async () => {
  // a passed, b to i were skipped (some with a run a newer push took the place of, some with none), and j's run failed.
  for (const culprit of letters.slice(1)) {
    const main = world(letters, { breaks: (name) => name >= culprit });
    main.add("a", "push", ["success"]);
    for (const name of ["c", "d", "g"]) main.add(name, "push", ["cancelled"]);
    const newest = main.add("j", "push", ["failure"]);
    const result = await main.settle(newest.id);
    assert.equal(result.action, "revert", culprit);
    assert.equal(result.sha, shaOf(culprit));
    assert.equal(result.before, shaOf(letters[letters.indexOf(culprit) - 1]), "the lane passed on the commit right before it");
    assert.equal(result.pr, letters.indexOf(culprit) + 1, "the pull request merged as that commit, not another that contains it");
    assert.deepEqual(main.starts, letters.slice(Math.max(letters.indexOf(culprit) - 1, 1), -1).reverse(), "it goes back from the failure to the first pass, and asks about no commit twice");
  }
});

test("sr-revert: the newest commit is not reverted while a commit before it is untested", async () => {
  const main = world(["a", "b", "c"], { breaks: (name) => name !== "a" });
  main.add("a", "push", ["success"]);
  main.add("b", "push", ["cancelled"]);
  const newest = main.add("c", "push", ["failure", "failure"]);
  const result = await main.once(newest.id);
  assert.deepEqual([result.action, result.sha], ["check", shaOf("b")]);
});

test("sr-revert: a first failure is rerun once whatever its cause, and a retry that passes reverts nothing", async () => {
  const main = world(["a", "b"]);
  main.add("a", "push", ["success"]);
  const flaky = main.add("b", "push", ["failure"]);
  assert.equal((await main.settle(flaky.id)).action, "none");
  assert.deepEqual(main.reruns, ["b"]);
  assert.deepEqual(main.starts, []);
});

test("sr-revert: a second failure with no accessibility finding of its own reverts nothing, whatever the first attempt found", async () => {
  const main = world(["a", "b"], { breaks: (name) => name === "b", finding: () => false });
  main.add("a", "push", ["success"]);
  const infra = main.add("b", "push", ["failure", "failure"], { findings: [true, false] });
  assert.equal((await main.once(infra.id)).action, "none");
});

test("sr-revert: a failure a later commit fixed is left alone", async () => {
  const main = world(["a", "b", "c"], { breaks: (name) => name === "b" });
  main.add("a", "push", ["success"]);
  const broke = main.add("b", "push", ["failure", "failure"]);
  main.add("c", "push", ["success"]);
  assert.equal((await main.once(broke.id)).action, "none");
});

test("sr-revert: a break that a skipped commit fixed is never reverted, and the commit that broke the lane again is", async () => {
  for (const ran of [false, true]) {
    const main = world(["a", "b", "c", "d"], { breaks: (name) => name === "b" || name === "d" });
    main.add("a", "push", ["success"]);
    if (ran) main.add("b", "push", ["failure", "failure"]);
    const newest = main.add("d", "push", ["failure"]);
    const result = await main.settle(newest.id);
    assert.deepEqual([result.action, result.sha, result.before], ["revert", shaOf("d"), shaOf("c")], `b had its own run: ${ran}`);
  }
});

test("sr-revert: a broken commit waits for the run after it, which may hold its fix, and no longer than that", () => {
  const commits = (...states) => states.map((state, index) => ({ sha: String(index), state }));
  const step = (...states) => { const next = decide(commits(...states)); return [next.action, next.commit?.sha]; };
  assert.deepEqual(step("passed", "broken"), ["revert", "1"]);
  assert.deepEqual(step("passed", "broken", "untested"), ["revert", "1"]);
  assert.deepEqual(step("passed", "broken", "untested", "running"), ["none", undefined]);
  assert.deepEqual(step("passed", "broken", "untested", "failed-once"), ["rerun", "3"]);
  assert.deepEqual(step("passed", "broken", "untested", "broken"), ["check", "2"]);
  assert.deepEqual(step("passed", "broken", "broken", "broken", "untested", "running"), ["revert", "1"], "a busy main always has a run going");
  assert.deepEqual(step("passed", "broken", "unclear"), ["revert", "1"]);
  assert.deepEqual(step("passed", "broken", "unclear", "broken"), ["stuck", undefined], "the fix may be in the commit nobody could judge");
});

test("sr-revert: only the first of two broken commits is reverted", async () => {
  const main = world(["a", "b", "c", "d"], { breaks: (name) => name !== "a" });
  main.add("a", "push", ["success"]);
  main.add("b", "push", ["failure", "failure"]);
  const later = main.add("d", "push", ["failure"]);
  const result = await main.settle(later.id);
  assert.deepEqual([result.action, result.sha], ["revert", shaOf("b")]);
  assert.deepEqual(main.starts, ["c"], "c was skipped and could have fixed b's break, so the lane runs there before b is reverted");
});

test("sr-revert: when a skipped commit's own run says nothing, nothing is reverted and the commits it could be are named", async () => {
  for (const conclusion of ["cancelled", "skipped"]) {
    const main = world(["a", "b", "c"], { breaks: (name) => name === "c", dispatched: () => conclusion });
    main.add("a", "push", ["success"]);
    const newest = main.add("c", "push", ["failure", "failure"]);
    assert.equal((await main.settle(newest.id)).action, "stuck");
    assert.deepEqual(main.starts, ["b"], "it is asked once, not for ever");
    assert.equal(main.issues.length, 1);
    assert.ok(main.issues[0].includes(shaOf("b")) && main.issues[0].includes(shaOf("c")) && !main.issues[0].includes(shaOf("a")));
  }
  const main = world(["a", "b", "c", "d"], { breaks: (name) => name !== "a", finding: (name) => name !== "b" });
  main.add("a", "push", ["success"]);
  const newest = main.add("c", "push", ["failure", "failure"]);
  assert.equal((await main.settle(newest.id)).action, "stuck", "the runner failed twice on b");
  assert.deepEqual([main.starts, main.reruns], [["b"], ["b"]]);
  const again = main.add("d", "push", ["failure"]);
  assert.equal((await main.settle(again.id)).action, "stuck");
  assert.deepEqual([main.starts, main.reruns], [["b"], ["b"]], "it starts nothing more");
  assert.equal(main.issues.length, 1, "one issue, brought up to date");
  assert.ok(main.issues[0].includes(`https://run/${again.id}`));
});

test("sr-revert: with a revert of the pull request already there, open or closed, it opens no second one", async () => {
  for (const [state, body, labelled] of [["OPEN", "This reverts #2 so the next release has the lane green again.", true], ["CLOSED", "Reverts o/r#2", true], ["OPEN", "Reverts o/r#2", false]]) {
    const main = world(["a", "b"], { breaks: (name) => name === "b", pulls: [{ number: 50, state, body, labelled }] });
    main.add("a", "push", ["success"]);
    const broke = main.add("b", "push", ["failure", "failure"]);
    assert.equal((await main.once(broke.id)).action, "none", `${state} ${body}`);
  }
  const fixed = world(["a", "b", "c", "d"], { breaks: (name) => name === "b" || name === "d", pulls: [{ number: 50, state: "CLOSED", body: "Reverts o/r#2", labelled: true }] });
  fixed.add("a", "push", ["success"]);
  fixed.add("b", "push", ["failure", "failure"]);
  const later = await fixed.settle(fixed.add("d", "push", ["failure"]).id);
  assert.deepEqual([later.action, later.sha], ["revert", shaOf("d")], "a revert closed because c fixed b hides no later break");
  const other = world(["a", "b"], { breaks: (name) => name === "b", pulls: [{ number: 50, state: "OPEN", body: "Reverts o/r#22", labelled: true }] });
  other.add("a", "push", ["success"]);
  assert.equal((await other.once(other.add("b", "push", ["failure", "failure"]).id)).action, "revert", "#22 is another pull request");
});

test("sr-revert: once the revert is on main, a failure there is rerun, and a second one is left to a person", async () => {
  const pulls = [{ number: 50, state: "MERGED", body: "This reverts #2 so", labelled: true, mergeCommit: { oid: shaOf("d") } }];
  const main = world(["a", "b", "c", "d"], { breaks: (name) => name !== "a", pulls });
  main.add("a", "push", ["success"]);
  main.add("b", "push", ["failure", "failure"]);
  const still = main.add("d", "push", ["failure"]);
  assert.equal((await main.settle(still.id)).action, "stuck");
  assert.deepEqual(main.reruns, ["d"]);
  assert.equal(main.issues.length, 1);
  assert.equal(decide([{ sha: "d", state: "untested" }], { reverted: true }).action, "none");
});

test("sr-revert: a commit that breaks the lane after a revert is found and reverted, whichever commits were skipped", async () => {
  for (const [names, culprit, starts] of [[["a", "b", "d", "e"], "e", ["d"]], [["a", "b", "d", "x", "y", "e"], "e", ["y"]], [["a", "b", "d", "x", "y", "e"], "x", ["y", "x", "d"]]]) {
    const pulls = [{ number: 50, state: "MERGED", body: "This reverts #2 so", labelled: true, mergeCommit: { oid: shaOf("d") } }];
    const main = world(names, { breaks: (name) => name === "b" || names.indexOf(name) >= names.indexOf(culprit), pulls });
    main.add("a", "push", ["success"]);
    main.add("b", "push", ["failure", "failure"]);
    const newest = main.add("e", "push", ["failure"]);
    const result = await main.settle(newest.id);
    assert.deepEqual([result.action, result.sha], ["revert", shaOf(culprit)]);
    assert.equal(result.before, shaOf(names[names.indexOf(culprit) - 1]), "only once the lane passed right before it");
    assert.deepEqual(main.starts, starts);
  }
});

test("sr-revert: a broken commit no merged pull request made is left to a person", async () => {
  const main = world(["a", "b"], { breaks: (name) => name === "b", direct: true });
  main.add("a", "push", ["success"]);
  const broke = main.add("b", "push", ["failure", "failure"]);
  assert.equal((await main.once(broke.id)).action, "stuck");
  assert.match(main.issues[0], /no merged pull request made/);
});

test("sr-revert: a run of another workflow, branch or event decides nothing", async () => {
  for (const more of [{ path: ".github/workflows/ci.yml" }, { head_branch: "probe/x" }, { event: "schedule" }]) {
    const main = world(["a", "b"], { breaks: (name) => name === "b" });
    main.add("a", "push", ["success"]);
    const broke = main.add("b", "push", ["failure", "failure"], more);
    assert.equal((await main.once(broke.id)).action, "none", JSON.stringify(more));
  }
});

test("sr-revert: decide waits for a run that is still going before the failure, and judges nothing with no pass to start from", () => {
  const commits = (...states) => states.map((state, index) => ({ sha: String(index), state }));
  assert.equal(decide(commits("passed", "running", "broken")).action, "none");
  assert.equal(decide(commits("passed", "running", "failed-once")).action, "none", "the earlier commit's retry decides first");
  assert.equal(decide(commits("passed", "failed-once", "running")).action, "rerun", "a newer push's run holds nothing up");
  assert.equal(decide(commits("untested", "broken")).action, "stuck");
  assert.equal(decide(commits("passed", "unclear", "broken")).action, "stuck");
  assert.equal(decide(commits("passed", "untested")).action, "none");
  assert.equal(decide(commits("passed", "untested", "failed-once", "untested", "broken")).action, "check", "it goes back from the failure");
});

test("sr-revert: an attempt that was cancelled is no failure, so the first real one is still rerun", async () => {
  const main = world(["a", "b"], { breaks: (name) => name === "b" });
  main.add("a", "push", ["success"]);
  const covered = main.add("b", "push", ["cancelled", "failure"]);
  assert.equal((await main.once(covered.id)).action, "rerun");
  assert.equal(stateOf([{ event: "push", status: "completed", conclusion: "cancelled" }]).state, "untested");
});

test("sr-revert: a pull request reverts another only by naming it as reverted", () => {
  const pulls = [{ number: 1, body: "Follows #7" }, { number: 2, body: null }, { number: 3, body: "Reverts #77" }, { number: 4, body: "Reverts ourostack/ouro-ui#7\n" }];
  assert.equal(revertOf(pulls, 7).number, 4);
});
