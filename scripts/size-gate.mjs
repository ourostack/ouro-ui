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
// On a pull request's own run (not in the merge queue, where a pull request ahead in the group can shrink a size), a
// raise must carry almost no new slack: a size whose ceiling this pull request raised fails when the raise exceeds, by
// more than twice DRIFT, its few spare bytes, what this run measured — up to its growth over base when crossing the ceiling, or else the bytes
// over the ceiling or budget — so a raise with slack never waits for a person to spot it, while concurrent raising pull
// requests on a base with unused headroom do not double-spend that headroom when they stack. On a direct base it also
// fails when the raise is short of that growth, because it then spends the headroom that a pull
// request ahead of it in the merge queue may use. Two that raise nothing and fit alone can still go over together. The base's report records
// the raises it carried, so only this pull request's own raise is judged. When the base's report cannot say (it
// predates raise recording, or was measured commits back), the raise files the pull request adds or edits since the
// commit it merges into say its own raise instead. Only then does the base step read them with git, once for all the
// checks, and write .tmp/size/own-raises.json. If the comparison fails, only the rows that need it fail exactness.
//
// A base measured commits back cannot say this change's own growth, so no raise is judged over one: that is left to a run
// whose base is the commit it merges into. Judging it there failed correct raises, with no figure that passed both (#7440).
//
//   node scripts/size-gate.mjs base <check>   fetch the base commit's report (CI, on a pull request or in the merge queue)
//   node scripts/size-gate.mjs main <check>…  list the sizes over their ceilings in this commit's tree (CI, on main)
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";
import { badRaise } from "./ceiling-fold.mjs";
import { writeAtomic } from "./write-atomic.mjs";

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

/**
 * A raise as a delta: each file in ceiling-raises/ holds lines `ceiling-raise: <size name> +<bytes> <reason>`, and a size's
 * ceiling is its constant plus every delta named for it. Pull requests whose raises are deltas stack in a merge group in any
 * order, where absolute ceilings made whichever sat behind measure the sum against one pull request's number.
 */
export function readRaises(dir = join(repo, "ceiling-raises")) {
  if (!existsSync(dir)) return {};
  return sumRaises(readdirSync(dir).filter((f) => f.endsWith(".md")).sort().map((file) => [file, readFileSync(join(dir, file), "utf8")]));
}

/** The raises a set of ceiling-raises files hold, each `[file name, text]`, summed by size. */
function sumRaises(files) {
  const raises = {};
  for (const [file, text] of files) {
    for (const line of text.split("\n")) {
      if (!line.startsWith("ceiling-raise:")) continue;
      const bad = badRaise(line);
      if (bad) throw new Error(`ceiling-raises/${file}: "${line}": ${bad}`);
      const m = /^ceiling-raise: (.+?) \+(\d+) /.exec(line);
      raises[m[1]] = (raises[m[1]] ?? 0) + Number(m[2]);
    }
  }
  return raises;
}

/** A pull request's own raises: each size's raises at its head less those at the commit it merges into, where it added some. */
export function ownRaises(headRaises, baseRaises) {
  return Object.fromEntries(Object.entries(headRaises).filter(([name, bytes]) => bytes > (baseRaises[name] ?? 0)).map(([name, bytes]) => [name, bytes - (baseRaises[name] ?? 0)]));
}

const git = (args, timeout) => execFileSync("git", args, { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout, killSignal: "SIGKILL" });

/**
 * The raises the checkout's HEAD adds over `into`, the commit it merges into, read from the raise files it adds or edits.
 * CI checks out one commit, so this fetches `into` when it is missing; in a shallow checkout of the merge commit, which has
 * no history to find a merge base in, `into` is its first parent and so is the merge base.
 */
