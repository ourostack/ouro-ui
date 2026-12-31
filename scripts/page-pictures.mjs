// One page that shows an app's shared pages side by side: today's app, then each platform's, in light and dark. An app that
// is described once has its pictures in several places, so nobody sees that a page isn't the same app everywhere.
// .github/workflows/page-pictures.yml runs it in an app's repository. scripts/page-needs.mjs lists what is still to draw.
//
//   node scripts/page-pictures.mjs <checkout> <folder>             make the page in <folder>, to look at
//   node scripts/page-pictures.mjs <checkout> <folder> --publish   also make it the only commit of BRANCH
//
// It needs `gh`, `git` and `cwebp`, with GITHUB_REPOSITORY, GH_TOKEN and PRESSED_BY (the workflow file that takes the platforms'
// pictures) set. TODAY names the branch with the pictures of today's app, and TODAY_BY the workflow file that takes those. The
// page is BRANCH's README.md, which GitHub shows with its pictures.
//
// It reads pages/pages.json, as page-needs does:
//
//   {
//     "app": "Hopscotch",
//     "guide": "pages/README.md",
//     "shared": "Packages/Pages/Sources",
//     "platforms": { "iPhone": [...], "web": [...] },
//     "pages": { "The log": { "views": ["LogPage"], "file": "LogBook.swift", "today": "log" } }
//   }
//
// - A platform's pictures are in the artifact with its name in small letters, from the job with its name in it, `Pages (iPhone)`. Each is
//   `<type>-light` or `<type>-dark`, or with a state after it, `logbook-dark-empty`. The type is the page's `file`.
// - Today's are on the TODAY branch as scripts/site-pictures.sh in ourostack/ouro-ui-apple keeps them: `log.webp` by day,
//   `log-night.webp` by night, `log-empty.webp` for a state. `today` is the name there, or a list; without it, the type's.
// - Each platform's come from the newest try on the default branch that passed. While newer ones give none the page keeps the last
//   pictures, and says so. It keeps them when GitHub has thrown the artifact away, too.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { listJobs } from "./run-jobs.mjs";

export const BRANCH = "pages-side-by-side";
const TODAY = "Today's app";
const LOOKS = ["light", "dark"];
/** The widest that two pictures fit beside each other on a 390-pixel phone, in GitHub's own margins, and the box round one. */
const WIDTH = 130;
/** All one height, a tall phone's: a box beside a taller one would keep the next from starting a new line. */
const BOX = { width: WIDTH + 26, height: Math.ceil(WIDTH * 2.2) + 13 };

