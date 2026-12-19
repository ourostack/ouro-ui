// The proof a release needs after main's install-github failed (#6855), judged by trusted code from what an isolated
// job's installs left behind (scripts/install-test.sh github with OURO_GITHUB_REF and OURO_INSTALL_EVIDENCE).
//
// A release goes on past a failed install-github only for an incompatibility recorded in
// .github/release-pin-incompatibility.json: the issue, the pinned release and the commit its tag names, the
// @base-ui/react an app gets today, and the exact type errors the pinned release shows. Delete the file once the
// fixed release is main's pin, and a failed install-github stops every release again.
//
//   node scripts/release-proof.mjs incident <file> <pin> <pin-sha>      the record applies to this pin, or exit 1
//   node scripts/release-proof.mjs check <evidence> <file> <pin> <pin-sha> <candidate-ref> <candidate-sha>
//                                                                        both installs show what the record needs, or exit 1
//   node scripts/release-proof.mjs diagnostic <log> <file> <pin>         main's failed install-github, read from its job's
//                                                                        log, failed at the pin's type check exactly as
//                                                                        recorded, or exit 1
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const REPO = "ourostack/ouro-ui";
const SHA = /^[0-9a-f]{40}$/;
const MAX_BUFFER = 64 * 1024 * 1024;

/** What is wrong with an incident record for this pin and the commit its tag names; none when it applies. */
export function incidentProblems(incident, pin, pinSha) {
  const problems = [];
  if (!Number.isInteger(incident?.issue) || incident.issue <= 0) problems.push("the record names no issue");
  if (incident?.pin !== pin) problems.push(`the record is for ${incident?.pin}, not the pin ${pin}`);
  if (!SHA.test(incident?.sha ?? "") || incident.sha !== pinSha) problems.push(`the record's commit ${incident?.sha} is not ${pin}'s ${pinSha}`);
  if (!/^\d+\.\d+\.\d+$/.test(incident?.baseUi ?? "")) problems.push("the record names no exact @base-ui/react version");
  if (!Array.isArray(incident?.errors) || incident.errors.length === 0 || incident.errors.some((line) => typeof line !== "string" || !TS_ERROR.test(line))) {
    problems.push("the record lists no type errors, or a line that is no type error");
  }
  return problems;
}

/** A TypeScript diagnostic, wherever it starts on its line: `file(1,2): error TS2322: …` or a bare `error TS6053: …`. */
const TS_ERROR = /(?:^|\s)error TS\d+:/;

/** The type errors a tsc output shows, each line once. */
export const typeErrors = (output) => [...new Set(output.split("\n").map((line) => line.trim()).filter((line) => TS_ERROR.test(line)))];

/**
 * How an install ended: the exit status install-test.sh recorded for itself, and the status the prove job saw for the
 * whole command (`outer`, from outside any timeout), which must agree. A missing or unreadable status, a timeout (124)
 * or a signal (128 and over) is no outcome.
 */
export function outcome(read) {
  const status = (name) => {
    const text = (read(name) ?? "").trim();
    return /^\d+$/.test(text) ? Number(text) : undefined;
  };
  const exit = status("exit");
  const outer = status("outer");
  if (exit === undefined || outer === undefined) return { problem: `no exit status was recorded (exit ${read("exit")?.trim() ?? "missing"}, outer ${read("outer")?.trim() ?? "missing"})` };
  if (outer === 124 || outer >= 128) return { problem: `the install was stopped from outside (status ${outer})` };
  if (exit !== outer) return { problem: `the install recorded exit ${exit}, but the command ended ${outer}` };
  return { exit, stage: (read("stage") ?? "").trim() };
}

/**
 * The files an install of `items` reads from the repository at `sha`: every file of those items and of every
 * same-repo registryDependency they pull in, as raw.githubusercontent.com URLs, and registry.json itself.
 */
export function expectedReads(registry, items, sha) {
  const base = `https://raw.githubusercontent.com/${REPO}/${sha}/`;
  return new Set([`${base}registry.json`, ...installedItems(registry, items).flatMap((item) => (item.files ?? []).map((file) => `${base}${file.path}`))]);
}

