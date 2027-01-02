// Size checks that judge a pull request by its own growth. Each size check (the pages' JavaScript closures in
// site/e2e/catalog.spec.ts, the page patterns in scripts/pattern-size.test.mjs) measures its sizes, writes them to
// .tmp/size/<check>.json, and CI uploads that file as the artifact size-<check>-<tree>, named for the git tree it measured:
// a tree measures the same every time, and a push to main that passes by proof (scripts/ci-proof.mjs) has its tree
// measured by the run that proved it.
//
// On a pull request or in the merge queue, CI first fetches the report of the commit it merges into (the merge commit's
// first parent) to .tmp/size/base-<check>.json. When main's run on that commit has not uploaded its report yet (it is still
// running, or measured nothing), the base is the nearest commit before it on main's first-parent history that has one,
// up to LOOKBACK commits back, and each size's line names that commit and says the growth includes the commits between. A
// size fails when this change grew it by more than its budget (or by more than that plus what the change raised its
// ceiling by), and also, whatever its base, when its own measurement is over the ceiling: a gate that judged growth over
// base alone let a pull request land on a base already over a ceiling without ever failing for it (how #3541 got
// through, #3574). A pull request whose base was still under a ceiling, but whose own (budget-sized) growth carries it
// past that ceiling, is named in the `tips` array too, the same failure, so a caller can still single out "this pull
// request is the first to cross it" from "this pull request's base was already over" in its own message. With no base
// measurement within LOOKBACK commits, the ceiling decides, as it does on a run by hand.
//
// A raise is a reason and the most the change may add: `ceiling-raise: <size name> up to +<bytes> <reason>` in ceiling-raises/.
// CI measures what it did add, and only that stays. Each report carries a size's exact ceiling (`settled`) with what each
// raise file measured, so the next change is judged by that, and an "up to" is room for its own change alone, never for
// one after it. A figure to the byte went stale whenever main moved and cost a whole run to correct (#8009).
//
// A report that is late is never filled in from written figures. Where a commit between it and the commit merged into
// raised a size, or this change raises one, `base` builds the commits it needs and measures them. With no report at all it
// measures the commit merged into. And a size that is over compared with an older commit is compared with the one merged into
// before it fails (judgeRun). With no report the exact ceiling is the older figures' or that size, whichever is more. If measuring
// fails, the run fails and says that it was the measuring, not the page. Main over its exact ceiling stays recorded as over,
// with the commit that did it: a change that adds nothing to that page passes, and one that adds to it needs a reason.
//
// The figures written before this (`+<bytes>` with no "up to") keep the room they gave, held to FROZEN, and a new one gives none.
// IN_FLIGHT lists the ones that were open then, each read as its figure and 64 bytes more.
//
//   node scripts/size-gate.mjs base [--no-build] <check>…  the base commit's exact sizes: its report, or measured here
//   node scripts/size-gate.mjs main <check>…  list the sizes over their ceilings in this commit's tree (CI, on main)
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setTimeout as sleep } from "node:timers/promises";
import { inflateRawSync } from "node:zlib";
import { badRaise } from "./ceiling-fold.mjs";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "..");
/** Where the size checks write their reports, and where CI puts the base's. */
export const reportDir = join(repo, ".tmp/size");

/** The artifact a size check's report is uploaded as, for the tree it measured. */
export const reportName = (check, tree) => `size-${check}-${tree}`;

/**
 * How a run judges its sizes: `pull` on a pull request or in the merge queue (by growth over the base), `main` on a push
 * to main (never failing: main's size job reports a breach), and `local` otherwise (by the ceiling).
 */
export function gateMode(env = process.env) {
  if (env.SIZE_GATE === "pull" || env.SIZE_GATE === "main") return env.SIZE_GATE;
  return "local";
}

/** The room the figures to the byte gave, by size, when "up to" replaced them: a later one adds none. */
export const FROZEN = {
  "composed-surface CSS, gzip bytes": 1128,
  "dashboard-page CSS": 448,
  "dashboard-page JavaScript": 9773,
  "docs CSS, gzip bytes": 5007,
  "docs initial JavaScript, gzip bytes": 871,
  "docs-demo CSS, gzip bytes": 7614,
  "docs-shell CSS, gzip bytes": 858,
  "home CSS, gzip bytes": 2194,
  "home initial JavaScript, gzip bytes": 4515,
  "list-detail-page CSS": 987,
  "list-detail-page JavaScript": 9745,
  "nautilus CSS, gzip bytes": 2194,
  "nautilus initial JavaScript, gzip bytes": 4515,
  "settings-page CSS": 385,
  "settings-page JavaScript": 11649,
};