const folderOf = (platform) => platform.toLowerCase();
/** ` shared pages iphone ` of `Shared pages (iPhone)`, so a name is found in another only as whole words. */
const words = (name) => ` ${name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean).join(" ")} `;
const escaped = (text) => text.replace(/[&<>"]/g, (sign) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[sign]);

/** What a platform's picture is of, `{ type, look, state }`, from its name without the ending, or null. */
export function shotOf(name) {
  const [, type, look, state = ""] = /^([a-z0-9]+)-(light|dark)(?:-([a-z0-9-]+))?$/.exec(name) ?? [];
  return type ? { type, look, state } : null;
}

/** How a try ended that gave no pictures, or null while it hasn't ended. A failure isn't hidden by a second try that was cancelled. */
function ended(tries) {
  const ends = tries.map((job) => job.conclusion);
  if (ends.includes("failure")) return "failed";
  if (ends.includes("timed_out")) return "ran out of time";
  if (ends.includes("cancelled")) return "was cancelled";
  return ends.includes("success") ? "passed, but its pictures are gone" : null;
}

/**
 * The newest run of each platform that has its pictures, `{ iPhone: { artifact, run, sha, at } }`, and in `missed` the newest one that
 * ended without any, `{ run, sha, how }`. `runs` are newest first, each with its `artifacts` and the `jobs` of all its tries. A try that
 * failed can leave an artifact too, and only the time it was made says whose it is.
 * `held` is what the page has already: nothing older is looked at.
 */
export function newest(platforms, runs, held = {}) {
  const found = {}, missed = {};
  for (const platform of platforms) {
    for (const run of runs) {
      if (held[platform]?.run > run.id) break;
      const tries = run.jobs.filter((job) => words(job.name).includes(words(platform)));
      const kept = run.artifacts.filter((artifact) => artifact.name === folderOf(platform) && !artifact.expired);
      const passed = tries.filter((job) => job.conclusion === "success").sort((a, b) => Date.parse(b.completed_at) - Date.parse(a.completed_at));
      for (const { started_at: from, completed_at: at } of passed) {
        const artifact = kept.find(({ created_at: made }) => Date.parse(from) <= Date.parse(made) && Date.parse(made) <= Date.parse(at));
        if (artifact) found[platform] ??= { artifact: artifact.id, run: run.id, sha: run.sha, at };
      }
      if (found[platform] || held[platform]?.run === run.id) break;
      const how = ended(tries);
      if (how) missed[platform] ??= { run: run.id, sha: run.sha, how };
    }
  }
  return { found, missed };
}

/**
 * The same for today's app, whose pictures a whole run puts on a branch. `saved` is the start of the commit that the branch names: its
 * run saved them, even if it failed after that. A pull request's runs put none there.
 */
export function newestToday(runs, saved) {
  let missed;
  for (const { id: run, head_sha: sha, conclusion, event, updated_at: at } of runs) {
    if (event === "pull_request" || event === "pull_request_target") continue;
    if (conclusion === "success" || (saved && sha.startsWith(saved))) return { found: { run, sha, at }, missed };
    const how = ended([{ conclusion }]);
    if (how) missed ??= { run, sha, how };
  }
  return { missed };
}

/**
 * The app's pages, each with the pictures there are: `shots[state][look][column]` is a list of paths. A page in `undrawn` has none
 * anywhere, and a picture in `loose` is of no page listed.
 */
export function sideBySide(config, pictures) {
  const pages = Object.entries(config.pages).map(([title, page]) => {
    const type = basename(page.file ?? title, ".swift").toLowerCase();
    return { title, type, today: [page.today ?? type].flat(), shots: {} };
  });
  const loose = [];
  const put = (of, state, look, column, file) => {
    for (const page of of) ((((page.shots[state] ??= {})[look] ??= {})[column] ??= []).push(file));
    if (of.length === 0) loose.push({ column, file });
  };
  for (const file of pictures[TODAY] ?? []) {
    const [, name, night] = /^(.*?)(-night)?$/.exec(basename(file, ".webp"));
    // With `log` and `log-week` both a page's own name, `log-week.webp` is of the second and not a state of the first.
    const own = pages.flatMap((page) => page.today).filter((today) => name === today || name.startsWith(`${today}-`)).sort((a, b) => b.length - a.length)[0];
    put(pages.filter((page) => page.today.includes(own)), name.slice((own?.length ?? 0) + 1), night ? "dark" : "light", TODAY, file);
  }
  for (const platform of Object.keys(config.platforms)) {
    for (const file of pictures[platform] ?? []) {
      const { type, look, state } = shotOf(basename(file, ".webp")) ?? {};
      put(pages.filter((page) => page.type === type), state, look, platform, file);
    }
  }
  const has = (page) => Object.keys(page.shots).length > 0;
  for (const page of pages.filter(has)) page.shots[""] ??= {};
  return { drawn: pages.filter(has), undrawn: pages.filter((page) => !has(page)), loose };
}

/**
 * The page itself. `taken` says where each column's pictures are from, and `missed` which newer try gave none.
 */
export function pageText({ config, pictures, taken, missed = {}, repo, branch = "main" }) {
  const columns = [TODAY, ...Object.keys(config.platforms)];
  const { drawn, undrawn, loose } = sideBySide(config, pictures);
  const github = `https://github.com/${repo}`;
  const commit = (sha) => `[\`${sha.slice(0, 9)}\`](${github}/commit/${sha})`;
  const run = (id, words) => `[${words}](${github}/actions/runs/${id})`;
  const when = (at) => `${new Date(at).toLocaleString("en-GB", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "UTC" })} UTC`;
  const said = (name) => `${name[0].toUpperCase()}${name.slice(1).replaceAll("-", " ")}`;
  // A box for each picture, with its name on it. They wrap, so a phone shows two by two what a laptop shows in one line.
  const box = (name, inside) => `<table align="left"><tr><th width="${BOX.width}">${escaped(name)}</th></tr><tr><td width="${BOX.width}" height="${BOX.height}" valign="top">${inside}</td></tr></table>`;
  const boxes = (all) => `${all.join("\n")}\n<br clear="all">`;
  const image = (path, alt) => `<a href="${escaped(path)}"><img src="${escaped(path)}" width="${WIDTH}" alt="${escaped(alt)}"></a>`;
  const row = (page, state, look) => {
    const name = said([state, look].filter(Boolean).join(", "));
    const shots = page.shots[state][look] ?? {};
    const there = columns.filter((column) => shots[column]), none = columns.filter((column) => !shots[column]);
    return [
      `### ${name}`,
      ...(there.length > 0 ? [boxes(there.flatMap((column) => shots[column].map((file) => box(column, image(file, `${page.title}, ${column}, ${name}`)))))] : []),
      ...(none.length > 0 ? [`**No picture:** ${none.join(", ")}.`] : []),
    ];
  };
  const section = (page) => [
    `## ${page.title}`,
    ...Object.keys(page.shots).sort().flatMap((state) => LOOKS.flatMap((look) => row(page, state, look))),
  ];
  return `${[
    `# ${config.app}'s pages, side by side`,
    `Each page of today's app beside the same page drawn from the shared description. The people are made up and differ from one to the next, so compare what a page has and how it looks. A part of today's app that the others lack may still be to draw, or left out on purpose. "No picture" means that nobody has photographed it there.`,
    columns.map((column) => {
      const from = taken[column], miss = missed[column];
      const source = from ? `${from.at ? `${when(from.at)}, ` : ""}${commit(from.sha)}${from.run ? `, ${run(from.run, "run")}` : ""}.` : "none yet.";
      return `- **${column}:** ${source}${miss ? ` **${from ? "These are old: a" : "A"} newer try, at ${commit(miss.sha)}, ${run(miss.run, miss.how)}.**` : ""}`;
    }).join("\n"),
    `This is made again after each change on \`${branch}\`${config.guide ? `, and [the guide](${github}/blob/${branch}/${config.guide}) says how to add a page` : ""}.`,
    ...drawn.flatMap(section),
    ...(undrawn.length > 0 ? ["## No pictures yet", undrawn.map((page) => `- ${page.title}`).join("\n")] : []),
    ...(loose.length > 0 ? ["## Other pictures", "Their names match no page in `pages/pages.json`.", boxes(loose.map(({ column, file }) => box(`${column}: ${said(basename(file, ".webp"))}`, image(file, `${column}, ${basename(file, ".webp")}`))))] : []),
  ].join("\n\n")}\n`;
}

function sh(command, args, options = {}) {
  const done = spawnSync(command, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...options });
  if (done.error || done.status !== 0) throw new Error(`${command} ${args.slice(0, 3).join(" ")} failed: ${(done.error?.message ?? done.stderr ?? "").trim()}`);
  return done.stdout.trim();
}

/** The commit of a branch of `checkout`'s origin, fetched, or null when there is no such branch. */
function fetchBranch(checkout, branch) {
  if (!sh("git", ["-C", checkout, "ls-remote", "origin", `refs/heads/${branch}`])) return null;
  sh("git", ["-C", checkout, "fetch", "-q", "--depth", "1", "origin", `refs/heads/${branch}`]);
  return sh("git", ["-C", checkout, "rev-parse", "FETCH_HEAD"]);
}

function unpack(checkout, commit, folder) {
  mkdirSync(folder, { recursive: true });
  const tar = join(mkdtempSync(join(tmpdir(), "page-pictures-")), "branch.tar");
  sh("git", ["-C", checkout, "archive", "-o", tar, commit]);
  sh("tar", ["-xf", tar, "-C", folder]);
}

const api = (repo, path) => JSON.parse(sh("gh", ["api", `repos/${repo}${path}`]));

function recentRuns(repo, workflow, branch, platforms, held) {
  const runs = [];
  // Only this repository's own pushes: a fork's pull request can come from a branch with the same name.
  for (const { id, head_sha: sha } of api(repo, `/actions/workflows/${workflow}/runs?branch=${branch}&event=push&per_page=30`).workflow_runs) {
    runs.push({ id, sha, jobs: listJobs((path) => api(repo, path), `/actions/runs/${id}`, "filter=all&"), artifacts: api(repo, `/actions/runs/${id}/artifacts?per_page=100`).artifacts });
    const { found } = newest(platforms, runs, held);
    if (platforms.every((platform) => found[platform] || held[platform]?.run >= id)) break;
  }
  return runs;
}

/** Puts an artifact's pictures in `folder`, 750 pixels wide, in place of the ones there. */
function takeArtifact(repo, id, folder) {
  const work = mkdtempSync(join(tmpdir(), "page-pictures-"));
  const zip = spawnSync("gh", ["api", `repos/${repo}/actions/artifacts/${id}/zip`], { maxBuffer: 512 * 1024 * 1024 });
  if (zip.status !== 0) throw new Error(`Artifact ${id} couldn't be read: ${zip.stderr}`);
  writeFileSync(join(work, "it.zip"), zip.stdout);
  sh("unzip", ["-q", join(work, "it.zip"), "-d", join(work, "it")]);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  for (const name of readdirSync(join(work, "it")).filter((name) => name.endsWith(".png"))) {
    sh("cwebp", ["-quiet", "-q", "82", "-resize", "750", "0", join(work, "it", name), "-o", join(folder, name.replace(/\.png$/, ".webp"))]);
  }
}

