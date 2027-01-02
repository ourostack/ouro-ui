import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { createServer } from "node:net";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL, URL } from "node:url";
import { runInNewContext } from "node:vm";
import { parse } from "yaml";
import { CORE } from "./branch-holds-pin.mjs";
import { assemble, releasedAt } from "./changes.mjs";
import { relevance } from "./ci-relevance.mjs";
import { manifestOf, readItems } from "./install-delta.mjs";
import { KITS } from "./kit-pin.mjs";
import { entryProblems, expandInstallAliases, expiredWarning, failedPull, failedTests, hungTests, isExpired, judgeOwnRun, names, readJobLog, quarantineFile, record, retryPlan, staleWarning, stepBlock } from "./quarantine.mjs";
import { scratchDir } from "./scratch.mjs";
import { GH_REFUSED, sandboxEnv } from "./sandbox.mjs";
import { scriptTestFiles } from "./script-tests.mjs";
import { howToTime } from "./shard.mjs";
import { WINDOW, dispatchTitle } from "./sr-revert.mjs";
import { treeFiles } from "./tree.mjs";

// The workflows publish the registry and push to the repository, so what they run must not
// change under them: every action is pinned to a commit, and only the release job keeps the
// checkout's token.

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, ".github/workflows");
const installPreps = ["install-prep", "install-prep-ouro", "install-prep-vega", "install-prep-vega-full"];
const installChecks = ["install-checks", "install-checks-ouro", "install-checks-vega"];
/**
 * Checkouts, in ci.yml and in each workflow that copies its stall guard (#1765), as each would read without it: a
 * first try with a one-minute limit and a packet trace, the step that clears a stalled one, a second try, the step
 * that clears that one, and a last try. They fold back into the one step they guard, so the tests of each job read its
 * checkout as written. The guard itself is tested on the raw text.
 */
const checkoutGuard = new RegExp(
  [
    String.raw`^ {6}- id: checkout\n((?: {8}if: .*\n)?) {8}uses: (\S+ # v[\d.]+)\n {8}timeout-minutes: 1\n {8}continue-on-error: true\n {8}env:\n {10}GIT_TRACE_CURL: \S+\n {10}GIT_TRACE_CURL_NO_DATA: "1"\n {10}GIT_TRACE_PACKET: \S+\n((?: {8}with:\n(?: {10}.*\n)+)?)`,
    String.raw` {6}- (?:\*checkout-stalled\n|&checkout-stalled\n(?: {8}.*\n| *\n)+?)`,
    String.raw` {6}- id: checkout-again\n {8}if: steps\.checkout\.outcome == 'failure'\n {8}uses: \2\n {8}timeout-minutes: 1\n {8}continue-on-error: true\n {8}env:\n {10}GIT_TRACE_CURL: \S+\n {10}GIT_TRACE_CURL_NO_DATA: "1"\n {10}GIT_TRACE_PACKET: \S+\n\3`,
    String.raw` {6}- (?:\*checkout-stalled-again\n|&checkout-stalled-again\n(?: {8}.*\n| *\n)+?)`,
    String.raw` {6}- (?:id: checkout-last\n {8})?if: steps\.checkout-again\.outcome == 'failure'\n((?: {8}continue-on-error: true\n)?) {8}uses: \2\n {8}timeout-minutes: 1\n {8}env:\n {10}GIT_TRACE_CURL: \S+\n {10}GIT_TRACE_CURL_NO_DATA: "1"\n {10}GIT_TRACE_PACKET: \S+\n\3`,
  ].join(""),
  "gm",
);
/**
 * A pnpm setup's first try, its warning and its one retry, as GitHub reads them (anchors expanded), with the
 * comment lines between them left as written. The helpers are above `unguarded`, which folds them back (#1911).
 */
const pnpmRetryFiles = ["ci.yml", "claims.yml", "conformance-exemptions.yml", "docs-pin.yml", "pages.yml", "release.yml", "screen-reader-lane.yml"];
const pnpmSetup = /uses: pnpm\/action-setup@[0-9a-f]{40} # v[\d.]+/;
const expandPnpmAliases = (text) => {
  const anchors = new Map([...text.matchAll(/^ {6}- &(pnpm-[\w-]+)\n((?: {8}.*\n)+)/gm)].map((match) => [match[1], match[2]]));
  return text
    .replace(/^ {6}- \*(pnpm-[\w-]+)\n/gm, (_, name) => {
      assert.ok(anchors.has(name), `*${name} has no anchor`);
      return `      - ${anchors.get(name).slice(8)}`;
    })
    .replace(/^( {6}- )&pnpm-[\w-]+\n {8}/gm, "$1");
};
const pnpmInstall = /run: pnpm i --frozen-lockfile$/m;
const pnpmFold = new RegExp(
  String.raw`^ {6}- (?:(if: .*)\n {8})?id: pnpm\n {8}uses: (\S+ # v[\d.]+)\n {8}continue-on-error: true\n(?: {6}#.*\n)* {6}- name: pnpm setup failed; trying it once more \(#1911\)\n {8}if: steps\.pnpm\.outcome == 'failure'\n {8}run: .*\n(?: {6}#.*\n)* {6}- if: steps\.pnpm\.outcome == 'failure'\n {8}uses: \S+ # v[\d.]+\n`,
  "gm",
);
const installFold = new RegExp(
  String.raw`^ {6}- (?:(if: .*)\n {8})?id: install\n(?: {8}timeout-minutes: \d+\n)? {8}run: pnpm i --frozen-lockfile\n {8}continue-on-error: true\n(?: {6}#.*\n)* {6}- name: pnpm install failed; trying it once more \(#1914\)\n {8}if: steps\.install\.outcome == 'failure'\n {8}run: .*\n(?: {6}#.*\n)* {6}- if: steps\.install\.outcome == 'failure'\n(?: {8}timeout-minutes: \d+\n)? {8}run: pnpm i --frozen-lockfile\n`,
  "gm",
);
// A setup-node that restores the pnpm cache: its first try, warning and retry (#2194), folded back into the one step.
const nodeFold = new RegExp(
  String.raw`^ {6}- (?:(if: .*)\n {8})?id: node\n {8}uses: (\S+ # v[\d.]+)\n {8}timeout-minutes: 3\n {8}continue-on-error: true\n((?: {8}with:\n(?: {10}.*\n)+)?) {6}- name: setup-node stalled; setting it up once more without the cache \(#2194\)\n {8}if: steps\.node\.outcome == 'failure'\n {8}run: .*\n {6}- if: steps\.node\.outcome == 'failure'\n {8}uses: \S+ # v[\d.]+\n(?: {8}with:\n(?: {10}.*\n)+)`,
  "gm",
);
const foldNode = (text) => text.replace(nodeFold, (_, condition, uses, withBlock) => `${condition ? `      - ${condition}\n        uses: ${uses}\n` : `      - uses: ${uses}\n`}${withBlock}`);
const foldPnpm = (text) =>
  expandPnpmAliases(text)
    .replace(pnpmFold, (_, condition, uses) => (condition ? `      - ${condition}\n        uses: ${uses}\n` : `      - uses: ${uses}\n`))
    .replace(installFold, (_, condition) => (condition ? `      - ${condition}\n        run: pnpm i --frozen-lockfile\n` : `      - run: pnpm i --frozen-lockfile\n`));
// ci.yml's setup-node anchors (#2194), expanded as GitHub reads them, as expandPnpmAliases does for pnpm's.
const expandNodeAliases = (text) => {
  const anchors = new Map([...text.matchAll(/^ {6}- &(node-[\w-]+)\n((?: {8}.*\n)+)/gm)].map((match) => [match[1], match[2]]));
  return text
    .replace(/^ {6}- \*(node-[\w-]+)\n/gm, (_, name) => {
      assert.ok(anchors.has(name), `*${name} has no anchor`);
      return `      - ${anchors.get(name).slice(8)}`;
    })
    .replace(/^( {6}- )&node-[\w-]+\n {8}/gm, "$1");
};
// The tarball last resort (#1765) folds away with its alias, so the other tests read each checkout as it did before it.
const foldTarball = (text) => text.replace(/^ {6}- &checkout-tarball\n[\s\S]*?(?=^ {6}\S)|^ {6}- \*checkout-tarball\n/gm, "");
const unguarded = (text) => foldPnpm(foldNode(expandNodeAliases(foldTarball(text)))).replace(checkoutGuard, (_, condition, uses, withBlock, continues) => `      - ${`${condition}${continues}        uses: ${uses}\n`.slice(8)}${withBlock}`);
const rawWorkflows = readdirSync(dir)
  .filter((file) => file.endsWith(".yml"))
  .map((file) => ({ file, text: expandInstallAliases(readFileSync(join(dir, file), "utf8")) }));
const workflows = rawWorkflows.map(({ file, text }) => ({ file, text: unguarded(text) }));
// The repository's own composite actions, which the workflows use from their checkout.
const actionsDir = join(root, ".github/actions");
const actions = readdirSync(actionsDir).map((name) => ({ file: `actions/${name}/action.yml`, text: readFileSync(join(actionsDir, name, "action.yml"), "utf8") }));

test("a CI git transfer over HTTP/1.1 that stalls ends after a minute below 1 KB/s, so actions/checkout fetches again (#1765)", () => {
  const ci = workflow("ci.yml");
  assert.match(ci, /^env:\n {2}GIT_HTTP_LOW_SPEED_LIMIT: 1000\n {2}GIT_HTTP_LOW_SPEED_TIME: 60\n {2}GIT_CONFIG_COUNT: "1"\n {2}GIT_CONFIG_KEY_0: http\.version\n {2}GIT_CONFIG_VALUE_0: HTTP\/1\.1\n/m);
  // No step overrides them, so every checkout and its retry fetch over HTTP/1.1 (#1765).
  assert.doesNotMatch(ci, /^ {3,}GIT_CONFIG_/m);
  // git reads the workflow's HTTP/1.1 setting from its environment.
  const workflowEnv = Object.fromEntries([...ci.match(/^env:\n((?: {2}\S.*\n)+)/m)[1].matchAll(/^ {2}(\w+): "?([^"\n]*)"?$/gm)].map(([, key, value]) => [key, value]));
  const httpVersion = spawnSync("git", ["config", "--get", "http.version"], { cwd: root, encoding: "utf8", env: { ...process.env, ...workflowEnv } });
  assert.equal(httpVersion.stdout.trim(), "HTTP/1.1", httpVersion.stderr);
  // git reads them: a fetch from a server that never answers ends at the limit.
  const scratch = scratchDir("ouro-git-stall-");
  const server = createServer(() => {});
  return new Promise((resolve, reject) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      spawnSync("git", ["init", "-q"], { cwd: scratch });
      const started = Date.now();
      const result = spawnSync("git", ["fetch", "-q", `http://127.0.0.1:${port}/repo`, "main"], { cwd: scratch, encoding: "utf8", env: { ...process.env, GIT_HTTP_LOW_SPEED_LIMIT: "1000", GIT_HTTP_LOW_SPEED_TIME: "2" }, timeout: 30_000 });
      server.close();
      server.closeAllConnections?.();
      try {
        assert.notEqual(result.status, 0);
        assert.match(result.stderr, /too slow/i);
        assert.ok(Date.now() - started < 20_000, `took ${Date.now() - started} ms`);
        resolve();
      } catch (error) {
        reject(error);
      }
    });
  });
});

test("Feel corners, Story paint and Pages end a git transfer that falls below 1 KB/s for a minute, as ci.yml does (#7285)", () => {
  const guard = /^env:\n(?: {2}GIT_\S+: .+\n)+/m;
  const expected = workflow("ci.yml").match(guard)[0];
  for (const file of ["feel-corners.yml", "story-paint.yml", "pages.yml"]) {
    assert.equal(workflow(file).match(guard)?.[0], expected, file);
    assert.doesNotMatch(workflow(file), /^ {3,}GIT_(?:CONFIG|HTTP)_/m, `${file}: no job or step overrides them`);
  }
});

test("Pages reads main's tip again when git can't, and fails rather than skip the deploy when it never can (#7285)", () => {
  const script = workflow("pages.yml").split(/^ {6}- id: tip\n/m)[1].split(/^ {8}run: \|\n/m)[1].split(/\n(?! {10})/)[0].replace(/^ {10}/gm, "").replace("${{ github.event_name }}", "push");
  const tip = (answers) => {
    const out = join(scratchDir("ouro-pages-tip-"), "output");
    writeFileSync(out, "");
    const git = `git() { n=$(( $(cat "$GITHUB_OUTPUT.n" 2>/dev/null || echo 0) + 1 )); echo $n > "$GITHUB_OUTPUT.n"; set -- ${answers.join(" ")}; [ "\${!n}" != stalled ] || return 128; printf '%s\\trefs/heads/main\\n' "\${!n}"; }`;
    const result = spawnSync("bash", ["-e", "-c", `${git}\n${script}`], { encoding: "utf8", env: { ...process.env, GITHUB_OUTPUT: out, HEAD_SHA: "aaa", REPO: "o/r", TIP_SECONDS: "0" } });
    return { status: result.status, output: readFileSync(out, "utf8"), log: result.stdout + result.stderr };
  };
  assert.deepEqual([tip(["aaa"]).status, tip(["aaa"]).output], [0, "current=true\n"]);
  assert.equal(tip(["bbb"]).output, "current=false\n");
  assert.equal(tip(["stalled", "stalled", "aaa"]).output, "current=true\n");
  const never = tip(["stalled", "stalled", "stalled"]);
  assert.equal(never.status, 1, never.log);
  assert.equal(never.output, "");
  assert.match(never.log, /::error::Could not read main's tip, so nothing was deployed/);
});

test("Feel corners' gate says a stopped scale wasn't judged, and still fails it (#7285)", () => {
  const script = workflow("feel-corners.yml").split(/^ {6}- name: Every scale passed, or the plan skipped them\n/m)[1].split(/^ {8}run: \|\n/m)[1].split(/\n(?! {10})/)[0].replace(/^ {10}/gm, "");
  const gate = (corners) => spawnSync("bash", ["-e", "-c", script], { encoding: "utf8", env: { ...process.env, RUN: "true", PLAN: "success", CORNERS: corners } });
  assert.equal(gate("success").status, 0);
  const stopped = gate("cancelled");
  assert.equal(stopped.status, 1);
  assert.match(stopped.stdout, /stopped before it finished.*weren't judged/);
  const failed = gate("failure");
  assert.equal(failed.status, 1);
  assert.match(failed.stdout, /did not pass \(failure\)/);
});

test("a checkout that stalls or fails is cleared and tried again, twice, each try a minute long, with a trace of its HTTP requests and packets (#1765)", () => {
  const ci = rawWorkflows.find(({ file }) => file === "ci.yml").text;
  // Every guard folds back into the step it guards, and the fold leaves none behind (the other tests read the fold).
  assert.doesNotMatch(unguarded(ci), /checkout-stalled|checkout-again|checkout-last|checkout-tarball|steps\.checkout\.outcome|ouro-checkout-(trace|packets)/);
  // Each step, by its "- " at the steps' indent, with its lines.
  const steps = ci.split(/\n(?= {6}- )/).map((step) => step.split(/\n(?! {8}| {6}- |\s*$)/)[0]);
  const checkouts = steps.flatMap((step, index) => (/uses: actions\/checkout@/.test(step) ? [index] : []));
  const withBlock = (step) => step.slice(step.indexOf("\n        with:") + 1 || step.length);
  const attempts = checkouts.filter((index) => /^ {6}- id: checkout$/m.test(steps[index]));
  assert.ok(attempts.length >= 30, `${attempts.length} checkouts with a time limit`);
  assert.equal(checkouts.length, attempts.length * 3, "every checkout is a first try, a second try and a last try");
  for (const index of attempts) {
    const [attempt, stalled, retry, stalledAgain, lastTry] = steps.slice(index, index + 5);
    assert.match(attempt, /\n {8}timeout-minutes: 1\n {8}continue-on-error: true\n {8}env:\n {10}GIT_TRACE_CURL: \/tmp\/ouro-checkout-trace\.log\n {10}GIT_TRACE_CURL_NO_DATA: "1"\n {10}GIT_TRACE_PACKET: \/tmp\/ouro-checkout-packets\.log\n/);
    assert.match(stalled, /^ {6}- (\*checkout-stalled$|&checkout-stalled\n)/);
    assert.match(retry, /^ {6}- id: checkout-again\n {8}if: steps\.checkout\.outcome == 'failure'\n {8}uses: actions\/checkout@\S+ # v[\d.]+\n {8}timeout-minutes: 1\n {8}continue-on-error: true\n {8}env:\n {10}GIT_TRACE_CURL: \/tmp\/ouro-checkout-trace\.log\n {10}GIT_TRACE_CURL_NO_DATA: "1"\n {10}GIT_TRACE_PACKET: \/tmp\/ouro-checkout-packets\.log\n/);
    assert.match(stalledAgain, /^ {6}- (\*checkout-stalled-again$|&checkout-stalled-again\n)/);
    assert.match(lastTry, /^ {6}- (?:id: checkout-last\n {8})?if: steps\.checkout-again\.outcome == 'failure'\n(?: {8}continue-on-error: true\n)? {8}uses: actions\/checkout@\S+ # v[\d.]+\n {8}timeout-minutes: 1\n {8}env:\n {10}GIT_TRACE_CURL: \/tmp\/ouro-checkout-trace\.log\n {10}GIT_TRACE_CURL_NO_DATA: "1"\n {10}GIT_TRACE_PACKET: \/tmp\/ouro-checkout-packets\.log\n/);
    assert.equal(withBlock(retry), withBlock(attempt), `the retry fetches what the first try did:\n${attempt}`);
    assert.equal(withBlock(lastTry), withBlock(attempt), `the last try fetches what the first try did:\n${attempt}`);
  }
  const stalled = steps.find((step) => /&checkout-stalled\n/.test(step));
  assert.match(stalled, /name: actions\/checkout stalled; clear it for one more try/);
  assert.match(stalled, /::warning title=actions\/checkout stalled::.*ourostack\/ouro-ui#1765/);
  assert.match(stalled, /tail -n 60 \/tmp\/ouro-checkout-trace\.log/);
  assert.match(stalled, /tail -n 60 \/tmp\/ouro-checkout-packets\.log/);
  assert.match(stalled, /rm -rf "\$GITHUB_WORKSPACE\/\.git"/);
  const stalledAgain = steps.find((step) => /&checkout-stalled-again\n/.test(step));
  assert.match(stalledAgain, /name: actions\/checkout stalled again; clear it for a last try/);
  assert.match(stalledAgain, /::warning title=actions\/checkout stalled again::.*ourostack\/ouro-ui#1765/);
  assert.match(stalledAgain, /tail -n 60 \/tmp\/ouro-checkout-packets\.log/);
  assert.match(stalledAgain, /rm -rf "\$GITHUB_WORKSPACE\/\.git"/);
});

/** A workflow as GitHub reads it, its anchors resolved (ci.yml has more aliases than the parser's default allows). */
const parsedWorkflow = (text) => parse(text, { maxAliasCount: -1 });
/**
 * Whether a job's condition rules out a pull request and a merge group. Only a condition that plainly does is believed:
 * other events' names joined by `||`, or one of them required with `&&`. Any other condition counts as one that can run.
 */
const neverForPullRequest = (condition) => {
  const text = String(condition ?? "").trim().replace(/^\$\{\{(.*)\}\}$/s, "$1").trim();
  const otherEvent = (term) => /^github\.event_name == '(?!pull_request|merge_group)\w+'$/.test(term.trim());
  if (!text.includes("||")) return !/\((?!\))/.test(text) && text.split("&&").some(otherEvent);
  return text.split("||").every(otherEvent);
};
/** Whether a workflow starts on every pull request or merge group; one that only some paths start does not. */
const startsOnEveryPullRequest = ({ on }) => {
  const events = typeof on === "string" ? { [on]: null } : Array.isArray(on) ? Object.fromEntries(on.map((event) => [event, null])) : on;
  if ("merge_group" in events) return true;
  return ["pull_request", "pull_request_target"].some((event) => event in events && !events[event]?.paths && !events[event]?.["paths-ignore"]);
};
/** The jobs with a checkout that any pull request or merge group can start, as [file, job name, job], called workflows' jobs too. */
const checkoutJobsOfPullRequests = (files) => {
  const read = Object.fromEntries(files.map(({ file, text }) => [file, parsedWorkflow(text)]));
  const found = new Map();
  const visit = (file) => {
    for (const [name, job] of Object.entries(read[file].jobs)) {
      if (neverForPullRequest(job.if)) continue;
      const called = job.uses?.match(/^\.\/\.github\/workflows\/(.+)$/)?.[1];
      if (called) visit(called);
      if (job.steps?.some((step) => step.uses?.startsWith("actions/checkout@"))) {
        // A job runs with its workflow's defaults where it sets none of its own.
        const run = { ...read[file].defaults?.run, ...job.defaults?.run };
        found.set(`${file} ${name}`, [file, name, { ...job, defaults: { run } }]);
      }
    }
  };
  for (const file of Object.keys(read)) if (startsOnEveryPullRequest(read[file])) visit(file);
  return [...found.values()];
};
const checkoutFailed = "steps.checkout.outcome == 'failure'";
const checkoutFailedAgain = "steps.checkout-again.outcome == 'failure'";
const without = (step, ...keys) => Object.fromEntries(Object.entries(step).filter(([key]) => !keys.includes(key)));
/** ci.yml's own guard, which every other is compared with, read once: its traces, its two clearing steps and its tarball. */
const ciSteps = Object.values(parsedWorkflow(rawWorkflows.find(({ file }) => file === "ci.yml").text).jobs).flatMap((job) => job.steps ?? []);
const ciGuard = {
  traces: ciSteps.find((step) => step.id === "checkout").env,
  clear: ciSteps.find((step) => step.name?.startsWith("actions/checkout stalled") && step.if === checkoutFailed),
  clearAgain: ciSteps.find((step) => step.name?.startsWith("actions/checkout stalled") && step.if === checkoutFailedAgain),
  tarball: ciSteps.find((step) => step.if === "steps.checkout-last.outcome == 'failure'"),
};
/**
 * Fails unless every checkout of a job has ci.yml's stall guard, a last try that fails stops the job or is followed by
 * the tarball, and the job leaves the guard room: time for three tries, and clearing steps that need no folder.
 */
const assertStallGuard = ({ steps, defaults, "timeout-minutes": limit }) => {
  // A limit can be an expression that picks a number by event (ci.yml's plan): its smallest has to leave the room.
  const limits = String(limit).match(/\b\d+\b/g) ?? [];
  assert.ok(limits.length > 0 && limits.every((minutes) => Number(minutes) > 3), "the job's limit leaves time for three tries of a minute each");
  assert.equal(defaults?.run?.["working-directory"], undefined, "a cleared workspace has no folder to run in");
  const checkouts = steps.flatMap((step, index) => (step.uses?.startsWith("actions/checkout@") ? [index] : []));
  const firsts = checkouts.filter((index) => steps[index].id === "checkout");
  assert.equal(checkouts.length, firsts.length * 3, "every checkout is a first try, a second try and a last try");
  for (const index of firsts) {
    const [first, stalled, again, stalledAgain, last, next] = steps.slice(index, index + 6);
    assert.deepEqual(stalled, ciGuard.clear, "a failed first try is cleared as ci.yml clears it");
    assert.deepEqual(stalledAgain, ciGuard.clearAgain, "a failed second try is cleared as ci.yml clears it");
    const tried = without(first, "if", "id");
    assert.deepEqual(tried.env, ciGuard.traces, "each try leaves the traces the clearing steps print");
    assert.equal(tried["timeout-minutes"], 1);
    assert.equal(tried["continue-on-error"], true, "a failed first try goes on to the second");
    assert.deepEqual(again, { ...tried, id: "checkout-again", if: checkoutFailed }, "the second try is the first, run when the first failed");
    if (last["continue-on-error"] === undefined) {
      assert.deepEqual(without(last, "id"), { ...without(tried, "continue-on-error"), if: checkoutFailedAgain }, "the last try is the first, run when the second failed, and fails the job");
    } else {
      assert.deepEqual(last, { ...tried, id: "checkout-last", if: checkoutFailedAgain }, "the last try is the first, run when the second failed");
      assert.deepEqual(next, ciGuard.tarball, "a last try the job goes on from is followed by the tarball");
    }
  }
};
/**
 * The guard's clearing step is bash, its traces go to /tmp, and it removes a .git a stalled git may still hold open. None
 * of that has been tried on a Windows runner, so the jobs that use one are left out until it has (#1765).
 */
const checkoutsWithoutGuard = ["lcd-text-windows.yml lcd-text-windows", "screen-reader-lane.yml lane"];
/** The jobs of `files` with a checkout a pull request always reaches and no stall guard, each with what is missing. */
const jobsWithoutGuard = (files) =>
  Object.fromEntries(
    checkoutJobsOfPullRequests(files).flatMap(([file, name, job]) => {
      try {
        assertStallGuard(job);
        return [];
      } catch (error) {
        return [[`${file} ${name}`, error.message]];
      }
    }),
  );
test("every checkout a pull request or merge group always reaches has ci.yml's stall guard, or its job is listed as left out (#1765)", () => {
  const missing = jobsWithoutGuard(rawWorkflows);
  for (const [job, message] of Object.entries(missing)) {
    assert.ok(checkoutsWithoutGuard.includes(job), `${job}: a checkout without ci.yml's stall guard (#1765): copy the five steps from claims.yml.\n${message}`);
  }
  for (const job of checkoutsWithoutGuard) assert.ok(job in missing, `${job} has the guard, or no pull request reaches it: take it off checkoutsWithoutGuard`);
  const files = new Set(checkoutJobsOfPullRequests(rawWorkflows).map(([file]) => file));
  for (const file of ["ci.yml", "claims.yml", "conformance-exemptions.yml", "feel-corners.yml", "release-note.yml"]) assert.ok(files.has(file), `${file} is read`);
});
test("a job added to a workflow whose other job is left out still needs the stall guard (#1765)", () => {
  const { file, text } = rawWorkflows.find((entry) => entry.file === "lcd-text-windows.yml");
  const added = `${text}\n  added:\n    runs-on: ubuntu-latest\n    timeout-minutes: 10\n    steps:\n      - uses: actions/checkout@abc # v7.0.1\n`;
  assert.deepEqual(Object.keys(jobsWithoutGuard([{ file, text: added }])), ["lcd-text-windows.yml lcd-text-windows", "lcd-text-windows.yml added"]);
});
test("checkoutJobsOfPullRequests reads each job a pull request or merge group can start, however its trigger or condition is written", () => {
  const checkout = "    steps:\n      - uses: actions/checkout@abc # v7.0.1\n";
  const jobs = (on, body = `  one:\n${checkout}`, others = []) => checkoutJobsOfPullRequests([{ file: "x.yml", text: `on:${on}jobs:\n${body}  none:\n    steps:\n      - run: true\n` }, ...others]).map(([file, name]) => `${file} ${name}`);
  const one = ["x.yml one"];
  assert.deepEqual(jobs("\n  pull_request:\n"), one);
  assert.deepEqual(jobs(" pull_request\n"), one);
  assert.deepEqual(jobs(" [pull_request, merge_group]\n"), one);
  assert.deepEqual(jobs(" [push, merge_group]\n"), one);
  assert.deepEqual(jobs("\n  pull_request_target:\n"), one);
  assert.deepEqual(jobs("\n  pull_request:\n    types: [opened]\n"), one);
  assert.deepEqual(jobs("\n  pull_request:\n    paths: [feel/**]\n  merge_group:\n"), one);
  assert.deepEqual(jobs("\n  pull_request:\n  push:\n    paths: [feel/**]\n"), one, "a push's paths say nothing of a pull request");
  assert.deepEqual(jobs("\n  pull_request:\n    paths:\n      - feel/**\n"), []);
  assert.deepEqual(jobs("\n  pull_request:\n    paths-ignore: [docs/**]\n"), []);
  assert.deepEqual(jobs(" push\n"), []);
  const when = (condition) => jobs(" pull_request\n", `  one:\n    if: ${condition}\n${checkout}`);
  assert.deepEqual(when("failure() && github.event_name == 'push'"), []);
  assert.deepEqual(when("${{ github.event_name == 'workflow_run' || github.event_name == 'workflow_dispatch' }}"), []);
  for (const condition of ["github.event_name == 'push' || github.event_name == 'pull_request'", "github.event_name == 'push' || needs.plan.outputs.run == 'true'", "${{ !(github.event_name == 'push') }}", "${{ !(always() && github.event_name == 'push' && true) }}", "${{ github.event_name != 'push' }}", "${{ needs.plan.outputs.run == 'true' }}"]) {
    assert.deepEqual(when(condition), one, condition);
  }
  assert.deepEqual(jobs(" pull_request\n", `  push-only:\n    if: github.event_name == 'push'\n${checkout}  one: # note\n${checkout}`), one);
  const called = { file: "called.yml", text: `on:\n  workflow_call:\njobs:\n  lane:\n${checkout}` };
  assert.deepEqual(jobs(" pull_request\n", "  call:\n    uses: ./.github/workflows/called.yml\n", [called]), ["called.yml lane"]);
  assert.deepEqual(jobs(" push\n", "  call:\n    uses: ./.github/workflows/called.yml\n", [called]), []);
});
test("a default folder set for a whole workflow counts for each job's stall guard, and a default shell does not (#1765)", () => {
  const { file, text } = rawWorkflows.find((entry) => entry.file === "form-answer-proof.yml");
  assert.match(text, /^defaults:\n {2}run:\n {4}shell: bash\n/m);
  assert.deepEqual(jobsWithoutGuard([{ file, text }]), {});
  const inFolder = text.replace(/^( {4})shell: bash\n/m, "$&$1working-directory: test/form-answer-fixture\n");
  assert.deepEqual(Object.keys(jobsWithoutGuard([{ file, text: inFolder }])), ["form-answer-proof.yml form-answer"]);
});
test("assertStallGuard fails a guard that never clears a stalled try, or lets a job go on with no checkout (#1765)", () => {
  const { text } = rawWorkflows.find(({ file }) => file === "claims.yml");
  const guard = (from, to) => {
    assert.ok(text.includes(from), from);
    return () => assertStallGuard(parsedWorkflow(text.replace(from, to)).jobs["pr-text"]);
  };
  const traces = /^ {8}env:\n(?: {10}GIT_TRACE_.*\n)+/gm;
  const altered = (change) => () => assertStallGuard(change(parsedWorkflow(text).jobs["pr-text"]));
  altered((job) => job)();
  assert.equal(text.match(traces).length, 3);
  assert.throws(() => assertStallGuard(parsedWorkflow(text.replace(traces, "")).jobs["pr-text"]), /leaves the traces/);
  assert.throws(altered((job) => ({ ...job, "timeout-minutes": 1 })), /leaves time/);
  assert.throws(altered((job) => ({ ...job, defaults: { run: { "working-directory": "site" } } })), /no folder/);
  const goesOn = (next) =>
    altered((job) => ({ ...job, steps: job.steps.flatMap((step) => (step.if === checkoutFailedAgain && step.uses ? [{ ...step, id: "checkout-last", "continue-on-error": true }, next] : [step])) }));
  goesOn(ciGuard.tarball)();
  assert.throws(goesOn({ if: ciGuard.tarball.if, run: "echo no tarball here" }), /followed by the tarball/);
  assert.throws(guard("try (#1765)\n        if: steps.checkout.outcome == 'failure'", "try (#1765)\n        if: steps.checkout.outcome == 'cancelled'"));
  assert.throws(guard("last try (#1765)\n        if: steps.checkout-again.outcome == 'failure'", "last try (#1765)\n        if: false"));
  assert.throws(guard("      - if: steps.checkout-again.outcome == 'failure'\n", "      - if: steps.checkout-again.outcome == 'failure'\n        continue-on-error: true\n"));
  assert.throws(guard("        timeout-minutes: 1\n", ""));
  assert.throws(guard("          persist-credentials: false\n", ""), "the tries fetch the same thing");
});

/**
 * ci.yml's last try, when it stalls too, is followed by the commit's tarball (#1765), in every job whose steps need no
 * history: a tarball has none. Each other job keeps its checkout as it was, with its last try left to fail and a comment
 * saying why (the list below is the sweep of those jobs' steps and the scripts they run).
 */
test("a checkout that stalls three times is followed by the commit's tarball, in every job that needs no history (#1765)", () => {
  const ci = rawWorkflows.find(({ file }) => file === "ci.yml").text;
  const withoutTarball = [
    "attribution",
    "checks",
    "design",
    "e2e-shard",
    "fresh-main",
    "install",
    ...installChecks,
    "install-current",
    "install-github",
    ...installPreps,
    "latency-shard",
    "lighthouse",
    "mutation-plan",
    "mutation-shard",
    "plan",
    "release-rehearsal",
    "scripts",
    "site-build",
    "sweep-shard",
    "theme-install",
  ];
  const blocks = Object.fromEntries(ci.split("\njobs:\n")[1].split(/\n(?= {2}[\w-]+:\n)/).map((block) => [block.match(/^ {2}([\w-]+):/)[1], block]));
  const checkoutJobs = Object.keys(blocks).filter((job) => /uses: actions\/checkout@/.test(blocks[job]));
  assert.equal(ci.match(/^ {6}- &checkout-tarball$/gm)?.length, 1, "one anchor for the tarball step");
  for (const job of withoutTarball) {
    assert.ok(checkoutJobs.includes(job), `${job} checks out`);
    assert.doesNotMatch(blocks[job], /checkout-last|checkout-tarball/, `${job} keeps its last try as it was`);
    const steps = blocks[job].split(/\n(?= {6}- )/);
    const last = steps.find((step) => /^ {6}- if: steps\.checkout-again\.outcome == 'failure'\n/.test(step) && /uses: actions\/checkout@/.test(step));
    assert.ok(last, `${job} has its last try as before`);
    assert.doesNotMatch(last, /continue-on-error/, `${job} leaves its last try to fail, as before`);
    assert.match(blocks[job], /^ {6}# .*\(#1765\)\.$/m, `${job} says why it has no last resort`);
  }
  for (const job of checkoutJobs.filter((job) => !withoutTarball.includes(job))) {
    const steps = blocks[job].split(/\n(?= {6}- )/);
    const index = steps.findIndex((step) => /^ {6}- id: checkout-last\n/.test(step));
    assert.notEqual(index, -1, `${job} has a last try with an id`);
    assert.match(steps[index], /^ {6}- id: checkout-last\n {8}if: steps\.checkout-again\.outcome == 'failure'\n {8}continue-on-error: true\n {8}uses: actions\/checkout@\S+ # v[\d.]+\n {8}timeout-minutes: 1\n/, job);
    assert.match(steps[index + 1] ?? "", /^ {6}- (?:&checkout-tarball|\*checkout-tarball)$/m, `${job}: the tarball follows its last try`);
  }
  assert.equal(ci.match(/^ {6}- (?:&checkout-tarball|\*checkout-tarball)$/gm).length, checkoutJobs.length - withoutTarball.length);
});

test("install shards run the prepared app's tests without reading the commit by SHA, and a full run's without the root's packages", () => {
  const work = realpathSync(scratchDir("ouro-install-shard-checkout-"));
  const scripts = join(work, "scripts");
  const app = join(work, "app");
  const bin = join(work, "bin");
  const calls = join(work, "calls");
  mkdirSync(scripts);
  mkdirSync(join(app, "src/components/ouro/message"), { recursive: true });
  mkdirSync(join(app, "e2e/ouro"), { recursive: true });
  mkdirSync(join(work, "registry/ouro/components/ouro/message"), { recursive: true });
  mkdirSync(join(work, "registry/ouro/e2e/ouro"), { recursive: true });
  mkdirSync(join(work, ".github"));
  mkdirSync(bin);
  for (const file of ["install-test.sh", "shard.mjs", "story-costs.mjs", "quarantined-files.mjs", "script-tests.mjs", "tree.mjs", "test-impact.mjs", "ci-paths.mjs", "ts71.mts"]) {
    copyFileSync(join(root, "scripts", file), join(scripts, file));
  }
  writeFileSync(join(work, ".gitignore"), "");
  writeFileSync(join(work, ".github/quarantine.json"), "[]");
  writeFileSync(join(work, "registry/ouro/components/ouro/message/component.json"), JSON.stringify({ components: ["message"] }));
  writeFileSync(join(work, "registry/ouro/e2e/ouro/message.spec.ts"), "");
  writeFileSync(join(app, "src/components/ouro/message/message.test.tsx"), "");
  writeFileSync(join(app, "e2e/ouro/message.spec.ts"), "");
  writeFileSync(join(bin, "git"), '#!/usr/bin/env bash\nprintf "git %s\\n" "$*" >> "$CALLS"\nexit 1\n', { mode: 0o755 });
  writeFileSync(join(bin, "npx"), '#!/usr/bin/env bash\nprintf "npx %s\\n" "$*" >> "$CALLS"\n', { mode: 0o755 });
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, CALLS: calls, TMPDIR: work, CI: "", OURO_REUSE_APP: "1", OURO_SHARD: "1/1", OURO_SYSTEM_PACKAGES: "image" };
  for (const key of ["OURO_BASE_ONLY", "OURO_CHECK_ONLY", "OURO_COMPONENTS", "OURO_DELTA", "OURO_PREPARE_ONLY", "OURO_QUARANTINE_FILE"]) delete env[key];
  const install = ciJobs()["install-shard"];
  assert.match(install, /name: Restore the prepared app\n[\s\S]*^ {6}- if: steps\.app2\.outcome == 'failure' \|\| env\.FULL != 'true'\n {8}run: pnpm i --frozen-lockfile\n {6}- name: Install test\n/m);
  for (const reduced of [false, true]) {
    // Only a reduced run's shard, which chooses its tests by the components' imports, has run pnpm i.
    if (reduced) symlinkSync(join(root, "node_modules"), join(work, "node_modules"), "dir");
    for (const variant of ["shadcn", "ouro"]) {
      writeFileSync(calls, "");
      const options = reduced ? { ...env, OURO_COMPONENTS: "message" } : env;
      const result = spawnSync("bash", [join(scripts, "install-test.sh"), variant, app, "absent-commit"], { env: options, encoding: "utf8" });
      assert.equal(result.status, 0, `${variant}, reduced=${reduced}: ${result.stdout}\n${result.stderr}`);
      const ran = readFileSync(calls, "utf8");
      assert.doesNotMatch(ran, /^git /m);
      assert.match(ran, /^npx vitest run .*src\/components\/ouro\/message\/message\.test\.tsx/m);
      assert.match(ran, /^npx playwright test .*e2e\/ouro\/message\.spec\.ts/m);
    }
  }
});

/**
 * The tarball step's script, run with stubs for curl and gh (the network), and the real tar and git: it downloads the
 * commit's tarball with the job's token, unpacks it into the workspace, commits it locally with the tree of the commit (so
 * `HEAD^{tree}` reads what the checkout would), and fails when the tree differs (#1765).
 */
test("the tarball step downloads the commit's tarball with the job's token, unpacks it, and fails when its tree is not the commit's (#1765)", () => {
  const ci = rawWorkflows.find(({ file }) => file === "ci.yml").text;
  const step = ci.match(/^ {6}- &checkout-tarball\n[\s\S]*?(?=^ {6}\S)/m)[0];
  assert.match(step, /^ {8}env:\n {10}GH_TOKEN: \$\{\{ github\.token \}\}\n {10}REPO: \$\{\{ github\.repository \}\}\n {10}SHA: \$\{\{ github\.sha \}\}\n/m);
  const script = step.split("        run: |\n")[1].split("\n").map((line) => line.slice(10)).join("\n");
  const sha = "0123456789abcdef0123456789abcdef01234567";
  const top = "ourostack-ouro-ui-0123456";
  mkdirSync(join(root, ".tmp"), { recursive: true });
  const work = mkdtempSync(join(root, ".tmp", "ci-tarball-"));
  try {
    // A source tree as GitHub's tarball holds it: a folder named for the repository and the commit, without .git. The
    // ignored file is in the commit, so the unpacked tree must include it too.
    const source = join(work, "source", top);
    mkdirSync(join(source, "scripts"), { recursive: true });
    writeFileSync(join(source, "package.json"), "{}\n");
    writeFileSync(join(source, "scripts/run.sh"), "echo ok\n", { mode: 0o755 });
    writeFileSync(join(source, ".gitignore"), "generated.json\n");
    writeFileSync(join(source, "generated.json"), "{}\n");
    execFileSync("git", ["init", "-q"], { cwd: source });
    execFileSync("git", ["add", "--force", "--all"], { cwd: source });
    const tree = execFileSync("git", ["write-tree"], { cwd: source, encoding: "utf8" }).trim();
    rmSync(join(source, ".git"), { recursive: true, force: true });
    const tarball = join(work, "src.tar.gz");
    execFileSync("tar", ["-czf", tarball, "-C", join(work, "source"), top]);
    const workspace = join(work, "workspace");
    const runnerTemp = join(work, "runner-temp");
    mkdirSync(workspace);
    mkdirSync(runnerTemp);
    // What the stalled checkout left behind must go.
    writeFileSync(join(workspace, "stale.txt"), "left by the stalled checkout\n");
    // gh is a failing stub, as in Playwright's image, which has none: the step must read the tree without it. curl answers the
    // tarball request with the tarball and the commit request as REPLY says; node is the real one, as in every job's environment.
    const stubs = `export GH_TOKEN=token-for-test
curl() {
  printf 'CALL curl %s\\n' "$*" >&2
  out=
  while [ $# -gt 0 ]; do if [ "$1" = -o ]; then out=$2; fi; last=$1; shift; done
  if [ -n "$out" ]; then cp "$TARBALL" "$out"; return 0; fi
  case "$REPLY" in
    fail) return 22 ;;
    tree) printf '{"sha":"x","tree":{"sha":"%s"}}' "$TREE" ;;
    *) printf '%s' "$REPLY" ;;
  esac
}
gh() { printf 'CALL gh %s\\n' "$*" >&2; echo "gh: not found" >&2; return 127; }
`;
    // The ceiling keeps a repository the step did not make out of reach: its git then fails, rather than committing into this checkout.
    const run = (env, path = process.env.PATH) => {
      const result = spawnSync("sh", ["-e", "-c", `${stubs}${script}`], {
        encoding: "utf8",
        env: { PATH: path, HOME: work, REPO: "ourostack/ouro-ui", SHA: sha, GITHUB_WORKSPACE: workspace, RUNNER_TEMP: runnerTemp, TARBALL: tarball, TREE: tree, REPLY: "tree", GIT_CEILING_DIRECTORIES: work, ...env },
      });
      return { status: result.status, stdout: result.stdout, calls: result.stderr };
    };

    const unpacked = run({});
    assert.equal(unpacked.status, 0, `${unpacked.stdout}${unpacked.calls}`);
    assert.match(unpacked.calls, new RegExp(`^CALL curl .*Authorization: Bearer token-for-test .*https://api\\.github\\.com/repos/ourostack/ouro-ui/tarball/${sha}$`, "m"));
    assert.match(unpacked.calls, new RegExp(`^CALL curl .*Authorization: Bearer token-for-test .*https://api\\.github\\.com/repos/ourostack/ouro-ui/git/commits/${sha}$`, "m"));
    assert.doesNotMatch(unpacked.calls, /CALL gh/);
    assert.match(unpacked.stdout, /::warning title=actions\/checkout stalled three times::/);
    assert.equal(existsSync(join(workspace, "stale.txt")), false);
    assert.equal(readFileSync(join(workspace, "scripts/run.sh"), "utf8"), "echo ok\n");
    assert.equal(readFileSync(join(workspace, "generated.json"), "utf8"), "{}\n");
    assert.equal(execFileSync("git", ["rev-parse", "HEAD^{tree}"], { cwd: workspace, encoding: "utf8" }).trim(), tree);
    assert.equal(execFileSync("git", ["log", "-1", "--format=%s"], { cwd: workspace, encoding: "utf8" }).trim(), `tarball of ${sha}`);

    const other = run({ TREE: "0".repeat(40) });
    assert.notEqual(other.status, 0);
    assert.match(other.stdout, /::error title=Tarball tree differs::/);

    // A reply with no tree, a malformed one, a tree that is no sha, and an API failure each fail the step, and none passes as a match.
    for (const [reply, title] of [
      ['{"sha":"x"}', "No tree in the commit reply"],
      ["not json{", "Commit reply is not JSON"],
      ["", "Commit reply is not JSON"],
      ["null", "No tree in the commit reply"],
      ['{"tree":{"sha":"NOT-A-SHA"}}', "No tree in the commit reply"],
      ['{"tree":{"sha":123}}', "No tree in the commit reply"],
      [`{"tree":{"sha":"${"a".repeat(50)}"}}`, "No tree in the commit reply"],
      ["fail", null],
    ]) {
      const failed = run({ REPLY: reply });
      assert.notEqual(failed.status, 0, `reply ${JSON.stringify(reply)} passed`);
      assert.doesNotMatch(failed.calls, /CALL gh/);
      if (title) assert.match(`${failed.stdout}${failed.calls}`, new RegExp(`::error title=${title}::`));
      else assert.doesNotMatch(failed.stdout, /Tarball tree differs/);
    }

    // With no node on the path the step stops before it empties the workspace.
    const bare = mkdtempSync(join(work, "bin-"));
    for (const tool of ["sh", "find", "tar", "git", "tail", "echo", "printf", "cp", "cat", "rm"]) {
      const found = spawnSync("sh", ["-c", `command -v ${tool}`], { encoding: "utf8" }).stdout.trim();
      if (found.startsWith("/")) symlinkSync(found, join(bare, tool));
    }
    writeFileSync(join(workspace, "kept.txt"), "still here\n");
    const noNode = run({}, bare);
    assert.notEqual(noNode.status, 0);
    assert.match(noNode.stdout, /::error title=No JSON reader::/);
    assert.equal(existsSync(join(workspace, "kept.txt")), true);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

/**
 * The workflows that report a required check or cut a release try a pnpm setup, and a dependency install,
 * again if the first try fails (#1911, #1914), as ci.yml retries a checkout (#1765): each first try, its
 * warning and its one retry.
 */
test("every pnpm setup and dependency install in a workflow that reports a required check or cuts a release is tried once more on failure (#1911, #1914)", () => {
  for (const file of pnpmRetryFiles) {
    const text = expandPnpmAliases(rawWorkflows.find((entry) => entry.file === file).text);
    let setupJobs = 0;
    let installJobs = 0;
    for (const job of text.split(/\n(?= {2}[\w-]+:\n)/)) {
      const steps = job.split(/\n(?= {6}- )/);
      const setups = steps.filter((step) => pnpmSetup.test(step)).length;
      if (setups > 0) {
        setupJobs += 1;
        const index = steps.findIndex((step) => /^ {6}- (?:if: .*\n {8})?id: pnpm\n/.test(step));
        assert.notEqual(index, -1, `${file}: a pnpm setup is not tried first, with id: pnpm:\n${job}`);
        assert.equal(setups, 2, `${file}: a job sets pnpm up once and tries it once more:\n${job}`);
        const [attempt, warning, retry] = steps.slice(index, index + 3);
        assert.match(attempt, /\n {8}continue-on-error: true$/m, `${file}: the first try must not fail the job:\n${attempt}`);
        assert.match(warning, /^ {6}- name: pnpm setup failed; trying it once more \(#1911\)\n {8}if: steps\.pnpm\.outcome == 'failure'\n {8}run: echo "::warning title=pnpm setup failed::/, `${file}: the warning before the retry:\n${warning}`);
        assert.match(retry, /^ {6}- if: steps\.pnpm\.outcome == 'failure'\n {8}uses: pnpm\/action-setup@/, `${file}: the retry runs only after a failed first try:\n${retry}`);
        assert.equal(retry.match(pnpmSetup)[0], attempt.match(pnpmSetup)[0], `${file}: the retry sets up the same pnpm as the first try`);
      }
      const installs = steps.filter((step) => pnpmInstall.test(step)).length;
      if (installs > 0) {
        installJobs += 1;
        const index = steps.findIndex((step) => /^ {6}- (?:if: .*\n {8})?id: install\n/.test(step));
        assert.notEqual(index, -1, `${file}: a pnpm i is not tried first, with id: install:\n${job}`);
        assert.equal(installs, 2, `${file}: a job runs pnpm i once and once more on failure:\n${job}`);
        const [install, installWarning, installRetry] = steps.slice(index, index + 3);
        assert.match(install, /\n {8}continue-on-error: true$/m, `${file}: the first install must not fail the job:\n${install}`);
        assert.match(installWarning, /^ {6}- name: pnpm install failed; trying it once more \(#1914\)\n {8}if: steps\.install\.outcome == 'failure'\n {8}run: echo "::warning title=pnpm install failed::/, `${file}: the warning before the install retry:\n${installWarning}`);
        assert.match(installRetry, /^ {6}- if: steps\.install\.outcome == 'failure'\n(?: {8}timeout-minutes: \d+\n)? {8}run: pnpm i --frozen-lockfile$/m, `${file}: the install retry runs only after a failed first install:\n${installRetry}`);
      }
    }
    assert.ok(setupJobs > 0, `${file} sets pnpm up`);
    assert.equal((text.match(/uses: pnpm\/action-setup@/g) ?? []).length, 2 * setupJobs, `${file}: every pnpm setup is a first try or its one retry`);
    assert.equal((text.match(/run: pnpm i --frozen-lockfile$/gm) ?? []).length, 2 * installJobs, `${file}: every pnpm i is a first try or its one retry`);
  }
});

/**
 * A job that sets pnpm up only on a condition (Incumbent's impact check) must run each step that calls pnpm on that
 * condition too, or a run that skips the setup fails with "pnpm: not found" (#5777).
 */
test("a step that calls pnpm runs under the condition its job sets pnpm up on, in every workflow", () => {
  let guarded = 0;
  for (const { file, text } of rawWorkflows) {
    for (const job of text.split(/\n(?= {2}[\w-]+:\n)/)) {
      const steps = job.split(/\n(?= {6}- )/);
      const setup = steps.find((step) => pnpmSetup.test(step) && /^ {8}if: (?!steps\.pnpm\.outcome).*$/m.test(step));
      if (!setup) continue;
      const condition = setup.match(/^ {8}if: (.*)$/m)[1];
      for (const step of steps) {
        if (!/^ {8}run: (?:pnpm|npx pnpm)\b|^ {10}pnpm\b/m.test(step) || /\.outcome == 'failure'/.test(step)) continue;
        guarded += 1;
        assert.ok(step.includes(`if: ${condition}`), `${file}: a step calls pnpm without the condition that sets it up (${condition}):\n${step}`);
      }
    }
  }
  assert.ok(guarded > 0, "Incumbent's install runs under its setup's condition");
});

/**
 * A setup-node step that restores the pnpm cache can stall once the account is over its egress limit (#2194). Each job
 * that restores it tries it with a three-minute limit, warns, and sets node up once more without the cache.
 */
test("every setup-node that restores the pnpm cache in ci.yml has a time limit and is tried once more without the cache (#2194)", () => {
  const text = expandNodeAliases(rawWorkflows.find((entry) => entry.file === "ci.yml").text);
  const setupNode = /uses: actions\/setup-node@[0-9a-f]{40} # v[\d.]+/;
  const restores = (step) => setupNode.test(step) && /^ {10}cache: pnpm$/m.test(step);
  let restoreJobs = 0;
  for (const job of text.split(/\n(?= {2}[\w-]+:\n)/)) {
    const steps = job.split(/\n(?= {6}- )/);
    const count = steps.filter(restores).length;
    if (count === 0) continue;
    restoreJobs += 1;
    assert.equal(count, 1, `a job restores the pnpm cache once:\n${job}`);
    const index = steps.findIndex(restores);
    const [attempt, warning, retry] = steps.slice(index, index + 3);
    assert.match(attempt, /^ {6}- (?:if: .*\n {8})?id: node\n/, `the first try has id: node:\n${attempt}`);
    assert.match(attempt, /^ {8}timeout-minutes: 3$/m, `the first try has a three-minute limit:\n${attempt}`);
    assert.match(attempt, /^ {8}continue-on-error: true$/m, `the first try must not fail the job:\n${attempt}`);
    assert.match(warning, /^ {6}- name: setup-node stalled; setting it up once more without the cache \(#2194\)\n {8}if: steps\.node\.outcome == 'failure'\n {8}run: echo "::warning title=setup-node stalled::/, `the warning before the retry:\n${warning}`);
    assert.match(retry, /^ {6}- if: steps\.node\.outcome == 'failure'\n {8}uses: actions\/setup-node@[0-9a-f]{40} # v[\d.]+\n {8}with:\n {10}node-version: 24\n {10}cache: ""$/m, `the retry runs only after a failed first try, without the cache:\n${retry}`);
    assert.equal(retry.match(setupNode)[0], attempt.match(setupNode)[0], `the retry sets up the same node as the first try:\n${job}`);
  }
  assert.ok(restoreJobs > 0, "ci.yml restores the pnpm cache in some job");
});

/**
 * A job whose steps read no package from node_modules installs none: no pnpm, no pnpm store cache and no pnpm i, so it
 * restores nothing from the cache (#2194). The motion check reads only Node's own modules and this repository's files
 * (scripts/motion-coverage.mts). The ci job's full-suite merge loads @vitest/coverage-istanbul's istanbul library
 * (scripts/coverage-merge.mjs), so the ci job installs the packages before it (#2259).
 */
test("the jobs whose steps read no package install none and run no pnpm (#2194), and the ci job installs before its coverage merge (#2259)", () => {
  const jobs = ciJobs();
  assert.equal(jobs["motion-coverage"], undefined, "the motion check is a step of the ci job, not a job of its own");
  assert.match(readFileSync(join(root, "scripts/coverage-merge.mjs"), "utf8"), /resolve\("@vitest\/coverage-istanbul"\)/, "coverage-merge.mjs loads @vitest/coverage-istanbul");
  const install = jobs.ci.indexOf("run: pnpm i --frozen-lockfile");
  assert.ok(install > 0, "the ci job installs the packages");
  assert.ok(install < jobs.ci.indexOf("node scripts/coverage-merge.mjs"), "the ci job installs the packages before its coverage merge reads them");
});

test("every action is pinned to a full commit SHA, with its version in a comment", () => {
  assert.ok(workflows.length >= 4);
  const ownActions = new Set(actions.map(({ file }) => `./.github/${file.replace(/\/action\.yml$/, "")}`));
  // A reusable workflow of this repository is called by its path: it is this commit's own file, not another repository's.
  const ownWorkflows = new Set(workflows.map(({ file }) => `./.github/workflows/${file}`));
  // The organization's own shared workflow, which every repository follows at main so a fix there reaches all of them.
  const shared = "ourostack/.github/.github/workflows/auto-revert-reusable.yml@main";
  const unpinned = [...workflows, ...actions].flatMap(({ file, text }) =>
    text
      .split("\n")
      .filter((line) => /^\s*(- )?uses: /.test(line))
      .filter((line) => !/uses: [\w.-]+\/[\w.-]+(\/[\w.-]+)*@[0-9a-f]{40} # v\d+\.\d+\.\d+$/.test(line) && !ownActions.has(line.replace(/^\s*(- )?uses: /, "").trim()) && !ownWorkflows.has(line.replace(/^\s*(- )?uses: /, "").trim()) && line !== `    uses: ${shared}`)
      .map((line) => `${file}: ${line.trim()}`),
  );
  assert.deepEqual(unpinned, [], "Pin with owner/repo@<40-character SHA> # vX.Y.Z, or use one of .github/actions.");
  // A job's container image too: by digest, with its tag in a comment.
  const images = workflows.flatMap(({ file, text }) => [...text.matchAll(/^ {4}container:\n {6}image: (.+)$/gm)].map((match) => `${file}: ${match[1]}`));
  assert.ok(images.length > 0);
  assert.deepEqual(images.filter((line) => !/: [\w.-]+(\/[\w.-]+)+@sha256:[0-9a-f]{64} # v[\w.-]+$/.test(line)), [], "Pin with registry/image@sha256:<64 hex> # <tag>.");
});

const browserAction = readFileSync(join(actionsDir, "playwright-browsers/action.yml"), "utf8");

test("workflows outside the Playwright image download browsers through the cached action", () => {
  for (const file of ["agent-benchmark.yml", "agent-usability.yml", "form-answer-proof.yml", "benchmark-v08-score.yml"]) {
    const text = workflow(file);
    assert.doesNotMatch(text, /\bplaywright\s+install\b/, `${file} downloads browsers itself`);
    assert.match(text, /uses: \.\/\.github\/actions\/playwright-browsers\n\s+with:\n\s+browsers: [a-z ]+\n/);
  }
  // Main's cache, which every other run can restore, holds each set the workflows install, on
  // each runner image they run on.
  const warm = workflows.find((workflow) => workflow.file === "browser-cache.yml").text;
  assert.match(warm, /browsers: \[chromium, chromium webkit\]/);
  // It keeps the system packages' .deb files too (the action's default), daily, since they are kept per runner image version.
  assert.doesNotMatch(warm, /system-packages/);
  assert.match(warm, /schedule:\n\s+- cron: "\d+ \d+ \* \* \*"/);
  assert.match(warm, /- scripts\/browser-deps\.sh/);
  assert.match(warm, /push:\n\s+branches: \[main\]/);
  const images = new Set(
    workflows
      .filter(({ text }) => text.includes("uses: ./.github/actions/playwright-browsers"))
      .flatMap(({ text }) => [...text.matchAll(/runs-on: ([\w.-]+)$/gm)].map((match) => match[1])),
  );
  const warmed = /runner: \[([^\]]+)\]/.exec(warm)?.[1].split(/,\s*/);
  assert.deepEqual([...images].sort(), [...(warmed ?? [])].sort());
  assert.match(warm, /runs-on: \$\{\{ matrix\.runner \}\}/);
});

test("only main saves a cache: every cache save in a workflow or action is guarded to main and to no pull request, except the mutation job's one (#2194)", () => {
  // An actions/cache step saves at the end of its job, where no condition of its own can reach it, so none may remain.
  const guard = ["github.ref == 'refs/heads/main'", "github.event_name != 'pull_request'"];
  const saves = [];
  for (const { file, text } of [...workflows, ...actions]) {
    assert.doesNotMatch(text, /uses: actions\/cache@/, `${file} saves its cache at the end of its job`);
    const lines = text.split("\n");
    lines.forEach((line, index) => {
      if (!/uses: actions\/cache\/save@/.test(line)) return;
      // The step's dash sits two columns before its `uses:`, whether `uses:` opens the step or follows its `if:` or `id:`.
      const dash = line.indexOf("uses:") - 2;
      let start = index;
      while (!new RegExp(`^ {${dash}}- `).test(lines[start])) start -= 1;
      let end = index + 1;
      while (end < lines.length && !new RegExp(`^ {0,${dash}}\\S`).test(lines[end])) end += 1;
      saves.push({ file, step: lines.slice(start, end).join("\n") });
    });
  }
  assert.ok(saves.length >= 6, `found ${saves.length} saves`);
  const exempt = saves.filter(({ step }) => /path: \.tmp\/stryker-(?:incremental|dry-run)\.json/.test(step));
  assert.deepEqual(exempt.map(({ file }) => file), ["ci.yml", "ci.yml"], "the saves a pull request makes are the mutation job's results and a mutation shard's dry run");
  for (const { file, step } of saves.filter((save) => !exempt.includes(save))) {
    const condition = step.match(/if: (.*)$/m)?.[1] ?? "";
    for (const part of guard) assert.ok(condition.includes(part), `${file} saves a cache without ${part}:\n${step}`);
  }
});

test("a test that reaches gh with no stub is refused with exit 97, with no token, and its step stops there", () => {
  const saved = process.env.GH_TOKEN;
  process.env.GH_TOKEN = "not-a-token";
  let env;
  try {
    env = sandboxEnv({ GITHUB_TOKEN: "not-a-token" });
  } finally {
    if (saved === undefined) delete process.env.GH_TOKEN;
    else process.env.GH_TOKEN = saved;
  }
  assert.equal(env.GH_TOKEN, undefined);
  assert.equal(env.GITHUB_TOKEN, undefined);
  assert.deepEqual(readdirSync(env.GH_CONFIG_DIR), [], "gh reads its login from an empty folder");
  const result = spawnSync("bash", ["-e", "-c", "gh workflow run pages.yml --ref main\nprintf AFTER\n"], { encoding: "utf8", env });
  assert.equal(result.status, GH_REFUSED, result.stdout + result.stderr);
  assert.equal(result.stderr.trim(), "a test reached the real gh: workflow run pages.yml --ref main");
  assert.doesNotMatch(result.stdout, /AFTER/, "nothing after the refused call ran");
});

test("no job in a container uses setup-node's own cache, whose saved path does not exist there", () => {
  // In the image the pnpm store is elsewhere, and a post step that saves a path that does not exist
  // fails its job: the mutation shards of #170's queue run 39814190074.
  const jobs = Object.entries(ciJobs()).filter(([, job]) => /^ {4}container:/m.test(job));
  assert.ok(jobs.length > 0);
  for (const [id, job] of jobs) {
    for (const step of job.split(/\n(?= {6}- )/).filter((text) => text.includes("uses: actions/setup-node@"))) assert.match(step, /^ {10}cache: ""$/m, id);
  }
});

const queueLabel = "ubuntu-26.04";
const queueRunner = `\${{ github.event_name == 'merge_group' && '${queueLabel}' || 'ubuntu-24.04' }}`;
const queueRunnerPlain = `\${{ github.event_name == 'merge_group' && '${queueLabel}' || 'ubuntu-latest' }}`;

test("a merge group's jobs ask for a runner label no other run's jobs use, so the queue never waits behind pull requests (#7468)", () => {
  // Its browsers' system packages need Ubuntu 24.04 (#4176).
  const fixedHost = ["form-answer-proof.yml form-answer"];
  let queued = 0;
  for (const { file, text } of workflows) {
    const [head, body] = text.split("\njobs:\n");
    const inQueue = /^ {2}merge_group:/m.test(head);
    for (const block of body.split(/\n(?= {2}[\w-]+:\n)/)) {
      const runner = block.match(/^ {4}runs-on: (.+)$/m)?.[1];
      if (!runner) continue;
      const id = `${file} ${block.match(/^ {2}([\w-]+):/m)[1]}`;
      if (runner === queueRunner || runner === queueRunnerPlain) {
        queued += 1;
        continue;
      }
      assert.ok(!runner.includes(queueLabel), `${id} takes the merge queue's label: ${runner}`);
      const condition = block.match(/^ {4}if: (.+)$/m)?.[1] ?? "";
      const topLevel = condition.replace(/\([^()]*\)/g, "").replace(/\([^()]*\)/g, "");
      const never = /^(?:\$\{\{ (?:!cancelled\(\) && )?github\.event_name == 'pull_request'(?: && | \}\}$)|github\.ref == 'refs\/heads\/main' && |failure\(\) && github\.event_name == 'push'$|github\.event_name != 'merge_group'(?: && |$))/.test(condition);
      assert.ok(!inQueue || (never && !topLevel.includes("||")) || /^windows-[\w.-]+$/.test(runner) || fixedHost.includes(id), `${id} waits behind pull requests in a merge group: ${runner}`);
    }
  }
  assert.ok(queued > 0);
});

test("CI's browser jobs run in the pinned Playwright image without a browser install", () => {
  const { devDependencies } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const lock = readFileSync(join(root, "pnpm-lock.yaml"), "utf8");
  const version = lock.match(/^ {6}'@playwright\/test':\n {8}specifier: .+\n {8}version: ([\d.]+)$/m)?.[1];
  assert.equal(version, devDependencies["@playwright/test"]);
  assert.equal(version, devDependencies.playwright);
  const tag = `v${devDependencies.playwright}-noble`;
  const jobs = ciJobs();
  const inImage = Object.entries(jobs).filter(([, job]) => /^ {4}container:/m.test(job)).map(([id]) => id);
  assert.deepEqual(inImage.sort(), ["browser", "browser-fallback", "check-node", "check-node-merge", "conformance-shard", "design", "e2e-shard", "feel-gate", ...installChecks, "install-current", "install-latest", ...installPreps, "install-shard", "latency-shard", "mutation-shard", "quarantined-files", "scripts-browser", "subsets", "sweep-shard", "theme-install", "themes-shard", "visual"]);
  for (const id of inImage) {
    // The browsers and their system packages are in the image: nothing is installed from Ubuntu's mirror.
    // Its digest's tag names the version package.json pins; the runner's zstd lets actions/cache there
    // compress as on the runner, so the caches the runner saves (Stryker's) are found.
    // Pulled from the ghcr.io mirror with the job's own token: the runner's pull from mcr.microsoft.com timed out (#3923).
    assert.match(jobs[id], new RegExp(`^ {4}container:\\n {6}image: ghcr\\.io/ourostack/ouro-ui-playwright@sha256:[0-9a-f]{64} # ${tag.replace(/[.]/g, "\\.")}\\n {6}credentials:\\n {8}username: \\$\\{\\{ github\\.actor \\}\\}\\n {8}password: \\$\\{\\{ github\\.token \\}\\}\\n {6}options: --user 1001 -v /usr/bin/zstd:/usr/bin/zstd:ro\\n {6}env:\\n {8}OURO_SYSTEM_PACKAGES: image\\n`, "m"), id);
    // The pnpm store's path differs in the image, so the runner's cache of it never matches: it is off.
    assert.match(jobs[id], /uses: actions\/setup-node@[^\n]*\n {8}with:\n {10}node-version: 24\n {10}cache: ""\n/, id);
    // A merge group's jobs wait in a line of their own, never behind pull requests' jobs (#7468).
    assert.equal(jobs[id].match(/^ {4}runs-on: (.+)$/m)?.[1], queueRunner, id);
    assert.doesNotMatch(jobs[id], /playwright-browsers|browser-deps|sudo|apt-get/, id);
  }
  assert.doesNotMatch(workflow("ci.yml"), /uses: \.\/\.github\/actions\/playwright-browsers|\bplaywright\s+install\b/);
  // The script tests that drive a browser run in the image; the others need none.
  assert.doesNotMatch(jobs.scripts, /container:|playwright-browsers/);
  assert.match(jobs["scripts-browser"], /^ {8}shard: \[1, 2, 3, 4, 5, 6\]$/m);
  assert.match(jobs["scripts-browser"], /\$\(node scripts\/shard\.mjs scripts-browser "\$SHARD"\)/);
  assert.match(jobs.ci, /needs: \[plan, checks, release-rehearsal, attribution, design, feel-gate, browser, subsets, scripts, scripts-browser, check-node, check-node-merge, coverage, browser-fallback, screen-reader\]/);
  assert.match(jobs.ci, /"design=\$DESIGN"/);
  assert.match(jobs.ci, /"scripts-browser=\$SCRIPTS_BROWSER"/);
  assert.match(jobs.ci, /"check-node=\$CHECK_NODE" "check-node-merge=\$CHECK_NODE_MERGE"/);
  assert.match(jobs["check-node"], /node scripts\/check-node-coverage\.mjs run "\$GROUP"/);
  assert.match(jobs["check-node-merge"], /node scripts\/check-node-coverage\.mjs merge \.tmp\/check-coverage/);
});

test("visual baselines are recorded and checked in the same pinned Linux renderer as CI", () => {
  const { visual } = ciJobs();
  const baselines = jobIn(workflow("visual-baselines.yml"), "baselines");
  const renderer = (job) => job.match(/^ {4}container:\n(?: {6,}.*\n)+/m)?.[0];
  assert.match(renderer(visual), /^ {8}- \/usr\/share\/fonts\/truetype\/dejavu:\/usr\/share\/fonts\/truetype\/dejavu:ro$/m);
  assert.equal(renderer(visual), renderer(baselines));
  for (const job of [visual, baselines]) {
    assert.match(job, /^ {4}steps:\n {6}- run: test "\$\(fc-match -f '%\{family\}' system-ui\)" = "DejaVu Sans"$/m);
  }
  assert.match(baselines, /^ {4}runs-on: ubuntu-24\.04$/m);
  assert.match(baselines, /^ {10}node-version: 24\n {10}cache: ""$/m);
  assert.doesNotMatch(baselines, /playwright-browsers|browser-deps|\bplaywright\s+install\b|apt-get/);
  assert.match(baselines, /^ {6}- run: pnpm test:visual --update\n {6}- run: pnpm test:visual$/m);
  assert.match(visual, /^ {6}- run: pnpm test:visual$/m);
  assert.doesNotMatch(visual, /--update/);
});

test("the browser action restores, downloads only what is missing with retries, saves on a miss, then installs system packages from their own cache", () => {
  const steps = ["actions/cache/restore@", "scripts/retry.sh pnpm exec playwright install $BROWSERS", "actions/cache/save@", "id: debs\n", 'scripts/browser-deps.sh "$OURO_BROWSER_DEBS" $BROWSERS', "steps.debs.outputs.cache-hit != 'true'"];
  const at = steps.map((step) => browserAction.indexOf(step));
  assert.ok(at.every((index) => index > 0), `missing: ${steps.filter((_, index) => at[index] < 0).join(", ")}`);
  assert.deepEqual([...at].sort((a, b) => a - b), at, "in this order");
  // The key: the runner's OS, its image (WebKit's build differs per Ubuntu release, under one folder
  // name), its architecture, Playwright's version and the browsers, sorted.
  assert.match(browserAction, /key=playwright-\$\{RUNNER_OS\}-\$\{image\}-\$\{RUNNER_ARCH\}-\$\{version\}-\$\{set\}/);
  assert.match(browserAction, /image=\$\{ImageOS:-\}/);
  assert.match(browserAction, /image=\$\(\. \/etc\/os-release && echo "\$\{ID\}\$\{VERSION_ID\}"\)/);
  assert.match(browserAction, /version=\$\(node -p 'require\("playwright\/package\.json"\)\.version'\)/);
  assert.match(browserAction, /- if: steps\.restore\.outputs\.cache-hit != 'true' && github\.ref == 'refs\/heads\/main' && github\.event_name != 'pull_request'\n\s+uses: actions\/cache\/save@/);
  // The system packages' .deb files, kept per runner image version (whose installed packages they
  // complete), architecture, Playwright version and browsers.
  assert.match(browserAction, /debs-key=browser-debs-\$\{RUNNER_OS\}-\$\{image\}-\$\{ImageVersion:-unknown\}-\$\{RUNNER_ARCH\}-\$\{version\}-\$\{set\}/);
  assert.match(browserAction, /- if: inputs\.system-packages == 'true'\n\s+id: debs\n\s+uses: actions\/cache\/restore@/);
  assert.match(browserAction, /- if: inputs\.system-packages == 'true' && steps\.debs\.outputs\.cache-hit != 'true' && github\.ref == 'refs\/heads\/main' && github\.event_name != 'pull_request'\n\s+uses: actions\/cache\/save@[0-9a-f]{40} # v[\d.]+\n\s+# Another job may have saved the same key first\.\n\s+continue-on-error: true/);
  assert.match(browserAction, /^ {2}debs-key:\n {4}description: .+\n {4}value: \$\{\{ steps\.key\.outputs\.debs-key \}\}$/m);
  assert.doesNotMatch(browserAction, /exec playwright install-deps/);
});

test("browser-deps.sh installs the cached system packages with dpkg, and otherwise installs them with Playwright, keeping the .deb files for the cache", () => {
  const scratch = scratchDir("ouro-browser-deps-");
  const bin = join(scratch, "bin");
  mkdirSync(bin);
  const log = join(scratch, "calls.log");
  // Stand-ins: a Linux uname, sudo runs its command, tee writes to the log, dpkg exits $DPKG, pnpm logs.
  writeFileSync(join(bin, "uname"), `#!/usr/bin/env bash\necho Linux\n`);
  writeFileSync(join(bin, "sudo"), `#!/usr/bin/env bash\n"$@"\n`);
  writeFileSync(join(bin, "tee"), `#!/usr/bin/env bash\nprintf 'tee %s\\n' "$*" >> "${log}"\ncat >> "${log}"\n`);
  writeFileSync(join(bin, "dpkg"), `#!/usr/bin/env bash\nprintf 'dpkg %s\\n' "$*" >> "${log}"\nexit "\${DPKG:-0}"\n`);
  // pnpm fails its first $PNPM_FAILS calls, as an install stopped by timeout does.
  writeFileSync(join(bin, "pnpm"), `#!/usr/bin/env bash\nprintf 'pnpm %s\\n' "$*" >> "${log}"\nn=$(grep -c '^pnpm ' "${log}")\n[ "$n" -gt "\${PNPM_FAILS:-0}" ]\n`);
  writeFileSync(join(bin, "apt-get"), `#!/usr/bin/env bash\nprintf 'apt-get %s\\n' "$*" >> "${log}"\nif [ "$1" = update ]; then exit "\${APT_UPDATE:-0}"; fi\nexit "\${APT_REPAIR:-0}"\n`);
  writeFileSync(join(bin, "timeout"), `#!/usr/bin/env bash\nprintf 'timeout %s\\n' "$1" >> "${log}"\nshift\nexec "$@"\n`);
  writeFileSync(join(bin, "pkill"), `#!/usr/bin/env bash\nprintf 'pkill %s\\n' "$*" >> "${log}"\n`);
  writeFileSync(join(bin, "sleep"), `#!/usr/bin/env bash\n`);
  for (const name of ["uname", "sudo", "tee", "dpkg", "pnpm", "apt-get", "timeout", "pkill", "sleep"]) chmodSync(join(bin, name), 0o755);
  const run = (dir, env = {}) => {
    writeFileSync(log, "");
    const result = spawnSync("bash", [join(root, "scripts/browser-deps.sh"), dir, "chromium", "webkit"], { encoding: "utf8", env: sandboxEnv(env, [bin]) });
    return { ...result, calls: readFileSync(log, "utf8") };
  };
  const cached = join(scratch, "cached");
  mkdirSync(cached);
  writeFileSync(join(cached, "libwoff1_1.0.2_amd64.deb"), "");
  writeFileSync(join(cached, "libavif16_1.0.4_amd64.deb"), "");
  const hit = run(cached);
  assert.equal(hit.status, 0, hit.stderr);
  assert.match(hit.calls, /^dpkg -i .*libavif16_1\.0\.4_amd64\.deb .*libwoff1_1\.0\.2_amd64\.deb$/m);
  assert.doesNotMatch(hit.calls, /pnpm|apt-get/);
  // dpkg fails: what it left half done is mended, the cached files go, and Playwright installs them from the network.
  const broken = run(cached, { DPKG: "1" });
  assert.equal(broken.status, 0, broken.stderr);
  assert.match(broken.stdout, /did not install/);
  assert.match(broken.calls, /^dpkg -i .*\ndpkg --configure -a\napt-get update\napt-get -f install -y --no-remove\n(?:.*\n)*pnpm exec playwright install-deps chromium webkit$/m);
  assert.ok(broken.calls.indexOf('Acquire::Retries "3";') < broken.calls.indexOf("apt-get update"));
  assert.deepEqual(readdirSync(cached).filter((name) => name.endsWith(".deb")), []);
  for (const failure of ["APT_UPDATE", "APT_REPAIR"]) {
    const dir = join(scratch, failure);
    mkdirSync(dir);
    writeFileSync(join(dir, "libwoff1_1.0.2_amd64.deb"), "");
    const failed = run(dir, { DPKG: "1", [failure]: "1", RETRY_DELAYS: "0" });
    assert.notEqual(failed.status, 0);
    assert.match(failed.stdout, /::error::/);
    assert.doesNotMatch(failed.calls, /^pnpm/m);
    if (failure === "APT_UPDATE") assert.doesNotMatch(failed.calls, /^apt-get -f/m);
  }
  // A miss: apt keeps the .deb files it downloads in the folder, for the cache to save.
  const empty = join(scratch, "empty");
  const miss = run(empty);
  assert.equal(miss.status, 0, miss.stderr);
  assert.match(miss.calls, new RegExp(`^tee /etc/apt/apt\\.conf\\.d/90ouro-browser-debs\\nDir::Cache::Archives "${empty.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")}/";\\nAPT::Keep-Downloaded-Packages "true";\\nBinary::apt::APT::Keep-Downloaded-Packages "true";$`, "m"));
  assert.match(miss.calls, /^pnpm exec playwright install-deps chromium webkit$/m);
  assert.doesNotMatch(miss.calls, /^dpkg -i/m);
  // A mirror that stops answering: a stalled download fails and is tried again, and the install is stopped after 15 minutes and run again.
  for (const result of [broken, miss]) {
    assert.match(result.calls, /^tee \/etc\/apt\/apt\.conf\.d\/90ouro-acquire\nAcquire::http::Timeout "60";\nAcquire::https::Timeout "60";\nAcquire::Retries "3";\n(?:.*\n)*dpkg --configure -a\ntimeout 900\npnpm exec playwright install-deps chromium webkit$/m);
  }
  // Each try first mends what a stopped one left half unpacked.
  const retried = run(join(scratch, "retried"), { PNPM_FAILS: "1", RETRY_DELAYS: "0" });
  assert.equal(retried.status, 0, retried.stdout + retried.stderr);
  // A later try first stops the apt-get the last one left holding apt's list lock (main's run 44663533747); the first stops nothing.
  assert.match(retried.calls, /^dpkg --configure -a\ntimeout 900\npnpm exec playwright install-deps chromium webkit\npkill -x apt-get\npkill -KILL -x apt-get\ndpkg --configure -a\ntimeout 900\npnpm exec playwright install-deps chromium webkit$/m);
  for (const result of [broken, miss]) assert.doesNotMatch(result.calls, /^pkill/m);
  // A second apt waits for dpkg's lock rather than failing at once, on a hit and on a miss.
  for (const result of [hit, miss]) assert.match(result.calls, /^tee \/etc\/apt\/apt\.conf\.d\/90ouro-dpkg-lock\nDPkg::Lock::Timeout "600";$/m);
  assert.ok(existsSync(join(empty, "partial")));
});

// The repository's scripts, which CI also runs: the .mjs files under scripts/ and site/scripts/, but their tests.
const scriptSources = ["scripts", "site/scripts"].flatMap((folder) =>
  treeFiles(join(root, folder))
    .filter((file) => file.endsWith(".mjs") && !file.endsWith(".test.mjs"))
    .map((file) => ({ file: `${folder}/${file}`, text: readFileSync(join(root, folder, file), "utf8") })),
);

test("only network fetches are retried: scripts/retry.sh wraps Playwright's downloads, the registry's validation as GitHub serves it and Pages' release tag, and nothing else", () => {
  const uses = [...workflows, ...actions].flatMap(({ file, text }) => [...text.matchAll(/scripts\/retry\.sh (.*)/g)].map((match) => `${file}: ${match[1]}`));
  assert.ok(uses.length > 0);
  // The registry's remote validation fetches each of its files from GitHub at this commit; a file
  // that is missing or invalid there fails every try. Pages fetches the newest release's tag, which a stalled
  // transfer now ends (#7285).
  const fetches = [
    'ci.yml: npx --yes $SHADCN registry validate "ourostack/ouro-ui#$REF"',
    'pages.yml: git fetch --quiet --depth=1 origin "refs/tags/$tag:refs/tags/$tag"',
  ];
  assert.deepEqual(
    uses.filter((use) => !/: pnpm exec playwright install(-deps)? \$BROWSERS$/.test(use) && !fetches.includes(use)),
    [],
  );
  // A script that downloads the browsers (an array of arguments, as spawn takes) does it through
  // scripts/retry.sh, and passes it nothing else.
  const spawned = scriptSources.flatMap(({ file, text }) => [...text.matchAll(/^.*"scripts\/retry\.sh".*$|^.*"playwright", "install".*$/gm)].map((match) => `${file}: ${match[0].trim()}`));
  assert.deepEqual(
    spawned.filter((line) => !/"scripts\/retry\.sh", \["pnpm", "exec", "playwright", "install"(, "--with-deps"|, \.\.\.deps)?(, "(chromium|webkit)")+\]/.test(line)),
    [],
  );
});

test("scripts/retry.sh runs a failed fetch again after each wait, and fails with its status once the waits run out", () => {
  const work = scratchDir("ouro-retry-");
  const count = join(work, "count");
  // Fails until it has run $PASS_ON times, with status 7.
  const fetch = join(work, "fetch");
  writeFileSync(fetch, `#!/usr/bin/env bash\nn=$(( $(cat "${count}" 2>/dev/null || echo 0) + 1 ))\necho "$n" > "${count}"\n[ "$n" -ge "$PASS_ON" ] || exit 7\n`);
  chmodSync(fetch, 0o755);
  const run = (passOn) => {
    writeFileSync(count, "0");
    const result = spawnSync("bash", [join(root, "scripts/retry.sh"), fetch], { encoding: "utf8", env: sandboxEnv({ RETRY_DELAYS: "0 0", PASS_ON: String(passOn) }) });
    return { ...result, runs: Number(readFileSync(count, "utf8")) };
  };
  const third = run(3);
  assert.equal(third.status, 0);
  assert.equal(third.runs, 3);
  assert.equal(third.stdout.match(/^::warning::.* failed \(try \d of 3\); trying again in 0s\.$/gm)?.length, 2);
  const never = run(4);
  assert.equal(never.status, 7);
  assert.equal(never.runs, 3);
  assert.match(never.stdout, /^::error::.* failed 3 times\.$/m);
  const first = run(1);
  assert.equal(first.status, 0);
  assert.equal(first.runs, 1);
  assert.equal(first.stdout, "");
});

test("only the jobs that push, release.yml's release job, docs-pin.yml's pin job and sync-brand.yml's sync job, keep the checkout's credentials", () => {
  const problems = [];
  for (const { file, text } of workflows) {
    const lines = text.split("\n");
    lines.forEach((line, index) => {
      if (!/uses: actions\/checkout@/.test(line)) return;
      const step = lines.slice(index + 1, index + 4).join("\n");
      const persists = !/^\s+persist-credentials: false$/m.test(step);
      const job = lines.slice(0, index).findLast((above) => /^ {2}[\w-]+:$/.test(above))?.trim().slice(0, -1);
      const pushes = (file === "release.yml" && (job === "release" || job === "proven")) || ((file === "docs-pin.yml" || file === "core-pin.yml" || file === "kit-pin.yml") && job === "pin") || (file === "sync-brand.yml" && job === "sync");
      if (persists !== pushes) problems.push(`${file}:${index + 1}`);
    });
  }
  assert.deepEqual(problems, [], "Set persist-credentials: false on every checkout that never pushes.");
});

for (const [event, ref, expected] of [
  ["push", "refs/heads/main", true],
  ["workflow_dispatch", "refs/heads/main", true],
  ["pull_request", "refs/heads/main", false],
  ["pull_request", "refs/pull/99/merge", false],
  ["push", "refs/heads/feature", false],
  ["workflow_dispatch", "refs/heads/release/v1.0.0", false],
  ["workflow_dispatch", "refs/heads/prepare/after-v1.0.0", false],
  ["workflow_dispatch", "refs/tags/v1.0.0", false],
  ["push", "refs/tags/v1.0.0", false],
]) {
  test(`Unpinned GitHub install gate: ${event} ${ref} is ${expected ? "included" : "excluded"}`, () => {
    const ci = workflows.find(({ file }) => file === "ci.yml").text;
    const job = ci.split("\n  install-github:\n")[1]?.split(/\n {2}[\w-]+:\n/)[0];
    const condition = job?.match(/^ {4}if: (.+)$/m)?.[1];
    assert.ok(condition, "The actual install-github job must have a condition.");
    // These canonical string comparisons share JavaScript's boolean semantics.
    const actual = runInNewContext(condition, { github: { event_name: event, ref } }, { timeout: 100 });
    assert.equal(actual, expected);
  });
}

test("install-upgrade's adds resolve GitHub refs through fetch, where the raw-fetch preload sees them: GH_TOKEN makes shadcn use its token path, not the gh CLI", () => {
  const ci = rawWorkflows.find(({ file }) => file === "ci.yml").text;
  assert.match(ci, /^ {6}- run: scripts\/install-test\.sh upgrade "\$RUNNER_TEMP\/app"\n {8}env:\n {10}GH_TOKEN: \$\{\{ github\.token \}\}\n/m);
});

test("install-github runs no install at the root: the harness installs the release tag's dependencies, and reads its registry.json (#2194)", () => {
  const job = ciJobs()["install-github"];
  assert.doesNotMatch(job, /^ {8}run: pnpm i\b/m);
  assert.match(job, /^ {6}- run: scripts\/install-test\.sh github /m);
  // The harness reads this commit's generated registry.json for every variant but github, when it installs the app itself.
  assert.match(readFileSync(join(root, "scripts/install-test.sh"), "utf8"), /^if \[ "\$variant" != github \] && \[ -z "\$\{OURO_REUSE_APP:-\}" \]; then\n(?: {2}#.*\n)* {2}items=\(/m);
});

const latestRelease = () => JSON.parse(readFileSync(join(root, "package.json"), "utf8")).ouro.latestRelease;

// The install-github harness: a stand-in release tree served by git's `archive`, and stand-ins for
// git, npm, pnpm, npx and sleep (a stand-in sleep logs its backoff and returns at once). `npxBody`
// is the stand-in npx's bash body; it runs with BIN, CALLS and the env given.
function runGithubInstall(npxBody, env = {}) {
  const tag = latestRelease();
  const tree = scratchDir("ouro-tag-");
  mkdirSync(join(tree, "scripts"), { recursive: true });
  mkdirSync(join(tree, "test/install-fixture"), { recursive: true });
  // The tag's install-test.sh: its pins and its runtime_only, which install-github runs as written.
  writeFileSync(
    join(tree, "scripts/install-test.sh"),
    [
      "shadcn=(npx --yes shadcn@9.8.7)",
      "vitest=(npx --yes vitest@9.8.6)",
      "runtime_only() {",
      '  node "$root/scripts/install-check.mjs" "$app" "$1" runtime',
      '  "${vitest[@]}" run --passWithNoTests',
      "}",
      "echo 'the rest of the tag's script never runs'; exit 9",
      "",
    ].join("\n"),
  );
  writeFileSync(join(tree, "scripts/install-check.mjs"), 'import { appendFileSync } from "node:fs";\nappendFileSync(process.env.CALLS, `tag check ${process.argv.slice(2).join(" ")}\\n`);\n');
  writeFileSync(join(tree, "test/install-fixture/from-the-tag.txt"), "the tag's fixture\n");
  writeFileSync(join(tree, "registry.json"), JSON.stringify({ items: [{ name: "dialog", type: "registry:ui" }, { name: "dialog-tests", type: "registry:component" }] }));
  const bin = scratchDir("ouro-install-bin-");
  const calls = join(bin, "calls.log");
  const stub = (name, body) => {
    writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`);
    chmodSync(join(bin, name), 0o755);
  };
  // archive writes the stand-in tree to the file -o names, as git does, or else to stdout.
  stub("git", `case "$*" in *" archive "*) a="$BIN/tree.tar"; tar -C "${tree}" -cf "$a" . || exit 1; o=; prev=; for x in "$@"; do [ "$prev" = -o ] && o=$x; prev=$x; done; if [ -n "$o" ]; then cp "$a" "$o"; else cat "$a"; fi ;; *"rev-parse HEAD"*) echo abc123 ;; *) exit 0 ;; esac`);
  stub("npm", `echo "npm $*" >> "${calls}"`);
  stub("pnpm", `echo "pnpm $* in $(basename "$PWD")" >> "${calls}"`);
  stub("npx", npxBody);
  stub("sleep", `echo "sleep $*" >> "${calls}"`);
  const app = join(scratchDir("ouro-install-app-"), "app");
  const result = spawnSync("bash", [join(root, "scripts/install-test.sh"), "github", app], { encoding: "utf8", env: sandboxEnv({ ...env, CALLS: calls, BIN: bin }, [bin]) });
  const log = existsSync(calls) ? readFileSync(calls, "utf8").split("\n").filter(Boolean) : [];
  return { tag, app, result, log };
}

// A stand-in npx whose `add` fails FAILS times with FAIL_TEXT, then succeeds; every call is logged.
const failingAddNpx = `case "$*" in
  *" add "*)
    n=$(( $(cat "$BIN/adds" 2>/dev/null || echo 0) + 1 ))
    echo "$n" > "$BIN/adds"
    echo "npx $*" >> "$CALLS"
    if [ "$n" -le "$FAILS" ]; then echo "$FAIL_TEXT" >&2; exit 1; fi ;;
  *) echo "npx $*" >> "$CALLS" ;;
esac`;

test("install-github checks the newest release with that release's own harness: its dependencies, fixture app, shadcn pin and runtime checks", () => {
  const { tag, app, result, log } = runGithubInstall(`echo "npx $*" >> "$CALLS"`);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.ok(existsSync(join(app, "from-the-tag.txt")), "the fixture app is the tag's");
  assert.ok(!existsSync(join(app, "package.json")), "main's fixture app was copied in");
  assert.deepEqual(log, [
    "pnpm install --frozen-lockfile --ignore-scripts in tag",
    "npm install --no-audit --no-fund",
    "npx --yes shadcn@9.8.7 init --base base --preset nova --yes --no-monorepo",
    `npx --yes shadcn@9.8.7 add --yes ourostack/ouro-ui/ouro-base#${tag} ourostack/ouro-ui/dialog#${tag}`,
    "npx tsc -b",
    "npx vite build",
    `tag check ${app} shadcn runtime`,
    "npx --yes vitest@9.8.6 run --passWithNoTests",
  ]);
});

test("install-github retries a dropped raw.githubusercontent.com fetch with a warning and a backoff, then passes", () => {
  const tag = latestRelease();
  const { result, log } = runGithubInstall(failingAddNpx, {
    FAILS: "2",
    FAIL_TEXT: `RegistrySourceFileError: Failed to read GitHub source file "registry/ouro/components/ouro/dialog/dialog-parts.tsx" from ourostack/ouro-ui#${tag}. GitHub ref resolution succeeded, but the CLI could not fetch from raw.githubusercontent.com.`,
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const add = `npx --yes shadcn@9.8.7 add --yes ourostack/ouro-ui/ouro-base#${tag} ourostack/ouro-ui/dialog#${tag}`;
  assert.deepEqual(log.filter((line) => line.includes(" add ")), [add, add, add], "the same add runs again, up to two more times");
  assert.deepEqual(log.filter((line) => line.startsWith("sleep ")), ["sleep 5", "sleep 15"]);
  assert.match(result.stdout, /::warning::shadcn could not fetch registry\/ouro\/components\/ouro\/dialog\/dialog-parts\.tsx from raw\.githubusercontent\.com \(attempt 1 of 3 failed\)/);
  assert.match(result.stdout, /\(attempt 2 of 3 failed\)/);
  assert.ok(log.includes("npx tsc -b"), "the install goes on to the type check once the add passes");
});

test("install-github fails once the raw fetch has dropped on every attempt", () => {
  const tag = latestRelease();
  const { result, log } = runGithubInstall(failingAddNpx, {
    FAILS: "3",
    FAIL_TEXT: `RegistrySourceFileError: Failed to read GitHub source file "registry/ouro/components/ouro/dialog/dialog-parts.tsx" from ourostack/ouro-ui#${tag}. GitHub ref resolution succeeded, but the CLI could not fetch from raw.githubusercontent.com.`,
  });
  assert.notEqual(result.status, 0);
  assert.equal(log.filter((line) => line.includes(" add ")).length, 3);
  assert.ok(!log.includes("npx tsc -b"), "a failed add stops the install before the checks");
});

test("install-github retries a registry.json read that the raw fetch cut off mid-body, with a warning, then passes", () => {
  const tag = latestRelease();
  const { result, log } = runGithubInstall(failingAddNpx, {
    FAILS: "1",
    FAIL_TEXT: `Something went wrong. Please check the error below for more details.\n\nError:\nFailed to read source registry file at ourostack/ouro-ui#${tag}/registry.json.\n\nMessage:\nTypeError: terminated\n\nSuggestion:\nCheck that the repository has a registry.json file at its root.`,
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const add = `npx --yes shadcn@9.8.7 add --yes ourostack/ouro-ui/ouro-base#${tag} ourostack/ouro-ui/dialog#${tag}`;
  assert.deepEqual(log.filter((line) => line.includes(" add ")), [add, add], "the same add runs again");
  assert.deepEqual(log.filter((line) => line.startsWith("sleep ")), ["sleep 5"]);
  assert.match(result.stdout, new RegExp(`::warning::shadcn could not fetch ourostack/ouro-ui#${tag.replaceAll(".", "\\.")}/registry\\.json from raw\\.githubusercontent\\.com \\(attempt 1 of 3 failed\\)`));
  assert.ok(log.includes("npx tsc -b"), "the install goes on to the type check once the add passes");
});

test("install-github does not retry a registry.json that is missing: its 404 fails at once", () => {
  const tag = latestRelease();
  const { result, log } = runGithubInstall(failingAddNpx, {
    FAILS: "3",
    FAIL_TEXT: `Something went wrong. Please check the error below for more details.\n\nError:\nFailed to read GitHub source file "registry.json" from ourostack/ouro-ui#${tag}.\n\nMessage:\nHTTP 404`,
  });
  assert.notEqual(result.status, 0);
  assert.equal(log.filter((line) => line.includes(" add ")).length, 1, "a missing registry.json fails at once");
  assert.ok(!log.some((line) => line.startsWith("sleep ")), "and waits for no retry");
});

test("install-github does not retry any other add failure", () => {
  const tag = latestRelease();
  const { result, log } = runGithubInstall(failingAddNpx, {
    FAILS: "3",
    FAIL_TEXT: `RegistrySourceFileError: Failed to read GitHub source file "registry/ouro/components/ouro/dialog/dialog-parts.tsx" from ourostack/ouro-ui#${tag}. The file is not in that release.`,
  });
  assert.notEqual(result.status, 0);
  assert.equal(log.filter((line) => line.includes(" add ")).length, 1, "a missing file fails at once");
  assert.ok(!log.some((line) => line.startsWith("sleep ")), "and waits for no retry");
});

test("install-github runs its add with the raw fetch retry preloaded into shadcn's process", () => {
  const { result, log } = runGithubInstall(`echo "npx $* [$NODE_OPTIONS]" >> "$CALLS"`);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const add = log.filter((line) => line.includes(" add "));
  assert.equal(add.length, 1);
  assert.ok(add[0].endsWith(` [--import=${join(root, "scripts/raw-fetch-retry-preload.mjs")}]`), add[0]);
});

test("Form answer proof uses a supported Ubuntu image for browser dependencies", () => {
  const proof = readFileSync(join(dir, "form-answer-proof.yml"), "utf8");
  assert.match(proof, / {2}form-answer:\n {4}runs-on: ubuntu-24\.04\n/);
  assert.match(proof, /uses: \.\/\.github\/actions\/playwright-browsers/);
});

test("Form answer proof propagates a failing test command through both logged pipelines", () => {
  const proof = readFileSync(join(dir, "form-answer-proof.yml"), "utf8");
  const browser = proof.match(/- name: Shipped Form, constructor and Link regressions with focused coverage\n(?:\s+if: [^\n]+\n)?\s+run: \|\n([\s\S]+?)\n\s+- if: always\(\)/)?.[1];
  const node = proof.match(/run: (pnpm exec vitest run --config test\/form-answer\.config\.ts[^\n]*)/)?.[1];
  assert.ok(browser && node, "The proof must execute both regression commands.");
  // GitHub's implicit shell is bash -e; explicit shell: bash additionally sets pipefail.
  const strict = /^defaults:\n {2}run:\n {4}shell: bash$/m.test(proof);
  for (const script of [node, browser]) {
    const controlled = `pnpm() { return 17; }\n${script.replace(/tee \.tmp\/adopt-a-form-value\/[\w-]+\.log/g, "tee /dev/null")}`;
    const control = spawnSync("bash", ["-e", "-c", controlled], { encoding: "utf8", env: sandboxEnv() });
    assert.equal(control.status, 0, "The former implicit-shell pipeline conceals the test failure.");
    const args = strict ? ["--noprofile", "--norc", "-e", "-o", "pipefail"] : ["-e"];
    const actual = spawnSync("bash", [...args, "-c", controlled], { encoding: "utf8", env: sandboxEnv() });
    assert.equal(actual.status, 17, "A failed regression/coverage command must fail the proof job, not only tee.");
  }
});

test("Form answer proof skips its fixture, browsers and tests only on a pull request whose change cannot reach it", () => {
  const proof = unguarded(readFileSync(join(dir, "form-answer-proof.yml"), "utf8"));
  assert.match(proof, /^on:\n {2}pull_request:\n {2}merge_group:\n {2}push:\n {4}branches: \[main\]\n {2}workflow_dispatch:\n/m);
  // HEAD^1 is the pull request's base in its merge commit.
  assert.match(proof, /^ {6}- uses: actions\/checkout@\S+ # v[\d.]+\n {8}with:\n {10}persist-credentials: false\n {10}fetch-depth: 2$/m);
  const steps = proof.slice(proof.indexOf("    steps:")).split(/\n {6}- /).slice(1);
  const at = steps.findIndex((step) => /^id: impact$/m.test(step));
  assert.ok(at > 0, "the impact step");
  const impact = steps[at];
  assert.match(impact, /if \[ "\$EVENT" = pull_request \] \|\| \[ "\$EVENT" = merge_group \] \|\| \[ "\$EVENT" = push \]; then\n\s+node scripts\/form-answer-impact\.mjs HEAD\^1 HEAD \|\| echo "run=true" >> "\$GITHUB_OUTPUT"\n\s+else\n\s+echo "The proof runs: \$EVENT\."\n\s+echo "run=true" >> "\$GITHUB_OUTPUT"\n\s+fi/);
  for (const step of steps.slice(0, at)) assert.doesNotMatch(step, /vitest|npm ci|playwright/, step);
  const after = steps.slice(at + 1);
  assert.ok(after.length >= 5);
  for (const step of after) assert.match(step, /^(?:- )?(?:if: |\s+if: )(?:always\(\) && )?steps\.impact\.outputs\.run == 'true'$/m, step);
});

test("Form answer fixture uses the public npm registry, not a machine-specific mirror", () => {
  const fixture = join(root, "test/form-answer-fixture");
  const manifest = JSON.parse(readFileSync(join(fixture, "package.json"), "utf8"));
  const lock = JSON.parse(readFileSync(join(fixture, "package-lock.json"), "utf8"));
  assert.deepEqual(lock.packages[""].dependencies, manifest.dependencies);
  const packages = Object.entries(lock.packages).filter(([, entry]) => entry.resolved);
  assert.ok(packages.length > 0);
  for (const [name, entry] of packages) {
    const url = new URL(entry.resolved);
    assert.equal(url.origin, "https://registry.npmjs.org", name);
    assert.equal(url.username + url.password + url.search + url.hash, "", name);
    assert.ok(entry.integrity, `${name} must retain its locked checksum`);
  }
  const proof = readFileSync(join(dir, "form-answer-proof.yml"), "utf8");
  assert.match(proof, /npm ci --prefix \.tmp\/adopt-a-form-value[^\n]*--registry=https:\/\/registry\.npmjs\.org(?:\s|$)/);
});

test("Dependabot proposes new action pins weekly", () => {
  const config = readFileSync(join(root, ".github/dependabot.yml"), "utf8");
  assert.match(config, /package-ecosystem: github-actions\n\s+directory: \/\n\s+schedule:\n\s+interval: weekly/);
});

const scheduled = readFileSync(join(dir, "scheduled-install.yml"), "utf8");
/** One job's block of a workflow's text, from its `  name:` line to the next job. */
const jobIn = (text, name, file = "workflow") => {
  const start = text.indexOf(`\n  ${name}:\n`);
  assert.notEqual(start, -1, `${file} has no ${name} job`);
  const next = text.slice(start + 1).search(/\n {2}[\w-]+:\n/);
  return text.slice(start, next === -1 ? undefined : start + 1 + next);
};
const job = (name) => jobIn(scheduled, name, "scheduled-install.yml");


test("Scheduled install installs GitHub's newest release and checks the site names it", () => {
  const latest = job("latest");
  assert.match(workflow("scheduled-install.yml"), /gh api "repos\/\${{ github\.repository }}\/releases\/latest" --jq \.tag_name/);
  assert.match(latest, /node scripts\/published-release\.mjs "\${{ needs\.refs\.outputs\.tag }}" --wait 900/);
});

test("Scheduled install reports any failure in one issue, with issues: write on that job only", () => {
  const report = job("report");
  assert.match(report, /needs: \[refs, latest, install, install-latest\]\n\s+if: failure\(\)/);
  assert.match(report, /permissions:\n\s+contents: read\n\s+issues: write/);
  assert.match(report, /run: scripts\/scheduled-failure\.sh /);
  assert.match(scheduled, /^permissions:\n {2}contents: read\njobs:/m);
});

const evidenceStep = "Record failed app dependencies";

test("Scheduled install records only failures of the five full installs, never setup or skipped steps", () => {
  const enabled = [];
  for (const name of ["install", "install-latest"]) {
    const block = job(name);
    const evidence = stepBlock(block, evidenceStep);
    assert.match(block, /- id: checkout\n +uses: actions\/checkout@/);
    assert.match(evidence, /APP_COMMIT: \$\{\{ steps\.checkout\.outputs\.commit \}\}/);
    assert.doesNotMatch(block, /continue-on-error:|upload-artifact/);
    const install = block.split(/\n(?= {6}- )/).find((step) => step.includes("id: fixture"));
    assert.ok(install?.includes(`"$RUNNER_TEMP/${name === "install" ? "app" : "latest"}" "$(git rev-parse HEAD)"`));
    if (name === "install") assert.match(install, /if: steps\.has\.outputs\.variant == 'true'/);
    assert.match(evidence, name === "install" ? /run: &app-evidence \|/ : /run: \*app-evidence/);
    const condition = evidence.match(/^ +if: (.+)$/m)[1];
    const label = evidence.match(/^ +CELL: (.+)$/m)[1];
    for (const ref of ["main", "v1.0.0"]) {
      for (const variant of ["shadcn", "ouro", "namespace", "next"]) {
        if (name === "install-latest" && (ref !== "main" || variant !== "shadcn")) continue;
        const matrix = { ref, variant, preset: variant === "shadcn" ? "vega" : "" };
        // A failed setup and an unsupported variant both skip the fixture, but only the first makes failure() true.
        for (const [outcome, failed] of [["failure", true], ["success", false], ["skipped", true], ["skipped", false], ["cancelled", false]]) {
          const result = runInNewContext(condition, { failure: () => failed, steps: { fixture: { outcome } }, matrix });
          if (!result) continue;
          assert.equal(outcome, "failure");
          enabled.push(label.replace(/\$\{\{ (.*?) \}\}/g, (_, expression) => runInNewContext(expression, { matrix })));
        }
      }
    }
  }
  assert.deepEqual(enabled, ["main-shadcn-vega", "main-ouro-nova", "tag-shadcn-vega", "tag-ouro-nova", "install-latest"]);
  for (const name of ["refs", "latest", "report"]) assert.ok(!job(name).includes("app-evidence"));
});

function failedApp(cell, nested = false) {
  const temp = realpathSync(scratchDir("ouro-failed-app-"));
  const app = join(temp, cell === "install-latest" ? "latest" : "app");
  const versions = { "@base-ui/react": "1.10.0", "@base-ui/utils": "0.6.0", react: "19.3.1", "react-dom": "19.3.1", vite: "8.4.4", vitest: "5.0.3", playwright: "1.65.0" };
  const packages = {};
  const add = (path, name, version) => {
    mkdirSync(join(app, path), { recursive: true });
    writeFileSync(join(app, path, "package.json"), JSON.stringify({ name, version }));
    packages[path] = { version, resolved: "private-input-must-not-appear" };
  };
  for (const [name, version] of Object.entries(versions)) add(`node_modules/${name}`, name, version);
  if (nested) {
    add("node_modules/@base-ui/utils", "@base-ui/utils", "0.5.0");
    add("node_modules/@base-ui/react/node_modules/@base-ui/utils", "@base-ui/utils", "0.6.0");
  }
  const lock = `${JSON.stringify({ lockfileVersion: 3, packages }, null, 2)}\n`;
  writeFileSync(join(app, "package-lock.json"), lock);
  const commit = "a".repeat(40);
  const run = (extra = {}) => {
    const script = stepScript(job("install").replace("run: &app-evidence |", "run: |"), evidenceStep);
    const env = sandboxEnv({ RUNNER_TEMP: temp, CELL: cell, APP_COMMIT: commit, GITHUB_SHA: "b".repeat(40), ...extra });
    const result = spawnSync("bash", ["-e", "-c", script], { cwd: temp, encoding: "utf8", env });
    assert.equal(result.stderr, "");
    assert.match(result.stdout, /^[^\r\n]{1,512}\n$/);
    return { status: result.status, line: JSON.parse(result.stdout) };
  };
  return { app, run, expected: { event: "install-dependencies", cell, commit, status: "complete", lockSha256: createHash("sha256").update(lock).digest("hex"), versions } };
}

test("Scheduled install reads the app and latest locks as bytes and resolves utils from Base UI", () => {
  for (const cell of ["tag-shadcn-vega", "install-latest"]) {
    const { run, expected } = failedApp(cell, cell === "tag-shadcn-vega");
    assert.deepEqual(run(), { status: 0, line: expected });
  }
});

test("Scheduled install rejects missing, unsafe and inconsistent evidence without logging inputs", () => {
  const { app, run } = failedApp("main-ouro-nova", true);
  const reject = (reason, env) => {
    const { status, line } = run(env);
    assert.equal(status, 1);
    assert.equal(line.status, "incomplete");
    assert.equal(line.reason, reason);
    assert.doesNotMatch(JSON.stringify(line), /private|secret|\/tmp|node_modules|versions/);
  };
  reject("cell", { CELL: "private" });
  reject("commit", { APP_COMMIT: "secret" });
  const lock = join(app, "package-lock.json");
  const data = JSON.parse(readFileSync(lock, "utf8"));
  const missing = { ...data, packages: { ...data.packages } };
  delete missing.packages["node_modules/@base-ui/react/node_modules/@base-ui/utils"];
  writeFileSync(lock, JSON.stringify(missing));
  reject("@base-ui/utils");
  writeFileSync(lock, JSON.stringify(data));
  const manifest = join(app, "node_modules/react/package.json");
  writeFileSync(manifest, JSON.stringify({ name: "react", version: "19.3.0" }));
  reject("react");
  for (const version of ["19.3.1-private\n::error::secret", "1".repeat(600) + ".0.0", ["19.3.1"]]) {
    writeFileSync(manifest, JSON.stringify({ name: "react", version }));
    data.packages["node_modules/react"].version = version;
    writeFileSync(lock, JSON.stringify(data));
    reject("react");
  }
  rmSync(manifest);
  reject("react");
  writeFileSync(lock, "{private");
  reject("lock");
  rmSync(lock);
  reject("lock");
  const other = join(app, "private.json");
  writeFileSync(other, JSON.stringify(data));
  symlinkSync(other, lock);
  reject("lock");
});

test("Required checks compares the file with main's live rules hourly, on a change to it, and by hand, and reports only a drift, in one issue, at most daily", () => {
  const text = workflow("required-checks.yml");
  assert.match(text, /^ {2}schedule:\n {4}- cron: "\d+ \* \* \* \*"$/m);
  assert.match(text, /^ {2}workflow_dispatch:$/m);
  for (const event of ["push", "pull_request"]) {
    const block = text.split(new RegExp(`^ {2}${event}:\n`, "m"))[1].split(/\n {2}\S/)[0];
    for (const path of [".github/required-checks.json", "scripts/required-checks.mjs", ".github/workflows/required-checks.yml"]) assert.ok(block.includes(`- ${path}`), `${event} ${path}`);
  }
  assert.match(text, /^permissions:\n {2}contents: read\n(#.*\n)*concurrency:\n/m);
  assert.match(text, /^ {8}id: compare\n {8}env:\n {10}GH_TOKEN: \$\{\{ github\.token \}\}\n {8}run: node scripts\/required-checks\.mjs$/m);
  assert.match(text, /^ {4}outputs:\n {6}drift: \$\{\{ steps\.compare\.outputs\.drift \}\}$/m);
  const report = text.slice(text.indexOf("\n  report:\n"));
  // An API error is no drift: the report waits on the drift output, not on any failure.
  assert.match(report, /needs: \[compare\]\n\s+if: always\(\) && needs\.compare\.outputs\.drift == 'true' && github\.event_name != 'pull_request'/);
  assert.match(report, /QUIET_HOURS: 24/);
  assert.match(report, /permissions:\n\s+contents: read\n\s+issues: write/);
  assert.match(report, /run: scripts\/scheduled-failure\.sh "[^"]+" "Required checks drifted" /);
});

test("pages-clear.sh cancels only in-progress Pages deployments by default, never settled failed or empty-status SHAs, and re-cancels already-cancelled ones only with --retry-cancelled (#2447, #6144)", () => {
  const bin = scratchDir("ouro-gh-");
  const log = join(bin, "calls.log");
  const cancelled = join(bin, "cancelled");
  // A stand-in gh: this run's deployment (cur), one GitHub still holds (old) until cancelled, one that failed transiently
  // (failed), one already cancelled (gone), one expired with an empty status (blank), one with null status (nil), and one
  // that succeeded (done).
  writeFileSync(
    join(bin, "gh"),
    `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> "${log}"\n[ -z "$BROKEN" ] || exit 1\ncase "$*" in\n  *"deployments?environment=github-pages"*) printf 'cur\\nold\\nold\\nfailed\\ngone\\nblank\\nnil\\ndone\\n' ;;\n  *"pages/deployments/gone/cancel"*) ;;\n  *"pages/deployments/gone --jq .status") echo deployment_cancelled ;;\n  *"pages/deployments/failed --jq .status") echo deployment_failed ;;\n  *"pages/deployments/blank --jq .status") echo "" ;;\n  *"pages/deployments/nil --jq .status") echo null ;;\n  *"pages/deployments/old/cancel"*) touch "${cancelled}" ;;\n  *"pages/deployments/old --jq .status") [ -e "${cancelled}" ] && echo deployment_cancelled || echo updating_pages ;;\n  *"pages/deployments/done --jq .status") echo succeed ;;\n  *) exit 99 ;;\nesac\n`,
  );
  chmodSync(join(bin, "gh"), 0o755);
  const run = (args = ["cur"], env = {}) => spawnSync("bash", [join(root, "scripts/pages-clear.sh"), ...args], { encoding: "utf8", env: sandboxEnv({ GH_REPO: "o/r", GH_TOKEN: "t", PAGES_CLEAR_SLEEP: "0", ...env }, [bin]) });
  const cleared = run();
  assert.equal(cleared.status, 0, cleared.stderr);
  assert.match(cleared.stdout, /The Pages deployment of old is updating_pages: cancelling it/);
  assert.match(cleared.stdout, /The Pages deployment of old is now deployment_cancelled\./);
  const calls = readFileSync(log, "utf8").trim().split("\n");
  // Default pre-deploy mode cancels ONLY the in-progress deployment (old): never failed, gone, blank, nil, done or cur.
  assert.deepEqual(calls.filter((call) => call.includes("/cancel")), ["api -X POST repos/o/r/pages/deployments/old/cancel"]);
  assert.ok(!calls.some((call) => call.includes("pages/deployments/cur")), "this run's own deployment is never read or cancelled");
  // --retry-cancelled mode (pages.yml's failure retry) also re-cancels already-cancelled SHAs (old now reads cancelled too, plus gone),
  // while STILL never cancelling settled failed or empty-status SHAs.
  writeFileSync(log, "");
  const retried = run(["--retry-cancelled", "cur"]);
  assert.equal(retried.status, 0, retried.stderr);
  const retryCalls = readFileSync(log, "utf8").trim().split("\n");
  assert.deepEqual(retryCalls.filter((call) => call.includes("/cancel")), [
    "api -X POST repos/o/r/pages/deployments/old/cancel",
    "api -X POST repos/o/r/pages/deployments/gone/cancel",
  ]);
  // A gh that answers nothing leaves the deploy to fail as before, without failing the job here.
  const broken = run(["cur"], { BROKEN: "1" });
  assert.equal(broken.status, 0, broken.stderr);
  assert.equal(broken.stdout, "");
});

test("pages-clear.sh bounds every gh call, so one that hangs returns within its own bound instead of blocking the job for hours (#3375)", () => {
  const bin = scratchDir("ouro-gh-hang-");
  // A gh that never answers the deployments listing, as happened when GitHub's own retry for a rate limit hung for
  // nearly two hours with no timeout on the call (#3375).
  writeFileSync(join(bin, "gh"), `#!/usr/bin/env bash\ncase "$*" in\n  *"deployments?environment=github-pages"*) sleep 600 ;;\n  *) exit 99 ;;\nesac\n`);
  chmodSync(join(bin, "gh"), 0o755);
  const before = Date.now();
  const cleared = spawnSync("bash", [join(root, "scripts/pages-clear.sh"), "cur"], {
    encoding: "utf8",
    env: sandboxEnv({ GH_REPO: "o/r", GH_TOKEN: "t", PAGES_CLEAR_SLEEP: "0", PAGES_CLEAR_GH_TIMEOUT: "1" }, [bin]),
  });
  assert.equal(cleared.status, 0, cleared.stderr);
  assert.ok(Date.now() - before < 30_000, "returned well within its own one-second-per-call bound, not after the hang");
});

test("pages-clear.sh skips a deployments listing that is not a clean sha list, instead of splitting it into words and treating each as a sha (#3375)", () => {
  const bin = scratchDir("ouro-gh-garbage-");
  const log = join(bin, "calls.log");
  // The error body a secondary rate limit actually leaked onto stdout in place of the sha list (#3375), word-split by
  // the old `for sha in $(...)`, into dozens of fake shas it then polled and tried to cancel one by one.
  writeFileSync(
    join(bin, "gh"),
    `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> "${log}"\ncase "$*" in\n  *"deployments?environment=github-pages"*) echo "You have exceeded a secondary rate limit" ;;\n  *) exit 99 ;;\nesac\n`,
  );
  chmodSync(join(bin, "gh"), 0o755);
  const cleared = spawnSync("bash", [join(root, "scripts/pages-clear.sh"), "cur"], { encoding: "utf8", env: sandboxEnv({ GH_REPO: "o/r", GH_TOKEN: "t", PAGES_CLEAR_SLEEP: "0" }, [bin]) });
  assert.equal(cleared.status, 0, cleared.stderr);
  assert.equal(cleared.stdout, "");
  // Only the one listing call: no per-word follow-up call for "you", "have", "exceeded" and so on.
  assert.deepEqual(readFileSync(log, "utf8").trim().split("\n"), ["api repos/o/r/deployments?environment=github-pages&per_page=5 --jq .[].sha"]);
});

test("every job in pages.yml has timeout-minutes, so a hung step frees the pages concurrency group instead of blocking every later run (#3375)", () => {
  const pages = workflow("pages.yml");
  const jobs = pages.split(/^jobs:\n/m)[1].split(/\n(?= {2}[\w-]+:\n)/);
  assert.equal(jobs.length, 1, "tip check, build and deploy share one job so Pages queues for a single runner (#6064)");
  for (const job of jobs) {
    const id = job.match(/^ {2}([\w-]+):/)[1];
    assert.match(job, /^ {4}timeout-minutes: \d+$/m, `${id} has no timeout-minutes, so a hung step could block the pages concurrency group for the default six hours`);
  }
});

test("Pages clears a deployment still in progress before it deploys, and deploys once more after clearing again when GitHub refuses it (#2447)", () => {
  const deploy = workflow("pages.yml").split("\n  deploy:\n")[1];
  const steps = deploy.slice(deploy.indexOf("    steps:"));
  assert.match(deploy, /^ {6}url: \$\{\{ steps\.again\.outputs\.page_url \|\| steps\.deployment\.outputs\.page_url \}\}$/m);
  const upload = steps.indexOf("uses: actions/upload-pages-artifact@");
  const clear = steps.indexOf('run: scripts/pages-clear.sh "$GITHUB_SHA"');
  const first = steps.indexOf("- id: deployment\n        if: steps.tip.outputs.current == 'true'\n        continue-on-error: true\n        uses: actions/deploy-pages@");
  const again = steps.indexOf("- id: again\n        if: steps.deployment.outcome == 'failure'\n        uses: actions/deploy-pages@");
  assert.ok(upload > 0 && clear > upload && first > clear && again > first, "upload, clear, deploy, then deploy again only after a refusal");
  assert.match(steps, /- if: steps\.deployment\.outcome == 'failure'\n {8}env:\n {10}GH_TOKEN: \$\{\{ github\.token \}\}\n {10}GH_REPO: \$\{\{ github\.repository \}\}\n {8}run: \|[\s\S]*?self_status=[\s\S]*?deployment_cancelled[\s\S]*?scripts\/pages-clear\.sh --retry-cancelled "\$GITHUB_SHA"\n/);
});

test("Release's pages job timeout leaves headroom over a queued Pages deploy and the 15-minute live namespace wait (#6064)", () => {
  const pagesJob = workflow("release.yml").split(/^ {2}pages:\n/m)[1].split(/^ {2}finish:\n/m)[0];
  const timeout = Number(pagesJob.match(/^ {4}timeout-minutes: (\d+)$/m)?.[1]);
  assert.ok(timeout >= 45 && timeout <= 60, `release.yml pages timeout-minutes is ${timeout}`);
});

test("scheduled-failure.sh comments with the text it is given, and says \"Failed again\" by default", () => {
  const bin = scratchDir("ouro-gh-");
  const log = join(bin, "calls.log");
  writeFileSync(join(bin, "gh"), `#!/usr/bin/env bash\necho "$*" >> "${log}"\nif [ "$1 $2" = "issue list" ]; then printf '%s' 7; fi\n`);
  chmodSync(join(bin, "gh"), 0o755);
  const run = (...args) => spawnSync("bash", [join(root, "scripts/scheduled-failure.sh"), "https://github.com/o/r/actions/runs/5", ...args], { encoding: "utf8", env: sandboxEnv({}, [bin]) });
  assert.equal(run("Release waiting", "Waited too long").status, 0);
  assert.equal(run("Release waiting", "Waited too long", "Still waiting: 90 minutes").status, 0);
  const calls = readFileSync(log, "utf8").trim().split("\n").filter((call) => call.startsWith("issue comment "));
  assert.deepEqual(calls, ["issue comment 7 --body Failed again: https://github.com/o/r/actions/runs/5", "issue comment 7 --body Still waiting: 90 minutes"]);
});

test("scheduled-failure.sh opens the issue once, then comments on it", () => {
  const bin = scratchDir("ouro-gh-");
  const log = join(bin, "calls.log");
  // A stand-in gh: logs its arguments, and answers `issue list` with $OPEN and `issue view` with $LAST (the jq results).
  writeFileSync(join(bin, "gh"), `#!/usr/bin/env bash\nall="$*"\nprintf '%s\\n' "\${all//$'\\n'/ }" >> "${log}"\nif [ "$1 $2" = "issue list" ]; then printf '%s' "$OPEN"; fi\nif [ "$1 $2" = "issue view" ]; then printf '%s' "$LAST"; fi\n`);
  chmodSync(join(bin, "gh"), 0o755);
  const run = (open) =>
    spawnSync("bash", [join(root, "scripts/scheduled-failure.sh"), "https://github.com/o/r/actions/runs/1"], {
      encoding: "utf8",
      env: sandboxEnv({ OPEN: open }, [bin]),
    });
  assert.equal(run("").status, 0);
  assert.equal(run("42").status, 0);
  // Another workflow names its own issue and says what failed.
  assert.equal(spawnSync("bash", [join(root, "scripts/scheduled-failure.sh"), "https://github.com/o/r/actions/runs/2", "Required checks drifted", "The required checks drifted from main's rules"], { encoding: "utf8", env: sandboxEnv({ OPEN: "" }, [bin]) }).status, 0);
  // With QUIET_HOURS, an issue commented on (or opened) within that many hours gets no comment.
  const quiet = (last) => spawnSync("bash", [join(root, "scripts/scheduled-failure.sh"), "https://github.com/o/r/actions/runs/3", "Required checks drifted", "Drifted"], { encoding: "utf8", env: sandboxEnv({ OPEN: "7", LAST: String(last), QUIET_HOURS: "24" }, [bin]) });
  const now = Math.floor(Date.now() / 1000);
  assert.equal(quiet(now - 3600).status, 0);
  assert.equal(quiet(now - 25 * 3600).status, 0);
  const calls = readFileSync(log, "utf8").trim().split("\n").filter((call) => !call.startsWith("api "));
  assert.match(calls[6], /^issue list /);
  assert.match(calls[7], /^issue view 7 --json createdAt,comments --jq /);
  assert.match(calls[8], /^issue list /);
  assert.match(calls[9], /^issue view 7 /);
  assert.equal(calls[10], "issue comment 7 --body Failed again: https://github.com/o/r/actions/runs/3");
  assert.equal(calls.length, 11);
  assert.match(calls[0], /^issue list --state open --search in:title "Scheduled install failed"/);
  assert.match(calls[1], /^issue create --title Scheduled install failed --body The weekly install of main and the newest release failed: https:\/\/github\.com\/o\/r\/actions\/runs\/1/);
  assert.match(calls[2], /^issue list /);
  assert.equal(calls[3], "issue comment 42 --body Failed again: https://github.com/o/r/actions/runs/1");
  assert.match(calls[4], /^issue list --state open --search in:title "Required checks drifted"/);
  assert.match(calls[5], /^issue create --title Required checks drifted --body The required checks drifted from main's rules: https:\/\/github\.com\/o\/r\/actions\/runs\/2/);
});

test("scheduled-failure.sh closes an issue near GitHub's comment cap, or one that refuses a comment, and opens a fresh one that names it (#3032)", () => {
  const bin = scratchDir("ouro-gh-");
  const log = join(bin, "calls.log");
  writeFileSync(
    join(bin, "gh"),
    `#!/usr/bin/env bash\nall="$*"\nprintf '%s\\n' "\${all//$'\\n'/ }" >> "${log}"\ncase "$1 $2" in\n  "issue list") printf 7 ;;\n  "issue create") echo https://github.com/o/r/issues/8 ;;\n  "issue comment") [ -z "$REFUSE" ] || { echo "Commenting is disabled on issues with more than 2500 comments" >&2; exit 1; } ;;\nesac\nif [ "$1" = api ]; then printf '%s' "$COUNT"; fi\n`,
  );
  chmodSync(join(bin, "gh"), 0o755);
  const run = (env) => {
    writeFileSync(log, "");
    const result = spawnSync("bash", [join(root, "scripts/scheduled-failure.sh"), "https://github.com/o/r/actions/runs/9", "Headroom breaches on main", "Over", "Still over"], { encoding: "utf8", env: sandboxEnv({ GH_REPO: "o/r", ...env }, [bin]) });
    assert.equal(result.status, 0, result.stderr);
    return readFileSync(log, "utf8").trim().split("\n").filter((call) => !call.startsWith("issue list") && !call.startsWith("issue view"));
  };
  const under = run({ COUNT: "100" });
  assert.deepEqual(under, ["api repos/o/r/issues/7 --jq .comments", "issue comment 7 --body Still over"]);
  const near = run({ COUNT: "2400" });
  assert.match(near[1], /^issue create --title Headroom breaches on main --body Over: .*Continues #7/);
  assert.equal(near[2], "issue close 7 --comment Closed so comments keep working: continued in https://github.com/o/r/issues/8");
  assert.equal(near.length, 3);
  const refused = run({ COUNT: "5", REFUSE: "1" });
  assert.deepEqual(refused.map((call) => call.split(" ").slice(0, 2).join(" ")), ["api repos/o/r/issues/7", "issue comment", "issue create", "issue close"]);
  const capped = run({ COUNT: "50", COMMENT_CAP: "40" });
  assert.match(capped[1], /^issue create /);
});

test("scheduled-failure.sh keeps its quiet hours for a list it already reported, and reports a new line at once", () => {
  const bin = scratchDir("ouro-gh-");
  const log = join(bin, "calls.log");
  const now = Math.floor(Date.now() / 1000);
  writeFileSync(
    join(bin, "gh"),
    `#!/usr/bin/env bash\nall="$*"\nprintf '%s\\n' "\${all//$'\\n'/ }" >> "${log}"\ncase "$*" in\n  "issue list"*) printf 7 ;;\n  *"createdAt,comments"*) printf '%s' ${now - 3600} ;;\n  *"body,comments"*) printf '%s' "- a.spec.ts\\n- b.spec.ts" ;;\nesac\n`,
  );
  chmodSync(join(bin, "gh"), 0o755);
  const run = (list) => {
    writeFileSync(log, "");
    spawnSync("bash", [join(root, "scripts/scheduled-failure.sh"), "https://github.com/o/r/actions/runs/9", "Headroom breaches on main", "Over"], { encoding: "utf8", env: sandboxEnv({ GH_REPO: "o/r", QUIET_HOURS: "24", QUIET_UNLESS_NEW: list }, [bin]) });
    return readFileSync(log, "utf8").includes("issue comment 7");
  };
  assert.equal(run("- a.spec.ts\n- b.spec.ts"), false);
  assert.equal(run("- a.spec.ts\n- c.spec.ts"), true);
});

test("the headroom report keeps quiet for 24 hours on a list the issue already has, so CI runs do not each add a comment (#3032)", () => {
  const text = workflow("headroom-report.yml");
  assert.match(text, /QUIET_HOURS: 24\n\s+QUIET_UNLESS_NEW: \$\{\{ steps\.breaches\.outputs\.list \}\}/);
});

// v0.7.0 was out for two hours while the site's llms.txt and main's README still gave install
// commands for v0.6.0: main named the old release until a person merged the "Prepare main"
// pull request, and Pages then skipped three deploys in a row because main kept moving.

const workflow = (file) => workflows.find((entry) => entry.file === file).text;

test("flow-review builds and serves the site it reviews, and no flow opens the live one", () => {
  const { env, steps } = parse(workflow("flow-review.yml")).jobs.review;
  const target = steps.find((step) => step.id === "target");
  const review = steps.find((step) => step.uses?.startsWith("ourostack/flow-review@"));

  assert.equal(env.BUILD, "${{ (inputs.ref || 'main') == 'main' && '.' || 'release' }}");
  assert.equal(target["working-directory"], "${{ env.BUILD }}");
  assert.equal(target.if, undefined, "it builds main as well as a release");
  assert.deepEqual([...target.run.matchAll(/url=(\S+)"/g)].map(([, url]) => url), ["http://127.0.0.1:4321/"]);
  assert.equal(review.with.target, "${{ steps.target.outputs.url }}");

  const flows = readdirSync(join(root, "flows")).filter((file) => file.endsWith(".flow.json"));
  assert.ok(flows.length > 0);
  for (const file of flows) {
    const text = readFileSync(join(root, "flows", file), "utf8");
    assert.equal(JSON.parse(text).app.target, "http://127.0.0.1:4321/", file);
    assert.doesNotMatch(text, /ui\.ouroboros\.bot/, file);
  }
});

const probe = workflow("skeleton-frames.yml");
const probeOn = probe.split(/^on:\n/m)[1].split(/\n(?=\S)/)[0];

test("the WKWebView sweep's corners step reports gaps without failing on them and fails on any error, so a crash cannot leave the run green", () => {
  const feel = workflow("feel.yml");
  assert.doesNotMatch(feel, /continue-on-error|\|\| true/);
  assert.match(feel, /node feel\/corners\.mts --engine wkwebview --report-only /);
});

test("Feel corners gates a pull request by impact, reports in the merge queue without measuring again, and on a push to main a failure opens or comments on one issue", () => {
  const corners = workflow("feel-corners.yml");
  const on = corners.split(/^on:\n/m)[1].split(/\n(?=\S)/)[0];
  assert.deepEqual([...on.matchAll(/^ {2}(\w+):/gm)].map((match) => match[1]), ["pull_request", "merge_group", "push", "workflow_dispatch"]);
  assert.match(on, /^ {2}push:\n {4}branches: \[main\]$/m);
  assert.doesNotMatch(corners, /continue-on-error/);
  assert.match(corners, /^ {4}name: Feel corners plan\n {4}if: github\.event_name != 'merge_group'$/m);
  assert.match(corners, /^ {4}if: github\.event_name != 'merge_group' && needs\.plan\.outputs\.run == 'true'$/m);
  const script = corners.split(/^ {6}- name: Every scale passed, or the plan skipped them\n/m)[1].split(/^ {8}run: \|\n/m)[1].split(/\n(?! {10})/)[0].replace(/^ {10}/gm, "");
  const gate = (event) => spawnSync("bash", ["-e", "-c", script], { encoding: "utf8", env: { ...process.env, EVENT: event, RUN: "", PLAN: "skipped", CORNERS: "skipped" } }).status;
  assert.equal(gate("merge_group"), 0);
  assert.equal(gate("pull_request"), 1);
  assert.match(corners, /- if: github\.event_name != 'workflow_dispatch'\n {8}uses: actions\/checkout/);
  const report = corners.split(/^ {2}report:\n/m)[1];
  assert.match(report, /^ {4}if: failure\(\) && github\.event_name == 'push'$/m);
  assert.match(report, /scripts\/scheduled-failure\.sh .* "Feel corners failed on main"/);
});

test("the install test's parallel add parts always overwrite, so a part that finds a file another wrote still maps its tests' imports (#4762)", () => {
  const script = readFileSync("scripts/install-test.sh", "utf8");
  const add = script.split("\n").filter((line) => line.includes('"${part_items[@]}"'));
  assert.equal(add.length, 1);
  assert.match(add[0], /add --yes --overwrite "\$\{part_items\[@\]\}"/);
});

test("the route profile probe runs by hand only, in WebKit, and no CI shard runs it", () => {
  const profile = workflow("route-profile.yml");
  const on = profile.split(/^on:\n/m)[1].split(/\n(?=\S)/)[0];
  assert.deepEqual([...on.matchAll(/^ {2}(\w+):/gm)].map((match) => match[1]), ["workflow_dispatch"]);
  assert.match(profile, /playwright test --config playwright\.route-profile\.config\.ts/);
  assert.doesNotMatch(workflow("ci.yml"), /route-profile/);
});

test("Story paint sweeps the stories in Chromium and WebKit on pull requests and daily, fails on a slice that failed or was stopped, and files a failed daily run in one issue", () => {
  const paint = workflow("story-paint.yml");
  const on = paint.split(/^on:\n/m)[1].split(/\n(?=\S)/)[0];
  assert.deepEqual([...on.matchAll(/^ {2}(\w+):/gm)].map((match) => match[1]), ["pull_request", "schedule", "workflow_dispatch"]);
  assert.match(on, /^ {4}- cron: "(?!0 )\d+ \d+ \* \* \*"$/m);
  const sweep = jobIn(paint, "paint", "story-paint.yml");
  assert.match(sweep, /^ {8}browser: \[chromium, webkit\]$/m);
  assert.match(sweep, /pnpm test:paint --project "paint-\$BROWSER"/);
  assert.doesNotMatch(paint, /continue-on-error/, "no step hides a failure, beyond a first install that is retried");
  const gate = jobIn(paint, "gate", "story-paint.yml").split(/^ {8}run: \|\n/m)[1].replace(/^ {10}/gm, "");
  const verdict = (RUN, PLAN, PAINT) => spawnSync("bash", ["-e", "-c", gate], { env: { ...process.env, RUN, PLAN, PAINT }, encoding: "utf8" }).status;
  assert.deepEqual([verdict("true", "success", "success"), verdict("false", "success", "skipped")], [0, 0]);
  for (const failed of [["true", "success", "failure"], ["true", "success", "cancelled"], ["true", "success", "skipped"], ["", "failure", "skipped"]]) assert.equal(verdict(...failed), 1, failed.join(" "));
  const report = jobIn(paint, "report", "story-paint.yml");
  assert.match(report, /^ {4}if: failure\(\) && github\.event_name == 'schedule'$/m);
  assert.match(report, /scripts\/scheduled-failure\.sh "[^"]+" "Story paint failed" /);
  assert.equal(paint.match(/issues: write/g).length, 1);
});

test("Time tests, which the shard check names for a test with no time, runs by hand, takes its files as data and keeps the times only of a run that passed", () => {
  const times = workflow("time-tests.yml");
  const on = times.split(/^on:\n/m)[1].split(/\n(?=\S)/)[0];
  assert.deepEqual([...on.matchAll(/^ {2}(\w+):/gm)].map((match) => match[1]), ["workflow_dispatch"]);
  assert.match(on, /^ {6}files:$/m);
  assert.match(times, /^ {10}FILES: \$\{\{ inputs\.files \}\}\n {8}run: node scripts\/shard\.mjs time "\$FILES"$/m);
  assert.equal(times.split("inputs.files").length, 2);
  assert.match(times, /if: steps\.time\.outcome == 'success'\n {8}uses: [^\n]+\n {8}with:\n {10}name: timings\n {10}path: \.tmp\/timings\/\n {10}include-hidden-files: true\n {10}if-no-files-found: error/);
  assert.match(howToTime(["test/new.test.tsx"]), /gh workflow run time-tests\.yml --ref <branch> -f files=.*gh run download <run id> -n timings /);
});

test("the skeleton frame probe runs daily and by hand, never on a pull request or a push", () => {
  assert.deepEqual([...probeOn.matchAll(/^ {2}(\w+):/gm)].map((match) => match[1]), ["schedule", "workflow_dispatch"]);
  const cron = /^ {4}- cron: "(\d+) (\d+) \* \* \*"$/m.exec(probeOn);
  assert.ok(cron, "a daily cron");
  // Off the hour, so the run does not queue with every other scheduled job at the same minute.
  assert.notEqual(cron[1], "0");
});

test("the skeleton frame probe runs one measurement at a time, in WebKit, and never beside itself", async () => {
  assert.match(probe, /^concurrency:\n {2}group: skeleton-frames\n {2}cancel-in-progress: false$/m);
  const frames = jobIn(probe, "frames", "skeleton-frames.yml");
  assert.match(frames, /^ {6}max-parallel: 1\n {6}matrix:\n {8}project: \[webkit\]$/m);
  assert.match(frames, /pnpm exec playwright test registry\/ouro\/e2e\/probes\/skeleton-frames\.spec\.ts --config playwright\.probes\.config\.ts --project "\$PROJECT"/);
  const config = (await import("../playwright.probes.config.ts")).default;
  assert.deepEqual(config.projects.map((project) => project.name), ["webkit"]);
});

test("the skeleton frame probe files a failed scheduled run in one issue, with issues: write on that job only", () => {
  const report = jobIn(probe, "report", "skeleton-frames.yml");
  assert.match(report, /needs: frames\n\s+if: failure\(\) && github\.event_name == 'schedule'\n/);
  assert.match(report, /permissions:\n\s+contents: read\n\s+issues: write/);
  assert.match(report, /run: scripts\/scheduled-failure\.sh "[^"]+" "Skeleton frames probe failed" /);
  assert.equal(probe.match(/issues: write/g)?.length, 1);
  assert.match(probe, /^permissions:\n {2}contents: read\n {2}packages: read\nconcurrency:/m);
});

test("CI's containers pull the ghcr.io mirror, which the mirror workflow copies from mcr.microsoft.com at the digest CI pins, before a pin's own run needs it", () => {
  const ci = workflow("ci.yml");
  const digests = new Set([...ci.matchAll(/^ {6}image: ghcr\.io\/ourostack\/ouro-ui-playwright@(sha256:[0-9a-f]{64}) # /gm)].map((match) => match[1]));
  assert.equal(digests.size, 1);
  assert.doesNotMatch(ci, /image: mcr\.microsoft\.com/);
  assert.match(ci, /^permissions:\n {2}contents: read\n {2}packages: read/m);
  for (const [id, job] of Object.entries(ciJobs())) {
    if (/^ {4}container:/m.test(job) && /^ {4}permissions:/m.test(job)) assert.match(job, /^ {6}packages: read/m, id);
  }
  const mirror = workflow("mirror-playwright-image.yml");
  assert.match(mirror, /grep -m1 -E '\^ \+image: ghcr\\\.io\/ourostack\/ouro-ui-playwright@sha256:' \.github\/workflows\/ci\.yml/);
  assert.match(mirror, /docker buildx imagetools create --tag "\$target:\$tag" "mcr\.microsoft\.com\/playwright@\$digest"/);
  assert.match(mirror, /^ {2}pull_request:\n {4}paths:\n {6}- \.github\/workflows\/ci\.yml$/m);
  assert.match(mirror, /\[ "\$got" = "\$digest" \]/);
});

test("every workflow's container pulls CI's ghcr.io mirror of the Playwright image, at CI's digest, with the login and permission that pull needs", () => {
  const pinned = workflow("ci.yml").match(/^ {6}image: (ghcr\.io\/ourostack\/ouro-ui-playwright@sha256:[0-9a-f]{64}) # /m)[1];
  const names = readdirSync(dir).filter((name) => name.endsWith(".yml") && /^ {6}image: /m.test(workflow(name)));
  assert.ok(names.length > 10);
  for (const name of names) {
    const text = workflow(name);
    if (name === "ci.yml") continue;
    assert.ok(text.includes(`image: ${pinned} #`), name);
    assert.doesNotMatch(text, /image: mcr\.microsoft\.com/, name);
    assert.match(text, /^permissions:\n {2}contents: read\n {2}packages: read/m, name);
    assert.match(text, /credentials:\n {8}username: \$\{\{ github\.actor \}\}\n {8}password: \$\{\{ github\.token \}\}/, name);
  }
});

test("the skeleton frame probe runs in the image the e2e shards run in, and CI pins that image", () => {
  // The same image by its digest and tag, from mcr.microsoft.com or CI's ghcr.io mirror of it.
  const image = (text) => text.match(/^ {6}image: (?:mcr\.microsoft\.com\/playwright|ghcr\.io\/ourostack\/ouro-ui-playwright)(@sha256:[0-9a-f]{64} # v[\w.-]+)$/m)?.[1];
  assert.ok(image(probe));
  assert.equal(image(probe), image(ciJobs()["e2e-shard"]));
});

test("CI's e2e shards never run the skeleton frame probe: the probes are no e2e spec, and the main config ignores them", async () => {
  const { e2eFiles } = await import("./shard.mjs");
  const files = e2eFiles();
  assert.ok(files.includes("registry/ouro/e2e/ouro/skeleton.spec.ts"));
  assert.deepEqual(files.filter((file) => file.includes("/probes/")), []);
  const main = (await import("../playwright.config.ts")).default;
  assert.ok(main.testIgnore.test("registry/ouro/e2e/probes/skeleton-frames.spec.ts"));
  assert.ok(main.testIgnore.test("/checkout/registry/ouro/e2e/probes/skeleton-frames.spec.ts"));
  const probes = (await import("../playwright.probes.config.ts")).default;
  assert.equal(probes.testDir, "registry/ouro/e2e/probes");
});

test("published-release verification validates its tag, reads protected main and runs the existing public proofs without write permission", () => {
  assert.ok(existsSync(join(dir, "verify-published.yml")), "A published release needs a read-only hosted verification entry.");
  const text = workflow("verify-published.yml");
  assert.match(text, /^ {2}workflow_dispatch:\n/m);
  assert.doesNotMatch(text, /^ {2}(push|pull_request|schedule):/m);
  assert.match(text, /^permissions:\n {2}contents: read\n/m);
  assert.doesNotMatch(text, /^\s+(contents|actions|pages|id-token|pull-requests): write$/m);
  assert.match(text, /ref: main\n\s+persist-credentials: false/);
  assert.match(text, /node scripts\/published-release\.mjs "\$TAG" --wait 900 --allow-superseded\n/);
  assert.match(text, /node scripts\/public-registry\.mjs verify-live "\$TAG" --wait 900 --allow-superseded\n/);
  const block = /- name: Validate the release tag\n[\s\S]*?run: \|\n((?: {10}[^\n]*\n)+)/.exec(text)?.[1];
  assert.ok(block, "The tag validator must run before repository setup.");
  const script = block.replace(/^ {10}/gm, "");
  for (const tag of ["v1.2.1", "v0.0.1", "v12.34.56"]) {
    const result = spawnSync("bash", ["-c", script], { encoding: "utf8", env: sandboxEnv({ TAG: tag }) });
    assert.equal(result.status, 0, `${tag}: ${result.stderr}${result.stdout}`);
  }
  for (const tag of ["", "main", "1.2.1", "v1.2.1-beta", "v1.2.1; false", "../v1.2.1"]) {
    const result = spawnSync("bash", ["-c", script], { encoding: "utf8", env: sandboxEnv({ TAG: tag }) });
    assert.equal(result.status, 1, tag);
    assert.match(result.stdout + result.stderr, /::error::/);
  }
});

test("published-release verification refuses unfinished main, drafts, prereleases and a missing release", () => {
  const text = workflow("verify-published.yml");
  const block = /- name: Check the published release and current main\n[\s\S]*?run: \|\n((?: {10}[^\n]*\n)+)/.exec(text)?.[1];
  assert.ok(block);
  const script = block.replace(/^ {10}/gm, "");
  const bin = scratchDir("ouro-verify-release-");
  writeFileSync(join(bin, "node"), '#!/usr/bin/env bash\nprintf "%s\\n" "$RECORDED_TAG"\n');
  writeFileSync(join(bin, "gh"), '#!/usr/bin/env bash\nif [ "${GH_EXIT:-0}" != 0 ]; then echo "release not found" >&2; exit "$GH_EXIT"; fi\ncase "$*" in *tagName*) printf "%s\\n" "$NEWEST_TAG" ;; *) printf "%s\\n" "$RELEASE_JSON" ;; esac\n');
  chmodSync(join(bin, "node"), 0o755);
  chmodSync(join(bin, "gh"), 0o755);
  const run = (extra = {}) => spawnSync("bash", ["-e", "-c", script], {
    encoding: "utf8",
    env: sandboxEnv({ TAG: "v1.2.1", RECORDED_TAG: "v1.2.1", NEWEST_TAG: "v1.2.1", RELEASE_JSON: '{"isDraft":false,"isPrerelease":false}', GH_EXIT: "0", ...extra }, [bin]),
  });
  assert.equal(run().status, 0);
  const unfinished = run({ RECORDED_TAG: "v1.2.0" });
  assert.equal(unfinished.status, 1);
  assert.match(unfinished.stdout, /::error::Main records v1\.2\.0\. Merge the pull request that points the docs at v1\.2\.1/);
  const superseded = [{ RECORDED_TAG: "v1.2.10", NEWEST_TAG: "v1.2.10" }, { RECORDED_TAG: "v1.2.0", NEWEST_TAG: "v1.2.10" }];
  for (const tags of superseded) assert.equal(run(tags).status, 0, `a newer release superseded the tag: ${JSON.stringify(tags)}`);
  assert.equal(run({ RECORDED_TAG: "v1.2.0", NEWEST_TAG: "v1.2.0" }).status, 1, "a newest release older than the tag supersedes nothing");
  for (const metadata of ['{"isDraft":true,"isPrerelease":false}', '{"isDraft":false,"isPrerelease":true}', "{}"]) {
    const result = run({ RELEASE_JSON: metadata });
    assert.equal(result.status, 1);
    assert.match(result.stdout, /must be a published stable release/);
  }
  const missing = run({ GH_EXIT: "1" });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /release not found/);
});

test("Pages deploys on every push to main from that commit, never after main's CI", () => {
  const pages = workflow("pages.yml");
  assert.match(pages, /\non:\n {2}push:\n {4}branches: \[main\]\n {2}workflow_dispatch:/);
  assert.doesNotMatch(pages, /workflow_run/);
  assert.match(pages, /ref: \$\{\{ startsWith\(github\.ref, 'refs\/tags\/'\) && 'main' \|\| github\.sha \}\}/);
  assert.match(pages, /\$tip" = "\$HEAD_SHA"/);
});

test("Pages names GitHub's newest release before it builds, whatever main's package.json says", () => {
  const pages = workflow("pages.yml");
  const name = pages.indexOf('gh api "repos/$REPO/releases/latest" --jq .tag_name');
  const set = pages.indexOf('node scripts/latest-release.mjs set "$newest"');
  assert.ok(name > 0 && set > name, "pages.yml asks GitHub for the newest release and sets it");
  assert.ok(pages.indexOf("pnpm run docs", set) > set, "then regenerates the docs that name it");
  assert.ok(pages.indexOf("pnpm site:build") > set, "before the site builds");
  assert.ok(pages.indexOf("scripts/namespace.sh _site/r") > set, "and before the namespace builds");
});

test("Pages builds the site, Storybook and the namespace side by side, and fails when any of them does", () => {
  const script = stepScript(workflow("pages.yml"), "Build the site, Storybook and the namespace together");
  assert.match(script, /pnpm build-storybook --output-dir _site\/storybook &/);
  assert.match(script, /scripts\/namespace\.sh _site\/r &/);
  assert.match(script, /wait "\$storybook" \|\| status=1/);
  assert.match(script, /wait "\$namespace" \|\| status=1/);
  assert.match(script, /exit "\$status"/);
});

test("Pages fetches the newest release's tag once, before the builds that read it run side by side", () => {
  const pages = workflow("pages.yml");
  const fetch = pages.indexOf('git fetch --quiet --depth=1 origin "refs/tags/$tag:refs/tags/$tag"');
  assert.ok(fetch > 0, "pages.yml fetches the tag in a step of its own");
  assert.ok(fetch < pages.indexOf("pnpm build-storybook --output-dir _site/storybook &"), "before the builds fan out, so none of them fetches into the same .git at once");
  assert.equal(pages.split("git fetch").length - 1, 1, "and no other step of pages.yml fetches");
});

test("Pages writes core's newest release into the Platforms pages before it builds, and keeps main's copies when GitHub cannot be read", () => {
  const pages = workflow("pages.yml");
  const write = pages.indexOf("node scripts/platform-versions.mjs --write || code=$?");
  const render = pages.indexOf("node scripts/parity-matrix.mjs --render");
  assert.ok(write > 0, "pages.yml writes core's copies and the Platforms pages from GitHub");
  assert.ok(render > write, "then renders the parity page from the copies it wrote");
  assert.ok(pages.indexOf("pnpm site:build") > render, "before the site builds");
  assert.match(pages, /if \[ "\$code" = 2 \]; then\n\s+echo "Core's newest release could not be read[^\n]*>> "\$GITHUB_STEP_SUMMARY"\n\s+elif \[ "\$code" != 0 \]; then\n\s+exit "\$code"\n\s+fi\n/);
});

test("the scheduled Apple check holds only what is pinned, through --live, and only Pages writes core's release and the kits' newest releases", () => {
  const apple = workflow("apple-release.yml");
  assert.match(apple, /run: node scripts\/platform-versions\.mjs --live$/m);
  assert.match(apple, /^ {12}node scripts\/parity-matrix\.mjs --live$/m);
  assert.match(apple, /^ {12}node scripts\/parity-matrix\.mjs --live --pins$/m);
  assert.doesNotMatch(apple, /platform-versions\.mjs --(write|render|apple)/);
  assert.match(apple, /^ {12}site\/src\/platforms\/kits\.json$/m, "its sparse checkout has the site's kits.json, which --live renders (#7256)");
  assert.doesNotMatch(apple, /run: node scripts\/parity-matrix\.mjs --(write|render)/);
  assert.match(workflow("pages.yml"), /node scripts\/platform-versions\.mjs --write/);
  assert.match(workflow("pages.yml"), /node scripts\/parity-matrix\.mjs --write/);
});

test("an Apple check on main that finds nothing behind closes its open issue, and nothing else does", () => {
  const job = workflow("apple-release.yml").split("\n  resolve:\n")[1];
  assert.match(job, /^ {4}needs: \[compare\]\n {4}if: needs\.compare\.result == 'success' && needs\.compare\.outputs\.current == 'true' && github\.event_name != 'pull_request' && github\.ref == 'refs\/heads\/main'$/m);
  assert.match(workflow("apple-release.yml"), /^ {6}current: \$\{\{ steps\.compare\.outputs\.current \}\}$/m);
  assert.match(job, /^ {4}permissions:\n {6}issues: write\n {4}steps:$/m);
  const bin = scratchDir("ouro-gh-");
  writeFileSync(join(bin, "gh"), `#!/usr/bin/env bash\nprintf 'CALL gh %s\\n' "$*" >&2\nif [ "$1 $2" = "issue list" ]; then printf '%s' "$ISSUES" | jq -r "\${@: -1}"; fi\n`);
  chmodSync(join(bin, "gh"), 0o755);
  const run = (issues) => {
    const result = runStep(stepScript(job, "Close the issue once main's check passes"), { ISSUES: JSON.stringify(issues), RUN_URL: "https://github.com/o/r/actions/runs/1" }, { bins: [bin] });
    assert.equal(result.status, 0, result.calls);
    return result.calls.split("\n").filter((line) => line.startsWith("CALL gh issue close"));
  };
  const other = { number: 7, title: "The Apple pages are behind on phones" };
  assert.deepEqual(run([other, { number: 42, title: "Apple pages are behind" }]), ["CALL gh issue close 42 --comment The Apple release check passed on main: https://github.com/o/r/actions/runs/1"]);
  assert.deepEqual(run([other]), [], "an issue that only resembles it stays open");
  assert.deepEqual(run([]), []);
});

test("a red Apple check labels the open Apple pin red-main-fix, so it goes to the front of the merge queue", () => {
  const job = workflow("apple-release.yml").split("\n  report:\n")[1].split("\n  resolve:\n")[0];
  assert.match(job, /^ {6}pull-requests: write/m);
  const bin = scratchDir("ouro-gh-");
  writeFileSync(join(bin, "gh"), `#!/usr/bin/env bash\nprintf 'CALL gh %s\\n' "$*" >&2\ncase "$2" in *"head=o:docs/point-at-apple") printf '%s' "$PINS" | jq -r "\${@: -1}" ;; esac\n`);
  chmodSync(join(bin, "gh"), 0o755);
  const labelled = (pins) => {
    const result = runStep(stepScript(job, "Send the Apple pin to the front of the merge queue"), { PINS: JSON.stringify(pins), GITHUB_REPOSITORY: "o/r" }, { bins: [bin] });
    assert.equal(result.status, 0, result.calls);
    return result.calls.split("\n").filter((line) => line.includes("/labels"));
  };
  assert.deepEqual(labelled([{ number: 42 }]), ["CALL gh api repos/o/r/issues/42/labels -f labels[]=red-main-fix --silent"]);
  assert.deepEqual(labelled([]), []);
});

test("Pages writes the other kits' newest releases into the parity matrix before it builds, and keeps main's copy when GitHub cannot be read", () => {
  const pages = workflow("pages.yml");
  const core = pages.indexOf("node scripts/platform-versions.mjs --write || code=$?");
  const write = pages.indexOf("node scripts/parity-matrix.mjs --write || code=$?");
  const render = pages.indexOf("node scripts/parity-matrix.mjs --render");
  assert.ok(write > core, "pages.yml writes the matrix's kits after core's copies");
  assert.ok(render > write, "then renders the matrix from the data it wrote");
  assert.ok(pages.indexOf("pnpm site:build") > render, "before the site builds");
  assert.match(pages, /if \[ "\$code" = 2 \]; then\n\s+echo "The other kits' newest releases could not be read[^\n]*>> "\$GITHUB_STEP_SUMMARY"\n\s+elif \[ "\$code" != 0 \]; then\n\s+exit "\$code"\n\s+fi\n/);
});

test("Part needs runs every day, writes issues only from the default branch, and checks out every file its script reads", () => {
  const text = workflow("part-needs.yml");
  assert.match(text, /schedule:\n {4}- cron: "\d*[1-9] \d+ \* \* \*"/);
  assert.match(text, /MODE: \$\{\{ \(github\.event_name == 'schedule' \|\| github\.ref_name == github\.event\.repository\.default_branch\) && '--file' \|\| '--say' \}\}/);
  assert.match(text, /pull-requests: read/, "or a part an open pull request draws gets a second issue");
  for (const path of ["/scripts", "/.gitignore", "/registry/ouro/components/ouro/*/component.json", "/test/*.test.ts"]) assert.ok(text.includes(`            ${path}\n`), path);
});

test("Pages fills in what to build next from the newest adoption ledger, before the site builds", () => {
  const pages = workflow("pages.yml");
  const ledger = pages.indexOf("node scripts/adoption/take-newest.mjs");
  const needs = pages.indexOf("node scripts/part-needs.mjs --render");
  assert.ok(ledger > 0 && needs > ledger, "the list is written from the ledger just taken");
  assert.ok(needs > pages.indexOf("node scripts/parity-matrix.mjs --render"), "and from the kits' newest releases");
  assert.ok(pages.indexOf("pnpm site:build") > needs, "before the site builds");
});

test("CI cancels only a pull request's superseded run: never a merge-queue, main, dispatched, or rerun (#3937)", () => {
  const text = workflow("ci.yml");
  const block = text.split("\nconcurrency:\n")[1].split(/\n(?=\S)/)[0];
  assert.equal(block, ["  group: ci-${{ github.event_name }}-${{ github.event_name == 'pull_request' && github.ref || github.run_id }}", "  cancel-in-progress: ${{ github.event_name == 'pull_request' && github.run_attempt == '1' }}"].join("\n"));
  assert.doesNotMatch(text.split("\njobs:\n")[1], /^\s+concurrency:/m, "no job has a group of its own that could cancel it");
  // A fresh push (attempt 1) cancels an older in-progress run; a rerun (attempt 2+) does not cancel the current head's run.
  assert.equal(concurrencyFor(text, pullRequest(12, 1, 1)).cancel, "true");
  assert.equal(concurrencyFor(text, pullRequest(12, 1, 2)).cancel, "false");
});

test("Release takes main's CI from main's runs on its commit: a push, a dispatch on main, the merge queue's run, and the pull request run that proved its tree", () => {
  const release = workflow("release.yml");
  const filter = release.match(/ci=\$\(gh run list --workflow "\$workflow" --commit "\$sha" --json databaseId,event,headBranch --jq '([^']+)'\)/)?.[1];
  assert.ok(filter, "release.yml reads the runs on main's commit, on any branch");
  // That run passes when the checks main's rules require passed, whatever ci-budget did.
  assert.match(release, /\n +scripts\/required-ci\.sh \$runs \|\| \{ echo "::error::CI on main \(\$sha\) did not pass the checks main's rules require[^\n]+exit 1; \}\n/);
  // gh run list lists the newest run first; the step passes them all to required-ci.sh.
  const conclusion = (runs) => {
    const result = spawnSync("jq", ["-r", filter], { input: JSON.stringify(runs), encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  const run = (event, headBranch, databaseId) => ({ event, headBranch, databaseId });
  const queue = "gh-readonly-queue/main/pr-9-abc";
  assert.equal(conclusion([run("push", "main", 1)]), "1");
  // The push run after the queue skips every required job but install-github: the queue's run,
  // which passed them on this very commit, is passed with it (required-ci.sh: a check passes when one run passed it).
  assert.equal(conclusion([run("push", "main", 2), run("merge_group", queue, 1)]), "2 1");
  // A queue merge made with the workflow's token starts no push run: the queue's run decides.
  assert.equal(conclusion([run("merge_group", queue, 1)]), "1");
  assert.equal(conclusion([run("workflow_dispatch", queue, 1), run("pull_request", "fix", 2)]), "1");
  // The run release.yml dispatches on main after merging "Prepare main" (no push run either).
  assert.equal(conclusion([run("workflow_dispatch", "main", 1)]), "1");
  // A pull request's run, or a dispatch on another branch, is not main's CI.
  assert.equal(conclusion([run("pull_request", "fix", 1), run("workflow_dispatch", "release/v1.0.0", 2)]), "");
  // Except the pull request run whose tree-proof job passed on the commit's tree, which scripts/ci-proof.mjs finds
  // again, when main's push run skipped what that run had passed.
  assert.match(release, /\n +GITHUB_OUTPUT="\$proof_out" node scripts\/ci-proof\.mjs "\$sha"\n +proof=\$\(sed -n 's\/\^proof-run=\/\/p' "\$proof_out"\)\n +if \[ -n "\$proof" \]; then runs="\$runs \$proof"; fi\n/);
  assert.ok(release.indexOf("node scripts/ci-proof.mjs") < release.indexOf("scripts/required-ci.sh $runs"));
});


test("Release deploys Pages itself and fails when the published llms.txt or README names another release", () => {
  const release = workflow("release.yml");
  const deploy = release.indexOf('gh workflow run pages.yml --ref "$TAG"');
  const check = release.indexOf('node scripts/published-release.mjs "$TAG" --wait');
  assert.ok(deploy > release.indexOf('git tag "$TAG"'), "Pages is deployed once the tag is out, in a job of its own");
  assert.match(release, /^ {2}pages:\n(?: {4}#.*\n)* {4}needs: \[release, proven\]$/m, "which does not wait for the pull request that prepares main");
  assert.ok(check > deploy, "and the published page is checked once Pages has deployed");
});

test("the pages job checks what is published and then starts the next release, as its own steps, with no scope beyond its own", () => {
  const pages = releaseJobs().pages;
  const live = pages.indexOf('node scripts/public-registry.mjs verify-live "$TAG" --wait 900');
  const published = pages.indexOf('node scripts/published-release.mjs "$TAG" --wait 900');
  const next = pages.indexOf('gh workflow run release-auto.yml --ref main -f after="$GITHUB_RUN_ID"');
  assert.ok(live > 0 && published > live && next > published, "the namespace, then the published page, then the next release, each only once the step before it passed");
  // The published-page check reads no token; only the step that starts the next release is given one.
  const step = (name) => pages.split(new RegExp(`^ {6}- name: ${name}\\n`, "m"))[1]?.split(/^ {6}- /m)[0] ?? "";
  assert.doesNotMatch(step("Check what is published"), /GH_TOKEN|github\.token/);
  assert.match(step("Start the next release"), /GH_TOKEN: \$\{\{ github\.token \}\}/);
  assert.deepEqual(permissionsOf(pages), { actions: "write", contents: "read" });
});

test("a release job that caches the pnpm store installs into it, so a cache save never fails on a store that does not exist", () => {
  for (const [id, block] of Object.entries(releaseJobs())) {
    if (/cache: pnpm/.test(block)) assert.match(block, /run: pnpm i --frozen-lockfile/, `${id} caches the pnpm store but installs nothing into it`);
  }
});

/** The rehearsal "Check the version, the tag and main's CI" records for the notes (scripts/rehearsal-evidence.mjs). */
const rehearsalNote = "Rehearsed: [the rehearsal of v9.9.9](https://github.com/ourostack/ouro-ui/actions/runs/7) passed on main's commit `" + "a".repeat(40) + "`, which this release is cut from.\n";

/** Runs "Tag and publish the release" in a folder holding this registry.json and UPGRADING.md, the CHANGES.md given and the rehearsal's note (none when null), with git and gh logged; returns the notes it published. */
function publishRelease(changes, rehearsal = rehearsalNote) {
  const fixture = scratchDir("ouro-release-notes-");
  const temp = join(fixture, "runner-temp");
  mkdirSync(temp);
  if (rehearsal !== null) writeFileSync(join(temp, "proof.md"), rehearsal);
  for (const file of ["registry.json", "UPGRADING.md"]) copyFileSync(join(root, file), join(fixture, file));
  writeFileSync(join(fixture, "CHANGES.md"), changes);
  const calls = join(fixture, "calls.log");
  const published = join(fixture, "published.md");
  // The creation-only push (scripts/push-new-ref.sh, with its own tests) as a stand-in that logs.
  mkdirSync(join(fixture, "scripts"));
  writeFileSync(join(fixture, "scripts/push-new-ref.sh"), `#!/usr/bin/env bash\nprintf 'push-new-ref %s\\n' "$*" >> "${calls}"\n`);
  chmodSync(join(fixture, "scripts/push-new-ref.sh"), 0o755);
  const stubs = `
git() { printf 'git %s\\n' "$*" >> "${calls}"; }
gh() {
  printf 'gh %s\\n' "$*" >> "${calls}"
  case "$*" in "release create "*) cp "\${@: -1}" "${published}" ;; esac
}
`;
  const result = spawnSync("bash", ["-e", "-o", "pipefail", "-c", stubs + releaseStep("Tag and publish the release")], {
    cwd: fixture,
    encoding: "utf8",
    env: sandboxEnv({ TAG: "v9.9.9", BRANCH: "release/v9.9.9", GITHUB_REPOSITORY: "ourostack/ouro-ui", RUNNER_TEMP: temp, GITHUB_OUTPUT: join(temp, "output.txt") }),
  });
  return { ...result, temp, calls: existsSync(calls) ? readFileSync(calls, "utf8") : "", notes: existsSync(published) ? readFileSync(published, "utf8") : undefined };
}

test("Release's notes list the items by name and stay well under GitHub's 125,000-character limit for this registry", () => {
  // v1.3.0's release (run 41279874378) failed at `gh release create`: with every item's description, the notes were over the limit.
  // A release lists only the fragment lines its predecessor's tag did not hold (scripts/changes.mjs), so the notes
  // are measured the same way: every fragment on main less those at the newest release tag here (#1485). CI
  // fetches that tag before the script tests.
  const newest = execFileSync("git", ["tag", "--list", "v*", "--sort=-v:refname"], { cwd: root, encoding: "utf8" }).split("\n")[0];
  assert.ok(newest, "no release tag in this checkout: fetch the newest, git fetch --no-tags --depth=1 origin refs/tags/<tag>:refs/tags/<tag>");
  const changes = assemble(join(root, "changes"), releasedAt(newest, "changes", root).join("\n"));
  const { status, stdout, stderr, calls, notes, temp } = publishRelease(changes);
  assert.equal(status, 0, stdout + stderr);
  assert.ok([...notes].length < 100_000, `the notes are ${[...notes].length} characters; keep them under 100,000 so growth fails here before GitHub refuses them`);
  assert.ok(!/\[\^[^\]]*\]/.test(notes), "the notes drop UPGRADING.md's footnotes, marks and definitions alike");
  assert.match(notes, /^npx shadcn@latest add ourostack\/ouro-ui\/ouro-base#v9\.9\.9 ourostack\/ouro-ui\/dialog#v9\.9\.9$/m);
  assert.ok(notes.includes(changes.replace(/^# /, "### ")), "the notes hold CHANGES.md");
  assert.match(notes, /^### Upgrading from v0\.1\.0$/m);
  assert.ok(notes.includes("https://github.com/ourostack/ouro-ui/blob/v9.9.9/registry.json"), "the notes link the tag's registry.json for the descriptions");
  // The rehearsal the release rests on, before the items.
  assert.ok(notes.includes(rehearsalNote), "the notes name the runs the release rests on");
  const { items } = JSON.parse(readFileSync(join(root, "registry.json"), "utf8"));
  assert.equal(notes.split("\n").at(-2), items.map(({ name }) => `\`${name}\``).join(", "));
  assert.ok(!notes.includes(items[0].description), "an item's description is in the notes");
  assert.deepEqual(calls.trim().split("\n"), ["push-new-ref HEAD refs/tags/v9.9.9", `gh release create v9.9.9 --verify-tag --title v9.9.9 --notes-file ${join(temp, "notes.md")}`]);
  assert.equal(readFileSync(join(temp, "output.txt"), "utf8"), "pushed=true\n", "the tag step records that this run pushed the tag, and deletes no branch: that is a step of its own");
});

test("Release tags nothing when its notes would be over GitHub's limit", () => {
  const { status, stdout, calls, notes } = publishRelease(`# Changes in this release\n\n${"- A change.\n".repeat(12_000)}`);
  assert.equal(status, 1);
  assert.match(stdout, /^::error::The release notes are \d+ bytes, over GitHub's 125,000-character limit, so v9\.9\.9 is not tagged\./m);
  assert.equal(calls, "", "it tagged, pushed or released");
  assert.equal(notes, undefined);
});

test("required-ci.sh waits for the runs, then passes them when each check main's rules require passed in them, whatever the other jobs did", () => {
  const bin = scratchDir("ouro-required-ci-");
  const log = join(bin, "calls.log");
  const polls = join(bin, "polls");
  // A stand-in gh: logs; reports run 5 in progress $BUSY times (an unreadable status when
  // $UNREADABLE is set), then finished; answers the rules, and run 5's jobs from $JOBS and run
  // 6's from $EXEMPT (name<TAB>conclusion lines).
  writeFileSync(join(bin, "gh"), `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> "${log}"\ncase "$*" in\n  "run watch "*) exit 1 ;;\n  "run view 5 --json status --jq .status") n=$(( $(cat "${polls}" 2>/dev/null || echo 0) + 1 )); echo "$n" > "${polls}"; [ -z "$UNREADABLE" ] || exit 1; [ "$n" -gt "$BUSY" ] && echo completed || echo in_progress ;;\n  "run view "*) echo completed ;;\n  *"/rules/branches/main "*) printf '%s\\n' ci e2e "install (shadcn, nova)" "conformance exemptions" lighthouse ;;\n  *"/actions/runs/5/jobs"*) printf '%b' "$JOBS" ;;\n  *"/actions/runs/6/jobs"*) printf '%b' "$EXEMPT" ;;\n  *) exit 99 ;;\nesac\n`);
  chmodSync(join(bin, "gh"), 0o755);
  const lines = (jobs) => jobs.map(([name, conclusion]) => `${name}\\t${conclusion}\\n`).join("");
  const run = (jobs, exempt = [["conformance exemptions", "success"]], runs = ["5", "6"], env = {}) => {
    writeFileSync(log, "");
    writeFileSync(polls, "0");
    return spawnSync("bash", [join(root, "scripts/required-ci.sh"), ...runs], { cwd: root, encoding: "utf8", env: sandboxEnv({ GITHUB_REPOSITORY: "ourostack/ouro-ui", JOBS: lines(jobs), EXEMPT: lines(exempt), POLL_SECONDS: "0", BUSY: "0", UNREADABLE: "", ...env }, [bin]) });
  };
  const passing = [["plan", "success"], ["ci", "success"], ["e2e", "success"], ["install (shadcn, nova)", "success"], ["lighthouse", "success"]];
  // ci-budget failed, as gh run watch would have said: the required checks decide.
  const green = run([...passing, ["ci-budget", "failure"]]);
  assert.equal(green.status, 0, green.stdout + green.stderr);
  assert.match(green.stdout, /passed the checks main's rules require/);
  assert.doesNotMatch(readFileSync(log, "utf8"), /run watch/);
  // It polls each run's status until the run has finished, and reads the jobs only then.
  const waited = run(passing, undefined, undefined, { BUSY: "3" });
  assert.equal(waited.status, 0, waited.stdout + waited.stderr);
  const calls = readFileSync(log, "utf8").trim().split("\n");
  assert.equal(calls.filter((call) => call === "run view 5 --json status --jq .status").length, 4);
  assert.ok(calls.findIndex((call) => call.includes("/runs/5/jobs")) > calls.lastIndexOf("run view 5 --json status --jq .status"));
  // A status it cannot read, ten times in a row, stops the wait rather than passing or hanging.
  const unreadable = run(passing, undefined, undefined, { UNREADABLE: "1" });
  assert.equal(unreadable.status, 1);
  assert.match(unreadable.stdout, /::error::Could not read the status of run 5\./);
  assert.equal(readFileSync(polls, "utf8").trim(), "10");
  assert.doesNotMatch(readFileSync(log, "utf8"), /\/jobs/);
  // A required check that failed, was skipped or is in none of the runs fails them, by name.
  const red = run([...passing.filter(([name]) => name !== "lighthouse"), ["lighthouse", "failure"]]);
  assert.equal(red.status, 1);
  assert.match(red.stdout, /::error::.*lighthouse: failure/);
  assert.match(run(passing.filter(([name]) => name !== "e2e")).stdout, /e2e: not in the run/);
  assert.equal(run([...passing.filter(([name]) => name !== "e2e"), ["e2e", "skipped"]]).status, 1);
  // Without the run of the workflow that reports conformance exemptions, that check is missing.
  assert.match(run(passing, [], ["5"]).stdout, /conformance exemptions: not in the run/);
  // Main's commit after the merge queue: the newest run is the push run, which skips every
  // required job but install-github; the queue's run on the same commit passed them.
  const push = passing.map(([name]) => [name, name === "plan" ? "success" : "skipped"]).concat([["install-github", "success"], ["conformance exemptions", "skipped"]]);
  const queue = [...passing, ["conformance exemptions", "success"], ["install-github", "skipped"]];
  const pushOnly = run(push, [], ["5"]);
  assert.equal(pushOnly.status, 1, "the push run alone passes none of them");
  assert.match(pushOnly.stdout, /ci: skipped/);
  const both = run(push, queue, ["5", "6"]);
  assert.equal(both.status, 0, both.stdout + both.stderr);
  // A check none of the runs passed still fails, with what each run did.
  const neither = run(push, queue.map(([name, conclusion]) => [name, name === "e2e" ? "failure" : conclusion]), ["5", "6"]);
  assert.equal(neither.status, 1);
  assert.match(neither.stdout, /e2e: skipped\/failure/);
  // A scoped merge-group run (#6556) skips the optional-tier required checks (heavy/installs == 'skip')
  // while ci and every other non-budget job pass: those planned skips pass required-ci.sh.
  const scoped = [...passing.filter(([name]) => name !== "lighthouse"), ["lighthouse", "skipped"], ["ci-budget", "failure"]];
  assert.equal(run(scoped).status, 0, "a clean scoped CI run passes planned skips on optional-tier checks");
  // When another non-budget job in the same run failed (e.g. a shard upstream of a skipped check),
  // a skip on an optional-tier check is NOT a planned skip and must fail.
  const brokenSkip = [...passing.filter(([name]) => name !== "lighthouse"), ["lighthouse", "skipped"], ["latency (1/6)", "failure"]];
  const brokenResult = run(brokenSkip);
  assert.equal(brokenResult.status, 1, "a skip in a run with a failing non-budget job fails");
  assert.match(brokenResult.stdout, /lighthouse: skipped/);
  // The list of scoped-optional checks in required-ci.sh stays in sync with ci.yml's plan-skipped required jobs.
  const requiredCi = readFileSync(join(root, "scripts/required-ci.sh"), "utf8");
  const skippedInScript = requiredCi.match(/install-current \| install-upgrade \| latency \| lighthouse \| theme-install \| visual/);
  assert.ok(skippedInScript, "required-ci.sh lists the six plan-skipped required checks");
  const ciJobs = Object.fromEntries(
    workflow("ci.yml")
      .split("\njobs:\n")[1]
      .split(/\n(?= {2}[\w-]+:\n)/)
      .map((block) => [block.match(/^ {2}([\w-]+):/)[1], block]),
  );
  const planSkippedRequired = requiredChecks.filter((name) => {
    const block = ciJobs[name];
    return block && /needs\.plan\.outputs\.(?:heavy|installs) != 'skip'/.test(block.split("\n    steps:\n")[0]);
  });
  assert.deepEqual(planSkippedRequired.sort(), ["install-current", "install-upgrade", "latency", "lighthouse", "theme-install", "visual"]);
  // --also adds a gate the rules do not require (the release commit's install-latest job): it must pass too, and a skip does not.
  const gate = "install (shadcn@latest, nova)";
  const also = (conclusion) => spawnSync("bash", [join(root, "scripts/required-ci.sh"), "--also", gate, "5", "6"], { cwd: root, encoding: "utf8", env: sandboxEnv({ GITHUB_REPOSITORY: "ourostack/ouro-ui", JOBS: lines(conclusion ? [...passing, [gate, conclusion]] : passing), EXEMPT: lines([["conformance exemptions", "success"]]), POLL_SECONDS: "0", BUSY: "0", UNREADABLE: "" }, [bin]) });
  assert.equal(also("success").status, 0);
  assert.match(also("failure").stdout, /install \(shadcn@latest, nova\): failure/);
  assert.equal(also("skipped").status, 1);
  assert.match(also(undefined).stdout, /install \(shadcn@latest, nova\): not in the run/);
  assert.equal(spawnSync("bash", [join(root, "scripts/required-ci.sh"), "--also"], { encoding: "utf8", env: sandboxEnv() }).status, 2);
});

test("each check main's rules require comes from a workflow Release can start by dispatch", async () => {
  const { readWorkflows, requiredProducers } = await import("./required-producers.mjs");
  const all = readWorkflows();
  const { producers, problems } = requiredProducers(requiredChecks, all);
  assert.deepEqual(problems, []);
  assert.deepEqual(producers, ["ci.yml", "conformance-exemptions.yml", "release-note.yml"]);
  const spec = (on) => ({ file: "x.yml", text: `on:\n  pull_request:\n${on}jobs:\n  check:\n    name: lane\n    runs-on: ubuntu-latest\n` });
  assert.deepEqual(requiredProducers(["lane"], [spec("")]).problems, ['x.yml reports the required check "lane" but has no workflow_dispatch trigger, so Release cannot start it']);
  assert.deepEqual(requiredProducers(["lane"], [spec("  workflow_dispatch:\n")]), { producers: ["x.yml"], problems: [] });
  assert.deepEqual(requiredProducers(["nobody"], all).problems, ['no workflow reports the required check "nobody"']);
});

test("Feel corners measures a pull request into another branch whatever it changes, since pointing it at main later starts no run", () => {
  const script = workflow("feel-corners.yml").split(/^ {8}name: Can the change reach a corner\?\n/m)[1].split(/^ {8}run: \|\n/m)[1].split(/\n(?! {10})/)[0].replace(/^ {10}/gm, "");
  const bin = scratchDir("ouro-corners-plan-");
  writeFileSync(join(bin, "git"), '#!/bin/sh\necho "$CHANGED"\n', { mode: 0o755 });
  const plan = (base, changed) => {
    const output = join(bin, "output");
    writeFileSync(output, "");
    const result = spawnSync("bash", ["-e", "-c", script], { encoding: "utf8", env: sandboxEnv({ EVENT: "pull_request", BASE: base, CHANGED: changed, GITHUB_OUTPUT: output }, [bin]) });
    assert.equal(result.status, 0, result.stderr);
    return readFileSync(output, "utf8").trim();
  };
  assert.equal(plan("a-branch-below", "README.md"), "run=true");
  assert.equal(plan("main", "README.md"), "run=false");
  assert.equal(plan("main", "registry/ouro/theme/ouro-base.css"), "run=true");
});

test("Feel corners holds a merge and not a release: Release neither looks for its run nor judges it", async () => {
  const { mergeOnly, readWorkflows, requiredProducers } = await import("./required-producers.mjs");
  assert.ok(requiredChecks.includes("Feel corners"));
  assert.deepEqual(mergeOnly, ["Feel corners"]);
  assert.deepEqual(requiredProducers(["Feel corners", "ci"], readWorkflows()), { producers: ["ci.yml"], problems: [] });
  const bin = scratchDir("ouro-corners-release-");
  writeFileSync(join(bin, "gh"), '#!/bin/sh\ncase "$*" in\n  "run view"*) echo completed ;;\n  *rules/branches/main*) printf "%s\\n" "Feel corners" ci ;;\n  *) printf "%s\\t%s\\n" ci "$CI_RESULT" ;;\nesac\n', { mode: 0o755 });
  const judge = (result) => spawnSync("bash", [join(root, "scripts/required-ci.sh"), "5"], { cwd: root, encoding: "utf8", env: sandboxEnv({ GITHUB_REPOSITORY: "ourostack/ouro-ui", CI_RESULT: result, POLL_SECONDS: "0" }, [bin]) });
  const passed = judge("success");
  assert.equal(passed.status, 0, passed.stdout + passed.stderr);
  assert.equal(judge("failure").status, 1);
});

const releaseStep = (name) => {
  const release = workflow("release.yml");
  const start = release.search(new RegExp(`^ {6}(- | {2})name: ${name.replace(/[?()]/g, "\\$&")}\n`, "m"));
  assert.notEqual(start, -1, `no step named ${name}`);
  // The step's own text, up to the next step, so a step whose run is one line never reads another step's block.
  const rest = release.slice(start);
  const next = rest.search(/\n {6}- /);
  const step = next === -1 ? rest : rest.slice(0, next);
  // A block run may carry a YAML anchor (`run: &name |`) that another job's step reuses.
  const inline = step.match(/^ {8}run: (?!(?:&[\w-]+ )?\|$)(.+)$/m);
  if (inline) return inline[1];
  const lines = step.split(/^ {8}run: (?:&[\w-]+ )?\|\n/m)[1].split("\n");
  const end = lines.findIndex((line) => line !== "" && !line.startsWith(" ".repeat(10)));
  return lines.slice(0, end === -1 ? undefined : end).map((line) => line.slice(10)).join("\n");
};

test("public proof dependencies are installed without the publishing token, and an install failure stops the job", () => {
  const publish = workflow("release.yml").split("\n  pages:\n")[1].split("\n  finish:\n")[0];
  const manager = publish.indexOf("uses: pnpm/action-setup@");
  assert.ok(manager >= 0 && manager < publish.indexOf("uses: actions/setup-node@"));
  assert.ok(publish.indexOf("name: Install dependencies for the public proofs") > manager);
  assert.doesNotMatch(publish.split("\n    steps:\n")[0], /^\s+GH_TOKEN:/m);
  for (const step of publish.split(/\n(?= {6}- )/).filter((step) => step.includes("GH_TOKEN:"))) {
    assert.match(step, /name: (Delete the branch that prepared main|Deploy Pages and check the namespace it serves|Start the next release)\n/);
  }
  const install = releaseStep("Install dependencies for the public proofs");
  const result = spawnSync("bash", ["-e", "-o", "pipefail", "-c",
    `pnpm() { return 37; }\n${install}\nprintf 'PROOF RAN\\n'`], { encoding: "utf8", env: sandboxEnv() });
  assert.equal(result.status, 37, result.stdout + result.stderr);
  assert.doesNotMatch(result.stdout, /PROOF RAN/);
});

test("a release checks last that Pages serves the tag's @ouro namespace byte for byte, after the published pages", () => {
  const deploy = releaseStep("Deploy Pages and check the namespace it serves");
  const lines = deploy.trimEnd().split("\n");
  assert.deepEqual(lines.filter((line) => line.startsWith("node ")), ['node scripts/public-registry.mjs verify-live "$TAG" --wait 900']);
  assert.equal(lines.at(-1), 'node scripts/public-registry.mjs verify-live "$TAG" --wait 900');
  assert.ok(deploy.indexOf("verify-live") > deploy.indexOf('gh run watch "$run"'), "after the Pages deploy finishes");
  assert.doesNotMatch(deploy, /--exit-status/, "the dispatched run's conclusion decides, not gh run watch's exit status");
});

/**
 * Runs the Pages step with a tag dispatch, an optional replacement and a stand-in for live verification. `pushViews` are
 * what each look at a push run that began before the release answers, in order (the last one repeats), and `newerViews`
 * the same for a newer push's run, listed once that run has been looked at.
 */
function runDeployStep(conclusion, replacement, emptyReads = 0, listedAfter = 0, pagesRun = "", pushViews = [], newerViews = []) {
  mkdirSync(join(root, ".tmp"), { recursive: true });
  const dir = mkdtempSync(join(root, ".tmp", "ci-pages-"));
  const log = join(dir, "calls.log");
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const tagSha = "1".repeat(40);
  const runs = [
    // Another workflow's dispatches on main: newer than each of the tag's runs (100, 104 and 106), unless nothing explains the cancellation.
    ...(replacement === "unexplained" ? [98] : [107, 105, 103]).map((databaseId) => ({ databaseId, event: "workflow_dispatch", headSha: head, conclusion: "success" })),
    { databaseId: 102, event: "push", headSha: head, conclusion: "cancelled" },
    ...(["newer", "delayed"].includes(replacement) ? [{ databaseId: 101, event: "push", headSha: "2".repeat(40), conclusion: "" }] : []),
    // The list can lag behind the individual run's cancellation.
    { databaseId: 100, event: "workflow_dispatch", headSha: tagSha, conclusion: "" },
    ...(replacement === "earlier" ? [{ databaseId: 99, event: "push", headSha: head, conclusion: "" }] : []),
  ];
  const doneList = pagesRun === "tag"
    ? JSON.stringify([{ databaseId: 77, event: "workflow_dispatch", headSha: tagSha }])
    : pagesRun === "push-after"
      ? JSON.stringify([{ databaseId: 77, event: "push", headSha: head }])
      : pagesRun === "push-newer-main"
        ? JSON.stringify([{ databaseId: 77, event: "push", headSha: "3".repeat(40) }])
        : pagesRun === "dispatch-main"
          ? JSON.stringify([{ databaseId: 77, event: "workflow_dispatch", headSha: head }])
          : "[]";
  for (const [id, views] of [[60, pushViews], [62, newerViews]]) writeFileSync(join(dir, `push-views-${id}`), views.map((view) => `${JSON.stringify(view)}\n`).join(""));
  const stub = `gh() {
  printf 'gh %s\\n' "$*" >> "$LOG"
  case "$*" in
    *"--event push --limit 10 --json databaseId,conclusion"*) older='{"databaseId":61,"conclusion":"cancelled"},{"databaseId":60,"conclusion":""}'; if [ ! -s "$DIR/push-views-60" ]; then echo '[]'; elif [ -s "$DIR/push-views-62" ] && [ -f "$DIR/push-looks-60" ]; then echo "[{\\"databaseId\\":62,\\"conclusion\\":\\"\\"},$older]"; else echo "[$older]"; fi | jq -r "\${@: -1}" ;;
    "run view 60 --json conclusion,jobs"*|"run view 62 --json conclusion,jobs"*) n=$(( $(cat "$DIR/push-looks-$3" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$DIR/push-looks-$3"; awk -v n="$n" '{ look = $0 } NR == n { exit } END { print look }' "$DIR/push-views-$3" | jq -r "\${@: -1}" ;;
    "api repos/ourostack/ouro-ui/commits/v9.9.9 --jq .sha") echo "$TAG_SHA" ;;
    "workflow run pages.yml --ref v9.9.9") echo >> "$DIR/dispatched" ;;
    "release view"*) echo '{"publishedAt":"2026-12-02T19:51:18Z"}' | jq -r "\${@: -1}" ;;
    *"--status success --created >=2026-12-02T19:51:18Z"*) printf '%s' "$DONE_LIST" | jq -r "\${@: -1}" ;;
    "run view 101 "*|"run view 99 "*) echo '{"conclusion":"success"}' | jq -r "\${@: -1}" ;;
    "run view 104 "*|"run view 106 "*) if [ "$REPLACEMENT" = displaced-once ]; then echo '{"conclusion":"success"}'; else echo '{"conclusion":"cancelled"}'; fi | jq -r "\${@: -1}" ;;
    "run view 100 "*) n=$(( $(cat "$DIR/views" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$DIR/views"; if [ "$n" -le "\${EMPTY_READS:-0}" ]; then exit 1; fi; printf '{"conclusion":"%s"}' "$CONCLUSION" | jq -r "\${@: -1}" ;;
    *"--event workflow_dispatch --commit $TAG_SHA"*) case "$*" in *'--created >='*) ;; *) echo "list not filtered by dispatch time" >&2; exit 2 ;; esac; n=$(( $(cat "$DIR/lists" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$DIR/lists"; if [ -f "$DIR/dispatched" ] && [ "$n" -gt "\${LISTED_AFTER:-0}" ]; then ids=(0 100 104 106); echo "[{\\"databaseId\\":\${ids[$(wc -l < "$DIR/dispatched")]}}]"; else echo '[]'; fi | jq -r "\${@: -1}" ;;
    *"--json databaseId,event,headSha"*)
      n=$(( $(cat "$DIR/replacements" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$DIR/replacements"
      if [ "$REPLACEMENT" = delayed ] && [ "$n" -lt 3 ]; then echo '[]'; else printf '%s' "$RUNS"; fi | jq -r "\${@: -1}" ;;
  esac
}
node() { printf 'node %s\\n' "$*" >> "$LOG"; }`;
  try {
    const result = spawnSync("bash", ["-e", "-o", "pipefail", "-c", `${stub}\n${releaseStep("Deploy Pages and check the namespace it serves")}`], {
      cwd: root,
      encoding: "utf8",
      env: sandboxEnv({ DIR: dir, LOG: log, GITHUB_REPOSITORY: "ourostack/ouro-ui", TAG: "v9.9.9", TAG_SHA: tagSha, CONCLUSION: conclusion, RUNS: JSON.stringify(runs), REPLACEMENT: replacement || "", DONE_LIST: doneList, EMPTY_READS: String(emptyReads), LISTED_AFTER: String(listedAfter), LIST_TRIES: "6", LIST_SECONDS: "0", POLL_SECONDS: "0", PUSH_TRIES: "4", PUSH_SECONDS: "0" }),
    });
    return { status: result.status, output: result.stdout + result.stderr, calls: existsSync(log) ? readFileSync(log, "utf8") : "" };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test("a release's Pages step lets the namespace check decide when a newer Pages run replaced the dispatched one", () => {
  const deployed = runDeployStep("success", false);
  assert.equal(deployed.status, 0, deployed.output);
  assert.match(deployed.calls, /^gh workflow run pages\.yml --ref v9\.9\.9$/m);
  assert.match(deployed.calls, /^node scripts\/public-registry\.mjs verify-live v9\.9\.9 --wait 900$/m);
  const replaced = runDeployStep("cancelled", "newer");
  assert.equal(replaced.status, 0, replaced.output);
  assert.match(replaced.output, /::notice::Pages run 100 was replaced by Pages run 101/);
  assert.match(replaced.calls, /^gh run watch 101 --interval 30$/m);
  assert.ok(replaced.calls.indexOf("gh run watch 101 --interval 30") < replaced.calls.indexOf("node scripts/public-registry.mjs verify-live"));
  assert.match(replaced.calls, /^node scripts\/public-registry\.mjs verify-live v9\.9\.9 --wait 900$/m);
});

test("a cancelled Pages dispatch follows a post-publication push that started earlier or was listed late", () => {
  for (const [mode, id] of [["earlier", 99], ["delayed", 101]]) {
    const result = runDeployStep("cancelled", mode);
    assert.equal(result.status, 0, `${mode}: ${result.output}`);
    assert.match(result.calls, /gh run list --workflow pages\.yml --created >=2026-12-02T19:51:18Z /);
    const watch = result.calls.indexOf(`gh run watch ${id} --interval 30`);
    assert.ok(watch >= 0 && result.calls.indexOf("node scripts/public-registry.mjs verify-live v9.9.9 --wait 900") > watch, result.calls);
  }
});

test("a cancelled Pages dispatch shares its listing budget with replacement lookup, and fails when nothing listed explains it", () => {
  const result = runDeployStep("cancelled", "unexplained", 0, 2);
  assert.equal(result.status, 1, result.output);
  assert.equal(result.calls.match(/^gh run list .*--json databaseId,event,headSha/gm)?.length, 3, result.calls);
  assert.equal(result.calls.match(/^gh workflow run /gm)?.length, 1, result.calls);
  assert.doesNotMatch(result.calls, /gh run watch (98|102)|verify-live/);
});

test("a Pages dispatch another workflow's run on main cancelled is dispatched again on the tag, three times at most (#7279)", () => {
  const once = runDeployStep("cancelled", "displaced-once");
  assert.equal(once.status, 0, once.output);
  assert.match(once.output, /::notice::Pages run 100 was cancelled by a newer Pages run dispatched on main, so v9\.9\.9 is dispatched again\./);
  assert.equal(once.calls.match(/^gh workflow run pages\.yml --ref v9\.9\.9$/gm)?.length, 2, once.calls);
  assert.doesNotMatch(once.calls, /gh run watch (103|105|107)/, "main's dispatch never stands in for the tag's");
  const watch = once.calls.indexOf("gh run watch 104 --interval 30");
  assert.ok(watch >= 0 && once.calls.indexOf("node scripts/public-registry.mjs verify-live v9.9.9 --wait 900") > watch, once.calls);
  const always = runDeployStep("cancelled", false);
  assert.equal(always.status, 1, always.output);
  assert.equal(always.calls.match(/^gh workflow run pages\.yml --ref v9\.9\.9$/gm)?.length, 3, always.calls);
  assert.match(always.output, /::error::Pages run 106 was cancelled by a newer Pages run dispatched on main, after 3 dispatches of v9\.9\.9\. Run it by hand: gh workflow run pages\.yml --ref v9\.9\.9/);
  assert.doesNotMatch(always.calls, /verify-live/);
});

test("a release's Pages step waits for the conclusion when gh run watch ended early, as when the API answered 502 mid-watch", () => {
  const result = runDeployStep("success", false, 3);
  assert.equal(result.status, 0, result.output);
  assert.match(result.calls, /^node scripts\/public-registry\.mjs verify-live v9\.9\.9 --wait 900$/m);
});

test("a release's Pages step waits for a dispatched run GitHub lists late, and fails when none ever appears", () => {
  const late = runDeployStep("success", false, 0, 4);
  assert.equal(late.status, 0, late.output);
  assert.match(late.output, /Waiting for the dispatched Pages run to be listed \(check 4\)/);
  assert.match(late.calls, /^node scripts\/public-registry\.mjs verify-live v9\.9\.9 --wait 900$/m);
  const never = runDeployStep("success", false, 0, 99);
  assert.equal(never.status, 1, never.output);
  assert.match(never.output, /::error::Pages did not start\. Run it by hand: gh workflow run pages\.yml --ref v9\.9\.9/);
  assert.doesNotMatch(never.calls, /verify-live/);
});

test("a release's Pages step counts a Pages run for the tag or a post-release push, and dispatches nothing", () => {
  for (const mode of ["tag", "push-after", "push-newer-main"]) {
    const result = runDeployStep("failure", false, 0, 99, mode);
    assert.equal(result.status, 0, `${mode}: ${result.output}`);
    assert.match(result.output, /::notice::Pages run 77 read the newest release after v9\.9\.9 was published/);
    assert.doesNotMatch(result.calls, /workflow run/);
    assert.match(result.calls, /^node scripts\/public-registry\.mjs verify-live v9\.9\.9 --wait 900$/m);
  }
});

/** A look at a Pages run: its conclusion ("" while it runs), and its step that reads the newest release. */
const pagesLook = (conclusion, read) => ({
  conclusion,
  jobs: [{ steps: [{ name: "Set up job", status: "completed", conclusion: "success", startedAt: "2026-12-02T19:40:00Z" }, ...(read ? [{ name: "Name the newest release", ...read }] : [])] }],
});
const unread = { status: "pending", conclusion: "", startedAt: "0001-01-01T00:00:00Z" };
const readAt = (startedAt) => ({ status: "completed", conclusion: "success", startedAt });

test("a release's Pages step follows a push run that began before the release and read it after, and dispatches nothing (#7542)", () => {
  const late = readAt("2026-12-02T19:59:31Z");
  const result = runDeployStep("failure", false, 0, 99, "", [{ conclusion: "", jobs: [] }, pagesLook("", unread), pagesLook("", late), pagesLook("success", late)]);
  assert.equal(result.status, 0, result.output);
  assert.match(result.output, /::notice::Pages run 60 read the newest release after v9\.9\.9 was published/);
  assert.equal(result.calls.match(/^gh run view 60 /gm)?.length, 4, result.calls);
  assert.doesNotMatch(result.calls, /workflow run/);
  assert.match(result.calls, /^node scripts\/public-registry\.mjs verify-live v9\.9\.9 --wait 900$/m);
});

test("a release's Pages step dispatches at once when the push run read the release before, or ended without deploying it (#7542)", () => {
  const late = readAt("2026-12-02T19:59:31Z");
  for (const [name, looks, views] of [
    ["read before, still running", 1, [pagesLook("", readAt("2026-12-02T19:50:00Z"))]],
    ["read in the second it was published", 1, [pagesLook("success", readAt("2026-12-02T19:51:18Z"))]],
    ["not main's tip, so it skipped the read", 1, [pagesLook("success", { status: "completed", conclusion: "skipped", startedAt: "2026-12-02T19:59:31Z" })]],
    ["cancelled while it waited", 2, [pagesLook("", unread), { conclusion: "cancelled", jobs: [] }]],
    ["failed after it read", 2, [pagesLook("", late), pagesLook("failure", late)]],
    ["never ended", 4, [pagesLook("", late)]],
  ]) {
    const result = runDeployStep("success", false, 0, 0, "", views);
    assert.equal(result.status, 0, `${name}: ${result.output}`);
    assert.equal(result.calls.match(/^gh run view 60 /gm)?.length, looks, `${name}: ${result.calls}`);
    assert.equal(result.calls.match(/^gh workflow run pages\.yml --ref v9\.9\.9$/gm)?.length, 1, `${name}: ${result.calls}`);
    assert.doesNotMatch(result.output, /no new Pages run is dispatched/, name);
  }
});

test("a release's Pages step follows a newer push's run when the one it followed gave way to it, and dispatches nothing (#7542)", () => {
  const late = readAt("2026-12-02T19:59:31Z");
  for (const [name, first] of [
    ["no longer main's tip", [pagesLook("", unread), pagesLook("success", { status: "completed", conclusion: "skipped", startedAt: "2026-12-02T19:59:31Z" })]],
    ["cancelled while it waited", [pagesLook("", unread), { conclusion: "cancelled", jobs: [] }]],
    ["read before the release", [pagesLook("", readAt("2026-12-02T19:50:00Z"))]],
  ]) {
    const result = runDeployStep("failure", false, 0, 99, "", first, [pagesLook("", unread), pagesLook("success", late)]);
    assert.equal(result.status, 0, `${name}: ${result.output}`);
    assert.match(result.output, /::notice::Pages run 62 read the newest release after v9\.9\.9 was published/, name);
    assert.equal(result.calls.match(/^gh run view 60 /gm)?.length, first.length, `${name}: ${result.calls}`);
    assert.doesNotMatch(result.calls, /workflow run/, name);
    assert.match(result.calls, /^node scripts\/public-registry\.mjs verify-live v9\.9\.9 --wait 900$/m, name);
  }
});

test("Pages reads the newest release in the step Release looks for by name", () => {
  const step = workflow("pages.yml").split(/\n(?= {6}- )/).find((text) => text.includes("- name: Name the newest release\n"));
  assert.match(step ?? "", /newest=\$\(gh api "repos\/\$REPO\/releases\/latest" --jq \.tag_name\)/);
  assert.ok(releaseStep("Deploy Pages and check the namespace it serves").includes('\\"Name the newest release\\"'));
});

test("a release's Pages step does not count a main workflow_dispatch run on the already-deployed SHA, and dispatches on the tag", () => {
  const result = runDeployStep("success", false, 0, 0, "dispatch-main");
  assert.equal(result.status, 0, result.output);
  assert.match(result.calls, /^gh workflow run pages\.yml --ref v9\.9\.9$/m);
  assert.doesNotMatch(result.output, /no new Pages run is dispatched/);
  assert.match(result.calls, /^node scripts\/public-registry\.mjs verify-live v9\.9\.9 --wait 900$/m);
});

test("a release's Pages step fails when the dispatched Pages run failed, or was cancelled with no eligible run", () => {
  for (const [conclusion, message, replacement] of [
    ["failure", /::error::Pages run 100 ended failure\. Run it by hand: gh workflow run pages\.yml --ref v9\.9\.9/],
    ["cancelled", /::error::Pages run 100 was cancelled, and no eligible Pages run replaced it\. Run it by hand: gh workflow run pages\.yml --ref v9\.9\.9/, "unexplained"],
  ]) {
    const result = runDeployStep(conclusion, replacement);
    assert.equal(result.status, 1, result.output);
    assert.match(result.output, message);
    assert.doesNotMatch(result.calls, /verify-live/);
  }
});

test("the release runs the public-registry tests with the script tests", () => {
  assert.ok(scriptTestFiles().includes("scripts/public-registry.test.mjs"));
});

test("every ci.yml job that runs npm or npx resolves packages as published a day ago, as install-test.sh does", () => {
  const runsNpm = (job) => job.split("\n").some((line) => !/^\s*#/.test(line) && !/\becho\b/.test(line) && /(?:^|[\s;&|(])(?:npx|npm) /.test(line));
  const jobs = Object.entries(ciJobs()).filter(([, job]) => runsNpm(job));
  assert.deepEqual(jobs.map(([id]) => id).sort(), [...installPreps, "lighthouse", "registry"]);
  for (const [id, job] of jobs) assert.match(job, /^ {6}- [&*]npm-day-old$/m, id);
  assert.match(workflow("ci.yml"), /^ {10}echo "npm_config_before=\$\(date -u -d '1 day ago' \+%Y-%m-%dT%H:%M:%SZ\)" >> "\$GITHUB_ENV"\n {10}echo "OURO_NPM_BEFORE_FILE=\$RUNNER_TEMP\/npm-before" >> "\$GITHUB_ENV"\n {10}echo "\$GITHUB_WORKSPACE\/scripts\/npm-cutoff" >> "\$GITHUB_PATH"$/m);
  assert.match(readFileSync(join(root, "scripts/install-test.sh"), "utf8"), /^export npm_config_before="\$\{npm_config_before:-\$\(date -u -d '1 day ago' /m);
  const themeInstall = readFileSync(join(root, "site/scripts/theme-install-test.sh"), "utf8");
  assert.match(themeInstall, /^export npm_config_before="\$\{npm_config_before:-\$\(date -u -d '1 day ago' /m);
  assert.match(themeInstall, /^export PATH="\$root\/scripts\/npm-cutoff:\$PATH" OURO_NPM_BEFORE_FILE=/m);
});

/** ci.yml's jobs, by name, each the text of its block. */
const ciJobs = () =>
  Object.fromEntries(
    workflow("ci.yml")
      .split("\njobs:\n")[1]
      .split(/\n(?= {2}[\w-]+:\n)/)
      .map((block) => [block.match(/^ {2}([\w-]+):/)[1], block]),
  );

/** The `run: |` script of the step with this name in a job's block, de-indented. */
const stepScript = (block, name) => {
  const start = block.search(new RegExp(`^ {6}(- | {2})name: ${name.replace(/[?]/g, "\\$&")}\n`, "m"));
  assert.notEqual(start, -1, `no step named ${name}`);
  const lines = block.slice(start).split("        run: |\n")[1].split("\n");
  const end = lines.findIndex((line) => line !== "" && !line.startsWith(" ".repeat(10)));
  return lines.slice(0, end === -1 ? undefined : end).map((line) => line.slice(10)).join("\n");
};

/** Runs a step's script under bash -e with stand-ins for pnpm and node, returning what it called and wrote. */
function runStep(script, env, { nodeStatus = 0, bins = [] } = {}) {
  const scratch = join(root, ".tmp");
  mkdirSync(scratch, { recursive: true });
  const dir = mkdtempSync(join(scratch, "ci-step-"));
  const output = join(dir, "output.txt");
  writeFileSync(output, "");
  const result = spawnSync("bash", ["-e", "-o", "pipefail", "-c", `
    pnpm() { printf 'CALL pnpm %s\\n' "$*" >&2; printf 'OURO_STORIES=%s\\n' "\${OURO_STORIES-unset}" >&2; }
    node() {
      # Reads its input as node would, so a step that pipes into node never loses its writer to SIGPIPE under pipefail (#2175).
      cat > /dev/null
      printf 'CALL node %s\\n' "$*" >&2
      case "$2" in
        stories) echo checkbox ;;
        e2e) if [ "$1" = scripts/shard.mjs ] && [ -n "\${SHARD_SPECS+set}" ]; then echo "$SHARD_SPECS"; else echo "registry/ouro/e2e/ouro/checkbox.spec.ts site/e2e/"; fi ;;
        sweeps) echo site/e2e/home.spec.ts ;;
        installs|heavy) [ -z "\${TIER_RUN-}" ] || echo "run=$TIER_RUN" >> "$GITHUB_OUTPUT" ;;
        plan) printf 'full=false\\ncomponents=checkbox\\n' >> "$GITHUB_OUTPUT" ;;
      esac
      return "$NODE_STATUS"
    }
    ${script}
  `], { cwd: root, encoding: "utf8", env: sandboxEnv({ ...env, GITHUB_OUTPUT: output, NODE_STATUS: String(nodeStatus) }, bins) });
  return { status: result.status, stdout: result.stdout, calls: result.stderr, output: Object.fromEntries(readFileSync(output, "utf8").trim().split("\n").filter(Boolean).map((line) => line.split(/=(.*)/).slice(0, 2))) };
}

test("the coverage job downloads the shards' coverage and motion while pnpm installs, and fails when either download does", () => {
  const job = ciJobs().coverage;
  const start = job.indexOf("name: Start the shard artifact downloads");
  const install = job.indexOf("run: pnpm i --frozen-lockfile");
  const waited = job.indexOf("name: Shard artifacts downloaded");
  assert.ok(start !== -1 && start < install && install < waited && waited < job.indexOf("name: Browser test coverage"), "the downloads start before the install, and are waited for after it, before the merge");
  assert.doesNotMatch(job, /run: node scripts\/download-newest-artifacts\.mjs/, "no download waits for the install to finish");
  const scripts = stepScript(job, "Start the shard artifact downloads") + "\n" + stepScript(job, "Shard artifacts downloaded");
  const scratch = scratchDir("ouro-coverage-downloads-");
  const bin = join(scratch, "bin");
  mkdirSync(bin);
  // A stand-in for node: it records the download and fails it for the prefix in $FAIL_PREFIX.
  writeFileSync(join(bin, "node"), `#!/usr/bin/env bash\nmkdir -p "$3"\necho "downloaded $2 into $3"\n[ "$2" != "\${FAIL_PREFIX-}" ]\n`);
  chmodSync(join(bin, "node"), 0o755);
  const run = (temp, env = {}) => mkdirSync(temp) ?? spawnSync("bash", ["-e", "-c", scripts], { cwd: root, encoding: "utf8", env: sandboxEnv({ ...env, RUNNER_TEMP: temp }, [bin]) });
  const passed = run(join(scratch, "pass"));
  assert.equal(passed.status, 0, passed.stderr);
  for (const kind of ["coverage", "motion"]) {
    assert.match(passed.stdout, new RegExp(`downloaded ${kind}-browser- into ${join(scratch, "pass", kind)}`));
    assert.ok(existsSync(join(scratch, "pass", kind)));
  }
  for (const kind of ["coverage", "motion"]) {
    const failed = run(join(scratch, `fail-${kind}`), { FAIL_PREFIX: `${kind}-browser-` });
    assert.equal(failed.status, 1, kind);
    assert.match(failed.stdout, new RegExp(`^::error::The ${kind}-browser- artifacts did not download`, "m"));
  }
});

// A pull request or merge group into main resolves its base commit (HEAD^1 or merge_group.base_sha);
// everything else, and any unresolved merge_group base, leaves ref empty so every planning step fails
// closed to the full suite.
test("CI's plan resolves a diff base only for pull requests and merge groups into main, failing closed when a merge_group base cannot be fetched", () => {
  const baseStep = stepScript(ciJobs().plan, "Base commit for planning");
  const headSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const otherSha = "1234567890abcdef1234567890abcdef12345678";
  assert.deepEqual(runStep(baseStep, { EVENT: "pull_request", BASE_REF: "main", HEAD_REF: "feature" }).output, { ref: "HEAD^1" });
  assert.deepEqual(runStep(baseStep, { EVENT: "merge_group", QUEUE_BASE: headSha, QUEUE_BASE_REF: "refs/heads/main" }).output, { ref: headSha });
  for (const env of [
    { EVENT: "pull_request", BASE_REF: "main", HEAD_REF: "release/v1.1.0" },
    { EVENT: "pull_request", BASE_REF: "release/v1.1.0", HEAD_REF: "fix" },
    { EVENT: "push", BASE_REF: "", HEAD_REF: "" },
    { EVENT: "workflow_dispatch", BASE_REF: "", HEAD_REF: "" },
    { EVENT: "merge_group", QUEUE_BASE: "", QUEUE_BASE_REF: "refs/heads/main" },
    { EVENT: "merge_group", QUEUE_BASE: "not-a-sha", QUEUE_BASE_REF: "refs/heads/main" },
    { EVENT: "merge_group", QUEUE_BASE: headSha, QUEUE_BASE_REF: "refs/heads/release/v1.1.0" },
  ]) {
    assert.deepEqual(runStep(baseStep, env).output, {}, JSON.stringify(env));
  }
  // A multi-PR merge group whose base_sha is outside fetch-depth: 2 fetches it shallowly; a failed fetch fails closed.
  const scratch = scratchDir("ouro-base-step-");
  const stub = (fetchExit) => {
    const bin = join(scratch, `bin-${fetchExit}`);
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, "git"), `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> "${bin}/git.log"\nif [ "$1" = cat-file ]; then exit 1; fi\nexit ${fetchExit}\n`, { mode: 0o755 });
    return bin;
  };
  const okBin = stub(0);
  const fetched = runStep(baseStep, { EVENT: "merge_group", QUEUE_BASE: otherSha, QUEUE_BASE_REF: "refs/heads/main" }, { bins: [okBin] });
  assert.equal(fetched.status, 0);
  assert.deepEqual(fetched.output, { ref: otherSha });
  assert.match(readFileSync(join(okBin, "git.log"), "utf8"), new RegExp(`^fetch --no-tags --depth=1 origin ${otherSha}$`, "m"));
  const failBin = stub(1);
  const failed = runStep(baseStep, { EVENT: "merge_group", QUEUE_BASE: otherSha, QUEUE_BASE_REF: "refs/heads/main" }, { bins: [failBin] });
  assert.equal(failed.status, 0);
  assert.deepEqual(failed.output, {});
  assert.match(failed.stdout, /::warning title=Merge queue planning::/);
  rmSync(scratch, { recursive: true, force: true });
});

// A pull request or merge group into main with a resolved BASE runs the tests its change can affect
// (scripts/test-impact.mjs); everything else runs every test, and every required check reports either way.
for (const [event, ref, baseRef, headRef, base, expected] of [
  ["pull_request", "refs/pull/9/merge", "main", "feature", "HEAD^1", "planned"],
  ["merge_group", "refs/heads/gh-readonly-queue/main/pr-9-abc", "", "", "abc123", "planned"],
  ["pull_request", "refs/pull/9/merge", "main", "release/v1.1.0", "", "full"],
  ["pull_request", "refs/pull/9/merge", "release/v1.1.0", "fix", "", "full"],
  ["push", "refs/heads/main", "", "", "", "full"],
  ["merge_group", "refs/heads/gh-readonly-queue/main/pr-9-abc", "", "", "", "full"],
  ["workflow_dispatch", "refs/heads/main", "", "", "", "full"],
  ["workflow_dispatch", "refs/heads/release/v1.1.0", "", "", "", "full"],
]) {
  test(`CI's plan: ${event} ${headRef || ref}${baseRef ? ` into ${baseRef}` : ""}${base ? ` (${base})` : ""} runs ${expected === "full" ? "everything" : "what the change can affect"}`, () => {
    const { status, calls, output } = runStep(stepScript(ciJobs().plan, "Plan the tests"), { EVENT: event, REF: ref, BASE_REF: baseRef, BASE: base });
    assert.equal(status, 0, calls);
    if (expected === "full") {
      assert.deepEqual(output, { full: "true" });
      assert.doesNotMatch(calls, /CALL node/);
    } else {
      assert.match(calls, new RegExp(`^CALL node scripts/test-impact\\.mjs plan ${base.replace(/\^/g, "\\^")} HEAD$`, "m"));
      assert.deepEqual(output, { full: "false", components: "checkbox" });
    }
  });
}

test("a pull request into main skips the install test or the heavy tier only when the plan proves the change cannot reach it", () => {
  const tiers = stepScript(ciJobs().plan, "Can the change reach the install test or the heavy tier?");
  const scoped = { BASE: "HEAD^1" };
  // The relevance script says run=false for both: only then does a tier skip (pull_request or merge_group).
  assert.deepEqual(runStep(tiers, { ...scoped, TIER_RUN: "false" }).output, { installs: "skip", heavy: "skip" });
  assert.match(runStep(tiers, { ...scoped, TIER_RUN: "false" }).calls, /^CALL node scripts\/ci-relevance\.mjs installs HEAD\^1 HEAD$/m);
  assert.match(runStep(tiers, { ...scoped, TIER_RUN: "false" }).calls, /^CALL node scripts\/ci-relevance\.mjs heavy HEAD\^1 HEAD$/m);
  assert.match(runStep(tiers, { BASE: "deadbeef", TIER_RUN: "false" }).calls, /^CALL node scripts\/ci-relevance\.mjs installs deadbeef HEAD$/m);
  // A run=true, no answer, or a script that fails all run the tier.
  for (const env of [{ TIER_RUN: "true" }, {}]) assert.deepEqual(runStep(tiers, { ...scoped, ...env }).output, { installs: "here", heavy: "here" });
  assert.deepEqual(runStep(tiers, { ...scoped, TIER_RUN: "false" }, { nodeStatus: 1 }).output, { installs: "here", heavy: "here" });
  // Without a resolved BASE (push, workflow_dispatch, release branch, or unresolved merge_group base), both tiers run.
  const unscoped = runStep(tiers, { BASE: "", TIER_RUN: "false" });
  assert.deepEqual(unscoped.output, { installs: "here", heavy: "here" });
  assert.doesNotMatch(unscoped.calls, /CALL node/);
  // No job waits on a queue, and nothing skips by a workflow-level paths filter.
  const text = readFileSync(join(root, ".github/workflows/ci.yml"), "utf8");
  assert.doesNotMatch(text, /outputs\.(installs|heavy) [!=]= 'queue'/);
  assert.doesNotMatch(text, /heavy-queued/);
  assert.doesNotMatch(text.split("\njobs:")[0], /^\s+paths(-ignore)?:/m);
});

test("CI's plan runs everything when planning fails", () => {
  const { status, stdout, output } = runStep(stepScript(ciJobs().plan, "Plan the tests"), { EVENT: "pull_request", REF: "refs/pull/9/merge", BASE_REF: "main", BASE: "HEAD^1" }, { nodeStatus: 1 });
  assert.equal(status, 0);
  assert.equal(output.full, "true");
  assert.match(stdout, /::warning::Could not plan the tests, so everything runs/);
});

test("the plan's merge commit has its base: the checkout fetches the merge commit's parents", () => {
  assert.match(ciJobs().plan, /- uses: actions\/checkout@[0-9a-f]{40} # v[\d.]+\n {8}with:\n {10}persist-credentials: false\n(?: {10}#.*\n)* {10}fetch-depth: 2\n/);
});

test("the plan checks new lock entries against the pull request parent or the merge group base", () => {
  const { plan } = ciJobs();
  assert.match(plan, /if: github\.event_name == 'pull_request' \|\| github\.event_name == 'merge_group'\n +env:\n +BASE: \$\{\{ github\.event\.merge_group\.base_sha \|\| 'HEAD\^1' \}\}\n +run: node scripts\/lockfile-age\.mjs "\$BASE"/);
  assert.ok(plan.indexOf("Base commit for planning") < plan.indexOf("node scripts/lockfile-age.mjs"));
});

test("a push to main whose tree already passed runs only install-github", () => {
  const jobs = ciJobs();
  assert.match(jobs.plan, /^ {6}- id: tested\n {8}name: Has this tree already passed\?\n {8}if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'\n {8}timeout-minutes: 5\n {8}continue-on-error: true\n/m);
  // It waits up to 3 minutes for the merged pull request's run to finish, within the step's 5 and the plan's 15 on a push, which keeps its 10 besides.
  assert.match(jobs.plan, /^ {8}run: node scripts\/ci-proof\.mjs "\$GITHUB_SHA" --wait 180$/m);
  assert.match(jobs.plan, /^ {4}timeout-minutes: \$\{\{ github\.event_name == 'pull_request' && 20 \|\| 15 \}\}$/m);
  assert.match(jobs.plan, /^ {6}tested: \$\{\{ steps\.tested\.outputs\.tested \}\}$/m);
  assert.match(jobs.plan, /^ {6}tree: \$\{\{ steps\.tree\.outputs\.tree \}\}$/m);
  assert.match(jobs.plan, /^ {8}run: echo "tree=\$\(git rev-parse 'HEAD\^\{tree\}'\)" >> "\$GITHUB_OUTPUT"$/m);
  assert.match(jobs.plan, /^ {4}permissions:\n {6}actions: read\n {6}contents: read\n {6}pull-requests: read/m);
  // A proven push installs nothing for the plan either.
  assert.match(readFileSync(join(dir, "ci.yml"), "utf8").split("\n  checks:\n")[0], /^ {6}- if: steps\.tested\.outputs\.tested != 'true'\n {8}id: install\n/m);
  // Every job but the plan, the GitHub install, the release-only install, install prep (which saves the prepared app), fail-fast and fresh-main (pull
  // requests only) and tree-proof skips on it, gates included; browser-fallback waits on
  // the coverage job. Nothing else reads it.
  const condition = (block) => block.match(/^ {4}if: (.+)$/m)?.[1];
  const skipping = Object.keys(jobs).filter((id) => [untested, queuedInstalls, browserRuns, quarantinedFilesRuns, mutationRuns, heavyRuns, designRuns, feelGateRuns, laneRuns, checkNodeRuns, themesRuns].includes(condition(jobs[id])));
  assert.deepEqual(skipping.sort(), Object.keys(jobs).filter((id) => !["plan", "install-github", "install-latest", ...installPreps, "browser-fallback", "fail-fast", "fresh-main", "tree-proof", "yield"].includes(id)).sort());
  assert.match(jobs["browser-fallback"], /^ {4}needs: \[plan, coverage\]$/m);
  assert.doesNotMatch(jobs["install-github"], /tested/);
  for (const id of skipping) assert.match(jobs[id], /^ {4}needs: \[plan[\],]/m, `${id} needs the plan`);
  const runs = (tested) => runInNewContext(untested.slice(4, -3).replace("!cancelled()", "true").replace("needs.plan.outputs.tested", "value"), { value: tested });
  // A plan that failed or never ran leaves the output empty: everything runs.
  assert.deepEqual(["", "true"].map(runs), [true, false]);
});

test("a pull request's run reports tree-proof, named for its tree, only when its plan left nothing out and every job passed", async () => {
  const jobs = ciJobs();
  const block = jobs["tree-proof"];
  const { PREFIX } = await import("./ci-proof.mjs");
  assert.equal(block.match(/^ {4}name: (.+)$/m)?.[1], `${PREFIX}\${{ needs.plan.outputs.tree }}`);
  // It waits on what ci-budget waits on but the jobs that run only off a pull request and fresh-main, which tests a newer main.
  const needsOf = (id) => jobs[id].match(/^ {4}needs: \[([^\]]*)\]$/m)[1].split(",").map((need) => need.trim());
  assert.deepEqual(needsOf("tree-proof").sort(), needsOf("ci-budget").filter((id) => !["fresh-main", "install-github", "install-latest"].includes(id)).sort());
  const expression = block.match(/^ {4}if: \$\{\{ (.+) \}\}$/m)[1];
  // Every need is checked by name: a job's if: counts the jobs above its needs in needs.*.result too, so a skipped
  // fallback shard upstream would make !contains(needs.*.result, 'skipped') false on every run.
  assert.doesNotMatch(expression, /needs\.\*/);
  for (const id of needsOf("tree-proof")) assert.ok(expression.includes(`needs.${id}.result == 'success'`), id);
  const reports = ({ event = "pull_request", results = {}, plan = {}, fallback = "false" } = {}) =>
    runInNewContext(
      expression
        .replace("!cancelled()", "true")
        .replace("github.event_name", "event")
        .replace(/needs\.([\w-]+)\.result == '(\w+)'/g, "(results['$1'] ?? 'success') === '$2'")
        .replace(/needs\.plan\.outputs\.(\w+)/g, "plan.$1")
        .replace("needs.ci.outputs.fallback", "fallback"),
      { event, results, plan: { tree: "t", full: "true", browser: "true", design: "true", installs: "here", heavy: "here", quarantined_files: "true", ...plan }, fallback },
    );
  assert.equal(reports(), true);
  // When no live whole-file quarantine entry exists, plan skips quarantined-files and tree-proof still reports.
  assert.equal(reports({ results: { "quarantined-files": "skipped" }, plan: { quarantined_files: "false" } }), true);
  assert.equal(reports({ results: { "quarantined-files": "skipped" }, plan: { quarantined_files: "true" } }), false);
  // A plan that failed leaves its outputs empty: no tree, no proof.
  assert.equal(reports({ plan: { tree: "" } }), false);
  for (const plan of [{ full: "false" }, { browser: "false" }, { design: "false" }, { installs: "skip" }, { heavy: "skip" }, { installs: "" }, { heavy: "" }]) assert.equal(reports({ plan }), false, JSON.stringify(plan));
  for (const result of ["failure", "cancelled", "skipped"]) for (const id of needsOf("tree-proof")) assert.equal(reports({ results: { [id]: result } }), false, `${id} ${result}`);
  assert.equal(reports({ fallback: "true" }), false);
  for (const event of ["push", "merge_group", "workflow_dispatch"]) assert.equal(reports({ event }), false, event);
  // It reads nothing and runs nothing but its notice.
  assert.doesNotMatch(block, /checkout|permissions/);
});

test("every job that reads the plan runs whatever happened to it, and runs everything unless it says full=false", () => {
  const jobs = ciJobs();
  // ci-budget reads it too, in its step's env (the budget job's own test).
  const readers = Object.keys(jobs).filter((name) => /^ {6}FULL: \$\{\{ needs\.plan\.outputs\.full/m.test(jobs[name]));
  assert.deepEqual(readers.sort(), ["browser", "conformance-shard", "coverage", "e2e-shard", "install-shard", "subsets", "themes-shard"]);
  for (const name of readers) {
    // install-shard also waits for the merge queue on a pull request (installs=queue, the install test's own test).
    const condition = name === "install-shard" ? queuedInstalls : name === "themes-shard" ? themesRuns : name === "browser" || name === "subsets" ? browserRuns : [...heavyJobs.filter((id) => id !== "themes"), "latency-shard", "e2e-shard", "sweep-shard"].includes(name) ? heavyRuns : untested;
    const needs = jobs[name].match(new RegExp(`^ {4}needs: \\[([^\\]]*)\\]\\n {4}if: ${condition.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m"))?.[1].split(",").map((need) => need.trim());
    assert.ok(needs?.includes("plan"), `${name} needs plan and runs unless the run was cancelled`);
    const full = jobs[name].match(/^ {6}FULL: \$\{\{ (.+) \}\}$/m)?.[1];
    assert.equal(full, "needs.plan.outputs.full != 'false'", name);
    // A plan that failed or never ran leaves the output empty: everything runs.
    for (const [value, expected] of [["", true], ["true", true], ["false", false]]) {
      assert.equal(runInNewContext(full.replace("needs.plan.outputs.full", "value"), { value }), expected, `${name} with full=${JSON.stringify(value)}`);
    }
  }
});

/** The values of a matrix key in a job's block, or undefined. */
const matrixValues = (block, key) =>
  (block.match(new RegExp(`^ {8}${key}: \\[([^\\]]*)\\]$`, "m")) ?? block.match(new RegExp(`^ {8}${key}: \\$\\{\\{ fromJSON\\(needs\\.plan\\.outputs\\.full != 'false' && '\\[([^\\]]*)\\]' \\|\\| needs\\.plan\\.outputs\\.\\w+ \\|\\| '\\[[^\\]]*\\]'\\) \\}\\}$`, "m")) ?? block.match(new RegExp(`^ {8}${key}: \\$\\{\\{ fromJSON\\((?:needs\\.plan\\.outputs\\.\\w+ \\|\\| )?\\(?github\\.event_name == 'pull_request'(?: \\|\\| github\\.event_name == 'merge_group'\\))?(?: && !startsWith\\(github\\.head_ref, 'release/'\\))? && '\\[([^\\]]*)\\]' \\|\\| '\\[[^\\]]*\\]'\\) \\}\\}$`, "m")) ?? block.match(new RegExp(`^ {8}${key}: \\$\\{\\{ fromJSON\\(needs\\.plan\\.outputs\\.\\w+ \\|\\| '\\[([^\\]]*)\\]'\\) \\}\\}$`, "m")))?.[1]
    .split(",")
    .map((value) => value.trim().replace(/^"(.*)"$/, "$1"));

/** Every name a job's checks report: its name with each combination of its matrix, less the excluded ones. */
function checkNames(block, id) {
  let name = block.match(/^ {4}name: (.+)$/m)?.[1] ?? id;
  // Actions appends the matrix tuple to a static name, even for a single combination (run 50513215327).
  const matrix = block.match(/^ {6}matrix:\n((?: {8}.*\n)+)/m)?.[1];
  if (matrix && !name.includes("${{")) {
    const fields = [...matrix.matchAll(/^ {8}(\w+): /gm)].map(([, key]) => `\${{ matrix.${key} }}`);
    name += ` (${fields.join(", ")})`;
  }
  const keys = [...name.matchAll(/\$\{\{ matrix\.(\w+) \}\}/g)].map((match) => match[1]);
  let combinations = [{}];
  for (const key of keys) combinations = combinations.flatMap((combination) => (matrixValues(block, key) ?? []).map((value) => ({ ...combination, [key]: value })));
  const excluded = [...(block.split(/^ {8}exclude:\n/m)[1] ?? "").matchAll(/^ {10}- (\w+): (\S+)\n {12}(\w+): (\S+)$/gm)].map(([, k1, v1, k2, v2]) => ({ [k1]: v1, [k2]: v2 }));
  combinations = combinations.filter((combination) => !excluded.some((exclusion) => Object.entries(exclusion).every(([key, value]) => combination[key] === value)));
  return combinations.map((combination) => keys.reduce((text, key) => text.replace(`\${{ matrix.${key} }}`, combination[key]), name).replace("${{ (github.event_name == 'pull_request' || github.event_name == 'merge_group') && 10 || 3 }}", "10").replace("${{ (github.event_name == 'pull_request' || github.event_name == 'merge_group') && 36 || 6 }}", "24").replace("${{ needs.plan.outputs.full != 'false' && 22 || needs.plan.outputs.browser_shard_count || 22 }}", "22").replace("${{ needs.plan.outputs.full != 'false' && 13 || needs.plan.outputs.install_shard_count || 13 }}", "13").replace("${{ strategy.job-total }}", String(Math.max(...keys.map((key) => matrixValues(block, key).length))))); // a pull request's count: the names the ruleset requires
}

/** The condition of every job a push whose tree already passed skips (the plan's `tested`, scripts/ci-proof.mjs). */
const untested = "${{ !cancelled() && needs.plan.outputs.tested != 'true' }}";

/** The install test's jobs (not its gates): they also skip on a pull request that changes nothing the install test reads (the plan's `installs`). */
const preppedInstalls = (id) => {
  const checksOnly = "(github.event_name == 'pull_request' || github.event_name == 'merge_group') && !startsWith(github.head_ref, 'release/')";
  const mode = id === "install-prep-vega" ? ` && ${checksOnly}` : id === "install-prep-vega-full" ? ` && !(${checksOnly})` : "";
  return `\${{ !cancelled() && needs.plan.outputs.installs != 'skip'${mode} }}`;
};
const queuedInstalls = "${{ !cancelled() && needs.plan.outputs.tested != 'true' && needs.plan.outputs.installs != 'skip' }}";

/** The browser shards': they also skip on a pull request that changes nothing they read (the plan's `browser`). */
const browserRuns = "${{ !cancelled() && needs.plan.outputs.tested != 'true' && needs.plan.outputs.browser != 'false' }}";
const quarantinedFilesRuns = "${{ !cancelled() && needs.plan.outputs.tested != 'true' && needs.plan.outputs.browser != 'false' && needs.plan.outputs.quarantined_files != 'false' }}";

/** The heavy tier's jobs: on a pull request that changes nothing they read (the plan's heavy=skip) they skip, and a job without a matrix reports skipped, which a required check accepts; they run everywhere else. */
const heavyJobs = ["themes", "visual", "theme-install", "latency", "lighthouse"];
const heavyRuns = "${{ !cancelled() && needs.plan.outputs.tested != 'true' && needs.plan.outputs.heavy != 'skip' }}";

/** The design shards': they also skip on a pull request that changes nothing the site build or Ouro check reads (the plan's `design`). */
const themesRuns = "${{ !cancelled() && needs.plan.outputs.tested != 'true' && needs.plan.outputs.heavy != 'skip' && (needs.plan.outputs.full != 'false' || needs.plan.outputs.rendered != '') }}";
const designRuns = "${{ !cancelled() && needs.plan.outputs.tested != 'true' && needs.plan.outputs.design != 'false' }}";

/** The Feel gate's jobs: they also skip on a pull request whose change no story renders (the plan's `feel_gate`). */
const feelGateRuns = "${{ !cancelled() && needs.plan.outputs.tested != 'true' && needs.plan.outputs.feel_gate != 'false' }}";

/** The mutation shards': they also skip when the plan counts none (no changed path is runtime source). */
const mutationRuns = "${{ !cancelled() && needs.plan.outputs.tested != 'true' && needs.mutation-plan.outputs.count != '0' }}";

test("the yield job's timeout is above the hard cap it waits to, so a starved merge group delays a pull request and never cancels it", () => {
  const ci = rawWorkflows.find(({ file }) => file === "ci.yml").text;
  const job = ci.slice(ci.indexOf("\n  yield:"), ci.indexOf("\n  plan:"));
  const cap = Number(job.match(/YIELD_HARD_CAP_MINUTES: (\d+)/)?.[1]);
  const timeout = Number(job.match(/timeout-minutes: (\d+)/)?.[1]);
  assert.ok(cap > 0, "the yield step sets its hard cap");
  assert.ok(timeout > cap, `the yield job's timeout (${timeout}) must exceed YIELD_HARD_CAP_MINUTES (${cap})`);
});

/** The screen-reader lane (sr-yield and screen-reader): a pull request from this repository whose change reaches a spec, which the plan's screen_reader names. */
const checkNodeRuns = "${{ !cancelled() && needs.plan.outputs.tested != 'true' && needs.plan.outputs.check_node != 'false' }}";
const laneRuns = "${{ !cancelled() && github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository && needs.plan.outputs.screen_reader != 'none' }}";

/** The checks the main ruleset requires (ruleset 24881709, .github/required-checks.json). */
const requiredChecks = JSON.parse(readFileSync(join(root, ".github/required-checks.json"), "utf8"));

test("every required check is still a job that reports, under the name the ruleset requires", () => {
  const jobs = ciJobs();
  const names = new Map();
  for (const [id, block] of Object.entries(jobs)) {
    // heavy-queued reports the heavy tier's checks under their own names, on the pull requests where those skip.
    if (id === "heavy-queued") continue;
    for (const name of checkNames(block, id)) {
      assert.ok(!names.has(name), `${name} is reported by both ${names.get(name)} and ${id}`);
      names.set(name, id);
    }
    // A job a required check names never skips itself on a pull request or in the merge queue: at
    // most it runs whatever its needs did, and skips only on a push whose tree already passed.
    const condition = block.match(/^ {4}if: (.+)$/m)?.[1];
    // browser-fallback is no required check: it runs only when the coverage job asks, and the ci check fails when it then did not pass.
    // browser is no required check either: the ci check holds it, and passes its skip only when the plan asked for it.
    if (!["fail-fast", "install-github", "install-latest", "plan", "yield", "browser-fallback", "fresh-main", "tree-proof"].includes(id)) assert.ok(!condition || condition === (installPreps.includes(id) ? preppedInstalls(id) : id === "install-shard" || installChecks.includes(id) || id === "install-upgrade" || id === "install-current" ? queuedInstalls : id === "browser" || id === "subsets" ? browserRuns : id === "quarantined-files" ? quarantinedFilesRuns : id === "design" || id === "site-build" ? designRuns : id === "check-node" || id === "check-node-merge" ? checkNodeRuns : id === "themes-shard" ? themesRuns : id === "feel-gate" ? feelGateRuns : id === "mutation-shard" ? mutationRuns : id === "sr-yield" || id === "screen-reader" ? laneRuns : [...heavyJobs.filter((job) => job !== "themes"), "latency-shard", "e2e-shard", "sweep-shard"].includes(id) ? heavyRuns : untested), `${id} has if: ${condition}`);
  }
  // The heavy tier: every check its jobs report is required. On a pull request that leaves them to
  // the merge queue, a job without a matrix reports skipped under its own name, which a required
  // check accepts, and the themes shards are no required check, only the themes check over them.
  for (const id of heavyJobs) for (const name of checkNames(jobs[id], id)) assert.ok(requiredChecks.includes(name), `${name} is required`);
  for (const id of heavyJobs) assert.doesNotMatch(jobs[id].match(/^ {4}name: (.+)$/m)?.[1] ?? "", /matrix/, id);
  // GitHub reports a skipped job whose name is only an expression under the bare expression
  // ("matrix.check"), which no job's name matches, so the budget would fail it as unmatched.
  for (const [id, block] of Object.entries(jobs)) assert.doesNotMatch(block.match(/^ {4}name: (.+)$/m)?.[1] ?? id, /^\$\{\{[^}]*\}\}$/, `${id}'s name has text besides an expression`);
  assert.match(jobs.plan, /^ {6}heavy: \$\{\{ steps\.tiers\.outputs\.heavy \}\}$/m);
  // The checks of the other workflows that run on a pull request and in the merge queue (conformance exemptions).
  for (const { file, text } of workflows.filter((entry) => entry.file !== "ci.yml" && /^ {2}pull_request:/m.test(entry.text) && /^ {2}merge_group:/m.test(entry.text))) {
    for (const [, name] of text.matchAll(/^ {4}name: (.+)$/gm)) names.set(name, file);
  }
  // The ruleset's required checks, which the claims check also reads (verify:ciJob accepts only these).
  for (const check of requiredChecks) assert.ok(names.has(check), `${check} is not among ${[...names.keys()].join(", ")}`);
  // ruleset 24881709 requires these; required-checks.yml holds the file to the live rules.
  for (const check of ["Feel corners", "ci-budget", "conformance", "conformance exemptions", "mutation"]) assert.ok(requiredChecks.includes(check), check);
  const installShards = shardCount(jobs["install-shard"]);
  const installs = ["shadcn, nova", "ouro, nova"].flatMap((app) => Array.from({ length: installShards }, (_, index) => `install (${app}, ${index + 1}/${installShards})`));
  assert.deepEqual(checkNames(jobs["install-shard"], "install-shard"), installs);
  // conformance and mutation report under the names the ruleset will require once this workflow is on main.
  for (const check of ["conformance", "mutation"]) assert.ok(names.has(check), `${check} is not among ${[...names.keys()].join(", ")}`);
});

test("the required ci job runs the claims ratchet on a pull request, against its base, with its description", () => {
  const block = ciJobs().checks;
  const step = block.slice(block.search(/^ {6}- name: Claims\n/m)).split(/\n {6}- /)[0];
  assert.match(step, /^ {10}PR_BODY: \$\{\{ github\.event\.pull_request\.body \}\}$/m);
  const script = `git() { printf 'CALL git %s\\n' "$*" >&2; }\n${stepScript(block, "Claims")}`;
  const pull = runStep(script, { BASE_REF: "main", GITHUB_SHA: "f00d" });
  assert.equal(pull.status, 0);
  assert.match(pull.calls, /^CALL git fetch --no-tags --depth=2 origin f00d\nCALL node scripts\/claims\.mjs ratchet\nCALL node scripts\/real-clock-ratchet\.mjs\nCALL node scripts\/headroom-ratchet\.mjs\nCALL node scripts\/patch-guard\.mjs\nCALL pnpm claims:check --network=changed$/m);
  // Against the merge's first parent, main as GitHub merged the pull request into it, never main's tip, which may have
  // moved since: its changes would read as the pull request's (#726).
  const exemptions = workflow("claims.yml").slice(workflow("claims.yml").search(/^ {6}- name: Exemptions against the base\n/m));
  for (const name of ["CLAIMS_BASE_REF", "REAL_CLOCK_BASE_REF", "HEADROOM_BASE_REF", "PATCH_GUARD_BASE_REF"]) {
    assert.doesNotMatch(step, new RegExp(`${name}="origin/`));
    assert.doesNotMatch(exemptions, new RegExp(`${name}="origin/`));
  }
  assert.match(exemptions, /git fetch --no-tags --depth=2 origin "\$GITHUB_SHA"\n {10}CLAIMS_BASE_REF="HEAD\^1" node scripts\/claims\.mjs ratchet\n {10}REAL_CLOCK_BASE_REF="HEAD\^1" node scripts\/real-clock-ratchet\.mjs\n {10}HEADROOM_BASE_REF="HEAD\^1" node scripts\/headroom-ratchet\.mjs/);
  assert.equal(step.match(/(?:CLAIMS|REAL_CLOCK|HEADROOM|PATCH_GUARD)_BASE_REF="HEAD\^1"/g)?.length, 5);
  // A failing ratchet fails the job.
  assert.notEqual(runStep(script, { BASE_REF: "main" }, { nodeStatus: 1 }).status, 0);
  assert.doesNotMatch(runStep(script, { BASE_REF: "" }).calls, /ratchet/);
  assert.ok(JSON.parse(readFileSync(join(root, ".github/required-checks.json"), "utf8")).includes("ci"));
});

test("the claims, release note and exemption steps read a pull request's description as it is now, and the event's copy when GitHub does not answer", () => {
  // A re-run replays the event the run started with, so a description edited since reaches the checks only when read live:
  // when GitHub starts no run for an edit, a re-run is then enough, with no need to close and reopen the pull request.
  assert.match(ciJobs().checks, /^ {4}permissions:\n {6}contents: read\n {6}pull-requests: read\n/m);
  for (const file of ["claims.yml", "release-note.yml", "conformance-exemptions.yml"]) {
    assert.match(workflow(file), /^permissions:\n {2}contents: read\n {2}pull-requests: read\n/m, file);
  }
  const steps = [
    [ciJobs().checks, "Claims"],
    [workflow("claims.yml"), "Claims in the title and body"],
    [workflow("claims.yml"), "Exemptions against the base"],
    [workflow("release-note.yml"), "Release note against the base"],
    [workflow("conformance-exemptions.yml"), "Exemptions against the base"],
  ];
  for (const [block, name] of steps) {
    const read = (gh) =>
      runStep(`git() { :; }\ngh() { ${gh} }\nnode() { printf 'TEXT %s / %s\\n' "\${PR_TITLE-}" "$PR_BODY" >&2; }\npnpm() { node; }\n${stepScript(block, name)}`, {
        BASE_REF: "main",
        PR: "7",
        PR_TITLE: "Old title",
        PR_BODY: "from the event",
      });
    const live = read(`case "$*" in *title*) echo "New title" ;; *) echo "edited since" ;; esac;`);
    assert.equal(live.status, 0, `${name}: ${live.calls}`);
    assert.match(live.calls, /^TEXT .* \/ edited since$/m, name);
    assert.doesNotMatch(live.calls, /from the event/, name);
    const down = read("return 1;");
    assert.equal(down.status, 0, `${name}: ${down.calls}`);
    assert.match(down.calls, /^TEXT .* \/ from the event$/m, name);
  }
  const title = runStep(`gh() { case "$*" in *title*) echo "New title" ;; *) echo "edited since" ;; esac; }\npnpm() { printf 'TEXT %s\\n' "$PR_TITLE" >&2; }\n${stepScript(workflow("claims.yml"), "Claims in the title and body")}`, { PR: "7", PR_TITLE: "Old title" });
  assert.match(title.calls, /^TEXT New title$/m);
});

/** A matrix job's shard count, from its `shard` list, which must count 1 to n. */
function shardCount(block) {
  const shards = matrixValues(block, "shard").map(Number);
  assert.deepEqual(shards, shards.map((_, index) => index + 1));
  return shards.length;
}

test("each browser shard runs its share of every browser test, or of the reduced run, and the subsets jobs share out the installed subsets", () => {
  const block = ciJobs().browser;
  const count = shardCount(block);
  const planned = `\\$\\{\\{ needs\\.plan\\.outputs\\.full != 'false' && ${count} \\|\\| needs\\.plan\\.outputs\\.browser_shard_count \\|\\| ${count} \\}\\}`;
  assert.match(block, new RegExp(`^ {4}name: browser \\(\\$\\{\\{ matrix\\.shard \\}\\}/${planned}\\)$`, "m"));
  assert.match(block, new RegExp(`^ {6}SHARD: \\$\\{\\{ matrix\\.shard \\}\\}/${planned}$`, "m"));
  const script = stepScript(block, "Browser tests");
  const full = runStep(script, { FULL: "true", COMPONENTS: "", SHARD: "2/6" });
  assert.equal(full.status, 0);
  assert.match(full.calls, /^CALL pnpm exec vitest run --coverage --shard=2\/6$/m);
  const reduced = runStep(script, { FULL: "false", COMPONENTS: "checkbox,checkbox-group", SHARD: "2/6" });
  assert.match(reduced.calls, /^CALL node scripts\/test-impact\.mjs vitest checkbox,checkbox-group --shard 2\/6$/m);
  assert.doesNotMatch(reduced.calls, /CALL pnpm/);
  assert.doesNotMatch(block, /Coverage of installed subsets/);
  const sub = ciJobs().subsets;
  assert.equal(shardCount(sub), 2);
  assert.match(sub, /^ {4}name: subsets \(\$\{\{ matrix\.shard \}\}\/2\)$/m);
  assert.match(sub, /^ {6}SHARD: \$\{\{ matrix\.shard \}\}\/2$/m);
  const coverageStep = stepScript(sub, "Coverage of installed subsets");
  assert.match(sub, /JOB_ID: \$\{\{ job\.check_run_id \}\}/);
  assert.match(sub, /^ {6}actions: read/m);
  assert.match(coverageStep, /seconds=\$\(node scripts\/subset-watchdog-budget\.mjs\)/);
  assert.match(coverageStep, /unset GH_TOKEN\nscripts\/watchdog\.sh/);
  assert.match(coverageStep, /scripts\/watchdog\.sh "\$seconds" "\$RUNNER_TEMP\/watchdog\/report\.txt" node scripts\/subset-coverage\.mjs/);
  const subsets = coverageStep.replace(/^.*subset-watchdog-budget\.mjs.*\n/m, "").replace(/scripts\/watchdog\.sh "\$seconds" \S+ /, "");
  assert.match(runStep(subsets, { FULL: "true", SHARD: "2/2" }).calls, /^CALL node scripts\/subset-coverage\.mjs --shard 2\/2$/m);
  assert.match(runStep(subsets, { FULL: "false", COMPONENTS: "checkbox", SHARD: "2/2" }).calls, /^CALL node scripts\/subset-coverage\.mjs --touching checkbox --shard 2\/2$/m);
  // Its coverage and timings go up for the ci job and the next split.
  assert.match(block, /^ {10}name: coverage-browser-\$\{\{ matrix\.shard \}\}\n {10}path: coverage\/coverage-final\.json\n/m);
  assert.match(block, /^ {10}name: timings-browser-\$\{\{ matrix\.shard \}\}\n {10}path: \.tmp\/timings\/\n/m);
});

test("the script test shards run every file of pnpm test:scripts between them", async () => {
  const block = ciJobs().scripts;
  const count = shardCount(block);
  assert.match(block, /^ {6}SHARD: \$\{\{ matrix\.shard \}\}\/\$\{\{ strategy\.job-total \}\}$/m);
  assert.match(block, /^ {6}TIMINGS: \.tmp\/timings\/scripts-\$\{\{ matrix\.shard \}\}of\$\{\{ strategy\.job-total \}\}\.json$/m);
  assert.match(stepScript(block, "Script tests"), /^node scripts\/run-script-tests\.mjs --test-reporter=spec --test-reporter-destination=stdout --test-reporter=\.\/scripts\/timings-node-reporter\.mjs --test-reporter-destination="\$TIMINGS" \$\(node scripts\/shard\.mjs scripts "\$SHARD"\)$/m);
  const { readTimings, shardKeys } = await import("./shard.mjs");
  const all = Array.from({ length: count }, (_, index) => shardKeys(scriptTestFiles(), { index: index + 1, count }, readTimings("scripts"))).flat();
  assert.deepEqual(all.sort(), scriptTestFiles().sort());
});

test("the full-suite fallback runs in shards, in the same Playwright image, runner and setup as the browser shards, after the coverage job asks for it", () => {
  const jobs = ciJobs();
  const block = jobs["browser-fallback"];
  const container = (job) => job.match(/^ {4}container:\n(?: {6}.*\n)+/m)?.[0];
  assert.ok(container(jobs.browser));
  // Same image digest, user, zstd and system packages: the fonts and browsers the shards lay text out with.
  assert.equal(container(block), container(jobs.browser));
  assert.equal(block.match(/^ {4}runs-on: (.+)$/m)?.[1], jobs.browser.match(/^ {4}runs-on: (.+)$/m)?.[1]);
  assert.match(block, /^ {4}needs: \[plan, coverage\]$/m);
  assert.equal(block.match(/^ {4}if: (.+)$/m)?.[1], "${{ !cancelled() && needs.coverage.outputs.fallback == 'true' }}");
  // The whole suite, as a full run's browser shards run it, in more shards, since it starts only after them.
  const count = shardCount(block);
  assert.ok(count > shardCount(jobs.browser), "more fallback shards than browser shards");
  assert.match(block, new RegExp(`^ {4}name: browser fallback \\(\\$\\{\\{ matrix\\.shard \\}\\}/${count}\\)$`, "m"));
  assert.match(block, new RegExp(`^ {6}SHARD: \\$\\{\\{ matrix\\.shard \\}\\}/${count}$`, "m"));
  assert.equal(stepScript(block, "Browser tests"), 'pnpm exec vitest run --coverage --shard="$SHARD" || node scripts/quarantine.mjs shard');
  assert.match(stepScript(jobs.browser, "Browser tests"), /^ *pnpm exec vitest run --coverage --shard="\$SHARD" \|\| node scripts\/quarantine\.mjs shard$/m);
  assert.match(block, /^ {10}name: coverage-fallback-\$\{\{ matrix\.shard \}\}\n {10}path: coverage\/coverage-final\.json\n {10}if-no-files-found: error\n/m);
  // The coverage job decides, and only after every browser shard passed.
  const coverage = jobs.coverage;
  assert.match(coverage, /^ {4}needs: \[plan, browser\]$/m);
  const passed = stepScript(coverage, "Every browser shard passed");
  assert.equal(runStep(passed, { BROWSER: "success" }).status, 0);
  for (const result of ["failure", "cancelled", "skipped"]) assert.equal(runStep(passed, { BROWSER: result }).status, 1, result);
  assert.match(stepScript(coverage, "Browser test coverage"), /node scripts\/test-impact\.mjs coverage /);
});

test("a stalled design install times out before its retry, and the retry is bounded too", () => {
  const raw = rawWorkflows.find(({ file }) => file === "ci.yml").text;
  const design = raw.split("\n  design:\n")[1].split("\n  ci:\n")[0];
  assert.match(design, /- id: install\n {8}timeout-minutes: 5\n {8}run: pnpm i --frozen-lockfile\n {8}continue-on-error: true/);
  assert.match(design, /- if: steps\.install\.outcome == 'failure'\n {8}timeout-minutes: 5\n {8}run: pnpm i --frozen-lockfile/);
  const retry = design.split(/\n(?= {6}- )/).find((step) => /- if: steps\.install\.outcome == 'failure'/.test(step));
  assert.doesNotMatch(retry, /continue-on-error:/);
});

test("a stalled e2e install leaves time for its bounded retry and fails if that retry fails", () => {
  const raw = rawWorkflows.find(({ file }) => file === "ci.yml").text;
  const shard = raw.split("\n  e2e-shard:\n")[1].split("\n  sweep-shard:\n")[0];
  assert.match(shard, /- id: install\n {8}timeout-minutes: 5\n {8}run: pnpm i --frozen-lockfile\n {8}continue-on-error: true/);
  assert.match(shard, /- if: steps\.install\.outcome == 'failure'\n {8}timeout-minutes: 5\n {8}run: pnpm i --frozen-lockfile/);
  const retry = shard.split(/\n(?= {6}- )/).find((step) => /- if: steps\.install\.outcome == 'failure'/.test(step));
  assert.doesNotMatch(retry, /continue-on-error:/);
});

test("a pull request's fan-out waits on the yield job, so a merge group starved of runners goes first; a merge group, where the yield is skipped, still runs it", () => {
  const jobs = ciJobs();
  assert.match(jobs.yield, /^ {4}if: \$\{\{ github\.event_name == 'pull_request' \}\}$/m);
  // The runs measured on 2026-12-06: a full run's ~250 jobs, nearly all in these.
  for (const id of ["browser", "subsets", "quarantined-files", "e2e-shard", "sweep-shard", "latency-shard", "themes-shard", "conformance-shard", ...installPreps]) {
    assert.match(jobs[id], /^ {4}needs: \[plan, yield\]$/m, `${id} waits on the yield job`);
    assert.match(jobs[id], /^ {4}if: \$\{\{ !cancelled\(\) && /m, `${id} runs when the yield job is skipped`);
  }
});

test("a pull request's page sizes are judged on the built site beside the yield job, before its shards take runners, and the e2e shard still judges them", () => {
  const jobs = ciJobs();
  const build = jobs["site-build"];
  // One job in front of the ~230 that wait: a raise a few bytes off used to be read out of an e2e shard after they had run (#8009).
  assert.match(build, /^ {4}needs: \[plan\]$/m);
  assert.match(build, /^ {4}permissions:\n {6}contents: read\n {6}actions: read/m);
  const judge = build.split(/\n(?= {6}(?:- |#))/).find((step) => step.includes("size-early.mjs"));
  assert.match(judge, /^ {8}if: github\.event_name == 'pull_request' && needs\.plan\.outputs\.heavy != 'skip'$/m, "a change that skips the e2e shards skips this");
  assert.match(judge, /^ {10}GH_TOKEN: \$\{\{ github\.token \}\}\n {8}run: node scripts\/size-early\.mjs$/m);
  assert.doesNotMatch(judge, /continue-on-error/);
  const order = ["run: pnpm site:build", "size-early.mjs", "Brand audit of the built site"].map((text) => build.indexOf(text));
  assert.deepEqual(order, order.toSorted((a, b) => a - b));
  assert.match(jobs["e2e-shard"], /run: node scripts\/size-gate\.mjs base closure page-css shell-css/);
});

test("the design shards check the dist the site-build job builds from the same tree, named by that tree, and never build the site themselves", () => {
  const jobs = ciJobs();
  const treeName = /run: echo "name=site-dist-\$\(git rev-parse 'HEAD\^\{tree\}'\)" >> "\$GITHUB_OUTPUT"/;
  assert.match(jobs["site-build"], treeName);
  assert.match(jobs.design, treeName);
  assert.match(jobs["site-build"], /- run: pnpm site:build\n[^]*? {6}- name: Brand audit of the built site\n[^]*? {6}- name: Omit git-tracked brand art[^\n]*\n {8}run: rm -rf site\/dist\/brand\n {6}- id: tree\n/);
  assert.match(jobs["site-build"], /uses: \.\/\.github\/actions\/upload-artifact\n {8}with:\n {10}name: \$\{\{ steps\.tree\.outputs\.name \}\}\n {10}path: site\/dist\n/);
  assert.match(jobs.design, /download-artifact@[^\n]+\n {8}with:\n {10}name: \$\{\{ steps\.tree\.outputs\.name \}\}\n {10}path: site\/dist\n {6}- name: Restore git-tracked brand art[^\n]*\n {8}run: cp -al site\/public\/brand site\/dist\/brand\n/);
  assert.doesNotMatch(jobs.design, /site:build/);
  assert.match(jobs.design, /^ {4}needs: \[plan, yield, site-build\]$/m);
  // site-build needs no browser, so it runs directly on the runner without pulling the Playwright image.
  assert.equal(jobs["site-build"].match(/^ {4}runs-on: (.+)$/m)?.[1], queueRunnerPlain);
  assert.doesNotMatch(jobs["site-build"], /^ {4}container:/m);
  assert.equal(jobs["site-build"].match(/^ {4}if: (.+)$/m)[1], jobs.design.match(/^ {4}if: (.+)$/m)[1]);
});

test("the Feel gate sweeps the stories in Chromium and WebKit, fails only on its gated measures, and is part of the ci check, which passes its skip only when the plan asked", () => {
  const jobs = ciJobs();
  const block = jobs["feel-gate"];
  assert.match(block, /^ {4}needs: \[plan\]$/m);
  assert.equal(block.match(/^ {4}if: (.+)$/m)?.[1], feelGateRuns);
  assert.match(block, /^ {8}engine: \[chromium, webkit\]\n {8}shard: \$\{\{ fromJSON\(needs\.plan\.outputs\.feel_gate_matrix\) \}\}$/m);
  assert.match(block, /^ {4}name: feel gate \(\$\{\{ matrix\.engine \}\} \$\{\{ matrix\.shard \}\}\/\$\{\{ needs\.plan\.outputs\.feel_gate_shards \}\}\)$/m);
  assert.match(block, /^ {8}run: node scripts\/feel-gate\.mjs run --engine "\$ENGINE" --shard "\$SHARD" --stories "\$STORIES"$/m);
  assert.match(block, /^ {10}STORIES: \$\{\{ needs\.plan\.outputs\.feel_gate_stories \}\}$/m);
  // A finding of a gated measure fails the job, and so the ci check: the gate's own step never continues on error.
  assert.doesNotMatch(block.slice(block.indexOf("- name: Feel gate")), /continue-on-error/);
  for (const output of ["feel_gate: ${{ steps.feel-gate.outputs.run }}", "feel_gate_stories: ${{ steps.feel-gate.outputs.stories }}", "feel_gate_shards: ${{ steps.feel-gate.outputs.shards }}", "feel_gate_matrix: ${{ steps.feel-gate.outputs.matrix }}"]) {
    assert.ok(jobs.plan.includes(`\n      ${output}\n`), output);
  }
  // Every story without a resolved BASE (main, a dispatch, a release branch, or an unresolved merge_group base), and whenever the selection fails.
  const decide = stepScript(jobs.plan, "Which stories can the change reach for the Feel gate?");
  assert.match(runStep(decide, { BASE: "" }).calls, /^CALL node scripts\/feel-gate\.mjs plan --full$/m);
  assert.match(runStep(decide, { BASE: "HEAD^1" }).calls, /^CALL node scripts\/feel-gate\.mjs plan HEAD\^1 HEAD$/m);
  assert.match(runStep(decide, { BASE: "deadbeef" }).calls, /^CALL node scripts\/feel-gate\.mjs plan deadbeef HEAD$/m);
  assert.match(decide, /^ +node scripts\/feel-gate\.mjs plan "\$BASE" HEAD \|\| node scripts\/feel-gate\.mjs plan --full$/m);
  // The ci check holds it, and counts its skip as a pass only when the plan skipped it.
  assert.match(jobs.ci, /^ {6}FEEL_GATE_RUN: \$\{\{ needs\.plan\.outputs\.feel_gate != 'false' \}\}$/m);
  assert.match(jobs.ci, /"feel-gate=\$FEEL_GATE"/);
  const parts = stepScript(jobs.ci, "Every part passed");
  const ok = { CHECKS: "success", RELEASE_REHEARSAL: "success", ATTRIBUTION: "success", DESIGN: "success", FEEL_GATE: "success", BROWSER: "success", SUBSETS: "success", SCRIPTS: "success", SCRIPTS_BROWSER: "success", CHECK_NODE: "success", CHECK_NODE_MERGE: "success", COVERAGE: "success", BROWSER_FALLBACK: "skipped", SCREEN_READER: "skipped", SCREEN_READER_RUN: "false", FALLBACK: "" };
  assert.equal(runStep(parts, { ...ok, FEEL_GATE_RUN: "false", FEEL_GATE: "skipped" }).status, 0);
  for (const [run, result] of [["true", "skipped"], ["false", "failure"], ["true", "failure"], ["true", "cancelled"]]) assert.equal(runStep(parts, { ...ok, FEEL_GATE_RUN: run, FEEL_GATE: result }).status, 1, `${run} ${result}`);
  const runs = (gate) => runInNewContext(feelGateRuns.slice(4, -3).replace("!cancelled()", "true").replace("needs.plan.outputs.tested", "''").replace("needs.plan.outputs.feel_gate", "value"), { value: gate });
  assert.deepEqual(["", "true", "false"].map(runs), [true, true, false]);
});

test("the design shards run Ouro check on the site at a phone's, a laptop's and a 4K screen's size, light and dark, and a gated finding fails the ci check", () => {
  const jobs = ciJobs();
  const block = jobs.design;
  assert.match(block, /^ {4}needs: \[plan, yield, site-build\]$/m);
  assert.match(block, /^ {4}name: design \(\$\{\{ matrix\.shard \}\}\/\$\{\{ needs\.plan\.outputs\.design_shards \}\}\)$/m);
  assert.match(block, /^ {8}shard: \$\{\{ fromJSON\(needs\.plan\.outputs\.design_matrix\) \}\}$/m);
  // The check itself, through the repository's action, on the build, with the waivers file and no way to pass a finding.
  assert.match(block, /uses: \.\/\.github\/actions\/check\n {8}with:\n {10}targets: site\/dist\n {10}sizes: 390x844,1440x900,3840x2160\n {10}pages: \$\{\{ needs\.plan\.outputs\.design_pages \}\}\n {10}shard: \$\{\{ matrix\.shard \}\}\/\$\{\{ needs\.plan\.outputs\.design_shards \}\}\n {10}script: registry\/ouro\/check\/check\.ts\n {10}config: \.github\/ouro-check\.json\n {10}artifact: design-check\n {10}install-browser: "false"\n {10}args: --large-text$/);
  assert.doesNotMatch(block, /continue-on-error/);
  assert.doesNotMatch(block, /pnpm site:build/);
  // The plan decides whether its runners start at all (scripts/ci-relevance.mjs screens): without a
  // resolved BASE (main, a dispatch, an unresolved merge_group base) and on a change to ci.yml it always runs.
  assert.equal(block.match(/^ {4}if: (.+)$/m)?.[1], designRuns);
  assert.doesNotMatch(block, /steps\.relevance|id: relevance/);
  assert.match(jobs.plan, /^ {6}design: \$\{\{ steps\.design\.outputs\.run \}\}$/m);
  const decide = stepScript(jobs.plan, "Can the change reach the site?");
  for (const event of ["merge_group", "push", "workflow_dispatch"]) assert.deepEqual(runStep(decide, { EVENT: event, BASE: "" }).output, { run: "true" }, event);
  // With a resolved BASE (pull_request or merge_group into main), ci.yml's own change runs it, and so does a relevance check that fails.
  assert.match(decide, /git diff --name-only "\$BASE" HEAD \| grep -qx "\.github\/workflows\/ci\.yml"/);
  assert.match(decide, /^ +node scripts\/ci-relevance\.mjs screens "\$BASE" HEAD \|\| echo "run=true" >> "\$GITHUB_OUTPUT"$/m);
  const runs = (design) => runInNewContext(designRuns.slice(4, -3).replace("!cancelled()", "true").replace("needs.plan.outputs.tested", "''").replace("needs.plan.outputs.design", "value"), { value: design });
  assert.deepEqual(["", "true", "false"].map(runs), [true, true, false]);
  // The ci check counts their skip as a pass only when the plan asked for it.
  assert.match(jobs.ci, /^ {6}DESIGN_RUN: \$\{\{ needs\.plan\.outputs\.design != 'false' \}\}$/m);
  const parts = stepScript(jobs.ci, "Every part passed");
  const ok = { CHECKS: "success", RELEASE_REHEARSAL: "success", ATTRIBUTION: "success", DESIGN: "skipped", FEEL_GATE: "success", BROWSER: "success", SUBSETS: "success", SCRIPTS: "success", SCRIPTS_BROWSER: "success", CHECK_NODE: "success", CHECK_NODE_MERGE: "success", COVERAGE: "success", BROWSER_FALLBACK: "skipped", SCREEN_READER: "skipped", SCREEN_READER_RUN: "false", FALLBACK: "" };
  assert.equal(runStep(parts, { ...ok, DESIGN_RUN: "false" }).status, 0);
  for (const [run, result] of [["true", "skipped"], ["false", "failure"], ["false", "cancelled"]]) assert.equal(runStep(parts, { ...ok, DESIGN_RUN: run, DESIGN: result }).status, 1, `${run} ${result}`);
  // Each waiver gives its reason.
  const { waive } = JSON.parse(readFileSync(join(root, ".github/ouro-check.json"), "utf8"));
  for (const [glob, rules] of Object.entries(waive)) for (const [rule, why] of Object.entries(rules)) assert.ok(why.trim().length > 20, `${glob} ${rule}`);
  assert.match(jobs.ci, /"design=\$DESIGN"/);
});

test("the ci check passes only when its parts passed and the browser shards' merged coverage reaches 100%, or the full suite decides", () => {
  const jobs = ciJobs();
  const block = jobs.ci;
  assert.match(block, /^ {4}needs: \[plan, checks, release-rehearsal, attribution, design, feel-gate, browser, subsets, scripts, scripts-browser, check-node, check-node-merge, coverage, browser-fallback, screen-reader\]$/m);
  const parts = stepScript(block, "Every part passed");
  const passed = { CHECKS: "success", RELEASE_REHEARSAL: "success", ATTRIBUTION: "success", DESIGN: "success", FEEL_GATE: "success", BROWSER: "success", SUBSETS: "success", SCRIPTS: "success", SCRIPTS_BROWSER: "success", CHECK_NODE: "success", CHECK_NODE_MERGE: "success", COVERAGE: "success", BROWSER_FALLBACK: "skipped", SCREEN_READER: "skipped", SCREEN_READER_RUN: "false", FALLBACK: "false" };
  assert.equal(runStep(parts, passed).status, 0);
  assert.equal(runStep(parts, { ...passed, FALLBACK: "true", BROWSER_FALLBACK: "success" }).status, 0);
  for (const failed of [{ BROWSER: "failure" }, { SUBSETS: "failure" }, { SUBSETS: "skipped" }, { CHECKS: "cancelled" }, { RELEASE_REHEARSAL: "failure" }, { RELEASE_REHEARSAL: "skipped" }, { ATTRIBUTION: "failure" }, { ATTRIBUTION: "skipped" }, { DESIGN: "failure" }, { DESIGN: "skipped" }, { FEEL_GATE: "failure" }, { FEEL_GATE: "skipped" }, { FEEL_GATE: "cancelled" }, { SCRIPTS: "skipped" }, { SCRIPTS_BROWSER: "failure" }, { CHECK_NODE: "failure" }, { CHECK_NODE_MERGE: "failure" }, { CHECK_NODE_MERGE: "skipped" }, { COVERAGE: "failure" }, { SCREEN_READER: "failure" }, { SCREEN_READER_RUN: "true", SCREEN_READER: "skipped" }, { FALLBACK: "true", BROWSER_FALLBACK: "failure" }, { FALLBACK: "true", BROWSER_FALLBACK: "skipped" }, { FALLBACK: "true", BROWSER_FALLBACK: "cancelled" }]) {    const result = runStep(parts, { ...passed, ...failed });
    assert.equal(result.status, 1, JSON.stringify(failed));
    assert.match(result.stdout, /^::error::The [\w-]+ jobs did not pass/m);
  }
  // The coverage job merges the browser shards' coverage, or hands the decision to the fallback shards.
  const coverageJob = jobs.coverage;
  assert.equal(coverageJob.match(/^ {6}BROWSER_SHARDS: \$\{\{ needs\.plan\.outputs\.full != 'false' && (\d+) \|\| needs\.plan\.outputs\.browser_shard_count \|\| \1 \}\}$/m)?.[1], String(shardCount(jobs.browser)));
  assert.match(coverageJob, /MOTION_PARTITIONS: ouro-chromium:\$\{\{ env\.BROWSER_SHARDS \}\},ouro-webkit:\$\{\{ env\.BROWSER_SHARDS \}\},ouro-touch:\$\{\{ env\.BROWSER_SHARDS \}\},site:\$\{\{ env\.BROWSER_SHARDS \}\}/);
  const coverage = stepScript(coverageJob, "Browser test coverage");
  const full = runStep(coverage, { FULL: "true", RUNNER_TEMP: "/r", BROWSER_SHARDS: "6" });
  assert.match(full.calls, /^CALL node scripts\/coverage-merge\.mjs \/r\/coverage --shards 6$/m);
  assert.deepEqual(full.output, { reduced: "false", stems: "", fallback: "false" });
  const reduced = runStep(coverage, { FULL: "false", COMPONENTS: "checkbox", RUNNER_TEMP: "/r", BROWSER_SHARDS: "6" });
  assert.match(reduced.calls, /^CALL node scripts\/test-impact\.mjs coverage \/r\/coverage checkbox --shards 6$/m);
  assert.match(coverageJob, /^ {6}reduced: \$\{\{ steps\.tests\.outputs\.reduced \}\}\n {6}stems: \$\{\{ steps\.tests\.outputs\.stems \}\}\n {6}fallback: \$\{\{ steps\.tests\.outputs\.fallback \}\}$/m);
  // After a fallback, the ci check merges the fallback shards' coverage, the full suite's, and holds it to 100%.
  assert.match(block, /^ {6}reduced: \$\{\{ needs\.coverage\.outputs\.reduced \}\}\n {6}stems: \$\{\{ needs\.coverage\.outputs\.stems \}\}\n {6}fallback: \$\{\{ needs\.coverage\.outputs\.fallback \}\}$/m);
  assert.equal(block.match(/^ {6}FALLBACK_SHARDS: (\d+)$/m)?.[1], String(shardCount(jobs["browser-fallback"])));
  assert.match(block, /^ {6}- if: env\.FALLBACK == 'true'\n {8}env:\n {10}GH_TOKEN: \$\{\{ github\.token \}\}\n {8}run: node scripts\/download-newest-artifacts\.mjs coverage-fallback- "\$RUNNER_TEMP\/coverage"\n/m);
  assert.match(block, /^ {6}- if: env\.FALLBACK == 'true'\n {8}name: Full suite coverage\n/m);
  const merge = stepScript(block, "Full suite coverage");
  assert.match(runStep(merge, { RUNNER_TEMP: "/r", FALLBACK_SHARDS: "16" }).calls, /^CALL node scripts\/coverage-merge\.mjs \/r\/coverage --shards 16$/m);
});

test("the attribution job fails a pull request whose title, body or commits name an internal app, with ourostack/.github's one list", () => {
  const block = ciJobs().attribution;
  const script = stepScript(block, "No internal names");
  // scripts/fetch-internal-names.sh reads the guard's two files; bash stands in for it here, so no test reads the network.
  const run = (env, nodeStatus = 0) => runStep(`bash() { printf 'CALL bash %s\\n' "$*" >&2; }\n${script}`, { RUNNER_TEMP: "/tmp", ...env }, { nodeStatus });
  const pull = run({ EVENT: "pull_request", BASE_REF: "main", PR_HEAD: "abc", PR_TITLE: "t", PR_BODY: "b" });
  assert.equal(pull.status, 0, pull.calls);
  // The title and body reach node through a pipe: a writer slower than the reader still passes.
  const late = runStep(`bash() { :; }\nprintf() { [ "$1" != '%s\\n\\n%s\\n\\n%s\\n' ] || sleep 0.2; builtin printf "$@"; }\n${script}`, { RUNNER_TEMP: "/tmp", EVENT: "pull_request", BASE_REF: "main", PR_HEAD: "abc", PR_TITLE: "t", PR_BODY: "b" });
  assert.equal(late.status, 0, late.calls);
  // The branch's name is read with them, because the queue's merge commit carries it.
  assert.match(block, /^ {10}HEAD_REF: \$\{\{ github\.head_ref \}\}$/m);
  assert.match(script, /printf '%s\\n\\n%s\\n\\n%s\\n' "\$PR_TITLE" "\$HEAD_REF" "\$PR_BODY" \| node/);
  assert.match(pull.calls, /^CALL bash scripts\/fetch-internal-names\.sh \/tmp\/internal-names$/m);
  assert.match(block, /^ {10}GH_TOKEN: \$\{\{ github\.token \}\}$/m);
  // Without the guard's files nothing was checked, so the job fails and node never runs.
  const missing = runStep(`bash() { return 1; }\n${script}`, { RUNNER_TEMP: "/tmp", EVENT: "pull_request", BASE_REF: "main", PR_HEAD: "abc", PR_TITLE: "t", PR_BODY: "b" });
  assert.equal(missing.status, 1);
  assert.doesNotMatch(missing.calls, /CALL node/);
  assert.match(pull.calls, /^CALL node \/tmp\/internal-names\/check\.mjs --text$/m);
  assert.match(pull.calls, /^CALL node \/tmp\/internal-names\/check\.mjs origin\/main\.\.abc$/m);
  assert.match(run({ EVENT: "merge_group", QUEUE_BASE: "base", QUEUE_HEAD: "head" }).calls, /^CALL node \/tmp\/internal-names\/check\.mjs base\.\.head$/m);
  // A finding fails the job, and with it the ci check.
  assert.equal(run({ EVENT: "pull_request", BASE_REF: "main", PR_HEAD: "abc" }, 1).status, 1);
  const push = run({ EVENT: "push" });
  assert.equal(push.status, 0);
  assert.doesNotMatch(push.calls, /CALL (bash|node)/);
  // The title and body are checked again when the description is edited, in the Claims workflow.
  const claims = readFileSync(join(dir, "claims.yml"), "utf8");
  assert.match(claims, /types: \[opened, edited, synchronize, reopened\]/);
  assert.match(claims, /- name: No internal names in the title and body\n/);
  assert.match(claims, /bash scripts\/fetch-internal-names\.sh "\$guard"\n +printf .* \| node "\$guard\/check\.mjs" --text/);
});

test("the ci check requires the attribution job, which checks a pull request's commits and the merge queue's commits with git alone", () => {
  const jobs = ciJobs();
  const block = jobs.attribution;
  assert.ok(jobs.ci.match(/^ {4}needs: \[([^\]]*)\]$/m)[1].split(", ").includes("attribution"));
  assert.match(stepScript(jobs.ci, "Every part passed"), /"attribution=\$ATTRIBUTION"/);
  assert.match(jobs.ci, /^ {10}ATTRIBUTION: \$\{\{ needs\.attribution\.result \}\}$/m);
  assert.match(block, /^ {4}needs: \[plan\]$/m);
  assert.equal(block.match(/^ {4}if: (.+)$/m)?.[1], untested);
  // Cheap: no install, and every commit without its trees, so any range reads.
  assert.doesNotMatch(block, /pnpm|npm |npx /);
  assert.match(block, /- uses: actions\/checkout@[0-9a-f]{40} # v[\d.]+\n {8}with:\n {10}persist-credentials: false\n(?: {10}#.*\n)* {10}fetch-depth: 0\n {10}filter: tree:0\n/);
  // The partial clone fetches trees lazily while the log reads them, so the script tries its log again rather than fail on one dropped connection.
  const attribution = readFileSync(new URL("./attribution.mjs", import.meta.url), "utf8");
  assert.match(attribution, /LOG_TRIES = \d+;/);
  assert.match(attribution, /if \(attempt >= LOG_TRIES\) throw error;/);
  const step = block.slice(block.search(/^ {6}- name: No AI attribution\n/m));
  for (const [name, value] of [["EVENT", "github.event_name"], ["BASE_REF", "github.base_ref"], ["PR_HEAD", "github.event.pull_request.head.sha"], ["QUEUE_BASE", "github.event.merge_group.base_sha"], ["QUEUE_HEAD", "github.event.merge_group.head_sha"]]) {
    assert.match(step, new RegExp(`^ {10}${name}: \\$\\{\\{ ${value.replace(/\./g, "\\.")} \\}\\}$`, "m"));
  }
  const script = stepScript(block, "No AI attribution");
  const pull = runStep(script, { EVENT: "pull_request", BASE_REF: "main", PR_HEAD: "abc" });
  assert.equal(pull.status, 0);
  assert.match(pull.calls, /^CALL node scripts\/attribution\.mjs origin\/main abc$/m);
  const queue = runStep(script, { EVENT: "merge_group", QUEUE_BASE: "base", QUEUE_HEAD: "head" });
  assert.match(queue.calls, /^CALL node scripts\/attribution\.mjs base head$/m);
  // A problem, or a range it cannot read, fails the job, and with it the ci check.
  for (const env of [{ EVENT: "pull_request", BASE_REF: "main", PR_HEAD: "abc" }, { EVENT: "merge_group", QUEUE_BASE: "", QUEUE_HEAD: "" }]) {
    assert.equal(runStep(script, env, { nodeStatus: 1 }).status, 1, env.EVENT);
  }
  // A push to main or a dispatched run adds no commit the pull request and the queue did not check.
  for (const EVENT of ["push", "workflow_dispatch"]) {
    const other = runStep(script, { EVENT });
    assert.equal(other.status, 0);
    assert.doesNotMatch(other.calls, /CALL node/);
    assert.match(other.stdout, /^::notice::No commits to check/m);
  }
});

test("the themes shards pass as not affected when a pull request changes no component, and scan only the selected stories otherwise", () => {
  const block = ciJobs()["themes-shard"];
  const affected = stepScript(block, "Is any story affected?");
  const none = runStep(affected, { FULL: "false", COMPONENTS: "" });
  assert.equal(none.status, 0);
  assert.equal(none.output.run, "false");
  assert.match(none.stdout, /^Not affected: /m);
  assert.equal(runStep(affected, { FULL: "false", COMPONENTS: "dialog" }).output.run, "true");
  assert.equal(runStep(affected, { FULL: "true", COMPONENTS: "" }).output.run, "true");
  // Every later step waits on that answer; the job itself always runs and reports.
  const later = block.slice(block.indexOf("name: Is any story affected?")).split(/\n {6}- /).slice(1);
  for (const step of later) assert.match(step, /^if: steps\.affected\.outputs\.run == 'true'$/m, step);
  const scan = stepScript(block, "Theme scans");
  assert.match(runStep(scan, { FULL: "true", SHARD: "2", SHARDS: "6" }).calls, /CALL pnpm test:themes --shard=2\/6\nOURO_STORIES=unset/);
  assert.match(runStep(scan, { FULL: "false", COMPONENTS: "checkbox-group", SHARD: "2", SHARDS: "6" }).calls, /CALL pnpm test:themes --shard=2\/6\nOURO_STORIES=checkbox$/m);
  // A push the plan narrowed runs fewer shards, which divide the stories by their own count.
  assert.match(runStep(scan, { FULL: "false", COMPONENTS: "checkbox-group", SHARD: "1", SHARDS: "1" }).calls, /CALL pnpm test:themes --shard=1\/1\nOURO_STORIES=checkbox$/m);
  assert.match(block, /^ {10}SHARDS: \$\{\{ strategy\.job-total \}\}$/m);
});

test("the conformance shards run only the checks' proofs on the first shard when a pull request changes no component, and check only the selected stories, every nth per shard", () => {
  const block = ciJobs()["conformance-shard"];
  const affected = stepScript(block, "Is any story affected?");
  const none = runStep(affected, { FULL: "false", COMPONENTS: "", SHARD: "2" });
  assert.equal(none.status, 0);
  assert.equal(none.output.run, "false");
  assert.match(none.stdout, /^Not affected: /m);
  assert.equal(runStep(affected, { FULL: "false", COMPONENTS: "", SHARD: "1" }).output.run, "proofs");
  assert.equal(runStep(affected, { FULL: "false", COMPONENTS: "dialog", SHARD: "2" }).output.run, "true");
  assert.equal(runStep(affected, { FULL: "true", COMPONENTS: "", SHARD: "3" }).output.run, "true");
  const later = block.slice(block.indexOf("name: Is any story affected?")).split(/\n {6}- /).slice(1);
  for (const step of later) assert.match(step, /^if: (steps\.affected\.outputs\.run (==|!=) '(true|false|proofs)'|failure\(\))$/m, step);
  const run = stepScript(block, "Conformance");
  assert.match(runStep(run, { FULL: "true" }).calls, /CALL pnpm conformance\nOURO_STORIES=unset/);
  assert.match(runStep(run, { FULL: "false", COMPONENTS: "checkbox-group" }).calls, /CALL pnpm conformance\nOURO_STORIES=checkbox$/m);
  assert.match(block, /^ {8}name: The checks prove they can fail\n {8}run: pnpm conformance -t "can fail"$/m);
  // The shard is the matrix entry over the matrix's size, and the job's name says the same count.
  assert.match(block, /^ {10}OURO_CONFORMANCE_SHARD: \$\{\{ matrix\.shard \}\}\/\$\{\{ strategy\.job-total \}\}$/m);
  // Five shards where a pull request or the merge queue checks every story, two on main; on a reduced pull request, the plan's
  // count (one for a few stories, three for most: scripts/test-impact.mjs conformanceShards), else one.
  assert.match(block, /^ {8}shard: \$\{\{ fromJSON\(needs\.plan\.outputs\.full != 'false' && \(\(github\.event_name == 'pull_request' \|\| github\.event_name == 'merge_group'\) && '\[1,2,3,4,5\]' \|\| '\[1,2\]'\) \|\| needs\.plan\.outputs\.conformance_shards \|\| '\[1\]'\) \}\}$/m);
  assert.match(ciJobs().plan, /^ {6}conformance_shards: \$\{\{ steps\.plan\.outputs\.conformance_shards \}\}$/m);
  assert.match(block, /^ {4}name: conformance \(\$\{\{ matrix\.shard \}\}\/\$\{\{ strategy\.job-total \}\}\)$/m);
});

test("conformance and mutation are each one check over their shards, which passes only when every shard passed", () => {
  const jobs = ciJobs();
  for (const [check, needs] of [["conformance", "plan, conformance-shard"], ["themes", "plan, themes-shard"], ["mutation", "plan, mutation-plan, mutation-shard"]]) {
    assert.match(jobs[check], new RegExp(`^ {4}needs: \\[${needs}\\]\n {4}if: ${untested.replace(/[$(){}!.]/g, "\\$&")}$`, "m"), check);
    const script = stepScript(jobs[check], "Every shard passed");
    assert.equal(runStep(script, { RESULT: "success" }).status, 0, check);
    for (const result of check === "themes" ? ["failure", "cancelled"] : ["failure", "cancelled", "skipped"]) assert.notEqual(runStep(script, { RESULT: result }).status, 0, `${check} with ${result}`);
    if (check === "themes") {
      // Skipped shards pass only when the plan found no story that can render differently.
      assert.equal(runStep(script, { RESULT: "skipped", NOT_AFFECTED: "true" }).status, 0);
      for (const flag of ["false", ""]) assert.notEqual(runStep(script, { RESULT: "skipped", NOT_AFFECTED: flag }).status, 0, `themes skipped, not-affected ${flag}`);
      assert.notEqual(runStep(script, { RESULT: "failure", NOT_AFFECTED: "true" }).status, 0);
    }
  }
  // Mutation passes on skipped shards only when the plan counted none.
  const mutation = stepScript(jobs.mutation, "Every shard passed");
  assert.equal(runStep(mutation, { COUNT: "0", RESULT: "skipped" }).status, 0);
  for (const [count, result] of [["0", "failure"], ["0", "cancelled"], ["3", "skipped"], ["", "skipped"]]) assert.notEqual(runStep(mutation, { COUNT: count, RESULT: result }).status, 0, `${count} ${result}`);
});

test("the mutation plan keys the kept results by pull request and dependency hash, and plans a pull request's shards from its estimated work, at least five without kept results, three with", () => {
  const block = ciJobs()["mutation-plan"];
  const key = stepScript(block, "The cache key's prefix");
  const pull = runStep(key, { EVENT: "pull_request", PR: "139" });
  assert.match(pull.calls, /^CALL node scripts\/mutation\/cache\.mjs key HEAD\^1$/m);
  assert.equal(pull.output.key, "stryker-139--");
  assert.equal(runStep(key, { EVENT: "merge_group", PR: "" }).output.key, "");
  assert.match(block, /^ {8}uses: actions\/cache\/restore@[0-9a-f]{40} # v[\d.]+\n {8}with:\n {10}path: \.tmp\/stryker-incremental\.json\n {10}key: \$\{\{ steps\.key\.outputs\.key \}\}\$\{\{ github\.sha \}\}\n {10}restore-keys: \$\{\{ steps\.key\.outputs\.key \}\}\n {10}lookup-only: true$/m);
  const count = stepScript(block, "How many shards");
  // A stand-in for scripts/mutation.mjs --count: prints the larger of its minimum and $PLANNED.
  const planned = (shards) => `node() { printf 'CALL node %s\\n' "$*" >&2; min=\${4%%/*}; echo $(( ${shards} > min ? ${shards} : min )); }\n${count}`;
  const cold = runStep(planned(5), { KEY: "stryker-139-abc-", MATCHED: "" });
  assert.match(cold.calls, /^CALL node scripts\/mutation\.mjs HEAD\^1 --count 5\/24$/m);
  assert.deepEqual(cold.output, { count: "5", shards: "[1,2,3,4,5]" });
  assert.deepEqual(runStep(planned(13), { KEY: "stryker-139-abc-", MATCHED: "" }).output, { count: "13", shards: "[1,2,3,4,5,6,7,8,9,10,11,12,13]" });
  const warm = runStep(planned(2), { KEY: "stryker-139-abc-", MATCHED: "stryker-139-abc-f00" });
  assert.match(warm.calls, /--count 3\/24$/m);
  assert.deepEqual(warm.output, { count: "3", shards: "[1,2,3]" });
  // No changed path is runtime source: no shard starts (the matrix still needs a value).
  const none = runStep(`node() { echo 0; }\n${count}`, { KEY: "stryker-139-abc-", MATCHED: "" });
  assert.equal(none.status, 0);
  assert.deepEqual(none.output, { count: "0", shards: "[0]" });
  assert.equal(ciJobs()["mutation-shard"].match(/^ {4}if: (.+)$/m)?.[1], mutationRuns);
  // Not a pull request: nothing to mutate, so no shard starts, and no plan.
  const other = runStep(planned(13), { KEY: "", MATCHED: "" });
  assert.deepEqual(other.output, { count: "0", shards: "[0]" });
  assert.doesNotMatch(other.calls, /CALL node/);
  // A plan that prints no count fails the job rather than guess.
  assert.notEqual(runStep(`node() { :; }\n${count}`, { KEY: "stryker-139-abc-", MATCHED: "" }).status, 0);
  // The job installs the packages the plan reads the changed lines with only on a pull request.
  for (const step of ["uses: pnpm/action-setup@", "run: pnpm i --frozen-lockfile"]) assert.match(block, new RegExp(`- if: steps\\.key\\.outputs\\.key != ''\\n {8}${step.replace(/[.]/g, "\\.")}`), step);
});

test("the mutation shards mutate a pull request's changed runtime lines, split by file, start from the kept results, and report nothing to mutate otherwise", () => {
  const block = ciJobs()["mutation-shard"];
  const changed = stepScript(block, "Is any runtime source changed?");
  assert.equal(runStep(changed, { EVENT: "push" }).output.run, "false");
  assert.equal(runStep(changed, { EVENT: "merge_group" }).output.run, "false");
  const later = block.slice(block.indexOf("name: Is any runtime source changed?")).split(/\n {6}- /).slice(1);
  for (const step of later) assert.match(step, /^(?:if: always\(\) && steps\.changed\.outputs\.run == 'true'|if: steps\.changed\.outputs\.run == 'true'(?: && needs\.mutation-plan\.outputs\.key != '')?|if: \$\{\{ !cancelled\(\) && steps\.changed\.outputs\.run == 'true' \}\}|if: \$\{\{ always\(\) && steps\.changed\.outputs\.run == 'true' && needs\.mutation-plan\.outputs\.key != '' && hashFiles\('\.tmp\/stryker-dry-run\.json'\) != '' \}\})$/m, step);
  assert.match(block, /^ {8}name: Mutation testing\n {8}env:\n {10}GH_TOKEN: \$\{\{ github\.token \}\}\n {8}run: pnpm mutation HEAD\^1 --shard "\$SHARD\/\$COUNT"$/m);
  assert.match(block, /^ {4}needs: \[plan, mutation-plan\]$/m);
  assert.match(block, /^ {8}shard: \$\{\{ fromJSON\(needs\.mutation-plan\.outputs\.shards\) \}\}$/m);
  assert.match(block, /^ {6}COUNT: \$\{\{ needs\.mutation-plan\.outputs\.count \}\}$/m);
  assert.match(block, /^ {4}name: mutation \(\$\{\{ matrix\.shard \}\}\/\$\{\{ needs\.mutation-plan\.outputs\.count \}\}\)$/m);
  assert.match(block, /uses: actions\/cache\/restore@[0-9a-f]{40} # v[\d.]+\n {8}with:\n {10}path: \.tmp\/stryker-incremental\.json\n {10}key: \$\{\{ needs\.mutation-plan\.outputs\.key \}\}\$\{\{ github\.sha \}\}\n/);
  // A shard saves only its dry run, keyed by pull request and shard; the mutation job keeps the merged results.
  assert.doesNotMatch(block, /actions\/cache@/);
  assert.equal(block.match(/actions\/cache\/save@/g).length, 1);
  assert.match(block, /actions\/cache\/save@[0-9a-f]{40} # v[\d.]+\n {8}with:\n {10}path: \.tmp\/stryker-dry-run\.json\n {10}key: stryker-dry-\$\{\{ github\.event\.pull_request\.number \}\}-\$\{\{ matrix\.shard \}\}-\$\{\{ github\.sha \}\}\n/);
  assert.match(block, /uses: \.\/\.github\/actions\/upload-artifact\n {8}with:\n {10}name: stryker-incremental-\$\{\{ matrix\.shard \}\}\n {10}path: \.tmp\/stryker-incremental\.json\n/);
  assert.match(block, /- if: always\(\) && steps\.changed\.outputs\.run == 'true'\n {8}uses: \.\/\.github\/actions\/upload-artifact\n {8}with:\n {10}name: stryker-survivors-\$\{\{ matrix\.shard \}\}\n {10}path: \.tmp\/stryker-survivors\.jsonl\n/);
  assert.match(block, /- uses: actions\/checkout@[0-9a-f]{40} # v[\d.]+\n {8}with:\n {10}persist-credentials: false\n(?: {10}#.*\n)* {10}fetch-depth: 2\n/);
});

test("a cancelled mutation shard can save its finished dry run but never partial mutant results", () => {
  const steps = ciJobs()["mutation-shard"].split(/\n {6}- /);
  const condition = (path) => steps.find((step) => step.includes(`path: .tmp/stryker-${path}.json`) && !step.includes("cache/restore@")).match(/^if: (.+)$/m)[1];
  const check = (path, { changed = "true", key = "k", file = "hash" } = {}) =>
    evaluate(condition(path).replace("needs.mutation-plan", "needs.plan"), {
      always: () => true,
      cancelled: () => true,
      steps: { changed: { outputs: { run: changed } } },
      needs: { plan: { outputs: { key } } },
      hashFiles: (name) => name === ".tmp/stryker-dry-run.json" ? file : "",
    });
  assert.equal(check("dry-run"), true);
  assert.equal(check("dry-run", { file: "" }), false);
  assert.equal(check("dry-run", { key: "" }), false);
  assert.equal(check("dry-run", { changed: "false" }), false);
  assert.equal(check("incremental"), false);
});

test("the mutation job merges the shards' results and keeps them under the plan's key on a pull request, and never fails for the cache", () => {
  const block = ciJobs().mutation;
  const steps = block.slice(block.indexOf("    steps:")).split(/\n {6}- /).slice(1);
  const last = steps.at(-1);
  assert.match(last, /^name: Every shard passed$/m);
  for (const step of steps.slice(0, -1)) {
    assert.match(step, /^if: (?:env\.KEY != ''|\$\{\{ env\.KEY != '' && hashFiles\('\.tmp\/stryker-incremental\.json'\) != '' \}\})$/m, step);
    assert.match(step, /^ {8}continue-on-error: true$/m, step);
  }
  // With no shard planned there is nothing to merge or keep.
  assert.match(block, /^ {6}KEY: \$\{\{ needs\.mutation-plan\.outputs\.count != '0' && needs\.mutation-plan\.outputs\.key \|\| '' \}\}$/m);
  assert.match(block, /run: node scripts\/mutation\/cache\.mjs merge \.tmp\/stryker-incremental\.json \.tmp\/shards\/\*\/stryker-incremental\.json/);
  assert.match(block, /uses: actions\/cache\/save@[0-9a-f]{40} # v[\d.]+\n {8}with:\n {10}path: \.tmp\/stryker-incremental\.json\n {10}key: \$\{\{ env\.KEY \}\}\$\{\{ github\.sha \}\}$/m);
});

test("ci-budget reads the sweep timings only when the sweeps ran, so a run that skipped them has no download to check", () => {
  const block = ciJobs()["ci-budget"];
  const steps = block.split("\n      - ").filter((step) => /timings-sweeps-|scripts\/waivers\.mjs \.tmp/.test(step));
  assert.equal(steps.length, 2);
  for (const step of steps) assert.match(step, /if: \$\{\{ needs\.e2e\.result == 'success' && needs\.plan\.outputs\.tested != 'true' && needs\.plan\.outputs\.heavy != 'skip' && needs\.plan\.outputs\.sweep_engine == '' \}\}/);
});

test("ci-budget skips the upload before checkout and keeps this attempt's timings even when the budget fails", () => {
  const block = ciJobs()["ci-budget"];
  const upload = block.split("\n      - ").find((step) => step.includes("uses: ./.github/actions/upload-artifact"));
  const condition = upload.match(/^if: (.+)$/m)[1];
  const context = (path, cancelled = false) => ({ cancelled: () => cancelled, steps: { timings: { outputs: { path } } } });
  const ready = (path, cancelled) => evaluate(condition, context(path, cancelled));
  const fresh = "This pull request merged with the newest main";
  const guard = stepBlock(block, fresh).match(/^ {8}if: (.+)$/m)[1].replace("needs.fresh-main", "needs.fresh");
  assert.equal(evaluate(guard, { needs: { fresh: { result: "failure" } } }), true);
  assert.doesNotMatch(stepBlock(block, fresh), /continue-on-error/);
  assert.equal(spawnSync("bash", ["-e", "-c", stepScript(block, fresh)], { env: sandboxEnv() }).status, 1);
  assert.equal(ready(""), false, "fresh-main failed before checkout or measurement");

  const measure = stepBlock(block, "Critical path");
  assert.match(measure, /^ {8}id: timings$/m);
  assert.doesNotMatch(measure, /continue-on-error/);
  const scratch = scratchDir("ouro-ci-timings-");
  const action = join(scratch, ".github/actions/upload-artifact/action.yml");
  const output = join(scratch, "output");
  const script = `node() {
    [[ "$1" == scripts/ci-budget.mjs && "$2" == --out ]] || return 42
    if [[ "$WRITE" == true ]]; then echo '{}' > "$3"; fi
    return "$STATUS"
  }
  ${stepScript(measure, "Critical path")}`;
  const run = (status, write = true) => {
    writeFileSync(output, "");
    const env = sandboxEnv({ RUNNER_TEMP: scratch, GITHUB_OUTPUT: output, STATUS: String(status), WRITE: String(write) });
    const result = spawnSync("bash", ["-e", "-c", script], { cwd: scratch, encoding: "utf8", env });
    assert.equal(result.status, status, result.stderr);
    return readFileSync(output, "utf8").match(/^path=(.+)$/m)?.[1] ?? "";
  };
  assert.equal(ready(run(0)), false, "no local action");
  mkdirSync(dirname(action), { recursive: true });
  copyFileSync(join(root, ".github/actions/upload-artifact/action.yml"), action);
  for (const status of [0, 1]) {
    const path = run(status);
    assert.equal(ready(path), true);
    assert.equal(ready(path, true), false, "cancelled after measurement");
    assert.equal(evaluate(upload.match(/^ {10}path: (.+)$/m)[1], context(path)), path);
    assert.equal(readFileSync(path, "utf8"), "{}\n");
  }
  assert.equal(ready(run(0, false)), false, "nothing to upload on a report-only run without timings");
  assert.equal(ready(run(2, false)), false, "a failed measurement must not upload an earlier attempt's file");
});

for (const [job, step, env] of [
  ["e2e-shard", "End-to-end specs", { FULL: "true", SHARD: "1/3" }],
  ["sweep-shard", "Sweep specs", { SHARD: "1/14" }],
]) {
  test(`${job} fetches the pinned release before Playwright starts its Git metadata fetch`, () => {
    const script = stepScript(ciJobs()[job], step);
    const run = runStep(script, env);
    assert.equal(run.status, 0, job);
    assert.match(run.calls, /CALL node --input-type=module -e import \{ currentInstall \} from "\.\/site\/scripts\/proof\.mts"; currentInstall\(\);\nCALL pnpm test:e2e /, job);

    const failure = runStep(`node() {
      printf 'CALL node %s\\n' "$*" >&2
      if [ "$1" = "--input-type=module" ]; then return 42; fi
      echo site/e2e/home.spec.ts
    }\n${script}`, env);
    assert.equal(failure.status, 42, job);
    assert.doesNotMatch(failure.calls, /CALL pnpm/, job);
  });
}

test("an empty e2e shard neither fetches the release nor starts Playwright", () => {
  const empty = runStep(stepScript(ciJobs()["e2e-shard"], "End-to-end specs"), {
    FULL: "false", COMPONENTS: "checkbox", SHARD: "4/4", SHARD_SPECS: "",
  });
  assert.equal(empty.status, 0);
  assert.doesNotMatch(empty.calls, /currentInstall|CALL pnpm/);
});

test("the e2e shards run every spec, or the selected components' and the site's, each shard its share by measured time, and the e2e check passes when they all did", async () => {
  const jobs = ciJobs();
  const block = jobs["e2e-shard"];
  const count = shardCount(block);
  assert.match(block, /^ {6}SHARD: \$\{\{ matrix\.shard \}\}\/\$\{\{ strategy\.job-total \}\}$/m);
  assert.match(block, /fromJSON\(needs\.plan\.outputs\.e2e_shards \|\| \(github\.event_name == 'pull_request' \|\| github\.event_name == 'merge_group'\) && '\[1,2,3,4,5,6,7,8,9,10,11,12,13\]' \|\| '\[1,2,3\]'\)/);
  const script = stepScript(block, "End-to-end specs");
  // A full run: the spec files the shard's measured share holds (the stand-in for node prints two).
  const full = runStep(script, { FULL: "true", SHARD: "1/3" });
  assert.match(full.calls, /^CALL node scripts\/shard\.mjs e2e 1\/3\n[\s\S]*CALL pnpm test:e2e registry\/ouro\/e2e\/ouro\/checkbox\.spec\.ts site\/e2e\/$/m);
  assert.match(block, /^ {6}OURO_E2E_TIMINGS: \.tmp\/timings\/e2e-\$\{\{ matrix\.shard \}\}of\$\{\{ strategy\.job-total \}\}\.json$/m);
  assert.match(block, /^ {10}name: timings-e2e-\$\{\{ matrix\.shard \}\}\n {10}path: \.tmp\/timings\/\n/m);
  // Between them, the shards run every spec file once.
  const { e2eFiles, e2eShards, readTimings } = await import("./shard.mjs");
  const shares = e2eShards(e2eFiles(), count, readTimings("e2e")).map(({ keys }) => keys);
  assert.deepEqual(shares.flat().sort(), e2eFiles());
  assert.ok(shares.every((share) => share.length > 0));
  // A reduced run: the same split by measured time, of the selected components' specs and the site's.
  const reduced = runStep(script, { FULL: "false", COMPONENTS: "checkbox", SHARD: "1/6", SHARD_SPECS: "site/e2e/home.spec.ts" });
  assert.equal(reduced.status, 0);
  assert.match(reduced.calls, /^CALL node scripts\/test-impact\.mjs e2e checkbox\nCALL node scripts\/shard\.mjs e2e 1\/6 registry\/ouro\/e2e\/ouro\/checkbox\.spec\.ts site\/e2e\/\n[\s\S]*CALL pnpm test:e2e site\/e2e\/home\.spec\.ts$/m);
  // A reduced shard the split leaves no spec passes without running Playwright, which would run every spec.
  const empty = runStep(script, { FULL: "false", COMPONENTS: "checkbox", SHARD: "4/4", SHARD_SPECS: "" });
  assert.equal(empty.status, 0);
  assert.doesNotMatch(empty.calls, /CALL pnpm/);
  // A failing selection or split fails the shard rather than running nothing or everything.
  assert.notEqual(runStep(script, { FULL: "false", COMPONENTS: "checkbox", SHARD: "1/6" }, { nodeStatus: 1 }).status, 0);
  assert.match(jobs.e2e, /^ {4}needs: \[plan, e2e-shard, sweep-shard\]$/m);
  const gate = stepScript(jobs.e2e, "Every shard passed");
  assert.equal(runStep(gate, { SHARDS: "success", SWEEPS: "success", COMPARE: "success" }).status, 0);
  assert.equal(runStep(gate, { SHARDS: "failure", SWEEPS: "success", COMPARE: "success" }).status, 1);
  assert.equal(runStep(gate, { SHARDS: "success", SWEEPS: "failure", COMPARE: "success" }).status, 1);
  assert.equal(runStep(gate, { SHARDS: "success", SWEEPS: "success", COMPARE: "failure" }).status, 1);
  // The plan's heavy=skip (only files the specs never read changed) passes the skipped shards; anything else needs them.
  assert.equal(runStep(gate, { SHARDS: "skipped", SWEEPS: "skipped", COMPARE: "skipped", HEAVY: "skip" }).status, 0);
  assert.equal(runStep(gate, { SHARDS: "skipped", SWEEPS: "skipped", COMPARE: "skipped", HEAVY: "here" }).status, 1);
  // Each sweeps shard saves its looks, and one job compares every part's, so a page in another shard is compared too (#2527).
  assert.match(jobs["sweep-shard"], /name: sweeps-looks-\$\{\{ matrix\.shard \}\}\n {10}path: \.tmp\/looks\//);
  assert.match(jobs.e2e, /^ {4}needs: \[plan, e2e-shard, sweep-shard\]$/m);
  assert.match(jobs.e2e, /run: node scripts\/download-newest-artifacts\.mjs --flat sweeps-looks- \.tmp\/looks$/m);
  assert.match(jobs.e2e, /run: node scripts\/sweeps-compare\.mjs \.tmp\/looks \.tmp\/timings$/m);
  assert.match(jobs.e2e, /name: timings-sweeps-compare/);
  // On a pull request the shard sets the scope in which a changed control's picture is taken twice (site/e2e/stable-take.ts), before the specs run.
  const retake = stepScript(jobs["sweep-shard"], "Sweeps retake scope");
  assert.match(retake, /GITHUB_EVENT_NAME" = pull_request/);
  assert.match(retake, /node scripts\/sweeps-retake\.mjs "\$GITHUB_EVENT_NAME" \.tmp\/sweeps-changed\.txt/);
  assert.ok(jobs["sweep-shard"].indexOf("Sweeps retake scope") < jobs["sweep-shard"].indexOf("name: Sweep specs"));
  // The e2e gate runs the comparison itself, so no job waits for a runner between the last sweeps shard and the verdict.
  // The sweeps run in shards of their own, so between the e2e and sweep shards every spec runs once.
  const { shardKeys, sweepFiles } = await import("./shard.mjs");
  const sweeps = Array.from({ length: 14 }, (_, index) => shardKeys(sweepFiles(), { index: index + 1, count: 14 }, readTimings("e2e")));
  assert.deepEqual(sweeps.flat().sort(), sweepFiles());
  assert.ok(sweeps.every((share) => share.length > 0));
  assert.match(jobs["sweep-shard"], /^ {6}SHARD: \$\{\{ matrix\.shard \}\}\/\$\{\{ strategy\.job-total \}\}$/m);
  assert.deepEqual(matrixValues(jobs["sweep-shard"], "shard"), ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12", "13", "14"]);
  assert.match(jobs["sweep-shard"], /fromJSON\(needs\.plan\.outputs\.sweep_shards \|\| \(github\.event_name == 'pull_request' \|\| github\.event_name == 'merge_group'\) && '\[1,2,3,4,5,6,7,8,9,10,11,12,13,14\]' \|\| '\[1,2,3,4\]'\)/);
});

test("an install shard's Install test step ends a hang in 12 minutes (25 when it builds the app itself), after a watchdog names what was running and its report is uploaded", () => {
  const block = ciJobs()["install-shard"];
  const step = block.split(/^ {6}- /m).find((part) => part.startsWith("name: Install test"));
  assert.match(step, /^ {8}timeout-minutes: \$\{\{ steps\.app2\.outcome == 'failure' && 20 \|\| 12 \}\}$/m);
  assert.match(step, /WATCHDOG_SECONDS: \$\{\{ steps\.app2\.outcome == 'failure' && 1140 \|\| 660 \}\}/);
  assert.match(step, /scripts\/watchdog\.sh "\$WATCHDOG_SECONDS" "\$RUNNER_TEMP\/watchdog\/report\.txt" scripts\/install-test\.sh/);
  assert.match(block, /^ {12}\$\{\{ runner\.temp \}\}\/watchdog\/$/m);
});

test("watchdog.sh passes a finished command's status through, and for a hang writes the report and the last output, then ends it with 124", () => {
  const scratch = scratchDir("ouro-watchdog-");
  const report = join(scratch, "report.txt");
  const done = spawnSync("bash", ["scripts/watchdog.sh", "5", report, "bash", "-c", 'echo "fine:$OURO_WATCHDOG_SECONDS"; exit 3'], { cwd: root, encoding: "utf8", env: sandboxEnv({}) });
  assert.equal(done.status, 3);
  assert.match(done.stdout, /fine:5/);
  assert.equal(existsSync(report), false);
  const hung = spawnSync("bash", ["scripts/watchdog.sh", "1", report, "bash", "-c", 'printf "\\033[32m✓\\033[39m ouro-chromium button.test.tsx\\nrunning-test-name\\n"; sleep 60'], { cwd: root, encoding: "utf8", env: sandboxEnv({}), timeout: 40000 });
  assert.equal(hung.status, 124);
  assert.match(readFileSync(report, "utf8"), /process tree[\s\S]*running-test-name/);
  // A stall is attributable: the report samples each process's cpu and names the last test the run printed.
  assert.match(readFileSync(report, "utf8"), /cpu of each browser and node process[\s\S]*last test started[^\n]*\n[^\n]*button\.test\.tsx\n== last 60 lines/);
});

test("the install jobs' artifact downloads try once for a minute and then twice more, each bounded, so a stalled blob read cannot hold the job for long and a second stall does not fail it (#4819, #5542)", () => {
  const jobs = ciJobs();
  const gate = jobs["install-gate"];
  const gateStep = (head, minutes, tail) => gate.match(new RegExp(`^ {6}- ${head}\\n {8}timeout-minutes: ${minutes}\\n${tail} {8}env:\\n {10}GH_TOKEN: \\$\\{\\{ github\\.token \\}\\}\\n {10}VARIANT: .*\\n {10}PRESET: .*\\n {10}GH_REPO: .*\\n {10}SHA: .*\\n {8}# .*\\n {8}run: gh api .*download-newest-artifacts\\.mjs.* && node "\\$RUNNER_TEMP/download-newest\\.mjs" --flat "install-passed-\\$VARIANT-\\$PRESET-" "\\$RUNNER_TEMP/passed"\\n`, "m"));
  assert.ok(gateStep("id: passed\\n {8}if: .*", 1, " {8}continue-on-error: true\\n"), "install-gate: the first download is bounded to a minute, through the newest-copy helper");
  assert.ok(gateStep("id: passed2\\n {8}if: steps\\.passed\\.outcome == 'failure'", 3, " {8}continue-on-error: true\\n"), "install-gate: a failed first download is tried again, bounded");
  assert.ok(gateStep("if: steps\\.passed2\\.outcome == 'failure'", 3, ""), "install-gate: a failed second download is tried a third time, without continue-on-error");
  for (const job of ["install-shard", ...installChecks]) {
    const id = "app";
    const block = jobs[job];
    const first = block.match(new RegExp(`^ {6}- id: ${id}\\n(?: {8}if: .*\\n)? {8}uses: actions/download-artifact@[0-9a-f]{40} # v[\\d.]+\\n {8}timeout-minutes: 1\\n {8}continue-on-error: true\\n {8}with:\\n((?: {10}.*\\n)+)`, "m"));
    assert.ok(first, `${job}: the first download has id ${id}, a one-minute limit and continue-on-error`);
    const again = block.match(new RegExp(`^ {6}- id: ${id}2\\n {8}if: steps\\.${id}\\.outcome == 'failure'\\n {8}uses: actions/download-artifact@[0-9a-f]{40} # v[\\d.]+\\n {8}timeout-minutes: 3\\n {8}continue-on-error: true\\n {8}with:\\n((?: {10}.*\\n)+)`, "m"));
    assert.ok(again, `${job}: a failed first download is tried again, bounded, with continue-on-error`);
    assert.doesNotMatch(block, new RegExp(`^ {6}- if: steps\\.${id}2\\.outcome == 'failure'\\n {8}uses: actions/download-artifact`, "m"), `${job}: no third download: a stalled host falls back to building the app here`);
    assert.match(block, /name: Restore the prepared app\n {8}if: steps\.app2\.outcome != 'failure'/, `${job}: restores only a downloaded app`);
    assert.match(block, /name: The prepared app did not download\n {8}if: steps\.app2\.outcome == 'failure'\n {8}run: \|\n {10}echo "::warning::.*does not depend on the download\."\n/, `${job}: says loudly that it builds in place`);
    assert.equal(again[1], first[1], `${job}: the second try downloads the same artifact`);
  }
});

test("every job that gathers the run's artifacts by prefix reads them through the newest-copy helper, never download-artifact's pattern, since a rerun's dead copy 404s it", () => {
  const jobs = ciJobs();
  assert.doesNotMatch(readFileSync(join(root, ".github/workflows/ci.yml"), "utf8"), /^ {10}pattern: /m, "no download-artifact step in ci.yml reads a pattern");
  for (const [job, prefix] of [["check-node-merge", "check-coverage-"], ["mutation", "stryker-incremental-"], ["e2e", "--flat sweeps-looks-"], ["ci-budget", "timings-sweeps-"]]) {
    assert.match(jobs[job], new RegExp(`run: node scripts/download-newest-artifacts\\.mjs ${prefix} `), `${job} reads ${prefix} through the helper`);
    assert.match(jobs[job], /^ {4}permissions:\n(?: {6}.*\n)*? {6}actions: read/m, `${job} may read the run's artifacts`);
  }
  assert.match(jobs["ci-budget"].match(/sparse-checkout: \|\n(?: {12}.*\n)+/)[0], /scripts\/download-newest-artifacts\.mjs/, "ci-budget's sparse checkout holds the helper");
});

test("the budget rejects the extra matrix suffix Actions gave a static install prep name", async () => {
  const { criticalPath, jobGraph } = await import("./ci-budget.mjs");
  const graph = jobGraph(readFileSync(join(dir, "ci.yml"), "utf8"));
  const prep = ciJobs()["install-prep"].replace(/^ {4}name: .+$/m, "    name: install prep (shadcn, nova)");
  const [name] = checkNames(prep, "install-prep");
  assert.equal(name, "install prep (shadcn, nova) (shadcn, nova)");
  assert.deepEqual(criticalPath([{ name, conclusion: "success" }], graph).unmatched, [name]);
});

test("each install check waits only for its own prepared app, and the gate waits for all checks and shards", async () => {
  const { criticalPath, jobGraph } = await import("./ci-budget.mjs");
  const graph = jobGraph(readFileSync(join(dir, "ci.yml"), "utf8"));
  const jobs = ciJobs();
  const skipped = graph.filter(({ id }) => installPreps.includes(id) || installChecks.includes(id)).map(({ template }) => ({ name: template, conclusion: "skipped" }));
  const path = criticalPath(skipped, graph);
  assert.deepEqual(path.unmatched, []);
  assert.equal(path.seconds, 0);
  const owner = (name, app) => {
    const matches = graph.filter((job) => job.pattern.test(name));
    assert.equal(matches.length, 1, name);
    const [job] = matches;
    assert.ok(checkNames(jobs[job.id], job.id).includes(name), `${job.id} must report ${name}`);
    // A skipped matrix reports its unexpanded name. It must still identify just one job.
    assert.deepEqual(graph.filter((candidate) => candidate.template === job.template).map((candidate) => candidate.id), [job.id]);
    const [variant, preset] = app.split(", ");
    assert.deepEqual(matrixValues(jobs[job.id], "variant"), [variant]);
    assert.deepEqual(matrixValues(jobs[job.id], "preset"), [preset]);
    assert.ok(jobs[job.id].includes("name: install-app-${{ matrix.variant }}-${{ matrix.preset }}"), `${name} uses the matching artifact`);
    return job;
  };
  for (const app of ["shadcn, nova", "shadcn, vega", "ouro, nova"]) {
    const producers = [owner(`install prep (${app})`, app)];
    if (app === "shadcn, vega") producers.push(owner(`install prep for shards (${app})`, app));
    for (const producer of producers) assert.deepEqual(producer.needs, ["plan", "yield"]);
    for (const ax of app === "shadcn, nova" ? [1, 2] : [1]) {
      const check = owner(`install checks (${app}, ${ax})`, app);
      assert.deepEqual(check.needs, ["plan", ...producers.map(({ id }) => id)], `${app} AX ${ax}`);
    }
  }
  assert.deepEqual(graph.find((job) => job.id === "install-shard").needs.sort(), ["plan", "install-prep", "install-prep-ouro", "install-prep-vega-full"].sort());
  assert.deepEqual(graph.find((job) => job.id === "install-gate").needs.sort(), ["plan", "install-shard", ...installChecks].sort());
});

test("Nova shards wait for Vega only when the run includes Vega shards", () => {
  const jobs = ciJobs();
  const vega = Object.keys(jobs).filter((id) => id.startsWith("install-prep-vega"));
  const presets = jobs["install-shard"].match(/^ {8}preset: \$\{\{ (.+) \}\}$/m)[1];
  for (const [event_name, head_ref, fullVega] of [
    ["pull_request", "topic", false],
    ["merge_group", "", false],
    ["pull_request", "release/v1", true],
    ["push", "", true],
    ["workflow_dispatch", "", true],
  ]) {
    const context = { github: { event_name, head_ref }, startsWith: (text, prefix) => text.startsWith(prefix), fromJSON: JSON.parse };
    const runs = (id, outputs = {}, cancelled = false) => {
      const condition = jobs[id].match(/^ {4}if: \$\{\{ (.+) \}\}$/m)[1];
      return runInNewContext(condition, { ...context, needs: { plan: { outputs } }, cancelled: () => cancelled });
    };
    assert.deepEqual(runInNewContext(presets, context), fullVega ? ["nova", "vega"] : ["nova"]);
    const active = fullVega ? "install-prep-vega-full" : "install-prep-vega";
    assert.deepEqual(vega.filter((id) => runs(id)), [active], `${event_name} ${head_ref}`);
    for (const id of [...vega, "install-shard", "install-checks-vega"]) {
      assert.equal(runs(id, { installs: "skip" }), false);
      assert.equal(runs(id, {}, true), false);
    }
    for (const id of ["install-shard", "install-checks-vega"]) {
      assert.equal(runs(id), true, `${id} must still run with the other Vega prep skipped`);
      assert.equal(runs(id, { tested: "true" }), false);
    }
    if (event_name === "push") assert.equal(runs(active, { tested: "true" }), true, "save the prepared Vega app even on a proven tree");
  }
});

test("an install shard runs its share of the shipped tests by measured time, or a reduced run's, and its variant's check counts every shard's marker", () => {
  const jobs = ciJobs();
  const block = jobs["install-shard"];
  const count = shardCount(block);
  assert.equal(count, 13);
  // A reduced run lists only the shards it has tests for, so no job boots to run nothing and the gate counts those markers.
  assert.match(block, /^ {8}shard: \$\{\{ fromJSON\(needs\.plan\.outputs\.full != 'false' && '\[1,2,3,4,5,6,7,8,9,10,11,12,13\]' \|\| needs\.plan\.outputs\.install_shards \|\| '\[1,2,3,4,5,6,7,8,9,10,11,12,13\]'\) \}\}$/m);
  assert.match(block, /^ {4}name: install \(\$\{\{ matrix\.variant \}\}, \$\{\{ matrix\.preset \}\}, \$\{\{ matrix\.shard \}\}\/\${{ needs\.plan\.outputs\.full != 'false' && 13 \|\| needs\.plan\.outputs\.install_shard_count \|\| 13 }}\)$/m);
  assert.match(block, /^ {6}OURO_SHARD: \$\{\{ matrix\.shard \}\}\/\${{ needs\.plan\.outputs\.full != 'false' && 13 \|\| needs\.plan\.outputs\.install_shard_count \|\| 13 }}$/m);
  assert.match(jobs.plan, /^ {6}install_shards: \$\{\{ steps\.plan\.outputs\.install_shards \}\}$/m);
  assert.match(jobs.plan, /^ {6}install_shard_count: \$\{\{ steps\.plan\.outputs\.install_shard_count \}\}$/m);
  const script = stepScript(block, "Install test");
  // `show` stands for install-test.sh: it prints whether OURO_COMPONENTS is set, and to what.
  const scriptWithShow = (env) => {
    const scratch = scratchDir("ouro-install-step-");
    const show = 'show() { if [ -n "${OURO_COMPONENTS+set}" ]; then echo "components=[$OURO_COMPONENTS] $*"; else echo "components=unset $*"; fi; return "${INSTALL_STATUS:-0}"; }';
    const result = spawnSync("bash", ["-e", "-c", `${show}\n${script.replace(/scripts\/watchdog\.sh \S+ \S+ scripts\/install-test\.sh/, "show")}`], { cwd: root, encoding: "utf8", env: sandboxEnv({ ...env, RUNNER_TEMP: scratch, PASSED: "install-passed-shadcn-nova-2", OURO_APP: "/tmp/ouro-app" }) });
    return { ...result, scratch };
  };
  const full = scriptWithShow({ FULL: "true", COMPONENTS: "", VARIANT: "shadcn", REF: "abc" });
  assert.equal(full.status, 0, full.stderr);
  assert.match(full.stdout, /^components=unset shadcn \/tmp\/ouro-app abc$/m);
  assert.equal(readFileSync(join(full.scratch, "passed/install-passed-shadcn-nova-2"), "utf8").trim(), "install-passed-shadcn-nova-2");
  const failed = scriptWithShow({ FULL: "true", VARIANT: "shadcn", REF: "abc", INSTALL_STATUS: "1" });
  assert.equal(failed.status, 1);
  assert.equal(existsSync(join(failed.scratch, "passed/install-passed-shadcn-nova-2")), false);
  assert.match(scriptWithShow({ FULL: "false", COMPONENTS: "", VARIANT: "ouro", REF: "abc" }).stdout, /^components=\[\] ouro /m);
  assert.match(scriptWithShow({ FULL: "false", COMPONENTS: "dialog,sheet", VARIANT: "ouro", REF: "abc" }).stdout, /^components=\[dialog,sheet\] ouro /m);
  // The variant's check: its marker for every shard.
  const gate = jobs["install-gate"];
  assert.match(gate, /^ {10}SHARD_COUNT: \${{ needs\.plan\.outputs\.full != 'false' && 13 \|\| needs\.plan\.outputs\.install_shard_count \|\| 13 }}$/m);
  assert.deepEqual(checkNames(gate, "install-gate"), ["install (shadcn, nova)", "install (shadcn, vega)", "install (ouro, nova)"]);
  assert.match(gate, /download-newest\.mjs" --flat "install-passed-\$VARIANT-\$PRESET-" "\$RUNNER_TEMP\/passed"/);
  const counting = stepScript(gate, "Every shard passed");
  assert.match(counting, /^for shard in \$\(seq 1 "\$SHARD_COUNT"\); do$/m);
  const markers = scratchDir("ouro-install-gate-");
  mkdirSync(join(markers, "passed"));
  for (let shard = 1; shard < count; shard++) writeFileSync(join(markers, `passed/install-passed-shadcn-vega-${shard}`), "");
  const passed = { RUNNER_TEMP: markers, VARIANT: "shadcn", PRESET: "vega", SHARD_COUNT: String(count), SHARDS: "success", NOVA_CHECKS: "success", VEGA_CHECKS: "success", OURO_CHECKS: "success", RUN_SHARDS: "true" };
  assert.match(gate, /^ {10}SHARDS: \$\{\{ needs\.install-shard\.result \}\}$/m);
  const missing = runStep(counting, passed);
  assert.equal(missing.status, 1);
  assert.match(missing.stdout, new RegExp(`^::error::install \\(shadcn, vega, ${count}/${count}\\) did not pass`, "m"));
  writeFileSync(join(markers, `passed/install-passed-shadcn-vega-${count}`), "");
  assert.equal(runStep(counting, passed).status, 0);
  // On pull requests and merge_group (outside release/*), vega gates install-prep and install-checks without waiting on skipped vega shards.
  const vegaChecksOnly = runStep(counting, { ...passed, SHARDS: "failure", RUN_SHARDS: "false" });
  assert.equal(vegaChecksOnly.status, 0);
  assert.match(vegaChecksOnly.stdout, /::notice::install \(shadcn, vega\) verified install-prep and install-checks/);
  for (const result of ["failure", "skipped", "cancelled"]) {
    const vegaChecksFailed = runStep(counting, { ...passed, VEGA_CHECKS: result, RUN_SHARDS: "false" });
    assert.equal(vegaChecksFailed.status, 1);
    assert.match(vegaChecksFailed.stdout, new RegExp(`^::error::.*shadcn/vega: ${result}`, "m"));
  }
  // Every marker, but from an earlier attempt: this attempt's failed shard still fails the check.
  const rerun = runStep(counting, { ...passed, SHARDS: "failure" });
  assert.equal(rerun.status, 1);
  assert.match(rerun.stdout, /^::error::an install shard of this attempt did not pass \(failure\)/m);
  // A cancelled shard is no pass, and a retry of only some jobs leaves it cancelled: the check says a fresh full attempt is needed.
  for (const result of ["cancelled", "skipped"]) {
    const stale = runStep(counting, { ...passed, SHARDS: result });
    assert.equal(stale.status, 1);
    assert.match(stale.stdout, /^::error::an install shard of this attempt did not pass \(\w+\)/m);
    assert.match(stale.stdout, /^::error::a retry of only some jobs leaves a cancelled or skipped shard in place: re-run all jobs of the workflow run, or push for a fresh attempt\.$/m);
  }
  assert.doesNotMatch(rerun.stdout, /re-run all jobs/);
  // install (…, …) is a required check: a merge queue entry is dropped the instant it reports
  // failure, too late for quarantine-retry.yml's later retry to put it back, so this gate judges
  // its own failing install-shard and install-checks jobs first, exactly as the ci job already
  // does for its own ids (ourostack/ouro-ui#3827).
  assert.match(gate, /^ {6}- id: parts\n {8}name: Every shard passed\n {8}continue-on-error: true$/m);
  assert.match(gate, /^ {6}- id: fetch-quarantine\n/m);
  assert.match(gate, /^ {8}if: steps\.parts\.outcome == 'failure'$/m);
  assert.match(gate, /^ {6}- id: judge\n {8}if: steps\.parts\.outcome == 'failure'$/m);
  const judging = stepScript(gate, "Quarantined failures alone are forgiven; anything else still fails");
  // Only the id whose own result is not success is named: judgeOwnRun treats a listed id with no
  // failing instance of its own as a problem, not as nothing to explain.
  assert.match(judging, /if \[ "\$RUN_SHARDS" != false \] && \[ "\$SHARDS" != success \]; then ids\+=\(install-shard\); fi/);
  assert.match(judging, /node scripts\/quarantine\.mjs judge "\$GITHUB_RUN_ID" "\$\{ids\[@\]\}"$/m);
  const judge = (env) => runStep(judging, { ...passed, GITHUB_RUN_ID: "5", ...env }).calls;
  assert.match(judge({ SHARDS: "failure" }), /CALL node scripts\/quarantine\.mjs judge 5 install-shard\n/);
  assert.match(judge({ SHARDS: "failure", NOVA_CHECKS: "failure" }), /CALL node scripts\/quarantine\.mjs judge 5 install-shard install-checks\n/);
  assert.match(judge({ SHARDS: "failure", VEGA_CHECKS: "failure", OURO_CHECKS: "failure", RUN_SHARDS: "false" }), /CALL node scripts\/quarantine\.mjs judge 5 install-checks-vega install-checks-ouro\n/);
  for (const [key, id] of [["NOVA_CHECKS", "install-checks"], ["VEGA_CHECKS", "install-checks-vega"], ["OURO_CHECKS", "install-checks-ouro"]]) {
    for (const step of ["Every shard passed", "Quarantined failures alone are forgiven; anything else still fails"]) {
      assert.ok(stepBlock(gate, step).includes(`${key}: \${{ needs.${id}.result }}`), `${step} reads ${id}`);
    }
    for (const result of ["failure", "skipped", "cancelled"]) {
      assert.equal(runStep(counting, { ...passed, [key]: result }).status, 1);
      assert.equal(judge({ [key]: result }), `CALL node scripts/quarantine.mjs judge 5 ${id}\n`);
    }
  }
  // shadcn/vega runs install-prep + single install-checks on PRs and merge_group (skipping duplicate Node-only AX shard 2 and 13 duplicate Vitest/Playwright shards),
  // while keeping full vega shards on release/*, main pushes, workflow_dispatch and scheduled-install.yml.
  assert.match(block, /preset: \$\{\{ fromJSON\(\(github\.event_name == 'pull_request' \|\| github\.event_name == 'merge_group'\) && !startsWith\(github\.head_ref, 'release\/'\) && '\["nova"\]' \|\| '\["nova","vega"\]'\) \}\}/);
  assert.deepEqual(installChecks.flatMap((id) => checkNames(jobs[id], id)).sort(), [
    "install checks (ouro, nova, 1)",
    "install checks (shadcn, nova, 1)",
    "install checks (shadcn, nova, 2)",
    "install checks (shadcn, vega, 1)",
  ]);
  assert.match(workflow("scheduled-install.yml"), /preset: vega/);
  assert.match(workflow("scheduled-install.yml"), /OURO_PRESET: \$\{\{ matrix\.preset \|\| 'nova' \}\}/);
  const forgiveness = stepBlock(gate, "Every shard passed, or was forgiven as quarantined");
  assert.match(forgiveness, /^ {8}if: always\(\)$/m);
  assert.match(forgiveness, /steps\.parts\.outcome.*success/);
  assert.match(forgiveness, /steps\.judge\.outcome.*success/);
});

test("install-gate's judge forgives its own failing install-shard job when the quarantine already explains its test, the registry/ouro path mapped back from the installed app's src/ copy, matching the ci job's judge (ourostack/ouro-ui#3827)", () => {
  const ciYml = readFileSync(join(dir, "ci.yml"), "utf8");
  const job = (id, name, conclusion, extra = {}) => ({ id, name, conclusion, url: `https://github.com/o/r/actions/runs/5/job/${id}`, failedSteps: ["Install test"], log: calendarLog, ...extra });
  // The installed app's src/ copy maps back to the registry/ouro/ path in the quarantine.
  const shard = job(3, "install (shadcn, nova, 2/10)", "failure");
  const runWith = (jobs, workflow = ciYml) => ({ id: "5", workflow, jobs });

  const forgiven = judgeOwnRun({ run: runWith([shard]), ids: ["install-shard"], entries: [calendarEntry] });
  assert.equal(forgiven.explained, true, forgiven.problems.join("; "));
  assert.equal(forgiven.retried.length, 1);
  assert.equal(forgiven.retried[0].job, "install (shadcn, nova, 2/10)");

  // A retry reads the failed run's workflow, not today's: older event-dependent shard counts
  // must still match against that workflow.
  const historical = ciYml.replace(
    "name: install (${{ matrix.variant }}, ${{ matrix.preset }}, ${{ matrix.shard }}/${{ needs.plan.outputs.full != 'false' && 13 || needs.plan.outputs.install_shard_count || 13 }})",
    "name: install (${{ matrix.variant }}, ${{ matrix.preset }}, ${{ matrix.shard }}/${{ github.event_name == 'pull_request' && 6 || 3 }})",
  );
  assert.notEqual(historical, ciYml);
  for (const count of [3, 6]) {
    const oldShard = job(3, `install (shadcn, nova, 2/${count})`, "failure");
    const oldRun = judgeOwnRun({ run: runWith([oldShard], historical), ids: ["install-shard"], entries: [calendarEntry] });
    assert.equal(oldRun.explained, true, oldRun.problems.join("; "));
  }

  // install-checks fails too, on the same quarantined test (OURO_CHECK_ONLY runs the shipped
  // tests as well): both ids are judged together, as install-gate's single judge call does.
  const checks = job(4, "install checks (shadcn, nova, 1)", "failure", { failedSteps: ["Check the app"] });
  const both = judgeOwnRun({ run: runWith([shard, checks]), ids: ["install-shard", "install-checks"], entries: [calendarEntry] });
  assert.equal(both.explained, true, both.problems.join("; "));
  assert.equal(both.retried.length, 2);
  for (const [id, name] of [["install-checks-vega", "shadcn, vega"], ["install-checks-ouro", "ouro, nova"]]) {
    const check = { ...checks, name: `install checks (${name}, 1)` };
    const result = judgeOwnRun({ run: runWith([check]), ids: [id], entries: [calendarEntry] });
    assert.equal(result.explained, true, result.problems.join("; "));
    const restore = { ...check, failedSteps: ["Restore the prepared app"] };
    assert.equal(judgeOwnRun({ run: runWith([restore]), ids: [id], entries: [calendarEntry] }).explained, false);
    assert.equal(judgeOwnRun({ run: runWith([shard, restore]), ids: ["install-shard", id], entries: [calendarEntry] }).explained, false);
  }

  // A real, unquarantined failure beside the quarantined one still fails the judge, so
  // install-gate still reports red: no silent forgiveness of anything new.
  const fresh = job(6, "install (ouro, nova, 1/10)", "failure", { log: calendarLog.replace(calendarTitle, "A fresh, unquarantined failure") });
  assert.equal(judgeOwnRun({ run: runWith([shard, fresh]), ids: ["install-shard"], entries: [calendarEntry] }).explained, false);
});

test("every job of a workflow that runs on pull requests or in the merge queue ends within an hour", () => {
  const checked = workflows.filter(({ text }) => /^ {2}(?:pull_request|pull_request_target|merge_group):/m.test(text.split(/^jobs:$/m)[0].split(/^on:$/m)[1] ?? ""));
  assert.ok(["ci.yml", "claims.yml", "conformance-exemptions.yml"].every((file) => checked.some((workflow) => workflow.file === file)), checked.map(({ file }) => file).join(", "));
  for (const { file, text } of checked) {
    const jobs = text.split(/^jobs:\n/m)[1].split(/\n(?= {2}[\w-]+:\n)/);
    for (const job of jobs) {
      const id = job.match(/^ {2}([\w-]+):/)[1];
      // A job that calls a reusable workflow takes no limit of its own: the called workflow's jobs keep theirs (the lane's is 60 minutes).
      if (/^ {4}uses: /m.test(job)) continue;
      // A limit is a number, or `${{ github.event_name == 'pull_request' && <a> || <b> }}`: then both must be within the hour.
      const line = job.match(/^ {4}timeout-minutes: (.+)$/m)?.[1] ?? "";
      const byEvent = /^\$\{\{ github\.event_name == '[a-z_]+' && (\d+) \|\| (\d+) \}\}$/.exec(line);
      const limits = byEvent ? [Number(byEvent[1]), Number(byEvent[2])] : [Number(/^\d+$/.test(line) ? line : NaN)];
      for (const minutes of limits) assert.ok(minutes >= 10 && minutes <= 60, `${file}: ${id} has timeout-minutes ${minutes}`);
    }
  }
});

test("an install shard ends within 30 minutes, about twice its 90th percentile", () => {
  const shard = ciJobs()["install-shard"];
  assert.match(shard, /\n {4}timeout-minutes: 30\n/);
});

test("the installed Nova checks split X-ray by time and run the unsplit AX inventory exactly once", () => {
  const install = readFileSync(join(root, "scripts/install-test.sh"), "utf8");
  const check = install.slice(install.indexOf('ax_shard="${OURO_AX_SHARD'), install.indexOf('[ -z "${OURO_CHECK_ONLY:-}" ] || { echo "Checked'));
  const app = scratchDir("ouro-nova-");
  const dir = join(app, "scripts/ouro/ax");
  mkdirSync(dir, { recursive: true });
  const titles = [...readFileSync(join(root, "registry/ouro/ax/xray.test.mts"), "utf8").matchAll(/^test\(("(?:\\.|[^"\\])*"),/gm)].map((match) => JSON.parse(match[1]));
  const cases = {
    "xray.test.mts": [...titles, "another future case", "same title", "same title"],
    "a.test.mts": ["same title", "a listening read's follow, fields and cursor: in another file"],
    "z.test.mts": ["another future case"],
    "new.test.mts": ["new file"],
  };
  for (const [file, names] of Object.entries(cases)) {
    writeFileSync(join(dir, file), `import { test } from "node:test";
import { appendFileSync } from "node:fs";
for (const name of ${JSON.stringify(names)}) test(name, t => appendFileSync(process.env.RAN, JSON.stringify([${JSON.stringify(file)}, t.fullName]) + "\\n"));\n`);
  }
  const run = (shard) => {
    const ran = join(app, shard.replace("/", "-"));
    const env = sandboxEnv({ OURO_CHECK_ONLY: "1", OURO_AX_SHARD: shard, OURO_PRESET: "nova", RAN: ran });
    delete env.NODE_TEST_CONTEXT;
    const stubs = `
root=repo; registry=registry; app=app; variant=shadcn; shadcn=(shadcn)
unset OURO_REUSE_APP OURO_SKIP_CHECKS
node() { if [ "$1" = --test ]; then command node "$@"; else echo "other:node $*"; fi; }
npx() { echo "other:npx $*"; }
npm() { :; }
shadcn() { :; }
shadcn_add() { :; }
cmp() { echo "other:cmp $*"; }`;
    const result = spawnSync("bash", ["-euo", "pipefail", "-c", `${stubs}\n${check}`], { cwd: app, env, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr + result.stdout);
    return { tests: readFileSync(ran, "utf8").trim().split("\n").sort(), other: result.stdout.split("\n").filter((line) => line.startsWith("other:")).sort() };
  };
  const all = run("1/1");
  const first = run("1/2");
  const second = run("2/2");
  assert.deepEqual(all.tests, Object.entries(cases).flatMap(([file, names]) => names.map((name) => JSON.stringify([file, name]))).sort());
  assert.deepEqual([...first.tests, ...second.tests].sort(), all.tests);
  assert.deepEqual(first.other, all.other);
  assert.deepEqual(second.other, all.other.filter((line) => line.startsWith("other:node repo/scripts/registry.mts ")));
  const moved = titles.filter((name) => /^(the calling components|a call tool that breaks|a listening read's follow)/.test(name));
  assert.equal(moved.length, 3);
  assert.deepEqual(first.tests.filter((key) => JSON.parse(key)[0] === "xray.test.mts"), moved.map((name) => JSON.stringify(["xray.test.mts", name])).sort());
});

test("install-test.sh splits and narrows only the shipped tests, from OURO_SHARD and OURO_COMPONENTS", async () => {
  const install = readFileSync(join(root, "scripts/install-test.sh"), "utf8");
  const tail = install.slice(install.indexOf("# The shipped tests to run:"));
  // The install, type check and build come before, whatever the settings.
  assert.ok(install.indexOf('node "$root/scripts/install-check.mjs" "$app" "$variant" tests') < install.indexOf("# The shipped tests to run:"));
  const run = (env, files = [], more = "") => {
    const scratch = scratchDir("ouro-install-tail-");
    for (const file of files) {
      mkdirSync(join(scratch, dirname(file)), { recursive: true });
      writeFileSync(join(scratch, file), "");
    }
    const stubs = `npx() { echo "npx $*"; }\n${more}`;
    return spawnSync("bash", ["-e", "-u", "-o", "pipefail", "-c", `${stubs}\nroot=${JSON.stringify(root)}\n${tail}`], { cwd: scratch, encoding: "utf8", env: sandboxEnv({ CI: "", ...env }) });
  };
  const all = run({});
  assert.equal(all.status, 0, all.stderr);
  // A full run, sharded or not, fails when it finds no test.
  assert.match(all.stdout, /^npx vitest run$/m);
  assert.match(all.stdout, /^npx playwright test --fully-parallel e2e\/ouro$/m);
  // A full run's shard: the app's shipped Vitest files its measured times give it, not Vitest's split.
  const shipped = ["src/components/ouro/button/button.test.tsx", "src/components/ouro/button/button.touch.test.tsx", "src/components/ouro/dialog/dialog.test.tsx", "src/lib/ouro/cn.test.ts", "src/components/ouro/button/button.visual.test.tsx", "src/app.test.tsx"];
  const specs = ["e2e/ouro/dialog.spec.ts", "e2e/ouro/menu.spec.ts", "e2e/ouro/timer.spec.ts", "e2e/ouro-fixtures.ts"];
  const shard = run({ OURO_SHARD: "2/2" }, [...shipped, ...specs]);
  assert.equal(shard.status, 0, shard.stderr);
  const { installShare } = await import("./shard.mjs");
  const { files: mine, specs: mySpecs } = installShare(shipped.slice(0, 4), specs.slice(0, 3), { index: 2, count: 2 });
  assert.ok(mine.length > 0 && mySpecs.length > 0);
  const escaped = (paths) => paths.join(" ").replace(/[.]/g, "\\.");
  assert.match(shard.stdout, new RegExp(`^npx vitest run --maxWorkers=3 ${escaped(mine)}$`, "m"));
  assert.match(shard.stdout, new RegExp(`^npx playwright test --fully-parallel --reporter=list ${escaped(mySpecs)}$`, "m"));
  const empty = run({ OURO_SHARD: "2/2" });
  assert.equal(empty.status, 1);
  assert.match(empty.stdout, /Shard 2\/2 has no shipped test file to run/);
  const noSpecs = run({ OURO_SHARD: "2/2" }, shipped);
  assert.equal(noSpecs.status, 1);
  assert.match(noSpecs.stdout, /Shard 2\/2 has no shipped spec to run/);
  assert.doesNotMatch(all.stdout + shard.stdout, /pass-?with-?no-?tests/i);
  const none = run({ OURO_COMPONENTS: "" });
  assert.equal(none.status, 0);
  assert.doesNotMatch(none.stdout, /npx vitest/);
  assert.match(none.stdout, /no component selected/);
  // The browsers' system packages from the background install: waited for, however long it takes,
  // then not installed again. An app's install --with-deps runs apt beside it: on #169's run
  // 39759795561 and #161's queue run 39764170430 the background apt outlasted a 15-minute wait and
  // the two raced for dpkg's and the package lists' locks.
  const scratch = scratchDir("ouro-install-deps-");
  const status = join(scratch, "deps.status");
  writeFileSync(status, "0\n");
  const idle = "pgrep() { return 1; }";
  assert.match(run({ CI: "1", OURO_BROWSER_DEPS: status }, [], idle).stdout, /^npx playwright install chromium webkit$/m);
  // Still running: the status lands only after 500 polls of 2 seconds, past the 15 minutes the old wait gave up at.
  const late = join(scratch, "late.status");
  const slow = run({ CI: "1", OURO_BROWSER_DEPS: late, LATE: late }, [], `${idle}\npolls=0\nsleep() { polls=$((polls + 1)); [ "$polls" -lt 500 ] || { echo 0 > "$LATE"; echo "polled $polls times"; }; }`);
  assert.equal(slow.status, 0, slow.stderr);
  assert.match(slow.stdout, /^polled 500 times$/m);
  assert.match(slow.stdout, /^npx playwright install chromium webkit$/m);
  // It failed: the system packages are installed here, once it has finished, and the browsers without them.
  writeFileSync(status, "100\n");
  const failed = run({ CI: "1", OURO_BROWSER_DEPS: status }, [], idle);
  assert.match(failed.stdout, /did not install them; installing them here/);
  assert.match(failed.stdout, /^npx playwright install-deps chromium webkit$[\s\S]*^npx playwright install chromium webkit$/m);
  for (const result of [slow, failed]) assert.doesNotMatch(result.stdout, /--with-deps/);
  // Whatever else runs apt (the runner's own updates) is waited out before the app's playwright install, which may run apt.
  const busy = run({ CI: "1" }, [], 'checks=0\npgrep() { checks=$((checks + 1)); [ "$checks" -lt 3 ]; }\nsleep() { echo "waited for apt"; }');
  assert.equal(busy.status, 0, busy.stderr);
  assert.match(busy.stdout, /^waited for apt\nwaited for apt\n(?:.*\n)*npx playwright install --with-deps chromium webkit$/m);
  assert.match(run({ CI: "1" }).stdout, /^npx playwright install --with-deps chromium webkit$/m);
  // In Playwright's image the browsers' system packages are there: no wait, no apt, no --with-deps.
  const image = run({ CI: "1", OURO_SYSTEM_PACKAGES: "image", OURO_BROWSER_DEPS: join(scratch, "never.status") }, [], 'pgrep() { echo "pgrep $*"; return 1; }\nsleep() { echo "slept"; exit 9; }');
  assert.equal(image.status, 0, image.stderr);
  assert.match(image.stdout, /^npx playwright install chromium webkit$/m);
  assert.doesNotMatch(image.stdout, /--with-deps|install-deps|slept/);
  assert.match(ciJobs()["install-shard"], /^ {8}OURO_SYSTEM_PACKAGES: image$/m);
  assert.doesNotMatch(ciJobs()["install-shard"], /OURO_BROWSER_DEPS|browser-deps/);
  // install-current also runs in Playwright's image and skips --with-deps there so Ubuntu mirror throttles cannot time it out.
  assert.match(ciJobs()["install-current"], /^ {8}OURO_SYSTEM_PACKAGES: image$/m);
  assert.match(
    readFileSync(join(root, "scripts/install-test.sh"), "utf8"),
    /current_deps=\(\$\{CI:\+--with-deps\}\)\n {2}if \[ "\$\{OURO_SYSTEM_PACKAGES:-\}" = image \]; then\n {4}current_deps=\(\)\n {2}fi\n {2}npx playwright install \$\{current_deps\[@\]\+"\$\{current_deps\[@\]\}"\} chromium/,
  );
  // In CI a shard's run adds the stall reporter, so a hang in the installed app fails in minutes and names what hung (#671).
  const watched = run({ CI: "1", OURO_SYSTEM_PACKAGES: "image", OURO_SHARD: "2/2" }, [...shipped, ...specs]);
  assert.equal(watched.status, 0, watched.stderr);
  assert.match(watched.stdout, new RegExp(`^npx vitest run --maxWorkers=3 --reporter=default --reporter=${escaped([join(root, "scripts/stall-reporter-default.mts")])} --reporter=${escaped([join(root, "scripts/quarantine-reporter.mts")])} ${escaped(mine)}$`, "m"));
  assert.doesNotMatch(all.stdout + shard.stdout, /stall-reporter/);
  const reducedFiles = ["src/components/ouro/checkbox/checkbox.test.tsx", "src/components/ouro/checkbox/checkbox.touch.test.tsx", "src/components/ouro/button/button.test.tsx"];
  const reducedSpecs = ["e2e/ouro/checkbox.spec.ts", "e2e/ouro/checkbox-group.spec.ts", "e2e/ouro/button.spec.ts"];
  const selectedFiles = reducedFiles.slice(0, 2);
  const selectedSpecs = reducedSpecs.slice(0, 2);
  const seenFiles = [];
  const seenSpecs = [];
  for (let i = 1; i <= 3; i++) {
    const share = installShare(selectedFiles, selectedSpecs, { index: i, count: 3 });
    const some = run({ OURO_COMPONENTS: "checkbox,checkbox-group", OURO_SHARD: `${i}/3` }, [...reducedFiles, ...reducedSpecs]);
    assert.equal(some.status, 0, some.stderr);
    assert.doesNotMatch(some.stdout, /--shard=/);
    if (share.files.length > 0) {
      assert.match(some.stdout, new RegExp(`^npx vitest run --maxWorkers=3 --passWithNoTests ${escaped(share.files)}$`, "m"));
      seenFiles.push(...share.files);
    } else {
      assert.doesNotMatch(some.stdout, /^npx vitest run/m);
    }
    if (share.specs.length > 0) {
      assert.match(some.stdout, new RegExp(`^npx playwright test --fully-parallel --reporter=list --pass-with-no-tests ${escaped(share.specs)}$`, "m"));
      seenSpecs.push(...share.specs);
    } else {
      assert.doesNotMatch(some.stdout, /^npx playwright test/m);
    }
  }
  assert.deepEqual(seenFiles.sort(), [...selectedFiles].sort());
  assert.deepEqual(seenSpecs.sort(), [...selectedSpecs].sort());
  // A reduced shard whose selected components have no files in the shard skips both runners cleanly.
  const emptyReduced = run({ OURO_COMPONENTS: "checkbox,checkbox-group", OURO_SHARD: "1/3" });
  assert.equal(emptyReduced.status, 0, emptyReduced.stderr);
  assert.doesNotMatch(emptyReduced.stdout, /npx vitest|npx playwright/);
  assert.match(emptyReduced.stdout, /has no selected test or spec to run/);
});

test("install-test.sh ties the shipped tests' stall budgets to what is actually left of the job's own OURO_CI_JOB_BUDGET_MS", async () => {
  const install = readFileSync(join(root, "scripts/install-test.sh"), "utf8");
  const tail = install.slice(install.indexOf("# The shipped tests to run:"));
  const run = (env, files = []) => {
    const scratch = scratchDir("ouro-install-budget-");
    for (const file of files) {
      mkdirSync(join(scratch, dirname(file)), { recursive: true });
      writeFileSync(join(scratch, file), "");
    }
    const stubs = `npx() { echo "npx $*"; }`;
    return spawnSync("bash", ["-e", "-u", "-o", "pipefail", "-c", `${stubs}\nroot=${JSON.stringify(root)}\n${tail}`], { cwd: scratch, encoding: "utf8", env: sandboxEnv({ CI: "", ...env }) });
  };
  const shipped = ["src/components/ouro/button/button.test.tsx"];
  const specs = ["e2e/ouro/dialog.spec.ts"];
  // Without a job budget (a contributor's own run, and install-shard's job before this change), the
  // shipped tests' existing defaults are untouched: an unbounded stall reporter and an unbounded
  // Playwright run (install (ouro, nova, 3/3), run 45307477177, cut off at the job's own 30 minutes
  // with nothing named).
  const noBudget = run({ CI: "1", OURO_SYSTEM_PACKAGES: "image", OURO_SHARD: "1/1" }, [...shipped, ...specs]);
  assert.equal(noBudget.status, 0, noBudget.stderr);
  assert.doesNotMatch(noBudget.stdout, /OURO_CI_STEP_BUDGET_MS|remaining budget/);
  assert.doesNotMatch(noBudget.stdout, /--global-timeout/);
  // With a job budget, the Vitest stall reporter's own OURO_CI_STEP_BUDGET_MS is exported with what
  // is left of it (close to the whole budget here, since nothing in this sandboxed run has spent any
  // of it yet), and the Playwright run is bounded the same way, with its own margin subtracted so it
  // fails first and leaves Playwright's own report time to flush.
  const budgeted = run({ CI: "1", OURO_SYSTEM_PACKAGES: "image", OURO_SHARD: "1/1", OURO_CI_JOB_BUDGET_MS: "1800000" }, [...shipped, ...specs]);
  assert.equal(budgeted.status, 0, budgeted.stderr);
  assert.match(budgeted.stdout, /^Shipped Vitest browser tests: a stall fails within \d+ms \(this job's own remaining budget\), naming what is in flight\.$/m);
  const vitestMs = Number(budgeted.stdout.match(/a stall fails within (\d+)ms/)[1]);
  assert.ok(vitestMs > 1_700_000 && vitestMs <= 1_800_000, `vitest budget ${vitestMs} should be close to the full 1800000ms job budget`);
  assert.match(budgeted.stdout, /^Shipped Playwright specs: a hang anywhere in the run fails within \d+ms \(this job's own remaining budget\)\.$/m);
  const pwMs = Number(budgeted.stdout.match(/Shipped Playwright specs: a hang anywhere in the run fails within (\d+)ms/)[1]);
  assert.ok(Math.abs(vitestMs - pwMs - 20_000) <= 1_000, `playwright's ${pwMs}ms should be vitest's ${vitestMs}ms minus its 20s margin`);
  assert.match(budgeted.stdout, new RegExp(`^npx playwright test --fully-parallel --reporter=list --global-timeout=${pwMs} `, "m"));
});

test("motion coverage runs beside the ci check, over the partitions the browser shards upload, expecting every project in every shard", async () => {
  const jobs = ciJobs();
  // A browser test job runs Vitest and uploads the partitions it wrote as its next step, before
  // any other Vitest run in the job can rewrite them.
  const browserJobs = Object.keys(jobs).filter((name) => /^ {6}- id: tests\n {8}name: Browser tests\n/m.test(jobs[name]));
  assert.deepEqual(browserJobs, ["browser", "browser-fallback"]);
  assert.match(
    jobs.browser,
    /^ {8}name: Browser tests\n(?: {8}timeout-minutes: \d+\n)?(?: {8}env:\n {10}GH_TOKEN: \$\{\{ github\.token \}\}\n)? {8}run: \|\n(?: {10}.*\n)+(?: {6}#.*\n)*^ {6}- uses: \.\/\.github\/actions\/upload-artifact\n {8}with:\n {10}name: motion-browser-\$\{\{ matrix\.shard \}\}\n {10}path: \.tmp\/motion\/\n {10}include-hidden-files: true\n {10}if-no-files-found: error\n/m,
    "the browser shards upload .tmp/motion/ as a motion-browser-* artifact right after their browser tests",
  );
  assert.equal(jobs["motion-coverage"], undefined, "the motion check is a step of the ci job");
  const coverage = jobs.ci;
  assert.ok(coverage.indexOf("name: Motion coverage") > coverage.indexOf("node scripts/coverage-merge.mjs"), "the motion check runs in the ci job after its coverage merge");
  assert.match(coverage, /- if: env\.FALLBACK == 'true' && needs\.browser-fallback\.result == 'success'\n {8}name: Motion coverage\n {8}env:\n {10}GH_TOKEN: \$\{\{ github\.token \}\}\n/);
  const check = stepScript(coverage, "Motion coverage");
  assert.match(check, /node scripts\/download-newest-artifacts\.mjs motion-fallback- "\$RUNNER_TEMP\/motion"/);
  // Full: every map complete. Reduced: every project still ran, and only the coverage job's stems' maps must be complete.
  const env = { FULL_SUITE_PARTITIONS: "p:12", RUNNER_TEMP: "/r" };
  assert.match(runStep(check, { ...env, REDUCED: "false" }).calls, /^CALL node scripts\/motion-coverage\.mts --dir \/r\/motion --expect p:12$/m);
  assert.match(runStep(check, { ...env, REDUCED: "true", STEMS: "checkbox,checkbox-group" }).calls, /^CALL node scripts\/motion-coverage\.mts --dir \/r\/motion --expect p:12 --stems checkbox,checkbox-group$/m);
  assert.match(runStep(check, { ...env, REDUCED: "" }).calls, /^CALL node scripts\/motion-coverage\.mts --dir \/r\/motion --expect p:12$/m);
  // A failed motion check fails the step, so it fails the ci check: the step has no continue-on-error and the script has no `|| true`.
  assert.notEqual(runStep(check, { ...env, REDUCED: "false" }, { nodeStatus: 1 }).status, 0, "a motion failure fails the ci check");
  const motionStep = coverage.slice(coverage.indexOf("name: Motion coverage"));
  assert.doesNotMatch(motionStep.slice(0, motionStep.indexOf("\n  themes-shard:") > 0 ? motionStep.indexOf("\n  themes-shard:") : undefined), /continue-on-error|\|\| true/);
  assert.match(coverage, /^ {10}REDUCED: \$\{\{ needs\.coverage\.outputs\.reduced \}\}\n {10}STEMS: \$\{\{ needs\.coverage\.outputs\.stems \}\}$/m);
  assert.match(
    jobs["browser-fallback"],
    /^ {8}name: Browser tests\n(?: {8}timeout-minutes: \d+\n)?(?: {8}env:\n {10}GH_TOKEN: \$\{\{ github\.token \}\}\n)? {8}run: \|\n(?: {10}.*\n)+^ {6}- uses: \.\/\.github\/actions\/upload-artifact\n {8}with:\n {10}name: motion-fallback-\$\{\{ matrix\.shard \}\}\n {10}path: \.tmp\/motion\/\n {10}include-hidden-files: true\n {10}if-no-files-found: error\n/m,
    "the fallback shards upload .tmp/motion/ as a motion-fallback-* artifact right after their browser tests",
  );
  // The expected partitions: each project vitest.config.ts runs (CI_VISUAL unset, as in the
  // browser shards), once per shard, and once per fallback shard when the full suite decided. The reduced run
  // names every project too (scripts/test-impact.mjs).
  const config = (await import("../vitest.config.ts")).default;
  const projects = config.test.projects.map((project) => project.test.name);
  assert.deepEqual(projects, ["ouro-chromium", "ouro-webkit", "ouro-touch", "site"]);
  assert.equal(coverage.match(/^ {10}FULL_SUITE_PARTITIONS: (.+)$/m)?.[1], projects.map((name) => `${name}:${shardCount(jobs["browser-fallback"])}`).join(","));
  const { vitestArgs } = await import("./test-impact.mjs");
  for (const components of [[], ["checkbox"]]) {
    assert.deepEqual(vitestArgs(components).filter((arg) => arg.startsWith("--project=")).map((arg) => arg.slice(10)), projects);
  }
  // Every shard writes a partition of every project: each project has a sliced suite, which every shard runs.
  const { slicedSuites } = await import("./shard.mjs");
  for (const [project, suite] of [["ouro-chromium", "test/stories.test.tsx"], ["ouro-webkit", "test/stories.test.tsx"], ["ouro-touch", "test/text-size.touch.test.tsx"], ["site", "site/src/site.test.tsx"]]) {
    assert.ok(slicedSuites.includes(suite), `${project} runs ${suite} in every shard`);
  }
});

test("browser shards share four tabs, mutation runs use two, and other runs keep Vitest's default", () => {
  // vitest.config.ts reads the shard from its process's arguments and the suite from the environment, so each case loads it afresh.
  const configUrl = new URL("../vitest.config.ts", import.meta.url).href;
  const maxWorkers = (args, env = {}) => {
    const probe = `const config = (await import(${JSON.stringify(configUrl)})).default; console.log(JSON.stringify(config.test.maxWorkers ?? null));`;
    const clean = { ...process.env, OURO_THEMES: "", OURO_CONFORMANCE: "", OURO_MUTATION: "", OURO_PAINT: "", CI_VISUAL: "" };
    const run = spawnSync(process.execPath, ["--input-type=module", "-e", probe, "--", ...args], { cwd: root, env: { ...clean, ...env }, encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr);
    return JSON.parse(run.stdout.trim().split("\n").at(-1));
  };
  assert.equal(maxWorkers(["--shard=3/6"]), 4);
  assert.equal(maxWorkers(["--shard", "7/16"]), 4);
  assert.equal(maxWorkers([]), null);
  assert.equal(maxWorkers(["--shard=1/3"], { OURO_THEMES: "1" }), null);
  assert.equal(maxWorkers(["--shard=1/3"], { OURO_CONFORMANCE: "1" }), null);
  assert.equal(maxWorkers(["--shard=1/3"], { OURO_MUTATION: "1" }), 2);
  assert.equal(maxWorkers([], { OURO_MUTATION: "1" }), 2);
});

test("the budget job waits on every other job, reads the run's jobs and nothing else, and its name patterns match every check", async () => {
  const jobs = ciJobs();
  const block = jobs["ci-budget"];
  // It runs whatever the other jobs did, but not on a cancelled run, which would hold a runner for
  // nothing, nor on a push whose tree already passed, which runs nothing to measure.
  assert.equal(block.match(/^ {4}if: (.+)$/m)?.[1], untested);
  // Whether the run ran every tier in full, which its ci-timings record says (baseline() skips full: false).
  assert.match(block, /^ {10}FULL: \$\{\{ needs\.plan\.outputs\.full != 'false' && needs\.plan\.outputs\.browser != 'false' && needs\.plan\.outputs\.design != 'false' && needs\.plan\.outputs\.design_pages == '' && needs\.plan\.outputs\.feel_gate != 'false' && needs\.plan\.outputs\.feel_gate_stories == '' && needs\.plan\.outputs\.installs != 'skip' && needs\.plan\.outputs\.heavy != 'skip' && needs\.plan\.outputs\.check_node != 'false' \}\}$/m);
  // Whether ci ran the full suite as a fallback, which is not judged, and the branch whose previous full run confirms a regression.
  assert.match(block, /^ {10}FALLBACK: \$\{\{ needs\.ci\.outputs\.fallback == 'true' \}\}$/m);
  assert.match(block, /^ {10}HEAD_REF: \$\{\{ github\.head_ref \}\}$/m);
  // The specs the lane ran, the same output the lane is called with: only a run of every spec is compared with main's.
  assert.match(block, /^ {10}SCREEN_READER_SPECS: \$\{\{ needs\.plan\.outputs\.screen_reader_specs \}\}$/m);
  assert.match(jobs["screen-reader"], /^ {6}specs: \$\{\{ needs\.plan\.outputs\.screen_reader_specs \}\}$/m);
  assert.match(block, /^ {4}permissions:\n {6}actions: read\n {6}contents: read\n/m);
  const needs = block.match(/^ {4}needs: \[([^\]]*)\]$/m)[1].split(",").map((need) => need.trim());
  // Every job no other job needs: the ends of the run's chains, but fail-fast, which watches this
  // job too and stops once it has finished (scripts/ci-fail-fast.mjs).
  const needed = new Set(Object.entries(jobs).filter(([id]) => id !== "ci-budget" && id !== "tree-proof").flatMap(([, other]) => other.match(/^ {4}needs: \[([^\]]*)\]$/m)?.[1].split(",").map((need) => need.trim()) ?? []));
  // tree-proof, the proof a push to main reads, runs beside it on what it waits on.
  const ends = Object.keys(jobs).filter((id) => id !== "ci-budget" && id !== "fail-fast" && id !== "tree-proof" && !needed.has(id));
  assert.deepEqual([...needs].sort(), [...new Set([...ends, "plan", "ci"])].sort());
  const { jobGraph } = await import("./ci-budget.mjs");
  const graph = jobGraph(workflow("ci.yml"));
  for (const [id, block] of Object.entries(jobs)) {
    for (const name of checkNames(block, id)) assert.deepEqual(graph.filter((node) => node.pattern.test(name)).map((node) => node.id), [id], name);
  }
});

// The screen-reader lane (screen-reader-lane.yml, which screen-reader.yml and ci.yml call): real VoiceOver and
// NVDA through Guidepup, nightly, and on every push to main, right after a release tags it; ci.yml's plan selects it for no pull request.
// Guidepup's setup rewrites VoiceOver and TCC settings, so the lane runs only what it is asked to, on throwaway
// hosted runners, with nothing to leak. Only screen-reader.yml writes issues, on a schedule or a push: a pull
// request's call never meets that job.

const screenReader = () => workflow("screen-reader.yml");
const jobsOf = (text) =>
  Object.fromEntries(
    text
      .split("\njobs:\n")[1]
      .split(/\n(?= {2}[\w-]+:\n)/)
      .map((block) => [block.match(/^ {2}([\w-]+):/)[1], block]),
  );
/** The lane's jobs, in screen-reader-lane.yml. */
const srJobs = () => jobsOf(workflow("screen-reader-lane.yml"));
/** screen-reader.yml's jobs: the call to the lane, and the report that files the infrastructure issue. */
const callerJobs = () => jobsOf(screenReader());

test("screen-reader.yml runs the lane on every push to main, nightly, and on dispatch with a required source_sha, and never for a pull request", () => {
  const text = screenReader();
  const on = text.split("\non:\n")[1].split(/\n(?=\S)/)[0];
  assert.deepEqual([...on.matchAll(/^ {2}(\w+):/gm)].map((match) => match[1]), ["push", "schedule", "workflow_dispatch"]);
  assert.match(on, /^ {4}- cron: "[^"]+"$/m);
  assert.match(on, /^ {6}source_sha:\n {8}description: .+\n {8}required: true$/m);
  assert.doesNotMatch(on, /pull_request|workflow_call/);
  // The lane it calls is the read-only file, given this run's commit, every spec and this repository.
  assert.match(callerJobs().lane, /^ {4}uses: \.\/\.github\/workflows\/screen-reader-lane\.yml$/m);
  assert.match(callerJobs().lane, /^ {6}source_sha: \$\{\{ inputs\.source_sha \|\| github\.sha \}\}$/m);
  assert.match(callerJobs().lane, /^ {6}head_repo: \$\{\{ github\.repository \}\}$/m);
  assert.match(callerJobs().lane, /^ {6}specs: all$/m);
});

test("main's pushes take turns on the screen-reader lane, so they never hold a Mac each, and no other run takes a push's turn (#7891)", () => {
  const block = screenReader().split("\nconcurrency:\n")[1].split(/\n(?=\S)/)[0];
  assert.match(block, /^ {2}cancel-in-progress: false$/m, "a run that has started finishes");
  assert.doesNotMatch(block, /^ {2}queue:/m, "only the newest push waits, and its run covers the ones it replaces");
  const expression = block.match(/^ {2}group: \$\{\{ (.+) \}\}$/m)[1].replace(/'/g, "`");
  const format = (text, ...values) => text.replace(/\{(\d)\}/g, (_, index) => values[index]);
  const group = (event_name, more = {}) => runInNewContext(expression, { format, inputs: { source_sha: more.source }, github: { event_name, ref: "refs/heads/main", sha: "tip", run_id: 1, run_attempt: 1, ...more } });
  assert.equal(group("push", { sha: "a", run_id: 1 }), group("push", { sha: "b", run_id: 2 }), "two pushes share one group");
  const others = [group("push"), group("push", { run_attempt: 2 }), group("push", { run_attempt: 2, run_id: 2 }), group("schedule"), group("workflow_dispatch", { source: "tip" }), group("workflow_dispatch", { source: "a" })];
  assert.equal(new Set(others).size, others.length, "a rerun, the nightly run and a dispatch each have their own");
});

test("a dispatched run of the lane names the commit it tests, and on main hands its result to screen-reader-revert.yml", () => {
  const text = screenReader();
  const name = text.match(/^run-name: \$\{\{ (.+) \}\}$/m)[1].replace(/'/g, "`");
  const named = (event_name) => runInNewContext(name, { format: (value, sha) => value.replace("{0}", sha), inputs: { source_sha: sha }, github: { event_name } });
  assert.equal(named("workflow_dispatch"), dispatchTitle(sha));
  assert.equal(named("push"), "", "a push keeps GitHub's own name");
  const { decide } = callerJobs();
  assert.match(decide, /^ {4}needs: \[lane\]\n {4}if: always\(\) && github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/main'$/m);
  assert.deepEqual(permissionsOf(decide), { actions: "write" });
  assert.match(decide, /gh workflow run screen-reader-revert\.yml --ref main -f run="\$GITHUB_RUN_ID"/);
});

test("screen-reader-lane.yml is only a workflow_call, with the three inputs every caller passes and no trigger of its own", () => {
  const on = workflow("screen-reader-lane.yml").split("\non:\n")[1].split(/\n(?=\S)/)[0];
  assert.deepEqual([...on.matchAll(/^ {2}(\w+):/gm)].map((match) => match[1]), ["workflow_call"]);
  // Every input is required and typed: ci.yml passes the pull request's head commit and its specs; screen-reader.yml passes this run's commit.
  assert.match(on, /^ {2}workflow_call:\n {4}inputs:\n {6}source_sha:\n {8}description: .+\n {8}required: true\n {8}type: string\n {6}specs:\n {8}description: .+\n {8}required: true\n {8}type: string\n {6}head_repo:\n {8}description: .+\n {8}required: true\n {8}type: string$/m);
  assert.doesNotMatch(on, /pull_request/);
});

test("ci.yml calls the lane for a pull request from this repository only, with its head commit and the specs its change reaches, after yielding to main's lane", () => {
  const ci = ciJobs();
  const same = "${{ !cancelled() && github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository && needs.plan.outputs.screen_reader != 'none' }}";
  assert.equal(ci["sr-yield"].match(/^ {4}if: (.+)$/m)[1], same);
  assert.equal(ci["screen-reader"].match(/^ {4}if: (.+)$/m)[1], same);
  assert.match(ci["sr-yield"], /^ {4}needs: \[plan\]$/m);
  assert.match(ci["sr-yield"], /^ {8}run: node scripts\/sr-yield\.mjs$/m);
  assert.match(ci["screen-reader"], /^ {4}needs: \[plan, sr-yield\]$/m);
  assert.match(ci["screen-reader"], /^ {4}uses: \.\/\.github\/workflows\/screen-reader-lane\.yml$/m);
  assert.match(ci["screen-reader"], /^ {6}source_sha: \$\{\{ github\.event\.pull_request\.head\.sha \}\}$/m);
  assert.match(ci["screen-reader"], /^ {6}head_repo: \$\{\{ github\.event\.pull_request\.head\.repo\.full_name \}\}$/m);
  // The lane's guard reads that input, not the event payload a called workflow may not see, and refuses any other head repository.
  assert.match(srJobs().lane, /^ {10}HEAD_REPO: \$\{\{ inputs\.head_repo \}\}$/m);
  assert.match(ci["screen-reader"], /^ {6}specs: \$\{\{ needs\.plan\.outputs\.screen_reader_specs \}\}$/m);
  // The caller grants what the lane needs, and no secret reaches it.
  assert.match(ci["screen-reader"], /^ {4}permissions:\n {6}contents: read\n?$/m);
  assert.doesNotMatch(ci["screen-reader"], /secrets/);
  // The plan's lane step asks sr-impact's `pr` command only for a pull request into main from this repository, which runs
  // the lane when the change touches the lane's own files (#666); every other event and a fork wait for main's push run.
  const lane = stepScript(ci.plan, "Which screen-reader specs can the change reach?");
  for (const [event, baseRef, headRepo] of [["pull_request", "main", "someone/fork"], ["push", "", ""], ["merge_group", "", ""], ["pull_request", "release/v1.3.0", "ourostack/ouro-ui"]]) {
    const ran = runStep(lane, { EVENT: event, BASE_REF: baseRef, HEAD_REPO: headRepo, REPO: "ourostack/ouro-ui" });
    assert.equal(ran.status, 0, ran.stdout + ran.stderr);
    assert.doesNotMatch(ran.calls, /sr-impact/, `${event} ${baseRef} ${headRepo}`);
    assert.equal(ran.output.screen_reader, "none");
  }
  const asked = runStep(lane, { EVENT: "pull_request", BASE_REF: "main", HEAD_REPO: "ourostack/ouro-ui", REPO: "ourostack/ouro-ui" });
  assert.equal(asked.status, 0, asked.stdout + asked.stderr);
  assert.match(asked.calls, /^CALL node scripts\/sr-impact\.mjs pr HEAD\^1 HEAD$/m);
  // It fails closed: a selection that fails runs every spec.
  const failed = runStep(lane, { EVENT: "pull_request", BASE_REF: "main", HEAD_REPO: "ourostack/ouro-ui", REPO: "ourostack/ouro-ui" }, { nodeStatus: 1 });
  assert.equal(failed.status, 0, failed.stdout + failed.stderr);
  assert.deepEqual(failed.output, { screen_reader: "all", screen_reader_specs: "all" });
  // The ci check passes the lane's skip only when the plan selected no spec, and counts every other result.
  const parts = stepScript(ci.ci, "Every part passed");
  const passing = { CHECKS: "success", RELEASE_REHEARSAL: "success", ATTRIBUTION: "success", DESIGN: "success", FEEL_GATE: "success", BROWSER: "success", SUBSETS: "success", SCRIPTS: "success", SCRIPTS_BROWSER: "success", CHECK_NODE: "success", CHECK_NODE_MERGE: "success", COVERAGE: "success", BROWSER_FALLBACK: "skipped", FALLBACK: "", SCREEN_READER: "skipped", SCREEN_READER_RUN: "false" };
  assert.match(ci.ci, /^ {6}SCREEN_READER_RUN: \$\{\{ needs\.plan\.outputs\.screen_reader != 'none' \}\}$/m);
  assert.equal(runStep(parts, passing).status, 0);
  assert.equal(runStep(parts, { ...passing, SCREEN_READER_RUN: "true" }).status, 1, "a selected lane that was skipped fails ci");
  assert.equal(runStep(parts, { ...passing, SCREEN_READER_RUN: "true", SCREEN_READER: "success" }).status, 0);
  assert.equal(runStep(parts, { ...passing, SCREEN_READER: "failure" }).status, 1, "a lane that failed fails ci");
  assert.equal(runStep(parts, { ...passing, SCREEN_READER: "cancelled", SCREEN_READER_RUN: "true" }).status, 1);
});

test("the screen-reader lane reads the repository and nothing more, and holds no secret", () => {
  const text = screenReader();
  assert.match(text, /^permissions:\n {2}contents: read\nconcurrency:/m);
  assert.doesNotMatch(text, /secrets\./);
  const lane = workflow("screen-reader-lane.yml");
  assert.match(lane, /^permissions:\n {2}contents: read\njobs:/m);
  assert.doesNotMatch(lane, /secrets\.|: write$/m);
  const jobs = srJobs();
  assert.doesNotMatch(jobs.lane, /permissions:/);
  // Only the job that files the infrastructure issue may write issues, and it runs no Guidepup.
  const callers = callerJobs();
  assert.match(callers.lane, /^ {4}permissions:\n {6}contents: read$/m);
  assert.match(callers.report, /^ {4}permissions:\n {6}contents: read\n {6}issues: write$/m);
  assert.match(callers.report, /^ {4}if: failure\(\) && \(github\.event_name == 'schedule' \|\| github\.event_name == 'push'\)$/m);
  assert.doesNotMatch(callers.report, /guidepup|test:sr/i);
  assert.match(callers.report, /^ {10}CONTEXT: \$\{\{ github\.event_name == 'push' && 'push to main' \|\| 'nightly' \}\}$/m);
  assert.match(callers.report, /scripts\/sr-infra-issue\.sh "\$RUN_URL" "\$CONTEXT"/);
});

test("a pull request calls only the read-only lane: ci.yml's job grants contents: read, and nothing the lane's file or its jobs request is more", () => {
  const ci = ciJobs();
  assert.match(ci["screen-reader"], /^ {4}permissions:\n {6}contents: read\n?$/m);
  const lane = workflow("screen-reader-lane.yml");
  assert.match(lane, /^permissions:\n {2}contents: read\n/m);
  for (const [id, block] of Object.entries(srJobs())) assert.deepEqual(permissionsOf(block), {}, `${id} requests no permission of its own`);
  assert.doesNotMatch(lane, /^\s*[\w-]+: write$/m);
  // Every workflow ci.yml calls is one of these, and none may ask for more than the caller grants.
  for (const [, called] of workflow("ci.yml").matchAll(/uses: \.\/\.github\/workflows\/([\w.-]+)$/gm)) {
    assert.doesNotMatch(workflow(called), /^\s*[\w-]+: write$/m, `${called} asks for write access`);
  }
  // ci.yml itself writes no issues: rerun-guard.yml, a separate workflow_run workflow, is the only caller
  // that comments on #2469 when a push's rerun has no cause on record (scripts/rerun-guard.mjs).
  assert.equal(workflow("ci.yml").match(/issues: write/g)?.length ?? 0, 0);
});

test("the screen-reader lane's report upload is tried twice and never decides the lane's verdict (#2254)", () => {
  const lane = srJobs().lane;
  const first = lane.match(/- id: upload\n {8}if: (.*)\n {8}uses: actions\/upload-artifact@[0-9a-f]{40} # v[\d.]+\n {8}continue-on-error: true\n {8}with: &sr-report\n/);
  assert.ok(first, "the first upload continues on error and names its settings");
  assert.equal(first[1], "always() && steps.classify.outcome != 'skipped'");
  assert.match(lane, /^ {10}overwrite: true$/m);
  assert.match(lane, /- id: upload-again\n {8}if: always\(\) && steps\.upload\.outcome == 'failure'\n {8}uses: actions\/upload-artifact@[0-9a-f]{40} # v[\d.]+\n {8}continue-on-error: true\n {8}with: \*sr-report\n/);
  assert.match(lane, /if: always\(\) && steps\.upload-again\.outcome == 'failure'\n {8}run: echo "::warning title=Screen-reader report not uploaded::/);
  // A rerun replaces that report, so what screen-reader-revert.yml compares has a name for each attempt.
  assert.match(lane, /- if: always\(\) && steps\.classify\.outcome != 'skipped' && !inputs\.strict\n {8}uses: actions\/upload-artifact@[0-9a-f]{40} # v[\d.]+\n {8}continue-on-error: true\n {8}with:\n {10}name: sr-attempt-\$\{\{ matrix\.project \}\}-\$\{\{ matrix\.os \}\}-\$\{\{ github\.run_attempt \}\}\n/);
});

test("the screen-reader lane gates on VoiceOver on macos-26 and NVDA on windows-2025, with VoiceOver on macos-15 advisory nightly, at the commit it was given", () => {
  const lane = srJobs().lane;
  // The matrix for an event: the nightly run adds the advisory macos-15 job; a push to main, a dispatch and a pull request's call run the two that gate (#2097).
  const include = lane.match(/include: \$\{\{ (fromJSON\(.*\)) \}\}\n/)[1];
  const matrix = (event_name, strict = false) => runInNewContext(include.replace(/github\.event_name/g, JSON.stringify(event_name)).replace(/'/g, "`"), { fromJSON: JSON.parse, inputs: { strict } });
  const gate = [{ os: "macos-26", project: "voiceover", advisory: false }, { os: "windows-2025", project: "nvda", advisory: false }];
  const advisory = { os: "macos-15", project: "voiceover", advisory: true };
  assert.deepEqual(matrix("push"), gate);
  assert.deepEqual(matrix("schedule"), [gate[0], advisory, gate[1]]);
  assert.deepEqual(matrix("workflow_dispatch"), gate);
  assert.deepEqual(matrix("pull_request"), gate);
  // The nightly strict call runs VoiceOver on macos-26 alone, advisory, with the hint-only fallback off (#2085).
  assert.deepEqual(matrix("schedule", true), [{ os: "macos-26", project: "voiceover", advisory: true }]);
  assert.match(lane, /^ {6}SR_STRICT: \$\{\{ inputs\.strict && '1' \|\| '' \}\}$/m);
  // An advisory job's failure does not fail the run, whose conclusion release.yml reads; each job keeps its own artifact.
  assert.match(lane, /^ {4}continue-on-error: \$\{\{ matrix\.advisory \}\}$/m);
  assert.match(lane, /name: screen-reader-\$\{\{ matrix\.project \}\}-\$\{\{ matrix\.os \}\}\$\{\{ inputs\.strict && '-strict' \|\| '' \}\}\n/);
  // At most two macOS runners at once.
  assert.equal(matrix("schedule").filter((job) => job.os.startsWith("macos-")).length, 2);
  assert.equal(matrix("push").filter((job) => job.os.startsWith("macos-")).length, 1);
  assert.match(lane, /^ {4}runs-on: \$\{\{ matrix\.os \}\}$/m);
  assert.match(lane, /- uses: actions\/checkout@[0-9a-f]{40} # v[\d.]+\n {8}with:\n {10}ref: \$\{\{ inputs\.source_sha \|\| github\.sha \}\}\n {10}persist-credentials: false\n/);
  assert.match(lane, /^ {6}SOURCE_SHA: \$\{\{ inputs\.source_sha \|\| github\.sha \}\}$/m);
});

const sha = "a".repeat(40);
for (const [name, env, ok] of [
  ["a dispatched branch tip on a hosted runner", { SOURCE_SHA: sha, EVENT: "workflow_dispatch", DISPATCHED_SHA: sha, RUNNER_KIND: "github-hosted", HEAD: sha }, true],
  ["the nightly run of main", { SOURCE_SHA: sha, EVENT: "schedule", DISPATCHED_SHA: sha, RUNNER_KIND: "github-hosted", HEAD: sha }, true],
  ["a short SHA", { SOURCE_SHA: "abc1234", EVENT: "workflow_dispatch", DISPATCHED_SHA: "abc1234", RUNNER_KIND: "github-hosted", HEAD: "abc1234" }, false],
  ["an upper-case SHA", { SOURCE_SHA: "A".repeat(40), EVENT: "workflow_dispatch", DISPATCHED_SHA: "A".repeat(40), RUNNER_KIND: "github-hosted", HEAD: "A".repeat(40) }, false],
  ["an earlier commit in the dispatched branch's history", { SOURCE_SHA: sha, EVENT: "workflow_dispatch", DISPATCHED_SHA: "b".repeat(40), RUNNER_KIND: "github-hosted", HEAD: sha, COMPARED: "ahead" }, true],
  ["a SHA the dispatched branch's history does not have, such as a fork's", { SOURCE_SHA: sha, EVENT: "workflow_dispatch", DISPATCHED_SHA: "b".repeat(40), RUNNER_KIND: "github-hosted", HEAD: sha, COMPARED: "diverged" }, false],
  ["a SHA past the dispatched branch's tip", { SOURCE_SHA: sha, EVENT: "workflow_dispatch", DISPATCHED_SHA: "b".repeat(40), RUNNER_KIND: "github-hosted", HEAD: sha, COMPARED: "behind" }, false],
  ["a dispatched SHA whose place in history GitHub does not tell", { SOURCE_SHA: sha, EVENT: "workflow_dispatch", DISPATCHED_SHA: "b".repeat(40), RUNNER_KIND: "github-hosted", HEAD: sha, COMPARED: "" }, false],
  ["a checkout of another commit", { SOURCE_SHA: sha, EVENT: "workflow_dispatch", DISPATCHED_SHA: sha, RUNNER_KIND: "github-hosted", HEAD: "c".repeat(40) }, false],
  ["a self-hosted runner", { SOURCE_SHA: sha, EVENT: "workflow_dispatch", DISPATCHED_SHA: sha, RUNNER_KIND: "self-hosted", HEAD: sha }, false],
  ["a pull request from this repository on a hosted runner", { SOURCE_SHA: sha, EVENT: "pull_request", HEAD_REPO: "o/r", DISPATCHED_SHA: "c".repeat(40), RUNNER_KIND: "github-hosted", HEAD: sha }, true],
  ["a pull request whose head repository was deleted", { SOURCE_SHA: sha, EVENT: "pull_request", HEAD_REPO: "", DISPATCHED_SHA: "c".repeat(40), RUNNER_KIND: "github-hosted", HEAD: sha }, false],
  ["the spec files a change reaches", { SOURCE_SHA: sha, EVENT: "pull_request", HEAD_REPO: "o/r", DISPATCHED_SHA: "c".repeat(40), RUNNER_KIND: "github-hosted", HEAD: sha, SPECS: "registry/ouro/e2e/screen-reader/button.sr.spec.ts registry/ouro/e2e/screen-reader/dialog.sr.spec.ts" }, true],
  ["a spec file outside the lane", { SOURCE_SHA: sha, EVENT: "pull_request", HEAD_REPO: "o/r", DISPATCHED_SHA: "c".repeat(40), RUNNER_KIND: "github-hosted", HEAD: sha, SPECS: "registry/ouro/e2e/ouro/button.spec.ts" }, false],
  ["a command smuggled into the spec list", { SOURCE_SHA: sha, EVENT: "pull_request", HEAD_REPO: "o/r", DISPATCHED_SHA: "c".repeat(40), RUNNER_KIND: "github-hosted", HEAD: sha, SPECS: "registry/ouro/e2e/screen-reader/button.sr.spec.ts; rm -rf ." }, false],
]) {
  test(`the screen-reader lane's guard ${ok ? "lets through" : "stops"} ${name}`, () => {
    const guard = stepScript(srJobs().lane, "Check the commit and the runner");
    const result = spawnSync("bash", ["-e", "-o", "pipefail", "-c", `git() { echo "$HEAD"; }\ngh() { [ "$2" = "repos/o/r/compare/$SOURCE_SHA...$DISPATCHED_SHA" ] && [ -n "$COMPARED" ] && echo "$COMPARED"; }\n${guard}`], { encoding: "utf8", env: sandboxEnv({ REPO: "o/r", SPECS: "all", COMPARED: "", ...env, PROJECT: "voiceover" }) });
    assert.equal(result.status === 0, ok, result.stdout + result.stderr);
    if (!ok) assert.match(result.stdout, /::error::/);
  });
}

test("the screen-reader lane's guard stops a pull request from a fork", () => {
  const guard = stepScript(srJobs().lane, "Check the commit and the runner");
  const env = { SOURCE_SHA: sha, EVENT: "pull_request", HEAD_REPO: "someone/fork", DISPATCHED_SHA: "c".repeat(40), RUNNER_KIND: "github-hosted", HEAD: sha };
  const result = spawnSync("bash", ["-e", "-o", "pipefail", "-c", `git() { echo "$HEAD"; }\n${guard}`], { encoding: "utf8", env: sandboxEnv({ REPO: "o/r", SPECS: "all", ...env, PROJECT: "voiceover" }) });
  assert.notEqual(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /::error::A pull request from a fork \(someone\/fork\) never runs the screen-reader lane\./);
});

test("the screen-reader lane sets up Guidepup in two phases, setup --ci then install, through the bin its package declares", () => {
  const lane = srJobs().lane;
  const order = ["- run: pnpm i --frozen-lockfile", "- run: pnpm exec playwright install --with-deps webkit chromium", "name: Find Guidepup's setup command", 'run: pnpm exec "$GUIDEPUP" setup --ci', 'run: pnpm exec "$GUIDEPUP" install', 'pnpm test:sr "${specs[@]}" --project "$PROJECT"', "node scripts/sr-classify.mjs"];
  const at = order.map((line) => lane.indexOf(line));
  assert.ok(at.every((index) => index > 0), order.filter((_, index) => at[index] <= 0).join(", "));
  assert.deepEqual([...at].sort((a, b) => a - b), at, "in this order");
  assert.match(lane, /readFileSync\("node_modules\/@guidepup\/setup\/package\.json", "utf8"\)\)\.bin\)\[0\]/);
  const setup = JSON.parse(readFileSync(join(root, "node_modules/@guidepup/setup/package.json"), "utf8"));
  assert.deepEqual(Object.keys(setup.bin), ["guidepup"]);
  // The classification runs whatever failed before it, except the guard, and fails the job unless the lane passed.
  assert.match(lane, /^ {8}if: always\(\) && steps\.guard\.outcome == 'success'$/m);
});

test("the screen-reader lane annotates every failed verdict but an accessibility finding title=infra, so main's auto-revert reverts only for a finding about the components", () => {
  const classify = stepScript(srJobs().lane, "Classify the result");
  for (const [name, log, exit, annotated] of [
    ["an accessibility finding", `  ✘  1 [voiceover] › registry/ouro/e2e/screen-reader/button.sr.spec.ts:8:1 › Button\n    Error: [sr] no utterance matched /save/i; heard: "Close, button"\n  1 failed`, "1", false],
    ["an infrastructure failure", `  ✘  1 [voiceover] › registry/ouro/e2e/screen-reader/button.sr.spec.ts:8:1 › Button\n    Error: VoiceOver cannot be started\n  1 failed`, "1", true],
    ["a harness failure", "Error: No tests found", "1", true],
    ["a run with no log", "", "", true],
    ["a pass", `  ✓  1 [voiceover] › registry/ouro/e2e/screen-reader/button.sr.spec.ts:8:1 › Button (4.0s)\n  1 passed`, "0", false],
  ]) {
    const temp = scratchDir("ouro-sr-classify-");
    try {
      writeFileSync(join(temp, "sr.log"), log);
      const result = spawnSync("bash", ["-e", "-o", "pipefail", "-c", classify], { cwd: root, encoding: "utf8", env: sandboxEnv({ RUNNER_TEMP: temp, EXIT: exit }) });
      assert.equal(result.status === 0, exit === "0", `${name}: ${result.stdout}${result.stderr}`);
      assert.equal(/^::error title=infra::Screen-reader lane: /m.test(result.stdout), annotated, `${name}: ${result.stdout}`);
    } finally {
      rmSync(temp, { recursive: true, force: true });
    }
  }
});

test("the screen-reader lane tries Guidepup's OS setup once more when it fails, with a warning naming why (#2396)", () => {
  const lane = srJobs().lane;
  assert.match(lane, /^ {6}- id: os\n {8}name: Set up the OS for screen reader automation\n {8}continue-on-error: true\n/m);
  assert.match(lane, /^ {6}- name: Guidepup's OS setup failed; trying it once more \(#2396\)\n {8}if: steps\.os\.outcome == 'failure'\n {8}run: echo "::warning title=Guidepup setup failed::/m);
  assert.match(lane, /^ {6}- if: steps\.os\.outcome == 'failure'\n {8}env:\n {10}GUIDEPUP: \$\{\{ steps\.guidepup\.outputs\.bin \}\}\n {8}run: pnpm exec "\$GUIDEPUP" setup --ci$/m);
  assert.equal(lane.split('run: pnpm exec "$GUIDEPUP" setup --ci').length - 1, 2, "one try and one retry, no more");
});

test("on macOS the screen-reader lane clears what a failed setup left before it sets up again, and never fails on it (#7594)", () => {
  const lane = srJobs().lane;
  const step = lane.match(/^ {6}- name: Clear what the failed setup left, and print macOS's permission records\n {8}if: steps\.os\.outcome == 'failure' && runner\.os == 'macOS'\n {8}continue-on-error: true\n {8}timeout-minutes: 10\n {8}run: node scripts\/sr-permission-prompts\.mjs$/m);
  assert.ok(step);
  const setups = [...lane.matchAll(/run: pnpm exec "\$GUIDEPUP" setup --ci$/gm)].map((match) => match.index);
  assert.ok(setups[0] < step.index && step.index < setups[1], "between the two setups");
});

test("on macOS the screen-reader lane prints the permission records right after a second failed setup, and ends nothing then (#7594)", () => {
  assert.match(srJobs().lane, /^ {8}run: pnpm exec "\$GUIDEPUP" setup --ci\n {6}- name: Both setups failed; print macOS's permission records \(#7594\)\n {8}if: failure\(\) && steps\.os\.outcome == 'failure' && runner\.os == 'macOS'\n {8}continue-on-error: true\n {8}timeout-minutes: 5\n {8}run: node scripts\/sr-permission-prompts\.mjs --report$/m);
});

test("the lane runs the specs its input names before --project, or every spec when there are none, within its own hour", () => {
  const lane = srJobs().lane;
  assert.match(lane, /^ {6}SPECS: \$\{\{ inputs\.specs \|\| 'all' \}\}$/m);
  assert.match(lane, /if \[ "\$SPECS" != all \]; then read -r -a specs <<< "\$SPECS"; fi\n/);
  // A pull request's call and its dispatch and push share one limit: the budget job reads it from here for the called lane.
  assert.match(lane, /^ {4}timeout-minutes: 60$/m);
});

test("release names only screen-reader.yml's push runs, which a pull request's call never is, and Release auto waits for none", () => {
  assert.match(workflow("release.yml"), /gh run list --workflow screen-reader\.yml --commit "\$sha" --event push/);
  assert.doesNotMatch(workflow("release-auto.yml"), /screen-reader\.yml|Screen reader/);
});

test("the screen-reader lane runs after the tag, and a commit that breaks it twice is reverted through a pull request that merges on green", () => {
  const text = workflow("screen-reader-revert.yml");
  const on = text.split("\non:\n")[1].split(/\n(?=\S)/)[0];
  assert.match(on, /^ {2}workflow_run:\n {4}workflows: \[Screen reader\]\n {4}types: \[completed\]\n {4}branches: \[main\]$/m);
  assert.match(on, /^ {2}workflow_dispatch:\n {4}inputs:\n {6}run:\n/m, "a dispatched run of the lane starts it with its own id");
  assert.doesNotMatch(on, /pull_request|schedule/);
  assert.match(text, /^permissions: \{\}$/m);
  assert.match(text, /^concurrency:\n {2}group: screen-reader-revert\n {2}cancel-in-progress: false\n {2}queue: max$/m, "decisions take turns, and none is dropped");
  const jobs = jobsOf(text);
  const asks = jobs.decide.match(/^ {4}if: (.+)$/m)[1].replace(/'/g, "`");
  const decides = (event_name, run = {}) => Boolean(runInNewContext(asks, { github: { event_name, repository: "o/r", event: { workflow_run: { event: "push", conclusion: "failure", run_attempt: 1, head_repository: { full_name: "o/r" }, ...run } } } }));
  assert.ok(decides("workflow_dispatch"));
  assert.ok(decides("workflow_run"));
  assert.ok(decides("workflow_run", { conclusion: "success", run_attempt: 2 }), "a retry that passes lets the commits after it be judged");
  assert.ok(!decides("workflow_run", { conclusion: "success" }));
  assert.ok(!decides("workflow_run", { conclusion: "cancelled" }), "a push whose turn a newer one took");
  assert.ok(!decides("workflow_run", { event: "schedule" }));
  assert.ok(!decides("workflow_run", { head_repository: { full_name: "someone/fork" } }));
  assert.match(jobs.decide, /^ {10}ref: main\n {10}fetch-depth: (\d+)/m, "it runs main's script, over main's history");
  assert.equal(Number(jobs.decide.match(/fetch-depth: (\d+)/)[1]), WINDOW);
  assert.match(jobs.decide, /^ {8}run: node scripts\/sr-revert\.mjs$/m);
  assert.doesNotMatch(jobs.decide, /secrets\./, "the job that runs the repository's code never holds the app's key");
  assert.doesNotMatch(jobs.revert, /actions\/checkout|node scripts/, "the job that holds it runs no code from the repository");
  assert.match(jobs.revert, /^ {4}needs: \[decide\]\n {4}if: needs\.decide\.outputs\.pr != ''$/m);
  const revert = stepScript(text, "Revert the pull request, and merge the revert on green");
  assert.match(revert, /revertPullRequest\(input: \{ pullRequestId: \$id, body: \$body \}\)/);
  assert.match(jobs.decide, /^ {6}step: \$\{\{ steps\.decide\.outputs\.step \}\}$/m);
  assert.match(jobs.revert, /^ {10}STEP: \$\{\{ needs\.decide\.outputs\.step \}\}$/m);
  assert.match(revert, /gh pr edit "\$revert" --add-label red-main-fix\n/);
  assert.match(revert, /gh pr merge "\$revert" --auto --merge\n/);
  assert.doesNotMatch(text, /@(?![0-9a-f]{40}\b)[a-z]|--reviewer|--assignee|gh pr comment|gh issue comment/i, "it mentions and asks no one (an action pinned by its commit hash is not a mention)");
  assert.match(text, /GH_TOKEN: \$\{\{ steps\.app\.outputs\.token \}\}/, "the Ouro Current app opens the revert, so its checks run");
});

test("the screen-reader lane's report says which attempt it is, which scripts/sr-revert.mjs reads", () => {
  assert.match(stepScript(srJobs().lane, "Classify the result"), /echo "SR_ATTEMPT=\$GITHUB_RUN_ATTEMPT" >> "\$RUNNER_TEMP\/sr-class\.txt"\n/);
});

test("the screen-reader packages are pinned exactly, and test:sr runs its own config", () => {
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  for (const name of ["@guidepup/guidepup", "@guidepup/playwright", "@guidepup/setup"]) assert.match(pkg.devDependencies[name] ?? "", /^\d+\.\d+\.\d+$/, name);
  assert.equal(pkg.scripts["test:sr"], "playwright test --config playwright.screen-reader.config.ts");
  assert.ok(scriptTestFiles().includes("scripts/sr-classify.test.mjs"));
});

test("the site's end-to-end specs run against the build served as GitHub Pages serves it, over HTTP/2 and TLS", async () => {
  const main = (await import("../playwright.config.ts")).default;
  const site = main.projects.filter((project) => project.name.startsWith("site-"));
  assert.deepEqual(site.map((project) => project.name), ["site-chromium", "site-webkit"]);
  for (const project of site) {
    assert.equal(project.use.baseURL, "https://127.0.0.1:4179/", project.name);
    assert.equal(project.use.ignoreHTTPSErrors, true, project.name);
  }
  const server = main.webServer.find((entry) => entry.url === "https://127.0.0.1:4179/");
  assert.equal(server.command, "pnpm site:build && echo site:build complete 1>&2 && node site/scripts/serve-pages.mjs 4179 1>&2");
  assert.equal(server.ignoreHTTPSErrors, true);
  assert.match(readFileSync(join(root, "site/scripts/serve-pages.mjs"), "utf8"), /createSecureServer\(/);
  // Each site browser opens the voyage pages once before any spec (site/e2e/warm-up.ts).
  assert.equal(main.globalSetup, "./site/e2e/warm-up.ts");

  // Exercise Playwright's own log channel with a tiny build and the real Pages server, without opening a browser.
  const app = scratchDir("ouro-site-startup-");
  mkdirSync(join(app, "site/scripts"), { recursive: true });
  for (const file of ["serve-pages.mjs", "pages-bodies.mjs"]) copyFileSync(join(root, "site/scripts", file), join(app, "site/scripts", file));
  writeFileSync(join(app, "pnpm"), '#!/bin/sh\nset -e\n[ "$*" = site:build ]\necho bundle-chatter\nmkdir site/dist\necho built > site/dist/index.html\n', { mode: 0o755 });
  const socket = createServer();
  await new Promise((resolve) => socket.listen(0, "127.0.0.1", resolve));
  const { port } = socket.address();
  await new Promise((resolve) => socket.close(resolve));
  const webServer = { ...server, command: server.command.replace("4179", port), url: server.url.replace("4179", port) };
  writeFileSync(join(app, "playwright.config.mjs"), `export default ${JSON.stringify({ webServer })};`);
  writeFileSync(join(app, "site/startup.spec.mjs"), `import { test, expect } from "${import.meta.resolve("@playwright/test")}";
    test("the site answers", async ({ request }) => {
      const response = await request.get("${webServer.url}", { ignoreHTTPSErrors: true });
      expect((await response.text()).trim()).toBe("built");
    });`);
  const env = sandboxEnv({ DEBUG: "", FORCE_COLOR: "0" }, [app]);
  delete env.NODE_TEST_CONTEXT;
  const run = spawnSync(process.execPath, [join(root, "node_modules/@playwright/test/cli.js"), "test", "--reporter=list", "site/startup.spec.mjs"], { cwd: app, encoding: "utf8", env });
  assert.equal(run.status, 0, run.stderr + run.stdout);
  assert.doesNotMatch(run.stderr + run.stdout, /bundle-chatter/);
  assert.deepEqual(run.stderr.split(/\r?\n/).filter((line) => /site:build complete|Serving site\/dist/.test(line)), [
    "[WebServer] site:build complete",
    `[WebServer] Serving site/dist over HTTP/2 at ${webServer.url}`,
  ]);
});

test("the main Playwright config never runs a screen-reader spec, and the screen-reader config runs only those, one at a time", async () => {
  const main = (await import("../playwright.config.ts")).default;
  assert.ok(main.testIgnore instanceof RegExp && main.testIgnore.test("registry/ouro/e2e/screen-reader/checkbox.sr.spec.ts"));
  // Importing Guidepup throws where no screen reader is supported, as on the Linux runner that runs these tests.
  assert.doesNotMatch(readFileSync(join(root, "playwright.screen-reader.config.ts"), "utf8"), /from "@guidepup\//);
  const sr = (await import("../playwright.screen-reader.config.ts")).default;
  assert.equal(sr.testDir, "registry/ouro/e2e/screen-reader");
  assert.ok(sr.testMatch.test("dialog.sr.spec.ts") && !sr.testMatch.test("dialog.spec.ts"));
  assert.equal(sr.workers, 1);
  assert.equal(sr.retries, 0);
  assert.equal(sr.use.baseURL, "http://localhost:6006/");
  assert.deepEqual(
    { reuseExistingServer: sr.webServer.reuseExistingServer, url: sr.webServer.url, timeout: sr.webServer.timeout },
    { reuseExistingServer: false, url: "http://localhost:6006/iframe.html", timeout: 300_000 },
  );
  assert.match(sr.webServer.command, /^pnpm build-storybook .* && pnpm exec vite preview .*--port 6006/);
  const projects = Object.fromEntries(sr.projects.map((project) => [project.name, project]));
  assert.equal(projects.voiceover.use.defaultBrowserType, "webkit");
  assert.equal(projects.nvda.use.defaultBrowserType, "chromium");
  for (const name of ["voiceover", "nvda"]) {
    assert.equal(projects[name].use.headless, false, name);
    assert.deepEqual(projects[name].dependencies, ["stories"], name);
  }
});

/** release.yml's jobs, by name, each the text of its block. */
const releaseJobs = () =>
  Object.fromEntries(
    workflow("release.yml")
      .split("\njobs:\n")[1]
      .split(/\n(?= {2}[\w-]+:\n)/)
      .map((block) => [block.match(/^ {2}([\w-]+):/)[1], block]),
  );

/** The scopes a job block asks for, as `{ scope: level }`. */
const permissionsOf = (block) => {
  const lines = (block.split(/^ {4}permissions:\n/m)[1] ?? "").split("\n");
  const own = lines.slice(0, lines.findIndex((line) => !/^ {6}[\w-]+: \w+/.test(line)));
  return Object.fromEntries(own.map((line) => line.trim().match(/^([\w-]+): (\w+)/).slice(1)));
};

test("a release gives each job its own permissions, and none may write commit statuses or pull requests", () => {
  const release = workflow("release.yml");
  assert.match(release, /^permissions: \{\}$/m);
  const jobs = releaseJobs();
  assert.deepEqual(Object.keys(jobs), ["release", "prove", "proven", "pages", "finish", "handoff", "docs-pin", "attest"]);
  const permissions = permissionsOf;
  // It reads main's CI runs and the pull request merged as the commit, whose run may prove its tree (scripts/ci-proof.mjs).
  assert.deepEqual(permissions(jobs.release), {
    contents: "write",
    actions: "write",
    issues: "write",
    "pull-requests": "read",
  });
  // After a recorded incompatibility (#6855), prove installs from GitHub with read access alone, and proven publishes.
  assert.deepEqual(permissions(jobs.prove), { contents: "read" });
  assert.deepEqual(permissions(jobs.proven), { contents: "write" });
  assert.deepEqual(permissions(jobs.pages), { actions: "write", contents: "read" });
  assert.deepEqual(permissions(jobs.finish), { contents: "read", issues: "write" });
  // Only the handoff starts Release auto after a newer commit superseded this one (#6855): prove and proven start nothing.
  assert.deepEqual(permissions(jobs.handoff), { actions: "write", contents: "read" });
  assert.deepEqual(permissions(jobs["docs-pin"]), { actions: "write" });
  // It attaches the tag's registry.json to the release and signs an attestation for it.
  assert.deepEqual(permissions(jobs.attest), { contents: "write", "id-token": "write", attestations: "write" });
  for (const block of Object.values(jobs)) assert.doesNotMatch(block, /statuses: write|pull-requests: write/);
});


test("sr-infra-issue.sh opens the screen-reader-infra issue once, then comments on it, and prints it", () => {
  const scratch = join(root, ".tmp");
  mkdirSync(scratch, { recursive: true });
  const bin = mkdtempSync(join(scratch, "sr-issue-"));
  const log = join(bin, "calls.log");
  writeFileSync(join(bin, "gh"), `#!/usr/bin/env bash\nall="$*"\nprintf '%s\\n' "\${all//$'\\n'/ }" >> "${log}"\nif [ "$1 $2" = "issue list" ]; then printf '%s' "$OPEN"; fi\nif [ "$1 $2" = "issue create" ]; then echo https://github.com/o/r/issues/12; fi\n`);
  chmodSync(join(bin, "gh"), 0o755);
  const run = (open) =>
    spawnSync("bash", [join(root, "scripts/sr-infra-issue.sh"), "https://github.com/o/r/actions/runs/1", "nightly"], {
      encoding: "utf8",
      env: sandboxEnv({ OPEN: open, GH_REPO: "o/r" }, [bin]),
    });
  const first = run("");
  assert.equal(first.status, 0, first.stderr);
  assert.equal(first.stdout.trim(), "https://github.com/o/r/issues/12");
  const again = run("12");
  assert.equal(again.stdout.trim(), "https://github.com/o/r/issues/12");
  const calls = readFileSync(log, "utf8").trim().split("\n");
  assert.match(calls[0], /^label create screen-reader-infra /);
  assert.match(calls[1], /^issue list --state open --label screen-reader-infra /);
  assert.match(calls[2], /^issue create --title Screen-reader lane: infrastructure failure --label screen-reader-infra --body The screen-reader lane could not drive VoiceOver or NVDA \(nightly\): https:\/\/github\.com\/o\/r\/actions\/runs\/1/);
  assert.equal(calls[5], "issue comment 12 --body Failed again (nightly): https://github.com/o/r/actions/runs/1");
});

test("the workflows beside CI cancel only a pull request's superseded run: never a merge-queue, main or dispatched run", () => {
  const blocks = {
    "apple-release.yml": "  group: apple-release-${{ github.event_name }}-${{ github.event_name == 'pull_request' && github.ref || github.run_id }}",
    "conformance-exemptions.yml": "  group: conformance-exemptions-${{ github.event_name }}-${{ github.event_name == 'pull_request' && github.event.pull_request.number || github.run_id }}",
    "form-answer-proof.yml": "  group: form-answer-proof-${{ github.event_name }}-${{ github.event_name == 'pull_request' && github.ref || github.run_id }}",
    "flow-review.yml": "  group: flow-review-${{ github.event_name }}-${{ github.event_name == 'pull_request' && github.ref || github.run_id }}",
    "required-checks.yml": "  group: required-checks-${{ github.event_name }}-${{ github.event_name == 'pull_request' && github.ref || github.run_id }}",
    "main-green.yml": "  group: main-green-${{ github.event_name }}-${{ github.event_name == 'pull_request' && github.event.pull_request.number || github.run_id }}",
    "release-note.yml": "  group: release-note-${{ github.event_name }}-${{ github.event_name == 'pull_request' && github.event.pull_request.number || github.run_id }}",
    "stale-pages.yml": "  group: stale-pages-${{ github.event_name }}-${{ github.event_name == 'pull_request' && github.ref || github.run_id }}",
    "ax-xray.yml": "  group: ax-xray-${{ github.event_name }}-${{ github.event_name == 'pull_request' && github.ref || github.run_id }}",
    "ax-xray-systems.yml": "  group: ax-xray-systems-${{ github.event_name }}-${{ github.event_name == 'pull_request' && github.ref || github.run_id }}",
    "linked-folder.yml": "  group: linked-folder-${{ github.event_name }}-${{ github.event_name == 'pull_request' && github.ref || github.run_id }}",
    "first-run-windows.yml": "  group: first-run-windows-${{ github.event_name }}-${{ github.event_name == 'pull_request' && github.ref || github.run_id }}",
    "census-platforms.yml": "  group: census-platforms-${{ github.event_name }}-${{ github.event_name == 'pull_request' && github.ref || github.run_id }}",
    "incumbent.yml": "  group: incumbent-${{ github.event_name }}-${{ github.event_name == 'pull_request' && github.ref || github.run_id }}",
    "first-run-sso.yml": "  group: first-run-sso-${{ github.event_name }}-${{ github.event_name == 'pull_request' && github.ref || github.run_id }}",
    "chromium-floor-smoke.yml": "  group: chromium-floor-smoke-${{ github.event_name }}-${{ github.event_name == 'pull_request' && github.ref || github.run_id }}",
    "lcd-text-windows.yml": "  group: lcd-text-windows-${{ github.event_name }}-${{ github.event_name == 'pull_request' && github.ref || github.run_id }}",
    "feel-corners.yml": "  group: feel-corners-${{ github.event_name }}-${{ github.event_name == 'pull_request' && github.ref || github.run_id }}",
    "story-paint.yml": "  group: story-paint-${{ github.event_name }}-${{ github.event_name == 'pull_request' && github.ref || github.run_id }}",
    "feel-stability.yml": "  group: feel-stability-${{ github.event_name }}-${{ github.event_name == 'pull_request' && github.ref || github.run_id }}",
    "mirror-playwright-image.yml": "  group: mirror-playwright-image-${{ github.event_name }}-${{ github.event_name == 'pull_request' && github.event.pull_request.number || github.run_id }}",
  };
  for (const { file, text } of workflows) {
    const on = text.split(/^on:\n/m)[1].split(/\n(?=\S)/)[0];
    const events = [...on.matchAll(/^ {2}(\w+):/gm)].map((match) => match[1]);
    // A push to a pull request cancels the run it replaces, in every workflow a pull request starts.
    if (events.includes("pull_request")) assert.match(text, /^concurrency:$/m, `${file} runs on pull requests but cancels no superseded run`);
    if (file === "ci.yml" || !/^concurrency:$/m.test(text)) continue;
    const block = text.split(/^concurrency:\n/m)[1].split(/\n(?=\S)/)[0];
    // Install outputs' publish job has one that keeps every job that waits and cancels none; its own test below checks that.
    if (file !== "install-outputs.yml") assert.doesNotMatch(text.split(/^jobs:\n/m)[1], /^\s+concurrency:/m, `${file}: no job has a group of its own`);
    if (file === "headroom-report.yml") {
      // The report is rebuilt from main's latest run, so a newer run replaces one still queued or running instead of waiting behind it.
      assert.equal(block, "  group: headroom-report\n  cancel-in-progress: true");
    } else if (!events.includes("pull_request")) {
      assert.match(block, /^ {2}cancel-in-progress: false$/m, `${file} runs on no pull request, so it cancels nothing`);
    } else if (events.length > 1) {
      // A third run in a group replaces the one waiting there, cancel or not, so every run but a pull request's has its own group.
      assert.equal(block, [blocks[file], "  cancel-in-progress: ${{ github.event_name == 'pull_request' }}"].join("\n"), file);
    } else {
      assert.match(block, /^ {2}group: [\w-]+\$\{\{ github\.event\.pull_request\.number \}\}\n {2}cancel-in-progress: true$/, file);
    }
  }
});

/** A workflow expression's value, `${{ … }}` and all, in a context: GitHub's operators are JavaScript's here. */
const evaluate = (expression, context) => {
  const inner = expression.match(/^\$\{\{ (.+) \}\}$/)?.[1];
  if (inner === undefined) return expression;
  return runInNewContext(inner.replace(/([!=])=/g, "$1=="), context, { timeout: 100 });
};
/** A workflow's top-level concurrency group and cancel-in-progress, evaluated for an event. */
const concurrencyFor = (text, github) => {
  const block = text.split(/^concurrency:\n/m)[1].split(/\n(?=\S)/)[0];
  const group = block.match(/^ {2}group: (.+)$/m)[1].replace(/\$\{\{ (.+?) \}\}/g, (whole) => String(evaluate(whole, { github })));
  return { group, cancel: String(evaluate(block.match(/^ {2}cancel-in-progress: (.+)$/m)[1], { github })) };
};
const pullRequest = (number, run, attempt = 1) => ({ event_name: "pull_request", ref: `refs/pull/${number}/merge`, run_id: run, run_attempt: String(attempt), event: { pull_request: { number } } });

test("every workflow a pull request starts cancels that pull request's superseded run of it, and only that: its group is per pull request and per workflow", () => {
  const prWorkflows = workflows.filter(({ text }) => /^ {2}pull_request:/m.test(text.split(/^on:\n/m)[1].split(/\n(?=\S)/)[0]));
  assert.ok(["ci.yml", "claims.yml", "conformance-exemptions.yml", "form-answer-proof.yml"].every((file) => prWorkflows.some((workflow) => workflow.file === file)));
  const groups = new Map();
  for (const { file, text } of prWorkflows) {
    assert.match(text, /^concurrency:$/m, `${file} runs on pull requests but cancels no superseded run`);
    const first = concurrencyFor(text, pullRequest(12, 1));
    // A new push to the same pull request lands in the same group, and cancels the run there.
    assert.deepEqual(concurrencyFor(text, pullRequest(12, 2)), first, `${file}: a pull request's next run shares its group`);
    assert.equal(first.cancel, "true", `${file} cancels a pull request's superseded run`);
    // Another pull request's run is never in it.
    assert.notEqual(concurrencyFor(text, pullRequest(13, 3)).group, first.group, `${file}: two pull requests share a group`);
    // Nor is another workflow's run: a group shared across workflows would cancel one with the other.
    assert.ok(!groups.has(first.group), `${file} shares its group with ${groups.get(first.group)}`);
    groups.set(first.group, file);
    // A merge-queue entry, a push to main, a dispatch or a schedule is never cancelled, and never waits in another run's group.
    const events = [...text.split(/^on:\n/m)[1].split(/\n(?=\S)/)[0].matchAll(/^ {2}(\w+):/gm)].map((match) => match[1]).filter((event) => event !== "pull_request");
    for (const event_name of events) {
      const github = (run) => ({ event_name, ref: event_name === "merge_group" ? "refs/heads/gh-readonly-queue/main/pr-12-abc" : "refs/heads/main", run_id: run, event: {} });
      const one = concurrencyFor(text, github(1));
      assert.equal(one.cancel, "false", `${file}: a ${event_name} run is never cancelled`);
      assert.notEqual(concurrencyFor(text, github(2)).group, one.group, `${file}: two ${event_name} runs share a group`);
    }
  }
});

test("Install outputs keeps only the newest waiting push, never replaces a run started by hand, and publishes one run at a time", () => {
  const { text } = workflows.find(({ file }) => file === "install-outputs.yml");
  const main = (event_name, run_id) => concurrencyFor(text, { event_name, run_id, ref: "refs/heads/main" });
  assert.deepEqual(main("push", 1), main("push", 2), "a push waits in the last push's place");
  assert.deepEqual(main("push", 1), main("schedule", 3));
  assert.equal(main("push", 1).cancel, "false", "a run that has started finishes");
  assert.notEqual(main("workflow_dispatch", 4).group, main("push", 1).group);
  assert.notEqual(main("workflow_dispatch", 4).group, main("workflow_dispatch", 5).group);
  const { concurrency, jobs } = parse(text);
  assert.equal(concurrency.queue, undefined, "keeping every waiting push built a queue of 40 runs");
  assert.deepEqual(jobs.publish.concurrency, { group: "install-outputs-publish", "cancel-in-progress": false, queue: "max" });
});

test("a pull request that changes nothing the browser tests read skips the browser shards, and the checks that read them still pass", () => {
  const jobs = ciJobs();
  assert.match(jobs.plan, /^ {6}browser: \$\{\{ steps\.browser\.outputs\.run \}\}$/m);
  const decide = stepScript(jobs.plan, "Can the change reach the browser shards?");
  const pr = { EVENT: "pull_request", REF: "refs/pull/12/merge", BASE_REF: "main", BASE: "HEAD^1" };
  const asked = runStep(decide, pr);
  assert.match(asked.calls, /^CALL node scripts\/ci-relevance\.mjs browser HEAD\^1 HEAD$/m);
  assert.match(runStep(decide, { EVENT: "merge_group", REF: "refs/heads/gh-readonly-queue/main/pr-12-abc", BASE: "deadbeef" }).calls, /^CALL node scripts\/ci-relevance\.mjs browser deadbeef HEAD$/m);
  // The stand-in node writes nothing: the decision is the script's. When it fails, the shards run.
  assert.deepEqual(runStep(decide, pr, { nodeStatus: 1 }).output, { run: "true" });
  for (const env of [{ EVENT: "merge_group", REF: "refs/heads/gh-readonly-queue/main/pr-12-abc", BASE: "" }, { EVENT: "push", REF: "refs/heads/main", BASE: "" }, { EVENT: "workflow_dispatch", REF: "refs/heads/release/v1.0.0", BASE: "" }]) {
    const result = runStep(decide, env);
    assert.doesNotMatch(result.calls, /ci-relevance/, JSON.stringify(env));
    assert.deepEqual(result.output, { run: "true" }, JSON.stringify(env));
  }
  // The shards skip only on browser=false: a plan that failed or never ran leaves it empty, and they run.
  const runs = (browser) => runInNewContext(browserRuns.slice(4, -3).replace("!cancelled()", "true").replace("needs.plan.outputs.tested", "''").replace("needs.plan.outputs.browser", "value"), { value: browser });
  assert.deepEqual(["", "true", "false"].map(runs), [true, true, false]);
  assert.equal(jobs.browser.match(/^ {4}if: (.+)$/m)?.[1], browserRuns);
  // The coverage job passes with nothing measured only when the plan skipped them and they did skip.
  assert.match(jobs.coverage, /^ {6}BROWSER_RUN: \$\{\{ needs\.plan\.outputs\.browser != 'false' \}\}$/m);
  assert.match(jobs.coverage, /^ {6}ran: \$\{\{ steps\.shards\.outputs\.ran \}\}$/m);
  const passed = stepScript(jobs.coverage, "Every browser shard passed");
  assert.deepEqual(runStep(passed, { BROWSER_RUN: "false", BROWSER: "skipped" }).output, { ran: "false" });
  assert.equal(runStep(passed, { BROWSER_RUN: "false", BROWSER: "skipped" }).status, 0);
  assert.deepEqual(runStep(passed, { BROWSER_RUN: "true", BROWSER: "success" }).output, { ran: "true" });
  for (const [run, result] of [["true", "skipped"], ["false", "success"], ["false", "failure"]]) assert.equal(runStep(passed, { BROWSER_RUN: run, BROWSER: result }).status, 1, `${run} ${result}`);
  // Every other coverage step waits for shards that ran.
  const steps = jobs.coverage.slice(jobs.coverage.indexOf("    steps:")).split(/\n {6}- /).slice(2);
  for (const step of steps) assert.match(step, /^(id: \w+\n {8})?if: env\.BROWSER_RUN == 'true'( && steps\.tests\.outputs\.fallback != 'true')?$/m, step);
  // The ci check counts a skip as a pass only when the plan asked for it.
  assert.match(jobs.ci, /^ {6}browser: \$\{\{ needs\.plan\.outputs\.browser != 'false' \}\}$/m);
  assert.match(jobs.ci, /^ {6}BROWSER_RUN: \$\{\{ needs\.plan\.outputs\.browser != 'false' \}\}$/m);
  const parts = stepScript(jobs.ci, "Every part passed");
  const ok = { CHECKS: "success", RELEASE_REHEARSAL: "success", ATTRIBUTION: "success", DESIGN: "success", FEEL_GATE: "success", BROWSER: "skipped", SUBSETS: "skipped", SCRIPTS: "success", SCRIPTS_BROWSER: "success", CHECK_NODE: "success", CHECK_NODE_MERGE: "success", COVERAGE: "success", BROWSER_FALLBACK: "skipped", SCREEN_READER: "skipped", SCREEN_READER_RUN: "false", FALLBACK: "" };
  assert.equal(runStep(parts, { ...ok, BROWSER_RUN: "false" }).status, 0);
  assert.equal(runStep(parts, { ...ok, BROWSER_RUN: "true" }).status, 1);
  assert.equal(runStep(parts, { ...ok, BROWSER_RUN: "false", BROWSER: "failure" }).status, 1);
  assert.equal(runStep(parts, { ...ok, BROWSER_RUN: "false", COVERAGE: "failure" }).status, 1);
});

test("the plan names the design shards' pages and count: every page in a full run's shards off a pull request into main and on a change to ci.yml, a subset only from scripts/design-pages.mjs", () => {
  const jobs = ciJobs();
  assert.match(jobs.plan, /^ {6}design_pages: \$\{\{ steps\.push\.outputs\.design_pages \|\| steps\.design-pages\.outputs\.pages \}\}$/m);
  assert.match(jobs.plan, /^ {6}design_shards: \$\{\{ steps\.push\.outputs\.design_shards \|\| steps\.design-pages\.outputs\.shards \}\}$/m);
  assert.match(jobs.plan, /^ {6}design_matrix: \$\{\{ steps\.push\.outputs\.design_matrix \|\| steps\.design-pages\.outputs\.matrix \}\}$/m);
  const decide = stepScript(jobs.plan, "Which pages can the change reach?");
  assert.match(decide, /elif \[ "\$EVENT" = merge_group \] \|\| \[ "\$EVENT" = pull_request \]; then\n +node scripts\/design-pages\.mjs --full 28\n *else\n +node scripts\/design-pages\.mjs --full 6/);
  assert.match(decide, /git diff --name-only "\$BASE" HEAD \| grep -qx "\.github\/workflows\/ci\.yml"; then\n +node scripts\/design-pages\.mjs --full 28/);
  assert.match(decide, /node scripts\/design-pages\.mjs "\$BASE" HEAD \|\| node scripts\/design-pages\.mjs --full 28/);
});

test("Screens checks main's screens daily and on demand, never a pull request's: CI's design shards gate a pull request", () => {
  const { text } = workflows.find(({ file }) => file === "screens.yml");
  const jobs = Object.fromEntries(text.split(/^jobs:\n/m)[1].split(/\n(?= {2}[\w-]+:\n)/).map((block) => [block.match(/^ {2}([\w-]+):/)[1], block]));
  assert.deepEqual(Object.keys(jobs), ["yield", "site-build", "screens-shard", "screens"]);
  // The queue goes first: site-build and the shards wait on yield, and site/dist is built once and shared with all 80 shards.
  assert.match(jobs["site-build"], /^ {4}needs: \[yield\]$/m);
  assert.match(jobs["site-build"], /run: pnpm site:build/);
  assert.match(jobs["site-build"], /run: rm -rf site\/dist\/brand/);
  assert.match(jobs["site-build"], /^ {4}runs-on: ubuntu-latest$/m);
  assert.doesNotMatch(jobs["site-build"], /^ {4}container:/m);
  assert.match(jobs["site-build"], /site-dist-\$\(git rev-parse 'HEAD\^\{tree\}'\)/);
  assert.match(jobs["screens-shard"], /^ {4}needs: \[yield, site-build\]$/m);
  assert.doesNotMatch(jobs["screens-shard"], /pnpm site:build/);
  assert.match(jobs["screens-shard"], /name: \$\{\{ needs\.site-build\.outputs\.artifact \}\}/);
  assert.match(jobs["screens-shard"], /run: cp -al site\/public\/brand site\/dist\/brand/);
  assert.match(jobs["screens-shard"], /shard: \$\{\{ matrix\.shard \}\}\/80/);
  assert.match(jobs.yield, /yield-to-default-branch\/yield\.mjs/);
  // A pull request starts none of its runners: no pull_request or push trigger, only the daily run and a dispatch.
  assert.match(text, /^on:\n {2}schedule:\n {4}- cron: "[^"]+"\n {2}workflow_dispatch:\npermissions:/m);
  assert.doesNotMatch(text.split(/^permissions:/m)[0], /^ {2}(pull_request|pull_request_target|push|merge_group):/m);
  assert.match(jobs.screens, /^ {4}needs: \[screens-shard\]\n {4}if: \$\{\{ !cancelled\(\) \}\}$/m);
  // It reports and never fails on check findings: the gate is CI's design shards, which run on a pull request the site can reach.
  // site-build fails loudly if pnpm site:build breaks, rather than skipping every shard and turning the sweep green.
  for (const name of ["yield", "screens-shard", "screens"]) assert.match(jobs[name], /^ {8}continue-on-error: true$/m);
  assert.doesNotMatch(jobs["site-build"], /continue-on-error: true/);
  assert.match(ciJobs().design, /^ {4}if: .*needs\.plan\.outputs\.design != 'false'/m);
  // This workflow and the check it runs are among what the design shards' relevance reads.
  assert.equal(relevance("screens", [".github/workflows/screens.yml"]).run, true);
  assert.equal(relevance("screens", [".github/actions/check/action.yml"]).run, true);
});

test("CI's plan prints the repository's queued runs in its summary, and an API that does not answer stops nothing", () => {
  const script = stepScript(ciJobs().plan, "Queued runs");
  const dir = scratchDir("ouro-queued-");
  const summary = (ghStatus) => {
    const file = join(dir, `summary-${ghStatus}.md`);
    writeFileSync(file, "");
    const result = spawnSync("bash", ["-e", "-o", "pipefail", "-c", `gh() { echo "$*" > "${dir}/call"; [ "$GH_STATUS" = 0 ] || return "$GH_STATUS"; echo 39; }\n${script}`], {
      encoding: "utf8",
      env: sandboxEnv({ GH_STATUS: String(ghStatus), GITHUB_STEP_SUMMARY: file, REPO: "o/r" }),
    });
    assert.equal(result.status, 0, result.stderr);
    return readFileSync(file, "utf8");
  };
  assert.equal(summary(0), "**Queued runs** in o/r as this run planned: 39\n");
  assert.equal(readFileSync(join(dir, "call"), "utf8"), "api repos/o/r/actions/runs?status=queued&per_page=1 --jq .total_count\n");
  assert.equal(summary(1), "**Queued runs** in o/r as this run planned: unknown (the API did not answer)\n");
});

test("the conformance exemptions check runs on each pull request and its description's edits, and passes in the merge queue without checking", () => {
  const { text } = workflows.find(({ file }) => file === "conformance-exemptions.yml");
  assert.match(text, /^on:\n {2}pull_request:\n {4}types: \[opened, edited, synchronize, reopened\]\n {2}merge_group:\n(?: {2}#.*\n)? {2}push:\n {4}branches: \[main\]\n {2}workflow_dispatch:\n/m);
  assert.match(text, /^ {4}name: conformance exemptions$/m);
  const steps = text.slice(text.indexOf("    steps:")).split(/\n {6}- /).slice(1);
  const queue = steps.filter((step) => /^if: github\.event_name == 'merge_group'$/m.test(step));
  assert.equal(queue.length, 1);
  assert.doesNotMatch(queue[0], /uses:|node |pnpm /);
  // A dispatched run (Release's, on a pull request or queue entry GITHUB_TOKEN made) checks too, against main.
  for (const step of steps.filter((step) => !queue.includes(step))) assert.match(step, /^if: github\.event_name != 'merge_group'$/m, step);
  assert.match(text, /^ {10}BASE_REF: \$\{\{ github\.base_ref \|\| 'main' \}\}$/m);
  assert.match(text, /BASE_REF="origin\/\$BASE_REF" node scripts\/conformance-exemptions\.mjs/);
});

test("the release note check runs on each pull request and its description's edits, reads the description from the environment only, and installs nothing", () => {
  const { text } = workflows.find(({ file }) => file === "release-note.yml");
  assert.match(text, /^on:\n {2}pull_request:\n {4}types: \[opened, edited, synchronize, reopened\]\n {2}merge_group:\n(?: {2}#.*\n)? {2}push:\n {4}branches: \[main\]\n {2}workflow_dispatch:\n/m);
  assert.match(text, /^ {4}name: release note$/m);
  assert.match(text, /^ {10}PR_BODY: \$\{\{ github\.event\.pull_request\.body \}\}$/m);
  assert.equal(text.match(/pull_request\.body/g).length, 1);
  assert.doesNotMatch(text, /pnpm/);
  assert.match(text, /BASE_REF="origin\/\$BASE_REF" node scripts\/release-note\.mjs/);
});

test("CI rehearses the release commit on every run: release.yml's own edits, for a version with no tag yet, then the checks and the site build that read them", () => {
  // release.yml writes the release commit with the same script the rehearsal runs.
  const release = workflow("release.yml");
  const push = release.slice(release.indexOf("name: Push the release branch"));
  const pushStep = push.split(/\n {6}- /)[0];
  assert.match(pushStep, /^ {10}scripts\/release-commit\.sh "\$VERSION"$/m);
  assert.doesNotMatch(pushStep, /^ +node scripts\/(registry\.mts --release|latest-release\.mjs set)/m);
  const script = readFileSync(join(root, "scripts/release-commit.sh"), "utf8");
  for (const line of ['node scripts/latest-release.mjs set "v$version"', "pnpm run docs", 'node scripts/registry.mts --release "$version"', '  node scripts/changes.mjs assemble changes --since "$last" > CHANGES.md']) assert.ok(script.includes(`\n${line}\n`), line);
  // The rehearsal runs in its own parallel release-rehearsal job beside checks (part of the required ci check).
  const jobs = ciJobs();
  const block = jobs["release-rehearsal"];
  assert.ok(block, "ci.yml defines a release-rehearsal job");
  assert.match(block, /^ {4}needs: \[plan\]$/m);
  assert.equal(block.match(/^ {4}if: (.+)$/m)?.[1], untested);
  assert.match(block, /^ {4}timeout-minutes: 10$/m);
  assert.doesNotMatch(jobs.checks, /name: Release rehearsal/);
  assert.ok(jobs.ci.match(/^ {4}needs: \[([^\]]*)\]$/m)[1].split(", ").includes("release-rehearsal"));
  assert.match(stepScript(jobs.ci, "Every part passed"), /"release-rehearsal=\$RELEASE_REHEARSAL"/);
  const step = stepScript(block, "Release rehearsal");
  const run = (tagExists) => {
    const stubs = `pnpm() { printf 'CALL pnpm %s (%s, base %s)\\n' "$*" "$GITHUB_REF" "$GITHUB_BASE_REF"; }\nscripts/release-commit.sh() { printf 'CALL release-commit %s\\n' "$*"; }\ngit() { return ${tagExists ? 0 : 1}; }`;
    // As on a pull request into main, where registry --check fails a pinned registry.json.
    return spawnSync("bash", ["-e", "-o", "pipefail", "-c", `${stubs}\n${step}`], { cwd: root, encoding: "utf8", env: sandboxEnv({ GITHUB_REF: "refs/pull/9/merge", GITHUB_BASE_REF: "main" }) });
  };
  const [major, minor, patch] = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).ouro.latestRelease.slice(1).split(".").map(Number);
  const next = `${major}.${minor}.${patch + 1}`;
  const rehearsed = run(false);
  assert.equal(rehearsed.status, 0, rehearsed.stderr);
  const branch = `(refs/heads/release/v${next}, base )`;
  assert.equal(rehearsed.stdout, [`CALL release-commit ${next}`, ...["registry --check", "run docs --check", "claims:check", "site:build"].map((command) => `CALL pnpm ${command} ${branch}`), ""].join("\n"));
  // A version whose tag exists would not rehearse a release that has none.
  const tagged = run(true);
  assert.equal(tagged.status, 1);
  assert.match(tagged.stdout, new RegExp(`^::error::v${next.replace(/\./g, "\\.")} already exists here`, "m"));
});

/**
 * Whether file's text has entry's exact title (a Vitest title is literal), or, for a Playwright title built from a
 * template literal (`` test(`...${expr}...`) ``), matches one of the file's `test(` template literals once each
 * `${...}` interpolation is wildcarded: a resolved title (with its run's real numbers) cannot appear literally in its
 * own un-executed source.
 */
const hasQuarantinedTitle = (file, title) => {
  let text = readFileSync(join(root, file), "utf8");
  // A suite whose tests a shared helper declares (test/control-suite.tsx) names them there, in a file it imports.
  for (const [, from] of text.matchAll(/from "(\.\/[^"]+\.tsx?)"/g)) {
    const helper = join(root, dirname(file), from);
    if (existsSync(helper)) text += `\n${readFileSync(helper, "utf8")}`;
  }
  // Vitest joins describe and title with " > "; Playwright's failure lines join them with "›" (playwrightFailLine).
  const last = title.split(/ > | › /).at(-1);
  if (text.includes(last)) return true;
  // A Vitest `it.each` title names its row's fields with `$id`: "$id has no axe violations" is one test per story.
  const templates = [...[...text.matchAll(/test(?:\.\w+)?\(`([^`]*)`/g)].map((match) => match[1]), ...[...text.matchAll(/"([^"\n]*\$\w+[^"\n]*)"/g)].map((match) => match[1].replace(/\$(\w+)/g, "${$1}"))];
  return templates.some((template) => {
    // A template that is mostly placeholder matches any title, so it proves nothing.
    if (template.replace(/\$\{[^}]*\}/g, "").trim().length < 12) return false;
    const pattern = template
      .split(/\$\{[^}]*\}/)
      .map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))
      .join(".*?");
    return new RegExp(`^${pattern}$`, "s").test(last);
  });
};

test("a quarantined title matches a test's literal title or its it.each template, and a misspelling matches neither", () => {
  assert.ok(hasQuarantinedTitle("test/stories.test.tsx", "at 1280 px > light > NavigationRail/Overflow has no axe violations, closed and with each overlay open"));
  assert.ok(!hasQuarantinedTitle("test/stories.test.tsx", "at 1280 px > light > NavigationRail/Overflow has no axe violatons, closed and with each overlay open"));
  assert.ok(!hasQuarantinedTitle("test/stories.test.tsx", "at 1280 px > light > NavigationRail/Overflow has no axe violatons, closed and with each overlay open "));
});

test("a quarantined title may be a test a suite's imported helper declares", () => {
  assert.ok(hasQuarantinedTitle("test/controls.test.tsx", "no control is left unmarked at 1280 px > NavigationRail/Overflow leaves no control unmarked"));
  assert.ok(!hasQuarantinedTitle("test/controls.test.tsx", "no control is left unmarked at 1280 px > NavigationRail/Overflow leaves every control unmarked"));
});

test("every quarantined test names its test (project, file and title), an issue and an owner, and its file has that test", () => {
  const entries = JSON.parse(readFileSync(quarantineFile, "utf8"));
  assert.deepEqual(entryProblems(entries), []);
  for (const entry of entries) {
    assert.ok(existsSync(join(root, entry.file)), `${entry.file} does not exist`);
    if (entry.title !== "*") assert.ok(hasQuarantinedTitle(entry.file, entry.title), `${entry.file} has no test "${entry.title}"`);
  }
  // Each part is required.
  const whole = { project: "ouro-webkit", file: "registry/ouro/components/ouro/calendar/calendar.test.tsx", title: "Calendar > range > previews", issue: "https://github.com/ourostack/ouro-ui/issues/1", owner: "someone", expiry: "2099-01-01T00:00:00Z" };
  assert.deepEqual(entryProblems([whole]), []);
  for (const key of ["project", "file", "title", "issue", "owner", "expiry"]) {
    const without = { ...whole };
    delete without[key];
    assert.equal(entryProblems([without]).length, 1, key);
    assert.equal(entryProblems([{ ...whole, [key]: " " }]).length, 1, key);
  }
  assert.match(entryProblems([{ ...whole, issue: "#351" }])[0], /no issue URL/);
  assert.deepEqual(entryProblems({}), ["the quarantine must be a JSON array of entries"]);
});

// A job's log as `gh run view --job <id> --log` prints it (job, step, timestamp), from the two
// failures of the v1.2.15 rehearsals: CI runs 41270773113 (install (shadcn@latest, nova)) and
// 41256825697 (browser (5/6), with the ci gate after it).
const logLines = (job, lines) => lines.map((line) => `${job}\tUNKNOWN STEP\t2026-11-01T04:01:29.8723458Z ${line}`).join("\n");
// The same log as `gh api repos/<repo>/actions/jobs/<id>/logs` serves it: a byte-order mark, then
// each line with its timestamp only. GitHub serves this once the job has ended, even while the rest
// of its run is still going, where `gh run view --log` refuses.
const apiLog = (log) => `\uFEFF${log.split("\n").map((line) => line.replace(/^[^\t]*\t[^\t]*\t/, "")).join("\n")}`;
const calendarTitle = "Calendar > range > picks a start and an end, in either order, and previews the range in between";
const calendarLog = logLines("install (shadcn@latest, nova)", [
  "\x1b[31m❯\x1b[39m  ouro-webkit (webkit)  src/components/ouro/calendar/calendar.test.tsx (38 tests | 1 failed) 7350ms",
  "⎯⎯⎯⎯⎯⎯⎯ Failed Tests 1 ⎯⎯⎯⎯⎯⎯⎯",
  ` FAIL   ouro-webkit (webkit)  src/components/ouro/calendar/calendar.test.tsx > ${calendarTitle}`,
  "AssertionError: expected false to be true // Object.is equality",
  " Test Files  1 failed | 372 passed (373)",
  "      Tests  1 failed | 9828 passed | 1 expected fail | 29 skipped (9859)",
  "##[error]Process completed with exit code 1.",
]);
const browserShards = /name: browser \(\$\{\{ matrix\.shard \}\}\/\$\{\{ needs\.plan\.outputs\.full != 'false' && (\d+) \|\|/.exec(workflow("ci.yml"))[1];
const diveTitle = "pressing Dive > ends early on a click, which reaches nothing under the water, or on the button under it";
const diveLog = logLines(`browser (5/${browserShards})`, [
  ` FAIL   site (chromium)  site/src/voyage/dive/dive.test.tsx > ${diveTitle}`,
  " Test Files  1 failed | 75 passed (76)",
  "      Tests  1 failed | 3284 passed | 4 skipped (3289)",
  "##[error]TimeoutError: locator.click: Timeout 12185ms exceeded.",
]);
const calendarEntry = { project: "ouro-webkit", file: "registry/ouro/components/ouro/calendar/calendar.test.tsx", title: calendarTitle, issue: "https://github.com/ourostack/ouro-ui/issues/351", owner: "arimendelow", open: true };
const diveEntry = { project: "site", file: "site/src/voyage/dive/dive.test.tsx", title: diveTitle, issue: "https://github.com/ourostack/ouro-ui/issues/2", owner: "someone", open: true };

test("the quarantine reads a job's failed Vitest tests from its log, and anything else that failed", () => {
  assert.deepEqual(failedTests(calendarLog), { tests: [{ project: "ouro-webkit", file: "src/components/ouro/calendar/calendar.test.tsx", title: calendarTitle }], failed: 1, unexplained: [] });
  assert.deepEqual(failedTests(diveLog).tests, [{ project: "site", file: "site/src/voyage/dive/dive.test.tsx", title: diveTitle }]);
  // gh's escaped colours too.
  assert.equal(failedTests(calendarLog.replaceAll("\x1b[", "^[[")).tests.length, 1);
  // The jobs API's form of the same log (no job and step columns, a byte-order mark first) reads the same.
  assert.deepEqual(failedTests(apiLog(calendarLog)), failedTests(calendarLog));
  // A file that did not load, or an unhandled error, names no test.
  assert.deepEqual(failedTests(logLines("j", [" FAIL   site (chromium)  site/src/a.test.tsx [ site/src/a.test.tsx ]"])).unexplained, ["FAIL   site (chromium)  site/src/a.test.tsx [ site/src/a.test.tsx ]"]);
  assert.equal(failedTests(logLines("j", ["      Errors  1 error"])).unexplained.length, 1);
  assert.deepEqual(failedTests(logLines("j", ["Type error: nothing failed in a test"])), { tests: [], failed: 0, unexplained: [] });
  // The installed copy of a registry test is the same test; another project, file or title is not.
  const installed = failedTests(calendarLog).tests[0];
  assert.ok(names(calendarEntry, installed));
  assert.ok(names(calendarEntry, { ...installed, file: calendarEntry.file }));
  assert.ok(!names(calendarEntry, { ...installed, project: "ouro-chromium" }));
  assert.ok(!names(calendarEntry, { ...installed, file: "src/components/ouro/calendar/other.test.tsx" }));
  assert.ok(!names(calendarEntry, { ...installed, title: "Calendar > range > something else" }));
});

const latencyTitle = "interaction latency › the menu on / opens within 100 ms (p95 of 20 or 40, median within 128 ms) on a phone with a 4× slower CPU";
const latencyLog = logLines(`browser (5/${browserShards})`, [
  `  ✘  1 [chromium] › site/e2e/site-menu.latency.spec.ts:42:3 › ${latencyTitle} (1.2s)`,
  "  1) [chromium] › site/e2e/site-menu.latency.spec.ts:42:3 › interaction latency › the menu on / opens within 100 ms (p95 of 20 or 40, median within 128 ms) on a phone with a 4× slower CPU",
  "    Error: expected p95 to be below 100ms, measured 142ms",
  "  1 failed",
]);
const latencyEntry = { project: "chromium", file: "site/e2e/site-menu.latency.spec.ts", title: latencyTitle, issue: "https://github.com/ourostack/ouro-ui/issues/3628", owner: "lane-latency-3684", open: true };

test("the quarantine reads a job's failed Playwright tests from its log too, in either of Playwright's own failure-line formats, plus its bare summary", () => {
  const found = failedTests(latencyLog);
  assert.deepEqual(found.tests, [{ project: "chromium", file: "site/e2e/site-menu.latency.spec.ts", title: latencyTitle }]);
  assert.equal(found.failed, 1);
  assert.deepEqual(found.unexplained, []);
  assert.ok(names(latencyEntry, found.tests[0]));
  // Either of Playwright's own failure-line shapes alone is enough.
  assert.deepEqual(failedTests(logLines("j", [`  ✘  1 [chromium] › site/e2e/site-menu.latency.spec.ts:42:3 › ${latencyTitle} (1.2s)`, "  1 failed"])).tests, [{ project: "chromium", file: "site/e2e/site-menu.latency.spec.ts", title: latencyTitle }]);
  assert.deepEqual(failedTests(logLines("j", [`  1) [chromium] › site/e2e/site-menu.latency.spec.ts:42:3 › ${latencyTitle}`, "  1 failed"])).tests, [{ project: "chromium", file: "site/e2e/site-menu.latency.spec.ts", title: latencyTitle }]);
});

test("isExpired reads a quarantine entry's expiry against now; expiredWarning names the entry and asks to remove or renew it", () => {
  const now = new Date("2026-06-01T00:00:00Z");
  assert.equal(isExpired({ expiry: "2026-05-31T00:00:00Z" }, now), true);
  assert.equal(isExpired({ expiry: "2026-06-01T00:00:00Z" }, now), true);
  assert.equal(isExpired({ expiry: "2026-06-02T00:00:00Z" }, now), false);
  assert.match(expiredWarning(calendarEntry), /^::warning title=Expired quarantine entry::/);
  assert.match(expiredWarning(calendarEntry), new RegExp(`has passed for ${calendarEntry.project} ${calendarEntry.file} > ${calendarEntry.title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\. Remove the entry or renew its expiry\\.$`));
});

test("a job whose container image could not be pulled is retried once, and never forgiven by the run's own judge", () => {
  const ciYml = workflow("ci.yml");
  const pull = logLines("design (20/36)", ["##[error]Docker pull failed with exit code 1"]);
  const job = (id, name, conclusion, extra = {}) => ({ id, name, conclusion, url: `https://github.com/o/r/actions/runs/5/job/${id}`, failedSteps: [], ...extra });
  const pulled = job(2, "install (shadcn, nova)", "failure", { failedSteps: ["Initialize containers"], log: pull });
  const runs = (jobs, attempt = 1) => [{ id: "5", attempt, workflow: ciYml, jobs }];
  const contexts = ["install (shadcn, nova)"];
  assert.equal(failedPull(pulled), true);
  // As e2e (3/10) failed in run 52798804721: its uploads ran anyway, with nothing checked out to run them from.
  const uploads = { ...pulled, failedSteps: ["Initialize containers", "Run ./.github/actions/upload-artifact", "Run ./.github/actions/upload-artifact"] };
  assert.equal(failedPull(uploads), true);
  assert.equal(retryPlan({ runs: runs([uploads]), contexts, entries: [] }).retry, true);
  assert.equal(failedPull({ ...pulled, failedSteps: ["Initialize containers", "Run tests"] }), false);
  assert.equal(failedPull({ ...pulled, log: logLines("j", ["1 failed"]) }), false);
  const plan = retryPlan({ runs: runs([pulled]), contexts, entries: [] });
  assert.equal(plan.retry, true, plan.problems.join("; "));
  assert.deepEqual(plan.pulls.map((entry) => entry.job), ["install (shadcn, nova)"]);
  // Once only: a second attempt that fails the same way is not retried again.
  assert.equal(retryPlan({ runs: runs([pulled], 2), contexts, entries: [] }).retry, false);
  // Another failed step of the job is no pull failure.
  assert.equal(retryPlan({ runs: runs([{ ...pulled, failedSteps: ["Run tests"] }]), contexts, entries: [] }).retry, false);
  // The run's own judge forgives no failed pull: the shard did not run, so the check stays red.
  assert.equal(judgeOwnRun({ run: runs([pulled])[0], ids: ["install"], entries: [] }).explained, false);
});

test("Quarantine retry judges every run with main's own script and list, never the code of the run it reads", () => {
  // A pull request's CI run names its head commit. Checking that out ran the branch's old copy of
  // quarantine.mjs, so a branch cut before a fix to it kept failing this workflow until it took in main.
  const text = workflow("quarantine-retry.yml");
  assert.doesNotMatch(text, /^\s*ref:/m);
  assert.doesNotMatch(text, /workflow_run\.head_sha/);
});

test("Quarantine retry reads a cancelled run too, as a lost runner leaves it, except a merge group's", () => {
  assert.match(workflow("quarantine-retry.yml"), /if: \(github\.event\.workflow_run\.conclusion == 'failure' \|\| \(github\.event\.workflow_run\.conclusion == 'cancelled' && github\.event\.workflow_run\.event != 'merge_group'\)\) &&/);
});

test("Release and its rehearsal retry once only a failure of quarantined tests with open issues, and any other failure stops them", () => {
  const ciYml = workflow("ci.yml");
  // The name GitHub gave install-latest's unnamed test step in run 41270773113.
  const latestStep = 'Run SHADCN_VERSION=latest scripts/install-test.sh shadcn "$RUNNER_TEMP/latest" b478a3226bf42656ed903307714b9f1d4280e26a';
  const contexts = ["ci", "ci-budget", "quarantined-files", "install (shadcn, nova)", "install (shadcn@latest, nova)"];
  const job = (id, name, conclusion, extra = {}) => ({ id, name, conclusion, url: `https://github.com/o/r/actions/runs/5/job/${id}`, failedSteps: [], ...extra });
  const green = [job(1, "ci", "success"), job(2, "install (shadcn, nova)", "success"), job(3, "install (shadcn@latest, nova)", "success"), job(4, `browser (5/${browserShards})`, "success"), job(5, "ci-budget", "success"), job(6, "quarantined-files", "success")];
  const runWith = (jobs, attempt = 1) => [{ id: "5", attempt, workflow: ciYml, jobs: green.filter((base) => !jobs.some((other) => other.name === base.name)).concat(jobs) }];
  const calendar = job(3, "install (shadcn@latest, nova)", "failure", { failedSteps: [latestStep], log: calendarLog });
  const dive = [job(4, `browser (5/${browserShards})`, "failure", { failedSteps: ["Browser tests"], log: diveLog }), job(1, "ci", "failure", { failedSteps: ["Every part passed"], log: logLines("ci", ["##[error]The browser jobs did not pass (failure): see them above this run's ci check."]) }), job(5, "ci-budget", "skipped")];

  // Tonight's Calendar failure, quarantined: retried once, recorded with its issue and owner.
  const plan = retryPlan({ runs: runWith([calendar]), contexts, entries: [calendarEntry] });
  assert.equal(plan.retry, true, plan.problems.join("; "));
  assert.equal(plan.retried.length, 1);
  assert.equal(
    record(plan.retried[0], "https://github.com/o/r/actions/runs/9"),
    `Retried once, as quarantined: ouro-webkit src/components/ouro/calendar/calendar.test.tsx > ${calendarTitle} failed in install (shadcn@latest, nova) (https://github.com/o/r/actions/runs/5/job/3). Issue https://github.com/ourostack/ouro-ui/issues/351, owner @arimendelow. By https://github.com/o/r/actions/runs/9.`,
  );
  // A test that is not listed fails at once: tonight's Dive failure (fixed by #338, so not listed).
  const unlisted = retryPlan({ runs: runWith(dive), contexts, entries: [calendarEntry] });
  assert.equal(unlisted.retry, false);
  assert.match(unlisted.problems.join("\n"), /site site\/src\/voyage\/dive\/dive\.test\.tsx > pressing Dive > .* is not quarantined/);
  // Listed, it would be retried through the ci gate, whose failing step only read browser's result,
  // and ci-budget, skipped because ci, which it needs, failed.
  const listed = retryPlan({ runs: runWith(dive), contexts, entries: [diveEntry] });
  assert.equal(listed.retry, true, listed.problems.join("; "));
  assert.equal(listed.retried.length, 1);
  // Skipped with nothing it needs failed is not retried.
  assert.equal(retryPlan({ runs: runWith([calendar, job(6, "quarantined-files", "skipped")]), contexts, entries: [calendarEntry] }).retry, false);
  // The gate failing a step of its own (merged coverage), not reading a result, is not retried.
  const coverage = [dive[0], { ...dive[1], failedSteps: ["Coverage of installed subsets"] }, dive[2]];
  assert.equal(retryPlan({ runs: runWith(coverage), contexts, entries: [diveEntry] }).retry, false);
  // The listed test's job must have failed in its test step alone: not also in another step, and
  // not in a step that runs no tests.
  const twoSteps = retryPlan({ runs: runWith([{ ...calendar, failedSteps: [latestStep, "Upload the report"] }]), contexts, entries: [calendarEntry] });
  assert.equal(twoSteps.retry, false);
  assert.match(twoSteps.problems.join("\n"), /failed in 2 steps \(.*\), not in its test step alone/);
  const setup = retryPlan({ runs: runWith([{ ...calendar, failedSteps: ["Run pnpm i --frozen-lockfile"] }]), contexts, entries: [calendarEntry] });
  assert.equal(setup.retry, false);
  assert.match(setup.problems.join("\n"), /failed in "Run pnpm i --frozen-lockfile", which is not a step that runs the tests/);
  assert.equal(retryPlan({ runs: runWith([{ ...dive[0], failedSteps: ["Browser tests", "Coverage of installed subsets"] }, dive[1], dive[2]]), contexts, entries: [diveEntry] }).retry, false);
  // A gate that read a skipped job failed on that, which no test explains.
  const skippedShard = retryPlan({ runs: runWith([...dive, job(6, `browser (6/${browserShards})`, "skipped")]), contexts, entries: [diveEntry] });
  assert.equal(skippedShard.retry, false);
  assert.match(skippedShard.problems.join("\n"), new RegExp(`ci \\(run 5\\) read browser \\(6/${browserShards}\\), which was skipped`));
  // A quarantined failure beside any other failure: not retried.
  assert.equal(retryPlan({ runs: runWith([calendar, ...dive]), contexts, entries: [calendarEntry] }).retry, false);
  const build = job(2, "install (shadcn, nova)", "failure", { failedSteps: ["Every shard passed"], log: "" });
  assert.equal(retryPlan({ runs: runWith([calendar, build]), contexts, entries: [calendarEntry] }).retry, false);
  // A listed test whose issue is closed is no longer quarantined.
  assert.equal(retryPlan({ runs: runWith([calendar]), contexts, entries: [{ ...calendarEntry, open: false }] }).retry, false);
  // A listed test that fails twice still fails: the run's second attempt is never retried.
  const twice = retryPlan({ runs: runWith([calendar], 2), contexts, entries: [calendarEntry] });
  assert.equal(twice.retry, false);
  assert.match(twice.problems.join("\n"), /already on attempt 2: a quarantined test is retried only once/);
  // The log must account for every failed test it reports, and the job must have failed, not timed out.
  const more = { ...calendar, log: calendarLog.replace("Tests  1 failed", "Tests  2 failed") };
  assert.equal(retryPlan({ runs: runWith([more]), contexts, entries: [calendarEntry] }).retry, false);
  assert.equal(retryPlan({ runs: runWith([{ ...calendar, conclusion: "timed_out" }]), contexts, entries: [calendarEntry] }).retry, false);
  // Nothing failing, nothing to retry.
  assert.equal(retryPlan({ runs: runWith([]), contexts, entries: [calendarEntry] }).retry, false);
  // A judged check no run has a job for is another workflow's (release note, conformance exemptions)
  // and stops nothing here: scripts/required-ci.sh judges it.
  const elsewhere = retryPlan({ runs: runWith([calendar]), contexts: [...contexts, "release note"], entries: [calendarEntry] });
  assert.equal(elsewhere.retry, true, elsewhere.problems.join("; "));
  assert.equal(retryPlan({ runs: runWith([]), contexts: [...contexts, "release note"], entries: [calendarEntry] }).retry, false);
});

test("judgeOwnRun explains ci.yml's own failing jobs, by their id, from inside one still-running run: forgiven when every one is quarantined, open, unexpired tests alone, and not when any other failure sits beside them, too late for a retry afterwards to matter to the merge queue", () => {
  const ciYml = workflow("ci.yml");
  const job = (id, name, conclusion, extra = {}) => ({ id, name, conclusion, url: `https://github.com/o/r/actions/runs/5/job/${id}`, failedSteps: [], ...extra });
  // Its matrix's own values, unlike the real run 41270773113's "shadcn"/"shadcn@latest" that
  // calendarLog carries: judgeOwnRun looks a job up by its id, through ci.yml's own jobGraph, not
  // by an exact context string, so its name must match that id's pattern, and its failed step's
  // name must match ci.yml's own generated one for the install job's test step, expressions expanded.
  const installStep = 'Run scripts/install-test.sh namespace "$RUNNER_TEMP/app" abc';
  const calendar = job(3, "install (namespace, nova)", "failure", { failedSteps: [installStep], log: calendarLog });
  const runWith = (jobs) => ({ id: "5", workflow: ciYml, jobs });

  // The install job (an id ci.yml needs, not "ci" itself: ci's own instance has not concluded yet
  // while it is the one asking) failed on a test that is quarantined, open and unexpired: forgiven.
  const forgiven = judgeOwnRun({ run: runWith([calendar]), ids: ["install"], entries: [calendarEntry] });
  assert.equal(forgiven.explained, true, forgiven.problems.join("; "));
  assert.equal(forgiven.retried.length, 1);
  assert.equal(forgiven.retried[0].job, "install (namespace, nova)");

  // Two failing ids: a gate (browser, read by nothing here) and install, both quarantined, still
  // forgiven together; judgeOwnRun collects every reason across every id it is asked to judge.
  const dive = job(4, `browser (5/${browserShards})`, "failure", { failedSteps: ["Browser tests"], log: diveLog });
  const both = judgeOwnRun({ run: runWith([calendar, dive]), ids: ["install", "browser"], entries: [calendarEntry, diveEntry] });
  assert.equal(both.explained, true, both.problems.join("; "));
  assert.equal(both.retried.length, 2);

  // A test that is not quarantined at all sits beside the quarantined one: not forgiven.
  assert.equal(judgeOwnRun({ run: runWith([calendar, dive]), ids: ["install", "browser"], entries: [calendarEntry] }).explained, false);
  // Listed, but its issue is closed: not forgiven either.
  assert.equal(judgeOwnRun({ run: runWith([calendar]), ids: ["install"], entries: [{ ...calendarEntry, open: false }] }).explained, false);
  // Listed, but its expiry has passed: not forgiven.
  assert.equal(judgeOwnRun({ run: runWith([calendar]), ids: ["install"], entries: [{ ...calendarEntry, expired: true }] }).explained, false);
  // An id with no failing instance in the run: a problem, not silently ignored.
  const clean = judgeOwnRun({ run: runWith([]), ids: ["install"], entries: [calendarEntry] });
  assert.equal(clean.explained, false);
  assert.match(clean.problems.join("\n"), /install has no job instance in run 5/);
  // An id that is not a job in this workflow at all: a problem, naming it.
  const unknown = judgeOwnRun({ run: runWith([calendar]), ids: ["not-a-real-job"], entries: [calendarEntry] });
  assert.equal(unknown.explained, false);
  assert.match(unknown.problems.join("\n"), /not-a-real-job is not a job id in this run's workflow/);
});

test("a file quarantined whole (title \"*\") forgives its tests and a job the hang watchdog failed with only that file's tests in flight, and nothing else", () => {
  const file = "registry/ouro/components/ouro/message/message-list.windowing.test.tsx";
  const whole = { project: "ouro-chromium", file, title: "*", issue: "https://github.com/ourostack/ouro-ui/issues/3785", owner: "someone", expiry: "2099-01-01T00:00:00Z", open: true, expired: false };
  assert.deepEqual(entryProblems([whole]), []);
  assert.equal(names(whole, { project: "ouro-chromium", file: `src/components/ouro/message/message-list.windowing.test.tsx`, title: "any > title" }), true);
  assert.equal(names(whole, { project: "ouro-webkit", file, title: "any" }), false);
  assert.equal(names(whole, { project: "ouro-chromium", file: "registry/ouro/components/ouro/message/message.test.tsx", title: "any" }), false);

  const ciYml = workflow("ci.yml");
  const installStep = 'Run scripts/install-test.sh namespace "$RUNNER_TEMP/app" abc';
  const flying = (name) => `ouro-chromium (chromium) src/components/ouro/message/message-list.windowing.test.tsx > MessageList windowing > ${name}`;
  const hang = (inFlight) => logLines("install (namespace, nova)", [
    `[ouro-ui] Vitest has had no test finish for 2 min. In flight: ${inFlight}. Not started: ouro-chromium (chromium) src/lib/ouro/claims.test.ts`,
    "[ouro-ui] Vitest page ouro-chromium (chromium): the page did not pause in 2 s either, so it is hung",
    "[ouro-ui] Vitest: a page did not answer at the warn check, so failing now instead of waiting the rest of 5 min",
  ]);
  const run = (log, failedSteps = [installStep]) => ({ id: "5", workflow: ciYml, jobs: [{ id: 3, name: "install (namespace, nova)", conclusion: "failure", url: "https://github.com/o/r/actions/runs/5/job/3", failedSteps, log }] });
  const judge = (log, entries = [whole], failedSteps) => judgeOwnRun({ run: run(log, failedSteps), ids: ["install"], entries });

  assert.deepEqual(hungTests(hang(`${flying("opens, and more (running 2m 0s)")}`.replace(" (running 2m 0s)", "") + " (running 2m 0s)")).map((t) => t.file), ["src/components/ouro/message/message-list.windowing.test.tsx"]);
  assert.equal(hungTests("no watchdog here"), undefined);

  const forgiven = judge(hang(`${flying("opens a conversation (running 2m 0s)")}`));
  assert.equal(forgiven.explained, true, forgiven.problems.join("; "));
  assert.equal(forgiven.retried.length, 1);
  // Two in flight, both in the file: forgiven. One outside it, or none named, or the entry gone, closed or expired: not.
  assert.equal(judge(hang(`${flying("a (running 2m 0s)")}; ${flying("b (running 1m 0s)")}`)).explained, true);
  assert.equal(judge(hang(`${flying("a (running 2m 0s)")}; ouro-chromium (chromium) src/components/ouro/dialog/dialog.test.tsx > Dialog > opens (running 1m 0s)`)).explained, false);
  assert.equal(judge(hang(`ouro-chromium (chromium) src/components/ouro/dialog/dialog.test.tsx > Dialog > opens (running 2m 0s)`)).explained, false);
  assert.equal(judge(hang(`${flying("a (running 2m 0s)")}; something else`)).explained, false);
  assert.equal(judge(logLines("install (namespace, nova)", ["[ouro-ui] Vitest: a page did not answer at the warn check, so failing now"])).explained, false);
  assert.equal(judge(hang(flying("a (running 2m 0s)")), []).explained, false);
  assert.equal(judge(hang(flying("a (running 2m 0s)")), [{ ...whole, open: false }]).explained, false);
  assert.equal(judge(hang(flying("a (running 2m 0s)")), [{ ...whole, expired: true }]).explained, false);
  // An entry for one test's title does not forgive a hang, nor does a hang with another failed step or a failed test beside it.
  assert.equal(judge(hang(flying("a (running 2m 0s)")), [{ ...whole, title: "MessageList windowing > a" }]).explained, false);
  assert.equal(judge(hang(flying("a (running 2m 0s)")), [whole], ["Checkout", installStep]).explained, false);
  const beside = `${hang(flying("a (running 2m 0s)"))}\n${logLines("install (namespace, nova)", [" FAIL   ouro-chromium (chromium)  src/components/ouro/dialog/dialog.test.tsx > Dialog > opens", "      Tests  1 failed | 3 passed (4)"])}`;
  assert.equal(judge(beside).explained, false);
  // An install shard (install-gate's install-shard id, its "Install test" step) is judged too, the installed src/ path mapped to the registry/ entry.
  const shard = { id: 3, name: "install (ouro, nova, 1/10)", conclusion: "failure", url: "https://github.com/o/r/actions/runs/5/job/3", failedSteps: ["Install test"], log: hang(flying("a (running 2m 0s)")) };
  const shardJudged = judgeOwnRun({ run: { id: "5", workflow: ciYml, jobs: [shard] }, ids: ["install-shard"], entries: [whole] });
  assert.equal(shardJudged.explained, true, shardJudged.problems.join("; "));
});

test("quarantine.mjs retry records each retry in the step summary, the log and the issue, then reruns the run's failed jobs once", () => {
  const bin = scratchDir("ouro-quarantine-");
  const calls = join(bin, "calls.log");
  const summary = join(bin, "summary.md");
  const attempts = join(bin, "attempts");
  writeFileSync(join(bin, "calendar.log"), apiLog(calendarLog));
  // The Calendar test, quarantined as it was before its fix.
  const list = join(bin, "quarantine.json");
  writeFileSync(list, JSON.stringify([{ project: "ouro-webkit", file: "registry/ouro/components/ouro/calendar/calendar.test.tsx", title: calendarTitle, issue: "https://github.com/ourostack/ouro-ui/issues/351", owner: "arimendelow", expiry: "2099-01-01T00:00:00Z" }]));
  // A stand-in gh: run 5 failed install (shadcn@latest, nova) on the Calendar test, its issue is
  // $STATE, and a rerun moves the run to attempt 2.
  writeFileSync(
    join(bin, "gh"),
    `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> "${calls}"\ncase "$*" in\n  *"/rules/branches/main "*) printf '%s\\n' $RULES ;;\n  "api repos/o/r/actions/runs/5 --jq [.run_attempt, .path] | @tsv") printf '1\\t.github/workflows/ci.yml\\n' ;;\n  "api repos/o/r/actions/runs/5 --jq .run_attempt") cat "${attempts}" ;;\n  *"/actions/runs/5/jobs"*) printf '%s\\n' '{"id":1,"name":"ci","conclusion":"success","url":"u1","failedSteps":[]}' '{"id":3,"name":"install (shadcn@latest, nova)","conclusion":"failure","url":"https://github.com/o/r/actions/runs/5/job/3","failedSteps":["Run SHADCN_VERSION=latest scripts/install-test.sh shadcn \\"$RUNNER_TEMP/latest\\" abc"]}' ;;\n  "api repos/o/r/actions/jobs/3/logs --allow-escape-sequences") cat "${join(bin, "calendar.log")}" ;;\n  "issue view "*) echo "$STATE" ;;\n  "issue comment "*) ;;\n  "run rerun 5 --repo o/r --failed") [ -z "$REFUSE" ] || exit 1; echo 2 > "${attempts}" ;;\n  *) exit 99 ;;\nesac\n`,
  );
  chmodSync(join(bin, "gh"), 0o755);
  const retry = (state, refuse = "", rules = "ci") => {
    writeFileSync(calls, "");
    writeFileSync(summary, "");
    writeFileSync(attempts, "1");
    return spawnSync(process.execPath, [join(root, "scripts/quarantine.mjs"), "retry", "--also", "install (shadcn@latest, nova)", "5"], {
      cwd: root,
      encoding: "utf8",
      env: sandboxEnv({ GITHUB_REPOSITORY: "o/r", GITHUB_SERVER_URL: "https://github.com", GITHUB_RUN_ID: "9", GITHUB_STEP_SUMMARY: summary, POLL_SECONDS: "0", STATE: state, REFUSE: refuse, RULES: rules, OURO_QUARANTINE_FILE: list }, [bin]),
    });
  };
  const open = retry("OPEN");
  assert.equal(open.status, 0, open.stdout + open.stderr);
  const line = `Retried once, as quarantined: ouro-webkit src/components/ouro/calendar/calendar.test.tsx > ${calendarTitle} failed in install (shadcn@latest, nova) (https://github.com/o/r/actions/runs/5/job/3). Issue https://github.com/ourostack/ouro-ui/issues/351, owner @arimendelow. By https://github.com/o/r/actions/runs/9.`;
  assert.match(open.stdout, new RegExp(`^::warning title=Quarantined test retried::${line.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m"));
  assert.equal(readFileSync(summary, "utf8"), `- ${line}\n`);
  // Checks another workflow reports (main's rules on 2026-11-28) are not CI's run's to judge, so the
  // retry still runs: before, "conformance exemptions is not in the runs" stopped every retry.
  const others = retry("OPEN", "", "ci conformance-exemptions release-note");
  assert.equal(others.status, 0, others.stdout + others.stderr);
  assert.doesNotMatch(others.stdout, /not in the runs|Not retried/);
  assert.match(others.stdout, /^::warning title=Quarantined test retried::/m);
  retry("OPEN");
  const made = readFileSync(calls, "utf8").split("\n");
  assert.ok(made.includes(`issue comment https://github.com/ourostack/ouro-ui/issues/351 --body ${line}`));
  assert.equal(made.filter((call) => call.startsWith("run rerun")).length, 1);
  // GitHub refuses the rerun: recorded as such, not as retried, nothing commented, and the caller fails.
  const refusedRun = retry("OPEN", "yes");
  assert.equal(refusedRun.status, 1);
  const refusal = line.replace("Retried once, as quarantined", "Retry requested but the rerun failed");
  assert.equal(readFileSync(summary, "utf8"), `- ${refusal}\n`);
  assert.ok(refusedRun.stdout.includes(`::error title=Quarantined test not retried::${refusal}`));
  assert.doesNotMatch(refusedRun.stdout, /Retried once/);
  assert.ok(!readFileSync(calls, "utf8").includes("issue comment"));
  // The issue closed: the test is no longer quarantined, nothing is rerun, and a warning asks for
  // the stale entry's removal. Not retrying is the right answer, so the step still exits 0.
  const closed = retry("CLOSED");
  assert.equal(closed.status, 0, closed.stdout + closed.stderr);
  assert.match(closed.stdout, /^Not retried: .*its issue is not open/m);
  assert.ok(closed.stdout.includes(staleWarning(calendarEntry)));
  assert.equal(readFileSync(summary, "utf8"), "");
  assert.ok(!readFileSync(calls, "utf8").includes("run rerun"));
});

test("Stale pages reports a stale page with its issue and fails only when the check could not run", () => {
  const text = readFileSync(join(root, ".github/workflows/stale-pages.yml"), "utf8");
  assert.match(text, /if \[ "\$code" = 1 \]; then echo "stale=true" >> "\$GITHUB_OUTPUT"; exit 0; fi\n\s*exit "\$code"/);
  assert.match(text, /if: always\(\) && needs\.check\.outputs\.stale == 'true' && github\.event_name != 'pull_request'/);
});

test("quarantine.mjs judge forgives a run's own failing job from inside it, with no retry and no issue comment, the way ci.yml's merge-queue-shaped new step calls it before CI reports", () => {
  const bin = scratchDir("ouro-quarantine-judge-");
  const calls = join(bin, "calls.log");
  const summary = join(bin, "summary.md");
  writeFileSync(join(bin, "calendar.log"), apiLog(calendarLog));
  const list = join(bin, "quarantine.json");
  const entry = { project: "ouro-webkit", file: "registry/ouro/components/ouro/calendar/calendar.test.tsx", title: calendarTitle, issue: "https://github.com/ourostack/ouro-ui/issues/351", owner: "arimendelow", expiry: "2099-01-01T00:00:00Z" };
  writeFileSync(list, JSON.stringify([entry]));
  // run 5, still running: its "install" job (ci.yml's own id, matched by jobGraph, not by an exact
  // context string) failed on the Calendar test alone; its step name is the real one GitHub
  // generates for that job's run: line, expressions expanded.
  const installStep = 'Run scripts/install-test.sh namespace \\"$RUNNER_TEMP/app\\" abc';
  writeFileSync(
    join(bin, "gh"),
    `#!/usr/bin/env bash\nprintf '%s\\n' "$*" >> "${calls}"\ncase "$*" in\n  "api repos/o/r/actions/runs/5 --jq [.run_attempt, .path] | @tsv") printf '1\\t.github/workflows/ci.yml\\n' ;;\n  *"/actions/runs/5/jobs"*) printf '%s\\n' '{"id":3,"name":"install (namespace, nova)","conclusion":"failure","url":"https://github.com/o/r/actions/runs/5/job/3","failedSteps":["${installStep}"]}' ;;\n  "run view --repo o/r --job 3 --log") echo "run 5 is still in progress; logs will be available when it is complete" >&2; exit 1 ;;\n  "api repos/o/r/actions/jobs/3/logs --allow-escape-sequences") cat "${join(bin, "calendar.log")}" ;;\n  "issue view "*) echo "$STATE" ;;\n  *) exit 99 ;;\nesac\n`,
  );
  chmodSync(join(bin, "gh"), 0o755);
  const judge = (state, ids) => {
    writeFileSync(calls, "");
    writeFileSync(summary, "");
    return spawnSync(process.execPath, [join(root, "scripts/quarantine.mjs"), "judge", "5", ...ids], {
      cwd: root,
      encoding: "utf8",
      env: sandboxEnv({ GITHUB_REPOSITORY: "o/r", GITHUB_STEP_SUMMARY: summary, STATE: state, OURO_QUARANTINE_FILE: list }, [bin]),
    });
  };
  // Quarantined, open and unexpired: forgiven, exit 0, nothing rerun and nothing commented.
  const forgiven = judge("OPEN", ["install"]);
  assert.equal(forgiven.status, 0, forgiven.stdout + forgiven.stderr);
  const line = `Quarantined, open and unexpired, so this run's own failure is forgiven without a retry: ouro-webkit src/components/ouro/calendar/calendar.test.tsx > ${calendarTitle} failed in install (namespace, nova) (https://github.com/o/r/actions/runs/5/job/3). Issue https://github.com/ourostack/ouro-ui/issues/351, owner @arimendelow.`;
  assert.match(forgiven.stdout, new RegExp(`^::warning title=Quarantined failure forgiven::${line.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m"));
  assert.equal(readFileSync(summary, "utf8"), `- ${line}\n`);
  assert.ok(!readFileSync(calls, "utf8").includes("run rerun"));
  assert.ok(!readFileSync(calls, "utf8").includes("issue comment"));
  // The issue closed: no longer quarantined, so the failure is not forgiven and the caller fails, exactly as a real merge-queue run would still report red.
  const closed = judge("CLOSED", ["install"]);
  assert.equal(closed.status, 1);
  assert.match(closed.stdout, /^Not forgiven: .*its issue is not open/m);
  assert.equal(readFileSync(summary, "utf8"), "");
  // Asked to judge an id this run has no failure for, beside the quarantined one, the id itself is reported as a problem: not silently forgiven.
  const extra = judge("OPEN", ["install", "checks"]);
  assert.equal(extra.status, 1);
  assert.match(extra.stdout, /checks has no job instance in run 5/);
  // Empty or expired-only quarantine short-circuits immediately with zero gh calls instead of burning log-read retries.
  for (const [label, entries] of [
    ["empty", []],
    ["expired", [{ project: "ouro-webkit", file: "registry/ouro/components/ouro/calendar/calendar.test.tsx", title: calendarTitle, issue: "https://github.com/ourostack/ouro-ui/issues/351", owner: "arimendelow", expiry: "2020-01-01T00:00:00Z" }]],
  ]) {
    const emptyList = join(bin, `${label}.json`);
    writeFileSync(emptyList, JSON.stringify(entries));
    writeFileSync(calls, "");
    const skipped = spawnSync(process.execPath, [join(root, "scripts/quarantine.mjs"), "judge", "5", "browser"], {
      cwd: root,
      encoding: "utf8",
      env: sandboxEnv({ GITHUB_REPOSITORY: "o/r", GITHUB_STEP_SUMMARY: summary, OURO_QUARANTINE_FILE: emptyList }, [bin]),
    });
    assert.equal(skipped.status, 1, label);
    assert.match(skipped.stdout, /Not forgiven: \.github\/quarantine\.json has no live unexpired entry\./, label);
    assert.equal(readFileSync(calls, "utf8"), "", `${label}: must not invoke gh when nothing can be forgiven`);
    if (label === "expired") assert.match(skipped.stdout, /::warning title=Expired quarantine entry::/);
  }
});

test("Release tags a commit of main whose push CI passed, names the screen-reader lane that runs after, and runs no rehearsal", () => {
  const release = workflow("release.yml");
  assert.match(release, /\n {6}sha:\n/);
  assert.doesNotMatch(release, /rehearsal-evidence|release-rehearsal/);
  const check = releaseStep("Check the version, the tag and main's CI");
  assert.match(check, /compare/);
  assert.match(check, /screen-reader\.yml/);
  assert.match(check, /--event push/);
  assert.match(check, /proof\.md/);
  assert.ok(!existsSync(join(root, ".github/workflows/release-rehearsal.yml")));
});

test("Release auto releases a commit once main's push CI has ended, naming that commit and no other", () => {
  const auto = workflow("release-auto.yml");
  const on = auto.split("\non:\n")[1].split(/\n(?=\S)/)[0];
  assert.match(on, /workflows: \[CI\]/);
  assert.match(on, /branches: \[main\]/);
  assert.match(auto, /gh workflow run release\.yml --ref main -f version="\$version" -f sha="\$sha"/);
  assert.match(auto, /--workflow ci\.yml --commit "\$sha" --event push/);
  assert.match(auto, /\[ "\$RUN_EVENT" = push \]/);
});

/**
 * A repository whose newest release, v1.3.56, published one change; a later commit adds `fragment`, and then the commit
 * `changes` makes is main's tip. `run` runs Release auto's step there. The step's own gh calls are answered from
 * `ended` (the commits whose push CI has ended) and `running` (the ids of Release runs in progress, filtered by the
 * step's own jq); the GitHub API that scripts/release-handoff.mjs reads is served as raw JSON from `api`, so the real
 * selector decides. An answer that is a list is served one entry per read, its last entry from then on.
 */
function releaseAutoRepo(changes, fragment = "- New: a change\n") {
  const step = stepScript(workflow("release-auto.yml"), "Release the newest commit whose runs passed");
  const pkg = (tag) => `${JSON.stringify({ description: `Install #${tag}`, ouro: { latestRelease: tag } }, null, 2)}\n`;
  const dir = scratchDir("ouro-release-auto-");
  const git = (args) => execFileSync("git", args, { cwd: dir, encoding: "utf8" }).trim();
  git(["init", "-q"]);
  git(["config", "user.email", "maintainer@example.com"]);
  git(["config", "user.name", "Maintainer"]);
  // origin's main is the released commit, so its workflow files are main's (the check fetches main).
  const origin = join(scratchDir("ouro-release-auto-origin-"), "origin.git");
  execFileSync("git", ["init", "-q", "--bare", origin]);
  git(["remote", "add", "origin", pathToFileURL(origin).href]);
  mkdirSync(join(dir, "scripts"));
  mkdirSync(join(dir, "changes"));
  for (const script of ["pin-only.mjs", "changes.mjs", "release-wait.mjs", "release-handoff.mjs", "run-jobs.mjs", "scheduled-failure.sh"]) copyFileSync(join(root, "scripts", script), join(dir, "scripts", script));
  chmodSync(join(dir, "scripts/scheduled-failure.sh"), 0o755);
  const commit = (files) => {
    for (const [path, text] of Object.entries(files)) writeFileSync(join(dir, path), text);
    git(["add", "-A"]);
    git(["commit", "-q", "--allow-empty", "-m", "change"]);
    return git(["rev-parse", "HEAD"]);
  };
  commit({ "package.json": pkg("v1.3.17"), "README.md": "Install #v1.3.17.\n", "changes/released.md": "- Released: an earlier change\n" });
  git(["tag", "v1.3.56"]);
  const before = commit({ "changes/fragment.md": fragment });
  const sha = commit(typeof changes === "function" ? changes(pkg) : changes);
  git(["push", "-q", "origin", "HEAD:refs/heads/main", "refs/tags/v1.3.56"]);
  const log = join(dir, "gh.log");
  const stub = `gh() {
  printf 'gh %s\\n' "$*" >> "$LOG"
  case "$*" in
    "release view"*) echo v1.3.56 ;;
    "run list --workflow release.yml --status in_progress"*) q=; prev=; for x in "$@"; do [ "$prev" = --jq ] && q=$x; prev=$x; done; printf '%s' "$RUNNING" | jq -r "$q" ;;
    "run list --workflow release.yml --status"*) q=; prev=; for x in "$@"; do [ "$prev" = --jq ] && q=$x; prev=$x; done; printf '[]' | jq -r "$q" ;;
    "run list --workflow ci.yml --commit "*) case " $ENDED " in *" $6 "*) echo 1 ;; *) echo 0 ;; esac ;;
    "api repos/"*"/releases/latest"*) echo v1.3.56 ;;
  esac
}
git() { if [ "$1" = ls-remote ]; then printf '%s\\trefs/heads/main\\n' "$TIP"; else command git "$@"; fi; }`;
  /** release.yml run 900 releasing v1.3.57 from `before`, with its handoff job; `newer` adds run 901 after it. */
  const api = ({ status = "completed", handoff = { status: "completed", conclusion: "success" }, title = `Release v1.3.57 (${before})`, published = false, compare = "ahead", newer = false, runs = true } = {}) => ({
    ...(runs && {
      "repos/ourostack/ouro-ui/actions/workflows/release.yml/runs?per_page=5": {
        workflow_runs: [...(newer ? [{ id: 901, status: "completed", conclusion: "success", display_title: `Release v1.3.57 (${sha})` }] : []), { id: 900, status, conclusion: status === "completed" ? "failure" : null, display_title: title }],
      },
    }),
    "repos/ourostack/ouro-ui/actions/runs/900/jobs?per_page=30&page=1": (Array.isArray(handoff) ? handoff : [handoff]).map((one) => ({ total_count: 3, jobs: [{ name: "release", status: "completed", conclusion: "success" }, { name: "proven", status: "completed", conclusion: "failure" }, ...(one ? [{ name: "handoff", ...one }] : [])] })),
    ...(newer && { "repos/ourostack/ouro-ui/actions/runs/901/jobs?per_page=30&page=1": { total_count: 2, jobs: [{ name: "release", status: "completed", conclusion: "success" }, { name: "handoff", status: "completed", conclusion: "skipped" }] } }),
    ...(published && { "repos/ourostack/ouro-ui/releases/tags/v1.3.57": { tag_name: "v1.3.57" } }),
    [`repos/ourostack/ouro-ui/compare/${before}...${sha}`]: { status: compare },
  });
  const run = ({ event = "workflow_run", ended = [before, sha], running = [], after = "", answers = api({ handoff: null }) } = {}) => {
    // The GitHub API as gh serves it: each path's JSON, or a 404.
    const bin = scratchDir("ouro-release-auto-bin-");
    writeFileSync(join(bin, "api.json"), JSON.stringify(answers));
    writeFileSync(join(bin, "gh"), `#!/usr/bin/env node
const fs = require("node:fs");
const answers = JSON.parse(fs.readFileSync(${JSON.stringify(join(bin, "api.json"))}, "utf8"));
const [command, path] = process.argv.slice(2);
if (command !== "api") process.exit(0);
if (!(path in answers)) { process.stderr.write("gh: Not Found (HTTP 404)\\n"); process.exit(1); }
const reads = ${JSON.stringify(join(bin, "reads.json"))};
const count = fs.existsSync(reads) ? JSON.parse(fs.readFileSync(reads, "utf8")) : {};
count[path] = (count[path] ?? 0) + 1;
fs.writeFileSync(reads, JSON.stringify(count));
const answer = answers[path];
process.stdout.write(JSON.stringify(Array.isArray(answer) ? answer[Math.min(count[path], answer.length) - 1] : answer));
`);
    chmodSync(join(bin, "gh"), 0o755);
    writeFileSync(log, "");
    const result = spawnSync("bash", ["-e", "-c", `${stub}\n${step}`], {
      cwd: dir,
      encoding: "utf8",
      env: sandboxEnv({ GITHUB_REPOSITORY: "ourostack/ouro-ui", EVENT: event, RUN_EVENT: "push", RUN_SHA: sha, TIP: sha, AFTER: after, ENDED: ended.join(" "), RUNNING: JSON.stringify(running.map((id) => ({ databaseId: id }))), HANDOFF_POLLS: "3", HANDOFF_INTERVAL: "0", LOG: log, GITHUB_STEP_SUMMARY: join(dir, "summary.md"), GITHUB_SERVER_URL: "https://github.com", GITHUB_RUN_ID: "42" }, [bin]),
    });
    const calls = readFileSync(log, "utf8");
    return { status: result.status, output: result.stdout + result.stderr, calls, dispatched: (calls.match(/workflow run release\.yml --ref main -f version=1\.3\.57 -f sha=(\w+)/) ?? [])[1] };
  };
  return { run, api, sha, before };
}

const docsPin = (pkg) => ({ "package.json": pkg("v1.3.56"), "README.md": "Install #v1.3.56.\n" });

test("Release auto starts nothing for a commit that only points the docs at a release, and releases any other", () => {
  const pin = releaseAutoRepo(docsPin);
  // An ordinary docs pin, whether the commit before it had a push run (a batch's tip gets the only one) or not, and
  // whatever that run concluded: no Release run handed anything off, so nothing is released.
  for (const ended of [[pin.before, pin.sha], [pin.sha]]) {
    for (const answers of [pin.api({ handoff: null }), pin.api({ handoff: { status: "completed", conclusion: "skipped" } })]) {
      const skipped = pin.run({ ended, answers });
      assert.equal(skipped.status, 0, skipped.output);
      assert.match(skipped.output, new RegExp(`::notice::${pin.sha} only points the docs at a release; nothing to release\\.`));
      assert.equal(skipped.dispatched, undefined);
    }
  }
  const other = releaseAutoRepo((pkg) => ({ ...docsPin(pkg), "app.ts": "export const x = 2;\n" }));
  const released = other.run();
  assert.equal(released.status, 0, released.output);
  assert.match(released.output, /app\.ts is not a file the docs pin changes/);
  assert.equal(released.dispatched, other.sha);
  // A line the newest release's tag already held is not new, though that release's notes lack it: counting against the
  // notes alone released v1.3.160 with nothing in it but v1.3.158's changes (#1485).
  const stale = releaseAutoRepo({ "app.ts": "export const x = 3;\n" }, "- Released: an earlier change\n").run();
  assert.equal(stale.status, 0, stale.output);
  assert.match(stale.output, /::notice::changes\/ lists no change the newest release lacks, so there is nothing to release\./);
  assert.doesNotMatch(stale.calls, /workflow run release\.yml/);
  // A docs pin with nothing new to release starts nothing, even after a handoff.
  const nothingNew = releaseAutoRepo(docsPin, "- Released: an earlier change\n");
  const after = nothingNew.run({ event: "workflow_dispatch", after: "900", answers: nothingNew.api({ status: "in_progress", handoff: { status: "in_progress", conclusion: null } }) });
  assert.match(after.output, /nothing to release/);
  assert.equal(after.dispatched, undefined);
});

test("a docs pin carries a release main superseded while it ran, whichever ends first, the pin's CI or the handoff (#6855)", () => {
  const pin = releaseAutoRepo(docsPin);
  const running = pin.api({ status: "in_progress", handoff: { status: "in_progress", conclusion: null } });
  const done = pin.api();
  // The pin's CI ends while run 900 is still proving: its handoff has not started, so it starts nothing. Then run 900's
  // handoff starts this, naming it: the pin carries the change, and its own CI has ended.
  const midProof = pin.run({ answers: pin.api({ status: "in_progress", handoff: { status: "queued", conclusion: null } }), running: [900] });
  assert.equal(midProof.status, 0, midProof.output);
  assert.match(midProof.output, /nothing to release/);
  assert.equal(midProof.dispatched, undefined);
  const handedOff = pin.run({ event: "workflow_dispatch", after: "900", answers: running, running: [900] });
  assert.equal(handedOff.status, 0, handedOff.output);
  assert.match(handedOff.output, /carries what Release run 900 was releasing when main moved past it/);
  assert.equal(handedOff.dispatched, pin.sha);
  // The handoff comes first, before the pin's CI ends: it waits for that CI. Its end, with run 900 completed and its
  // handoff passed, releases the change with the pin, though the commit before the pin had no push run of its own.
  const early = pin.run({ event: "workflow_dispatch", after: "900", answers: running, ended: [] });
  assert.match(early.output, /CI has not finished on \w{40} yet; its end starts this again/);
  assert.equal(early.dispatched, undefined);
  const ciEnds = pin.run({ answers: done, ended: [pin.sha] });
  assert.equal(ciEnds.status, 0, ciEnds.output);
  assert.equal(ciEnds.dispatched, pin.sha);
  // The pin's CI ends after the handoff passed, while run 900 still finishes its other jobs: that run, and only it, is
  // no release in progress. Another Release run in progress still makes it wait, as for any other commit.
  const finishing = pin.api({ status: "in_progress" });
  const whileFinishing = pin.run({ answers: finishing, ended: [pin.sha], running: [900] });
  assert.equal(whileFinishing.status, 0, whileFinishing.output);
  assert.equal(whileFinishing.dispatched, pin.sha);
  const blocked = pin.run({ answers: finishing, ended: [pin.sha], running: [900, 905] });
  assert.match(blocked.output, /Release is in_progress; the release that follows starts this again/);
  assert.equal(blocked.dispatched, undefined);
  // The pin's CI ends while the handoff job is still running (it may already have dispatched): it is read again until it
  // ends, and carried only once it has passed.
  const ending = pin.run({ answers: pin.api({ status: "in_progress", handoff: [{ status: "in_progress", conclusion: null }, { status: "completed", conclusion: "success" }] }), ended: [pin.sha], running: [900] });
  assert.equal(ending.status, 0, ending.output);
  assert.equal(ending.dispatched, pin.sha);
  const failing = pin.run({ answers: pin.api({ status: "in_progress", handoff: [{ status: "in_progress", conclusion: null }, { status: "completed", conclusion: "failure" }] }), ended: [pin.sha], running: [900] });
  assert.match(failing.output, /nothing to release/);
  assert.equal(failing.dispatched, undefined);
  const stuck = pin.run({ answers: pin.api({ status: "in_progress", handoff: { status: "in_progress", conclusion: null } }), ended: [pin.sha], running: [900] });
  assert.notEqual(stuck.status, 0);
  assert.match(stuck.output, /handoff job has not ended after 3 reads 0s apart, so it cannot be told whether it handed off/);
  assert.equal(stuck.dispatched, undefined);
  // Without the handoff carried, the same run 900 in progress still counts: an ordinary commit waits for it.
  const other = releaseAutoRepo((pkg) => ({ ...docsPin(pkg), "app.ts": "export const x = 2;\n" }));
  assert.match(other.run({ running: [900] }).output, /Release is in_progress/);
});

test("a docs pin carries no handoff it cannot verify, nor a stale one, and a read that fails stops Release auto (#6855)", () => {
  const pin = releaseAutoRepo(docsPin);
  for (const [answers, why] of [
    [pin.api({ handoff: { status: "completed", conclusion: "failure" } }), "a handoff job that failed"],
    [pin.api({ handoff: { status: "completed", conclusion: "skipped" } }), "a run that handed nothing off"],
    [pin.api({ status: "in_progress", handoff: { status: "queued", conclusion: null } }), "a handoff that has not started, read on a push's CI end"],
    [pin.api({ status: "in_progress", handoff: { status: "waiting", conclusion: null } }), "a handoff waiting to start"],
    [pin.api({ newer: true }), "a newer Release run since the handoff"],
    [pin.api({ published: true }), "a version published since"],
    [pin.api({ compare: "behind" }), "a tip behind the superseded commit"],
    [pin.api({ compare: "identical" }), "a tip that is the superseded commit"],
    [pin.api({ title: "Release v1.3.57" }), "a run that names no commit"],
  ]) {
    const result = pin.run({ answers });
    assert.equal(result.status, 0, `${why}: ${result.output}`);
    assert.match(result.output, /only points the docs at a release; nothing to release/, why);
    assert.equal(result.dispatched, undefined, why);
  }
  // On a dispatch, only the run that made it counts.
  const other = pin.run({ event: "workflow_dispatch", after: "899", answers: pin.api({ status: "in_progress", handoff: { status: "in_progress", conclusion: null } }) });
  assert.match(other.output, /nothing to release/);
  assert.equal(other.dispatched, undefined);
  // GitHub cannot be read: the step fails and starts nothing.
  const unread = pin.run({ answers: pin.api({ runs: false }) });
  assert.notEqual(unread.status, 0);
  assert.match(unread.output, /Could not tell whether \w{40} carries a superseded release: [^\n]*release\.yml\/runs\?per_page=5 was not found/);
  assert.equal(unread.dispatched, undefined);
});

const docsPinBranch = "docs/maintainer-pin";
const oldPinBranch = "docs/point-at-release";

test("Docs pin points main's docs at the newest release through one pull request, and turns auto-merge on", () => {
  const docsPin = workflow("docs-pin.yml");
  assert.match(docsPin, /^permissions: \{\}$/m);
  assert.match(docsPin, /^on:\n {2}push:\n {4}branches: \[main\]\n {2}workflow_dispatch:\n {4}inputs:\n {6}tag:\n/m);
  assert.match(docsPin, /^concurrency:\n {2}group: docs-pin\n {2}cancel-in-progress: false$/m);
  const pin = docsPin.split("\n  pin:\n")[1];
  assert.deepEqual(permissionsOf(pin), { actions: "write", contents: "write", "pull-requests": "write", issues: "write" });
  assert.doesNotMatch(docsPin, /required-producers/);
  assert.ok(
    pin.includes("\n          token: ${{ steps.app.outputs.token || secrets.DOCS_PIN_TOKEN || github.token }}\n"),
    "the checkout pushes as the app, so the push starts CI and spends the app's own API allowance",
  );
  const pr = pin.split("name: Open or update the pull request, and turn auto-merge on\n")[1].split("run:")[0];
  assert.match(pr, /^ {10}OPEN_TOKEN: \$\{\{ secrets\.DOCS_PIN_TOKEN \}\} /m, "never fall back to a bot opener");
  assert.match(pr, /^ {10}GH_TOKEN: \$\{\{ steps\.app\.outputs\.token \|\| secrets\.DOCS_PIN_TOKEN \}\}$/m, "the app does the rest");
  assert.match(pr, /^ {10}PINS_QUERY: \*pin-query$/m);
  assert.match(pr, /^ {10}SHA: \$\{\{ steps\.push\.outputs\.sha \}\}$/m);
  assert.match(pr, /^ {10}EXPECTED: \$\{\{ steps\.queued\.outputs\.number \}\}$/m);
  assert.match(pr, /^ {10}PREVIOUS: \$\{\{ steps\.queued\.outputs\.head \}\}$/m);
  for (const file of ["core-pin.yml", "kit-pin.yml"]) {
    const env = workflow(file).split("name: Open or update the pull request, and turn auto-merge on\n")[1].split("run:")[0];
    assert.match(env, /GH_TOKEN: \$\{\{ steps\.app\.outputs\.token \|\| secrets\.DOCS_PIN_TOKEN \|\| github\.token \}\}/, `${file} works as the app`);
  }
  assert.ok(pin.includes(`\n      BRANCH: ${docsPinBranch}\n`));
  assert.ok(!docsPin.includes(oldPinBranch), "no step may target the old bot pin");
  assert.deepEqual(
    stepScript(pin, "Point the docs at the release").split("\n").filter((line) => /^(node|pnpm) /.test(line)),
    ['node scripts/docs-pin-release-check.mjs "$TAG"', 'node scripts/latest-release.mjs set "$TAG"', "pnpm run docs"],
  );
  const push = stepScript(pin, "Commit the docs and push their branch");
  assert.match(push, /push-pin-branch\.sh "\$BRANCH"/);
  assert.match(push, /bash scripts\/pin-author\.sh/, "the commit's author comes from the shared script");
  assert.doesNotMatch(push, /PIN_TOKEN|APP_SLUG/, "which no longer picks the author from a token or the app: the maintainer authors every pin");
  for (const name of ["core-pin.yml", "kit-pin.yml"]) {
    const text = workflow(name);
    assert.ok(text.includes("\n          token: ${{ steps.app.outputs.token || secrets.DOCS_PIN_TOKEN || github.token }}\n"), `${name} checks out as the app first`);
    assert.match(text, /\n {10}bash scripts\/pin-author\.sh/, `${name} authors its commit through pin-author.sh`);
  }
  const open = stepScript(pin, "Open or update the pull request, and turn auto-merge on");
  assert.match(open, /gh pr list --head "\$BRANCH" --base main --state open/);
  assert.match(open, /gh pr edit "\$number" --title "\$title"/);
  assert.match(open, /GH_TOKEN="\$OPEN_TOKEN" bash scripts\/open-pin-pr\.sh "\$BRANCH"/);
  assert.match(open, /gh pr merge "\$number" --auto --merge --subject "\$subject" --body "\$message" --match-head-commit "\$SHA"/);
});

/** The matrix of Core pin's job, as each entry's environment: { pages: { PIN: "pages", BRANCH: …, RECORD: … }, … }. */
function corePins() {
  const matrix = workflow("core-pin.yml").split("\n        include:\n")[1].split("\n    runs-on:")[0];
  return Object.fromEntries(matrix.split(/^ {10}- /m).slice(1).map((entry) => {
    const env = Object.fromEntries([...entry.matchAll(/^ *([a-z]+): (.+)$/gm)].map(([, name, value]) => [name.toUpperCase(), value]));
    return [env.PIN, env];
  }));
}

test("Core pin points main's Platforms pages at core's newest release, and web's tests at its component specs, each through its own pull request, never Docs pin's, and turns auto-merge on", () => {
  const corePin = workflow("core-pin.yml");
  assert.match(corePin, /^permissions: \{\}$/m);
  assert.match(corePin, /^on:\n {2}schedule:\n {4}- cron: "[^"]+"\n {2}push:\n {4}branches: \[main\]\n {4}paths:\n(?: {6}- \S+\n)+ {2}workflow_dispatch:$/m);
  assert.match(corePin, /^concurrency:\n {2}group: core-pin\n {2}cancel-in-progress: false$/m);
  const pin = corePin.split("\n  pin:\n")[1];
  assert.deepEqual(permissionsOf(pin), { actions: "write", contents: "write", "pull-requests": "write", issues: "write" });
  assert.match(pin, /^ {4}strategy:\n {6}fail-fast: false\n {6}matrix:\n/m, "a spec web does not meet can't hold up the pages");
  const jobs = corePins();
  assert.deepEqual(Object.fromEntries(Object.entries(jobs).map(([name, job]) => [name, job.BRANCH])), { pages: "docs/point-at-core", specs: "test/core-specs", apps: "feat/core-apps", actions: "feat/core-actions" });
  assert.deepEqual(Object.fromEntries(Object.entries(jobs).map(([name, job]) => [name, job.RECORD])), CORE, "branch-holds-pin.mjs reads the same record of each job's release");
  for (const name of ["RECORD", "SUBJECT", "TITLE", "BODY", "RED", "CURRENT", "BRANCH", "PIN"]) assert.ok(pin.includes(`\n      ${name}: \${{ matrix.${name.toLowerCase()} }}\n`), name);
  const open = stepScript(pin, "Open or update the pull request, and turn auto-merge on");
  assert.match(open, /gh pr merge "\$number" --auto --merge --subject "\$subject" --body "\$message"/);
  assert.doesNotMatch(workflow("docs-pin.yml"), /platform-versions/, "a core release that breaks a test must not hold up Docs pin's pull request");
});

test("each of Core pin's jobs takes only its own files, and names core's release on its own branch and pull request (#7265, #7272)", () => {
  const pin = workflow("core-pin.yml").split("\n  pin:\n")[1];
  const jobs = corePins();
  const take = stepScript(pin, "Take core's newest release");
  const taken = (name, code = 0, changed = " M a") => runStep(`node() { case "$1" in -p) echo "v1.17.4" ;; *) echo "RAN $*" >&2; case "$*" in *--write) return ${code} ;; esac ;; esac; }\ngit() { printf '%s' "${changed}"; }\n${take}`, { RED: "", ...jobs[name] });
  const runs = {
    pages: ["RAN scripts/platform-versions.mjs --write", "RAN scripts/parity-matrix.mjs --render"],
    specs: ["RAN scripts/core-specs.mjs --write"],
    apps: ["RAN scripts/core-apps.mts --write"],
    actions: ["RAN scripts/core-actions.mjs --write"],
  };
  const push = stepScript(pin, "Commit the release and push its branch");
  const open = stepScript(pin, "Open or update the pull request, and turn auto-merge on");
  const close = stepScript(pin, "Close the pull request, since main already has core's newest release");
  const stubs = `git() { echo "git $*" >&2; case "$1" in rev-parse) echo abc ;; esac; }\nnode() { echo "node $*" >&2; return 1; }\nbash() { case "$1" in *pin-has-other-work*) return 1 ;; esac; }\ngh() { echo "gh $*" >&2; case "$*" in "pr list"*) echo 7 ;; esac; }`;
  assert.deepEqual(Object.keys(jobs), Object.keys(runs));
  for (const [name, job] of Object.entries(jobs)) {
    const result = taken(name);
    assert.deepEqual([result.output.result, result.output.tag], ["changed", "v1.17.4"], result.calls);
    assert.deepEqual(result.calls.match(/RAN .*/g), runs[name]);
    assert.equal(taken(name, 0, "").output.result, "current");
    assert.equal(taken(name, 2).output.result, "unreadable");
    assert.equal(taken(name, 1).status, 1);

    const run = (script) => runStep(`${stubs}\n${script}`, { RED: "", ...job, TAG: "v1.17.4", APP_TOKEN: "app", ARM_TOKEN: "person", GH_TOKEN: "app", GITHUB_REPOSITORY: "ourostack/ouro-ui", GITHUB_STEP_SUMMARY: join(scratchDir("ouro-core-pins-"), "summary") }).calls;
    const pushed = run(push);
    assert.ok(pushed.includes(`git commit -q -m ${job.SUBJECT.replace("TAG", "v1.17.4")}\n`), pushed);
    assert.ok(pushed.includes(`node scripts/branch-holds-pin.mjs ${name} v1.17.4`), pushed);
    const opened = run(open);
    assert.ok(opened.includes(`gh pr edit 7 --title ${job.TITLE} --body `), opened);
    assert.ok(opened.includes(`[^core]: ${job.RECORD} verify:equals(${job.RECORD}#coreTag)=v1.17.4`), opened);
    const closed = run(close);
    assert.ok(closed.includes(`gh pr close 7 --comment ${job.CURRENT.replace("TAG", "v1.17.4")}, so`), closed);
    for (const calls of [pushed, opened, closed]) assert.doesNotMatch(calls, /\bTAG\b/);
  }
});

test("Core pin never pushes over, closes or deletes a branch that has somebody else's commits for a release that breaks web (#7265)", () => {
  const pin = workflow("core-pin.yml").split("\n  pin:\n")[1];
  const own = "Test web against core v1.17.4's component specs";
  // The steps run the real scripts/pin-has-other-work.sh against a stand-in gh that answers its --jq with jq.
  const run = (step, subjects, PIN = "specs") => {
    const bin = scratchDir("ouro-specs-work-");
    writeFileSync(join(bin, "gh"), `#!/usr/bin/env bash
echo "gh $*" >&2
case "$*" in
  *"--json commits"*) [ "$PRS" != fail ] || exit 1; echo "$PRS" | jq -r "\${@: -1}" ;;
  "pr list"*) echo 7 ;;
esac\n`, { mode: 0o755 });
    const stubs = `git() { echo "git $*" >> "$GIT_LOG"; case "$1" in rev-parse) echo abc ;; esac; }\nnode() { return 1; }\nbash() { case "$1" in *pin-has-other-work*) command bash "$@" ;; *) echo "bash $*" >&2 ;; esac; }`;
    const PRS = subjects === "fail" ? "fail" : JSON.stringify(subjects ? [{ commits: subjects.map((messageHeadline) => ({ messageHeadline })) }] : []);
    const result = runStep(`${stubs}\n${stepScript(pin, step)}`, { RED: "", ...corePins()[PIN], PRS, GIT_LOG: join(bin, "git.log"), TAG: "v1.17.5", GITHUB_REPOSITORY: "ourostack/ouro-ui" }, { bins: [bin] });
    assert.equal(result.status, 0, result.calls);
    const log = join(bin, "git.log");
    return { ...result, calls: result.calls + (existsSync(log) ? readFileSync(log, "utf8") : "") };
  };
  const push = "Commit the release and push its branch";
  const close = "Close the pull request, since main already has core's newest release";
  for (const name of ["apps", "actions"]) {
    const { BRANCH, SUBJECT } = corePins()[name];
    const mine = SUBJECT.replace("TAG", "v1.17.4");
    assert.equal(run(push, [mine, "Fix what it breaks"], name).output.kept, "true", name);
    assert.ok(run(push, [mine], name).calls.includes(`bash scripts/push-pin-branch.sh ${BRANCH} abc`), name);
  }
  for (const subjects of [[own, "MessageList keeps the focus on its newest message"], "fail"]) {
    const kept = run(push, subjects);
    assert.equal(kept.output.kept, "true", kept.calls);
    assert.doesNotMatch(kept.calls, /push-pin-branch/);
    assert.doesNotMatch(run(close, subjects).calls, /pr close|push -q origin --delete/);
  }
  for (const subjects of [null, [own], [own, "Merge branch 'main' into test/core-specs"]]) {
    const pushed = run(push, subjects);
    assert.equal(pushed.output.kept, undefined, pushed.calls);
    assert.match(pushed.calls, /bash scripts\/push-pin-branch\.sh test\/core-specs abc/);
    assert.match(run(close, subjects).calls, /pr close 7[\s\S]*git push -q origin --delete test\/core-specs/);
  }
  assert.doesNotMatch(run(push, null, "pages").calls, /--json commits/, "the pages job works as it did");
  for (const step of ["Open or update the pull request, and turn auto-merge on", "Start the pull request's CI, and fail when it has not started"]) {
    assert.match(stepBlock(pin, step), /steps\.push\.outputs\.kept != 'true'/, `${step} is left out too`);
  }
});

test("each of Core pin's pull requests passes the claims lint", () => {
  const open = stepScript(workflow("core-pin.yml").split("\n  pin:\n")[1], "Open or update the pull request, and turn auto-merge on");
  for (const [PIN, job] of Object.entries(corePins())) {
    const dir = scratchDir("ouro-pin-body-");
    const gh = `gh() { case "$*" in "pr list"*) echo 7 ;; "pr edit"*) printf '%s' "$5" > "$DIR/title"; printf '%s' "$7" > "$DIR/body.md" ;; esac; }`;
    runStep(`${gh}\n${open}`, { RED: "", ...job, DIR: dir, TAG: JSON.parse(readFileSync(join(root, job.RECORD), "utf8")).coreTag, APP_TOKEN: "app", ARM_TOKEN: "person", GH_TOKEN: "app", GITHUB_REPOSITORY: "ourostack/ouro-ui", GITHUB_STEP_SUMMARY: join(dir, "summary") });
    const lint = spawnSync(process.execPath, ["scripts/claims.mjs", "lint", "--pr", "--title", readFileSync(join(dir, "title"), "utf8"), "--body-file", join(dir, "body.md")], { cwd: root, encoding: "utf8" });
    assert.equal(lint.status, 0, `${PIN}: ${lint.stdout}${lint.stderr}`);
  }
});

test("Kit pin commits nothing when any of its reads finds GitHub unreadable, Feel's catalog included, and fails on any other error (#7233)", () => {
  const script = stepScript(workflow("kit-pin.yml").split("\n  pin:\n")[1], "Pin the release and move the statements of the old one");
  const run = (failing, code) => runStep(`node() { case "$*" in *"$FAILING"*) return ${code} ;; esac; }\n${script}`, { FAILING: failing, KIT: "apple", NAME: "Apple", TAG: "v1.2.0", FROM: "1.1.0" });
  assert.equal(run("nothing", 0).output.result, "changed");
  for (const failing of ["platform-versions.mjs", "parity-matrix.mjs", "kit-pin.mjs --bump"]) {
    const unreadable = run(failing, 2);
    assert.equal(unreadable.status, 0, failing);
    assert.equal(unreadable.output.result, "unreadable", failing);
    const broken = run(failing, 1);
    assert.equal(broken.status, 1, failing);
    assert.equal(broken.output.result, undefined, failing);
  }
});

test("Kit pin runs one job per sibling kit, each on its own branch and concurrency group, through its own pull request with auto-merge on, hourly, by hand and when a kit or core pin merges", () => {
  const kitPin = workflow("kit-pin.yml");
  assert.match(kitPin, /^permissions: \{\}$/m);
  assert.match(kitPin, /^on:\n {2}schedule:\n {4}- cron: "\d+ \* \* \* \*"\n {2}push:\n {4}branches: \[main\]\n {4}paths:\n {6}- scripts\/parity-data\/\*\*\n {2}workflow_dispatch:$/m, "a pin that merges puts the others in conflict, so they are rebuilt then, not an hour later (#7302)");
  assert.doesNotMatch(kitPin, /^concurrency:/m, "each kit's job has its own concurrency group, so one kit's run never waits for another's");
  const pin = kitPin.split("\n  pin:\n")[1];
  assert.match(pin, /^ {4}strategy:\n {6}fail-fast: false\n {6}matrix:\n {8}include:\n {10}- kit: apple\n {12}name: Apple\n {10}- kit: windows\n {12}name: Windows\n {10}- kit: android\n {12}name: Android\n/m);
  assert.deepEqual([...kitPin.matchAll(/^ {10}- kit: (\w+)$/gm)].map((match) => match[1]), Object.keys(KITS), "the matrix names the kits the script knows");
  assert.deepEqual(permissionsOf(pin), { actions: "write", contents: "write", "pull-requests": "write", issues: "write" });
  assert.match(pin, /\n {4}concurrency:\n {6}group: kit-pin-\$\{\{ matrix\.kit \}\}\n {6}cancel-in-progress: false\n/);
  assert.match(pin, /\n {6}BRANCH: docs\/point-at-\$\{\{ matrix\.kit \}\}\n/);
  assert.match(pin, /\n {6}KIT: \$\{\{ matrix\.kit \}\}\n/);
  assert.match(stepScript(pin, "Compare main's pin with the kit's newest release"), /^node scripts\/kit-pin\.mjs --check "\$KIT" \|\| code=\$\?$/m);
  assert.deepEqual(
    stepScript(pin, "Pin the release and move the statements of the old one").match(/node scripts\/[^\n|;]+/g).map((command) => command.trim()),
    ["node scripts/platform-versions.mjs \"--$KIT\" \"$TAG\"", "node scripts/parity-matrix.mjs --write --kit \"$KIT\"", "node scripts/kit-pin.mjs --bump \"$KIT\" \"$FROM\" \"${TAG#v}\""],
  );
  // Every kit's pin records the kit in platforms.json, which the parity page cites: Windows's v0.12.0 pin without it failed
  // the parity page check (#2720).
  assert.match(stepScript(pin, "Pin the release and move the statements of the old one"), /^ *if \[ "\$code" = 0 \]; then node scripts\/parity-matrix\.mjs --write --kit "\$KIT" \|\| code=\$\?; fi$/m, "each kit's job records its own kit, and only it");
  const open = stepScript(pin, "Open or update the pull request, and turn auto-merge on");
  assert.match(open, /verify:urlOk\(https:\/\/github\.com\/ourostack\/ouro-ui-\$KIT\/releases\/tag\/\$TAG\) verify:equals\(scripts\/parity-data\/versions\.json#\$KIT\.tag\)=\$TAG/);
  assert.match(open, /gh pr merge "\$number" --auto --merge --subject "\$subject" --body "\$message"/);
});

test("Kit pin pushes a kit's branch only when main has moved since its last push, so an hourly run does not restart CI", () => {
  const script = stepScript(workflow("kit-pin.yml").split("\n  pin:\n")[1], "Commit the pages and push their branch, unless the branch already holds this pin");
  for (const [unchanged, pushed] of [[true, false], [false, true]]) {
    const dir = scratchDir("ouro-kit-pin-");
    const git = `git() {\n  printf 'git %s\\n' "$*" >> "$LOG"\n  case "$1" in\n    fetch) return 0 ;;\n    diff) return ${unchanged ? 0 : 1} ;;\n    rev-parse) echo abc123 ;;\n  esac\n}\nnode() { return 1; }\nbash() {\n  case "$1" in *push-pin-branch*) printf 'git push %s\\n' "$*" >> "$LOG" ;; *pin-needs-rebuild*|*pin-has-other-work*) return 1 ;; esac\n}`;
    const result = runStep(`${git}\n${script}`, { TAG: "v0.11.0", KIT: "windows", NAME: "Windows", BRANCH: "docs/point-at-windows", LOG: join(dir, "git.log") });
    assert.equal(result.status, 0, result.stdout + result.calls);
    const calls = readFileSync(join(dir, "git.log"), "utf8");
    assert.equal(/^git push /m.test(calls), pushed, calls);
    assert.match(calls, /commit -q -m Point the Windows pages at ouro-ui-windows v0\.11\.0/);
    assert.equal(result.output.sha, "abc123");
  }
});

test("Docs pin signs in as the Ouro Merge Keeper app and goes on without it", () => {
  const pin = workflow("docs-pin.yml").split("\n  pin:\n")[1];
  const app = pin.split("\n      - id: app\n")[1].split("\n      - ")[0];
  assert.match(app, /continue-on-error: true/);
  assert.match(app, /uses: actions\/create-github-app-token@[0-9a-f]{40} # v\d+\.\d+\.\d+/);
  assert.match(app, /client-id: Iv23lieT9cDMxqkJuA11 /);
  assert.match(app, /private-key: \$\{\{ secrets\.MERGE_KEEPER_PRIVATE_KEY \}\}/);
  assert.match(app, /permission-contents: write\n {10}permission-pull-requests: write/);
  assert.ok(pin.indexOf("- id: app") < pin.indexOf("actions/checkout@"), "the token is made before the checkout that pushes with it");
});

test("Docs pin's pull request body asks no one for anything, since the workflow starts its CI itself", () => {
  const pin = workflow("docs-pin.yml").split("\n  pin:\n")[1];
  const script = stepScript(pin, "Open or update the pull request, and turn auto-merge on");
  const dir = scratchDir("ouro-docs-pin-");
  const gh = `gh() {\n  printf 'gh %s\\n' "$*" >> "$LOG"\n  case "$*" in\n    "pr list"*) echo 7 ;;\n    "api graphql"*) echo '${pinReply()}' ;;\n  esac\n}`;
  const result = runStep(`${gh}\nexport -f gh\n${script}`, { TAG: "v1.3.56", BRANCH: docsPinBranch, GITHUB_REPOSITORY: "ourostack/ouro-ui", LOG: join(dir, "gh.log"), GITHUB_STEP_SUMMARY: join(dir, "summary.md"), SHA: docsPinPr.headRefOid });
  assert.equal(result.status, 0, result.stdout + result.calls);
  const calls = readFileSync(join(dir, "gh.log"), "utf8");
  assert.match(calls, /Release opened this pull request after it tagged v1\.3\.56/);
  assert.doesNotMatch(calls, /empty commit|DOCS_PIN_TOKEN/);
  assert.equal(result.output.number, "7");
});

test("Docs pin leaves the branch alone without a verified maintainer identity", () => {
  const pin = workflow("docs-pin.yml").split("\n  pin:\n")[1];
  const script = stepScript(pin, "Check who can open the docs pin");
  const gh = `gh() {
  printf 'gh[%s] %s\\n' "$GH_TOKEN" "$*" >&2
  case "$*" in
    "api user"*) [ "$FAIL" != identity ] || return 1; echo "$ACTOR" ;;
    "issue list"*) echo "$ISSUE" ;;
    "issue create"*|"issue edit"*) ;;
    *) return 1 ;;
  esac
}`;
  const run = (env) => runStep(`${gh}\nGH_TOKEN=actions\n${script}`, { BRANCH: docsPinBranch, TAG: "v1.3.56", ARM_TOKEN: "person", ACTOR: "arimendelow", GITHUB_STEP_SUMMARY: join(scratchDir("ouro-pin-opener-"), "summary"), ...env });
  for (const env of [{ ARM_TOKEN: "" }, { ACTOR: "someone-else" }]) {
    const held = run(env);
    assert.equal(held.status, 0, held.calls);
    assert.notEqual(held.output.ready, "true");
    assert.match(held.calls, /gh\[actions\] issue create .*v1\.3\.56/);
    assert.doesNotMatch(held.calls, /pr (create|edit|merge|close)|enqueue .*by hand/);
  }
  const existing = run({ ARM_TOKEN: "", ISSUE: "4594" });
  assert.equal(existing.status, 0, existing.calls);
  assert.match(existing.calls, /gh\[actions\] issue edit 4594 .*DOCS_PIN_TOKEN/);
  assert.doesNotMatch(existing.calls, /issue create/);
  const unreadable = run({ FAIL: "identity" });
  assert.notEqual(unreadable.status, 0, unreadable.calls);
  assert.notEqual(unreadable.output.ready, "true");
  const allowed = run({});
  assert.equal(allowed.output.ready, "true", allowed.calls);
  assert.match(allowed.calls, /gh\[person\] api user/);
  assert.doesNotMatch(allowed.calls, /issue (create|edit)/);
  // A pin the maintainer already opened needs no identity lookup when the app is signed in; a new one still does.
  const refresh = run({ APP_TOKEN: "app", EXISTING: "7", ARM_TOKEN: "" });
  assert.equal(refresh.output.ready, "true", refresh.calls);
  assert.doesNotMatch(refresh.calls, /gh\[/);
  assert.notEqual(run({ APP_TOKEN: "app", ARM_TOKEN: "" }).output.ready, "true", "the app never opens a pin");
  for (const name of ["Commit the docs and push their branch", "Open or update the pull request, and turn auto-merge on", "Start the pull request's CI, and fail when it has not started"]) {
    const step = pin.split("\n      - ").find((block) => block.includes(`name: ${name}\n`));
    assert.match(step, /^if: steps\.pin\.outputs\.result == 'changed' && steps\.opener\.outputs\.ready == 'true'/, name);
  }
});

test("Docs pin verifies the same maintainer through GraphQL only when REST reports an exhausted primary quota", () => {
  const script = stepScript(workflow("docs-pin.yml").split("\n  pin:\n")[1], "Check who can open the docs pin");
  const gh = `gh() {
  printf 'gh[%s] %s\\n' "$GH_TOKEN" "$*" >&2
  case "$*" in
    "api user"*) echo "gh: $REST_FAILURE (HTTP 403)" >&2; return 1 ;;
    "api graphql"*) [ "$VIEWER" != unavailable ] || return 1; echo "$VIEWER" ;;
    "issue list"*) echo 4594 ;;
    "issue edit"*) ;;
    *) return 1 ;;
  esac
}`;
  const run = (viewer, failure = "API rate limit exceeded for user ID 16390116.") =>
    runStep(`${gh}\nGH_TOKEN=actions\n${script}`, {
      BRANCH: docsPinBranch, TAG: "v1.3.56", ARM_TOKEN: "person", VIEWER: viewer, REST_FAILURE: failure,
      GITHUB_STEP_SUMMARY: join(scratchDir("ouro-pin-limit-"), "summary"),
    });
  const verified = run("arimendelow");
  assert.equal(verified.status, 0, verified.calls);
  assert.equal(verified.output.ready, "true");
  assert.match(verified.calls, /gh\[person\] api graphql .*viewer.*login.*\.data\.viewer\.login/);
  assert.doesNotMatch(verified.calls, /issue (create|edit)/);
  const wrong = run("someone-else");
  assert.notEqual(wrong.output.ready, "true");
  assert.match(wrong.calls, /gh\[actions\] issue edit 4594 .*does not identify/);
  const unavailable = run("unavailable");
  assert.notEqual(unavailable.status, 0);
  assert.notEqual(unavailable.output.ready, "true");
  for (const failure of ["Resource not accessible by personal access token", "You have exceeded a secondary rate limit."]) {
    const denied = run("arimendelow", failure);
    assert.notEqual(denied.status, 0);
    assert.notEqual(denied.output.ready, "true");
    assert.doesNotMatch(denied.calls, /api graphql|issue (create|edit)/);
  }
});

test("Docs pin pushes nothing and passes when the maintainer's REST and GraphQL quotas are both exhausted and no pull request is open, and fails otherwise (#7215)", () => {
  const script = stepScript(workflow("docs-pin.yml").split("\n  pin:\n")[1], "Check who can open the docs pin");
  const gh = `gh() {
  printf 'gh[%s] %s\\n' "$GH_TOKEN" "$*" >&2
  case "$*" in
    "api user"*) echo "gh: API rate limit exceeded for user ID 16390116. (HTTP 403)" >&2; return 1 ;;
    "api graphql"*) echo "gh: $GRAPHQL_FAILURE" >&2; return 1 ;;
    *) return 1 ;;
  esac
}`;
  const run = (failure, existing = "", event = "push") => {
    const summary = join(scratchDir("ouro-pin-spent-"), "summary");
    const result = runStep(`${gh}\nGH_TOKEN=actions\n${script}`, { BRANCH: docsPinBranch, TAG: "v1.3.56", ARM_TOKEN: "person", EXISTING: existing, EVENT: event, GRAPHQL_FAILURE: failure, GITHUB_STEP_SUMMARY: summary });
    return { ...result, summary: existsSync(summary) ? readFileSync(summary, "utf8") : "" };
  };
  // GitHub words an exhausted quota both ways.
  for (const failure of ["API rate limit already exceeded for user ID 16390116.", "API rate limit exceeded for user ID 16390116."]) {
    const spent = run(failure);
    assert.equal(spent.status, 0, spent.calls);
    assert.notEqual(spent.output.ready, "true", "an unread identity never opens a pin");
    assert.match(spent.summary, /v1\.3\.56 .*next push to main tries again/);
    assert.doesNotMatch(spent.calls, /issue (list|create|edit)/, "nobody has to do anything");
  }
  for (const failure of ["HTTP 502: Bad Gateway", "Bad credentials (HTTP 401)", "You have exceeded a secondary rate limit."]) {
    const failed = run(failure);
    assert.notEqual(failed.status, 0, failure);
    assert.notEqual(failed.output.ready, "true", failure);
  }
  // The next push refreshes an open pull request at its own release, so a newer one a dispatch brings must not be dropped quietly.
  const open = run("API rate limit already exceeded for user ID 16390116.", "7", "workflow_dispatch");
  assert.notEqual(open.status, 0, open.calls);
  assert.notEqual(open.output.ready, "true");
  // A push refreshes the open one at the release it already names, so waiting loses nothing (#7248).
  const refresh = run("API rate limit already exceeded for user ID 16390116.", "7", "push");
  assert.equal(refresh.status, 0, refresh.calls);
  assert.notEqual(refresh.output.ready, "true");
});

test("Docs pin never arms a pull request whose opener is not the maintainer, even after the token returns", () => {
  const script = stepScript(workflow("docs-pin.yml").split("\n  pin:\n")[1], "Open or update the pull request, and turn auto-merge on");
  const gh = `gh() {
  printf 'gh %s\\n' "$*" >&2
  case "$*" in
    "pr list"*) echo "$PR" ;;
    "api graphql"*) echo "$ANSWER" ;;
    "pr view"*--json\\ number*) echo 6661 ;;
  esac
}`;
  const bot = { author: { login: "ouro-current" } };
  for (const [pr, expected, change] of [
    ["6661", "", bot],
    ["6661", "", { ...bot, headRefName: oldPinBranch }],
    ["", "", bot],
    ["6661", "7", {}],
    ["", "6661", {}],
    ["6661", "", { number: 8 }],
    ["6661", "", { headRefOid: "b".repeat(40) }],
    ["6661", "", { headRefName: oldPinBranch }],
    ["6661", "", { headRepository: { nameWithOwner: "fork/ouro-ui" } }],
    ["6661", "", { baseRefName: "other" }],
    ["6661", "", { isInMergeQueue: null }],
  ]) {
    const result = runStep(`${gh}\nexport -f gh\n${script}`, { PR: pr, EXPECTED: expected, ANSWER: pinReply({ number: 6661, ...change }), SHA: docsPinPr.headRefOid, TAG: "v1.3.56", BRANCH: docsPinBranch, GITHUB_REPOSITORY: docsPinRepo, GITHUB_STEP_SUMMARY: join(scratchDir("ouro-pin-race-"), "summary") });
    assert.notEqual(result.status, 0, result.calls);
    assert.match(result.stdout, /#6661/);
    assert.doesNotMatch(result.calls, /pr (edit|merge|close)/);
    assert.equal((result.calls.match(/gh pr create/g) ?? []).length, !pr && !expected ? 1 : 0);
  }
});

test("Docs pin asks again while GitHub still names the head its push replaced, and stops when that lasts or another head appears (#7042)", () => {
  const script = stepScript(workflow("docs-pin.yml").split("\n  pin:\n")[1], "Open or update the pull request, and turn auto-merge on");
  const previous = "c".repeat(40);
  const gh = `gh() {
  printf 'gh %s\\n' "$*" >&2
  case "$*" in
    "pr list"*) echo 7 ;;
    "api graphql"*) n=$(cat "$LOOKS"); echo $((n + 1)) > "$LOOKS"; if [ "$n" -lt "$STALE" ]; then echo "$OLD"; else echo "$NEW"; fi ;;
  esac
}`;
  for (const { stale, old = previous, looks, updated } of [
    { stale: 2, looks: 4, updated: true },
    { stale: 99, looks: 5, updated: false },
    { stale: 99, old: "b".repeat(40), looks: 1, updated: false },
  ]) {
    const dir = scratchDir("ouro-pin-head-");
    writeFileSync(join(dir, "looks"), "0");
    const result = runStep(`${gh}\nexport -f gh\n${script}`, { LOOKS: join(dir, "looks"), STALE: String(stale), OLD: pinReply({ headRefOid: old }), NEW: pinReply(), PREVIOUS: previous, EXPECTED: "7", SHA: docsPinPr.headRefOid, TAG: "v1.3.56", BRANCH: docsPinBranch, GITHUB_REPOSITORY: docsPinRepo, HEAD_RETRY_SECONDS: "0", GITHUB_STEP_SUMMARY: join(dir, "summary.md") });
    assert.equal(result.status === 0, updated, result.stdout + result.calls);
    // The settled case reads the pull request once more, before it turns auto-merge on.
    assert.equal(readFileSync(join(dir, "looks"), "utf8").trim(), String(looks));
    assert.equal(/gh pr edit 7 .*v1\.3\.56/.test(result.calls), updated, result.calls);
    assert.equal(/gh pr merge 7 --auto/.test(result.calls), updated, result.calls);
  }
});

test("Docs pin retries creation after a server error and checks the new opener before arming", () => {
  const script = stepScript(workflow("docs-pin.yml").split("\n  pin:\n")[1], "Open or update the pull request, and turn auto-merge on");
  const dir = scratchDir("ouro-docs-pin-retry-");
  const gh = `gh() {
  printf 'gh %s\\n' "$*" >> "$LOG"
  case "$*" in
    "pr list"*) if [ "$CREATED" = yes ] && [ "$(cat "${dir}/c")" -gt 0 ]; then echo 9; fi ;;
    "pr create"*) n=$(cat "${dir}/c"); echo $((n + 1)) > "${dir}/c"; [ "$n" -ge 2 ] ;;
    "api graphql"*) echo '${pinReply({ number: 9 })}' ;;
    "pr view"*--json\\ number*) echo 9 ;;
  esac
}`;
  for (const [created, attempts] of [["no", 3], ["yes", 1]]) {
    writeFileSync(join(dir, "c"), "0");
    const log = join(dir, `${created}.log`);
    const result = runStep(`${gh}\nexport -f gh\n${script}`, { CREATED: created, TAG: "v1.3.56", BRANCH: docsPinBranch, GITHUB_REPOSITORY: "ourostack/ouro-ui", LOG: log, GITHUB_STEP_SUMMARY: join(dir, "summary.md"), PR_RETRY_SECONDS: "0", SHA: docsPinPr.headRefOid });
    assert.equal(result.status, 0, result.stdout);
    const calls = readFileSync(log, "utf8");
    assert.equal((calls.match(/^gh pr create /gm) ?? []).length, attempts);
    assert.ok(calls.includes(`gh pr create --base main --head ${docsPinBranch} `), calls);
    assert.match(calls, /api graphql[\s\S]*pr merge 9 --auto/);
    assert.equal(result.output.number, "9");
  }
});

test("Core pin and Kit pin open with a person's token and enqueue as the app when it is signed in, and without the person's token leave the pull request out of the queue and say so in one issue", () => {
for (const [file, who] of [["core-pin.yml", "Core pin"], ["kit-pin.yml", "Kit pin"]]) {
  const pin = workflow(file).split("\n  pin:\n")[1];
  const script = stepScript(pin, "Open or update the pull request, and turn auto-merge on");
  assert.match(script, /export GH_TOKEN="\$\{APP_TOKEN:-\$ARM_TOKEN\}"/);
  assert.match(script, /GH_TOKEN="\$\{ARM_TOKEN:-\$GH_TOKEN\}" FALLBACK_TOKEN="\$APP_TOKEN" bash scripts\/open-pin-pr\.sh /, "the maintainer opens it, and the app only when he can't");
  assert.match(pin, /ARM_TOKEN: \$\{\{ secrets\.DOCS_PIN_TOKEN \}\}/);
  const run = (armToken, openIssue, appToken = "") => {
    const dir = scratchDir("ouro-docs-pin-arm-");
    const gh = `gh() {\n  printf 'gh[%s] %s\\n' "$GH_TOKEN" "$*" >> "$LOG"\n  case "$*" in\n    "pr list"*) echo 7 ;;\n    "issue list"*) echo ${openIssue} ;;\n    "pr merge"*) return 0 ;;\n  esac\n}`;
    const result = runStep(`${gh}\nexport -f gh\n${script}`, { TAG: "v1.3.56", BRANCH: file === "core-pin.yml" ? "docs/point-at-core" : "docs/point-at-apple", NAME: "Apple", KIT: "apple", GITHUB_REPOSITORY: "ourostack/ouro-ui", LOG: join(dir, "gh.log"), GITHUB_STEP_SUMMARY: join(dir, "summary.md"), GH_TOKEN: "app", ISSUE_TOKEN: "actions", ARM_TOKEN: armToken, APP_TOKEN: appToken });
    return { ...result, calls: readFileSync(join(dir, "gh.log"), "utf8") };
  };
  const armed = run("person", "");
  assert.equal(armed.status, 0, armed.stdout);
  assert.match(armed.calls, /^gh\[person\] pr merge 7 --auto --merge/m);
  assert.doesNotMatch(armed.calls, /^gh\[app\] pr merge|issue create/m);
  assert.match(run("person", "", "app").calls, /^gh\[app\] pr merge 7 --auto --merge/m);
  const closed = run("", "");
  assert.equal(closed.status, 0, closed.stdout);
  assert.doesNotMatch(closed.calls, /pr merge/);
  assert.match(closed.calls, new RegExp(`^gh\\[actions\\] issue create --title ${who} needs a person to enqueue it`, "m"));
  assert.equal(closed.output.number, "7");
  const again = run("", "12");
  assert.match(again.calls, /^gh\[actions\] issue edit 12 /m);
  assert.doesNotMatch(again.calls, /issue create|pr merge/);
}
});

test("Core pin re-renders the parity matrix on each push to main that changes its data, so Apple release holds only the pins on main and the whole page on a pull request", () => {
  const corePin = workflow("core-pin.yml");
  const paths = corePin.split("\n  push:\n")[1].split("\n  workflow_dispatch:")[0];
  for (const path of ["registry/ouro/components/ouro/*/component.json", "scripts/parity-data/**", "scripts/parity-matrix.mjs", "scripts/parity-rows.mjs", "docs/platforms/parity.md"]) {
    assert.ok(paths.includes(`\n      - ${path}`), path);
  }
  assert.ok(stepScript(corePin.split("\n  pin:\n")[1], "Take core's newest release").includes("node scripts/parity-matrix.mjs --render"));
  const step = stepScript(workflow("apple-release.yml"), "The parity matrix's pinned Apple components are GitHub's");
  for (const [event, args] of [["pull_request", "scripts/parity-matrix.mjs --live"], ["push", "scripts/parity-matrix.mjs --live --pins"], ["schedule", "scripts/parity-matrix.mjs --live --pins"]]) {
    const result = runStep(step, { EVENT: event });
    assert.equal(result.status, 0, result.stdout);
    assert.deepEqual(result.calls.split("\n").filter((line) => line.startsWith("CALL node")), [`CALL node ${args}`], event);
  }
});

const spentQuota = "API rate limit already exceeded for user ID 16390116.";

test("open-pin-pr.sh opens a pull request through REST when the opener's GraphQL quota is spent, exits 75 when both are, and fails on any other error (#7248)", () => {
  const dir = scratchDir("ouro-open-pin-");
  writeFileSync(join(dir, "gh"), `#!/usr/bin/env bash
printf 'gh[%s] %s\\n' "$GH_TOKEN" "$*" >&2
case "$*" in
  "pr create "*) [ -z "$CREATE" ] || { echo "GraphQL: $CREATE" >&2; exit 1; } ;;
  "api -X POST repos/o/r/pulls "*) [ -z "$POST" ] || { echo "gh: $POST (HTTP 403)" >&2; exit 1; } ;;
  *) exit 1 ;;
esac\n`, { mode: 0o755 });
  const run = (create, post = "") => spawnSync("bash", ["-c", 'GH_TOKEN=person bash scripts/open-pin-pr.sh docs/point-at-core "A title" "A body"'], { cwd: root, encoding: "utf8", env: sandboxEnv({ GITHUB_REPOSITORY: "o/r", CREATE: create, POST: post }, [dir]) });
  const first = run("");
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stderr, /^gh\[person\] pr create --base main --head docs\/point-at-core --title A title --body A body$/m);
  assert.doesNotMatch(first.stderr, /api -X POST/);
  const rest = run(spentQuota);
  assert.equal(rest.status, 0, rest.stderr);
  assert.match(rest.stderr, /^gh\[person\] api -X POST repos\/o\/r\/pulls -f base=main -f head=docs\/point-at-core -f title=A title -f body=A body /m);
  const both = run(spentQuota, "API rate limit exceeded for user ID 16390116.");
  assert.equal(both.status, 75, both.stderr);
  assert.match(both.stdout, /::notice::.*A later run opens it/);
  const other = run("Resource not accessible by personal access token");
  assert.equal(other.status, 1);
  assert.doesNotMatch(other.stderr, /api -X POST/);
  assert.equal(run(spentQuota, "Resource not accessible by personal access token").status, 1);
  // A secondary limit pauses every write in the opener's name, so it isn't asked again at once and a later run opens it (2026-12-31).
  for (const error of ["was submitted too quickly", "You have exceeded a secondary rate limit"]) {
    const paused = run(error);
    assert.equal(paused.status, 76, error);
    assert.doesNotMatch(paused.stderr, /api -X POST/, error);
    assert.match(paused.stdout, /::notice::.*A later run opens it/, error);
    assert.equal(run(spentQuota, error).status, 75, error);
  }
});

test("Core pin, Kit pin and Sync brand art leave a pull request neither quota can open to the next run, and fail when it is refused for another reason (#7248)", () => {
  const name = "Open or update the pull request, and turn auto-merge on";
  const gh = `gh() {
  printf 'gh[%s] %s\\n' "$GH_TOKEN" "$*" >&2
  case "$*" in
    "api rate_limit"*) echo "$LEFT" ;;
    "pr create"*|"api -X POST"*) echo "gh: $REFUSED" >&2; return 1 ;;
  esac
}
git() { :; }
export -f gh`;
  for (const [file, branch] of [["core-pin.yml", "docs/point-at-core"], ["kit-pin.yml", "docs/point-at-apple"], ["sync-brand.yml", "brand"]]) {
    const text = workflow(file);
    const script = stepScript(text, name);
    const run = (env) => runStep(`${gh}\n${script}`, { TAG: "v1.17.3", BRANCH: branch, NAME: "Apple", KIT: "apple", GITHUB_REPOSITORY: "ourostack/ouro-ui", GITHUB_STEP_SUMMARY: join(scratchDir("ouro-pin-spent-"), "summary"), GH_TOKEN: "app", APP_TOKEN: "app", ARM_TOKEN: "person", OPEN_TOKEN: "person", LEFT: "0", REFUSED: spentQuota, ...env });
    const later = run({});
    assert.equal(later.status, 0, `${file}: ${later.calls}`);
    assert.match(later.calls, /^gh\[person\] api -X POST/m, file);
    assert.doesNotMatch(later.calls, /pr merge/, file);
    assert.equal(later.output.number, undefined, file);
    assert.notEqual(run({ REFUSED: "HTTP 502: Bad Gateway" }).status, 0, file);
    // A secondary limit's pause is left to the next scheduled run too, so it doesn't turn main red (2026-12-31).
    assert.equal(run({ APP_TOKEN: "", ARM_TOKEN: "", OPEN_TOKEN: "person", GH_TOKEN: "person", LEFT: "9", REFUSED: "GraphQL: was submitted too quickly (createPullRequest)" }).status, 0, file);
    if (file === "sync-brand.yml") continue;
    assert.match(stepBlock(text, "Start the pull request's CI, and fail when it has not started"), /steps\.pr\.outputs\.number != ''/, `${file} waits for no CI without a pull request`);
    // Without the app every call is the maintainer's, so nothing is tried on a spent quota.
    const alone = run({ APP_TOKEN: "", GH_TOKEN: "person" });
    assert.equal(alone.status, 0, `${file}: ${alone.calls}`);
    assert.doesNotMatch(alone.calls, /\] pr /, file);
    assert.match(run({ APP_TOKEN: "", GH_TOKEN: "person", LEFT: "9" }).calls, /pr create/, file);
  }
});

test("Core pin and Kit pin open the pull request as the app when the maintainer's quotas are both spent, and Docs pin and Sync brand art never do (#7414)", () => {
  const name = "Open or update the pull request, and turn auto-merge on";
  const gh = `gh() {
  printf 'gh[%s] %s\\n' "$GH_TOKEN" "$*" >&2
  case "$GH_TOKEN $*" in
    "person pr create"*|"person api -X POST"*) echo "gh: ${spentQuota}" >&2; return 1 ;;
    "app api -X POST"*) [ -z "$REFUSED" ] || { echo "gh: $REFUSED" >&2; return 1; } ;;
    *" pr view "*"--json number"*) echo 8 ;;
  esac
}
export -f gh`;
  for (const [file, branch] of [["core-pin.yml", "docs/point-at-core"], ["kit-pin.yml", "docs/point-at-apple"]]) {
    const script = stepScript(workflow(file), name);
    const run = (refused) => runStep(`${gh}\n${script}`, { TAG: "v1.17.3", BRANCH: branch, NAME: "Apple", KIT: "apple", GITHUB_REPOSITORY: "ourostack/ouro-ui", GITHUB_STEP_SUMMARY: join(scratchDir("ouro-pin-app-"), "summary"), GH_TOKEN: "app", APP_TOKEN: "app", ARM_TOKEN: "person", REFUSED: refused });
    const opened = run("");
    assert.equal(opened.status, 0, `${file}: ${opened.calls}`);
    assert.match(opened.calls, /^gh\[person\] api -X POST[\s\S]*^gh\[app\] api -X POST[\s\S]*^gh\[app\] pr merge 8 --auto --merge/m, file);
    assert.equal(opened.output.number, "8", file);
    const later = run("API rate limit exceeded for installation ID 12345.");
    assert.equal(later.status, 0, `${file}: ${later.calls}`);
    assert.match(later.calls, /^gh\[app\] api -X POST[\s\S]*for installation ID/m, file);
    assert.doesNotMatch(later.calls, /pr merge/, file);
    assert.equal(later.output.number, undefined, file);
    assert.notEqual(run("Resource not accessible by integration").status, 0, file);
  }
  for (const file of ["docs-pin.yml", "sync-brand.yml"]) assert.doesNotMatch(workflow(file), /FALLBACK_TOKEN/, file);
});

test("Docs pin takes its push back and passes when neither quota can open its pull request, and fails when the push can't be taken back (#7248)", () => {
  const pin = workflow("docs-pin.yml").split("\n  pin:\n")[1];
  const script = stepScript(pin, "Open or update the pull request, and turn auto-merge on");
  const stubs = `gh() {
  printf 'gh %s\\n' "$*" >&2
  case "$*" in
    "pr list"*length*) [ "$GH_TOKEN" = actions ] && echo 0 ;;
    "pr list"*) [ -z "$ALONE" ] ;;
    "pr create"*|"api -X POST"*) echo "gh: ${spentQuota}" >&2; return 1 ;;
  esac
}
git() { printf 'git %s\\n' "$*" >&2; return "$PUSH"; }
export -f gh`;
  const run = (push, env = {}) => runStep(`${stubs}\n${script}`, { TAG: "v1.3.56", BRANCH: docsPinBranch, GITHUB_REPOSITORY: "ourostack/ouro-ui", GITHUB_STEP_SUMMARY: join(scratchDir("ouro-docs-spent-"), "summary"), SHA: docsPinPr.headRefOid, LOOK_TOKEN: "actions", PR_RETRY_SECONDS: "0", PUSH: push, ...env });
  const later = run("0");
  assert.equal(later.status, 0, later.calls);
  assert.equal((later.calls.match(/^gh pr create /gm) ?? []).length, 1, "no second try within the hour");
  assert.match(later.calls, /^git push -q --force-with-lease=/m);
  assert.equal(later.output.number, undefined);
  const stuck = run("1");
  assert.notEqual(stuck.status, 0);
  assert.match(stuck.stdout, /::warning::Could not take back the push/);
  // Every look with the maintainer's token fails: the run fails, but its push still comes back, so no later run finds the branch stranded.
  const alone = run("0", { ALONE: "1" });
  assert.notEqual(alone.status, 0);
  assert.match(alone.calls, /^git push -q --force-with-lease=/m);
  const who = stepScript(pin, "Check who can open the docs pin");
  const ready = (env) => runStep(`gh() { case "$*" in "api rate_limit"*) echo "$LEFT" ;; "api user"*) echo arimendelow ;; esac; }\n${who}`, { BRANCH: docsPinBranch, TAG: "v1.3.56", ARM_TOKEN: "person", ...env });
  assert.equal(ready({ LEFT: "0" }).status, 0);
  assert.notEqual(ready({ LEFT: "0" }).output.ready, "true", "without the app a spent quota pushes nothing");
  assert.equal(ready({ LEFT: "9" }).output.ready, "true");
  assert.equal(ready({ LEFT: "0", APP_TOKEN: "app" }).output.ready, "true", "with the app, REST can still open it");
});

test("Docs pin takes back the branch it pushed when its pull request never opens, and keeps one it can't be sure of", () => {
  const script = stepScript(workflow("docs-pin.yml").split("\n  pin:\n")[1], "Open or update the pull request, and turn auto-merge on");
  const dir = scratchDir("ouro-docs-pin-unopened-");
  const stubs = `gh() {
  case "$*" in
    "pr list"*length*) [ -n "$OPEN" ] && echo "$OPEN" ;;
    "pr create"*) return 1 ;;
  esac
}
git() { printf 'git %s\\n' "$*" >> "$LOG"; }`;
  let made = 0;
  const run = (env) => {
    const log = join(dir, `${(made += 1)}.log`);
    writeFileSync(log, "");
    const result = runStep(`${stubs}\nexport -f gh\n${script}`, { TAG: "v1.3.56", BRANCH: docsPinBranch, GITHUB_REPOSITORY: "ourostack/ouro-ui", LOG: log, GITHUB_STEP_SUMMARY: join(dir, "summary.md"), PR_RETRY_SECONDS: "0", SHA: docsPinPr.headRefOid, ...env });
    assert.notEqual(result.status, 0);
    assert.match(result.stdout, /::error::Could not (open or update|find the verified pin)/);
    return readFileSync(log, "utf8");
  };
  assert.equal(run({ OPEN: "0" }), `git push -q --force-with-lease=refs/heads/${docsPinBranch}:${docsPinPr.headRefOid} origin :refs/heads/${docsPinBranch}\n`);
  const before = "c".repeat(40);
  assert.equal(run({ OPEN: "0", PREVIOUS: before }), `git fetch -q --depth=1 origin ${before}\ngit push -q --force-with-lease=refs/heads/${docsPinBranch}:${docsPinPr.headRefOid} origin ${before}:refs/heads/${docsPinBranch}\n`, "a merged pin's branch goes back to its head");
  assert.equal(run({ OPEN: "1" }), "", "a pull request opened after all");
  assert.equal(run({ OPEN: "1", PREVIOUS: before }), "", "a pull request opened after all, on a merged pin's branch");
  assert.equal(run({ OPEN: "" }), "", "GitHub did not say");
  assert.equal(run({ OPEN: "0", EXPECTED: "7", PREVIOUS: "a".repeat(40) }), "", "the branch was there before this run");
});

test("Docs pin's stale job pins a newer release that main doesn't name and no pull request is open for", () => {
  const stale = workflow("docs-pin.yml").split("\n  stale:\n")[1].split(/\n(?= {2}[\w-]+:\n)/)[0];
  const script = stepScript(stale, "Compare the docs' tags with the release to point them at");
  const stubs = `gh() { [ "$*" = "api repos/o/r/releases/latest --jq .tag_name" ] && [ -n "$NEWEST" ] && echo "$NEWEST"; }
node() { if [ "$2" = check ]; then return 0; else echo v1.3.9; fi; }`;
  const run = (env) => {
    const result = runStep(`${stubs}\nexport -f gh\n${script}`, { GITHUB_REPOSITORY: "o/r", REFRESH: "false", PR_TAG: "", ...env });
    assert.equal(result.status, 0, result.stdout);
    return { tag: result.output.tag, stale: result.output.stale };
  };
  assert.deepEqual(run({ NEWEST: "v1.3.10" }), { tag: "v1.3.10", stale: "true" });
  assert.deepEqual(run({ NEWEST: "v1.3.9" }), { tag: "v1.3.9", stale: "false" });
  assert.deepEqual(run({ NEWEST: "v1.3.8" }), { tag: "v1.3.9", stale: "false" }, "never an older release");
  assert.deepEqual(run({ NEWEST: "" }), { tag: "v1.3.9", stale: "false" }, "an unread release changes nothing");
  assert.deepEqual(run({ NEWEST: "v1.3.11", REFRESH: "true", PR_TAG: "v1.3.10" }), { tag: "v1.3.10", stale: "false" }, "an open pull request keeps its own tag");
});

test("Docs pin and Core pin try again to turn auto-merge on after a server error, and pass once GitHub shows it on or merged", () => {
  for (const file of ["docs-pin.yml", "core-pin.yml"]) {
    const pin = workflow(file).split("\n  pin:\n")[1];
    const script = stepScript(pin, "Open or update the pull request, and turn auto-merge on");
    // merges: what each \`gh pr merge\` does in turn (the last repeats); views: what each look at the pull request finds.
    const run = (merges, views) => {
      const dir = scratchDir("ouro-pin-merge-");
      writeFileSync(join(dir, "m"), "0");
      writeFileSync(join(dir, "v"), "0");
      const gh = `gh() {
  printf 'gh %s\\n' "$*" >> "$LOG"
  case "$*" in
    "pr list"*) echo 7 ;;
    "api graphql"*) echo '${pinReply()}' ;;
    "pr merge"*) n=$(cat "${dir}/m"); echo $((n + 1)) > "${dir}/m"; set -- ${merges.join(" ")}; shift $(( n < $# ? n : $# - 1 )); [ "$1" = ok ] ;;
    "pr view"*autoMergeRequest*) n=$(cat "${dir}/v"); echo $((n + 1)) > "${dir}/v"; set -- ${views.join(" ") || "off"}; shift $(( n < $# ? n : $# - 1 )); echo "$1" ;;
  esac
}`;
      const result = runStep(`${gh}\nexport -f gh\n${script}`, { TAG: "v1.3.56", BRANCH: file === "docs-pin.yml" ? docsPinBranch : "docs/point-at-core", GITHUB_REPOSITORY: "ourostack/ouro-ui", LOG: join(dir, "gh.log"), GITHUB_STEP_SUMMARY: join(dir, "summary.md"), MERGE_RETRY_SECONDS: "0", ARM_TOKEN: "person", SHA: docsPinPr.headRefOid });
      return { ...result, merges: (readFileSync(join(dir, "gh.log"), "utf8").match(/^gh pr merge /gm) ?? []).length };
    };
    const retried = run(["fail", "ok"], ["off"]);
    assert.equal(retried.status, 0, `${file}: ${retried.stdout}`);
    assert.equal(retried.merges, 2, file);
    const tookEffect = run(["fail"], ["on"]);
    assert.equal(tookEffect.status, 0, `${file}: ${tookEffect.stdout}`);
    assert.equal(tookEffect.merges, 1, file);
  }
});

/** Runs Docs pin's CI step with a stand-in gh whose run list for the pushed commit is `runs` on each read in turn (the last repeats). */
function startCi(...runs) {
  const pin = workflow("docs-pin.yml").split("\n  pin:\n")[1];
  const script = stepScript(pin, "Start the pull request's CI, and fail when it has not started");
  const dir = scratchDir("ouro-docs-pin-");
  const reads = join(dir, "reads");
  writeFileSync(reads, "0");
  runs.forEach((list, index) => writeFileSync(join(dir, `runs-${index}`), list.map((run) => run.join("\t")).join("\n")));
  const gh = `gh() {
  printf 'gh %s\\n' "$*" >> "$LOG"
  case "$*" in
    "api repos/"*"/actions/runs?head_sha="*)
      n=$(cat "${reads}"); echo $((n + 1)) > "${reads}"
      [ "$n" -lt ${runs.length} ] || n=${runs.length - 1}
      cat "${dir}/runs-$n"; echo ;;
  esac
}`;
  const result = runStep(`${gh}\nexport -f gh\n${script}`, { SHA: "abc", NUMBER: "7", BRANCH: docsPinBranch, POLLS: "3", INTERVAL: "0", GITHUB_REPOSITORY: "ourostack/ouro-ui", LOG: join(dir, "gh.log"), GITHUB_STEP_SUMMARY: join(dir, "summary.md") });
  return { ...result, gh: readFileSync(join(dir, "gh.log"), "utf8") };
}

test("Docs pin approves its pull request's held runs, and passes once CI has started (#1757)", () => {
  const held = [["11", "CI", "action_required"], ["12", "Claims", "action_required"]];
  const started = startCi(held, [["11", "CI", ""], ["12", "Claims", ""]]);
  assert.equal(started.status, 0, started.stdout + started.gh);
  assert.match(started.gh, /^gh api -X POST repos\/ourostack\/ouro-ui\/actions\/runs\/11\/approve$/m);
  assert.match(started.gh, /^gh api -X POST repos\/ourostack\/ouro-ui\/actions\/runs\/12\/approve$/m);
  // A push that started CI itself, as the app's does, approves nothing.
  const app = startCi([["11", "CI", ""]]);
  assert.equal(app.status, 0, app.stdout + app.gh);
  assert.doesNotMatch(app.gh, /approve/);
});

test("Docs pin fails, and says so on the pull request, when CI has not started by its last look (#1757)", () => {
  const none = startCi([]);
  assert.equal(none.status, 1, none.stdout + none.gh);
  assert.match(none.stdout, /::error::CI has not started on #7 \(abc\)/);
  assert.match(none.gh, /^gh pr comment 7 --body CI has not started on #7/m);
  const stillHeld = startCi([["11", "CI", "action_required"]]);
  assert.equal(stillHeld.status, 1, stillHeld.stdout + stillHeld.gh);
  // The guard waits 15 minutes in Docs pin itself.
  const step = workflow("docs-pin.yml").split("\n  pin:\n")[1];
  assert.match(step, /\n {10}POLLS: 90\n {10}INTERVAL: 10\n/);
});

test("Docs pin changes nothing for a tag that is not the newest release, and says whether main already names it", () => {
  const pin = workflow("docs-pin.yml").split("\n  pin:\n")[1];
  const script = stepScript(pin, "Point the docs at the release");
  const env = { TAG: "v1.3.56", BRANCH: docsPinBranch, GITHUB_REPOSITORY: "ourostack/ouro-ui" };
  const newer = runStep(`gh() { case "$*" in "api repos/"*"/releases/latest"*) echo v1.3.57 ;; esac; }\n${script}`, env);
  assert.equal(newer.status, 0, newer.calls);
  assert.equal(newer.output.result, "stale");
  assert.match(newer.calls, /CALL node scripts\/docs-pin-release-check\.mjs v1\.3\.56/, "still checks the tag is published before comparing it with the newest release");
  assert.doesNotMatch(newer.calls, /CALL node scripts\/latest-release\.mjs set|CALL pnpm/);
  const latest = `gh() { case "$*" in "api repos/"*"/releases/latest"*) echo v1.3.56 ;; "api graphql"*) echo '{"data":{"repository":{"pullRequests":{"totalCount":0,"nodes":[]}}}}' ;; esac; }\n`;
  const current = runStep(`${latest}git() { :; }\n${script}`, env);
  assert.equal(current.output.result, "current");
  const unread = runStep(`${latest}git() { [ "$1" = ls-remote ]; }\n${script}`, env);
  assert.notEqual(unread.status, 0);
  assert.equal(unread.output.result, undefined, "an unreadable working tree must not authorize cleanup");
  const changed = runStep(`${latest}git() { [ "$1" = ls-remote ] || echo " M README.md"; }\n${script}`, env);
  assert.equal(changed.output.result, "changed");
  assert.match(changed.calls, /CALL node scripts\/latest-release\.mjs set/);
});

test("Docs pin holds a pin it cannot verify as the maintainer's, on a push or a dispatch, and stops when it cannot read who owns it (#6855)", () => {
  const text = workflow("docs-pin.yml");
  const pin = text.split("\n  pin:\n")[1];
  const script = stepScript(pin, "Point the docs at the release");
  const dir = scratchDir("ouro-docs-pin-hold-");
  const node = (n) => ({ ...docsPinPr, number: n.number ?? 6661, author: n.author === null ? null : { login: n.author ?? "arimendelow" }, headRepository: { nameWithOwner: n.repo ?? docsPinRepo }, headRefName: n.head ?? docsPinBranch, isInMergeQueue: n.queued ?? false });
  const mergedHead = "c".repeat(40);
  const list = (...nodes) => JSON.stringify({ data: { repository: { pullRequests: { totalCount: nodes.length, nodes: nodes.map(node) } } } });
  const answers = (graphql, status = 0, heads = "", headsStatus = 0, ahead = "echo 1") => `gh() { printf 'GH %s\\n' "$*" >&2; case "$*" in "api repos/"*"/compare/"*) ${ahead} ;; "api repos/"*"/releases/latest"*) echo v1.3.56 ;; "api graphql"*) printf '%s\\n' '${graphql}'; return ${status} ;; esac; }\ngit() { case "$1" in ls-remote) printf 'GIT %s\\n' "$*" >&2; printf '${heads}'; return ${headsStatus} ;; rev-parse) echo ${"d".repeat(40)} ;; push) printf 'GIT %s\\n' "$*" >&2 ;; *) echo " M README.md" ;; esac; }\n`;
  const run = (graphql, status, heads, headsStatus, ahead) => runStep(answers(graphql, status, heads, headsStatus, ahead) + script, { TAG: "v1.3.56", BRANCH: docsPinBranch, GITHUB_REPOSITORY: "ourostack/ouro-ui", GITHUB_STEP_SUMMARY: join(dir, "summary.md") });
  // Verified empty (no pull request and no branch) and verified maintainer: the run goes on as before.
  const empty = run(list());
  assert.ok(empty.calls.includes(`GIT ls-remote origin refs/heads/${docsPinBranch}`), "an empty list is checked against the branch itself");
  assert.ok(empty.calls.includes(`-f branch=${docsPinBranch}`), empty.calls);
  const verified = run(list({ number: 7 }));
  assert.equal(verified.output.number, "7");
  assert.equal(verified.output.head, docsPinPr.headRefOid);
  for (const graphql of [list(), list({ number: 7 })]) {
    const went = run(graphql);
    assert.equal(went.status, 0, went.calls);
    assert.equal(went.output.result, "changed", graphql);
    assert.match(went.calls, /CALL node scripts\/latest-release\.mjs set v1\.3\.56/);
  }
  // A bot's pin, a queued one, one from another repository, one with no author, or more than one: held, and nothing set.
  for (const graphql of [list({ author: "ouro-current" }), list({ head: oldPinBranch }), list({ queued: true }), list({ repo: "someone/ouro-ui" }), list({ author: null }), list({ number: 7 }, { number: 8 })]) {
    const held = run(graphql);
    assert.equal(held.status, 0, held.calls);
    assert.equal(held.output.result, "held", graphql);
    assert.doesNotMatch(held.calls, /CALL node scripts\/latest-release\.mjs set|CALL pnpm|GH pr /, graphql);
  }
  assert.ok(readFileSync(join(dir, "summary.md"), "utf8").includes(`held #6661 on ${docsPinBranch}`));
  // No pull request, but the branch is there with a commit main lacks: someone's, held untouched.
  const left = `${mergedHead}\\trefs/heads/${docsPinBranch}\\n`;
  const orphan = run(list(), 0, left);
  assert.equal(orphan.status, 0, orphan.calls);
  assert.equal(orphan.output.result, "held");
  assert.doesNotMatch(orphan.calls, /CALL node scripts\/latest-release\.mjs set|CALL pnpm|GIT push|GH pr /);
  assert.ok(readFileSync(join(dir, "summary.md"), "utf8").includes(`held the branch, which has no open pull request and a commit main lacks, on ${docsPinBranch}`));
  // The branch a merged pin left behind, whose every commit is in the main this run started from: built on, and named for the push (#7215).
  const merged = run(list(), 0, left, 0, "echo 0");
  assert.equal(merged.status, 0, merged.calls);
  assert.ok(merged.calls.includes(`GH api repos/${docsPinRepo}/compare/${"d".repeat(40)}...${mergedHead} --jq .ahead_by`), merged.calls);
  assert.equal(merged.output.result, "changed");
  assert.equal(merged.output.head, mergedHead);
  assert.equal(merged.output.number, undefined);
  // Whether main has the branch's commits cannot be read: the step fails, changing nothing.
  const unknown = run(list(), 0, left, 0, "return 1");
  assert.notEqual(unknown.status, 0);
  assert.equal(unknown.output.result, undefined);
  assert.doesNotMatch(unknown.calls, /CALL node scripts\/latest-release\.mjs set/);
  // Whether the branch is there cannot be read: the step fails, changing nothing.
  const unread = run(list(), 0, "", 128);
  assert.notEqual(unread.status, 0);
  assert.ok((unread.stdout + unread.calls).includes(`Could not read whether ${docsPinBranch} exists`));
  assert.equal(unread.output.result, undefined);
  // An answer it cannot read: the step fails, and changes nothing.
  for (const [graphql, status] of [["", 1], ['{"errors":[{"message":"Something went wrong"}]}', 0], ['{"data":{"repository":null}}', 0], ['{"data":{"repository":{"pullRequests":{"totalCount":1,"nodes":[]}}}}', 0], ["not json", 0]]) {
    const stopped = run(graphql, status);
    assert.notEqual(stopped.status, 0, graphql);
    assert.ok((stopped.stdout + stopped.calls).includes(`Could not read who owns the pull requests on ${docsPinBranch}`), graphql);
    assert.equal(stopped.output.result, undefined, graphql);
    assert.doesNotMatch(stopped.calls, /CALL node scripts\/latest-release\.mjs set|CALL pnpm/, graphql);
  }
  // Both triggers reach the step, and a held result reaches no later step: each later step waits for 'changed' or 'current'.
  assert.match(text, /\n {2}push:\n {4}branches: \[main\]\n {2}workflow_dispatch:\n/);
  assert.match(pin, /^ {4}if: \$\{\{ !cancelled\(\) && \(github\.event_name == 'workflow_dispatch' \|\| needs\.stale\.outputs\.stale == 'true' \|\| needs\.stale\.outputs\.refresh == 'true'\) \}\}$/m);
  const later = pin.split(/^ {6}- id: pin\n/m)[1].split(/^ {6}- /m).slice(1);
  assert.ok(later.length >= 6, "the steps after the pin");
  for (const step of later) assert.match(step, /^(?:if: | {8}if: )steps\.pin\.outputs\.result == '(changed|current)'/m, step.split("\n")[0]);
});

test("Docs pin leaves an open pull request alone when it holds the same docs and merges cleanly, retrying failed checks on dispatch only", () => {
  const pin = workflow("docs-pin.yml").split("\n  pin:\n")[1];
  const script = stepScript(pin, "Leave the pull request alone when it already holds these docs");
  const env = { BRANCH: docsPinBranch };
  const fns = (o) => `gh() { case "$*" in "pr list"*) echo ${o.number ?? ""} ;; "pr view"*mergeable*) echo ${o.mergeable ?? "MERGEABLE"} ;; "pr view"*) echo ${o.failing ?? 0} ;; "pr diff"*) printf '${o.theirs ?? "a.md\\nb.md"}\\n' ;; esac; }\ngit() { case "$*" in "diff --cached --name-only") printf 'a.md\\nb.md\\n' ;; "diff --cached --quiet"*) return ${o.differs ? 1 : 0} ;; esac; }\nbash() { return 1; }\n`;
  const same = runStep(fns({ number: 7 }) + script, { ...env, EVENT: "workflow_dispatch" });
  assert.equal(same.output.same, "true", same.calls);
  // On a push to main, an identical mergeable pull request is left alone even when a check failed, so a broken pin does
  // not force-push and burn a full CI run on every merge to main.
  const pushFailed = runStep(fns({ number: 7, failing: 1 }) + script, { ...env, EVENT: "push" });
  assert.equal(pushFailed.output.same, "true", pushFailed.calls);
  // A branch cut from main before the last pin merged holds the same docs as a pin from main now, but conflicts with
  // main on the lines that pin changed, and GitHub runs no CI on it, so it must be rebuilt (#2881). GitHub's answer can be
  // UNKNOWN while it works it out; that is rebuilt too. On workflow_dispatch, a failed check is still retried.
  for (const o of [{}, { number: 7, failing: 1, event: "workflow_dispatch" }, { number: 7, theirs: "a.md" }, { number: 7, differs: true }, { number: 7, mergeable: "CONFLICTING", event: "push" }, { number: 7, mergeable: "UNKNOWN", event: "push" }]) {
    assert.notEqual(runStep(fns(o) + script, { ...env, EVENT: o.event ?? "workflow_dispatch" }).output.same, "true", JSON.stringify(o));
  }
  assert.equal(pin.split("steps.same.outputs.same != 'true'").length - 1, 4, "the queued check, the push, the pull request and its CI start all wait on the check");
});

const docsPinRepo = "ourostack/ouro-ui";
const docsPinPr = { number: 7, author: { login: "arimendelow" }, headRepository: { nameWithOwner: docsPinRepo }, headRefName: docsPinBranch, baseRefName: "main", headRefOid: "a".repeat(40), isInMergeQueue: false };
const pinReply = (changes = {}) => JSON.stringify({ data: { repository: { pullRequests: { totalCount: 1, nodes: [{ ...docsPinPr, ...changes }] } } } });

function pinQueue(nodes, { failed = false, totalCount = nodes.length, expected = nodes.length ? "7" : "", head = expected ? docsPinPr.headRefOid : "", heads = "" } = {}) {
  const pin = workflow("docs-pin.yml").split("\n  pin:\n")[1];
  const script = stepScript(pin, "Leave the pull request alone while it is in the merge queue");
  const summary = join(scratchDir("ouro-docs-pin-"), "summary.md");
  const answer = JSON.stringify({ data: { repository: { pullRequests: { totalCount, nodes } } } });
  const gh = `gh() { case "$*" in "api graphql"*) echo "$ANSWER"; return "$STATUS" ;; *) return 1 ;; esac; }\ngit() { [ "$1" = ls-remote ] && echo "$HEADS"; }`;
  const result = runStep(`${gh}\nexport -f gh\n${script}`, { BRANCH: docsPinBranch, GITHUB_REPOSITORY: docsPinRepo, GITHUB_STEP_SUMMARY: summary, EXPECTED: expected, EXPECTED_HEAD: head, HEADS: heads, ANSWER: answer, STATUS: failed ? "1" : "0" });
  return { ...result, summary };
}

test("Docs pin leaves the pull request alone, rather than fail, when it is in the merge queue (#2344)", () => {
  const pin = workflow("docs-pin.yml").split("\n  pin:\n")[1];
  const queued = pinQueue([{ ...docsPinPr, isInMergeQueue: true }]);
  assert.equal(queued.status, 0, queued.calls);
  assert.equal(queued.output.queued, "true");
  assert.match(readFileSync(queued.summary, "utf8"), /#7 is in the merge queue/);
  for (const nodes of [[], [docsPinPr]]) {
    const result = pinQueue(nodes);
    assert.equal(result.status, 0, result.calls);
    assert.equal(result.output.queued, "false");
  }
  assert.notEqual(pinQueue([], { failed: true }).output.queued, "false");
  assert.notEqual(pinQueue([], { heads: `abc refs/heads/${docsPinBranch}` }).output.queued, "false");
  assert.notEqual(pinQueue([docsPinPr], { expected: "" }).output.queued, "false");
  // A merged pin's branch goes on only while it still holds the head the run found, with no pull request open.
  const mergedHead = "c".repeat(40);
  const stayed = pinQueue([], { head: mergedHead, heads: `${mergedHead}\trefs/heads/${docsPinBranch}` });
  assert.deepEqual([stayed.output.queued, stayed.output.head, stayed.output.number], ["false", mergedHead, undefined]);
  assert.notEqual(pinQueue([], { head: mergedHead, heads: `${"b".repeat(40)}\trefs/heads/${docsPinBranch}` }).output.queued, "false");
  assert.notEqual(pinQueue([], { head: mergedHead }).output.queued, "false");
  assert.notEqual(pinQueue([docsPinPr], { expected: "", head: mergedHead }).output.queued, "false");
  assert.notEqual(pinQueue([{ ...docsPinPr, headRefOid: "b".repeat(40) }]).output.queued, "false");
  assert.notEqual(pinQueue([], { expected: "7" }).output.queued, "false");
  assert.notEqual(pinQueue([docsPinPr], { expected: "8" }).output.queued, "false");
  assert.equal(pinQueue([docsPinPr], { expected: "7" }).output.queued, "false");
  assert.notEqual(pinQueue([{ ...docsPinPr, isInMergeQueue: null }]).output.queued, "false");
  assert.equal(pin.split("steps.queued.outputs.queued == 'false'").length - 1, 4, "push, PR, CI and cleanup require a positive queue read");
  assert.match(pin, /isInMergeQueue/, "asks GitHub whether the pull request is in its merge queue, not GitHub's generic mergeable state");
});

test("Docs pin cleans up a current pin only for one unqueued maintainer pull request and its observed head", () => {
  const pin = workflow("docs-pin.yml").split("\n  pin:\n")[1];
  const latest = `gh() { case "$*" in "api graphql"*) echo '${pinReply()}' ;; *) echo v1.3.56 ;; esac; }\ngit() { :; }`;
  const current = runStep(`${latest}\n${stepScript(pin, "Point the docs at the release")}`, { TAG: "v1.3.56", BRANCH: docsPinBranch, GITHUB_REPOSITORY: docsPinRepo });
  assert.equal(current.output.result, "current");
  const name = "Close the docs pull request, since main already names the release";
  const cleanup = stepScript(pin, name);
  const condition = pin.split("\n      - ").find((block) => block.includes(`name: ${name}\n`)).split("\n")[0];
  assert.match(pin, /if: steps\.pin\.outputs\.result == 'current' \|\| .*\n +id: queued/);
  assert.match(pin, /NUMBER: \$\{\{ steps\.queued\.outputs\.number \}\}\n +HEAD_SHA: \$\{\{ steps\.queued\.outputs\.head \}\}/);
  let ended;
  const run = (result, env = {}) => {
    const steps = { pin: { outputs: current.output }, queued: { outputs: { number: "", queued: "", ...result.output } } };
    if (result.status !== 0 || !runInNewContext(condition.slice(4), { steps })) return "";
    const gh = `gh() {
      echo "gh $*" >&2
      case "$*" in
        "pr close "*) return "$CLOSE_STATUS" ;;
        "pr list "*) echo "$OPEN"; return "$LIST_STATUS" ;;
        *) return 1 ;;
      esac
    }\nexec 3>&2\ngit() { echo "git $*" >&3; echo "$GIT_MESSAGE" >&2; return "$GIT_STATUS"; }\nbash() { case "$1" in *pin-has-other-work*) return 1 ;; esac; }`;
    ended = runStep(`${gh}\n${cleanup}`, { BRANCH: docsPinBranch, TAG: "v1.3.56", NUMBER: result.output.number, HEAD_SHA: result.output.head, CLOSE_STATUS: "0", OPEN: "0", LIST_STATUS: "0", GIT_STATUS: "0", GIT_MESSAGE: "", ...env });
    return ended.calls;
  };
  for (const other of [{ author: { login: "ouro-current" } }, { author: null }, { headRepository: { nameWithOwner: "fork/ouro-ui" } }, { baseRefName: "other" }, { headRefName: oldPinBranch }, { headRefOid: "" }, { headRefOid: "b".repeat(40) }, { isInMergeQueue: true }, { isInMergeQueue: null }]) {
    assert.doesNotMatch(run(pinQueue([{ ...docsPinPr, ...other }])), /pr close|git push/, JSON.stringify(other));
  }
  for (const result of [pinQueue([]), pinQueue([docsPinPr, { ...docsPinPr, number: 8 }]), pinQueue([docsPinPr], { totalCount: 2 }), pinQueue([docsPinPr], { failed: true })]) {
    assert.doesNotMatch(run(result), /pr close|git push/);
  }
  const owned = pinQueue([docsPinPr]);
  for (const env of [{ CLOSE_STATUS: "1" }, { LIST_STATUS: "1" }, { OPEN: "1" }]) assert.doesNotMatch(run(owned, env), /git push/);
  const calls = run(owned);
  assert.match(calls, /gh pr close 7 --comment .*v1\.3\.56/);
  assert.ok(calls.includes(`--force-with-lease=refs/heads/${docsPinBranch}:${docsPinPr.headRefOid}`), calls);
  assert.ok(calls.includes(`:refs/heads/${docsPinBranch}`), calls);
  // A branch that moved after the look is kept, and the job stays green (#7521); any other refusal still fails it.
  run(owned, { GIT_STATUS: "1", GIT_MESSAGE: ` ! [rejected] (delete) -> ${docsPinBranch} (stale info)` });
  assert.equal(ended.status, 0, ended.calls);
  assert.match(ended.stdout, /::notice::Keeping \S+ it moved before it could be deleted/);
  run(owned, { GIT_STATUS: "1", GIT_MESSAGE: "remote: error: GH006: Protected branch update failed." });
  assert.notEqual(ended.status, 0, ended.calls);
});

test("Core pin leaves the pull request alone, rather than fail, when it is in the merge queue (#2344)", () => {
  const pin = workflow("core-pin.yml").split("\n  pin:\n")[1];
  const script = stepScript(pin, "Leave the pull request alone while it is in the merge queue");
  const env = { BRANCH: "docs/point-at-core", GITHUB_REPOSITORY: "ourostack/ouro-ui" };
  const fns = (o) => `gh() { case "$*" in "pr list"*) echo ${o.number ?? ""} ;; "api graphql"*) echo ${o.queued ?? "false"} ;; esac; }\n`;
  const dir = scratchDir("ouro-core-pin-");
  const summary = join(dir, "summary.md");
  const queued = runStep(fns({ number: 7, queued: "true" }) + script, { ...env, GITHUB_STEP_SUMMARY: summary });
  assert.equal(queued.output.queued, "true", queued.calls);
  assert.match(readFileSync(summary, "utf8"), /#7 is in the merge queue/);
  for (const o of [{}, { number: 7, queued: "false" }]) {
    assert.notEqual(runStep(fns(o) + script, { ...env, GITHUB_STEP_SUMMARY: join(dir, "other.md") }).output.queued, "true", JSON.stringify(o));
  }
  assert.equal(pin.split("steps.queued.outputs.queued != 'true'").length - 1, 3, "the push, the pull request and its CI start all wait on the queue check");
});

test("The pin workflows skip the rest when a push is refused for the merge queue or a stale lease, and fail on other errors", () => {
  const dir = scratchDir("ouro-push-pin-");
  const bin = join(dir, "bin");
  mkdirSync(bin);
  writeFileSync(join(bin, "git"), `#!/usr/bin/env bash\necho "$GIT_MESSAGE" >&2\nexit "\${GIT_STATUS:-0}"\n`);
  chmodSync(join(bin, "git"), 0o755);
  const run = (env) => {
    const output = join(dir, "output.txt");
    writeFileSync(output, "");
    const result = spawnSync("bash", [join(root, "scripts/push-pin-branch.sh"), docsPinBranch, "a".repeat(40)], { encoding: "utf8", env: sandboxEnv({ GITHUB_OUTPUT: output, ...env }, [bin]) });
    return { status: result.status, output: readFileSync(output, "utf8"), stdout: result.stdout };
  };
  assert.deepEqual(run({}), { status: 0, output: "", stdout: "" });
  const queued = run({ GIT_STATUS: "1", GIT_MESSAGE: "remote: error: GH006: Protected branch update failed.\nremote:   are queued for merging cannot be updated. To modify this branch, dequeue the" });
  assert.equal(queued.status, 0);
  assert.equal(queued.output, "queued=true\n");
  const moved = run({ GIT_STATUS: "1", GIT_MESSAGE: ` ! [rejected] ${docsPinBranch} -> ${docsPinBranch} (stale info)\nerror: failed to push some refs` });
  assert.equal(moved.status, 0);
  assert.equal(moved.output, "moved=true\n");
  assert.match(moved.stdout, /::notice::\S+ moved before the push; the next run will pin again/);
  for (const message of ["remote: error: GH006: Protected branch update failed.\nremote: Cannot force-push to this branch", "fatal: stale information from server"]) {
    const failed = run({ GIT_STATUS: "1", GIT_MESSAGE: message });
    assert.equal(failed.status, 1);
    assert.equal(failed.output, "");
  }
  for (const name of ["docs-pin", "core-pin", "kit-pin"]) {
    const text = workflow(`${name}.yml`);
    assert.match(text, /bash scripts\/push-pin-branch\.sh "\$BRANCH"/, `${name} pushes through the script`);
    const forced = text.match(/git push [^\n]*--force[^\n]*/g) ?? [];
    assert.deepEqual(forced, name === "docs-pin" ? ['git push -q --force-with-lease="refs/heads/$BRANCH:$SHA" origin "$PREVIOUS:refs/heads/$BRANCH"; then', 'git push -q --force-with-lease="refs/heads/$BRANCH:$HEAD_SHA" origin ":refs/heads/$BRANCH" 2>&1); then'] : name === "kit-pin" ? ['git push -q --force-with-lease="refs/heads/$BRANCH:$head" origin ":refs/heads/$BRANCH"'] : [], `${name} permits only the head-checked pushes: taking back one whose pull request never opened, and cleanup`);
    assert.match(text, /steps\.push\.outputs\.queued != 'true'/, `${name} skips its later steps when the push was refused for the queue`);
    assert.equal((text.match(/steps\.push\.outputs\.moved != 'true'/g) ?? []).length, 2, `${name} skips its pull request and CI steps when the branch moved`);
  }
});

test("Docs pin cannot overwrite a branch that appeared or moved after the ownership check", () => {
  const push = stepBlock(workflow("docs-pin.yml"), "Commit the docs and push their branch");
  assert.match(push, /HEAD_SHA: \$\{\{ steps\.queued\.outputs\.head \}\}/);
  assert.match(push, /bash scripts\/push-pin-branch\.sh "\$BRANCH" "\$HEAD_SHA"/);
  const dir = scratchDir("ouro-pin-lease-");
  const env = sandboxEnv({ GIT_AUTHOR_NAME: "Test", GIT_AUTHOR_EMAIL: "test@example.com", GIT_COMMITTER_NAME: "Test", GIT_COMMITTER_EMAIL: "test@example.com" });
  const git = (...args) => execFileSync("git", args, { cwd: dir, env, encoding: "utf8" }).trim();
  git("init", "-q", "-b", docsPinBranch);
  git("init", "-q", "--bare", "remote.git");
  git("remote", "add", "origin", pathToFileURL(join(dir, "remote.git")).href);
  const send = (expected) => spawnSync("bash", [join(root, "scripts/push-pin-branch.sh"), docsPinBranch, expected], { cwd: dir, env, encoding: "utf8" });
  const head = () => git("ls-remote", "origin", `refs/heads/${docsPinBranch}`).split("\t")[0];
  git("commit", "-q", "--allow-empty", "-m", "first");
  assert.equal(send("").status, 0);
  const first = head();
  git("commit", "-q", "--allow-empty", "-m", "next");
  const appeared = send("");
  assert.equal(appeared.status, 0);
  assert.match(appeared.stdout, /::notice::\S+ exists, though this run could not read it/);
  assert.equal(head(), first);
  assert.equal(send(first).status, 0);
  const next = head();
  git("commit", "-q", "--allow-empty", "-m", "late");
  const moved = send(first);
  assert.equal(moved.status, 0);
  assert.match(moved.stdout, /::notice::\S+ moved before the push/);
  assert.equal(head(), next);
});

test("Docs pin stops before the next edit or merge when the same head enters the queue", () => {
  const pin = workflow("docs-pin.yml").split("\n  pin:\n")[1];
  const script = stepScript(pin, "Open or update the pull request, and turn auto-merge on");
  const ready = pinQueue([docsPinPr]);
  assert.equal(ready.output.queued, "false");
  for (const [when, edits, merges] of [["before edit", 0, 0], ["edit retry", 1, 0], ["before merge", 1, 0], ["merge retry", 1, 1]]) {
    const dir = scratchDir("ouro-queue-arrival-");
    const gh = `gh() {
      echo "gh $*" >&2
      case "$*" in
        "pr list"*) echo 7 ;;
        "api graphql"*)
          if [ "$WHEN" = "before edit" ] || [ -e "$DIR/queued" ]; then echo '${pinReply({ isInMergeQueue: true })}'; else echo '${pinReply()}'; fi ;;
        "pr edit"*) [ "$WHEN" = "merge retry" ] || touch "$DIR/queued"; [ "$WHEN" != "edit retry" ] ;;
        "pr merge"*) touch "$DIR/queued"; return 1 ;;
        "pr view"*autoMergeRequest*) echo off ;;
      esac
    }`;
    const result = runStep(`${gh}\nexport -f gh\n${script}`, { DIR: dir, WHEN: when, GITHUB_REPOSITORY: docsPinRepo, GITHUB_STEP_SUMMARY: join(dir, "summary"), BRANCH: docsPinBranch, TAG: "v1.3.56", SHA: ready.output.head, EXPECTED: ready.output.number, PR_RETRY_SECONDS: "0", MERGE_RETRY_SECONDS: "0" });
    assert.equal((result.calls.match(/^gh pr edit /gm) ?? []).length, edits, when);
    assert.equal((result.calls.match(/^gh pr merge /gm) ?? []).length, merges, when);
    assert.equal(result.status, 0, result.calls);
    assert.match(result.stdout, /in the merge queue/);
    assert.equal(result.output.number, undefined, "no CI start on a held pin");
  }
});

test("Docs pin reuses an equal tag but never edits or arms a newer pin with the older tag", () => {
  const pin = workflow("docs-pin.yml").split("\n  pin:\n")[1];
  const push = stepScript(pin, "Commit the docs and push their branch");
  const bin = scratchDir("ouro-pin-version-");
  writeFileSync(join(bin, "git"), `#!/usr/bin/env bash
case "$1" in
  show) printf '{"ouro":{"latestRelease":"%s"}}\\n' "$PIN" ;;
  rev-parse) if [ "$2" = FETCH_HEAD ]; then echo "\${FETCHED:-$HEAD_SHA}"; else echo "$NEW_SHA"; fi ;;
  switch|add|commit|fetch) ;;
  *) exit 1 ;;
esac\n`, { mode: 0o755 });
  const run = (version, number = "7", rebuild = "1", extra = {}) => runStep(`bash() { echo "bash $*" >&2; case "$1" in *pin-needs-rebuild*) return ${rebuild} ;; *pin-has-other-work*) return 1 ;; esac; }\nnode() { command node "$@"; }\n${push}`, { BRANCH: docsPinBranch, NUMBER: number, TAG: "v1.3.99", HEAD_SHA: docsPinPr.headRefOid, NEW_SHA: "b".repeat(40), PIN: version, ...extra }, { bins: [bin] });
  const newer = run("v1.3.100");
  assert.equal(newer.status, 0, newer.calls);
  assert.doesNotMatch(newer.calls, /push-pin-branch/);
  assert.equal(newer.output.sha, undefined);
  const equal = run("v1.3.99");
  assert.equal(equal.output.sha, docsPinPr.headRefOid);
  assert.doesNotMatch(equal.calls, /push-pin-branch/);
  const conflicting = run("v1.3.99", "7", "0");
  assert.ok(conflicting.calls.includes(`push-pin-branch.sh ${docsPinBranch} ${docsPinPr.headRefOid}`), "a pull request that conflicts with main is rebuilt, though it names this release (#7212)");
  assert.equal(conflicting.output.sha, "b".repeat(40));
  assert.doesNotMatch(run("v1.3.100", "7", "0").calls, /push-pin-branch/, "a newer pin is never pushed over with an older one");
  const moved = run("v1.3.98", "7", "1", { FETCHED: "c".repeat(40) });
  assert.equal(moved.status, 0, "a branch that moved since the queue check leaves main green (#7521)");
  assert.deepEqual(moved.output, { moved: "true" });
  assert.match(moved.stdout, /::notice::\S+ moved before the push/);
  assert.doesNotMatch(moved.calls, /push-pin-branch/);
  assert.match(stepBlock(pin, "Commit the docs and push their branch"), /GH_TOKEN: \$\{\{ github\.token \}\}/, "the step can ask GitHub about the pull request");
  const merged = run("v1.3.99", "");
  assert.ok(merged.calls.includes(`push-pin-branch.sh ${docsPinBranch} ${docsPinPr.headRefOid}`), "a merged pin's branch is built on, even when it names this release");
  assert.equal(merged.output.sha, "b".repeat(40));
  const dropped = run("v1.3.99", "7", "3");
  assert.equal(dropped.output.sha, undefined, "a pin the queue dropped is neither pushed nor queued again until main moves (#7330)");
  assert.doesNotMatch(dropped.calls, /push-pin-branch/);
  const older = run("v1.3.98");
  assert.match(older.calls, /push-pin-branch/);
  assert.equal(older.output.sha, "b".repeat(40));
  const invalid = run("not-a-tag");
  assert.notEqual(invalid.status, 0);
  assert.doesNotMatch(invalid.calls, /push-pin-branch/);
  assert.equal(invalid.output.sha, undefined);
  const steps = { pin: { outputs: { result: "changed" } }, opener: { outputs: { ready: "true" } }, same: { outputs: {} }, queued: { outputs: { queued: "false" } }, pr: { outputs: {} } };
  const eligible = (name, output) => runInNewContext(stepBlock(pin, name).split("\n")[0].split("if: ")[1], { steps: { ...steps, push: { outputs: { sha: "", ...output } } } });
  const open = "Open or update the pull request, and turn auto-merge on";
  assert.equal(eligible(open, newer.output), false);
  assert.equal(eligible(open, equal.output), true);
  assert.equal(eligible(open, older.output), true);
  const ci = "Start the pull request's CI, and fail when it has not started";
  steps.pr.outputs.number = "";
  assert.equal(eligible(ci, equal.output), false);
  steps.pr.outputs.number = "7";
  assert.equal(eligible(ci, newer.output), false);
  assert.equal(eligible(ci, equal.output), true);
});

test("Docs pin reuses its open pull request and turns auto-merge on for it", () => {
  const pin = workflow("docs-pin.yml").split("\n  pin:\n")[1];
  const script = stepScript(pin, "Open or update the pull request, and turn auto-merge on");
  const dir = scratchDir("ouro-docs-pin-");
  const gh = `gh() {
  printf 'gh %s [%s]\\n' "$*" "$GH_TOKEN" >> "$LOG"
  case "$*" in
    "pr list"*) echo 7 ;;
    "api graphql"*) echo '${pinReply()}' ;;
  esac
}`;
  const result = runStep(`${gh}\nGH_TOKEN=person\n${script}`, { TAG: "v1.3.56", BRANCH: docsPinBranch, GITHUB_REPOSITORY: "ourostack/ouro-ui", LOG: join(dir, "gh.log"), GITHUB_STEP_SUMMARY: join(dir, "summary.md"), SHA: docsPinPr.headRefOid });
  assert.equal(result.status, 0, result.stdout + result.calls);
  const calls = readFileSync(join(dir, "gh.log"), "utf8");
  assert.match(calls, /^gh pr edit 7 --title Point the docs at a release /m);
  assert.doesNotMatch(calls, /gh pr create/);
  assert.ok(calls.includes(`gh pr merge 7 --auto --merge --subject  --body  --match-head-commit ${docsPinPr.headRefOid} [person]`), calls);
  assert.match(readFileSync(join(dir, "summary.md"), "utf8"), /Auto-merge is on for #7/);
});

test("Docs pin fails, and names the pull request, when GitHub will not turn auto-merge on", () => {
  const pin = workflow("docs-pin.yml").split("\n  pin:\n")[1];
  const script = stepScript(pin, "Open or update the pull request, and turn auto-merge on");
  const dir = scratchDir("ouro-docs-pin-");
  const gh = `gh() {
  printf 'gh %s\\n' "$*" >> "$LOG"
  case "$*" in
    "pr list"*) echo 7 ;;
    "api graphql"*) echo '${pinReply()}' ;;
    "pr merge"*) return 1 ;;
    "pr view"*) echo OPEN ;;
  esac
}`;
  const result = runStep(`${gh}\nexport -f gh\n${script}`, { TAG: "v1.3.56", BRANCH: docsPinBranch, GITHUB_REPOSITORY: "ourostack/ouro-ui", LOG: join(dir, "gh.log"), GITHUB_STEP_SUMMARY: join(dir, "summary.md"), MERGE_RETRY_SECONDS: "0", SHA: docsPinPr.headRefOid });
  assert.equal(result.status, 1, result.stdout + result.calls);
  assert.match(result.stdout, /::error::Could not turn auto-merge on for #7 after 5 tries\./);
  assert.equal((readFileSync(join(dir, "gh.log"), "utf8").match(/^gh pr merge /gm) ?? []).length, 5);
});

test("Main green posts its status after each CI run on main, when a pull request into main changes, and by hand, with the pull request's number passed through env", () => {
  const text = workflow("main-green.yml");
  assert.match(text, /^on:\n {2}workflow_run:\n {4}workflows: \[CI\]\n {4}types: \[completed\]\n {4}branches: \[main\]\n {2}pull_request:\n {4}branches: \[main\]\n {4}types: \[opened, synchronize, reopened, labeled, unlabeled\]\n {2}workflow_dispatch:\npermissions:/m);
  assert.match(text, /^permissions:\n {2}contents: read\n {2}pull-requests: read\n {2}actions: read\n {2}statuses: write\n {2}issues: write.*\nconcurrency:/m);
  assert.match(text, /^ {10}PR_NUMBER: \$\{\{ github\.event\.pull_request\.number \}\}$/m);
  const statusRunStep = text.slice(text.indexOf("        run: |"), text.indexOf("\n  report-signatures:"));
  assert.doesNotMatch(statusRunStep, /\$\{\{/, "the run step names no expression: the number comes from PR_NUMBER");
  assert.match(text, /node scripts\/main-green\.mjs --pr "\$PR_NUMBER"/);
});

test("Main green is not a required check yet: the workflow lands, and posts its status, before the main ruleset asks for it", () => {
  assert.ok(!requiredChecks.includes("main green"));
});

test("Main green's report-signatures job logs the candidate main-red-signatures verdict only on a workflow_run or a hand dispatch, report-only", () => {
  const text = workflow("main-green.yml");
  assert.match(text, /report-signatures:\n {4}name: Log the candidate main-red-signatures verdict\n {4}if: \$\{\{ github\.event_name == 'workflow_run' \|\| github\.event_name == 'workflow_dispatch' \}\}/);
  assert.match(text, /continue-on-error: true\n {8}env:\n {10}GH_TOKEN: \$\{\{ github\.token \}\}\n {8}run: node scripts\/main-red-signatures\.mjs report/);
});

test("Main green's report-cascade-retrigger job logs the candidate cascade re-trigger plan only on a workflow_run or a hand dispatch, report-only", () => {
  const text = workflow("main-green.yml");
  assert.match(text, /report-cascade-retrigger:\n {4}name: Log the candidate cascade re-trigger plan\n {4}if: \$\{\{ github\.event_name == 'workflow_run' \|\| github\.event_name == 'workflow_dispatch' \}\}/);
  assert.match(text, /continue-on-error: true\n {8}env:\n {10}GH_TOKEN: \$\{\{ github\.token \}\}\n {8}run: node scripts\/cascade-retrigger\.mjs report/);
});

test("Main green's report-ceiling-fix-exempt job logs the candidate ceiling-fix-exempt verdict only on a workflow_run or a hand dispatch, report-only", () => {
  const text = workflow("main-green.yml");
  assert.match(text, /report-ceiling-fix-exempt:\n {4}name: Log the candidate ceiling-fix-exempt verdict\n {4}if: \$\{\{ github\.event_name == 'workflow_run' \|\| github\.event_name == 'workflow_dispatch' \}\}/);
  assert.match(text, /continue-on-error: true\n {8}env:\n {10}GH_TOKEN: \$\{\{ github\.token \}\}\n {8}run: node scripts\/ceiling-fix-exempt\.mjs report/);
});

test("Main green's report-fail-fast-fresh-main job logs the candidate fail-fast-fresh-main verdict only on a workflow_run or a hand dispatch, report-only", () => {
  const text = workflow("main-green.yml");
  assert.match(text, /report-fail-fast-fresh-main:\n {4}name: Log the candidate fail-fast-fresh-main verdict\n {4}if: \$\{\{ github\.event_name == 'workflow_run' \|\| github\.event_name == 'workflow_dispatch' \}\}/);
  assert.match(text, /continue-on-error: true\n {8}env:\n {10}GH_TOKEN: \$\{\{ github\.token \}\}\n {8}run: node scripts\/fail-fast-fresh-main\.mjs report/);
});

test("Docs pin's stale job reads the tags and whether the pin pull request is open, on each push to main, with pull-requests: read on that job only", () => {
  const text = workflow("docs-pin.yml");
  const blockOf = (job) => text.split(`\n  ${job}:\n`)[1].split(/\n(?= {2}[\w-]+:\n)/)[0];
  const stale = blockOf("stale");
  assert.ok(stale.includes(`\n      BRANCH: ${docsPinBranch}\n`));
  assert.match(stale, /^ {4}if: github\.event_name == 'push'$/m);
  assert.deepEqual(permissionsOf(stale), { contents: "read", "pull-requests": "read" });
  assert.deepEqual(permissionsOf(blockOf("pin")), { actions: "write", contents: "write", "pull-requests": "write", issues: "write" });
  assert.match(stale, /^ {4}outputs:\n {6}stale: \$\{\{ steps\.check\.outputs\.stale \}\}\n {6}refresh: \$\{\{ steps\.refresh\.outputs\.refresh \}\}\n {6}tag: \$\{\{ steps\.check\.outputs\.tag \}\}$/m);
  assert.match(stale, /tag=\$\(node scripts\/latest-release\.mjs\)\n/);
  assert.match(stale, /if node scripts\/latest-release\.mjs check; then\n\s+echo "stale=false"/);
  assert.match(stale, /gh pr list --head "\$BRANCH" --base main --state open --json number/);
  assert.match(stale, /echo "refresh=true" >> "\$GITHUB_OUTPUT"/);
});

test("Docs pin's stale job points a refresh at the open pull request's own tag, since main's package.json still names the old release", () => {
  const stale = workflow("docs-pin.yml").split("\n  stale:\n")[1].split(/\n(?= {2}[\w-]+:\n)/)[0];
  const refresh = stepScript(stale, "Is the pin pull request open, and which release does it point at?");
  const check = stepScript(stale, "Compare the docs' tags with the release to point them at");
  const dir = scratchDir("ouro-refresh-tag-");
  const gh = `gh() {
  case "$*" in
    "pr list --head ${docsPinBranch} --base main --state open --json number"*)
      if [ -n "$FAIL_LISTS" ] && [ "$(cat "$FAIL_LISTS")" -gt 0 ]; then echo $(($(cat "$FAIL_LISTS") - 1)) > "$FAIL_LISTS"; echo "HTTP 504" >&2; return 1; fi
      if [ -n "$PR_NUMBER" ]; then echo "$PR_NUMBER"; fi ;;
    "api repos/o/r/contents/package.json?ref=${docsPinBranch} --jq .content") printf '%s' "$CONTENT" ;;
    "api repos/o/r/releases/latest --jq .tag_name") echo v0.0.1 ;;
    *) echo "unexpected gh $*" >&2; return 1 ;;
  esac
}`;
  let made = 0;
  const step = (script, env) => {
    const output = join(dir, `output-${(made += 1)}.txt`);
    writeFileSync(output, "");
    const result = spawnSync("bash", ["-e", "-o", "pipefail", "-c", `${gh}\n${script}`], {
      cwd: root,
      encoding: "utf8",
      env: sandboxEnv({ GITHUB_REPOSITORY: "o/r", BRANCH: docsPinBranch, GITHUB_OUTPUT: output, ...env }),
    });
    const outputs = Object.fromEntries(readFileSync(output, "utf8").trim().split("\n").filter(Boolean).map((line) => line.split(/=(.*)/).slice(0, 2)));
    return { status: result.status, stdout: result.stdout, stderr: result.stderr, outputs };
  };
  const pinned = Buffer.from(JSON.stringify({ ouro: { latestRelease: "v9.9.9" } })).toString("base64");
  // An open pull request: the refresh reads its tag, and the check takes it over main's, even when main's docs are stale.
  const open = step(refresh, { PR_NUMBER: "7", CONTENT: pinned });
  assert.equal(open.status, 0, open.stderr);
  assert.deepEqual(open.outputs, { refresh: "true", tag: "v9.9.9" });
  const refreshed = step(check, { REFRESH: "true", PR_TAG: "v9.9.9" });
  assert.equal(refreshed.status, 0, refreshed.stderr);
  assert.equal(refreshed.outputs.tag, "v9.9.9");
  // A list GitHub answers with a 504 is tried again, so a stale pin pull request is still found; one that never answers fails the job.
  const failing = join(dir, "fail-lists.txt");
  writeFileSync(failing, "2");
  const retried = step(refresh, { PR_NUMBER: "7", CONTENT: pinned, FAIL_LISTS: failing, LIST_RETRY_SECONDS: "0" });
  assert.equal(retried.status, 0, retried.stderr);
  assert.deepEqual(retried.outputs, { refresh: "true", tag: "v9.9.9" });
  writeFileSync(failing, "9");
  const gaveUp = step(refresh, { PR_NUMBER: "7", CONTENT: pinned, FAIL_LISTS: failing, LIST_RETRY_SECONDS: "0" });
  assert.notEqual(gaveUp.status, 0);
  assert.match(gaveUp.stdout, /::error::Could not list the pin pull request\./);
  // No open pull request: main's ouro.latestRelease is the release, as before.
  const none = step(refresh, { PR_NUMBER: "", CONTENT: pinned });
  assert.deepEqual(none.outputs, { refresh: "false" });
  const mainTag = execFileSync("node", ["scripts/latest-release.mjs"], { cwd: root, encoding: "utf8" }).trim();
  assert.equal(step(check, { REFRESH: "false", PR_TAG: "" }).outputs.tag, mainTag);
  // A pull request whose ouro.latestRelease is not a release tag stops the job rather than falling back to main's.
  const malformed = step(refresh, { PR_NUMBER: "7", CONTENT: Buffer.from('{"ouro":{"latestRelease":"main"}}').toString("base64") });
  assert.notEqual(malformed.status, 0);
  assert.match(malformed.stdout, /::error::The pin pull request's ouro\.latestRelease is not a release tag: 'main'\./);
});

test("Docs pin's pin job runs when dispatched, when main's docs name another tag, or when the pin pull request is open to refresh, and otherwise not", () => {
  const pin = workflow("docs-pin.yml").split("\n  pin:\n")[1];
  assert.match(pin, /^ {4}needs: \[stale\]$/m);
  assert.match(pin, /^ {6}TAG: \$\{\{ inputs\.tag \|\| needs\.stale\.outputs\.tag \}\}$/m);
  const condition = pin.match(/^ {4}if: \$\{\{ (.+) \}\}$/m)[1];
  const runs = (event, outputs = {}) => evaluate(`\${{ ${condition} }}`, { github: { event_name: event }, needs: { stale: { outputs } }, cancelled: () => false });
  // A dispatch runs it whatever the stale job said, and the stale job is skipped on a dispatch.
  assert.equal(runs("workflow_dispatch", {}), true);
  assert.equal(runs("workflow_dispatch", { stale: "false", refresh: "false" }), true);
  assert.equal(runs("push", { stale: "true", refresh: "false" }), true);
  assert.equal(runs("push", { stale: "false", refresh: "true" }), true);
  assert.equal(runs("push", { stale: "true", refresh: "true" }), true);
  assert.equal(runs("push", { stale: "false", refresh: "false" }), false);
  // A stale job that failed sets no output, so the pin job does not run.
  assert.equal(runs("push", {}), false);
});

test("Release starts Docs pin once it has tagged, and no job waits for it", () => {
  const jobs = releaseJobs();
  assert.match(jobs["docs-pin"], /^ {4}needs: \[release, proven\]$/m);
  assert.match(jobs["docs-pin"], /if: \$\{\{ !cancelled\(\) && \(needs\.release\.outputs\.published == 'true' \|\| needs\.proven\.outputs\.published == 'true'\) \}\}/);
  assert.match(jobs["docs-pin"], /gh workflow run docs-pin\.yml --ref main -f tag="\$TAG"/);
  assert.ok(jobs["docs-pin"].indexOf("gh workflow run released.yml --ref main -f tag=\"$TAG\"") < jobs["docs-pin"].indexOf("gh workflow run docs-pin.yml"), "Released, the signal that a release is out, starts first");
  const released = workflow("released.yml");
  assert.match(released, /^on:\n {2}workflow_dispatch:\n {4}inputs:\n {6}tag:\n/m, "only Release starts it");
  assert.match(released, /^permissions:\n {2}contents: read$/m);
  assert.doesNotMatch(released, /actions\/checkout|secrets\./, "it runs no code and holds no secret");
  for (const id of ["pages", "finish"]) assert.doesNotMatch(jobs[id], /docs-pin/, id);
});

test("Release starts the list of fixes to try, which waits for no event GITHUB_TOKEN can't send", () => {
  assert.match(releaseJobs()["docs-pin"], /gh workflow run see-it-working\.yml --ref main/);
  assert.doesNotMatch(workflow("see-it-working.yml"), /^ {2}(release|workflow_run):/m);
});

test("Ouro Current merge starts beside each Ouro Current run, and never makes one wait", () => {
  const landing = workflow("ouro-current-merge.yml");
  assert.match(landing, /^ {2}workflow_run:\n {4}workflows: \[Ouro Current\]\n {4}types: \[requested\]$/m, "at the start, so an update lands as soon as its checks pass");
  assert.match(landing, /^concurrency:\n {2}group: ouro-current-merge\n {2}cancel-in-progress: false$/m, "its own group: Ouro Current's runs go one at a time");
  assert.match(landing, /ref: main\n/, "it holds the app's key, so it runs main's code only");
  assert.match(workflow("ouro-current.yml"), /^name: Ouro Current$/m);
});

test("Release starts Ouro Current once it has tagged, since a release its own token publishes starts no workflow", () => {
  // GITHUB_TOKEN's release event starts no other workflow, so ouro-current.yml's own release trigger never fired;
  // workflow_dispatch is the one event that token may start (https://docs.github.com/en/actions/security-for-github-actions/security-guides/automatic-token-authentication#using-the-github_token-in-a-workflow).
  const job = releaseJobs()["docs-pin"];
  assert.match(job, /gh workflow run ouro-current\.yml --ref main/);
  const current = workflow("ouro-current.yml");
  const on = current.split(/^on:\n/m)[1].split(/^\S/m)[0];
  assert.match(on, /^ {2}workflow_dispatch:\n {4}inputs:\n {6}repositories:\n {8}description: .+\n {8}required: false\n {8}type: string$/m, "a manual run can name repositories for an early update");
  assert.doesNotMatch(current, /OURO_CURRENT_EARLY|--early/, "repository names are read from the event file, never printed in the step's environment or command");
  assert.match(current, /^concurrency:\n {2}group: ouro-current\n {2}cancel-in-progress: false\n {2}queue: max(?: #.*)?$/m, "one run writes at a time, and a waiting run that names repositories is never dropped for a later one");
  assert.match(current, /if: always\(\) && !inputs\.repositories/, "named runs never publish a partial report");
  assert.match(on, /^ {2}schedule:$/m, "core and Apple releases happen elsewhere, so it still runs on a timer");
  assert.doesNotMatch(on, /^ {2}(release|repository_dispatch):/m, "no trigger that nothing sends");
});

test("install prep caches a base keyed on the runtime files, then adds the shipped tests over it", () => {
  const ciText = readFileSync(".github/workflows/ci.yml", "utf8");
  const prep = ciText.slice(ciText.indexOf("\n  install-prep:"), ciText.indexOf("\n  install-shard:"));
  const baseKey = prep.match(/key: install-base-[^\n]*/)[0];
  for (const left of ["!registry/**/*.test.tsx", "!registry/**/*.stories.tsx", "!registry/ouro/e2e/**"]) assert.ok(baseKey.includes(left), left);
  for (const out of ["'docs/**'", "'README.md'", "'UPGRADING.md'"]) assert.ok(!baseKey.includes(out), `the base does not read ${out}`);
  assert.ok(prep.includes("OURO_BASE_ONLY=1"));
  assert.ok(prep.includes("OURO_DELTA=1 OURO_PREPARE_ONLY=1 OURO_SKIP_CHECKS=1"));
  const script = readFileSync("scripts/install-test.sh", "utf8");
  assert.ok(script.includes("OURO_BASE_ONLY") && script.includes("OURO_DELTA"));
});

test("install prep refreshes a changed base stylesheet from a checked base before reusing the earlier app", () => {
  const block = ciJobs()["install-prep"];
  const key = block.match(/key: install-app-[^\n]*/)[0];
  assert.match(key, /hashFiles\('scripts\/install-delta\.mjs'\)/);
  const restore = block.split("restore-keys: |")[1].split("\n").filter((line) => line.trim().startsWith("install-app-"));
  assert.match(restore[0], /hashFiles\('scripts\/install-delta\.mjs'\)/);
  assert.doesNotMatch(restore[1], /hashFiles\('scripts\/install-delta\.mjs'\)/);
  const add = block.slice(block.indexOf("name: Add the shipped tests"), block.indexOf("name: Pack the app"));
  assert.match(add, /refresh-plan/);
  assert.match(add, /base\.tar\.zst/);
  assert.match(add, /OURO_BASE_ONLY=1 scripts\/install-test\.sh/);
  assert.match(add, /install-delta\.mjs refresh "\$refresh_registry\/r" "\$previous" "\$OURO_APP"/);
  assert.match(add, /OURO_DELTA=1 OURO_PREPARE_ONLY=1 OURO_SKIP_CHECKS=1 scripts\/install-test\.sh/);
  assert.match(add, /if \[ "\$status" -eq 75 \]; then/);
});

test("install prep reuses the earlier app only after a CSS-only base change has a fresh checked stylesheet", () => {
  for (const mismatch of [false, true]) {
    const dir = scratchDir("install-refresh-workflow-");
    const checkout = join(dir, "checkout");
    const app = join(dir, "app");
    const fresh = join(dir, "fresh");
    const oldItems = join(dir, "old-items");
    const items = join(dir, "items");
    const bin = join(dir, "bin");
    for (const folder of [join(checkout, "scripts"), join(app, "src"), fresh, oldItems, items, bin]) mkdirSync(folder, { recursive: true });
    for (const file of ["install-delta.mjs", "read-stdin.mjs"]) copyFileSync(join(root, "scripts", file), join(checkout, "scripts", file));
    const writeItems = (folder, color, content) => {
      for (const value of [
        { name: "ouro-tests", registryDependencies: ["/built/button-tests.json"] },
        { name: "button-tests", files: [{ path: "button.test.tsx", content }] },
        { name: "ouro-base", type: "registry:item", css: { ":root": { "--surface": color } } },
      ]) writeFileSync(join(folder, `${value.name}.json`), JSON.stringify(value));
    };
    writeItems(oldItems, "old", "old test");
    writeItems(items, "new", "new test");
    writeFileSync(join(app, ".ouro-added.json"), JSON.stringify(manifestOf(readItems(oldItems))));
    writeFileSync(join(app, "components.json"), JSON.stringify({ tailwind: { css: "src/index.css" }, aliases: { lib: "~/lib" } }));
    writeFileSync(join(app, "src/index.css"), "old surface; app rule");
    writeFileSync(join(app, "src/kept.ts"), "earlier app");
    writeFileSync(join(fresh, "components.json"), JSON.stringify({ tailwind: { css: "src/index.css" }, aliases: { lib: mismatch ? "@/lib" : "~/lib" } }));
    writeFileSync(join(fresh, "index.css"), "new surface; app rule");
    writeFileSync(join(checkout, "scripts/registry.mts"), `
      import { cpSync } from "node:fs";
      cpSync(process.env.ITEMS, process.env.RUNNER_TEMP + "/install-refresh/r", { recursive: true });
    `);
    const fakeInstall = join(checkout, "scripts/install-test.sh");
    writeFileSync(fakeInstall, `#!/usr/bin/env bash
set -euo pipefail
app="$2"
if [ -n "\${OURO_BASE_ONLY:-}" ]; then
  mkdir -p "$app/src"
  cp "$FRESH/components.json" "$app/components.json"
  cp "$FRESH/index.css" "$app/src/index.css"
  echo base >> "$CALLS"
elif [ -f "$app/.ouro-added.json" ]; then
  plan=$(node scripts/install-delta.mjs plan "$ITEMS" "$app/.ouro-added.json")
  case "$plan" in
    *'"mode":"full"'*) echo needs-base >> "$CALLS"; exit 75 ;;
    *) echo "incremental $plan" >> "$CALLS" ;;
  esac
else
  echo full-add >> "$CALLS"
fi
`);
    chmodSync(fakeInstall, 0o755);
    writeFileSync(join(bin, "npx"), "#!/usr/bin/env bash\nexit 0\n");
    chmodSync(join(bin, "npx"), 0o755);
    const calls = join(dir, "calls");
    const result = spawnSync("bash", ["-e", "-o", "pipefail", "-c", stepScript(ciJobs()["install-prep"], "Add the shipped tests")], {
      cwd: checkout,
      encoding: "utf8",
      env: sandboxEnv({ VARIANT: "shadcn", REF: "test", OURO_APP: app, RUNNER_TEMP: dir, ITEMS: items, FRESH: fresh, CALLS: calls }, [bin]),
    });
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.equal(readFileSync(join(app, "src/index.css"), "utf8"), "new surface; app rule");
    const actions = readFileSync(calls, "utf8");
    assert.match(actions, /^needs-base\nbase\n/m);
    if (mismatch) {
      assert.match(actions, /^full-add$/m);
      assert.equal(existsSync(join(app, "src/kept.ts")), false);
    } else {
      assert.match(actions, /^incremental .*"items":\["button-tests"\]/m);
      assert.equal(readFileSync(join(app, "src/kept.ts"), "utf8"), "earlier app");
    }
  }
});

test("install prep's restore key reads only the fixtures its variants build from, so a change to another fixture still restores the earlier app", () => {
  const block = ciJobs()["install-prep"];
  const key = block.match(/key: (install-app-[^\n]*)/)[1];
  const restore = block.split("restore-keys: |")[1].split("\n").filter((line) => line.trim().startsWith("install-app-")).map((line) => line.trim());
  assert.equal(restore.length, 4);
  for (const narrow of restore.slice(0, 2)) {
    assert.ok(restore[0].startsWith(narrow.slice(0, narrow.indexOf("}}-") + 3)), "the narrow restore keys share the key's leading narrow hash");
    assert.ok(narrow.includes("'test/install-fixture/**', 'test/install-fixture-tests/**'"), "they read the bare app and the shipped tests' setup");
    for (const other of ["install-fixture-next", "install-fixture-upgrade", "install-fixture-themes", "install-fixture*"]) assert.ok(!narrow.includes(other), `the narrow restore key does not read ${other}`);
  }
  assert.ok(key.startsWith(restore[1].slice(0, -1)), "the narrow restore key is a prefix of the key, so it is one of what main saves");
  assert.ok(restore.slice(2).every((line) => line.includes("'test/install-fixture*/**', 'scripts/install-test.sh'")), "the earlier, wider restore keys stay, so apps saved before still restore");
  assert.ok(key.includes("'test/install-fixture*/**'"), "the exact key still reads every fixture");
});

test("install prep runs on a push to main whose tree passed, so main saves the prepared app the merge queue restores", () => {
  const block = ciJobs()["install-prep"];
  assert.doesNotMatch(block.match(/^ {4}if: (.+)$/m)[1], /tested/);
  assert.match(block, /github\.ref == 'refs\/heads\/main' && github\.event_name != 'pull_request'/);
});

test("fresh-main starts with the run, waits on nothing but the plan, and runs on pull requests only", () => {
  const block = ciJobs()["fresh-main"];
  assert.match(block, /^ {4}needs: \[plan\]$/m);
  assert.match(block, /^ {4}if: \$\{\{ !cancelled\(\) && github\.event_name == 'pull_request' \}\}$/m);
});

test("Live sites looks at the listed sites daily and never crawls one", () => {
  const text = readFileSync(join(dir, "live-sites.yml"), "utf8");
  assert.match(text, /^on:\n {2}schedule:\n {4}- cron: "\d+ \d+ \* \* \*"\n {2}workflow_dispatch:\n\npermissions: \{\}$/m);
  assert.deepEqual(text.match(/live-sites\.mjs \w+ /g), ["live-sites.mjs look "]);
});

test("Live sites takes its Cloudflare token from the environment only main can use, and gives it to the look alone", () => {
  const text = readFileSync(join(dir, "live-sites.yml"), "utf8");
  assert.match(text, /^ {4}environment: live-sites$/m);
  assert.equal(text.match(/secrets\./g).length, 1);
  assert.match(text, /^ {10}CLOUDFLARE_ANALYTICS_TOKEN: \$\{\{ secrets\.CLOUDFLARE_ANALYTICS_TOKEN \}\}\n {8}run: \|\n[^]*?live-sites\.mjs look /m);
});

test("the check action finds a served app's pages, and keeps an issue in place of failing on findings", () => {
  const check = readFileSync(join(actionsDir, "check", "action.yml"), "utf8");
  assert.match(check, /if \[ "\$CRAWL" = true \]; then[^]*?live-sites\.mjs" pages "\$TARGETS" "\$RUNNER_TEMP\/ouro-check-crawl\.json" "\$CONFIG"/);
  assert.match(check, /- if: inputs\.issue != ''\n[^]*?live-sites\.mjs" issue "\$ISSUE" "\$REPORT" "\$CODE" "\$RUN_URL"/);
  assert.match(check, /if \[ "\$CODE" = 3 \] && \[ -n "\$ISSUE" \]; then exit 0; fi/);
});

test("the check action runs the caller's own copy of Ouro check, and without one the release check.sh fetches", () => {
  const check = readFileSync(join(actionsDir, "check", "action.yml"), "utf8");
  assert.match(check, /if \[ ! -f "\$SCRIPT" \]; then\n {10}SCRIPT=\$\(bash "\$GITHUB_ACTION_PATH\/\.\.\/\.\.\/\.\.\/site\/public\/check\.sh" --path\)/);
  assert.ok(existsSync(join(actionsDir, "check", "../../../site/public/check.sh")));
  assert.match(check, /SCRIPT: \$\{\{ steps\.script\.outputs\.path \}\}/);
});

test("the nightly run calls the lane once more after it, strict, and opens or comments on one issue when that fails (#2085)", () => {
  const { strict, "strict-report": report } = callerJobs();
  // After the lane, so the nightly run never holds more than two macOS runners at once.
  assert.match(strict, /^ {4}needs: \[lane\]$/m);
  assert.match(strict, /^ {4}if: always\(\) && github\.event_name == 'schedule'$/m);
  assert.match(strict, /^ {4}uses: \.\/\.github\/workflows\/screen-reader-lane\.yml$/m);
  assert.match(strict, /^ {6}strict: true$/m);
  assert.match(strict, /^ {4}permissions:\n {6}contents: read$/m);
  assert.match(report, /^ {4}needs: \[strict\]$/m);
  assert.match(report, /^ {4}if: always\(\) && github\.event_name == 'schedule'$/m);
  assert.match(report, /select\(\.name \| test\("strict"\)\)/);
  assert.match(report, /scripts\/scheduled-failure\.sh "\$RUN_URL" "Screen-reader lane: VoiceOver on macOS 26 missed a step with the hint-only fallback off"/);
});

test("the nightly run opens or comments on one issue when its advisory VoiceOver on macos-15 fails, and no other run does", () => {
  const advisory = callerJobs().advisory;
  assert.match(advisory, /^ {4}needs: \[lane\]$/m);
  assert.match(advisory, /^ {4}if: always\(\) && github\.event_name == 'schedule'$/m);
  assert.match(advisory, /^ {6}actions: read\n {6}contents: read\n {6}issues: write$/m);
  assert.match(advisory, /select\(\(\.name \| test\("macos-15"\)\) and \(\.name \| test\("advisory"\)\)\)/);
  assert.match(advisory, /scripts\/scheduled-failure\.sh "\$RUN_URL" "Screen-reader lane: the advisory VoiceOver on macOS 15 failed"/);
});

test("browser and fallback shards upload a failed test's screenshots, so a timeout shows where its test stood", () => {
  const jobs = ciJobs();
  for (const [id, kind] of [["browser", "browser"], ["browser-fallback", "fallback"]]) {
    assert.match(
      jobs[id],
      new RegExp(`- if: failure\\(\\)\\n {8}uses: \\./\\.github/actions/upload-artifact\\n {8}with:\\n {10}name: failures-${kind}-\\$\\{\\{ matrix\\.shard \\}\\}\\n(?: {10}#[^\\n]*\\n)? {10}path: \\|\\n {12}\\.vitest/attachments/\\n {12}\\.vitest/timelines/\\n {12}\\.vitest/traces/\\n {10}include-hidden-files: true\\n`),
      id,
    );
  }
});

test("the browser shards hold each test to half its timeout: vitest.config.ts adds the headroom reporter to a browser shard only, and the browser job runs a shard", () => {
  const config = readFileSync(join(root, "vitest.config.ts"), "utf8");
  assert.match(config, /^const headroom = new HeadroomReporter\(\);$/m);
  assert.match(config, /\.\.\.\(browserShard \? \[headroom, new QuarantineReporter\(\[headroom\]\)\] : \[\]\)/);
  assert.match(ciJobs().browser, /vitest run[^\n]*--shard=/);
  assert.ok(existsSync(join(root, ".github/headroom.json")));
  // A pull request judges only the tests in the files it changes: the plan lists them, the shards read them.
  assert.match(ciJobs().plan, /id: changed\n[\s\S]*git diff --name-only HEAD\^1 HEAD[\s\S]*files<<CHANGED_FILES_EOF/);
  assert.match(ciJobs().plan, /changed: \$\{\{ steps\.changed\.outputs\.files \}\}/);
  assert.match(ciJobs().browser, /HEADROOM_CHANGED: \$\{\{ needs\.plan\.outputs\.changed \}\}/);
  // The full-suite fallback shards scope the same way: without this, a test over half its timeout
  // in a file the pull request never touched failed the fallback run alone (ourostack/ouro-ui#2928).
  assert.match(ciJobs()["browser-fallback"], /HEADROOM_CHANGED: \$\{\{ needs\.plan\.outputs\.changed \}\}/);
  // Off a pull request a breach is reported, not failed: the shards upload the list and headroom-report.yml files it in one issue.
  assert.match(ciJobs().browser, /github\.event_name != 'pull_request' \}\}\n\s+uses: \.\/\.github\/actions\/upload-artifact\n\s+with:\n\s+name: headroom-browser-\$\{\{ matrix\.shard \}\}\n\s+path: \.tmp\/headroom\//);
  const report = workflow("headroom-report.yml");
  assert.match(report, /workflows: \[CI\]\n\s+types: \[completed\]/);
  assert.match(report, /if: \$\{\{ github\.event\.workflow_run\.event != 'pull_request' && github\.event\.workflow_run\.conclusion != 'cancelled' \}\}/);
  assert.match(report, /node scripts\/api-reserve\.mjs --label "Headroom report"/);
  assert.match(report, /permissions:\n\s+contents: read\n\s+actions: read[^\n]*\n\s+issues: write/);
  assert.match(report, /scripts\/scheduled-failure\.sh "\$RUN" "Headroom breaches on main"/);
  // ci.yml itself writes no issues: rerun-guard.yml is the only caller of issues: write (checked on its own, above).
  assert.equal(workflow("ci.yml").match(/issues: write/g)?.length ?? 0, 0);
});

test("the changed-files step scopes to a stacked pull request's real base, not only main, and fails closed with a reason when it cannot diff", () => {
  const script = stepScript(ciJobs().plan, "Which files does the change touch?");
  // A pull request into any base (main or a stacked branch) gets its own real base diffed; only a
  // release branch's own pull request (which runs full-judge today) is excluded (ourostack/ouro-ui#3665).
  assert.doesNotMatch(script, /BASE_REF.? = main/);
  assert.match(script, /EVENT" = pull_request/);
  assert.match(script, /HEAD_REF" != release\//);
  // A diff that fails (the base ref unresolved, say) leaves files empty, as today, but now says why.
  assert.match(script, /::warning/);
});

test("rerun-guard.yml starts on CI going in_progress (requested never fires for a rerun), not needing plan or the run to finish, and comments only on main's own rerun", () => {
  const guard = workflow("rerun-guard.yml");
  // requested does not fire on a rerun (GitHub's events-that-trigger-workflows doc, workflow_run section);
  // in_progress is the type that still starts independently of the triggering run finishing or being
  // cancelled (ourostack/ouro-ui#3210's run 45339486025, cancelled before the in-run job's plan dependency ran).
  assert.match(guard, /workflows: \[CI\]\n\s+types: \[in_progress\]/);
  assert.match(guard, /^permissions:\n {2}contents: read\n {2}issues: write/m);
  assert.match(
    guard,
    /^ {4}if: \$\{\{ github\.event\.workflow_run\.event == 'push' && github\.event\.workflow_run\.head_branch == 'main' && github\.event\.workflow_run\.run_attempt > 1 \}\}$/m,
  );
  // No checkout of untrusted code: the script is fetched from the default branch and run, never built from the triggering ref.
  assert.doesNotMatch(guard, /actions\/checkout/);
  assert.match(guard, /curl[^\n]*raw\.githubusercontent\.com\/\$\{\{ github\.repository \}\}\/main\/scripts\/\{rerun-guard,api-reserve\}\.mjs" -o "\$RUNNER_TEMP\/#1\.mjs"/, "the guard and the module it imports");
  assert.match(guard, /RUN_ID: \$\{\{ github\.event\.workflow_run\.id \}\}/);
  assert.match(guard, /RUN_ATTEMPT: \$\{\{ github\.event\.workflow_run\.run_attempt \}\}/);
  assert.match(guard, /RUN_URL: \$\{\{ github\.event\.workflow_run\.html_url \}\}/);
  assert.match(guard, /RUN_ACTOR: \$\{\{ github\.event\.workflow_run\.triggering_actor\.login \}\}/);
  assert.match(guard, /RUN_CREATED_AT: \$\{\{ github\.event\.workflow_run\.created_at \}\}/);
});

test("every Release and Release auto job guards gh through scripts/release-gh and non-release polling workflows yield to the Release API reserve (#5189)", () => {
  const jobs = releaseJobs();
  for (const [id, block] of Object.entries(jobs)) {
    assert.match(block, /echo "\$GITHUB_WORKSPACE\/scripts\/release-gh" >> "\$GITHUB_PATH"/, `release.yml ${id}`);
  }
  const auto = workflow("release-auto.yml");
  assert.match(auto, /echo "\$GITHUB_WORKSPACE\/scripts\/release-gh" >> "\$GITHUB_PATH"/, "release-auto.yml");

  const retry = workflow("quarantine-retry.yml");
  assert.match(retry, /scripts\/api-reserve\.mjs/);
  assert.match(retry, /if: github\.event\.workflow_run\.event != 'push' \|\| github\.event\.workflow_run\.head_branch != 'main'/);
  assert.match(retry, /node scripts\/api-reserve\.mjs --label "Quarantine retry"/);
  assert.match(retry, /if: steps\.reserve\.outputs\.ok != 'false'\n\s+run: node scripts\/quarantine\.mjs retry "\$RUN_ID"/);
});

test("family drift keeps scheduled and Release checks strict, and dispatches sync from trusted CI", () => {
  const sync = workflow("sync-brand.yml");
  assert.match(sync, /schedule:\n\s+- cron: "\*\/10 \* \* \* \*"/);
  assert.match(sync, /GH_TOKEN: \$\{\{ github\.token \}\}\n\s+FAMILY_DRIFT_STRICT: "true"\n\s+run: node --test --test-name-pattern=family site\/scripts\/brand\.test\.mjs/);

  const release = workflow("release.yml");
  assert.match(release, /FAMILY_DRIFT_STRICT=true node --test --test-name-pattern=family site\/scripts\/brand\.test\.mjs/);
  assert.match(release, /gh workflow run sync-brand\.yml --repo "\$GITHUB_REPOSITORY" --ref main/);
  assert.match(release, /Release cannot proceed with stale or unverifiable family data/);

  const drift = workflow("sync-brand-on-drift.yml");
  assert.match(drift, /workflows: \[CI\]\n\s+types: \[completed\]/);
  assert.match(drift, /workflow_run\.conclusion == 'success'/);
  assert.match(drift, /github\.event\.workflow_run\.event == 'pull_request'/);
  assert.match(drift, /actions: write\n\s+contents: read/);
  assert.doesNotMatch(drift, /actions\/checkout/);
  assert.match(drift, /PULL_NUMBER: \$\{\{ github\.event\.workflow_run\.pull_requests\[0\]\.number \}\}/);
  assert.match(drift, /pulls\/\$PULL_NUMBER" --jq \.merge_commit_sha/);
  assert.match(drift, /contents\/site\/src\/family\.json\?ref=\$tested_sha/);
  assert.match(drift, /cmp -s "\$RUNNER_TEMP\/family-tested\.json" "\$RUNNER_TEMP\/family-canonical\.json"/);
  assert.match(drift, /gh workflow run sync-brand\.yml --repo "\$GH_REPO" --ref main/);
});

test("the LCD-text job runs the scrollers' surface tests on Windows Chromium with LCD text on at scale 1, and reports in the merge queue, skipping by impact", () => {
  const text = readFileSync(join(root, ".github/workflows/lcd-text-windows.yml"), "utf8");
  assert.match(text, /^ {4}runs-on: windows-latest$/m);
  assert.doesNotMatch(text, /^ {4}continue-on-error/m);
  assert.match(text, /^ {2}merge_group:$/m);
  assert.match(text, /vitest run --config scripts\/lcd-text\/vitest\.config\.ts/);
  const config = readFileSync(join(root, "scripts/lcd-text/vitest.config.ts"), "utf8");
  assert.match(config, /"--enable-lcd-text", "--force-device-scale-factor=1"/);
  assert.match(config, /\{scroll-area,message\}\/\*\.surface\.test\.tsx/);
  for (const file of ["scroll-area/scroll-area", "message/message-list"]) {
    assert.match(readFileSync(join(root, `registry/ouro/components/ouro/${file}.surface.test.tsx`), "utf8"), /commands\.compositedLayers\(\)/);
  }
});

test("each judge step fetches every script quarantine.mjs imports, directly or through another, since it has no checkout to find them in", () => {
  const imports = (file, seen = new Set()) => {
    if (seen.has(file)) return seen;
    seen.add(file);
    for (const [, path] of readFileSync(join(root, file), "utf8").matchAll(/^import [^;]*? from "\.\/([^"]+)";$/gm)) imports(`scripts/${path}`, seen);
    return seen;
  };
  const needed = [...imports("scripts/quarantine.mjs")].sort();
  const lists = [...workflow("ci.yml").matchAll(/- id: fetch-quarantine\n[\s\S]*?for path in ([^;]+); do/g)].map(([, paths]) => paths.split(" "));
  assert.equal(lists.length, 2);
  for (const list of lists) assert.deepEqual(needed.filter((file) => !list.includes(file)), []);
});

test("the ci check's judge is asked only about the parts that failed, since judgeOwnRun counts a listed part with nothing to explain as a problem", () => {
  const jobs = ciJobs();
  const parts = stepScript(jobs.ci, "Every part passed");
  const passed = { CHECKS: "success", RELEASE_REHEARSAL: "success", ATTRIBUTION: "success", DESIGN: "success", FEEL_GATE: "success", BROWSER: "success", SUBSETS: "success", SCRIPTS: "success", SCRIPTS_BROWSER: "success", CHECK_NODE: "success", CHECK_NODE_MERGE: "success", COVERAGE: "success", BROWSER_FALLBACK: "skipped", SCREEN_READER: "skipped", SCREEN_READER_RUN: "false", FALLBACK: "false" };
  assert.deepEqual(runStep(parts, { ...passed, SUBSETS: "failure" }).output, { ids: "subsets" });
  assert.deepEqual(runStep(parts, { ...passed, SUBSETS: "failure", COVERAGE: "failure", FALLBACK: "true", BROWSER_FALLBACK: "failure" }).output, { ids: "subsets coverage browser-fallback" });
  assert.match(jobs.ci, /^ {8}run: node scripts\/quarantine\.mjs judge "\$GITHUB_RUN_ID" \$\{\{ steps\.parts\.outputs\.ids \}\}$/m);
});

test("the judge reads a failed job's log again when the first read is unreadable, and says so when it stays unreadable", async () => {
  const messages = [];
  const opts = { tries: 3, delayMs: 0, log: (m) => messages.push(m), sleep: async () => {} };
  const failLog = logLines("browser (17/18)", [" FAIL   ouro-webkit (webkit)  registry/ouro/a/a.test.tsx > a > b"]);
  const reads = [undefined, "", failLog];
  const text = await readJobLog({ id: 7, name: "browser (17/18)" }, () => reads.shift(), opts);
  assert.equal(text, failLog);
  assert.equal(messages.length, 2);
  assert.match(messages[0], /unreadable on try 1 of 3/);

  const cut = ["setup only", failLog];
  assert.equal(await readJobLog({ id: 7, name: "browser (17/18)" }, () => cut.shift(), opts), failLog);
  assert.equal(await readJobLog({ id: 8, name: "coverage" }, () => "no test lines", opts), "no test lines");

  messages.length = 0;
  assert.equal(await readJobLog({ id: 7, name: "browser (17/18)" }, () => ({ text: undefined, error: "gh: HTTP 404 Not Found" }), opts), "");
  assert.match(messages[0], /unreadable on try 1 of 3 \(gh: HTTP 404 Not Found\)/);
  assert.match(messages.at(-1), /stayed unreadable \(gh: HTTP 404 Not Found\), so its failures cannot be judged/);
});

test("each pin workflow leaves a branch that already pins its release or a newer one alone, never pushing over it", () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", ".github", "workflows");
  for (const [file, kind] of [["docs-pin.yml", "docs"], ["core-pin.yml", '"$PIN"'], ["kit-pin.yml", '"$KIT"']]) {
    const text = readFileSync(join(root, file), "utf8");
    assert.ok(text.includes(`node scripts/branch-holds-pin.mjs ${kind} "$TAG"`), `${file} checks whether the branch already holds the pin before it pushes`);
  }
});

// Runs Core pin's or Kit pin's push step with the real scripts/pin-needs-rebuild.sh and scripts/pin-has-other-work.sh against
// a stand-in gh, which applies each call's own --jq, and its own event types, to GitHub's records. Its push is only recorded.
const pinHeads = { old: "c".repeat(40), fresh: "b".repeat(40) };
const droppedPin = [{ type: "PULL_REQUEST_COMMIT" }, { type: "ADDED_TO_MERGE_QUEUE_EVENT" }, { type: "REMOVED_FROM_MERGE_QUEUE_EVENT", reason: "failed_checks" }];
function pinGh(dir, { number = "7", mergeable = [], subjects, ahead = subjects?.length ?? 1, behind = 1, events = [], commitsReadable = true }) {
  const listed = subjects ?? Array(Number(ahead) || 0).fill("Point the Apple pages at ouro-ui-apple v1.16.0");
  const bin = join(dir, "bin");
  mkdirSync(bin);
  writeFileSync(join(dir, "answers"), mergeable.map((word) => `${word}\n`).join(""));
  writeFileSync(join(bin, "gh"), `#!/usr/bin/env bash
echo "gh $*" >&2
filter="\${@: -1}"
case "$*" in
  "pr list "*"--json commits "*) [ "$COMMITS" != fail ] || exit 1; jq -r "$filter" <<< "$COMMITS" ;;
  "pr list "*) [ "$OPEN" != fail ] || exit 1; echo "$OPEN" ;;
  "pr view "*) word=$(head -n 1 "$DIR/answers"); sed 1d "$DIR/answers" > "$DIR/rest"; mv "$DIR/rest" "$DIR/answers"; [ "$word" != fail ] || exit 1; echo "$word" ;;
  "api graphql "*"timelineItems(last:1,"*"-F n=$OPEN "*)
    [ "$EVENTS" != fail ] || exit 1
    types=$(sed 's/.*itemTypes:\\[\\([^]]*\\).*/\\1/' <<< "$*")
    jq --arg types "$types" '[.[] | select(.type as $type | $types | split(",") | index($type))][-1:] | {data: {repository: {pullRequest: {timelineItems: {nodes: map(if .reason then {reason} else {} end)}}}}}' <<< "$EVENTS" | jq -r "$filter" ;;
  "api repos/ourostack/ouro-ui/compare/main...${pinHeads.old} "*) [ "$COMPARE" != fail ] || exit 1; jq -r "$filter" <<< "$COMPARE" ;;
  *) exit 1 ;;
esac\n`, { mode: 0o755 });
  const env = {
    DIR: dir, OPEN: number, GITHUB_REPOSITORY: "ourostack/ouro-ui", MERGEABLE_RETRY_SECONDS: "0", GITHUB_STEP_SUMMARY: join(dir, "summary.md"),
    EVENTS: events === "fail" ? events : JSON.stringify(events),
    COMPARE: ahead === "fail" || !commitsReadable ? "fail" : JSON.stringify({ ahead_by: ahead, behind_by: behind, commits: listed.map((commit) => (typeof commit === "string" ? { commit: { message: commit } } : commit)) }),
    COMMITS: commitsReadable ? JSON.stringify(number ? [{ commits: (subjects ?? []).map((messageHeadline) => ({ messageHeadline })) }] : []) : "fail",
  };
  return { bin, env, summary: () => (existsSync(env.GITHUB_STEP_SUMMARY) ? readFileSync(env.GITHUB_STEP_SUMMARY, "utf8") : "") };
}
const rebuiltPins = [
  ["core-pin.yml", "Commit the release and push its branch", "docs/point-at-core"],
  ["kit-pin.yml", "Commit the pages and push their branch, unless the branch already holds this pin", "docs/point-at-apple"],
];
function pushPin([file, name, branch], { fetch = "0", holds = "0", ...state }) {
  const step = workflow(file).split("\n  pin:\n")[1];
  assert.match(stepBlock(step, name), /GH_TOKEN: \$\{\{ github\.token \}\}/, `${file} can ask GitHub about the pull request`);
  const { bin, env, summary } = pinGh(scratchDir("ouro-pin-rebuild-"), state);
  const stubs = `git() { case "$1" in fetch) return "$FETCH" ;; diff) return 1 ;; rev-parse) if [ "$2" = FETCH_HEAD ]; then echo ${pinHeads.old}; else echo ${pinHeads.fresh}; fi ;; esac; }
node() { return "$HOLDS"; }
bash() { case "$1" in *pin-needs-rebuild*|*pin-has-other-work*) command bash "$@" ;; *) echo "bash $*" >&2 ;; esac; }`;
  const result = runStep(`${stubs}\n${stepScript(step, name)}`, { ...corePins().pages, TAG: "v1.17.0", KIT: "apple", NAME: "Apple", BRANCH: branch, RED: "", ...env, FETCH: fetch, HOLDS: holds }, { bins: [bin] });
  assert.equal(result.status, 0, result.calls);
  return { ...result, summary: summary(), pushed: result.calls.match(/push-pin-branch\.sh (.*)$/m)?.[1] };
}

test("Core pin and Kit pin rebuild a branch that already names the release when it conflicts with main, the merge queue dropped its commit or main has all of it, and leave any other (#7212, #7330)", () => {
  for (const pin of rebuiltPins) {
    const [file, , branch] = pin;
    const run = (state) => pushPin(pin, state);
    for (const [why, state] of [
      ["conflicts", { mergeable: ["CONFLICTING"] }],
      ["conflicts, once GitHub has worked it out", { mergeable: ["UNKNOWN", "fail", "CONFLICTING"] }],
      ["dropped by the merge queue at this commit", { events: droppedPin, mergeable: ["MERGEABLE"] }],
      ["merged and left behind", { number: "", ahead: 0 }],
      ["an older release", { holds: "1", mergeable: ["MERGEABLE"] }],
    ]) {
      const result = run(state);
      assert.equal(result.pushed, `${branch} ${pinHeads.old}`, `${file}: ${why}`);
      assert.equal(result.output.sha, pinHeads.fresh, `${file}: ${why}`);
    }
    for (const [why, state] of [
      ["mergeable, as one rebuilt by hand is (#4116)", { mergeable: ["MERGEABLE"] }],
      ["taken out of the queue by hand", { events: [...droppedPin.slice(0, 2), { type: "REMOVED_FROM_MERGE_QUEUE_EVENT", reason: "manual" }], mergeable: ["MERGEABLE"] }],
      ["queued again since the drop", { events: [...droppedPin, { type: "ADDED_TO_MERGE_QUEUE_EVENT" }], mergeable: ["MERGEABLE"] }],
      ["pushed to since the drop", { events: [...droppedPin, { type: "PULL_REQUEST_COMMIT" }], mergeable: ["MERGEABLE"] }],
      ["rebuilt since the drop", { events: [...droppedPin, { type: "HEAD_REF_FORCE_PUSHED_EVENT" }], mergeable: ["MERGEABLE"] }],
      ["not worked out yet", { mergeable: Array(9).fill("UNKNOWN") }],
      ["no pull request, with a commit main lacks", { number: "", ahead: 1 }],
      ...(file === "core-pin.yml" ? [["the comparison can't be read", { number: "", ahead: "fail" }]] : []),
    ]) {
      const result = run(state);
      assert.equal(result.pushed, undefined, `${file}: ${why}`);
      assert.equal(result.output.sha, pinHeads.old, `${file}: ${why}`);
    }
    assert.equal(run({ fetch: "1" }).pushed, `${branch} `, `${file}: a new branch is pushed only while it is still absent`);
  }
});

test("Core pin and Kit pin keep a commit the merge queue dropped out of the queue until main moves, and Kit pin never pushes over somebody else's commits on one (#7330)", () => {
  const [, kit] = rebuiltPins;
  const own = "Point the Apple pages at ouro-ui-apple v1.16.0";
  const cases = [
    ...rebuiltPins.flatMap((pin) => [
      [pin, { events: droppedPin, behind: 0 }, /main hasn't moved/],
      ...(pin === kit ? [] : [[pin, { events: droppedPin, ahead: "fail" }, /couldn't say whether main has moved/]]),
      [pin, { number: "fail" }, /couldn't say whether docs\/point-at-\w+ has a pull request the merge queue dropped/],
      [pin, { events: "fail", mergeable: ["MERGEABLE"] }, /couldn't say whether the merge queue dropped #7 at this commit/],
    ]),
  ];
  for (const [pin, state, why] of cases) {
    const result = pushPin(pin, state);
    assert.equal(result.pushed, undefined, `${pin[0]}: ${why}`);
    assert.equal(result.output.kept, "true", `${pin[0]}: ${why}`);
    assert.match(result.summary, /so it stays out of the queue/);
    assert.match(result.summary, why);
  }
  const other = pushPin(kit, { events: droppedPin, subjects: [own, "Say what the new release changes"] });
  assert.equal(other.pushed, undefined);
  assert.equal(other.output.kept, "true");
  assert.equal(pushPin(kit, { events: droppedPin, subjects: [own, "Merge branch 'main' into docs/point-at-apple"] }).output.kept, "true");
  for (const [file] of rebuiltPins) {
    const step = workflow(file).split("\n  pin:\n")[1];
    for (const name of ["Open or update the pull request, and turn auto-merge on", "Start the pull request's CI, and fail when it has not started"]) {
      const condition = stepBlock(step, name).match(/if: (.+)/)[1];
      const runs = (kept) => runInNewContext(condition, { steps: { pin: { outputs: { result: "changed" } }, queued: { outputs: {} }, push: { outputs: { kept } }, pr: { outputs: { number: "7" } } } });
      assert.deepEqual([runs(undefined), runs("true")], [true, false], `${file}: ${name}`);
    }
  }
});

test("Kit pin and Docs pin keep other work on an older or conflicting pin, and stop if its commits cannot be read (#7350)", () => {
  const kit = rebuiltPins[1];
  const kitOwn = "Point the Apple pages at ouro-ui-apple v1.16.0";
  for (const state of [
    { holds: "1", subjects: [kitOwn, "Fix the page"] },
    { mergeable: ["CONFLICTING"], subjects: [kitOwn, "Fix the page"] },
    { holds: "1", commitsReadable: false },
    { holds: "1", number: "", subjects: [kitOwn, "Fix the page"] },
    { holds: "1", number: "", commitsReadable: false },
    { holds: "1", subjects: [kitOwn], ahead: 2 },
  ]) {
    const result = pushPin(kit, state);
    assert.equal(result.pushed, undefined);
    assert.equal(result.output.kept, "true");
  }
  assert.equal(pushPin(kit, { holds: "1", subjects: [kitOwn] }).pushed, `docs/point-at-apple ${pinHeads.old}`);

  const pin = workflow("docs-pin.yml").split("\n  pin:\n")[1];
  const script = stepScript(pin, "Commit the docs and push their branch");
  const run = (state) => {
    const { bin, env } = pinGh(scratchDir("ouro-docs-other-work-"), state);
    const stubs = `git() { case "$1" in fetch|switch|add|commit) ;; rev-parse) if [ "$2" = FETCH_HEAD ]; then echo ${pinHeads.old}; else echo ${pinHeads.fresh}; fi ;; show) echo '{"ouro":{"latestRelease":"v1.3.98"}}' ;; esac; }
node() { return 1; }
bash() { case "$1" in *pin-has-other-work*) command bash "$@" ;; *) echo "bash $*" >&2 ;; esac; }`;
    const result = runStep(`${stubs}\n${script}`, { ...env, BRANCH: docsPinBranch, NUMBER: "7", HEAD_SHA: pinHeads.old, TAG: "v1.3.99" }, { bins: [bin] });
    assert.equal(result.status, 0, result.calls);
    return result;
  };
  for (const state of [{ subjects: ["Point docs at v1.3.98", "Fix the page"] }, { subjects: ["Point docs at v1.3.98", "Merge branch 'main' into docs/maintainer-pin"] }, { commitsReadable: false }]) {
    const result = run(state);
    assert.equal(result.output.sha, undefined);
    assert.doesNotMatch(result.calls, /push-pin-branch/);
  }
  const own = run({ subjects: ["Point docs at v1.3.98"] });
  assert.equal(own.output.sha, pinHeads.fresh);
  assert.match(own.calls, /push-pin-branch/);
});

test("Kit pin rebuilds a pin whose only other commit is the merge keeper's own merge of main, and keeps any other merge (#7563)", () => {
  // As GitHub's comparison gives them. The keeper asks GitHub to update a branch, which GitHub refuses on a conflict, so its merge holds nobody's work.
  const merge = (change = {}) => ({ author: { login: "ouro-merge-keeper[bot]" }, committer: { login: "web-flow" }, parents: [{}, {}], commit: { message: "Merge branch 'main' into docs/point-at-apple", verification: { verified: true } }, ...change });
  const own = "Point the Apple pages at ouro-ui-apple v1.16.0";
  const push = (subjects) => pushPin(rebuiltPins[1], { mergeable: ["CONFLICTING"], subjects });
  assert.equal(push([own, merge()]).pushed, `docs/point-at-apple ${pinHeads.old}`);
  for (const [why, subjects] of [
    ["a person's merge, which can hold a conflict they resolved", [own, merge({ author: { login: "arimendelow" } })]],
    ["a commit in the keeper's name that isn't a merge", [own, merge({ parents: [{}] })]],
    ["a merge in the keeper's name that GitHub didn't make", [own, merge({ committer: { login: "arimendelow" } })]],
    ["a merge in the keeper's name that GitHub didn't sign", [own, merge({ commit: { message: "Merge branch 'main' into docs/point-at-apple", verification: { verified: false } } })]],
    ["somebody's fix beside the keeper's merge", [own, "Fix the page", merge()]],
  ]) {
    const result = push(subjects);
    assert.equal(result.pushed, undefined, why);
    assert.equal(result.output.kept, "true", why);
  }
});

test("Kit pin and Docs pin do not clean up a current pin with other work or unreadable commits (#7350)", () => {
  for (const [file, name, branch, own] of [
    ["kit-pin.yml", "Close the pull request, since main already pins the kit's newest release", "docs/point-at-apple", "Point the Apple pages at ouro-ui-apple v1.3.98"],
    ["docs-pin.yml", "Close the docs pull request, since main already names the release", docsPinBranch, "Point docs at v1.3.98"],
  ]) {
    const script = stepScript(workflow(file).split("\n  pin:\n")[1], name);
    const run = (state) => {
      const { bin, env } = pinGh(scratchDir("ouro-pin-cleanup-work-"), state);
      const stubs = `gh() { echo "gh $*" >&2; case "$*" in "pr list "*) echo 0 ;; esac; }\ngit() { echo "git $*" >&2; [ "$1" != ls-remote ] || echo "${pinHeads.old} refs/heads/$BRANCH"; }`;
      const result = runStep(`${stubs}\n${script}`, { ...env, BRANCH: branch, NUMBER: "7", HEAD_SHA: pinHeads.old, NAME: "Apple", KIT: "apple", TAG: "v1.3.99" }, { bins: [bin] });
      assert.equal(result.status, 0, result.calls);
      return result.calls;
    };
    for (const state of [{ subjects: [own, "Fix the page"] }, { number: "", subjects: [own, "Fix the page"] }, { subjects: [own, "Merge branch 'main' into pin"] }, { commitsReadable: false }]) {
      assert.doesNotMatch(run(state), /gh pr close|git push/, file);
    }
    const calls = run({ subjects: [own] });
    assert.match(calls, /gh pr close/, file);
    if (file === "kit-pin.yml") assert.ok(calls.includes(`--force-with-lease=refs/heads/${branch}:${pinHeads.old}`), calls);
  }
});

test("Docs pin rebuilds docs the merge queue dropped, or leaves them out of the queue (#7330)", () => {
  const pin = workflow("docs-pin.yml").split("\n  pin:\n")[1];
  const script = stepScript(pin, "Leave the pull request alone when it already holds these docs");
  const run = (state) => {
    const { bin, env, summary } = pinGh(scratchDir("ouro-docs-dropped-"), { mergeable: ["MERGEABLE", "MERGEABLE"], subjects: ["Point docs at v1.3.99"], ...state });
    const stubs = `git() { case "$*" in "diff --cached --name-only") echo a.md ;; "rev-parse FETCH_HEAD") echo ${pinHeads.old} ;; esac; }
gh() { case "$*" in "pr diff"*) echo a.md ;; *) command gh "$@" ;; esac; }`;
    const result = runStep(`${stubs}\n${script}`, { BRANCH: docsPinBranch, EVENT: "push", ...env }, { bins: [bin] });
    assert.equal(result.status, 0, result.calls);
    return { same: result.output.same, summary: summary() };
  };
  assert.equal(run({ events: droppedPin }).same, undefined, "rebuilt once main has moved");
  for (const state of [{ behind: 0 }, { subjects: ["Point docs at v1.3.99", "Fix the page the release breaks"] }]) {
    const out = run({ events: droppedPin, ...state });
    assert.equal(out.same, "true");
    assert.match(out.summary, /stays out of the queue/);
    assert.doesNotMatch(out.summary, /its CI keeps running/);
  }
  const waiting = run({});
  assert.equal(waiting.same, "true");
  assert.match(waiting.summary, /its CI keeps running/);
});

test("docs-pin.yml does not fold ceiling raises into its commit, keeping the pin purely a version-literal update", () => {
  assert.doesNotMatch(workflow("docs-pin.yml"), /ceiling-fold/);
});

test("when every download of the prepared app fails, the install shard builds the app in place and the checks job prepares it there (#5542)", () => {
  const jobs = ciJobs();
  const shard = jobs["install-shard"];
  const mode = (block, outcome) => Object.fromEntries(
    [...block.matchAll(/^ {10}(OURO_(?:REUSE_APP|SKIP_CHECKS|CHECK_ONLY|PREPARE_ONLY)): \$\{\{ (.+) \}\}$/gm)]
      .map(([, key, expression]) => [key, runInNewContext(expression, { steps: { app2: { outcome } } })]),
  );
  for (const outcome of ["skipped", "success", "failure"]) {
    const missing = outcome === "failure";
    assert.deepEqual(mode(shard, outcome), { OURO_REUSE_APP: missing ? "" : "1", OURO_SKIP_CHECKS: missing ? "1" : "" });
    for (const id of installChecks) {
      assert.deepEqual(mode(jobs[id], outcome), { OURO_CHECK_ONLY: missing ? "" : "1", OURO_PREPARE_ONLY: missing ? "1" : "" }, id);
    }
  }
  assert.match(shard, /timeout-minutes: \$\{\{ steps\.app2\.outcome == 'failure' && 20 \|\| 12 \}\}/);
  assert.match(readFileSync(join(root, ".github/workflows/ci.yml"), "utf8"), /workflow_dispatch:\n {4}inputs:\n {6}fail_prepared_app_download:\n {8}description: .*\n {8}type: boolean\n {8}default: false/);
  for (const job of ["install-shard", ...installChecks]) assert.equal(jobs[job].split("inputs.fail_prepared_app_download && '-forced-missing'").length - 1, 2, `${job}: both tries ask for a missing artifact when the dispatch input forces a failure`);
});

test("Ouro check's Node tests skip at the job when the plan says nothing reaches them, and the ci check passes that skip only then", () => {
  const jobs = ciJobs();
  for (const id of ["check-node", "check-node-merge"]) assert.equal(jobs[id].match(/^ {4}if: (.+)$/m)?.[1], checkNodeRuns, id);
  assert.match(jobs.plan, /^ {6}check_node: \$\{\{ steps\.check-node\.outputs\.run \}\}$/m);
  assert.match(jobs.ci, /^ {6}CHECK_NODE_RUN: \$\{\{ needs\.plan\.outputs\.check_node != 'false' \}\}$/m);
  const runs = (check) => runInNewContext(checkNodeRuns.slice(4, -3).replace("!cancelled()", "true").replace("needs.plan.outputs.tested", "''").replace("needs.plan.outputs.check_node", "value"), { value: check });
  // A plan that failed or never ran leaves the output empty: they run.
  assert.deepEqual(["", "true", "false"].map(runs), [true, true, false]);
  const script = jobs.ci.match(/^ {10}failed=0 ids=\n([\s\S]*?)^ {10}for part in/m)[1];
  const judge = (run, results) => {
    const env = { CHECK_NODE_RUN: run, CHECK_NODE: results[0], CHECK_NODE_MERGE: results[1] };
    const out = spawnSync("bash", ["-c", `${script.replace(/^.*(BROWSER|DESIGN|FEEL_GATE|SCREEN_READER|SUBSETS).*$/gm, "")}\necho "$CHECK_NODE $CHECK_NODE_MERGE"`], { env, encoding: "utf8" });
    return out.stdout.trim();
  };
  assert.equal(judge("false", ["skipped", "skipped"]), "success success");
  assert.equal(judge("true", ["skipped", "skipped"]), "skipped skipped");
  assert.equal(judge("false", ["failure", "cancelled"]), "failure cancelled");
});

test("no workflow file repeats a YAML mapping key in the same block (#5760)", () => {
  const hasScalar = (rawVal) => {
    const trimmed = rawVal.trim();
    if (!trimmed || trimmed.startsWith("#")) return false;
    return !/^&[^\s]+(?:\s+#.*)?$/.test(trimmed);
  };
  const duplicates = (text) => {
    const hits = [];
    const stack = [];
    let blockIndent = null;
    for (const [index, raw] of text.split("\n").entries()) {
      if (/^\s*(#.*)?$/.test(raw)) continue;
      const indent = raw.match(/^ */)[0].length;
      if (blockIndent !== null) {
        if (indent > blockIndent) continue;
        blockIndent = null;
      }
      const listMatch = raw.match(/^( *)(-\s+)(.*)$/);
      if (listMatch) {
        const listIndent = listMatch[1].length;
        while (stack.length && stack.at(-1).indent >= listIndent) stack.pop();
        const itemIndent = listIndent + listMatch[2].length;
        const keys = new Map();
        stack.push({ indent: itemIndent, keys });
        const itemKey = listMatch[3].match(/^([A-Za-z0-9_.-]+):(?:\s+(.*)|\s*)$/);
        if (itemKey) {
          keys.set(itemKey[1], index + 1);
          if (hasScalar(itemKey[2] ?? "")) blockIndent = itemIndent;
        }
        continue;
      }
      const keyMatch = raw.match(/^( *)([A-Za-z0-9_.-]+):(?:\s+(.*)|\s*)$/);
      if (!keyMatch) continue;
      const kIndent = keyMatch[1].length;
      const key = keyMatch[2];
      while (stack.length && stack.at(-1).indent > kIndent) stack.pop();
      if (!stack.length || stack.at(-1).indent < kIndent) stack.push({ indent: kIndent, keys: new Map() });
      const top = stack.at(-1);
      if (top.keys.has(key)) hits.push(`${key} (lines ${top.keys.get(key)} and ${index + 1})`);
      else top.keys.set(key, index + 1);
      if (hasScalar(keyMatch[3] ?? "")) blockIndent = kIndent;
    }
    return hits;
  };

  assert.deepEqual(
    duplicates(
      [
        "jobs:",
        "  smoke:",
        "    steps:",
        "      - if: steps.install.outcome == 'failure'",
        "        run: pnpm i --frozen-lockfile",
        "        if: steps.impact.outputs.run == 'true'",
      ].join("\n"),
    ),
    ["if (lines 4 and 6)"],
  );
  assert.deepEqual(
    duplicates(
      [
        "jobs:",
        "  a:",
        "    steps:",
        "      - &step-a",
        "        if: always()",
        "        run: |",
        "          if: not a mapping key",
        "          if: still shell text",
        "      - *step-a",
        "      - if: always()",
        "        run: echo ok",
      ].join("\n"),
    ),
    [],
  );

  const problems = [];
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".yml") || name.endsWith(".yaml")).toSorted()) {
    for (const hit of duplicates(readFileSync(join(dir, file), "utf8"))) problems.push(`${file}: duplicate key ${hit}`);
  }
  assert.deepEqual(problems, []);
});

test("CI artifact uploads retry transient transfer errors through ./.github/actions/upload-artifact and inline in .github/actions/check (#3338)", () => {
  const ci = workflow("ci.yml");
  assert.doesNotMatch(ci, /uses: actions\/upload-artifact@/, "ci.yml routes every artifact upload through ./.github/actions/upload-artifact");
  assert.ok((ci.match(/uses: \.\/\.github\/actions\/upload-artifact/g)?.length ?? 0) >= 40);
  // ci-budget uses sparse-checkout, so every checkout attempt must include the composite upload action.
  const rawCi = readFileSync(join(dir, "ci.yml"), "utf8");
  const rawBudget = rawCi.slice(rawCi.indexOf("\n  ci-budget:\n"), rawCi.indexOf("\n  tree-proof:\n"));
  assert.equal((rawBudget.match(/^ {12}\.github\/actions\/upload-artifact\/action\.yml$/gm)?.length ?? 0), 3);

  const upload = readFileSync(join(actionsDir, "upload-artifact", "action.yml"), "utf8");
  assert.equal((upload.match(/uses: actions\/upload-artifact@[0-9a-f]{40} # v\d+\.\d+\.\d+/g)?.length ?? 0), 3);
  assert.match(upload, /if: \$\{\{ !cancelled\(\) && steps\.first\.outcome == 'failure' \}\}\n {6}shell: bash\n {6}run: sleep 5/);
  assert.match(upload, /if: \$\{\{ !cancelled\(\) && steps\.second\.outcome == 'failure' \}\}\n {6}shell: bash\n {6}run: sleep 15/);
  assert.equal((upload.match(/^ {8}overwrite: true$/gm)?.length ?? 0), 2);

  // .github/actions/check may be called from external consumer repos, so its retries stay inline (never ./.github/actions/...).
  const check = readFileSync(join(actionsDir, "check", "action.yml"), "utf8");
  assert.doesNotMatch(check, /uses: \.\/\.github\/actions\//);
  assert.equal((check.match(/uses: actions\/upload-artifact@[0-9a-f]{40} # v\d+\.\d+\.\d+/g)?.length ?? 0), 4);
  assert.equal((check.match(/^ {8}overwrite: true$/gm)?.length ?? 0), 2);
});

// A plain YAML value ends its key at ": ", so a one-line `run:` with a colon and a space in it (a header such as
// "Accept: …") is no workflow at all: GitHub fails a run of it on every push, and nothing else reads the file as YAML.
const brokenRunLines = (text) =>
  text.split("\n").flatMap((line, index) => {
    const value = /^\s*(?:- )?run: (.*)$/.exec(line)?.[1] ?? "";
    return /^[|>"']/.test(value) || !/: | #/.test(value) ? [] : [index + 1];
  });

test("no workflow or action has a one-line run whose colon or hash YAML reads as its own, which GitHub refuses to run", () => {
  assert.deepEqual(brokenRunLines('      - run: gh api x -H "Accept: application/json" > out\n        run: echo ok\n        run: |\n          echo "a: b"\n      - run: echo a #b\n        run: "echo a: b"'), [1, 5]);
  const broken = [...rawWorkflows, ...actions].flatMap(({ file, text }) => brokenRunLines(text).map((line) => `${file}:${line}`));
  assert.deepEqual(broken, [], "Write the command under `run: |` on its own line.");
});

test("the Chromium floor smoke downloads, verifies and runs the browser version the smoke test and the browser support page name", () => {
  const version = readFileSync(join(root, "scripts/chromium-floor-smoke.mjs"), "utf8").match(/^const floorVersion = "(\d+(?:\.\d+){3})";$/m)?.[1];
  assert.ok(version, "scripts/chromium-floor-smoke.mjs names the floor's exact version");
  const page = readFileSync(join(root, "docs/guides/browser-support.md"), "utf8");
  assert.ok(page.includes("documented Chromium floor is " + version.split(".")[0] + "."), "the page's floor is the smoke test's");
  assert.ok(page.includes("Chrome for Testing " + version + " "), "the page names the smoke test's exact version");
  const step = workflow("chromium-floor-smoke.yml").match(/- name: Install the floor's Chrome for Testing\n[\s\S]*?(?=\n {6}- )/)?.[0] ?? "";
  const commands = [
    "curl -fsSL --retry 3 --retry-all-errors --connect-timeout 20 --max-time 90 https://storage.googleapis.com/chrome-for-testing-public/" + version + "/linux64/chrome-linux64.zip -o /tmp/chromium-floor.zip\n",
    "  /tmp/chromium-floor.zip' | sha256sum -c -\n",
    'unzipTo(readFileSync("/tmp/chromium-floor.zip"), "/tmp/chromium-floor")',
    "chmod +x /tmp/chromium-floor/chrome-linux64/chrome /tmp/chromium-floor/chrome-linux64/chrome_crashpad_handler",
  ].map((command) => step.indexOf(command));
  assert.ok(commands.every((at, i) => at > (commands[i - 1] ?? -1)), "the step downloads the floor, checks its SHA-256, unzips it in Node (the image has no unzip program) and makes it executable, in that order: " + commands.join(", "));
  assert.match(step, /echo '[0-9a-f]{64} {2}\//);
  assert.match(workflow("chromium-floor-smoke.yml"), /run: node --test scripts\/chromium-floor-smoke\.mjs\n {8}if: .*\n {8}env:\n {10}CHROMIUM_FLOOR_EXECUTABLE: \/tmp\/chromium-floor\/chrome-linux64\/chrome$/m);
});