/**
 * The raise files of pull requests that were open when "up to" came, whose figures to the byte read as up to 64 more.
 * They stay listed once merged: taken off, a file would read as an old figure, and what it measured would be lost.
 */
export const IN_FLIGHT = ["7607-ouro-app.md", "7639-round-after-squircle.md", "7647-exit-focus.md", "7664-immersive-controls.md", "7848-dialog-short-window.md", "7903-picture.md", "drawing-pad.md", "ideas-board.md", "screen-native-tabs.md"];
const IN_FLIGHT_SPARE = 64;

/**
 * What raise files say, each `[file name, text]`, by size: `fixed`, the room of the figures from before "up to", `extra`, what
 * such figures say past FROZEN, which is no room, and `upTo`, the most each file's change may add.
 */
export function parseRaises(files, frozen = FROZEN) {
  const raises = {};
  for (const [file, text] of files) {
    for (const line of text.split("\n")) {
      if (!line.startsWith("ceiling-raise:")) continue;
      const bad = badRaise(line);
      if (bad) throw new Error(`ceiling-raises/${file}: "${line}": ${bad}`);
      const [, name, upTo, bytes] = /^ceiling-raise: (.+?) (up to )?\+(\d+) /.exec(line);
      const size = (raises[name] ??= { fixed: 0, extra: 0, upTo: {} });
      if (upTo || IN_FLIGHT.includes(file)) size.upTo[file] = (size.upTo[file] ?? 0) + Number(bytes) + (upTo ? 0 : IN_FLIGHT_SPARE);
      else size.fixed += Number(bytes);
    }
  }
  for (const [name, size] of Object.entries(raises)) {
    size.extra = Math.max(0, size.fixed - (frozen[name] ?? 0));
    size.fixed -= size.extra;
  }
  return raises;
}

/** The checkout's raises. */
export function readRaises(dir = join(repo, "ceiling-raises")) {
  if (!existsSync(dir)) return {};
  return parseRaises(readdirSync(dir).filter((f) => f.endsWith(".md")).sort().map((file) => [file, readFileSync(join(dir, file), "utf8")]));
}

const sum = (values) => Object.values(values).reduce((total, value) => total + value, 0);
const none = { fixed: 0, extra: 0, upTo: {} };

/** The most a size's ceiling could be: every "up to" in full. For a run with no base to compare with, never the verdict on a change. */
export function effectiveCeiling(name, ceiling, raises = readRaises()) {
  const { fixed, upTo } = raises[name] ?? none;
  return ceiling + fixed + sum(upTo);
}

const measuredOf = (raises) => Object.values(raises).reduce((total, { measured }) => total + measured, 0);

/**
 * One size after a change, from the size before it (`was`, a report's row, or undefined for a size that is new) and the raises
 * the tree says. `allowed` is what the change's own raises let it add, `limit` the most it may measure, and `row` what its
 * report records: of its raises only what it measured, so that `settled` is the exact ceiling after it.
 */
export function settle(size, was, { fixed, upTo } = none, commit) {
  const before = was?.raises ?? {};
  // The constant and the older figures only ever go down: a raise says so in a file, and only what it measured stays.
  const plain = Math.min(size.ceiling + fixed, was?.plain ?? Infinity);
  const raises = Object.fromEntries(Object.entries(upTo).map(([file, most]) => [file, { upTo: most, measured: Math.min(most, before[file]?.measured ?? 0) }]));
  // By size, not by file: one that is renamed or split says no more than it did, and takes what it measured along.
  const saidBefore = sum(Object.fromEntries(Object.entries(before).map(([file, raise]) => [file, raise.upTo])));
  const allowed = Math.max(0, sum(upTo) - saidBefore);
  const give = (bytes) => {
    for (const [file, raise] of Object.entries(raises)) {
      const taken = raise.upTo > (before[file]?.upTo ?? 0) ? Math.min(raise.upTo - raise.measured, bytes) : 0;
      raise.measured += taken;
      bytes -= taken;
    }
  };
  give(measuredOf(before) - measuredOf(raises));
  const found = was?.found ?? 0;
  const exact = plain + found + measuredOf(raises);
  // Over already, and this change didn't lower the ceiling: it answers for what it adds, and the bytes before it stay recorded.
  const wasOver = was !== undefined && was.bytes > was.settled && exact >= was.settled;
  const start = wasOver ? Math.max(exact, was.bytes) : exact;
  const grew = size.bytes - (was?.bytes ?? 0);
  // Its whole growth, not only the bytes past the ceiling: those spend room that a change ahead of it in the queue may use (#7247).
  const limit = Math.max(start, Math.min(was?.bytes ?? start, start) + allowed);
  const needed = size.bytes > start ? (was ? Math.max(size.bytes - start, grew) : size.bytes - start) : 0;
  const stays = Math.min(allowed, needed);
  give(stays);
  const settled = exact + stays;
  const over = size.bytes > settled ? { over: was?.over ?? commit ?? "unknown" } : {};
  // What the raises taken out said: a file in their place has to say that much more before it lets this change add anything.
  const replaced = sum(Object.fromEntries(Object.entries(before).map(([file, raise]) => [file, Math.max(0, raise.upTo - (upTo[file] ?? 0))])));
  return { allowed, stays, limit, wasOver, replaced, row: { ...size, plain, settled, raises, ...(found > 0 ? { found } : {}), ...over } };
}