/** `items` and every same-repo registryDependency they pull in, as registry entries. */
function installedItems(registry, items) {
  const byName = new Map(registry.items.map((item) => [item.name, item]));
  const seen = new Map();
  const queue = [...items];
  while (queue.length > 0) {
    const name = queue.shift();
    if (seen.has(name)) continue;
    const item = byName.get(name);
    if (!item) throw new Error(`registry.json has no item ${name}`);
    seen.set(name, item);
    for (const dep of item.registryDependencies ?? []) if (dep.startsWith(`${REPO}/`)) queue.push(dep.slice(REPO.length + 1).replace(/#.*$/, ""));
  }
  return [...seen.values()];
}

/**
 * The app folder an alias of components.json names, through the app's tsconfig paths (`~/*` to `./src/*` makes
 * `~/components` `src/components`), or undefined when no path maps it.
 */
function aliasDir(alias, paths) {
  if (typeof alias !== "string") return undefined;
  for (const [pattern, targets] of Object.entries(paths)) {
    const to = Array.isArray(targets) ? targets[0] : undefined;
    if (typeof to !== "string") continue;
    const star = pattern.endsWith("/*") && to.endsWith("/*");
    const from = star ? pattern.slice(0, -1) : pattern;
    if (star ? alias.startsWith(from) : alias === pattern) return `${to.replace(/^\.\//, "").replace(/\*$/, "")}${star ? alias.slice(from.length) : ""}`.replace(/\/$/, "");
  }
  return undefined;
}

/**
 * What is missing from the app after the add: every file of `items` and of the same-repo dependencies they pull in, at
 * the target registry.json gives it, must be there and hold something. `@components/…` and `@lib/…` go under the app's
 * components.json aliases, resolved through its tsconfig paths; a registry `~/…` target is the app's root, whatever the
 * app's own `~` alias means. Downloads alone do not show this: a component can be read and not written. `installed`
 * lists the app's files after the add as "<bytes> <path>", `components` is its components.json and `paths` its tsconfig
 * paths, as JSON.
 */
export function targetProblems(label, installed, components, paths, registry, items) {
  if (installed === undefined) return [`${label}: no list of the app's files after the add was recorded`];
  let aliases;
  try {
    aliases = JSON.parse(components ?? "").aliases ?? {};
  } catch {
    return [`${label}: the app's components.json was not recorded`];
  }
  let mapped;
  try {
    mapped = JSON.parse(paths ?? "");
    if (!mapped || typeof mapped !== "object" || Array.isArray(mapped)) throw new Error("not an object");
  } catch {
    return [`${label}: the app's tsconfig paths were not recorded`];
  }
  const sizes = new Map(installed.split("\n").filter(Boolean).map((line) => [line.slice(line.indexOf(" ") + 1), Number(line.slice(0, line.indexOf(" ")))]));
  const problems = [];
  for (const item of installedItems(registry, items)) {
    for (const file of item.files ?? []) {
      const [, scope, rest] = /^(@components|@lib|~)\/(.+)$/.exec(file.target ?? "") ?? [];
      const dir = scope === "~" ? "" : aliasDir(scope === "@components" ? aliases.components : aliases.lib, mapped);
      if (!rest || dir === undefined) {
        problems.push(`${label}: ${item.name}'s ${file.path} has a target, ${JSON.stringify(file.target)}, this app cannot place`);
        continue;
      }
      const path = dir ? `${dir}/${rest}` : rest;
      if (!(sizes.get(path) > 0)) problems.push(`${label}: ${item.name}'s ${file.path} is not installed at ${path}`);
    }
  }
  return problems;
}

/** What is wrong with one arm's evidence: the ref, every raw read, every expected read, the items and @base-ui/react. */
export function armProblems(label, read, registry, sha, baseUi) {
  const problems = [];
  const refs = read("refs");
  if (refs === undefined) return [`${label}: no record of what its ref named`];
  const named = Object.fromEntries(refs.trim().split("\n").map((line) => line.split(" ")));
  if (named.before !== sha) problems.push(`${label}: its ref named ${named.before} before the install, not ${sha}`);
  if (named.after !== sha) problems.push(`${label}: its ref named ${named.after} after the install, not ${sha}`);
  const items = registry.items.filter((item) => item.type === "registry:ui").map((item) => item.name);
  const listed = (read("items") ?? "").trim().split("\n");
  if (listed.join("\n") !== ["ouro-base", ...items].join("\n")) problems.push(`${label}: it added ${listed.length} items, not ouro-base and the ${items.length} components its registry lists`);
  const lines = (read("fetches") ?? "").trim().split("\n").filter(Boolean).map((line) => line.split(" "));
  if (lines.length === 0) problems.push(`${label}: no raw read was recorded`);
  const final = new Map();
  for (const [status, url] of lines) {
    if (url.startsWith(`https://raw.githubusercontent.com/${REPO}/`) && !url.startsWith(`https://raw.githubusercontent.com/${REPO}/${sha}/`)) problems.push(`${label}: read ${url}, not at ${sha}`);
    final.set(url, status);
  }
  for (const [url, status] of final) if (status !== "200") problems.push(`${label}: ${url} ended ${status}`);
  for (const url of expectedReads(registry, ["ouro-base", ...items], sha)) if (final.get(url) !== "200") problems.push(`${label}: ${url} was never read`);
  const version = (read("base-ui") ?? "").trim();
  if (version !== baseUi) problems.push(`${label}: the app had @base-ui/react ${version || "unknown"}, not ${baseUi}`);
  problems.push(...targetProblems(label, read("installed"), read("components.json"), read("paths"), registry, ["ouro-base", ...items]));
  return problems;
}

/** What is wrong with the proof: the pinned release fails exactly as recorded, and the candidate passes cleanly. */
export function proofProblems({ incident, pin, pinSha, candidateSha, readPin, readCandidate, pinRegistry, candidateRegistry }) {
  const problems = [...incidentProblems(incident, pin, pinSha)];
  problems.push(...armProblems(pin, readPin, pinRegistry, pinSha, incident.baseUi));
  // The pin: its add finished, and its type check, and nothing else, failed with TypeScript's exit for diagnostics (1 or 2).
  const pinEnd = outcome(readPin);
  if (pinEnd.problem) problems.push(`${pin}: ${pinEnd.problem}`);
  else if (pinEnd.exit === 0) problems.push(`${pin}: its install passed, so the recorded incompatibility is not shown`);
  else if (pinEnd.stage !== "tsc" || (pinEnd.exit !== 1 && pinEnd.exit !== 2)) problems.push(`${pin}: it ended ${pinEnd.exit} at '${pinEnd.stage}', not with TypeScript's diagnostics at its type check`);
  if (readPin("add") === undefined) problems.push(`${pin}: its add left no output`);
  const tsc = readPin("tsc");
  if (tsc === undefined) problems.push(`${pin}: its type check left no output`);
  const seen = typeErrors(tsc ?? "");
  const recorded = [...incident.errors].sort();
  if (JSON.stringify([...seen].sort()) !== JSON.stringify(recorded)) problems.push(`${pin}: its type errors were ${JSON.stringify(seen)}, not exactly ${JSON.stringify(incident.errors)}`);
  // The candidate: every stage ran, left its output and passed.
  problems.push(...armProblems("the candidate", readCandidate, candidateRegistry, candidateSha, incident.baseUi));
  const candidateEnd = outcome(readCandidate);
  if (candidateEnd.problem) problems.push(`the candidate: ${candidateEnd.problem}`);
  else if (candidateEnd.exit !== 0 || candidateEnd.stage !== "passed") problems.push(`the candidate: it ended ${candidateEnd.exit} at '${candidateEnd.stage}', not passed`);
  for (const stage of ["add", "tsc", "build", "runtime"]) if (readCandidate(stage) === undefined) problems.push(`the candidate: its ${stage} left no output`);
  if (typeErrors(readCandidate("tsc") ?? "").length > 0) problems.push("the candidate: its type check showed errors");
  for (const line of ["install check: shadcn app passes (runtime)", "No test files found"]) if (!(readCandidate("runtime") ?? "").includes(line)) problems.push(`the candidate: its runtime checks never said "${line}"`);
  return problems;
}

/** A job log's line without the timestamp GitHub puts before it. */
const unstamped = (line) => line.replace(/\r$/, "").replace(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z ?/, "");

/**
 * What is wrong with main's failed install-github, read from its job's log: install-test.sh's step ran once, added the
 * pin's components, reached the pin's type check, and the step ended there with TypeScript's diagnostics (exit 1 or 2),
 * showing exactly the recorded type errors. A failure anywhere else (the runner's setup, a dependency, the add, the build
 * or the runtime checks) or with other errors is not the recorded incompatibility. GitHub writes each error on a line of
 * its own after `##[error]`, and post-job cleanup after the step's end.
 */
export function diagnosticProblems(log, incident, pin) {
  const lines = log.split("\n").map(unstamped);
  const at = (text) => lines.flatMap((line, index) => (line === text ? [index] : []));
  const step = at('##[group]Run scripts/install-test.sh github "$RUNNER_TEMP/app"');
  const added = at(`##[group]Every component in ${pin} from GitHub at that tag`);
  const checks = at(`##[group]Type check, build and ${pin}'s runtime checks`);
  if (step.length !== 1) return [`main's install-github log shows its install step ${step.length} times, not once`];
  if (added.length !== 1 || added[0] < step[0]) return [`main's install-github never added ${pin}'s components`];
  if (checks.length !== 1 || checks[0] < added[0]) return [`main's install-github never reached ${pin}'s type check`];
  const groups = lines.slice(added[0] + 1, checks[0]).filter((line) => line.startsWith("##[group]"));
  if (groups.length > 0) return [`main's install-github ran ${groups.join(", ")} between ${pin}'s add and its type check`];
  const end = lines.findIndex((line, index) => index > checks[0] && /^##\[error\]Process completed with exit code \d+\.$/.test(line));
  if (end === -1) return [`main's install-github log never says how its install step ended`];
  const problems = [];
  const exit = Number(/(\d+)\.$/.exec(lines[end])[1]);
  if (exit !== 1 && exit !== 2) problems.push(`main's install step ended ${exit}, not with TypeScript's diagnostics (1 or 2)`);
  const during = lines.slice(checks[0] + 1, end);
  if (during.some((line) => line.startsWith("##[group]"))) problems.push(`main's install-github went past ${pin}'s type check`);
  const seen = typeErrors(during.map((line) => line.replace(/^##\[error\]/, "")).join("\n"));
  if (JSON.stringify([...seen].sort()) !== JSON.stringify([...incident.errors].sort())) problems.push(`main's install-github showed the type errors ${JSON.stringify(seen)}, not exactly ${JSON.stringify(incident.errors)}`);
  return problems;
}

const reader = (dir) => (name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), "utf8") : undefined);
const registryAt = (sha) => JSON.parse(execFileSync("git", ["show", `${sha}:registry.json`], { encoding: "utf8", maxBuffer: MAX_BUFFER }));

function main([command, ...args]) {
  if (command === "incident" && args.length === 3) {
    const [file, pin, pinSha] = args;
    const problems = existsSync(file) ? incidentProblems(JSON.parse(readFileSync(file, "utf8")), pin, pinSha) : [`${file} records no incompatibility`];
    for (const problem of problems) process.stderr.write(`release-proof: ${problem}\n`);
    return problems.length === 0 ? 0 : 1;
  }
  if (command === "check" && args.length === 6) {
    const [evidence, file, pin, pinSha, candidateRef, candidateSha] = args;
    if (!SHA.test(candidateSha) || !candidateRef) throw new Error("check needs the candidate's branch and full commit");
    const problems = proofProblems({
      incident: JSON.parse(readFileSync(file, "utf8")),
      pin,
      pinSha,
      candidateSha,
      readPin: reader(join(evidence, "pin")),
      readCandidate: reader(join(evidence, "candidate")),
      pinRegistry: registryAt(pinSha),
      candidateRegistry: registryAt(candidateSha),
    });
    for (const problem of problems) process.stderr.write(`release-proof: ${problem}\n`);
    return problems.length === 0 ? 0 : 1;
  }
  if (command === "diagnostic" && args.length === 3) {
    const [log, file, pin] = args;
    const problems = diagnosticProblems(readFileSync(log, "utf8"), JSON.parse(readFileSync(file, "utf8")), pin);
    for (const problem of problems) process.stderr.write(`release-proof: ${problem}\n`);
    return problems.length === 0 ? 0 : 1;
  }
  process.stderr.write("usage: release-proof.mjs incident <file> <pin> <pin-sha> | check <evidence> <file> <pin> <pin-sha> <candidate-ref> <candidate-sha> | diagnostic <log> <file> <pin>\n");
  return 2;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(`release-proof: ${error.message}\n`);
    process.exitCode = 1;
  }
}