export function gitOwnRaises(into, run = git) {
  try {
    run(["cat-file", "-e", `${into}^{commit}`]);
  } catch (error) {
    if (error.status !== 1 && error.status !== 128) throw error;
    run(["fetch", "--quiet", "--no-tags", "--depth=1", "origin", into]);
  }
  let base;
  try {
    base = run(["merge-base", "HEAD", into]).trim();
  } catch (error) {
    if (error.status !== 1) throw error;
    const parents = run(["cat-file", "-p", "HEAD"]).split("\n\n")[0].split("\n").filter((l) => l.startsWith("parent ")).map((l) => l.slice(7));
    if (parents[0] !== into) throw new Error(`no merge base of HEAD and ${into} in this checkout`, { cause: error });
    base = into;
  }
  // Only additions and deletions have a missing side. A timed-out show must not count as an empty file.
  const changes = run(["diff", "--no-renames", "--name-status", "-z", base, "HEAD", "--", "ceiling-raises/"]).split("\0");
  const before = [];
  const after = [];
  for (let i = 0; i < changes.length - 1; i += 2) {
    const status = changes[i];
    const path = changes[i + 1];
    if (!path.endsWith(".md")) continue;
    const name = path.slice("ceiling-raises/".length);
    if (status !== "A") before.push([name, run(["show", `${base}:${path}`])]);
    if (status !== "D") after.push([name, run(["show", `HEAD:${path}`])]);
  }
  return ownRaises(sumRaises(after), sumRaises(before));
}

/** An empty object proves no raises; null means there is no completed comparison. */
export function readOwnRaises(dir = reportDir) {
  const file = join(dir, "own-raises.json");
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
}

/**
 * Whether a run judges a raise as exact: on a pull request's own run only. In a merge group the run measures the pull
 * request on top of those ahead of it, which can shrink a size, so a raise its own run measured exactly reads as slack.
 */