/** A report's row as `settle` reads one: a report from before "up to" has a ceiling and the figures added to it. */
const exactRow = (row) => {
  if (row === undefined || row.raises) return row;
  const plain = row.ceiling + (row.raise ?? 0);
  return { ...row, plain, settled: plain, raises: {} };
};

/** Whether a report says each size's exact ceiling. One from a run that could not compare itself with its base does not. */
const isExact = (report) => Object.values(report).every((row) => typeof row.settled === "number" || (row.settled === undefined && row.raise !== undefined));

const git = (args, timeout) => execFileSync("git", args, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout, killSignal: "SIGKILL", maxBuffer: 64 * 1024 * 1024 });

/** The raises of a commit this checkout has. */
export function raisesAt(commit, run = git) {
  let out = "";
  try {
    out = run(["grep", "-z", "-e", "^ceiling-raise:", commit, "--", "ceiling-raises/*.md"], 30_000);
  } catch (error) {
    if (error.status !== 1) throw error;
  }
  const at = `${commit}:ceiling-raises/`;
  // With -z git ends each name with a NUL and quotes none, so any file name is read as readRaises reads it.
  return parseRaises(out.split("\n").filter((line) => line.startsWith(at)).map((line) => line.slice(at.length).split("\0")));
}

/** Whether what the raise files say of any of these sizes changed. */
const saysOther = (names, after, before) => {
  const said = (raises, name) => JSON.stringify([raises[name]?.fixed ?? 0, Object.entries(raises[name]?.upTo ?? {}).toSorted(([a], [b]) => (a < b ? -1 : 1))]);
  return names.some((name) => said(after, name) !== said(before, name));
};

/** Whether this is a pull request's own run, the only one that can name a figure: a merge group measures other changes' bytes too. */
export function ownRun(env = process.env) {
  return env.GITHUB_EVENT_NAME === "pull_request";
}

/** How many commits of main's first-parent history the base step looks through for a report. */
export const LOOKBACK = 20;

/**
 * The base's report for a check, written by `size-gate.mjs base`, or null when CI found none. When it was measured at an
 * earlier commit than the one this merges into, its `origin` (not enumerable, so not a size) is `{ commit, behind }`.
 */
export function readBase(check, dir = reportDir) {
  const file = join(dir, `base-${check}.json`);
  if (!existsSync(file)) return null;
  const base = JSON.parse(readFileSync(file, "utf8"));
  const origin = join(dir, `base-${check}.origin.json`);
  if (existsSync(origin)) Object.defineProperty(base, "origin", { value: JSON.parse(readFileSync(origin, "utf8")), enumerable: false });
  return base;
}

/** The commit that put a size over, as its report names it: known only when it was compared with the one before it. */
const since = (commit, origin, behind = origin?.behind ?? 0) => (behind > 0 ? `some commit after ${origin.commit.slice(0, 9)}` : commit?.slice(0, 9));

/**
 * Writes a check's report: each size's bytes, constant ceiling and budget, its exact ceiling, what each raise measured and,
 * where the size is over that ceiling, the commit that put it over. Without the base's sizes the exact ceiling is unknown
 * (null), and the next run looks further back or measures.
 */
