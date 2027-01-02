import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { deflateRawSync } from "node:zlib";
import { test } from "node:test";
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { badRaise, fold, readMeasured } from "./ceiling-fold.mjs";
import { scratchDir } from "./scratch.mjs";
import { CEILINGS } from "./pattern-size.mjs";
import { readCeilings } from "./size-budget.mjs";
import { readScriptCeilings } from "./size-early.mjs";
import { stableGzip } from "../site/e2e/bytes.ts";
import { FROZEN, IN_FLIGHT, LOOKBACK, baseReport, effectiveCeiling, exactBase, judgeRun, judgeSizes as judgeWith, mainBreaches, ownRun, parseRaises, raisesAt, readBase, readRaises, readZipEntry, reportName, settle, treeBreaches, writeBaseReports, writeReport } from "./size-gate.mjs";

// These tests judge made-up sizes, so they never read the raise files of the pull request they run in.
const judgeSizes = (sizes, options) => judgeWith(sizes, { raises: {}, own: false, ...options });

// The docs page's JavaScript as #2747 found it: main had crept to 191,889 bytes, 114 under a ceiling of 192,003, and
// #2747 grew it by 162 bytes without touching site/ (its e2e job 136857850020 read 192,051).
const docs = (bytes, ceiling = 192_003) => ({ "docs initial JavaScript, gzip bytes": { bytes, ceiling, budget: 512 } });
/** main's report of that page: under `settled`, its exact ceiling. */
const main = (bytes, settled = 192_003) => ({ "docs initial JavaScript, gzip bytes": { bytes, ceiling: 192_003, budget: 512, settled, raises: {} } });

test("a pull request within budget but over a ceiling its base was still under fails, named as a tip", () => {
  const verdict = judgeSizes(docs(192_051), { mode: "pull", base: main(191_889) });
  assert.equal(verdict.ok, false, "a tip over the ceiling fails the run, whatever its base");
  assert.deepEqual(verdict.failures, ["docs initial JavaScript, gzip bytes: 192051 bytes, 162 more than its base's 191889, within the 512 a pull request may add, but past its ceiling of 192003 for the first time: this pull request tips it over. Update the branch from main once what is ahead of it has merged: its own run then names the raise to write, if it needs one, or make it smaller"]);
  assert.deepEqual(verdict.tips, verdict.failures, "the tip is named in both arrays: the same failure, singled out as the first to cross it");
});

test("a pull request whose base was already over its ceiling fails too, named by that difference, not as a tip", () => {
  const verdict = judgeSizes(docs(192_060), { mode: "pull", base: main(192_051) });
  assert.equal(verdict.ok, false, "over the ceiling fails whatever its base, not only a pull request that first tips it over");
  assert.deepEqual(verdict.tips, [], "its base was already over: not the first to cross it, so not a tip");
  assert.deepEqual(verdict.failures, ["docs initial JavaScript, gzip bytes: 192060 bytes, 9 more than its base's 192051, within the 560 a pull request may add, but still over its ceiling of 192003: its base was over too. Update the branch from main once what is ahead of it has merged: its own run then names the raise to write, if it needs one, or make it smaller"]);
});
test("the ceiling a size log prints is the constant, the older figures and every up to in full", () => {
  assert.equal(effectiveCeiling("docs-demo CSS, gzip bytes", 64_662, { "docs-demo CSS, gzip bytes": { fixed: 119, extra: 7, upTo: { "a.md": 50 } } }), 64_831);
  assert.equal(effectiveCeiling("home CSS, gzip bytes", 100, {}), 100);
});

test("a pull request that grows a size by more than its budget fails, and says by how much it grew", () => {
  const verdict = judgeSizes(docs(191_889 + 4_096), { mode: "pull", base: main(191_889), own: true });
  assert.equal(verdict.ok, false);
  assert.deepEqual(verdict.failures, ["docs initial JavaScript, gzip bytes: 195985 bytes, 4096 more than its base's 191889, over the 512 a pull request may add. Make it smaller, or say why in this change's own file in ceiling-raises/, as `ceiling-raise: docs initial JavaScript, gzip bytes up to +4150 <why>`: this run measured +4096"]);
});

test("a pull request shrinking a size passes, a size its base never had is judged by its own ceiling, and no base at all is the measuring's failure", () => {
  assert.equal(judgeSizes(docs(150_000), { mode: "pull", base: main(191_889) }).ok, true);
  assert.equal(judgeSizes(docs(191_889), { mode: "pull", base: {} }).ok, true);
  assert.match(judgeSizes(docs(192_051), { mode: "pull", base: {} }).failures[0], /192051 bytes, over its ceiling of 192003 \(the base commit has no such size to compare with\)/);
  assert.match(judgeSizes(docs(191_889), { mode: "pull", base: null }).failures[0], /nothing to compare with: .* no fault of this page\. Run this job again/);
});

