import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { deflateRawSync } from "node:zlib";
import { test } from "node:test";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { badRaise, fold, readMeasured } from "./ceiling-fold.mjs";
import { scratchDir } from "./scratch.mjs";
import { stableGzip } from "../site/e2e/bytes.ts";
import { LOOKBACK, baseReport, effectiveCeiling, judgeSizes as judgeWith, mainBreaches as breachesWith, readBase, readRaises, readZipEntry, reportName, treeBreaches, writeReport } from "./size-gate.mjs";
import * as sizeGate from "./size-gate.mjs";

// These tests judge made-up sizes, so they never read the raise files of the pull request they run in.
const judgeSizes = (sizes, options) => judgeWith(sizes, { raises: {}, own: {}, exact: false, ...options });
const mainBreaches = (sizes, raises = {}) => breachesWith(sizes, raises);

// The docs page's JavaScript as #2747 found it: main had crept to 191,889 bytes, 114 under a ceiling of 192,003, and
// #2747 grew it by 162 bytes without touching site/ (its e2e job 136857850020 read 192,051).
const docs = (bytes, ceiling = 192_003) => ({ "docs initial JavaScript, gzip bytes": { bytes, ceiling, budget: 512 } });

test("a pull request within budget but over a ceiling its base was still under fails, named as a tip", () => {
  const verdict = judgeSizes(docs(192_051), { mode: "pull", base: docs(191_889) });
  assert.equal(verdict.ok, false, "a tip over the ceiling fails the run, whatever its base");
  assert.deepEqual(verdict.failures, ["docs initial JavaScript, gzip bytes: 192051 bytes, 162 more than its base's 191889, within the 512 a pull request may add, but past its ceiling of 192003 for the first time: this pull request tips it over. Update the branch from main once what is ahead of it has merged: its own run then names the raise to set, if it needs one, or make it smaller"]);
  assert.deepEqual(verdict.tips, verdict.failures, "the tip is named in both arrays: the same failure, singled out as the first to cross it");
});

test("a pull request whose base was already over its ceiling fails too, named by that difference, not as a tip", () => {
  const verdict = judgeSizes(docs(192_060), { mode: "pull", base: docs(192_051) });
  assert.equal(verdict.ok, false, "over the ceiling fails whatever its base, not only a pull request that first tips it over");
  assert.deepEqual(verdict.tips, [], "its base was already over: not the first to cross it, so not a tip");
  assert.deepEqual(verdict.failures, ["docs initial JavaScript, gzip bytes: 192060 bytes, 9 more than its base's 192051, within the 512 a pull request may add, but still over its ceiling of 192003: its base was over too. Raise the ceiling with the new measurement and why, or make it smaller"]);
});

test("a base whose bytes equal the ceiling its raises make is not called over", () => {
  const raises = { "docs initial JavaScript, gzip bytes": 100 };
  const verdict = judgeSizes(docs(192_130, 192_003), { mode: "pull", base: docs(192_103, 192_003), raises });
  assert.deepEqual(verdict.tips.length, 1, "the base sat at its raised ceiling, so growing past it is the first crossing");
  assert.match(verdict.failures[0], /past its ceiling of 192103 for the first time/);
  assert.doesNotMatch(verdict.failures[0], /its base was over too/);
});

test("the ceiling a size log prints is the constant plus its raises", () => {
  assert.equal(effectiveCeiling("docs-demo CSS, gzip bytes", 64_662, { "docs-demo CSS, gzip bytes": 119 }), 64_781);
  assert.equal(effectiveCeiling("home CSS, gzip bytes", 100, {}), 100);
});

test("a pull request that grows a size by more than its budget fails, and says by how much it grew", () => {
  const verdict = judgeSizes(docs(191_889 + 4_096), { mode: "pull", base: docs(191_889) });
  assert.equal(verdict.ok, false);
  assert.deepEqual(verdict.failures, ["docs initial JavaScript, gzip bytes: 195985 bytes, 4096 more than its base's 191889, over the 512 a pull request may add. Make it smaller, or raise its ceiling with the new measurement and why"]);
});

test("a pull request that raises a ceiling may grow by the raise as well as its budget", () => {
  const raised = judgeSizes(docs(191_889 + 4_096, 192_003 + 4_096), { mode: "pull", base: docs(191_889) });
  assert.equal(raised.ok, true);
  const tooMuch = judgeSizes(docs(191_889 + 4_096 + 513, 192_003 + 4_096), { mode: "pull", base: docs(191_889) });
  assert.equal(tooMuch.ok, false);
});

test("a pull request shrinking a size passes, and a size its base never measured is judged by its ceiling", () => {
  assert.equal(judgeSizes(docs(150_000), { mode: "pull", base: docs(191_889) }).ok, true);
  const unmeasured = judgeSizes(docs(192_051), { mode: "pull", base: null });
  assert.equal(unmeasured.ok, false);
  assert.match(unmeasured.failures[0], /docs initial JavaScript, gzip bytes: 192051 bytes, over its ceiling of 192003 \(no measurement of the base commit to compare with\)/);
  assert.equal(judgeSizes(docs(191_889), { mode: "pull", base: {} }).ok, true);
});

test("on main a size over its ceiling is a breach to report, not a failed run, and run by hand the ceiling decides", () => {
  const main = judgeSizes(docs(192_051), { mode: "main", base: null });
  assert.equal(main.ok, true);
  assert.deepEqual(mainBreaches(docs(192_051)), ["docs initial JavaScript, gzip bytes: 192051 bytes, over its ceiling of 192003"]);
  assert.deepEqual(mainBreaches(docs(191_889)), []);
  assert.equal(judgeSizes(docs(192_051), { mode: "local", base: null }).ok, false);
});