export function writeReport(check, sizes, dir = reportDir, { raises = readRaises(), base = readBase(check, dir), commit = process.env.GITHUB_SHA } = {}) {
  mkdirSync(dir, { recursive: true });
  const exact = base && !base.origin?.unread;
  const report = Object.fromEntries(Object.entries(sizes).map(([name, size]) => [name, exact ? settle(size, exactRow(base[name]), raises[name], since(commit, base.origin)).row : { ...size, settled: null }]));
  writeFileSync(join(dir, `${check}.json`), `${JSON.stringify(report, null, 2)}\n`);
}

/** The sizes over their exact ceilings in a report of main, each with the commit that put it over. */
export function mainBreaches(report) {
  return Object.entries(report)
    .map(([name, row]) => [name, exactRow(row)])
    .filter(([, row]) => typeof row.settled === "number" && row.bytes > row.settled)
    .map(([name, row]) => `${name}: ${row.bytes} bytes, over its ceiling of ${row.settled}${row.over ? ` since ${row.over}` : ""}`);
}

/**
 * Judges a run's sizes. Each size is `{ bytes, ceiling, budget }`; `base` is the base commit's report. On a pull request or in
 * the merge queue (`pull`) a size fails when it is over its exact ceiling and what this change's own raises let it add, or grew
 * past its budget and those. One whose base was over already passes when this change added nothing to it. By hand (`local`)
 * nothing says what was measured, so only the most every raise together could allow fails, and on main nothing does. Returns
 * `ok`, the failures, the ones where this change is the first to cross a ceiling (`tips`), and a line for every size.
 */
export function judgeSizes(sizes, { mode, base, raises = readRaises(), own = ownRun() }) {
  const lines = [];
  const failures = [];
  const tips = [];
  const fail = (line) => {
    failures.push(line);
    lines.push(line);
  };
  for (const [name, size] of Object.entries(sizes)) {
    const was = exactRow(base?.[name]);
    const idle = Math.max(raises[name]?.extra ?? 0, was ? size.ceiling + (raises[name]?.fixed ?? 0) - was.plain : 0);
    const unread = idle > 0 ? `. +${idle} of its ceiling's constant, or of a raise in ceiling-raises/ that doesn't say "up to", gives no room: write it as \`up to +<bytes>\`` : "";
    if (mode !== "pull" || (base && !was)) {
      const most = effectiveCeiling(name, size.ceiling, raises);
      const line = `${name}: ${size.bytes} bytes, ${size.bytes > most ? "over" : "under"} its ceiling of ${most}${mode === "pull" ? " (the base commit has no such size to compare with)" : ""}${unread}`;
      if (size.bytes > most && mode !== "main") fail(line);
      else lines.push(line);
      continue;
    }
    if (!was) {
      fail(`${name}: ${size.bytes} bytes, and nothing to compare with: the step that reads or measures the base commit's sizes left none. That is no fault of this page. Run this job again`);
      continue;
    }
    const { allowed, stays, limit, wasOver, replaced } = settle(size, was, raises[name]);
    const grew = size.bytes - was.bytes;
    const most = size.budget + Math.max(allowed, limit - was.ceiling);
    const behind = base.origin?.behind > 0 ? base.origin : null;
    const where = behind ? ` (measured at ${behind.commit.slice(0, 7)}, ${behind.behind} commit${behind.behind === 1 ? "" : "s"} before the commit this merges into; the growth includes theirs)` : "";
    const growth = `${grew >= 0 ? `${grew} more` : `${-grew} less`} than its base's ${was.bytes}${where}`;
    const advice = raiseAdvice({ name, grew, replaced, own });
    if (grew > most) fail(`${name}: ${size.bytes} bytes, ${growth}, over the ${most} a pull request may add. Make it smaller, or ${advice}${unread}`);
    else if (size.bytes > limit) {
      fail(`${name}: ${size.bytes} bytes, ${growth}, within the ${most} a pull request may add, but ${wasOver ? `still over its ceiling of ${was.settled}: its base was over too` : `past its ceiling of ${limit} for the first time: this pull request tips it over`}. ${grew > 0 ? `${advice[0].toUpperCase()}${advice.slice(1)}, or make it smaller` : "It didn't grow, so its ceiling went down"}${unread}`);
      if (!wasOver) tips.push(failures.at(-1));
    } else if (wasOver) lines.push(`${name}: ${size.bytes} bytes, ${growth}, over its ceiling as its base was${was.over ? `, since ${was.over}` : ""}: that is no fault of this change`);
    else lines.push(`${name}: ${size.bytes} bytes, ${growth}, within the ${most} a pull request may add, under its ceiling of ${limit}${allowed > 0 ? `, with the +${allowed} its raise allows: +${stays} of it stays` : ""}`);
  }
  return { ok: failures.length === 0, failures, lines, tips };
}

