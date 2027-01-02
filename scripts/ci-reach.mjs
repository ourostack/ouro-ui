// Which scripts a pull request changed that no job CI's plan can narrow ever loads, so a push that changes only those
// starts no browser, design, install or Feel job. The script tests and the `checks` job, which the plan never narrows, still run.
//
//   node scripts/ci-reach.mjs <base> <head>   the plan job, on a pull request into main (.github/workflows/ci.yml): writes
//                                             OURO_UNREACHED to $GITHUB_ENV, which scripts/ci-paths.mjs turns into one
//                                             more scoped rule, so every planner that asks it gives the same answer
//
// The answer comes from the code, not from a list. A script is unreached only when nothing those jobs start with names it:
// no test, story, component, site page, Feel file, configuration or package.json script, no step of a job in ci.yml that
// reads the plan (the plan job included), and no script one of those names, at any depth. Any name that could be the
// script's counts, and so does a glob or a computed name over its folder. Only comments, prose and a name that is some
// other tracked file's do not. A script test (*.test.mjs) and another workflow load a script too, but run the same either way.
//
// Only a push asks: the merge queue, main and release branches plan as they always did, so what a push leaves out still
// runs before people get the change. If this fails, it writes nothing and every changed script is shared, as before.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { classify } from "./ci-paths.mjs";
import { relevance, targets } from "./ci-relevance.mjs";
import { sharedPaths } from "./feel-gate.mjs";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const CI = ".github/workflows/ci.yml";
const PATHS = "scripts/ci-paths.mjs";
/** These name scripts to sort them, and load none of those: ci-paths.mjs and this file. */
const sorters = [PATHS, "scripts/ci-reach.mjs"];

/** Files that hold words, recorded evidence or pixels: nothing runs what one says. */
const prose = /^docs\/|\.(?:mdx?|txt|png|jpe?g|webp|avif|gif|svg|ico|pdf|mp4|webm|woff2?)$/;
const scriptTest = /^(?:site\/)?scripts\/.+\.test\.mjs$/;
/** Two files that look across scripts/ for work every push runs in full: the lint, and the list of script tests. */
export const everyPush = ["eslint.config.js", "scripts/script-tests.mjs"];
/** The plan outputs that say nothing about what a change can reach. */
const unplanned = new Set(["tested", "tree"]);

const strings = (value) => (typeof value === "string" ? [value] : value && typeof value === "object" ? Object.values(value).flatMap(strings) : []);

/** The text of the jobs in ci.yml whose work depends on the plan, and of the plan job itself. */
export function plannedJobs(source) {
  const jobs = Object.entries(parse(source, { maxAliasCount: -1 }).jobs).map(([id, job]) => ({ id, text: strings(job).join("\n") }));
  return jobs.filter(({ id, text }) => id === "plan" || [...text.matchAll(/needs\.plan\.outputs\.(\w+)/g)].some(([, output]) => !unplanned.has(output)));
}