// A zip as upload-artifact writes one: a stream, so the file's own header records no sizes (flag bit 3), and the central
// directory at the end does.
function zip(name, text) {
  const data = Buffer.from(text);
  const packed = deflateRawSync(data);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(0x0008, 6);
  local.writeUInt16LE(8, 8);
  local.writeUInt16LE(name.length, 26);
  const descriptor = Buffer.alloc(16);
  descriptor.writeUInt32LE(0x08074b50, 0);
  descriptor.writeUInt32LE(packed.length, 8);
  descriptor.writeUInt32LE(data.length, 12);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(0x0008, 8);
  central.writeUInt16LE(8, 10);
  central.writeUInt32LE(packed.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(name.length, 28);
  const body = Buffer.concat([local, Buffer.from(name), packed, descriptor]);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(46 + name.length, 12);
  end.writeUInt32LE(body.length, 16);
  return Buffer.concat([body, central, Buffer.from(name), end]);
}

test("the base's report is the newest artifact named for the size check and the base commit's tree", async () => {
  assert.equal(reportName("closure", "abc123"), "size-closure-abc123");
  assert.equal(readZipEntry(zip("closure.json", '{"a":1}')), '{"a":1}');
  const asked = [];
  const fetch = async (url) => {
    asked.push(url);
    if (url.endsWith("/commits/merge")) return globalThis.Response.json({ commit: { tree: { sha: "mergetree" } }, parents: [{ sha: "base" }] });
    if (url.endsWith("/commits/base")) return globalThis.Response.json({ commit: { tree: { sha: "basetree" } } });
    if (url.includes("/actions/artifacts?name=size-closure-basetree")) {
      return globalThis.Response.json({ artifacts: [
        { id: 1, expired: true, created_at: "2026-11-21T10:00:00Z" },
        { id: 2, expired: false, created_at: "2026-11-21T09:00:00Z" },
        { id: 3, expired: false, created_at: "2026-11-21T08:00:00Z" },
      ] });
    }
    if (url.includes("/actions/artifacts?name=")) return globalThis.Response.json({ total_count: 0, artifacts: [] });
    if (url.endsWith("/actions/artifacts/2/zip")) return new globalThis.Response(zip("closure.json", JSON.stringify(docs(191_889))));
    return new globalThis.Response("not found", { status: 404 });
  };
  const found = await baseReport({ check: "closure", sha: "merge", repo: "o/r", api: "https://api", token: "t", fetch });
  assert.deepEqual(found, { report: docs(191_889), from: "size-closure-basetree", artifact: 2, commit: "base", behind: 0 });
  assert.ok(asked.every((url) => url.startsWith("https://api/repos/o/r/")));

  const none = await baseReport({ check: "patterns", sha: "merge", repo: "o/r", api: "https://api", token: "t", fetch });
  assert.equal(none.report, null);
  assert.match(none.why, /no artifact named size-patterns-basetree/);
});

test("on main, the sizes a commit's tree measured are read from its artifacts, and a check that measured nothing is named", async () => {
  const fetch = async (url) => {
    if (url.endsWith("/commits/main")) return globalThis.Response.json({ commit: { tree: { sha: "maintree" } } });
    if (url.includes("/actions/artifacts?name=size-closure-maintree")) return globalThis.Response.json({ artifacts: [{ id: 7, expired: false, created_at: "2026-11-21T13:30:00Z" }] });
    if (url.includes("/actions/artifacts?name=")) return globalThis.Response.json({ artifacts: [] });
    if (url.endsWith("/actions/artifacts/7/zip")) return new globalThis.Response(zip("closure.json", JSON.stringify(docs(192_051))));
    return new globalThis.Response("not found", { status: 404 });
  };
  const found = await treeBreaches({ checks: ["closure", "patterns"], sha: "main", repo: "o/r", api: "https://api", token: "t", fetch, raises: {} });
  assert.deepEqual(found, { breaches: ["docs initial JavaScript, gzip bytes: 192051 bytes, over its ceiling of 192003"], missing: ["size-patterns-maintree"] });
});

// main's history as GitHub's commits API serves it: each commit's tree and parents, first parent first.
function history(commits, reported) {
  const asked = [];
  const fetch = async (url) => {
    asked.push(url);
    const sha = url.match(/\/commits\/([^/?]+)$/)?.[1];
    if (sha && commits[sha]) return globalThis.Response.json({ sha, commit: { tree: { sha: `${sha}tree` } }, parents: commits[sha].map((parent) => ({ sha: parent })) });
    const name = url.match(/artifacts\?name=([^&]+)/)?.[1];
    if (name) {
      const at = reported.findIndex((sha) => name === `size-closure-${sha}tree`);
      return globalThis.Response.json({ artifacts: at < 0 ? [] : [{ id: 100 + at, expired: false, created_at: "2026-11-21T09:00:00Z" }] });
    }
    const id = url.match(/artifacts\/(\d+)\/zip$/)?.[1];
    if (id) return new globalThis.Response(zip("closure.json", JSON.stringify(docs(191_000 + Number(id)))));
    return new globalThis.Response("not found", { status: 404 });
  };
  return { fetch, asked };
}

test("with no report for the commit a pull request merges into, the base is the nearest first-parent ancestor that has one", async () => {
  // merge -> m0 (main's run still measuring) -> m1 -> m2 (measured). m0's second parent, a side branch, was measured too,
  // and is not main's history.
  const { fetch, asked } = history({ merge: ["m0", "pr"], m0: ["m1", "side"], m1: ["m2"], m2: ["m3"], side: [] }, ["side", "m2"]);
  const found = await baseReport({ check: "closure", sha: "merge", repo: "o/r", api: "https://api", token: "t", fetch });
  assert.deepEqual(found, { report: docs(191_101), from: "size-closure-m2tree", artifact: 101, commit: "m2", behind: 2 });
  assert.ok(!asked.some((url) => url.includes("sidetree")), "a second parent's report is never used");
});

test("beyond LOOKBACK commits back no ancestor's report is used, and the ceilings decide", async () => {
  assert.equal(LOOKBACK, 20);
  const chain = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`m${i}`, [`m${i + 1}`]]));
  const { fetch } = history({ merge: ["m0"], ...chain }, [`m${LOOKBACK}`]);
  const found = await baseReport({ check: "closure", sha: "merge", repo: "o/r", api: "https://api", token: "t", fetch });
  assert.equal(found.report, null);
  assert.match(found.why, /no artifact named size-closure-m0tree, nor for the 19 commits before it on main/);

  const { fetch: near } = history({ merge: ["m0"], ...chain }, [`m${LOOKBACK - 1}`]);
  const last = await baseReport({ check: "closure", sha: "merge", repo: "o/r", api: "https://api", token: "t", fetch: near });
  assert.equal(last.commit, `m${LOOKBACK - 1}`);
  assert.equal(last.behind, LOOKBACK - 1);
});