function make(checkout, folder, { repo, workflow, todayBranch, todayBy }) {
  const config = JSON.parse(readFileSync(join(checkout, "pages/pages.json"), "utf8"));
  const platforms = Object.keys(config.platforms);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  const old = fetchBranch(checkout, BRANCH);
  if (old) unpack(checkout, old, folder);
  const said = join(folder, "taken.json");
  const taken = existsSync(said) ? JSON.parse(readFileSync(said, "utf8")) : {};
  const branch = api(repo, "").default_branch;
  const { found, missed } = newest(platforms, recentRuns(repo, workflow, branch, platforms, taken), taken);
  for (const platform of platforms) {
    const now = found[platform];
    if (!now || taken[platform]?.artifact === now.artifact) continue;
    takeArtifact(repo, now.artifact, join(folder, folderOf(platform)));
    taken[platform] = now;
  }
  rmSync(join(folder, "today"), { recursive: true, force: true });
  delete taken[TODAY];
  const today = todayBranch && fetchBranch(checkout, todayBranch);
  if (today) {
    unpack(checkout, today, join(folder, "today"));
    const short = sh("git", ["-C", checkout, "log", "-1", "--format=%s", today]).split(" ").at(-1);
    const saved = /^[0-9a-f]{7,40}$/.test(short) ? short : undefined;
    taken[TODAY] = { sha: saved ?? today };
    if (todayBy) {
      const last = newestToday(api(repo, `/actions/workflows/${todayBy}/runs?branch=${branch}&per_page=30`).workflow_runs, saved);
      if (last.found) taken[TODAY] = last.found;
      if (last.missed) missed[TODAY] = last.missed;
    }
  }
  const inFolder = (name) => (existsSync(join(folder, name)) ? readdirSync(join(folder, name)).filter((file) => file.endsWith(".webp")).sort().map((file) => `${name}/${file}`) : []);
  const pictures = { [TODAY]: inFolder("today"), ...Object.fromEntries(platforms.map((platform) => [platform, inFolder(folderOf(platform))])) };
  const text = pageText({ config, pictures, taken, missed, repo, branch });
  writeFileSync(join(folder, "README.md"), text);
  writeFileSync(said, `${JSON.stringify(taken, null, 2)}\n`);
  return { old, text };
}