/** A file's text without the comments its lines begin with and, in JSON, its `$comment`s and its recorded pages (strings of many lines). */
function code(path, text) {
  if (path.endsWith(".json")) return text.replace(/^\s*"(?:\$comment|\/\/)":.*$/gm, "").replace(/"(?:[^"\\\n]|\\.)*?\\n(?:[^"\\\n]|\\.)*"/g, '""');
  return text.replace(/\.(?:ya?ml|sh)$/.test(path) || !/\.\w+$/.test(path) ? /^\s*#.*$/gm : /^\s*(?:\/\/.*|\*\/|\/?\*(?:(?!\*\/).)*(?:\*\/)?)/gm, "");
}

/** What may start a job the plan narrows: the files one of its planners says a narrowed job may read, and each target's own readers. */
const starts = (path) =>
  path.startsWith("scripts/")
    ? path !== PATHS && (Object.values(targets).some(({ readers }) => readers.some((reader) => reader.test(path))) || sharedPaths.some(([pattern]) => pattern.test(path)))
    : path !== CI && (Object.keys(targets).some((target) => relevance(target, [path]).run) || sharedPaths.some(([pattern]) => pattern.test(path)));

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&");
const moduleEnding = /(?:\.d)?\.[cm]?[jt]sx?$/;
const fileEnding = /\.(?:[cm]?[jt]sx?|json|ya?ml|sh|css|html|md|toml|txt|py)$/;

/** The repository a mention is judged in: its tracked files, their folders and their names without a module's ending. */
function repository(root) {
  const list = spawnSync("git", ["ls-files", "-z"], { cwd: root, encoding: "utf8", maxBuffer: 1 << 28 });
  if (list.status !== 0) throw new Error(`git ls-files failed: ${list.stderr}`);
  const files = list.stdout.split("\0").filter(Boolean);
  const known = new Set(files);
  for (const file of files) known.add(file.replace(moduleEnding, "")).add(file.replace(/\/.*/, "/"));
  return { files, known };
}

/** Where `folders`, as `from` writes them before a name, may lead: from its own folder, the root, scripts/, or after a variable. A stylesheet's are its own alone. */
function placesOf(folders, from) {
  const path = folders.replace(/^@\//, "").replace(/^(?:[^/]*[$}][^/]*\/)+/, "");
  if (from.endsWith(".css")) return [posix.join(posix.dirname(from), path).replace(/\/$/, "")];
  const last = path.lastIndexOf("scripts/");
  return [posix.join(posix.dirname(from), path), ...(/^(?:\.|\/)/.test(path) ? [] : [posix.join("scripts", path)]), posix.normalize(path.replace(/^\//, "") || "."), ...(last > 0 ? [path.slice(last)] : [])].map((place) => place.replace(/\/$/, ""));
}

/** Calls that take a kind of test, not a folder: `readTimings("scripts")`. */
const wordCalls = new Set(["readTimings"]);
const commands = "(?:cd|find|ls|git|grep|rg|cat|cp|mv|rsync|tar|node|bash|sh|for|xargs|eslint|vitest|tsc|npx|pnpm|diff)";
/** In a workflow, a shell script or package.json, a folder's bare name that follows any word on its line, as an argument does. */
const shellArgument = /(?:^|[\s"'`(;|&=])[\w./-]+\s(?:[^"'`;|&]*\s)?$/;
/** Making a folder loads nothing. */
const makesFolder = /\bmkdir\s[^;|&]*$/;
/** In a module, a command with its arguments in a list: spawnSync("git", ["ls-files", "scripts"]). */
const commandList = new RegExp(`["'\`]${commands}["'\`],\\s*\\[[^\\]]*$`);
/** In a module, where the whole string is the command. */
const commandString = new RegExp(`["'\`]${commands}\\s(?:[^"'\`;|&]*\\s)?$`);

/** Whether a source that says a name alone could mean the one in `folder`: it sits in that folder, or names it too. */
const near = (folder, from, text) => folder === "." || posix.dirname(from) === folder || new RegExp(`\\b${escape(posix.basename(folder))}\\b`).test(text);

/** How `text`, in the file `from`, names the script at `path`, or null. */
export function mention(path, from, text, known = new Set()) {
  const base = posix.basename(path);
  const stem = base.replace(/(?<=.)\..*$/, "");
  const home = posix.dirname(path);
  if (text.includes(stem)) {
    for (const [whole, folders, endings] of text.matchAll(new RegExp(`(?<![\\w.@$}/-]|<(?=/))((?:[\\w.@\${}*-]*/)*)${escape(stem)}((?:\\.\\w+)*)(?![\\w-])`, "g"))) {
      const name = stem + endings;
      if (/^\.test\./.test(endings) || (fileEnding.test(name) && name !== base && !(moduleEnding.test(name) && moduleEnding.test(base)))) continue;
      // A single plain word is a name only in quotes, in a source that also names its folder or sits in it; two joined by a hyphen are taken as one anywhere.
      if (!fileEnding.test(name) && name !== base && folders === "" && !stem.includes("-") && !(new RegExp(`["'\`]${escape(stem)}["'\`]`).test(text) && near(home, from, text))) continue;
      const places = placesOf(folders, from);
      if (folders !== "" && !places.includes(home)) {
        // It leads somewhere else: to another tracked file, or into a folder that is not the end of the script's own.
        if (places.some((place) => known.has(posix.join(place, name)) || known.has(posix.join(place, stem)))) continue;
        const into = folders.replace(/^(?:\.{0,2}\/)+|\/$/g, "");
        if (!folders.includes("$") && into !== "" && !`/${home}`.endsWith(`/${into}`)) continue;
      }
      return whole;
    }
  }
  // Its folders, as a whole: a glob that matches it, a name worked out at run time, or the folder handed to something.
  for (const [whole] of text.matchAll(/(?<![\w.@$}/-])(?:[\w.@${}-]*\/)*[\w.@${}-]*\*[\w.@*{},$/-]*/g)) {
    const cut = whole.replace(/[^/]*$/, "").match(/^(?:[^/*]*\/)*/)[0];
    const rest = whole.slice(cut.length);
    // `/*` and `${/*` open a comment, `@/*` is the import alias, `$1/*` in code is a replacement, and `*.json` says no folder.
    if (cut === "${/" || cut === "@/" || (/^\$\d\/$/.test(cut) && moduleEnding.test(from))) continue;
    if (/^\/?$/.test(cut) && !/^\*\*\/./.test(rest)) continue;
    const pattern = new RegExp(`^${escape(rest).replaceAll("\\*\\*/", "(?:.*/)?").replaceAll("\\*\\*", ".*").replaceAll("\\*", "[^/]*").replace(/\\\{([^}]*)\\\}/g, (_, names) => `(?:${names.replaceAll(",", "|")})`)}$`);
    if (placesOf(cut, from).some((place) => (place === "." || path.startsWith(`${place}/`)) && pattern.test(place === "." ? path : path.slice(place.length + 1)))) return whole;
  }
  // A name worked out in part: `scripts/part-${kind}.mjs`, "scripts/part-" + kind, scripts/part-$KIND.mjs or scripts/{links,changes}.mjs.
  for (const [whole, folders, start] of text.matchAll(/(?<![\w.@$}/-])((?:[\w.@${}*-]*\/)*)([\w.-]*)(?:\$[\w{]|["'`]\s*\+|\{[^{}\n]*,)/g)) {
    // With nothing before the variable it is the whole folder, which the rules below read.
    if (!base.startsWith(start) || (start === "" && !/\/\{/.test(whole))) continue;
    if (folders === "" ? start.includes("-") && near(home, from, text) : placesOf(folders, from).includes(home)) return whole;
  }
  for (let folder = home; folder !== "."; folder = posix.dirname(folder)) {
    const name = posix.basename(folder);
    if (!text.includes(name) && posix.dirname(from) !== folder) continue;
    for (const { 0: whole, 1: folders, 2: slash, index } of text.matchAll(new RegExp(`(?<![\\w.@$}/-])((?:[\\w.@\${}*-]*/)*)${escape(name)}(?:(/)(?=\\$|["'\`\\s;|)]|$)|(?=["'\`\\s;|)])|$)`, "g"))) {
      if (folders !== "" ? !placesOf(folders, from).includes(posix.dirname(folder)) : !near(posix.dirname(folder), from, text)) continue;
      const line = text.slice(text.lastIndexOf("\n", index) + 1, index);
      // Between backticks inside a quoted string it is a word in a sentence, not a template.
      if (text[index - 1] === "`" && text[index + whole.length] === "`" && line.replace(/\\./g, "").split('"').length % 2 === 0) continue;
      if (slash || folders !== "") return whole;
      const after = text.slice(index + whole.length, index + whole.length + 200);
      // The folder's bare name is often just a word. It is a path where a call is given it, in a list of folders, and as a shell command's argument.
      if (/["'`]$/.test(line) && /^["'`]/.test(after)) {
        const list = `${line.match(/\[[^\]]*$/)?.[0] ?? ""}${name}${after.match(/^[^[]*?\]/)?.[0] ?? ""}`;
        const items = [...list.matchAll(/["'`]([^"'`]+)["'`]/g)].map(([, item]) => item);
        const given = /(\w+)\(\s*(?:[^()[\]]*,\s*)?["'`]$/.exec(line)?.[1];
        // join(root, "scripts", "one.mjs") goes on to a name, which is looked for above.
        const goesOn = /^(?:join|resolve)$/.test(given) && /^["'`],\s*["'][^"'*]+["']/.test(after);
        if (commandList.test(line) || (given && !wordCalls.has(given) && !goesOn) || (list.startsWith("[") && (/^\[\s*["'`][\w-]+["'`]\s*\]$/.test(list) || items.some((item) => item !== name && (item.includes("/") || known.has(`${item}/`)))))) return whole;
      } else if (/(?:\.(?:ya?ml|sh)|package\.json)$/.test(from) || !/\.\w+$/.test(from) ? shellArgument.test(line) && !makesFolder.test(line) : commandString.test(line)) return whole;
    }
    if (posix.dirname(from) === folder) {
      const own = moduleEnding.test(from) && text.match(/`\.\/\$|["']\.\/["']\s*\+|\bURL\(\s*["']\.\/?["']/);
      if (own) return `${own[0]} in ${folder}/`;
    }
  }
  return null;
}

/** What `runsAll` lists, as `{ folder: names }`, or null when it holds anything but plain names in lists. */
function listed(text) {
  const body = /^export const runsAll = \{\n([\s\S]*?)^\};$/m.exec(text)?.[1];
  if (body === undefined) return null;
  const found = {};
  const rest = body.replace(/^\s*(\w+|"[\w.-]+"): \[([^\]]*)\],?/gm, (_, key, names) => {
    found[key] = names.split(",").map((name) => name.trim()).filter(Boolean);
    return "";
  });
  return rest.trim() === "" && Object.values(found).every((names) => names.every((name) => /^"[\w./-]+"$/.test(name))) ? found : null;
}

/** Whether ci-paths.mjs differs from `before` only by names added to the lists of `runsAll`: that one more file runs everything, so no planner gives a different answer for a file that was already listed. */
export function onlyListsNames(before, after) {
  const [was, is] = [listed(before), listed(after)];
  const rule = (text) => text.replace(/^export const runsAll = \{\n[\s\S]*?^\};$/m, "");
  return was !== null && is !== null && rule(before) === rule(after) && Object.keys(was).every((key) => key in is && was[key].every((name) => is[key].includes(name))) && Object.keys(is).every((key) => key in was);
}

const byRoot = new Map();

/** For a checkout, read once: every source that names a file, and how. */
function readers(root) {
  if (!byRoot.has(root)) byRoot.set(root, readOnce(root));
  return byRoot.get(root);
}

function readOnce(root) {
  const { files, known } = repository(root);
  const sources = [];
  const jobs = plannedJobs(readFileSync(join(root, CI), "utf8"));
  // A workflow one of those jobs calls is part of that job.
  const called = new Set(jobs.flatMap(({ text }) => [...text.matchAll(/\.\/(\.github\/workflows\/[\w.-]+)/g)].map(([, workflow]) => workflow)));
  for (const { id, text } of jobs) sources.push({ path: CI, label: `ci.yml's ${id} job`, text: text.replace(/^\s*#.*$/gm, ""), start: true });
  for (const path of files) {
    if (prose.test(path) || scriptTest.test(path) || sorters.includes(path) || everyPush.includes(path) || !existsSync(join(root, path))) continue;
    const start = called.has(path) || starts(path);
    if (start || path.startsWith("scripts/")) sources.push({ path, label: path, text: code(path, readFileSync(join(root, path), "utf8")), start });
  }
  const named = new Map();
  /** Every source that names `name`, and how, read once for each name. */
  return (name) => {
    if (!named.has(name)) named.set(name, sources.map((source) => ({ ...source, how: source.path === name ? null : mention(name, source.path, source.text, known) })).filter(({ how }) => how));
    return named.get(name);
  };
}

/**
 * For each changed script the planners call shared, up to the first that is reached (one is enough to run everything):
 * `{ path, reached }`, where `reached` is the chain of names that leads from a planned job's file to it, or null when
 * there is none. `before` gives a changed file's text at the base commit.
 */
export function reach(changedFiles, root = repoRoot, before = () => null) {
  const asked = changedFiles.filter((path) => path.startsWith("scripts/") && classify(path)?.scope !== "scoped");
  if (asked.length === 0) return [];
  const namers = readers(root);
  const answer = (path) => {
    if (!/^[\w./-]+$/.test(path)) return { path, reached: "its name has a character this does not read" };
    if (path === PATHS && existsSync(join(root, path)) && onlyListsNames(before(path) ?? "", readFileSync(join(root, path), "utf8"))) return { path, reached: null };
    if (starts(path)) return { path, reached: "a planned job reads it" };
    const queue = [{ path, chain: path }];
    const seen = new Set([path]);
    for (const { path: name, chain } of queue) {
      const by = namers(name);
      const first = by.find(({ start }) => start);
      if (first) return { path, reached: `${chain}, named by ${first.label} (${first.how})` };
      for (const { path: from, label, how } of by) {
        if (seen.has(from)) continue;
        seen.add(from);
        queue.push({ path: from, chain: `${chain}, named by ${label} (${how})` });
      }
    }
    return { path, reached: null };
  };
  const answers = [];
  for (const path of asked) {
    answers.push(answer(path));
    if (answers.at(-1).reached) break;
  }
  return answers;
}

function main([base, head]) {
  const git = (...args) => spawnSync("git", args, { cwd: repoRoot, encoding: "utf8", maxBuffer: 1 << 28 });
  const diff = git("diff", "--no-renames", "--name-only", base ?? "", head ?? "");
  if (!base || !head || diff.status !== 0) {
    console.error(`[ouro-ui] ci-reach: no diff to read (${diff.stderr.trim()}). Fix: node scripts/ci-reach.mjs <base> <head>.`);
    return 1;
  }
  const before = (path) => {
    const shown = git("show", `${base}:${path}`);
    return shown.status === 0 ? shown.stdout : null;
  };
  const answers = reach(diff.stdout.split("\n").filter(Boolean), repoRoot, before);
  for (const { path, reached } of answers) console.log(reached ? `- ${path}: shared. ${reached}` : `- ${path}: no job the plan narrows can load it`);
  if (answers.length === 0) console.log("This push changes no script that runs everything.");
  else if (answers.some(({ reached }) => reached)) console.log("One shared script runs everything, so this push is not narrowed.");
  else appendFileSync(process.env["GITHUB_ENV"] ?? "/dev/null", `OURO_UNREACHED=${answers.map(({ path }) => path).join(" ")}\n`);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