test("on main a size over its ceiling is a breach to report, not a failed run, and run by hand the ceiling decides", () => {
  assert.equal(judgeSizes(docs(192_051), { mode: "main", base: null }).ok, true);
  assert.equal(judgeSizes(docs(192_051), { mode: "local", base: null }).ok, false);
  const over = main(192_051);
  over["docs initial JavaScript, gzip bytes"].over = "abcdef123";
  assert.deepEqual(mainBreaches(over), ["docs initial JavaScript, gzip bytes: 192051 bytes, over its ceiling of 192003 since abcdef123"]);
  assert.deepEqual(mainBreaches(main(191_889)), []);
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
    if (url.endsWith("/actions/artifacts/2/zip")) return new globalThis.Response(zip("closure.json", JSON.stringify(main(191_889))));
    return new globalThis.Response("not found", { status: 404 });
  };
  const found = await baseReport({ check: "closure", sha: "merge", repo: "o/r", api: "https://api", token: "t", fetch });
  assert.deepEqual(found, { report: main(191_889), from: "size-closure-basetree", artifact: 2, commit: "base", behind: 0, path: [] });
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
    if (url.endsWith("/actions/artifacts/7/zip")) return new globalThis.Response(zip("closure.json", JSON.stringify(main(192_051))));
    return new globalThis.Response("not found", { status: 404 });
  };
  const found = await treeBreaches({ checks: ["closure", "patterns"], sha: "main", repo: "o/r", api: "https://api", token: "t", fetch });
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
    if (id) return new globalThis.Response(zip("closure.json", JSON.stringify(main(191_000 + Number(id)))));
    return new globalThis.Response("not found", { status: 404 });
  };
  return { fetch, asked };
}

test("with no report for the commit a pull request merges into, the base is the nearest first-parent ancestor that has one", async () => {
  // merge -> m0 (main's run still measuring) -> m1 -> m2 (measured). m0's second parent, a side branch, was measured too,
  // and is not main's history.
  const { fetch, asked } = history({ merge: ["m0", "pr"], m0: ["m1", "side"], m1: ["m2"], m2: ["m3"], side: [] }, ["side", "m2"]);
  const found = await baseReport({ check: "closure", sha: "merge", repo: "o/r", api: "https://api", token: "t", fetch });
  assert.deepEqual(found, { report: main(191_101), from: "size-closure-m2tree", artifact: 101, commit: "m2", behind: 2, path: ["m0", "m1"] });
  assert.ok(!asked.some((url) => url.includes("sidetree")), "a second parent's report is never used");
});

test("beyond LOOKBACK commits back no ancestor's report is used", async () => {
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
  writeFileSync(join(dir, "base-closure.json"), JSON.stringify(main(191_889)));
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
test("a raise line must name a known size, add positive bytes and give a reason", () => {
  assert.equal(badRaise("ceiling-raise: docs-demo CSS, gzip bytes +15 Menu arrival"), null);
  assert.match(badRaise("ceiling-raise: no such size +15 why"), /not a size the gate knows/);
  assert.match(badRaise("ceiling-raise: docs-demo CSS, gzip bytes +0 why"), /positive/);
  assert.match(badRaise("ceiling-raise: docs-demo CSS, gzip bytes +15"), /write it as/);
  assert.equal(badRaise("ceiling-raise: docs-demo CSS, gzip bytes up to +150 Menu arrival"), null);
  const dir = scratchDir("ceiling-raises-bad");
  writeFileSync(join(dir, "a.md"), "ceiling-raise: nope +1 why\n");
  assert.throws(() => readRaises(dir), /not a size the gate knows/);
});

/** What a folder's figures to the byte add, as ceiling-fold.mjs reads them. */
const written = (dir) => Object.fromEntries(Object.entries(readRaises(dir)).map(([name, { fixed }]) => [name, fixed]));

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
  fold(written(dir), root, dir);
  assert.equal(readFileSync(join(root, "site/e2e/catalog.spec.ts"), "utf8"), "const MEASURED = { voyage: 1 + 2, docs: 204_001 + 529 + 7 } as const;\nconst CSS_CEILINGS = { voyage: 63200, docs: 64648 + 97, docsPage: 44054, docsShell: 32891 } as const;\n");
  assert.match(readFileSync(join(root, "scripts/pattern-size.mjs"), "utf8"), /"dashboard-page": \{ js: 87_617 \+ 3, css: 11_127 \+ 256 \},\n {2}"settings-page": \{ js: 106_479, css: 14_586 \+ 256 \+ 4 \}/);
  assert.deepEqual(readdirSync(dir), []);
});

// A page's history on main, judged by the code CI runs: each commit's bytes and the raise files it has. The page is #7803's docs
// CSS on 2 January 2027: 69,053 bytes under an exact ceiling of 69,106 (#8009).
const page = "docs CSS, gzip bytes";
const START = { bytes: 69_053, constant: 69_106 };
const sized = (bytes) => ({ [page]: { bytes, ceiling: START.constant, budget: 512 } });
const filesOf = (raises) => parseRaises(Object.entries(raises).map(([file, most]) => [file, `ceiling-raise: ${page} up to +${most} why`]), {});

