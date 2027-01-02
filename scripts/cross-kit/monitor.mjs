import { execFileSync } from "node:child_process";
import { Buffer } from "node:buffer";
import { appendFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  appleBehaviour, behaviourCaseNames, behaviourJobs, behaviourSpecs, componentCaseNames, componentSpecs, jobLog, kits,
  latestMain, parseBehaviour, parseCases, parseComponentCases, sameCases, source,
} from "./table.mjs";

const repo = "ourostack/ouro-ui";
const statusMarker = "<!-- cross-kit-grid -->";
const statePattern = /<!-- cross-kit-seen ([A-Za-z0-9_-]+) -->/;
const faultMarker = (key) => `<!-- cross-kit-fault ${Buffer.from(key).toString("base64url")} -->`;

export function readCurrent(from, kit, pattern, parse) {
  for (const run of from.runs(kit)) {
    const all = from.jobs(kit, run);
    if (!all) return { read: false, reason: `Jobs unread: ${run.url}` };
    const jobs = all.filter((job) => pattern.test(job.name) && job.conclusion !== "skipped");
    if (!jobs.length) continue;
    const results = new Map();
    const unread = [];
    for (const job of jobs) {
      if (!["success", "failure", "timed_out"].includes(job.conclusion)) {
        unread.push(`Job ${job.name} did not finish: ${run.url}`);
        continue;
      }
      if (job.conclusion === "timed_out") unread.push(`Job ${job.name} timed out: ${run.url}`);
      const log = from.log(kit, job);
      if (log === null) {
        unread.push(`Log unread for ${job.name}: ${run.url}`);
        continue;
      }
      for (const [name, passed] of parse(log)) results.set(name, (results.get(name) ?? true) && passed);
    }
    const provenance = { sha: run.headSha.slice(0, 7), commit: run.headSha, url: run.url };
    if (unread.length) return { read: false, results: new Map([...results].filter(([, passed]) => !passed)), reason: unread.join("; "), ...provenance };
    return { read: true, results, ...provenance };
  }
  return { read: false, reason: "No completed matching CI jobs found" };
}

export function decide(tables, previous) {
  const seen = globalThis.structuredClone(previous);
  const faults = [];
  for (const { kind, names, columns } of tables) {
    seen[kind] ??= {};
    for (const kit of Object.keys(seen[kind])) seen[kind][kit] = seen[kind][kit].filter((name) => names.includes(name));
    for (const [kit, column] of Object.entries(columns)) {
      const old = new Set(seen[kind][kit] ?? []);
      const results = column.results ?? new Map();
      const current = new Set([...old, ...[...results.keys()].filter((name) => names.includes(name))]);
      if (!column.read && ![...results].some(([name, passed]) => !passed && current.has(name))) continue;
      seen[kind][kit] = [...current].sort();
      for (const name of names) {
        const value = results.get(name);
        const result = value === false ? "FAIL" : column.read && value === undefined && old.has(name) ? "missing" : "";
        if (result) faults.push({ key: JSON.stringify([kind, kit, name]), kind, kit, name, result });
      }
    }
  }
  return { seen, faults };
}

export function reconcile(faults, issues) {
  return faults.map((fault) => {
    const existing = issues.find((issue) => issue.body?.includes(faultMarker(fault.key)));
    return { fault, number: existing?.number, reopen: existing?.state === "closed" };
  });
}

export function reportFailure(allIssues, save, runUrl) {
  const key = JSON.stringify(["monitor"]);
  const existing = allIssues.find((issue) => issue.body?.includes(faultMarker(key)));
  return save(existing?.number, "Cross-kit grid could not run",
    `${faultMarker(key)}\nThe cross-kit grid could not be updated. Check [the workflow run](${runUrl}).`,
    existing?.state === "closed" ? "open" : undefined);
}

export function render(tables) {
  return tables.map(({ kind, names, columns }) => {
    const allNames = [...names].sort();
    const entries = Object.entries(columns);
    let table = [
      `| Case | ${entries.map(([kit]) => kit).join(" | ")} |`,
      `|---|${entries.map(() => "---|").join("")}`,
      `| Commit | ${entries.map(([, column]) => column.read ? column.sha : "unread").join(" | ")} |`,
      ...allNames.map((name) => `| ${name} | ${entries.map(([, column]) => column.results?.get(name) === false ? "FAIL" : !column.read ? "unread" : column.results.has(name) ? "pass" : "-").join(" | ")} |`),
    ].join("\n");
    for (const [kit, column] of Object.entries(columns)) {
      if (!column.read) table += `\n\n${kit}: unread (${column.reason}).`;
    }
    return `## ${kind}\n\n${table}`;
  }).join("\n\n");
}