export function exactRaise(env = process.env) {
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

/**
 * Writes a check's report: each size's name, its bytes, its ceiling, the most a pull request may add to it, and the
 * raises its ceiling carries, which the next pull request's base reads to tell its own raise from those before it.
 */
export function writeReport(check, sizes, dir = reportDir, raises = readRaises()) {
  mkdirSync(dir, { recursive: true });
  const report = Object.fromEntries(Object.entries(sizes).map(([name, size]) => [name, { ...size, raise: raises[name] ?? 0 }]));
  writeFileSync(join(dir, `${check}.json`), `${JSON.stringify(report, null, 2)}\n`);
}

/** A size's ceiling as the gate judges it: its constant plus every delta the raises name for it. */
export function effectiveCeiling(name, ceiling, raises = readRaises()) {
  return ceiling + (raises[name] ?? 0);
}

/** The sizes over their ceilings. */
export function mainBreaches(sizes, raises = readRaises()) {
  return Object.entries(sizes)
    .map(([name, size]) => [name, { ...size, ceiling: size.ceiling + (raises[name] ?? 0) }])
    .filter(([, size]) => size.bytes > size.ceiling)
    .map(([name, size]) => `${name}: ${size.bytes} bytes, over its ceiling of ${size.ceiling}`);
}

/**
 * Judges a run's sizes. Each size is `{ bytes, ceiling, budget }`; `base` is the base commit's report, or null when
 * there is none. Returns `ok`, the failures (which, for a pull request, include a size over its ceiling whatever its
 * base, not only its own growth over budget), a tip naming the failures where this change is the first to carry a
 * size past its ceiling (its base was still under), and a line for every size for the job's log. With `exact` (a pull
 * request's own run, `exactRaise()`), a size whose ceiling this pull request raised also fails when its raise exceeds
 * what this run measured by more than twice DRIFT (allowing up to the growth over its base when crossing that base's
 * ceiling, so concurrent raising pull requests do not double-spend base headroom when stacked), or, where it leaves the
 * ceiling's constant alone, is short of that growth. Neither is judged over a base measured commits back. Its own raise is what
 * its base's report says, or else what `own` (its raise files, `readOwnRaises()`) says.
 */
export function judgeSizes(rawSizes, { mode, base, raises = readRaises(), exact = exactRaise(), own = readOwnRaises() }) {
  const sizes = Object.fromEntries(Object.entries(rawSizes).map(([name, size]) => [name, { ...size, ceiling: size.ceiling + (raises[name] ?? 0) }]));
  const lines = [];
  const failures = [];
  const tips = [];
  for (const [name, size] of Object.entries(sizes)) {
    const over = size.bytes > size.ceiling;
    const was = mode === "pull" ? base?.[name] : undefined;
    if (mode === "pull" && was) {
      const grew = size.bytes - was.bytes;
      const allowed = size.budget + Math.max(0, size.ceiling - was.ceiling);
      const behind = base.origin?.behind > 0 ? base.origin : null;
      const where = behind ? ` (measured at ${behind.commit.slice(0, 7)}, ${behind.behind} commit${behind.behind === 1 ? "" : "s"} before the commit this merges into; the growth includes theirs)` : "";
      const raised = raisedBy(name, size, was, behind, own);
      const growth = `${grew >= 0 ? `${grew} more` : `${-grew} less`} than its base's ${was.bytes}${where}`;
      const needed = raised === null ? null : exactRaiseCap({ bytes: size.bytes, baseCeiling: size.ceiling - raised, grew, budget: size.budget });
      if (grew > allowed) {
        failures.push(`${name}: ${size.bytes} bytes, ${growth}, over the ${allowed} a pull request may add. Make it smaller, or raise its ceiling with the new measurement and why`);
        lines.push(failures.at(-1));
      } else if (over) {
        const first = was.bytes <= size.ceiling;
        const failure = `${name}: ${size.bytes} bytes, ${growth}, within the ${allowed} a pull request may add, but ${first ? `past its ceiling of ${size.ceiling} for the first time: this pull request tips it over` : `still over its ceiling of ${size.ceiling}: its base was over too`}. ${first ? raiseAdvice({ needed, raised, exact, behind }) : "Raise the ceiling with the new measurement and why"}, or make it smaller`;
        failures.push(failure);
        if (first) tips.push(failure);
        lines.push(failure);
      } else if (exact && raised === null) {
        failures.push(`${name}: cannot verify this pull request's ceiling raise. The Git comparison is unavailable. See "No own raises read" in the base size step.`);
        lines.push(failures.at(-1));
      } else if (exact && !behind && raised > 0 && raised > (needed > 0 ? needed + 2 * DRIFT : 0)) {
        const fix = needed > 0 ? `Set the raise to +${needed + DRIFT}, the ${needed} this run measured and ${DRIFT} spare` : "Drop the raise: this run measured it under the ceiling without one";
        failures.push(`${name}: ${size.bytes} bytes, under the ceiling of ${size.ceiling} this pull request raised by ${raised}: ${raised - needed} bytes of slack. ${fix}`);
        lines.push(failures.at(-1));
      } else if (exact && !behind && raised > 0 && rawSizes[name].ceiling === was.ceiling && raised < needed) {
        failures.push(`${name}: ${size.bytes} bytes, ${growth}, under its ceiling of ${size.ceiling}, but its raise of +${raised} is ${needed - raised} bytes short of its full growth, so bytes added ahead of it in the merge queue could tip it. Set the raise to +${needed + DRIFT}, that growth and ${DRIFT} spare`);
        lines.push(failures.at(-1));
      } else {
        lines.push(`${name}: ${size.bytes} bytes, ${growth}, within the ${allowed} a pull request may add, under its ceiling of ${size.ceiling}`);
      }
      continue;
    }
    const line = `${name}: ${size.bytes} bytes, ${over ? "over" : "under"} its ceiling of ${size.ceiling}${mode === "pull" ? " (no measurement of the base commit to compare with)" : ""}`;
    lines.push(line);
    if (over && mode !== "main") failures.push(line);
  }
  return { ok: failures.length === 0, failures, lines, tips };
}

/**
 * The raise a pull request's own run measured it needs, before the spare bytes (DRIFT) it may carry on top: when bytes cross the base's ceiling,
 * up to the growth over base (`grew`), so concurrent raising pull requests preserve rather than double-spend base
 * headroom when stacked; otherwise only the bytes over the ceiling or budget. Over a base
 * measured commits back the growth includes theirs, so it is advice there, never a limit (#7440).
 */
function exactRaiseCap({ bytes, baseCeiling, grew, budget }) {
  const needed = Math.max(0, bytes - baseCeiling, grew - budget);
  return bytes > baseCeiling ? Math.max(needed, grew) : needed;
}

/**
 * The spare bytes a raise is told to carry over what its own run measured; up to twice that passes. The same change's gzip
 * size shifts by a few bytes with the main it is measured on, so on a main with no room left an exact raise is tipped by its
 * own growth: #5967 raised a page by 27, the merge queue measured 29 and 30, and it was dropped again and again (#7247). A
 * raise short of the growth spends the room main had left, which a pull request ahead of it in the queue may use, so it fails.
 */
const DRIFT = 8;

/**
 * What a pull request that tips a ceiling is told to do. Only its own run names a figure, the whole raise to set, counting
 * what it raised already: a merge group and fresh-main measure other pull requests' bytes too, so a figure from them could
 * be one its own run then rejects. Its own run can have the same trouble when its base was measured commits back, and says so.
 */
function raiseAdvice({ needed, raised, exact, behind }) {
  if (!exact) return "Update the branch from main once what is ahead of it has merged: its own run then names the raise to set, if it needs one";
  if (needed === null || needed <= Math.max(0, raised)) return "Raise the ceiling with the new measurement and why";
  return `Set its raise in ceiling-raises/ to +${needed + DRIFT}, the ${needed} it needs and ${DRIFT} spare, and say why${behind ? " (that growth includes other commits', so a run compared with the commit it merges into may name another figure)" : ""}`;
}

/** How much this pull request raised a size's ceiling: from its base's report when that says, else from its raise files. */
function raisedBy(name, size, was, behind, own) {
  if (!behind && was.raise !== undefined) return size.ceiling - (was.ceiling + was.raise);
  return own === null ? null : (own[name] ?? 0);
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
  try {
    const response = await fetch(url, { signal, headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json" } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return raw ? await response.arrayBuffer() : await response.json();
  } catch (error) {
    throw new Error(`${url}: ${error.message ?? error}`, { cause: error });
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

/** The newest unexpired artifact with that name, as `{ report, artifact }`, or null. */
async function newestReport(gh, name) {
  const { artifacts } = await rest(gh, `actions/artifacts?name=${encodeURIComponent(name)}&per_page=20`);
  const live = artifacts.filter((artifact) => !artifact.expired).toSorted((a, b) => b.created_at.localeCompare(a.created_at));
  if (live.length === 0) return null;
  const zip = Buffer.from(await rest(gh, `actions/artifacts/${live[0].id}/zip`, true));
  return { report: JSON.parse(readZipEntry(zip)), artifact: live[0].id };
}

/**
 * The report of the commit `sha` merges into (its first parent): that commit's tree's newest artifact for the check, or
 * else the nearest one along main's first-parent history before it, up to LOOKBACK commits in all. Returns
 * `{ report, from, artifact, commit, behind }`, where `behind` counts the commits between, or `{ report: null, why }`.
 */
export async function baseReport({ check, sha, fetch = globalThis.fetch, ...options }) {
  const gh = { fetch, ...options };
  const read = gh.readCommit ?? ((id) => commitOf(gh, id));
  try {
    let commit = (await read(sha)).parent;
    if (!commit) return { report: null, why: `${sha} has no parent to compare with` };
    let first;
    for (let behind = 0; commit && behind < LOOKBACK; behind += 1) {
      const { tree, parent } = await read(commit);
      const name = reportName(check, tree);
      first ??= name;
      const found = await newestReport(gh, name);
      if (found) return { report: found.report, from: name, artifact: found.artifact, commit, behind };
      commit = parent;
    }
    return { report: null, why: `no artifact named ${first}, nor for the ${LOOKBACK - 1} commits before it on main: their runs did not measure it, or the artifacts expired` };
  } catch (error) {
    return { report: null, why: String(error.message ?? error) };
  }
}

/** Each check's breaches in a commit's tree, from its reports: `{ breaches, missing }`. */
export async function treeBreaches({ checks, sha, repo, api, token, fetch = globalThis.fetch, raises = readRaises() }) {
  const gh = { fetch, api, repo, token };
  const tree = await treeOf(gh, sha);
  const breaches = [];
  const missing = [];
  for (const check of checks) {
    const found = await newestReport(gh, reportName(check, tree));
    if (found) breaches.push(...mainBreaches(found.report, raises));
    else missing.push(reportName(check, tree));
  }
  return { breaches, missing };
}

/** A direct report records the raises used by raisedBy, including explicit zeroes. */
function needsRaiseFiles({ report, behind }) {
  return report && (behind > 0 || Object.values(report).some((size) => size.raise === undefined));
}

/** Writes the comparisons the size checks will read, reporting any missing measurements. */
export async function writeBaseReports(checks, github, { dir = reportDir, run = git, exact = exactRaise(), log = console.log, now = () => globalThis.performance.now() } = {}) {
  // All checks share CI's two minutes. Leave 20 seconds for a late Git fallback and 10 for startup and exit.
  const deadline = now() + 110_000;
  const gh = { fetch: globalThis.fetch, ...github, signal: globalThis.AbortSignal.timeout(90_000) };
  const ownPath = join(dir, "own-raises.json");
  rmSync(ownPath, { force: true });
  const commits = new Map();
  const readCommit = (sha) => {
    if (!commits.has(sha)) commits.set(sha, commitOf(gh, sha));
    return commits.get(sha);
  };
  async function writeBase(check) {
    const file = join(dir, `base-${check}.json`);
    const origin = join(dir, `base-${check}.origin.json`);
    const found = await baseReport({ ...gh, check, readCommit });
    if (found.report) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(file, `${JSON.stringify(found.report, null, 2)}\n`);
      writeFileSync(origin, `${JSON.stringify({ commit: found.commit, behind: found.behind })}\n`);
      const earlier = found.behind > 0 ? `, measured at ${found.commit}, ${found.behind} commit${found.behind === 1 ? "" : "s"} before the commit this merges into, which has no report yet: the growth includes the commits between` : "";
      log(`${check}: the base's sizes, from artifact ${found.from} (${found.artifact})${earlier}`);
    } else {
      rmSync(file, { force: true });
      rmSync(origin, { force: true });
      log(`::notice title=No base sizes for ${check}::${found.why}. Its sizes are judged by their ceilings.`);
    }
    return found;
  }
  const reports = await Promise.all(checks.map(writeBase));
  if (!exact || !reports.some(needsRaiseFiles)) return;

  const { parent: into } = await readCommit(gh.sha);
  let phase;
  try {
    const own = gitOwnRaises(into, (args) => {
      phase = `git ${args[0]}`;
      const remaining = Math.ceil(deadline - now());
      if (remaining <= 0) throw new Error("base size deadline reached");
      return run(args, remaining);
    });
    phase = "writing own-raises.json";
    writeAtomic(ownPath, `${JSON.stringify(own, null, 2)}\n`);
    log(`This pull request's own raises, from its raise files since ${into}: ${JSON.stringify(own)}`);
  } catch (error) {
    log(`::warning title=No own raises read::${phase}: ${String(error.message ?? error).split("\n")[0]}. Exact ceiling checks that need this comparison will fail.`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [command, ...checks] = process.argv.slice(2);
  const github = { repo: process.env.GITHUB_REPOSITORY, api: process.env.GITHUB_API_URL ?? "https://api.github.com", token: process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN, sha: process.env.SIZE_SHA || process.env.GITHUB_SHA };
  if (command === "base") {
    await writeBaseReports(checks, github);
  } else if (command === "main") {
    const { breaches, missing } = await treeBreaches({ checks, ...github });
    for (const name of missing) console.log(`::notice title=No sizes measured::no artifact named ${name}: the run that measured this tree uploaded none, so its ceilings are not checked here.`);
    for (const breach of breaches) console.log(`::error title=Size over its ceiling on main::${breach}`);
    if (process.env.GITHUB_OUTPUT) writeFileSync(process.env.GITHUB_OUTPUT, `breaches=${breaches.join("; ")}\n`, { flag: "a" });
  } else {
    console.error("usage: node scripts/size-gate.mjs base <check>… | main <check>…");
    process.exit(2);
  }
}