test("a base taken from an earlier commit is named in each size's line, which says the growth includes the commits between", () => {
  const dir = scratchDir("ouro-size-gate-");
  writeFileSync(join(dir, "base-closure.json"), JSON.stringify(docs(191_889)));
  writeFileSync(join(dir, "base-closure.origin.json"), JSON.stringify({ commit: "abcdef1234567890", behind: 2 }));
  const base = readBase("closure", dir);
  assert.deepEqual(Object.keys(base), ["docs initial JavaScript, gzip bytes"]);
  const verdict = judgeSizes(docs(192_051), { mode: "pull", base });
  assert.match(verdict.lines[0], /162 more than its base's 191889 \(measured at abcdef1, 2 commits before the commit this merges into; the growth includes theirs\)/);

  writeFileSync(join(dir, "base-closure.origin.json"), JSON.stringify({ commit: "abcdef1234567890", behind: 0 }));
  assert.doesNotMatch(judgeSizes(docs(192_051), { mode: "pull", base: readBase("closure", dir) }).lines[0], /measured at/);
});

test("a release pin measures the same as the release before it, so pinning cannot tip a ceiling by gzip noise", () => {
  const page = (tag) => `${"export const a=function(){return 1};".repeat(200)}"npx shadcn@latest add ourostack/ouro-ui/ouro-base#${tag}";`;
  assert.equal(stableGzip(page("v1.3.680"), []), stableGzip(page("v1.3.721"), []));
  assert.equal(stableGzip(page("v1.3.680"), []), stableGzip(page("v9.9.999"), []));
  assert.notEqual(stableGzip(page("v1.3.680"), []), stableGzip(page("v1.3.680") + "x".repeat(500), []));
});

test("two raises stacked in one merge group, each a delta, pass in any order where absolute ceilings failed", () => {
  const dir = scratchDir("ceiling-raises");
  writeFileSync(join(dir, "a.md"), "ceiling-raise: docs initial JavaScript, gzip bytes +82 Card backdrop\n");
  writeFileSync(join(dir, "b.md"), "ceiling-raise: docs initial JavaScript, gzip bytes +57 Menu arrival\nnot a raise line\n");
  const raises = readRaises(dir);
  assert.deepEqual(raises, { "docs initial JavaScript, gzip bytes": 139 });
  const group = docs(192_003 + 139, 192_003);
  assert.equal(judgeSizes(group, { mode: "pull", base: docs(192_003), raises }).ok, true);
  assert.equal(judgeSizes(group, { mode: "pull", base: docs(192_003), raises: {} }).ok, false);
  assert.deepEqual(mainBreaches(group, raises), []);
  assert.equal(mainBreaches(docs(192_003 + 140, 192_003), raises).length, 1);
  assert.deepEqual(readRaises(join(dir, "none")), {});
});

test("a raise line must name a known size, add positive bytes and give a reason", () => {
  assert.equal(badRaise("ceiling-raise: docs-demo CSS, gzip bytes +15 Menu arrival"), null);
  assert.match(badRaise("ceiling-raise: no such size +15 why"), /not a size the gate knows/);
  assert.match(badRaise("ceiling-raise: docs-demo CSS, gzip bytes +0 why"), /positive/);
  assert.match(badRaise("ceiling-raise: docs-demo CSS, gzip bytes +15"), /write it as/);
  const dir = scratchDir("ceiling-raises-bad");
  writeFileSync(join(dir, "a.md"), "ceiling-raise: nope +1 why\n");
  assert.throws(() => readRaises(dir), /not a size the gate knows/);
});

test("fold adds the deltas into the constants and deletes the folded files", () => {
  const root = scratchDir("ceiling-fold");
  mkdirSync(join(root, "site/e2e"), { recursive: true });
  mkdirSync(join(root, "scripts"));
  mkdirSync(join(root, "ceiling-raises"));
  writeFileSync(join(root, "site/e2e/catalog.spec.ts"), "const MEASURED = { voyage: 1 + 2, docs: 204_001 + 529 } as const;\nconst CSS_CEILINGS = { voyage: 63200, docs: 64648, docsPage: 44054, docsShell: 32891 } as const;\n");
  writeFileSync(join(root, "scripts/pattern-size.mjs"), 'export const CEILINGS = {\n  "dashboard-page": { js: 87_617, css: 11_127 + 256 },\n  "settings-page": { js: 106_479, css: 14_586 + 256 },\n};\n');
  writeFileSync(join(root, "ceiling-raises/a.md"), "ceiling-raise: docs-demo CSS, gzip bytes +15 Menu\nceiling-raise: docs initial JavaScript, gzip bytes +7 Card\nceiling-raise: settings-page CSS +4 Select\n");
  writeFileSync(join(root, "ceiling-raises/b.md"), "ceiling-raise: docs-demo CSS, gzip bytes +82 Card\nceiling-raise: dashboard-page JavaScript +3 Focus\n");
  const dir = join(root, "ceiling-raises");
  fold(readRaises(dir), root, dir);
  assert.equal(readFileSync(join(root, "site/e2e/catalog.spec.ts"), "utf8"), "const MEASURED = { voyage: 1 + 2, docs: 204_001 + 529 + 7 } as const;\nconst CSS_CEILINGS = { voyage: 63200, docs: 64648 + 97, docsPage: 44054, docsShell: 32891 } as const;\n");
  assert.match(readFileSync(join(root, "scripts/pattern-size.mjs"), "utf8"), /"dashboard-page": \{ js: 87_617 \+ 3, css: 11_127 \+ 256 \},\n {2}"settings-page": \{ js: 106_479, css: 14_586 \+ 256 \+ 4 \}/);
  assert.deepEqual(readdirSync(dir), []);
});

// #5772 raised two pattern ceilings by 62 and 71 bytes, where its own run measured 61 and 69 (#5787 made them exact): the
// gate passed it, because a raise only ever widened what a pull request may add.
const named = "docs initial JavaScript, gzip bytes";
const recorded = (bytes, raise) => ({ [named]: { bytes, ceiling: 192_003, budget: 512, raise } });

test("a pull request that raises a ceiling by more than its own run measured fails, naming the raise to set", () => {
  const verdict = judgeSizes(docs(192_080), { mode: "pull", base: recorded(192_003, 0), raises: { [named]: 100 }, exact: true });
  assert.equal(verdict.ok, false, "23 bytes of slack under a ceiling this pull request raised");
  assert.deepEqual(verdict.failures, [`${named}: 192080 bytes, under the ceiling of 192103 this pull request raised by 100: 23 bytes of slack. Set the raise to +85, the 77 this run measured and 8 spare`]);
});

test("a raise that matches the run's measurement to the byte passes", () => {
  assert.equal(judgeSizes(docs(192_103), { mode: "pull", base: recorded(192_003, 0), raises: { [named]: 100 }, exact: true }).ok, true);
});

test("a raise passes with up to 16 spare bytes and none short, so a size that shifts a few bytes needs no new raise", () => {
  // #5967 raised a page by the 27 its own run measured. On a main with no room left, the merge queue measured 30.
  const run = (grew, raise, exact) => judgeSizes(docs(192_003 + grew), { mode: "pull", base: recorded(192_003, 0), raises: { [named]: raise }, exact }).ok;
  assert.equal(run(30, 27, false), false, "an exact raise is dropped");
  assert.equal(run(30, 35, false), true, "the raise it is told to set holds");
  for (const grew of [19, 27, 30, 35]) assert.equal(run(grew, 35, true), true, `and its own run still takes it at ${grew}`);
  assert.equal(run(18, 35, true), false, "17 spare is slack");
  assert.equal(run(36, 35, true), false, "one short tips it");
});

test("a raise that only buys growth past the budget is judged by the growth it needs, even far under the ceiling", () => {
  const base = { [named]: { bytes: 196_804, ceiling: 200_000, budget: 512, raise: 0 } };
  const run = (raise) => judgeSizes(docs(197_340, 200_000), { mode: "pull", base, raises: { [named]: raise }, exact: true });
  assert.equal(run(24).ok, true, "536 grown over a 512 budget needs +24");
  assert.equal(run(40).ok, true, "and up to 16 spare");
  assert.deepEqual(run(41).failures, [`${named}: 197340 bytes, under the ceiling of 200041 this pull request raised by 41: 17 bytes of slack. Set the raise to +32, the 24 this run measured and 8 spare`]);
});

test("a raise a pull request did not need at all fails, and says to drop it", () => {
  const verdict = judgeSizes(docs(191_990), { mode: "pull", base: recorded(191_980, 0), raises: { [named]: 100 }, exact: true });
  assert.deepEqual(verdict.failures, [`${named}: 191990 bytes, under the ceiling of 192103 this pull request raised by 100: 100 bytes of slack. Drop the raise: this run measured it under the ceiling without one`]);
});

test("only this pull request's own raise is judged: the raises its base already carried are not", () => {
  const base = recorded(192_053, 50);
  assert.equal(judgeSizes(docs(192_153), { mode: "pull", base, raises: { [named]: 150 }, exact: true }).ok, true, "own raise 100 is exact");
  assert.equal(judgeSizes(docs(192_000), { mode: "pull", base, raises: { [named]: 50 }, exact: true }).ok, true, "no raise of its own: shrinking under the ceiling is fine");
  assert.equal(judgeSizes(docs(192_136), { mode: "pull", base, raises: { [named]: 150 }, exact: true }).ok, false, "own raise 100, measured 83");
});

test("in a merge group a raise with slack passes: a pull request ahead in the group can shrink the size", () => {
  // The group's run measures this pull request on top of the ones ahead of it; one of them shrank the size by 23 bytes,
  // so the raise this pull request's own run measured exactly reads 23 bytes of slack here.
  const group = judgeSizes(docs(192_080), { mode: "pull", base: recorded(192_003, 0), raises: { [named]: 100 }, exact: false });
  assert.equal(group.ok, true);
  assert.deepEqual(group.failures, []);
});

test("exact raises are judged on a pull request's own run only, not in the merge queue or on main", () => {
  assert.equal(sizeGate.exactRaise({ GITHUB_EVENT_NAME: "pull_request" }), true);
  assert.equal(sizeGate.exactRaise({ GITHUB_EVENT_NAME: "merge_group" }), false);
  assert.equal(sizeGate.exactRaise({ GITHUB_EVENT_NAME: "push" }), false);
  assert.equal(sizeGate.exactRaise({}), false);
});

// About 4% of pull request runs have a base report that cannot say the pull request's own raise: it predates raise
// recording, or was measured commits back. The raise files the pull request adds or edits say it instead.
const behind = () => {
  const base = recorded(192_003, 0);
  Object.defineProperty(base, "origin", { value: { commit: "abcdef1234567890", behind: 2 }, enumerable: false });
  return base;
};

test("a base report that records no raise, or was measured commits back, leaves a raise unjudged when the pull request's raise files add none", () => {
  assert.equal(judgeSizes(docs(192_080), { mode: "pull", base: docs(192_003), raises: { [named]: 100 }, own: {}, exact: true }).ok, true, "a report from before raises were recorded");
  assert.equal(judgeSizes(docs(192_080), { mode: "pull", base: behind(), raises: { [named]: 100 }, own: {}, exact: true }).ok, true, "the commits between may have raised it too");
  assert.deepEqual(sizeGate.ownRaises({ [named]: 100 }, { [named]: 100 }), {}, "no raise file added or edited: no raise of its own");
});

test("when the base report records no raise, the raise files the pull request adds name its own raise, and slack under it fails", () => {
  const verdict = judgeSizes(docs(192_080), { mode: "pull", base: docs(192_003), raises: { [named]: 100 }, own: { [named]: 100 }, exact: true });
  assert.deepEqual(verdict.failures, [`${named}: 192080 bytes, under the ceiling of 192103 this pull request raised by 100: 23 bytes of slack. Set the raise to +85, the 77 this run measured and 8 spare`]);
  const own = sizeGate.ownRaises({ [named]: 150 }, { [named]: 50 });
  assert.deepEqual(own, { [named]: 100 }, "the raise its base already carried is not its own");
  assert.equal(judgeSizes(docs(192_136), { mode: "pull", base: docs(192_053), raises: { [named]: 150 }, own, exact: true }).ok, false, "own raise 100, measured 83");
});

test("when the base report cannot say, a raise the pull request's raise files make exact passes", () => {
  for (const base of [docs(192_003), behind()]) {
    assert.equal(judgeSizes(docs(192_103), { mode: "pull", base, raises: { [named]: 100 }, own: { [named]: 100 }, exact: true }).ok, true);
  }
});

test("in a merge group a raise with slack passes, whatever the pull request's raise files say", () => {
  for (const base of [docs(192_003), behind()]) {
    assert.equal(judgeSizes(docs(192_080), { mode: "pull", base, raises: { [named]: 100 }, own: { [named]: 100 }, exact: false }).ok, true);
  }
});

test("a pull request's own raises are read from the raise files it adds or edits since the commit it merges into", () => {
  const into = "b".repeat(40);
  const files = {
    [into]: { "ceiling-raises/a.md": `ceiling-raise: ${named} +50 Card\n`, "ceiling-raises/old.md": `ceiling-raise: ${named} +5 Previous\n` },
    HEAD: { "ceiling-raises/a.md": `ceiling-raise: ${named} +50 Card\nceiling-raise: ${named} +30 Menu\n`, "ceiling-raises/b.md": `ceiling-raise: ${named} +70 Thumb\n` },
  };
  const calls = [];
  const git = (args) => {
    calls.push(args.join(" "));
    if (args[0] === "cat-file" && args[1] === "-e") return "";
    // A shallow checkout of the merge commit has no history to find a merge base in, but its commit names its parents.
    if (args[0] === "merge-base") throw Object.assign(new Error("no merge base"), { status: 1 });
    if (args[0] === "cat-file" && args[1] === "-p") return `tree t\nparent ${into}\nparent ${"c".repeat(40)}\n\nMerge\n`;
    if (args[0] === "diff") return "M\0ceiling-raises/a.md\0A\0ceiling-raises/b.md\0D\0ceiling-raises/old.md\0";
    if (args[0] === "show") {
      const [commit, path] = args[1].split(":");
      if (!(path in files[commit])) throw new Error("no such path");
      return files[commit][path];
    }
    throw new Error(`unexpected git ${args.join(" ")}`);
  };
  assert.deepEqual(sizeGate.gitOwnRaises(into, git), { [named]: 95 });
  assert.ok(calls.includes(`diff --no-renames --name-status -z ${into} HEAD -- ceiling-raises/`), calls.join("\n"));
});

test("a report records each size's raises beside its ceiling, so the next pull request's base knows them", () => {
  const dir = scratchDir("ouro-size-gate-");
  writeReport("closure", docs(192_051), dir, { [named]: 48 });
  assert.equal(JSON.parse(readFileSync(join(dir, "closure.json"), "utf8"))[named].raise, 48);
  writeReport("closure", docs(192_051), dir, {});
  assert.equal(JSON.parse(readFileSync(join(dir, "closure.json"), "utf8"))[named].raise, 0);
});

function baseFixture(reports) {
  const dir = scratchDir("size-base-");
  const calls = [];
  const lines = [];
  const commits = { merge: ["into", "head"], into: ["older"], older: [] };
  const fetch = async (url) => {
    const path = new globalThis.URL(url);
    const name = path.searchParams.get("name");
    calls.push(name ?? path.pathname);
    const sha = path.pathname.split("/").at(-1);
    if (commits[sha]) return globalThis.Response.json({ commit: { tree: { sha: `${sha}tree` } }, parents: commits[sha].map((sha) => ({ sha })) });
    if (name) return globalThis.Response.json({ artifacts: reports[name] ? [{ id: name, expired: false }] : [] });
    const id = path.pathname.split("/").at(-2);
    assert.ok(reports[id], url);
    return new globalThis.Response(zip("sizes.json", JSON.stringify(reports[id])));
  };
  const run = (args) => {
    calls.push(args.join(" "));
    if (args[0] === "cat-file") throw Object.assign(new Error("shallow"), { status: 128 });
    if (args[0] === "fetch") return "";
    if (args[0] === "merge-base") return "into";
    if (args[0] === "diff") return "A\0ceiling-raises/pr.md\0";
    if (args[0] === "show" && args[1] === "HEAD:ceiling-raises/pr.md") return `ceiling-raise: ${named} +100 Card`;
    throw new Error(`unexpected git ${args.join(" ")}`);
  };
  const github = { sha: "merge", repo: "o/r", api: "https://api", token: "t", fetch };
  const write = (checks, options = {}) => sizeGate.writeBaseReports(checks, github, { dir, run, exact: true, log: (line) => lines.push(line), ...options });
  return { dir, calls, lines, write, run, github };
}

test("direct base reports including a zero raise need no Git, even when another check has no report", async () => {
  const report = { ...recorded(192_003, 0), other: { ...docs(100)[named], raise: 42 } };
  const { dir, calls, lines, write } = baseFixture({ "size-patterns-intotree": report });
  await write(["patterns", "missing"]);
  assert.deepEqual(calls.filter((call) => !call.startsWith("/") && !call.startsWith("size-")), []);
  assert.equal(calls.filter((call) => call.endsWith("/commits/merge")).length, 1);
  assert.deepEqual(readBase("patterns", dir), report);
  assert.equal(sizeGate.readOwnRaises(dir), null);
  assert.equal(readBase("missing", dir), null);
  assert.match(lines.join("\n"), /No base sizes for missing.*ceilings/);
  const options = { mode: "pull", raises: { [named]: 100 }, exact: true };
  const verdict = judgeSizes(docs(192_080), { ...options, base: readBase("patterns", dir), own: null });
  assert.deepEqual(verdict, judgeSizes(docs(192_080), { ...options, base: report, own: { [named]: 100 } }));
  assert.match(verdict.failures[0], /23 bytes of slack/);
});

test("mixed checks use one raise diff against the merge parent only after reading the reports", async () => {
  const mixed = { another: recorded(1, 0)[named], ...docs(192_003) };
  const reports = { "size-closure-intotree": recorded(192_003, 0), "size-page-css-intotree": mixed, "size-shell-css-oldertree": recorded(192_003, 0) };
  for (const checks of [["page-css"], ["shell-css"], ["closure", "page-css", "shell-css"]]) {
    const { dir, calls, write } = baseFixture(reports);
    await write(checks);
    assert.deepEqual(calls.filter((call) => call.startsWith("fetch ")), ["fetch --quiet --no-tags --depth=1 origin into"]);
    assert.ok(calls.findIndex((call) => call.startsWith("cat-file")) > calls.findLastIndex((call) => call.endsWith("/zip")));
    assert.deepEqual(sizeGate.readOwnRaises(dir), { [named]: 100 });
    for (const check of checks) {
      const base = readBase(check, dir);
      if (check === "shell-css") assert.deepEqual(base.origin, { commit: "older", behind: 1 });
      const options = { mode: "pull", raises: { [named]: 100 }, exact: true, base };
      // Over an older base the raise is read for the advice alone, so shell-css is measured over its ceiling.
      const [bytes, failure] = check === "shell-css" ? [192_110, /Set its raise in ceiling-raises\/ to \+115, the 107 it needs/] : [192_080, /23 bytes of slack/];
      const verdict = judgeSizes(docs(bytes), { ...options, own: sizeGate.readOwnRaises(dir) });
      assert.deepEqual(verdict, judgeSizes(docs(bytes), { ...options, own: { [named]: 100 } }));
      assert.match(verdict.failures[0], failure);
    }
  }
  const group = baseFixture(reports);
  await group.write(["page-css", "shell-css"], { exact: false });
  assert.equal(group.calls.some((call) => call.startsWith("cat-file")), false);
  assert.equal(readBase("shell-css", group.dir).origin.behind, 1);
});

test("a stalled artifact body cannot hide a sibling report or use up the Git fallback's time", async (t) => {
  const { dir, lines, write, run, github } = baseFixture({ "size-page-css-intotree": docs(192_003), "size-closure-intotree": docs(1) });
  const timer = new globalThis.AbortController();
  let elapsed = 0;
  t.mock.method(globalThis.AbortSignal, "timeout", (ms) => {
    assert.ok(ms > 0 && ms < 120_000);
    elapsed = ms;
    return timer.signal;
  });
  const original = github.fetch;
  github.fetch = async (url, { signal }) => {
    if (!url.endsWith("/size-closure-intotree/zip")) return original(url);
    return {
      ok: true,
      arrayBuffer: () => new Promise((_, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason));
        globalThis.setImmediate(() => timer.abort(new Error("body deadline")));
      }),
    };
  };
  const limits = [];
  await write(["closure", "page-css"], {
    now: () => elapsed,
    run: (args, timeout) => {
      limits.push(elapsed + timeout);
      elapsed += 10;
      return run(args);
    },
  });
  assert.equal(readBase("closure", dir), null);
  assert.match(lines.join("\n"), /No base sizes for closure.*body deadline.*ceilings/);
  assert.deepEqual(readBase("page-css", dir), docs(192_003));
  assert.deepEqual(sizeGate.readOwnRaises(dir), { [named]: 100 });
  assert.ok(limits.length > 1 && limits[0] < 120_000 && limits[0] > elapsed);
  assert.equal(new Set(limits).size, 1, "Git uses what remains, not a fresh timeout for each command");
});