function gh(...args) {
  return execFileSync("gh", args, { encoding: "utf8", maxBuffer: 1 << 28 });
}

function api(...args) {
  return JSON.parse(gh("api", ...args));
}

export function monitorIssues(pages) {
  return pages.flat().filter((issue) => !issue.pull_request && issue.user?.login === "github-actions[bot]");
}

function issues() {
  return monitorIssues(api("--paginate", "--slurp", `repos/${repo}/issues?state=all&per_page=100`));
}

export function writeIssue(number, title, body, state, call = api) {
  const args = number
    ? ["--method", "PATCH", `repos/${repo}/issues/${number}`, "-f", `body=${body}`]
    : ["--method", "POST", `repos/${repo}/issues`, "-f", `title=${title}`, "-f", `body=${body}`];
  if (number && state) args.push("-f", `state=${state}`);
  const issue = call(...args);
  // GitHub ignores a state given while creating an issue.
  return !number && state === "closed" ? writeIssue(issue.number, title, body, state, call) : issue;
}

export function readHistory(from, kit, pattern, parse, names) {
  const found = new Set();
  let looked = 0;
  for (const run of from.runs(kit)) {
    const all = from.jobs(kit, run);
    if (!all) break;
    const jobs = all.filter((job) => pattern.test(job.name) && ["success", "failure"].includes(job.conclusion));
    if (!jobs.length) continue;
    for (const job of jobs) {
      const log = from.log(kit, job);
      if (log !== null) for (const name of parse(log).keys()) if (names.includes(name)) found.add(name);
    }
    if (++looked === 50 || names.every((name) => found.has(name))) break;
  }
  return [...found].sort();
}

export function collectResults(groups, sources, warnings, bootstrap) {
  const tables = groups.map(({ kind, names, shown, pattern, parse }) => ({
    kind, names, columns: Object.fromEntries(shown.map((kit) => [kit.kit, kit.kit === "apple" && kind === "Behaviour" ? appleBehaviour(sources[kit.kit], kit) : readCurrent(sources[kit.kit], kit, pattern(kit), (log) => parse(kit, log))])),
  }));
  const currentWarnings = globalThis.structuredClone(warnings);
  for (const table of tables) {
    for (const [kit, column] of Object.entries(table.columns)) {
      if (currentWarnings[kit].length) table.columns[kit] = { ...column, read: false, results: new Map([...(column.results ?? [])].filter(([, passed]) => !passed)), reason: currentWarnings[kit].join("; ") };
    }
  }
  const history = {};
  if (bootstrap) {
    for (const { kind, names, shown, pattern, parse } of groups) {
      history[kind] = Object.fromEntries(shown.map((kit) => [kit.kit, readHistory(sources[kit.kit], kit, pattern(kit), (log) => parse(kit, log), names)]));
    }
  }
  return { tables, history, warnings: currentWarnings };
}

const cardCases = (coreRoot) => join(coreRoot, "standard/hx/a2ui/conformance/cases");

/** What the scheduled grid lists for a checkout of core: each kind's cases, the kits that show it and how to read their logs. */
export function gridGroups(coreRoot) {
  const coreDir = cardCases(coreRoot);
  const componentJobs = { windows: /^windows$/, android: /^build$/ };
  return [
    { kind: "Cards", names: readdirSync(coreDir).filter((file) => file.endsWith(".json")).sort(), shown: kits, pattern: (kit) => kit.job, parse: (kit, log) => parseCases(kit.kit, log) },
    { kind: "Components", names: componentCaseNames(coreRoot, componentSpecs), shown: kits.filter((kit) => kit.kit in componentJobs), pattern: (kit) => componentJobs[kit.kit], parse: (kit, log) => parseComponentCases(kit.kit, log) },
    { kind: "Behaviour", names: behaviourCaseNames(coreRoot, behaviourSpecs), shown: kits, pattern: (kit) => behaviourJobs[kit.kit], parse: (_kit, log) => parseBehaviour(log) },
  ];
}