/** main after `changes`, each `[bytes it adds, { file: up to }]`, with the report each one's run wrote. */
function mainAfter(...changes) {
  const commits = [{ sha: "c0", bytes: START.bytes, files: {} }];
  commits[0].report = { [page]: settle(sized(START.bytes)[page], { bytes: START.bytes, raises: {} }).row };
  for (const [adds, raises = {}] of changes) {
    const last = commits.at(-1);
    const next = { sha: `c${commits.length}`, bytes: last.bytes + adds, files: { ...last.files, ...raises } };
    next.report = { [page]: settle(sized(next.bytes)[page], last.report[page], filesOf(next.files)[page], next.sha).row };
    commits.push(next);
  }
  return commits;
}

/** The verdict on a change that adds `adds` bytes to that main, when its newest report is `behind` commits back, or null for none. */
async function verdict(commits, behind, adds, raises = {}, own = false) {
  const into = commits.at(-1);
  const of = (sha) => commits.find((commit) => commit.sha === sha);
  const built = [];
  const now = filesOf({ ...into.files, ...raises });
  const at = commits.length - 1 - behind;
  const found = behind === null ? { report: null } : { report: JSON.parse(JSON.stringify(commits[at].report)), commit: commits[at].sha, behind, path: commits.slice(at + 1).map((commit) => commit.sha).reverse() };
  const base = await exactBase(found, into.sha, {
    raises: now,
    raisesOf: (sha) => filesOf(of(sha).files),
    measure: async (sha) => {
      built.push(sha);
      return sized(of(sha).bytes);
    },
  });
  const dir = scratchDir("ouro-size-run-");
  writeFileSync(join(dir, "base-page-css.json"), JSON.stringify(base));
  writeFileSync(join(dir, "base-page-css.origin.json"), JSON.stringify(base.origin));
  const { ok, failures, lines } = await judgeRun("page-css", sized(into.bytes + adds), {
    dir, mode: "pull", raises: now, own, log: () => {},
    raisesOf: (sha) => filesOf(of(sha).files),
    build: async (sha) => {
      built.push(sha);
      return { "page-css": sized(of(sha).bytes) };
    },
  });
  return { ok, failures, lines, built, settled: JSON.parse(readFileSync(join(dir, "page-css.json"), "utf8"))[page].settled };
}

/** The same change with the report in, with every report late, and with none at all. */
const everyWay = async (commits, ...change) => {
  const ways = {};
  for (const [way, behind] of [["report in", 0], ["every report late", commits.length - 1], ["no report at all", null]]) ways[way] = await verdict(commits, behind, ...change);
  return ways;
};
const oks = (ways) => Object.fromEntries(Object.entries(ways).map(([way, { ok }]) => [way, ok]));
const all = (ok) => ({ "report in": ok, "every report late": ok, "no report at all": ok });
const raiser = [648, { "raiser.md": 750 }];

test("behind a raise in the queue, two changes that fit alone and not together don't both pass: with the report in, late or missing", async () => {
  assert.equal((await verdict(mainAfter(raiser), 0, 40)).ok, true, "each fits alone");
  const ways = await everyWay(mainAfter(raiser, [40]), 40);
  assert.deepEqual(oks(ways), all(false), "the second is 27 bytes over the exact ceiling, though the raise said up to 102 more than it measured");
  assert.match(ways["every report late"].failures[0], /69781 bytes, .*past its ceiling of 69754/);
  assert.deepEqual(ways["every report late"].built, ["c1", "c2"], "the commit that raised, and the one merged into before the failure counts");
});

test("two changes that fit alone and not together don't both pass with no raise in sight", async () => {
  assert.equal((await verdict(mainAfter(), 0, 40)).ok, true);
  const ways = await everyWay(mainAfter([40]), 40);
  assert.deepEqual(oks(ways), all(false));
  assert.deepEqual((await verdict(mainAfter([20], [20]), 2, 10)).built, [], "nothing was raised and it fits, so nothing is built");
});

test("after an overrun a change that adds nothing to the page passes, and one that adds 5 bytes needs a reason", async () => {
  // Main got 98 bytes past the exact ceiling some way: no run lets it, so this is a merge past the checks.
  const commits = mainAfter(raiser, [151]);
  const ways = await everyWay(commits, 0);
  assert.deepEqual(oks(ways), all(true));
  assert.match(ways["report in"].lines[0], /over its ceiling as its base was, since c2: that is no fault of this change/);
  assert.equal(ways["report in"].settled, 69_754, "the exact ceiling doesn't move up to cover it");
  assert.deepEqual(oks(await everyWay(commits, 5)), all(false));
  assert.deepEqual(mainBreaches(commits.at(-1).report), [`${page}: 69852 bytes, over its ceiling of 69754 since c2`], "main's own size issue names whose bytes they were");
  for (const [adds, most, ok] of [[300, 350, true], [300, 299, false], [5, 150, true]]) {
    const next = await everyWay(commits, adds, { "next.md": most });
    assert.deepEqual(oks(next), all(ok), `up to ${most} and ${adds} added: a change answers for what it adds, not for the 98`);
    if (ok) assert.equal(next["report in"].settled, 69_754 + adds, "and takes none of them over");
  }
});