test("a failed Git file read does not publish partial raises or discard a good base", async () => {
  const { dir, lines, write, run } = baseFixture({ "size-closure-intotree": docs(192_003) });
  await write(["closure"], {
    run: (args) => {
      if (args[0] === "diff") return "A\0ceiling-raises/pr.md\0M\0ceiling-raises/edited.md\0";
      if (args[0] === "show" && args[1].endsWith("edited.md")) throw Object.assign(new Error("read timed out"), { code: "ETIMEDOUT" });
      return run(args);
    },
  });
  assert.deepEqual(readBase("closure", dir), docs(192_003));
  assert.equal(sizeGate.readOwnRaises(dir), null);
  assert.match(lines.join("\n"), /No own raises read.*git show.*read timed out/);
});

test("a required Git timeout fails exact raises only for rows that need the diff", async () => {
  const row = { bytes: 95, ceiling: 100, budget: 10 };
  const reports = {
    "size-stale-oldertree": { [named]: { ...row, raise: 0 } },
    "size-legacy-intotree": { [named]: row },
    "size-direct-intotree": { [named]: { ...row, raise: 30 } },
  };
  const { dir, write, run } = baseFixture(reports);
  const checks = ["stale", "legacy", "direct", "missing"];
  const judge = (check, exact = true, bytes = 101) =>
    judgeWith({ [named]: { ...row, bytes } }, { mode: "pull", exact, raises: { [named]: 30 }, base: readBase(check, dir), own: sizeGate.readOwnRaises(dir) });
  const timeout = (args) => {
    if (args[0] === "fetch") throw Object.assign(new Error("git fetch timed out"), { code: "ETIMEDOUT" });
    return run(args);
  };
  await write(checks, { run: (args) => (args[0] === "show" ? `ceiling-raise: ${named} +30 Card` : run(args)) });
  assert.equal(judge("stale").ok, true, "an older base cannot call it slack");
  assert.match(judge("legacy").failures[0], /24 bytes of slack/);
  await write(checks, { run: timeout });
  assert.equal(sizeGate.readOwnRaises(dir), null, "the prior comparison must not survive");
  for (const check of ["stale", "legacy"]) {
    assert.match(judge(check).failures[0], /cannot verify.*ceiling raise/);
    assert.equal(judge(check, false).ok, true);
  }
  assert.equal(judge("direct").ok, true);
  assert.equal(judge("missing").ok, true);
  assert.match(judge("missing", true, 131).failures[0], /over its ceiling of 130/);
  await write(checks, { run: (args) => (args[0] === "diff" ? "" : run(args)) });
  assert.deepEqual(sizeGate.readOwnRaises(dir), {});
  assert.equal(judge("stale").ok, true, "a completed empty comparison proves no raise");
  delete reports["size-stale-oldertree"];
  await write(checks, { run: timeout });
  assert.equal(readBase("stale", dir), null, "a missing report must not reuse an earlier measurement");
  assert.equal(judge("stale").ok, true);
  assert.match(judge("legacy").failures[0], /cannot verify.*ceiling raise/);
});