function collect(coreRoot, roots, bootstrap) {
  const warnings = {};
  const sources = Object.fromEntries(kits.map((kit) => {
    const messages = warnings[kit.kit] = [];
    return [kit.kit, source((...args) => JSON.parse(gh(...args)), jobLog, (message) => messages.push(message))];
  }));
  const groups = gridGroups(coreRoot);
  const rows = kits.map((kit, i) => ({ kit: kit.kit, ...sameCases(cardCases(coreRoot), join(roots[i], kit.dir)), ...latestMain(sources[kit.kit], kit) }));
  const result = collectResults(groups, sources, warnings, bootstrap);
  const summary = ["| Kit | Cases identical to core | Latest main CI jobs running them | Commit |", "|---|---|---|---|",
    ...rows.map((row) => `| ${row.kit} | ${row.same}/${row.cases} | ${result.warnings[row.kit].length ? "unread" : row.url ? `[${row.result}](${row.url})` : row.result} | ${row.sha || "-"} |`)].join("\n");
  return { summary, tables: result.tables, history: result.history };
}

export function publish(allIssues, collectGrid, save, summaryFile) {
  const status = allIssues.find((issue) => issue.body?.includes(statusMarker));
  const encoded = status?.body?.match(statePattern)?.[1];
  if (status && !encoded) throw new Error("The cross-kit grid issue has lost its history; restore it before running again");
  const stored = encoded ? JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) : { seen: {}, bootstrap: true };
  const { summary, tables, history } = collectGrid(stored.bootstrap);
  const previous = globalThis.structuredClone(stored.seen);
  for (const [kind, columns] of Object.entries(history)) {
    previous[kind] ??= {};
    for (const [kit, names] of Object.entries(columns)) previous[kind][kit] = [...new Set([...(previous[kind][kit] ?? []), ...names])];
  }
  const { seen, faults } = decide(tables, previous);
  const output = `${summary}\n\n${render(tables)}`;
  const bootstrap = stored.bootstrap && tables.some((table) => Object.values(table.columns).some((column) => !column.read));
  const state = Buffer.from(JSON.stringify({ seen, bootstrap })).toString("base64url");
  const body = `${statusMarker}\n<!-- cross-kit-seen ${state} -->\nLatest cross-kit grid, updated by [the scheduled workflow](https://github.com/${repo}/actions/workflows/cross-kit.yml). It stays closed because it asks for no work: a failing case gets its own open issue.\n\n${output}`;
  if (summaryFile) appendFileSync(summaryFile, `# Cross-kit grid\n\n${output}\n`);
  const saved = save(status?.number, "Cross-kit grid", body, "closed");
  for (const { fault, number, reopen } of reconcile(faults, allIssues)) {
    const marker = faultMarker(fault.key);
    const kit = kits.find((entry) => entry.kit === fault.kit);
    const column = tables.find((table) => table.kind === fault.kind).columns[fault.kit];
    const origin = column.provenance?.[fault.name] ?? column;
    const issueBody = `${marker}\n${fault.kit} ([${kit.repo}](https://github.com/${kit.repo})) ${fault.kind} case \`${fault.name}\`: **${fault.result}**.\n\nRun: ${origin.url}\nCommit: \`${origin.commit}\`\n\nSee the [latest cross-kit grid](https://github.com/${repo}/issues/${saved.number}).`;
    save(number, `Cross-kit: ${fault.kit} ${fault.kind} ${fault.name}`, issueBody, reopen ? "open" : undefined);
  }
}

function main() {
  const [coreRoot, ...roots] = process.argv.slice(2);
  if (coreRoot === "--report-failure") {
    const run = /^\d+$/.test(process.env.GITHUB_RUN_ID ?? "") ? process.env.GITHUB_RUN_ID : "";
    reportFailure(issues(), writeIssue, run ? `https://github.com/${repo}/actions/runs/${run}` : `https://github.com/${repo}/actions/workflows/cross-kit.yml`);
    return;
  }
  if (!coreRoot || roots.length !== kits.length) throw new Error("usage: node scripts/cross-kit/monitor.mjs <core> <web> <apple> <windows> <android>");
  publish(issues(), (bootstrap) => collect(coreRoot, roots, bootstrap), writeIssue, process.env.GITHUB_STEP_SUMMARY);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