test("no raise that has merged is room for a later change, however many there are and whatever reports are left", async () => {
  const commits = mainAfter(raiser, [300, { "b.md": 500 }], [200, { "c.md": 450 }]);
  assert.equal(commits.at(-1).report[page].settled, 69_106 + 648 + 300 + 200);
  assert.deepEqual(oks(await everyWay(commits, 54)), all(false), "53 bytes were free before them and are free after");
  assert.equal((await verdict(commits, 0, 53)).ok, true);
  assert.equal((await verdict(commits, 3, 53)).ok, true, "and late");
  assert.match((await verdict(commits, 0, 54, {}, true)).failures[0], /up to \+\d+ <why>`: this run measured \+54/);
});

test("a raise is held to what it says, and only what it measured stays", async () => {
  for (const [adds, ok] of [[750, true], [751, false]]) assert.deepEqual(oks(await everyWay(mainAfter([40]), adds, { "mine.md": 750 })), all(ok), `up to 750 and ${adds} added`);
  const ways = await everyWay(mainAfter(raiser, [10]), 200, { "mine.md": 250 });
  assert.equal(ways["report in"].settled, 69_754 + 200);
  assert.equal(ways["every report late"].settled, 69_754 + 200);
  assert.deepEqual(ways["every report late"].built, ["c1", "c2"], "the commit it merges into too, or the 10 bytes between would count as this change's");
  const mine = filesOf({ "raiser.md": 750, "mine.md": 250 })[page];
  const row = settle(sized(69_911)[page], mainAfter(raiser, [10]).at(-1).report[page], mine).row;
  assert.deepEqual(row.raises, { "raiser.md": { upTo: 750, measured: 648 }, "mine.md": { upTo: 250, measured: 200 } });
  assert.equal(settle(sized(69_263)[page], row, filesOf({ "mine.md": 250 })[page]).row.settled, 69_106 + 200, "a raise that is taken out takes its room with it");
  assert.equal(settle(sized(69_080)[page], mainAfter().at(-1).report[page], filesOf({ "mine.md": 250 })[page]).row.settled, 69_106, "one that wasn't needed adds none");
});

// Real figures: main's bytes and exact ceiling, what CI measured, and the figure to the byte each pull request had written.
const real = [
  ["#7803 docs CSS", "docs CSS, gzip bytes", 69_053, 69_106, 69_701, 598, "7639-round-after-squircle.md"],
  ["#7803 docs-demo CSS", "docs-demo CSS, gzip bytes", 71_624, 71_675, 72_341, 699, "7639-round-after-squircle.md"],
  ["#7873 docs JavaScript", "docs initial JavaScript, gzip bytes", 167_932, 167_942, 168_294, 354, "ideas-board.md"],
  ["#7873 docs JavaScript after main moved", "docs initial JavaScript, gzip bytes", 168_213, 168_222, 168_527, 370, "ideas-board.md"],
  ["#7873 docs-demo CSS after main moved", "docs-demo CSS, gzip bytes", 72_072, 72_134, 72_997, 908, "ideas-board.md"],
];

test("#7803 and #7873 pass as they stand, and leave only what they measured", () => {
  for (const [what, name, was, exact, bytes, figure, file] of real) {
    const raises = parseRaises([[file, `ceiling-raise: ${name} +${figure} why`]]);
    const base = { [name]: { bytes: was, ceiling: exact, budget: 512, settled: exact, raises: {} } };
    const sizes = { [name]: { bytes, ceiling: exact, budget: 512 } };
    assert.deepEqual(judgeSizes(sizes, { mode: "pull", base, raises, own: true }).failures, [], what);
    assert.equal(settle(sizes[name], base[name], raises[name]).row.settled, exact + bytes - was, what);
    assert.equal(judgeSizes({ [name]: { ...sizes[name], bytes: was + figure + 65 } }, { mode: "pull", base, raises, own: true }).ok, false, `${what}: a byte more than it may add`);
  }
});

test("the figures #7882, #5967 and #7222 were failed or dropped for pass as up to the next 50", () => {
  for (const [what, was, exact, bytes, most] of [["#7882", 96_977, 97_010, 97_534, 600], ["#5967 in the queue", 95_883, 95_883, 95_913, 50], ["#7222 in the queue", 62_939, 62_989, 63_207, 300]]) {
    const base = { [page]: { bytes: was, ceiling: exact, budget: 512, settled: exact, raises: {} } };
    const sizes = { [page]: { bytes, ceiling: exact, budget: 512 } };
    assert.equal(judgeSizes(sizes, { mode: "pull", base, raises: filesOf({ "a.md": most }) }).ok, true, what);
    assert.equal(judgeSizes(sizes, { mode: "pull", base }).ok, false, `${what} without a reason`);
  }
});

test("a pull request over its ceiling is told the growth it measured and a figure just above it, which then passes", () => {
  const base = { [page]: { ...sized(START.bytes)[page], settled: START.constant, raises: {} } };
  for (const grew of [54, 84, 85, 300, 648]) {
    const [failure] = judgeSizes(sized(START.bytes + grew), { mode: "pull", base, own: true }).failures;
    const [, most, measured] = failure.match(/up to \+(\d+) <why>`.*: this run measured \+(\d+)/);
    assert.equal(Number(measured), grew);
    assert.ok(Number(most) - Number(measured) >= 16 && Number(most) - Number(measured) < 66, `${most} for ${measured}`);
    assert.equal(judgeSizes(sized(START.bytes + grew), { mode: "pull", base, raises: filesOf({ "a.md": Number(most) }), own: true }).ok, true);
  }
  const [short] = judgeSizes(sized(START.bytes + 648), { mode: "pull", base, raises: filesOf({ "a.md": 500 }), own: true }).failures;
  assert.match(short, /up to \+700 <why>`: this run measured \+648/);
  assert.match(judgeSizes(sized(START.bytes + 84), { mode: "pull", base }).failures[0], /Update the branch from main once what is ahead of it has merged/, "a merge group measures other changes' bytes too, and names no figure");
  assert.equal(ownRun({ GITHUB_EVENT_NAME: "pull_request" }), true);
  assert.equal(ownRun({ GITHUB_EVENT_NAME: "merge_group" }), false);
});

test("raising the constant gives no room, now or later, and a test holds the constants where up to found them", () => {
  const base = { [page]: { ...sized(START.bytes)[page], plain: START.constant, settled: START.constant, raises: {} } };
  const raised = { [page]: { ...sized(START.bytes + 54)[page], ceiling: START.constant + 5_338 } };
  assert.match(judgeSizes(raised, { mode: "pull", base, own: true }).failures[0], /past its ceiling of 69106 .*\+5338 of its ceiling's constant/);
  const after = settle({ ...raised[page], bytes: START.bytes }, base[page]).row;
  assert.equal(settle(raised[page], after).limit, START.constant, "nor for the change after it");

  const spec = readFileSync("site/e2e/catalog.spec.ts", "utf8");
  const now = { ...readCeilings(spec), ...Object.fromEntries(Object.entries(readScriptCeilings(spec).ceilings).map(([kind, bytes]) => [`${kind} JavaScript`, bytes])), ...Object.fromEntries(Object.entries(CEILINGS).flatMap(([name, { js, css }]) => [[`${name} JavaScript`, js], [`${name} CSS`, css]])) };
  const found = { voyage: 61_588, docs: 64_662, docsPage: 44_054, docsShell: 32_891, "voyage JavaScript": 298_172, "docs JavaScript": 167_351, "dashboard-page JavaScript": 87_617, "dashboard-page CSS": 11_383, "list-detail-page JavaScript": 87_830, "list-detail-page CSS": 10_917, "settings-page JavaScript": 106_479, "settings-page CSS": 14_842 };
  for (const [name, bytes] of Object.entries(found)) assert.ok(now[name] <= bytes, `${name}: ${now[name]} is over the ${bytes} it was. Write a raise in ceiling-raises/ as "up to +<bytes>" instead: what it measures is what stays`);
});

test("renaming, splitting or merging raise files says nothing new, and keeps what they measured", async () => {
  const commits = mainAfter(raiser);
  const was = commits.at(-1).report[page];
  for (const files of [{ "z.md": 750 }, { "a.md": 400, "b.md": 350 }]) {
    const moved = filesOf(files)[page];
    assert.equal(settle(sized(69_701)[page], was, moved).row.settled, 69_754);
    assert.equal(settle(sized(69_851)[page], was, moved).limit, 69_754, "150 more with no reason is over");
  }
  const both = mainAfter(raiser, [300, { "b.md": 500 }]).at(-1).report[page];
  assert.equal(settle(sized(70_001)[page], both, filesOf({ "one.md": 1_250 })[page]).row.settled, 69_106 + 948);
  const edited = settle(sized(69_801)[page], was, filesOf({ "raiser.md": 900 })[page]);
  assert.deepEqual([edited.allowed, edited.row.settled], [150, 69_854], "a merged raise that says more lets its change add the difference");
});

test("a raise pays for growth past the budget on a page far under its ceiling, and adds no room there", () => {
  const badge = { bytes: 33_356, ceiling: 38_912, budget: 512 };
  const base = { [page]: { ...badge, settled: 38_912, raises: {} } };
  const grown = { [page]: { ...badge, bytes: 36_451 } };
  const [failure] = judgeSizes(grown, { mode: "pull", base, own: true }).failures;
  assert.match(failure, /3095 more .* over the 512 .*up to \+3150 <why>`: this run measured \+3095$/);
  assert.equal(judgeSizes(grown, { mode: "pull", base, raises: filesOf({ "a.md": 3_150 }), own: true }).ok, true);
  assert.equal(settle(grown[page], base[page], filesOf({ "a.md": 3_150 })[page]).row.settled, 38_912);
});