test("exhausting the base deadline never starts an unlimited Git command", async () => {
  const { dir, calls, lines, write, run } = baseFixture({ "size-closure-oldertree": recorded(192_003, 0) });
  let elapsed = 0;
  await write(["closure"], {
    now: () => elapsed,
    run: (args, timeout) => {
      if (args[0] === "fetch") elapsed += timeout;
      return run(args);
    },
  });
  assert.equal(calls.some((call) => call.startsWith("merge-base")), false);
  assert.equal(readBase("closure", dir).origin.behind, 1);
  assert.equal(sizeGate.readOwnRaises(dir), null);
  assert.match(lines.join("\n"), /No own raises read.*git merge-base.*deadline/);
  const verdict = judgeWith(docs(192_101), { mode: "pull", base: readBase("closure", dir), own: sizeGate.readOwnRaises(dir), raises: { [named]: 100 }, exact: true });
  assert.match(verdict.failures[0], /cannot verify.*ceiling raise/);
});

const docsDemoCss = "docs-demo CSS, gzip bytes";
const cssSize = (bytes, ceiling = 66_368, raise) => ({ [docsDemoCss]: { bytes, ceiling, budget: 512, ...(raise === undefined ? {} : { raise }) } });

test("concurrent raising pull requests on a base with unused headroom may raise by their exact growth so they stack cleanly", () => {
  // #6554 (+185) and #6254 (+25) on main at 572a5e5 (66,361 measured against 66,368 ceiling, 7 B of headroom):
  // forcing each to subtract the same 7 B (+178 and +18) leaves the stacked group 6 B over its ceiling.
  const base = cssSize(66_361, 66_368, 0);
  assert.equal(judgeSizes(cssSize(66_546), { mode: "pull", base, raises: { [docsDemoCss]: 185 }, exact: true }).ok, true, "PR A exact growth +185 passes");
  assert.equal(judgeSizes(cssSize(66_546), { mode: "pull", base, raises: { [docsDemoCss]: 178 }, exact: true }).ok, false, "PR A minimum +178 spends the room main had left");
  assert.deepEqual(
    judgeSizes(cssSize(66_546), { mode: "pull", base, raises: { [docsDemoCss]: 202 }, exact: true }).failures,
    [`${docsDemoCss}: 66546 bytes, under the ceiling of 66570 this pull request raised by 202: 17 bytes of slack. Set the raise to +193, the 185 this run measured and 8 spare`],
  );
  assert.equal(judgeSizes(cssSize(66_386), { mode: "pull", base, raises: { [docsDemoCss]: 25 }, exact: true }).ok, true, "PR B exact growth +25 passes");
  assert.equal(judgeSizes(cssSize(66_386), { mode: "pull", base, raises: { [docsDemoCss]: 18 }, exact: true }).ok, false, "PR B minimum +18 spends it too");
  assert.deepEqual(
    judgeSizes(cssSize(66_386), { mode: "pull", base, raises: { [docsDemoCss]: 42 }, exact: true }).failures,
    [`${docsDemoCss}: 66386 bytes, under the ceiling of 66410 this pull request raised by 42: 17 bytes of slack. Set the raise to +33, the 25 this run measured and 8 spare`],
  );
  // Stacked merge group (66,361 + 209 = 66,570): growth raises (+185 + +25 = +210) pass and keep main green;
  // headroom-subtracted raises (+178 + +18 = +196) fail both merge_group and main.
  assert.equal(judgeSizes(cssSize(66_570), { mode: "pull", base, raises: { [docsDemoCss]: 210 }, exact: false }).ok, true);
  assert.deepEqual(mainBreaches(cssSize(66_570), { [docsDemoCss]: 210 }), []);
  assert.equal(judgeSizes(cssSize(66_570), { mode: "pull", base, raises: { [docsDemoCss]: 196 }, exact: false }).ok, false);
  assert.equal(mainBreaches(cssSize(66_570), { [docsDemoCss]: 196 }).length, 1);
});

