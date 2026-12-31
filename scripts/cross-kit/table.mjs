import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export const kits = [
  { kit: "web", repo: "ourostack/ouro-ui", dir: "test/fixtures/a2ui/cases", job: /^scripts \(\d/, queue: true },
  { kit: "apple", repo: "ourostack/ouro-ui-apple", dir: "Tests/OuroA2UITests/Conformance/cases", job: /^Build, test, DocC and gallery/ },
  { kit: "windows", repo: "ourostack/ouro-ui-windows", dir: "vendor/core/a2ui/conformance/cases", job: /^actions$/ },
  { kit: "android", repo: "ourostack/ouro-ui-android", dir: "vendor/core/composed/cases", job: /^build$/ },
];

export const hash = (file) => createHash("sha256").update(readFileSync(file)).digest("hex");

export function sameCases(coreDir, kitDir) {
  const core = new Map(readdirSync(coreDir).filter((f) => f.endsWith(".json")).map((f) => [f, hash(join(coreDir, f))]));
  const kit = new Map(readdirSync(kitDir).filter((f) => f.endsWith(".json")).map((f) => [f, hash(join(kitDir, f))]));
  const differing = [...core.keys()].filter((f) => kit.get(f) !== core.get(f));
  return { cases: core.size, same: core.size - differing.length, differing };
}

/** Each kit's CI log names every core case and its result; the readers below turn a log into Map(case file -> "pass" | "FAIL"). Windows checks its cases about names in a test of their own, which waits when core's name rule is at another release than the cases. */
const readers = {
  web: (log) => [...log.matchAll(/(✔|✖) core case (\S+\.json) resolves to its expect/g)].map((m) => [m[2], m[1] === "✔"]),
  windows: (log) => [...log.matchAll(/\b(Passed|Failed) Ouro\.Tests\.A2UITests\.(?:Each_case_resolves_to_its_expect|Each_case_about_names_does_too_once_the_name_rule_is_at_its_release)\(name: "([^"]+\.json)"\)/g)].map((m) => [m[2], m[1] === "Passed"]),
  apple: (log) => [...log.matchAll(/(◇|✘) Test case passing 1 argument name → "([^"]+\.json)" to resolvesToExpect\(_:\) (started|failed)/g)].map((m) => [m[2], m[3] === "started"]),
  android: (log) => [...log.matchAll(/\| (\S+\.json) \| (pass|FAIL) \|/g)].map((m) => [m[1], m[2] === "pass"]),
};

export function parseCases(kit, log) {
  const out = new Map();
  for (const [name, passed] of readers[kit](log)) out.set(name, (out.get(name) ?? true) && passed);
  return out;
}

/** Component spec cases: Android's log names each as `| <spec>/<case id> | pass |`, Windows' as `Passed Ouro.Claims.Each_spec_case_holds(name: "<spec>/<case id>")`; the other kits name none, so their columns are "-". */
const componentReaders = {
  android: (log) => [...log.matchAll(/\| ([a-z][a-z-]*\/[a-z][a-z0-9-]*) \| (pass|FAIL) \|/g)].map((m) => [m[1], m[2] === "pass"]),
  windows: (log) => [...log.matchAll(/\b(Passed|Failed) Ouro\.Claims\.Each_spec_case_holds\(name: "([^"]+)"\)/g)].map((m) => [m[2], m[1] === "Passed"]),
};
const componentJobs = { android: /^build$/, windows: /^windows$/ };

export function parseComponentCases(kit, log) {
  const out = new Map();
  for (const [name, passed] of componentReaders[kit](log)) out.set(name, (out.get(name) ?? true) && passed);
  return out;
}

/** Behaviour cases: every kit that replays a spec's behaviour prints `behaviour <spec>/<case id>: pass` or `behaviour <spec>/<case id>: FAIL: <first difference>`. */
export function parseBehaviour(log) {
  const out = new Map();
  for (const m of log.matchAll(/\bbehaviour ([a-z][a-z-]*\/[a-z][a-z0-9-]*): (pass|FAIL)\b/g)) out.set(m[1], (out.get(m[1]) ?? true) && m[2] === "pass");
  return out;
}

/** The CI jobs whose log has a kit's behaviour lines: web's come from the Vitest shards, `browser (1/18)`, and their fallback. */
export const behaviourJobs = { web: /^browser (fallback )?\(/, apple: /^(?:Build, test, DocC and gallery|Gallery UI shard \d+ of \d+ on iPhone\b)/, windows: /^windows$/, android: /^build$/ };

export const componentSpecs = ["tabs", "tab-bar", "sidebar", "checkbox", "text-field", "switch", "select", "field", "message", "reaction-bar", "message-list", "composer", "table", "sheet"];
export const behaviourSpecs = ["button", "switch", "select", "dialog", "sheet"];

/** One row per core case, one column per kit: pass, FAIL, or "-" where that kit's log names no such case. With `commits`, the first row says which commit each column's results are from. */
export function caseTable(caseNames, results, commits, unread = {}) {
  const names = Object.keys(results);
  return ["| Case | " + names.join(" | ") + " |", "|---|" + names.map(() => "---|").join(""),
    ...(commits ? ["| Commit | " + names.map((k) => commits[k] || "-").join(" | ") + " |"] : []),
    ...caseNames.map((c) => `| ${c} | ` + names.map((k) => results[k].get(c) === false ? "FAIL" : unread[k] ? "unread" : results[k].has(c) ? "pass" : "-").join(" | ") + " |")].join("\n");
}

export function behaviourCaseNames(coreRoot, specs) {
  return specs.flatMap((spec) => (JSON.parse(readFileSync(join(coreRoot, "standard/hx/components", `${spec}.spec.json`), "utf8")).behaviour ?? []).map((c) => `${spec}/${c.id}`));
}

export function componentCaseNames(coreRoot, specs) {
  return specs.flatMap((spec) => JSON.parse(readFileSync(join(coreRoot, "standard/hx/components", `${spec}.spec.json`), "utf8")).cases.map((c) => `${spec}/${c.id}`));
}

/**
 * The runs to look for main's results in, newest commit first: main's own run on a commit, then the merge queue's on the
 * same commit. Web's push to main skips the tests its queue already passed there (scripts/ci-proof.mjs), and when it
 * does run them, its own results count.
 */
export function testedRuns(mainRuns, queueRuns = []) {
  return mainRuns.filter((run) => run.conclusion).flatMap((run) => [run, ...queueRuns.filter((queued) => queued.headSha === run.headSha)]);
}

const failed = (job) => ["failure", "timed_out"].includes(job.conclusion);

/**
 * The runs whose jobs named by `pattern` ran, newest commit first, each with those jobs (a skipped job tested nothing).
 * A commit with a run GitHub will not list the jobs of is left out: another run's pass there could hide a failure.
 */
function* runsWith(from, k, pattern) {
  const unknown = new Set();
  for (const run of from.runs(k)) {
    if (unknown.has(run.headSha)) continue;
    const all = from.jobs(k, run);
    if (!all) unknown.add(run.headSha);
    const jobs = (all ?? []).filter((job) => pattern.test(job.name) && job.conclusion !== "skipped");
    if (jobs.length > 0) yield { run, jobs };
  }
}

/** GitHub's side of the grid, each answer read once. A list or a log that cannot be read is named on stderr, since in the tables it looks like a kit with no results. */
export function source(gh, readLog, say = console.error) {
  const kept = new Map();
  const once = (key, what, read, otherwise) => {
    if (!kept.has(key)) {
      try {
        kept.set(key, read());
      } catch (error) {
        say(`Could not read ${what}, so the grid may show an older result or a dash: ${error.message}`);
        kept.set(key, otherwise);
      }
    }
    return kept.get(key);
  };
  const list = (repo, ...filter) => once(`${repo} ${filter}`, `${repo}'s CI runs (${filter.join(" ")})`, () => gh("run", "list", "-R", repo, "-w", "CI", ...filter, "--json", "databaseId,conclusion,headSha,url"), []);
  return {
    runs: (k) => testedRuns(list(k.repo, "-b", "main", "-L", "50"), k.queue ? list(k.repo, "-e", "merge_group", "-s", "success", "-L", "100") : []),
    jobs: (k, run) => once(`${k.repo} ${run.databaseId}`, `the jobs of ${run.url}`, () => gh("run", "view", String(run.databaseId), "-R", k.repo, "--json", "jobs").jobs, null),
    log: (k, job) => once(`${k.repo} job ${job.databaseId}`, `the log of ${k.repo}'s job ${job.name}`, () => readLog(k.repo, job.databaseId), null),
  };
}

/** Apple runs behaviour cases on the Mac and on iPhone shards, which can be skipped independently. */
export function appleBehaviour(from, kit) {
  const selected = new Map();
  const logs = new Map();
  let phoneKeys;
  const reasons = [];
  for (const run of from.runs(kit)) {
    const all = from.jobs(kit, run);
    if (!all) {
      reasons.push(`Jobs unread: ${run.url}`);
      break;
    }
    const phone = all.filter((job) => /^Gallery UI shard \d+ of \d+ on iPhone\b/.test(job.name));
    const key = (job) => job.name.match(/^Gallery UI shard (\d+ of \d+) on iPhone\b/)?.[1];
    if (!phoneKeys && phone.length) {
      const total = Number(key(phone[0]).split(" of ")[1]);
      if (total < 1 || total > 256) {
        reasons.push(`Invalid iPhone shard count: ${run.url}`);
        break;
      }
      phoneKeys = new Set(Array.from({ length: total }, (_, i) => `${i + 1} of ${total}`));
    }
    const candidates = [
      ...all.filter((job) => /^Build, test, DocC and gallery/.test(job.name)).map((job) => ["mac", job]),
      ...phone.filter((job) => phoneKeys.has(key(job))).map((job) => [key(job), job]),
    ];
    const groups = new Map();
    for (const [id, job] of candidates) {
      if (job.conclusion === "skipped") continue;
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(job);
    }
    for (const [id, jobs] of groups) {
      if (selected.has(id)) continue;
      const tested = jobs.filter((job) => {
        if (job.conclusion !== "failure") return true;
        const log = from.log(kit, job);
        logs.set(job, log);
        return log === null || parseBehaviour(log).size > 0;
      });
      if (tested.length) selected.set(id, { run, jobs: tested });
    }
    if (selected.has("mac") && phoneKeys && [...phoneKeys].every((id) => selected.has(id))) break;
  }
  if (!selected.has("mac")) reasons.push("No completed Mac job found");
  if (!phoneKeys || [...phoneKeys].some((id) => !selected.has(id))) reasons.push("No completed iPhone job found");
  const results = new Map();
  const provenance = {};
  const shas = new Set();
  for (const { run, jobs } of selected.values()) {
    const origin = { sha: run.headSha.slice(0, 7), commit: run.headSha, url: run.url };
    shas.add(origin.sha);
    for (const job of jobs) {
      if (!["success", "failure", "timed_out"].includes(job.conclusion)) {
        reasons.push(`Job ${job.name} did not finish: ${run.url}`);
        continue;
      }
      if (job.conclusion === "timed_out") reasons.push(`Job ${job.name} timed out: ${run.url}`);
      const log = logs.has(job) ? logs.get(job) : from.log(kit, job);
      if (log === null) {
        reasons.push(`Log unread for ${job.name}: ${run.url}`);
        continue;
      }
      for (const [name, passed] of parseBehaviour(log)) {
        if (!passed || !results.has(name)) provenance[name] = origin;
        results.set(name, (results.get(name) ?? true) && passed);
      }
    }
  }
  const read = reasons.length === 0;
  const first = selected.values().next().value?.run;
  return {
    read, results: read ? results : new Map([...results].filter(([, passed]) => !passed)),
    sha: [...shas].join(" / "), commit: first?.headSha, url: first?.url, provenance, reason: reasons.join("; "),
  };
}

/** The newest main commit where a job named by `k.job` failed or all of them passed. */
export function latestMain(from, k) {
  for (const { run, jobs } of runsWith(from, k, k.job)) {
    const result = jobs.some(failed) ? "failure" : jobs.every((job) => job.conclusion === "success") ? "success" : "";
    if (result) return { result, url: run.url, sha: run.headSha.slice(0, 7) };
  }
  return { result: "unknown", url: "", sha: "" };
}

/** How many runs with such a job are read before a kit counts as printing no such case, since each costs its logs. */
const LOOK = 5;

/**
 * The results `parse` reads from the logs of the jobs `pattern` names, on the newest main commit that has any. A case
 * that failed in one job failed. One case can be in several jobs' logs (each engine's), so its pass counts only when
 * every one of the jobs finished and could be read; its failure always does.
 */
export function latestResults(from, k, pattern, parse) {
  let looked = 0;
  for (const { run, jobs } of runsWith(from, k, pattern)) {
    if (looked++ === LOOK) break;
    const results = new Map();
    let whole = true;
    for (const job of jobs) {
      const log = failed(job) || job.conclusion === "success" ? from.log(k, job) : null;
      whole &&= log !== null && job.conclusion !== "timed_out";
      for (const [name, passed] of parse(log ?? "")) results.set(name, (results.get(name) ?? true) && passed);
    }
    const shown = whole ? results : new Map([...results].filter(([, passed]) => !passed));
    if (shown.size > 0) return { results: shown, sha: run.headSha.slice(0, 7) };
  }
  return { results: new Map(), sha: "" };
}

/**
 * One job's log, from the address that holds only that job's. `gh run view --job --log` downloads the whole run's logs
 * first, which breaks off partway on web's runs of over 100 jobs, so it is only the last resort: an older `gh` does not
 * know `--allow-escape-sequences`, which a newer one needs to print a log with colours.
 */
export function jobLog(repo, id, run = (args) => execFileSync("gh", args, { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "ignore"] })) {
  const own = ["api", "--allow-escape-sequences", `repos/${repo}/actions/jobs/${id}/logs`];
  for (const args of [own, own]) {
    try {
      return run(args);
    } catch {
      continue;
    }
  }
  return run(["run", "view", "--job", String(id), "-R", repo, "--log"]);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [coreRoot, ...roots] = process.argv.slice(2);
  const coreDir = join(coreRoot, "standard/hx/a2ui/conformance/cases");
  const from = source((...args) => JSON.parse(execFileSync("gh", args, { encoding: "utf8" })), jobLog);
  const print = (caseNames, shown, pattern, parse, behaviour = false) => {
    const found = shown.map((k) => [k.kit, behaviour && k.kit === "apple" ? appleBehaviour(from, k) : latestResults(from, k, pattern(k), (log) => parse(k, log))]);
    console.log("\n" + caseTable(caseNames, Object.fromEntries(found.map(([kit, { results }]) => [kit, results])), Object.fromEntries(found.map(([kit, { sha }]) => [kit, sha])), Object.fromEntries(found.map(([kit, result]) => [kit, result.read === false]))));
  };
  const rows = kits.map((k, i) => ({ kit: k.kit, ...sameCases(coreDir, join(roots[i], k.dir)), ...latestMain(from, k) }));
  console.log(["| Kit | Cases identical to core | Latest main CI jobs running them | Commit |", "|---|---|---|---|",
    ...rows.map((r) => `| ${r.kit} | ${r.same}/${r.cases} | ${r.url ? `[${r.result}](${r.url})` : r.result} | ${r.sha || "-"} |`)].join("\n"));
  print(readdirSync(coreDir).filter((f) => f.endsWith(".json")).sort(), kits, (k) => k.job, (k, log) => parseCases(k.kit, log));
  print(componentCaseNames(coreRoot, componentSpecs), kits.filter((k) => k.kit in componentJobs), (k) => componentJobs[k.kit], (k, log) => parseComponentCases(k.kit, log));
  print(behaviourCaseNames(coreRoot, behaviourSpecs), kits, (k) => behaviourJobs[k.kit], (_k, log) => parseBehaviour(log), true);
}