/** Makes `folder` the branch's only commit, so old pictures don't pile up in the repository. */
function publish(checkout, folder, old) {
  const env = { ...process.env, GIT_INDEX_FILE: join(mkdtempSync(join(tmpdir(), "page-pictures-")), "index") };
  const git = (...args) => sh("git", ["-C", checkout, ...args], { env });
  sh("git", [`--git-dir=${git("rev-parse", "--absolute-git-dir")}`, `--work-tree=${folder}`, "add", "-A", "-f", "."], { env, cwd: folder });
  const tree = git("write-tree");
  if (old && git("rev-parse", `${old}^{tree}`) === tree) return false;
  const commit = git("-c", "user.name=page-pictures", "-c", "user.email=page-pictures@users.noreply.github.com", "commit-tree", tree, "-m", "The pages, side by side");
  // The lease holds the push to the branch as it was read, so two runs can't cross.
  git("push", "-q", `--force-with-lease=refs/heads/${BRANCH}:${old ?? ""}`, "origin", `${commit}:refs/heads/${BRANCH}`);
  return true;
}

async function main([checkout, folder, flag]) {
  const { GITHUB_REPOSITORY: repo, PRESSED_BY: workflow, TODAY: todayBranch, TODAY_BY: todayBy } = process.env;
  if (!checkout || !folder || (flag && flag !== "--publish") || !repo || !workflow) {
    console.log("Usage: node scripts/page-pictures.mjs <the app's checkout> <folder to make> [--publish], with GITHUB_REPOSITORY, GH_TOKEN and PRESSED_BY set.");
    return 1;
  }
  const log = (line) => {
    console.log(line);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${line.replace(/^::\w+::/, "")}\n\n`);
  };
  try {
    const { old } = make(checkout, folder, { repo, workflow, todayBranch, todayBy });
    const link = `https://github.com/${repo}/blob/${BRANCH}/README.md`;
    if (!flag) log(`Made ${join(folder, "README.md")}. Nothing was published.`);
    else log(publish(checkout, folder, old) ? `[The pages, side by side](${link}) has new pictures.` : `[The pages, side by side](${link}) is up to date.`);
    return 0;
  } catch (error) {
    log(`::error::${error.message}`);
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