// #7222's home page (#7247): 62,939 bytes on main under a ceiling of 62,989, and #7222 grew it by 253. Raised by the 203 it
// was over, it passed alone, and the bytes #7216 added ahead of it in the queue got it dropped.
const homeRun = (bytes, { was = 62_939, raise = 0, ...options } = {}) => judgeSizes(cssSize(bytes, 62_989), { mode: "pull", base: cssSize(was, 62_989, 0), raises: { [docsDemoCss]: raise }, ...options });

test("a pull request that tips a ceiling is told its full growth, a raise its own run accepts and bytes ahead of it cannot tip", () => {
  assert.match(homeRun(63_192, { exact: true }).failures[0], /this pull request tips it over\. Set its raise in ceiling-raises\/ to \+261, the 253 it needs and 8 spare, and say why, or make it smaller$/);
  assert.equal(homeRun(63_192, { raise: 261, exact: true }).ok, true);
  for (const ahead of [1, 15, 50]) {
    assert.equal(homeRun(63_192 + ahead, { was: 62_939 + ahead, raise: 261 }).ok, true, `that raise holds with ${ahead} bytes ahead`);
    assert.equal(homeRun(63_192 + ahead, { was: 62_939 + ahead, raise: 203 }).ok, false, `the bare minimum fails with ${ahead} bytes ahead`);
  }
  assert.match(homeRun(63_200, { raise: 203, exact: true }).failures[0], /to \+269, the 261 it needs and 8 spare/, "the total to set, not the difference");
});

