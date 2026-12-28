import { execFileSync } from "node:child_process";
import { appendFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  behaviourCaseNames, behaviourJobs, caseTable, componentCaseNames, jobLog, kits,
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
    for (const job of jobs) {
      if (!["success", "failure"].includes(job.conclusion)) {
        return { read: false, reason: `Job ${job.name} did not finish: ${run.url}` };
      }
      const log = from.log(kit, job);
      if (log === null) return { read: false, reason: `Log unread for ${job.name}: ${run.url}` };
      for (const [name, passed] of parse(log)) results.set(name, (results.get(name) ?? true) && passed);
    }
    return { read: true, results, sha: run.headSha.slice(0, 7), url: run.url };
  }
  return { read: false, reason: "No completed matching CI jobs found" };
}

export function decide(tables, previous) {
  const seen = structuredClone(previous);
  const faults = [];
  for (const { kind, names, columns } of tables) {
    seen[kind] ??= {};
    for (const [kit, column] of Object.entries(columns)) {
      const old = new Set(previous[kind]?.[kit] ?? []);
      if (!column.read) continue;
      const current = new Set([...old, ...column.results.keys()]);
      seen[kind][kit] = [...current].sort();
      for (const name of new Set([...names, ...old])) {
        const value = column.results.get(name);
        const result = value === false ? "FAIL" : value === undefined && old.has(name) ? "missing" : "";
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

export function render(tables, seen) {
  return tables.map(({ kind, names, columns }) => {
    const allNames = [...new Set([...names, ...Object.values(seen[kind] ?? {}).flat()])].sort();
    const results = Object.fromEntries(Object.entries(columns).map(([kit, column]) => [kit, column.read ? column.results : new Map()]));
    let table = caseTable(allNames, results, Object.fromEntries(Object.entries(columns).map(([kit, column]) => [kit, column.read ? column.sha : "unread"])));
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

function issues() {
  return api("--paginate", "--slurp", `repos/${repo}/issues?state=all&per_page=100`)
    .flat().filter((issue) => !issue.pull_request);
}

function writeIssue(number, title, body, reopen = false) {
  const args = number
    ? ["--method", "PATCH", `repos/${repo}/issues/${number}`, "-f", `body=${body}`]
    : ["--method", "POST", `repos/${repo}/issues`, "-f", `title=${title}`, "-f", `body=${body}`];
  if (reopen) args.push("-f", "state=open");
  return api(...args);
}

function collect(coreRoot, roots) {
  const warnings = {};
  const sources = Object.fromEntries(kits.map((kit) => {
    const messages = warnings[kit.kit] = [];
    return [kit.kit, source((...args) => JSON.parse(gh(...args)), jobLog, (message) => messages.push(message))];
  }));
  const coreDir = join(coreRoot, "standard/hx/a2ui/conformance/cases");
  const componentJobs = { windows: /^windows$/, android: /^build$/ };
  const groups = [
    { kind: "Cards", names: readdirSync(coreDir).filter((file) => file.endsWith(".json")).sort(), shown: kits, pattern: (kit) => kit.job, parse: (kit, log) => parseCases(kit.kit, log) },
    { kind: "Components", names: componentCaseNames(coreRoot, ["tabs", "tab-bar", "sidebar", "checkbox", "text-field", "switch", "select", "field", "message", "reaction-bar", "message-list", "composer", "table"]), shown: kits.filter((kit) => kit.kit in componentJobs), pattern: (kit) => componentJobs[kit.kit], parse: (kit, log) => parseComponentCases(kit.kit, log) },
    { kind: "Behaviour", names: behaviourCaseNames(coreRoot, ["button", "switch", "select", "dialog"]), shown: kits, pattern: (kit) => behaviourJobs[kit.kit], parse: (_kit, log) => parseBehaviour(log) },
  ];
  const rows = kits.map((kit, i) => ({ kit: kit.kit, ...sameCases(coreDir, join(roots[i], kit.dir)), ...latestMain(sources[kit.kit], kit) }));
  const tables = groups.map(({ kind, names, shown, pattern, parse }) => ({
    kind, names, columns: Object.fromEntries(shown.map((kit) => [kit.kit, readCurrent(sources[kit.kit], kit, pattern(kit), (log) => parse(kit, log))])),
  }));
  for (const table of tables) {
    for (const [kit, column] of Object.entries(table.columns)) {
      if (warnings[kit].length) table.columns[kit] = { read: false, reason: warnings[kit].join("; ") };
    }
  }
  const summary = ["| Kit | Cases identical to core | Latest main CI jobs running them | Commit |", "|---|---|---|---|",
    ...rows.map((row) => `| ${row.kit} | ${row.same}/${row.cases} | ${row.url ? `[${row.result}](${row.url})` : row.result} | ${row.sha || "-"} |`)].join("\n");
  return { summary, tables };
}

function main() {
  const [coreRoot, ...roots] = process.argv.slice(2);
  if (!coreRoot || roots.length !== kits.length) throw new Error("usage: node scripts/cross-kit/monitor.mjs <core> <web> <apple> <windows> <android>");
  const allIssues = issues();
  const status = allIssues.find((issue) => issue.body?.includes(statusMarker));
  const encoded = status?.body?.match(statePattern)?.[1];
  if (status && !encoded) throw new Error("The cross-kit grid issue has lost its history; restore it before running again");
  const previous = encoded ? JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) : {};
  const { summary, tables } = collect(coreRoot, roots);
  const { seen, faults } = decide(tables, previous);
  const output = `${summary}\n\n${render(tables, seen)}`;
  const state = Buffer.from(JSON.stringify(seen)).toString("base64url");
  const body = `${statusMarker}\n<!-- cross-kit-seen ${state} -->\nLatest cross-kit grid, updated by [the scheduled workflow](https://github.com/${repo}/actions/workflows/cross-kit.yml).\n\n${output}`;
  writeIssue(status?.number, "Cross-kit grid", body, status?.state === "closed");
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `# Cross-kit grid\n\n${output}\n`);
  for (const { fault, number, reopen } of reconcile(faults, allIssues)) {
    const marker = faultMarker(fault.key);
    const issueBody = `${marker}\n${fault.kit} ${fault.kind} case \`${fault.name}\`: **${fault.result}**.\n\nSee the [latest cross-kit grid](https://github.com/${repo}/issues/${status?.number ?? "?"}) and its workflow run for details.`;
    writeIssue(number, `Cross-kit: ${fault.kit} ${fault.kind} ${fault.name}`, issueBody, reopen);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