test("a change that takes a merged raise out is told a figure that counts it, and one that passes never leaves main over", () => {
  const was = mainAfter(raiser).at(-1).report;
  const redo = (most) => judgeSizes(sized(69_701 + 252), { mode: "pull", base: was, raises: filesOf({ "redo.md": most }), own: true });
  const figure = Number(redo(900).failures[0].match(/up to \+(\d+) <why>`: this run measured \+252, and \+750 is what the raises it takes out said/)[1]);
  assert.equal(redo(figure).ok, true);
  for (const files of [{ "redo.md": figure }, { "raiser.md": 700, "redo.md": 320 }, { "raiser.md": 750, "redo.md": 300 }]) {
    for (let bytes = 69_500; bytes < 70_200; bytes += 1) {
      const raises = filesOf(files);
      const { row } = settle(sized(bytes)[page], was[page], raises[page]);
      if (judgeSizes(sized(bytes), { mode: "pull", base: was, raises }).ok) assert.ok(row.bytes <= row.settled, `${bytes} passes and is over ${row.settled}`);
    }
  }
  const lowered = { [page]: { bytes: START.bytes + 284, ceiling: START.constant - 189, budget: 512 } };
  const { row, limit } = settle(lowered[page], { ...sized(START.bytes)[page], plain: START.constant, settled: START.constant, raises: {} }, filesOf({ "a.md": 300 })[page]);
  assert.ok(lowered[page].bytes > limit || row.bytes <= row.settled);
});

test("a raise taken out and another put in since the last report are measured one by one", async () => {
  const commits = mainAfter(raiser);
  const then = (adds, files) => {
    const last = commits.at(-1);
    const next = { sha: `c${commits.length}`, bytes: last.bytes + adds, files };
    next.report = { [page]: settle(sized(next.bytes)[page], last.report[page], filesOf(files)[page], next.sha).row };
    commits.push(next);
  };
  then(-648, {});
  then(200, { "c.md": 250 });
  then(50, { "c.md": 250 });
  assert.equal(commits.at(-1).report[page].settled, 69_306);
  for (const behind of [0, 1, 2, 3, null]) assert.equal((await verdict(commits, behind, 50)).ok, false, `${behind} behind`);
  for (const behind of [0, 1, 2, 3]) assert.equal((await verdict(commits, behind, 3)).ok, true, `${behind} behind, and what fits passes`);
});

test("lowering a ceiling under its page fails, though the page didn't grow", () => {
  const base = { [page]: { ...sized(START.bytes)[page], settled: START.constant, raises: {} } };
  assert.equal(judgeSizes({ [page]: { ...sized(START.bytes)[page], ceiling: 69_000 } }, { mode: "pull", base }).ok, false);
  const over = { [page]: { ...base[page], bytes: 69_200 } };
  assert.equal(judgeSizes({ [page]: { ...sized(69_200)[page], ceiling: 69_000 } }, { mode: "pull", base: over }).ok, false, "nor is a base that was over already a way to lower it");
});

test("a figure to the byte keeps the room it had before up to, and a new one gives none and is told how to write it", () => {
  const raises = (bytes) => parseRaises([["old.md", `ceiling-raise: ${page} +5007 then`], ["new.md", `ceiling-raise: ${page} +${bytes} now`]]);
  assert.deepEqual(raises(300)[page], { fixed: 5_007, extra: 300, upTo: {} });
  const base = { [page]: { ...sized(START.bytes)[page], settled: START.constant + 5_007, raises: {} } };
  const was = { [page]: { ...base[page], plain: START.constant + 5_007 } };
  const [failure] = judgeSizes(sized(START.constant + 5_008), { mode: "pull", base: { [page]: { ...was[page], bytes: START.constant + 4_806 } }, raises: raises(300), own: true }).failures;
  assert.match(failure, /past its ceiling of 74113 .*\. \+300 of its ceiling's constant, or of a raise in ceiling-raises\/ that doesn't say "up to", gives no room: write it as `up to \+<bytes>`$/);
  const swapped = parseRaises([["new.md", `ceiling-raise: ${page} +5007 now`]]);
  assert.equal(settle({ ...sized(START.bytes)[page] }, settle(sized(START.bytes)[page], was[page]).row, swapped[page]).row.settled, START.constant, "nor does one in the place of an old one that was taken out");
  const files = readdirSync("ceiling-raises").filter((file) => file.endsWith(".md")).map((file) => [file, readFileSync(join("ceiling-raises", file), "utf8")]);
  for (const [name, { extra }] of Object.entries(parseRaises(files))) assert.equal(extra, 0, `${name}: write a new raise as "up to +<bytes>"`);
  assert.ok(Object.values(FROZEN).every((bytes) => bytes > 0) && new Set(IN_FLIGHT).size === IN_FLIGHT.length);
});

test("a report from before up to is read by the ceiling and figures it recorded", async () => {
  const old = { [page]: { bytes: START.bytes, ceiling: 64_662, budget: 512, raise: 4_444 } };
  const base = await exactBase({ report: old, commit: "c0", behind: 0, path: [] }, "c0", { raises: {}, raisesOf: () => ({}), measure: () => assert.fail("nothing to build") });
  assert.equal(base[page].settled, 69_106);
});

test("a report holds the exact ceiling, or null where the base's sizes are unknown, and the next run passes over a null one", async () => {
  const dir = scratchDir("ouro-size-gate-");
  const read = () => JSON.parse(readFileSync(join(dir, "page-css.json"), "utf8"))[page];
  writeReport("page-css", sized(69_701), dir, { raises: filesOf({ "a.md": 750 }), base: mainAfter().at(-1).report, commit: "abc" });
  assert.deepEqual(read(), { ...sized(69_701)[page], plain: 69_106, settled: 69_754, raises: { "a.md": { upTo: 750, measured: 648 } } });
  writeReport("page-css", sized(69_701), dir, { raises: {}, base: mainAfter().at(-1).report, commit: "abc" });
  assert.deepEqual([read().settled, read().over], [69_106, "abc"]);
  writeReport("page-css", sized(69_701), dir, { raises: {}, base: null });
  assert.equal(read().settled, null);

  const reports = { m0: { [page]: read() }, m1: mainAfter().at(-1).report };
  const fetch = async (url) => {
    const sha = url.match(/\/commits\/(\w+)$/)?.[1];
    if (sha) return globalThis.Response.json({ commit: { tree: { sha: `${sha}tree` } }, parents: [{ sha: sha === "merge" ? "m0" : "m1" }] });
    const tree = url.match(/name=size-page-css-(\w+)tree/)?.[1];
    if (tree) return globalThis.Response.json({ artifacts: [{ id: tree, expired: false, created_at: "2027-01-02T00:00:00Z" }] });
    return new globalThis.Response(zip("page-css.json", JSON.stringify(reports[url.match(/artifacts\/(\w+)\/zip/)[1]])));
  };
  const found = await baseReport({ check: "page-css", sha: "merge", repo: "o/r", api: "https://api", token: "t", fetch });
  assert.deepEqual([found.commit, found.behind], ["m1", 1]);
});

test("when the build that tells whose bytes they are fails, the run says the measuring failed first", async () => {
  const dir = scratchDir("ouro-size-run-");
  writeFileSync(join(dir, "base-page-css.json"), JSON.stringify(mainAfter().at(-1).report));
  writeFileSync(join(dir, "base-page-css.origin.json"), JSON.stringify({ commit: "c0", behind: 1, into: "c1" }));
  const run = await judgeRun("page-css", sized(69_150), { dir, mode: "pull", raises: {}, log: () => {}, build: async () => { throw new Error("no runner disk"); } });
  assert.equal(run.ok, false);
  assert.match(run.failures[0], /^Main's own page-css sizes could not be measured, so nothing says whose bytes put a size over: no runner disk\. Run this job again$/);
});

test("when GitHub doesn't answer for the report, a build stands in for the run alone: no page fails as its own fault, and no ceiling changes", async () => {
  const { dir, run, github } = bare();
  const fetch = async (url) => (url.includes("/artifacts") ? new globalThis.Response("rate limited", { status: 403 }) : github.fetch(url));
  const build = async () => ({ "page-css": sized(69_701) });
  await writeBaseReports(["page-css"], { ...github, fetch }, { dir, run, build, raises: {}, log: () => {} });
  const options = { dir, mode: "pull", raises: {}, own: true, log: () => {} };
  const settled = () => JSON.parse(readFileSync(join(dir, "page-css.json"), "utf8"))[page].settled;
  assert.equal((await judgeRun("page-css", sized(69_701), options)).ok, true);
  assert.equal(settled(), null, "its report doesn't pass the built ceiling on");
  const over = await judgeRun("page-css", sized(69_741), options);
  assert.equal(over.ok, false);
  assert.match(over.failures[0], /^GitHub didn't give main's page-css report, which may leave these pages more room .*HTTP 403\. Run this job again$/);
});

test("a size that went over in commits with no report is not pinned on the next one", async () => {
  const commits = mainAfter([151], [0]);
  const dir = scratchDir("ouro-size-run-");
  const base = Object.defineProperty(commits[0].report, "origin", { value: { commit: "abcdef1234567890", behind: 2, into: "c2" } });
  writeReport("page-css", sized(69_204), dir, { raises: {}, base, commit: "1234567890abcdef" });
  assert.match(mainBreaches(JSON.parse(readFileSync(join(dir, "page-css.json"), "utf8")))[0], /over its ceiling of 69106 since some commit after abcdef123$/);
});

/** GitHub with no report at all and git with one commit, `into`, which has a raise. */
function bare() {
  const dir = scratchDir("size-base-");
  const calls = [];
  const fetch = async (url) => {
    const sha = url.match(/\/commits\/(\w+)$/)?.[1];
    if (sha) return globalThis.Response.json({ commit: { tree: { sha: `${sha}tree` } }, parents: sha === "merge" ? [{ sha: "into" }] : [] });
    return globalThis.Response.json({ artifacts: [] });
  };
  const run = (args) => {
    calls.push(args.join(" "));
    if (args[0] === "cat-file") throw Object.assign(new Error("shallow"), { status: 128 });
    if (args[0] === "grep") return `into:ceiling-raises/a.md\0ceiling-raise: ${page} up to +750 why, with a colon: here\n`;
    return "";
  };
  return { dir, calls, run, github: { sha: "merge", repo: "o/r", api: "https://api", token: "t", fetch } };
}

test("with no report the commit merged into is built once for every check, and a failed build fails as the measuring, not the page", async () => {
  const { dir, calls, run, github } = bare();
  const built = [];
  const build = async (commit, kind) => {
    built.push(`${kind} ${commit}`);
    return { "page-css": sized(69_701), "shell-css": { "badge CSS, gzip bytes": { bytes: 1, ceiling: 2, budget: 512 } } };
  };
  await writeBaseReports(["page-css", "shell-css"], github, { dir, run, build, raises: {}, log: () => {} });
  assert.deepEqual(built, ["site into"]);
  assert.ok(calls.includes("fetch --quiet --no-tags --depth=1 origin into"));
  const base = readBase("page-css", dir);
  assert.deepEqual([base[page].settled, base[page].found, base[page].raises], [69_701, 595, { "a.md": { upTo: 750, measured: 0 } }], "the page's own size, and none of the 750");
  assert.equal(base.origin.behind, 0);

  const fails = writeBaseReports(["page-css"], github, { dir, run, build: async () => { throw new Error("pnpm site:build timed out"); }, raises: {}, log: () => {} });
  await assert.rejects(fails, /Main's own page-css sizes could not be measured, so this change was not judged: pnpm site:build timed out\. Nothing says its pages are too large\. Run this job again/);
  assert.equal(readBase("page-css", dir), null, "an earlier step's sizes don't stand in");

  const lines = [];
  await writeBaseReports(["page-css"], github, { dir, run, build: null, raises: {}, log: (line) => lines.push(line) });
  assert.equal(readBase("page-css", dir), null);
  assert.match(lines.join("\n"), /No base sizes for page-css::this step builds nothing/);
});

test("a checkout that has every commit is not fetched into, which would cut its history", async () => {
  const { dir, calls, run, github } = bare();
  await writeBaseReports(["page-css"], github, { dir, run: (args) => (args[0] === "cat-file" ? "" : run(args)), build: async () => ({ "page-css": sized(69_053) }), raises: {}, log: () => {} });
  assert.deepEqual(calls.filter((call) => call.startsWith("fetch")), []);
});

test("a commit's raises are read from git by file, and one with none has none", () => {
  assert.deepEqual(raisesAt("into", bare().run), { [page]: { fixed: 0, extra: 0, upTo: { "a.md": 750 } } });
  for (const file of ["naïve — é.md", "a: b.md"]) assert.deepEqual(raisesAt("into", (args) => { assert.ok(args.includes("-z")); return `into:ceiling-raises/${file}\0ceiling-raise: ${page} up to +750 why\n`; })[page].upTo, { [file]: 750 }, "whatever its name");
  assert.deepEqual(raisesAt("into", () => { throw Object.assign(new Error("no match"), { status: 1 }); }), {});
  assert.throws(() => raisesAt("into", () => { throw Object.assign(new Error("bad object"), { status: 128 }); }), /bad object/);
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
  fold(written(dir), root, dir);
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

  fold(written(dir), root, dir, { measured });
  const after = readFileSync(catalogPath, "utf8");
  assert.equal(
    after,
    // voyage JS folded +200 then tightened to maxMeasured - MARGIN (298,360 - 512 = 297,848); docs JS tightened on pure shrink;
    // voyage CSS measured over ceiling (61,650 > 61,588) never silently raised; docs CSS tightened to 66,898 (reclaiming 500 B);
    // docsPage untightened (missing sibling); docsShell tightened to 32,500 on pure shrink.
    "const MEASURED = { voyage: 297848, docs: 204000 } as const;\nconst CSS_CEILINGS = { voyage: 61588, docs: 66898, docsPage: 44054, docsShell: 32500 } as const;\n",
  );
  assert.deepEqual(readdirSync(dir), []);

  writeFileSync(join(dir, "upto.md"), "ceiling-raise: docs-demo CSS, gzip bytes up to +100 Menu\n");
  assert.throws(() => fold({}, root, dir), /upto\.md says "up to", and only the size reports know what it added/);
  rmSync(join(dir, "upto.md"));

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