test("a raise short of the pull request's full growth fails its own run, before the merge queue can drop it", () => {
  assert.deepEqual(homeRun(63_192, { raise: 203, exact: true }).failures, [`${docsDemoCss}: 63192 bytes, 253 more than its base's 62939, under its ceiling of 63192, but its raise of +203 is 50 bytes short of its full growth, so bytes added ahead of it in the merge queue could tip it. Set the raise to +261, that growth and 8 spare`]);
  assert.equal(homeRun(63_192, { raise: 252, exact: true }).ok, false, "1 byte short");
  assert.equal(homeRun(63_192, { raise: 253, exact: true }).ok, true);
  assert.equal(judgeSizes(cssSize(1_028, 1_030), { mode: "pull", base: cssSize(988, 1_000, 0), exact: true }).ok, true, "a ceiling raised by its constant has no raise file to correct");
  assert.equal(homeRun(63_192, { raise: 203 }).ok, true, "a merge group and fresh-main do not judge the raise");
});

test("only a pull request's own run names a raise, and never one it would then reject", () => {
  // In a group, 30 bytes ahead tip a growth of 40 that fits alone. Its own run would call a raise of 40 slack.
  const group = homeRun(63_009, { was: 62_969 });
  assert.match(group.failures[0], /tips it over\. Update the branch from main once what is ahead of it has merged: its own run then names the raise to set, if it needs one, or make it smaller$/);
  assert.match(homeRun(62_979, { raise: 40, exact: true }).failures[0], /Drop the raise/);
  const stale = cssSize(62_939, 62_989, 0);
  Object.defineProperty(stale, "origin", { value: { commit: "abcdef1234567890", behind: 2 }, enumerable: false });
  assert.match(homeRun(63_192, { base: stale, exact: true }).failures[0], /to \+261, the 253 it needs and 8 spare/);
  assert.match(homeRun(63_192, { base: stale, own: null, exact: true }).failures[0], /Raise the ceiling with the new measurement and why, or make it smaller$/);
  // The constant was lowered under the size: no raise fixes that, so none is named.
  assert.match(judgeSizes(cssSize(90, 80), { mode: "pull", base: cssSize(70, 100, 0), exact: true }).failures[0], /Raise the ceiling with the new measurement and why/);
});