/**
 * What a change that adds too much is told to do. Its own run names the growth it measured and a figure at most 65 bytes above
 * it, since the same change measures a few bytes differently on each main. A merge group measures other changes' bytes too.
 */
function raiseAdvice({ name, grew, replaced, own }) {
  if (!own) return "update the branch from main once what is ahead of it has merged: its own run then names the raise to write, if it needs one";
  return `say why in this change's own file in ceiling-raises/, as \`ceiling-raise: ${name} up to +${Math.ceil((grew + 16) / 50) * 50 + replaced} <why>\`: this run measured +${grew}${replaced > 0 ? `, and +${replaced} is what the raises it takes out said` : ""}`;
}

/**
 * The one file in a zip as GitHub serves an artifact (stored or deflated), as text. Its sizes are read from the central
 * directory at the end, since a zip written as a stream records none in the file's own header.
 */
export function readZipEntry(zip) {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end === -1) throw new Error("not a zip file");
  const central = zip.readUInt32LE(end + 16);
  if (zip.readUInt32LE(central) !== 0x02014b50) throw new Error("a zip without its central directory");
  const method = zip.readUInt16LE(central + 10);
  const size = zip.readUInt32LE(central + 20);
  const local = zip.readUInt32LE(central + 42);
  const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
  const data = zip.subarray(start, start + size);
  if (method === 0) return data.toString("utf8");
  if (method === 8) return inflateRawSync(data).toString("utf8");
  throw new Error(`zip compression method ${method} is not read here`);
}