// #7355's home page (#7440): under a ceiling of 63,207, it grew 63,186 bytes on main by 104. The commits between the older
// base and the one merged into may have grown the size, shrunk it or left it alone.
test("a raise that passes over the commit merged into passes over a base measured commits before it, whatever they changed", () => {
  const run = (was, raise, stale) => {
    const base = cssSize(was, 63_207, 0);
    if (stale) Object.defineProperty(base, "origin", { value: { commit: "abcdef1234567890", behind: 1 }, enumerable: false });
    return judgeSizes(cssSize(63_290, 63_207), { mode: "pull", base, raises: { [docsDemoCss]: raise }, own: { [docsDemoCss]: raise }, exact: true });
  };
  for (const raise of [104, 112, 120]) {
    assert.equal(run(63_186, raise, false).ok, true);
    for (const older of [63_086, 63_186, 63_286]) assert.equal(run(older, raise, true).ok, true, `+${raise} over an older base of ${older}`);
  }
  // Growth over the 512 budget needs a raise under the ceiling too: 24 for 536 bytes, though an older base shows only 436.
  const roomy = (was, stale) => {
    const base = cssSize(was, 200_000, 0);
    if (stale) Object.defineProperty(base, "origin", { value: { commit: "abcdef1234567890", behind: 1 }, enumerable: false });
    return judgeSizes(cssSize(197_340, 200_000), { mode: "pull", base, raises: { [docsDemoCss]: 24 }, own: { [docsDemoCss]: 24 }, exact: true }).ok;
  };
  assert.equal(roomy(196_804, false), true);
  assert.equal(roomy(196_904, true), true);
  assert.match(run(63_186, 121, false).failures[0], /: 17 bytes of slack\. Set the raise to \+112, the 104 this run measured and 8 spare$/, "a direct base still fails slack");
  assert.match(run(63_086, 0, true).failures[0], /to \+212, the 204 it needs and 8 spare, and say why \(that growth includes other commits', so a run compared with the commit it merges into may name another figure\)/);
});

test("exact-raise still rejects unneeded raises and slack above a base already over ceiling", () => {
  // Still under base ceiling and within budget: Drop the raise even though grew > 0.
  const base = cssSize(66_361, 66_368, 0);
  assert.deepEqual(
    judgeSizes(cssSize(66_365), { mode: "pull", base, raises: { [docsDemoCss]: 4 }, exact: true }).failures,
    [`${docsDemoCss}: 66365 bytes, under the ceiling of 66372 this pull request raised by 4: 4 bytes of slack. Drop the raise: this run measured it under the ceiling without one`],
  );
  // Stale base (behind > 0): the growth includes other commits', so no raise is judged.
  const stale = cssSize(66_350, 66_368, 0);
  Object.defineProperty(stale, "origin", { value: { commit: "abcdef1234567890", behind: 2 }, enumerable: false });
  assert.equal(judgeSizes(cssSize(66_386), { mode: "pull", base: stale, raises: { [docsDemoCss]: 18 }, own: { [docsDemoCss]: 18 }, exact: true }).ok, true);
  assert.deepEqual(
    judgeSizes(cssSize(66_386), { mode: "pull", base: stale, raises: { [docsDemoCss]: 53 }, own: { [docsDemoCss]: 53 }, exact: true }).failures,
    [],
  );
  // Base already over ceiling: cap is bytes - baseCeiling (+32 > grew +20), and more than 16 over it is slack.
  const overBase = cssSize(66_380, 66_368, 0);
  assert.equal(judgeSizes(cssSize(66_400), { mode: "pull", base: overBase, raises: { [docsDemoCss]: 32 }, exact: true }).ok, true);
  assert.deepEqual(
    judgeSizes(cssSize(66_400), { mode: "pull", base: overBase, raises: { [docsDemoCss]: 49 }, exact: true }).failures,
    [`${docsDemoCss}: 66400 bytes, under the ceiling of 66417 this pull request raised by 49: 17 bytes of slack. Set the raise to +40, the 32 this run measured and 8 spare`],
  );
});

test("fold applies shared ceiling keys once and tightens to measured bytes across shrink-then-grow cycles", () => {
  const root = scratchDir("ceiling-fold-tighten");
  mkdirSync(join(root, "site/e2e"), { recursive: true });
  mkdirSync(join(root, "scripts"));
  mkdirSync(join(root, "ceiling-raises"));
  const catalogPath = join(root, "site/e2e/catalog.spec.ts");
  const patternsPath = join(root, "scripts/pattern-size.mjs");
  const dir = join(root, "ceiling-raises");

  // Shared keys (home + nautilus -> CSS_CEILINGS.voyage) fold with max, never doubled.
  writeFileSync(catalogPath, "const MEASURED = { voyage: 297_660, docs: 204_001 + 529 } as const;\nconst CSS_CEILINGS = { voyage: 61588, docs: 66368, docsPage: 44054, docsShell: 32891 } as const;\n");
  writeFileSync(patternsPath, 'export const CEILINGS = {\n  "dashboard-page": { js: 87_617, css: 11_127 + 256 },\n  "settings-page": { js: 106_479, css: 14_586 + 256 },\n};\n');
  writeFileSync(join(dir, "a.md"), "ceiling-raise: home CSS, gzip bytes +62 Shared rule\nceiling-raise: nautilus CSS, gzip bytes +62 Shared rule\n");
  fold(readRaises(dir), root, dir);
  assert.match(readFileSync(catalogPath, "utf8"), /voyage: 61588 \+ 62,/);
  assert.deepEqual(readdirSync(dir), []);

  // Shrink-then-grow cycle: after a 500 B shrink (66,368 -> 65,868) and two stacked raising PRs (+520 and +510,
  // measuring 66,898), tightening folds raises and reclaims all 500 B of preserved headroom (67,398 -> 66,898).
  writeFileSync(catalogPath, "const MEASURED = { voyage: 297_660, docs: 204_001 + 529 } as const;\nconst CSS_CEILINGS = { voyage: 61588, docs: 66368, docsPage: 44054, docsShell: 32891 } as const;\n");
  writeFileSync(join(dir, "pr-a.md"), "ceiling-raise: docs-demo CSS, gzip bytes +520 Feature A\n");
  writeFileSync(join(dir, "pr-b.md"), "ceiling-raise: docs-demo CSS, gzip bytes +510 Feature B\nceiling-raise: home initial JavaScript, gzip bytes +200 Feature B\n");
  const reportsDir = scratchDir("ceiling-fold-reports");
  writeReport("closure", {
    "home initial JavaScript, gzip bytes": { bytes: 298_360, ceiling: 298_172, budget: 512 },
    "nautilus initial JavaScript, gzip bytes": { bytes: 298_300, ceiling: 298_172, budget: 512 },
    "docs initial JavaScript, gzip bytes": { bytes: 204_000, ceiling: 204_530, budget: 512 },
  }, reportsDir, {});
  writeReport("page-css", {
    "home CSS, gzip bytes": { bytes: 61_650, ceiling: 61_588, budget: 512 },
    "nautilus CSS, gzip bytes": { bytes: 61_650, ceiling: 61_588, budget: 512 },
    "docs CSS, gzip bytes": { bytes: 56_000, ceiling: 66_368, budget: 512 },
    "docs-demo CSS, gzip bytes": { bytes: 66_898, ceiling: 66_368, budget: 512 },
  }, reportsDir, {});
  writeReport("shell-css", {
    // Missing accessibility-evidence on purpose: shared docsPage must NOT tighten when a sibling is unmeasured.
    "badge CSS, gzip bytes": { bytes: 43_000, ceiling: 44_054, budget: 512 },
    "message-list CSS, gzip bytes": { bytes: 43_000, ceiling: 44_054, budget: 512 },
    "composed-surface CSS, gzip bytes": { bytes: 43_500, ceiling: 44_054, budget: 512 },
    "docs-shell CSS, gzip bytes": { bytes: 32_500, ceiling: 32_891, budget: 512 },
  }, reportsDir, {});
  writeFileSync(join(reportsDir, "base-page-css.json"), JSON.stringify({ "docs-demo CSS, gzip bytes": { bytes: 1 } }));
  writeFileSync(join(reportsDir, "own-raises.json"), JSON.stringify({ "docs-demo CSS, gzip bytes": 1 }));
  const measured = readMeasured(reportsDir);
  assert.equal(measured["docs-demo CSS, gzip bytes"], 66_898, "readMeasured reads check reports and ignores base/own files");

  fold(readRaises(dir), root, dir, { measured });
  const after = readFileSync(catalogPath, "utf8");
  assert.equal(
    after,
    // voyage JS folded +200 then tightened to maxMeasured - MARGIN (298,360 - 512 = 297,848); docs JS tightened on pure shrink;
    // voyage CSS measured over ceiling (61,650 > 61,588) never silently raised; docs CSS tightened to 66,898 (reclaiming 500 B);
    // docsPage untightened (missing sibling); docsShell tightened to 32,500 on pure shrink.
    "const MEASURED = { voyage: 297848, docs: 204000 } as const;\nconst CSS_CEILINGS = { voyage: 61588, docs: 66898, docsPage: 44054, docsShell: 32500 } as const;\n",
  );
  assert.deepEqual(readdirSync(dir), []);

  // Without raises, MEASURED.voyage keeps its MARGIN when measured equals it and reclaims shrinks below it.
  writeFileSync(catalogPath, "const MEASURED = { voyage: 297_660, docs: 204_001 + 529 } as const;\nconst CSS_CEILINGS = { voyage: 61588, docs: 66898, docsPage: 44054, docsShell: 32500 } as const;\n");
  fold({}, root, dir, { measured: { "home initial JavaScript, gzip bytes": 297_660, "nautilus initial JavaScript, gzip bytes": 297_600 } });
  assert.match(readFileSync(catalogPath, "utf8"), /voyage: 297_660,/);
  fold({}, root, dir, { measured: { "home initial JavaScript, gzip bytes": 295_000, "nautilus initial JavaScript, gzip bytes": 294_900 } });
  assert.match(readFileSync(catalogPath, "utf8"), /voyage: 295000,/);

  // Precedence: `*` binds tighter than `+` (`100 + 2 * 1024 === 2148`, not `102 * 1024`).
  writeFileSync(catalogPath, "const MEASURED = { voyage: 295000, docs: 100 + 2 * 1024 } as const;\nconst CSS_CEILINGS = { voyage: 61588, docs: 66898, docsPage: 44054, docsShell: 32500 } as const;\n");
  fold({}, root, dir, { measured: { "docs initial JavaScript, gzip bytes": 2148 } });
  assert.match(readFileSync(catalogPath, "utf8"), /docs: 100 \+ 2 \* 1024/, "exact match keeps expression untouched");
  fold({}, root, dir, { measured: { "docs initial JavaScript, gzip bytes": 2100 } });
  assert.match(readFileSync(catalogPath, "utf8"), /docs: 2100/, "smaller measurement tightens expression");
});