/** The base step's signal covers the response body and redirects as well as the initial connection. */
async function rest({ fetch, api, repo, token, signal }, path, raw = false) {
  const url = `${api}/repos/${repo}/${path}`;
  for (let tries = 1; ; tries += 1) {
    try {
      const response = await fetch(url, { signal, headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json" } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return raw ? await response.arrayBuffer() : await response.json();
    } catch (error) {
      if (tries === 3 || signal?.aborted || /^HTTP 4/.test(error.message)) throw new Error(`${url}: ${error.message ?? error}`, { cause: error });
      await sleep(tries * 1_000);
    }
  }
}

/** A commit's tree and its first parent's sha (null for a root commit). */
async function commitOf(gh, sha) {
  const commit = await rest(gh, `commits/${sha}`);
  return { tree: commit.commit.tree.sha, parent: commit.parents?.[0]?.sha ?? null };
}

/** The tree a commit records. */
async function treeOf(gh, sha) {
  return (await commitOf(gh, sha)).tree;
}

/** The newest unexpired artifact with that name that says each exact ceiling, as `{ report, artifact }`, or null. */
async function newestReport(gh, name) {
  const { artifacts } = await rest(gh, `actions/artifacts?name=${encodeURIComponent(name)}&per_page=20`);
  const live = artifacts.filter((artifact) => !artifact.expired).toSorted((a, b) => b.created_at.localeCompare(a.created_at));
  for (const { id } of live) {
    const report = JSON.parse(readZipEntry(Buffer.from(await rest(gh, `actions/artifacts/${id}/zip`, true))));
    if (isExact(report)) return { report, artifact: id };
  }
  return null;
}

/**
 * The report of the commit `sha` merges into (its first parent): that commit's tree's newest artifact for the check, or
 * else the nearest one along main's first-parent history before it, up to LOOKBACK commits in all. Returns
 * `{ report, from, artifact, commit, behind, path }`, where `behind` counts the commits between and `path` lists them, newest
 * first, or `{ report: null, why }`, with `unread` when GitHub didn't answer, which says nothing of whether there is one.
 */
export async function baseReport({ check, sha, fetch = globalThis.fetch, ...options }) {
  const gh = { fetch, ...options };
  const read = gh.readCommit ?? ((id) => commitOf(gh, id));
  try {
    let commit = (await read(sha)).parent;
    if (!commit) return { report: null, why: `${sha} has no parent to compare with` };
    let first;
    const path = [];
    for (let behind = 0; commit && behind < LOOKBACK; behind += 1) {
      const { tree, parent } = await read(commit);
      const name = reportName(check, tree);
      first ??= name;
      const found = await newestReport(gh, name);
      if (found) return { report: found.report, from: name, artifact: found.artifact, commit, behind, path };
      path.push(commit);
      commit = parent;
    }
    return { report: null, why: `no artifact named ${first}, nor for the ${LOOKBACK - 1} commits before it on main: their runs did not measure it, or the artifacts expired` };
  } catch (error) {
    return { report: null, unread: true, why: String(error.message ?? error) };
  }
}

/** Each check's breaches in a commit's tree, from its reports: `{ breaches, missing }`. */
export async function treeBreaches({ checks, sha, repo, api, token, fetch = globalThis.fetch }) {
  const gh = { fetch, api, repo, token };
  const tree = await treeOf(gh, sha);
  const breaches = [];
  const missing = [];
  for (const check of checks) {
    const found = await newestReport(gh, reportName(check, tree));
    if (found) breaches.push(...mainBreaches(found.report));
    else missing.push(reportName(check, tree));
  }
  return { breaches, missing };
}

const settleAll = (sizes, was, raises, commit) => Object.fromEntries(Object.entries(sizes).map(([name, size]) => [name, settle(size, was[name], raises[name], commit).row]));

/**
 * The exact sizes of the commit merged into, `into`, for a check: from a report of it, or carried forward from an earlier
 * one. `measure(commit)` builds a commit and returns the check's sizes there. It is asked only for the commits that changed a
 * raise since that report, the one before each, and `into` when this change (`raises`) changes one or there is no report.
 */
export async function exactBase(found, into, { raises, raisesOf, measure }) {
  const at = (report, commit, behind) => Object.defineProperty(report, "origin", { value: { commit, behind, into }, enumerable: false });
  if (!found.report) {
    const then = raisesOf(into);
    return at(Object.fromEntries(Object.entries(await measure(into)).map(([name, size]) => {
      const { fixed, upTo } = then[name] ?? none;
      const more = Math.max(0, size.bytes - size.ceiling - fixed);
      return [name, { ...size, plain: size.ceiling + fixed, settled: size.ceiling + fixed + more, raises: Object.fromEntries(Object.entries(upTo).map(([file, most]) => [file, { upTo: most, measured: 0 }])), ...(more > 0 ? { found: more } : {}) }];
    })), into, 0);
  }
  let state = Object.fromEntries(Object.entries(found.report).map(([name, row]) => [name, exactRow(row)]));
  const names = Object.keys(state);
  if (found.behind === 0) return at(state, into, 0);
  // Read even when nothing was raised: it leaves `into` in the checkout, where judgeRun may have to build it.
  const newest = raisesOf(into);
  let measured = found.behind;
  // A commit's place in `path` is how far it is behind `into`, which is path[0].
  const step = async (place) => {
    if (measured === place) return;
    const then = raisesOf(found.path[place]);
    state = settleAll(await measure(found.path[place]), state, then, since(found.path[place], { commit: found.path[measured] ?? found.commit }, measured - place - 1));
    measured = place;
  };
  // One commit at a time: a raise taken out and another put in look like no change from end to end.
  let before = raisesOf(found.commit);
  for (let place = found.behind - 1; place >= 0; place -= 1) {
    const then = raisesOf(found.path[place]);
    if (saysOther(names, then, before)) {
      await step(place + 1);
      await step(place);
    }
    before = then;
  }
  if (saysOther(names, raises, newest)) await step(0);
  return at(state, found.path[measured] ?? found.commit, measured);
}

/** How long the builds of one step may take: the e2e job has 20 minutes, of which its specs take about 9. */
const BUILD_MS = 8 * 60_000;
/** How long the one build inside a test may take (judgeRun): it took 75 seconds on CI, install included. */
export const LATE_BUILD_MS = 4 * 60_000;

/** Builds a commit in a folder of its own and measures it: the site's pages, or the page patterns. */
export async function buildAndMeasure(commit, kind, deadline) {
  const dir = mkdtempSync(join(tmpdir(), "ouro-size-"));
  const run = (command, ...args) => execFileSync(command, args, { cwd: dir, stdio: ["ignore", "ignore", "inherit"], timeout: Math.max(1, deadline - Date.now()), killSignal: "SIGKILL" });
  try {
    git(["worktree", "add", "--detach", "--force", dir, commit]);
    run("pnpm", "i", "--frozen-lockfile", "--prefer-offline");
    if (kind === "site") {
      run("pnpm", "site:build");
      const { measureSite } = await import("./size-early.mjs");
      return measureSite(join(dir, "site/dist"), readFileSync(join(dir, "site/e2e/catalog.spec.ts"), "utf8"));
    }
    const { measureAll, patternSizes } = await import(pathToFileURL(join(dir, "scripts/pattern-size.mjs")).href);
    return { patterns: patternSizes(await measureAll({ registry: JSON.parse(readFileSync(join(dir, "registry.json"), "utf8")), work: join(dir, "node_modules/.cache/pattern-size") })) };
  } finally {
    try {
      git(["worktree", "remove", "--force", dir]);
    } catch {
      rmSync(dir, { recursive: true, force: true });
    }
  }
}

/** The builds judgeRun made in this process, which its checks share. */
const lateBuilds = new Map();

/**
 * Writes a run's report and judges it. A failure over an older base may be the bytes of the commits between, so before one
 * counts, the commit merged into is built and the sizes judged over that: nobody fails for bytes that aren't theirs.
 */
export async function judgeRun(check, sizes, { dir = reportDir, mode = gateMode(), raises = readRaises(), own = ownRun(), raisesOf = raisesAt, build = buildAndMeasure, log = console.log } = {}) {
  let base = readBase(check, dir);
  const judged = () => {
    writeReport(check, sizes, dir, { raises, base });
    return judgeSizes(sizes, { mode, base, raises, own });
  };
  const verdict = judged();
  const unmeasured = (why) => {
    const line = `${why}. Run this job again`;
    return { ok: false, failures: [line, ...verdict.failures], lines: [line, ...verdict.lines], tips: [] };
  };
  if (!verdict.ok && base?.origin?.unread) return unmeasured(`GitHub didn't give main's ${check} report, which may leave these pages more room than the build that stood in for it: ${base.origin.unread}`);
  if (verdict.ok || mode !== "pull" || !(base?.origin?.behind > 0)) return verdict;
  const { into } = base.origin;
  log(`${check}: over, compared with an older commit. Building ${into.slice(0, 9)}, which this merges into, to tell whose bytes they are.`);
  try {
    const kind = check === "patterns" ? "patterns" : "site";
    if (!lateBuilds.has(`${kind} ${into}`) || build !== buildAndMeasure) lateBuilds.set(`${kind} ${into}`, build(into, kind, Date.now() + LATE_BUILD_MS));
    base = settleAll((await lateBuilds.get(`${kind} ${into}`))[check], base, raisesOf(into), since(into, base.origin, base.origin.behind - 1));
  } catch (error) {
    return unmeasured(`Main's own ${check} sizes could not be measured, so nothing says whose bytes put a size over: ${String(error.message ?? error).split("\n")[0]}`);
  }
  return judged();
}

/**
 * Writes the sizes each check compares with. With `build` null nothing is built: a base that would need it is left out, for a
 * caller that isn't the verdict (size-early.mjs, size-budget.mjs). Otherwise a failed build throws, naming itself.
 */
export async function writeBaseReports(checks, github, { dir = reportDir, run = git, build = buildAndMeasure, raises = readRaises(), log = console.log } = {}) {
  const gh = { fetch: globalThis.fetch, ...github, signal: globalThis.AbortSignal.timeout(60_000) };
  const commits = new Map();
  const readCommit = (sha) => {
    if (!commits.has(sha)) commits.set(sha, commitOf(gh, sha));
    return commits.get(sha);
  };
  const memo = (read) => {
    const known = new Map();
    return (key) => {
      if (!known.has(key)) known.set(key, read(key));
      return known.get(key);
    };
  };
  let into;
  // CI's checkout is one commit. A checkout that has them all is left alone: --depth would cut its history.
  const fetched = memo((list) => {
    try {
      for (const commit of list.split(" ")) run(["cat-file", "-e", `${commit}^{commit}`]);
    } catch (error) {
      if (error.status !== 1 && error.status !== 128) throw error;
      run(["fetch", "--quiet", "--no-tags", `--depth=${list.split(" ").length}`, "origin", into], 60_000);
    }
  });
  const deadline = Date.now() + BUILD_MS;
  const builds = memo((key) => {
    const [kind, commit] = key.split(" ");
    log(`Building ${commit.slice(0, 9)} to measure its ${kind === "site" ? "pages" : "patterns"}: no report says what it added.`);
    return build(commit, kind, deadline);
  });
  const found = await Promise.all(checks.map((check) => baseReport({ ...gh, check, readCommit })));
  for (const [i, check] of checks.entries()) {
    const file = join(dir, `base-${check}.json`);
    const origin = join(dir, `base-${check}.origin.json`);
    rmSync(file, { force: true });
    rmSync(origin, { force: true });
    try {
      // The git checkout names the commit merged into when GitHub's API doesn't answer.
      into ??= await readCommit(gh.sha).then((commit) => commit.parent, () => run(["cat-file", "-p", gh.sha]).match(/^parent (\w+)$/m)?.[1]);
      // A report that may be there is not replaced: what is built stands in for this run alone (judgeRun), and its report says nothing.
      const base = await exactBase(found[i], into, {
        raises,
        raisesOf: memo((commit) => {
          fetched([into, ...(found[i].path ?? []).slice(1), ...(found[i].behind > 0 ? [found[i].commit] : [])].join(" "));
          return raisesAt(commit, run);
        }),
        measure: async (commit) => {
          if (!build) throw new Error("this step builds nothing");
          fetched([into, ...(found[i].path ?? []).slice(1), ...(found[i].behind > 0 ? [found[i].commit] : [])].join(" "));
          return (await builds(`${check === "patterns" ? "patterns" : "site"} ${commit}`))[check];
        },
      });
      if (found[i].unread) base.origin.unread = found[i].why;
      mkdirSync(dir, { recursive: true });
      writeFileSync(file, `${JSON.stringify(base, null, 2)}\n`);
      writeFileSync(origin, `${JSON.stringify(base.origin)}\n`);
      log(`${check}: the base's sizes, ${found[i].report ? `from artifact ${found[i].from} (${found[i].artifact}), ${found[i].behind} behind` : `measured, as there was ${found[i].why}`}; compared with ${base.origin.commit}, ${base.origin.behind} before the commit this merges into`);
    } catch (error) {
      const why = String(error.message ?? error).split("\n")[0];
      if (build) throw new Error(`Main's own ${check} sizes could not be measured, so this change was not judged: ${why}. Nothing says its pages are too large. Run this job again.`, { cause: error });
      log(`::notice title=No base sizes for ${check}::${why}. This step judges only the most the raises could allow.`);
    }
  }
}

/** Whether this shard runs the test that judges a check, so that the others read and build nothing. */
function judgesHere(check, env = process.env) {
  if (!env.SHARD) return true;
  const list = (script, ...args) => execFileSync(process.execPath, [join(repo, "scripts", script), ...args], { cwd: repo, encoding: "utf8" }).split(/\s+/).filter(Boolean);
  if (check === "patterns") return list("shard.mjs", "scripts", env.SHARD).includes("scripts/pattern-size.test.mjs");
  const selected = env.FULL === "false" ? list("test-impact.mjs", "e2e", env.COMPONENTS ?? "") : [];
  return list("shard.mjs", "e2e", env.SHARD, ...selected).includes("site/e2e/catalog.spec.ts");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [command, ...args] = process.argv.slice(2);
  const checks = args.filter((arg) => arg !== "--no-build");
  const github = { repo: process.env.GITHUB_REPOSITORY, api: process.env.GITHUB_API_URL ?? "https://api.github.com", token: process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN, sha: process.env.SIZE_SHA || process.env.GITHUB_SHA };
  if (command === "base") {
    if (!judgesHere(checks[0])) console.log("Another shard judges these sizes.");
    else
      try {
        await writeBaseReports(checks, github, args.includes("--no-build") ? { build: null } : {});
      } catch (error) {
        // On main no size fails a run: its report then says that the exact ceiling is unknown.
        console.log(`::${gateMode() === "pull" ? "error" : "warning"} title=Main's sizes were not measured::${error.message}`);
        if (gateMode() === "pull") process.exitCode = 1;
      }
  } else if (command === "main") {
    const { breaches, missing } = await treeBreaches({ checks, ...github });
    for (const name of missing) console.log(`::notice title=No sizes measured::no artifact named ${name}: the run that measured this tree uploaded none, so its ceilings are not checked here.`);
    for (const breach of breaches) console.log(`::error title=Size over its ceiling on main::${breach}`);
    if (process.env.GITHUB_OUTPUT) writeFileSync(process.env.GITHUB_OUTPUT, `breaches=${breaches.join("; ")}\n`, { flag: "a" });
  } else {
    console.error("usage: node scripts/size-gate.mjs base [--no-build] <check>… | main <check>…");
    process.exit(2);
  }
}
