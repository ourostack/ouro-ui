// What people and agents read after a release must name it: the site's llms.txt
// (https://ui.ouroboros.bot/llms.txt, which Pages builds from the newest release).
// v0.7.0 was out for two hours while it still gave install commands for v0.6.0.
//
//   node scripts/published-release.mjs <tag> [--wait <seconds>] [--allow-superseded]
//
// fetches it and fails (a GitHub ::error:: line each, exit 1) when it names another
// release than <tag> in an install address, or names none. With --wait it keeps trying for
// that long first, because Pages and its cache take minutes to show a deploy. release.yml
// runs it as its last step, and scheduled-install.yml every week.
//
// Releases can ship faster than a check of one runs, so with --allow-superseded it also passes,
// and says so in the job summary, when every install address names one newer release that GitHub
// lists as published and stable. An older, unknown, draft or prerelease tag, or a mix, still
// fails. GH_TOKEN, when set, is used for that one lookup.
import { appendFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { releaseMismatches } from "./latest-release.mjs";

/** Where each published page is read from: the site's llms.txt. */
export function sources() {
  return {
    "llms.txt": "https://ui.ouroboros.bot/llms.txt",
  };
}

/** Why the published pages (`{ name: text }`) do not name `tag`, one line per page; none when they do. */
export function publishedProblems(pages, tag) {
  return Object.entries(pages).flatMap(([name, text]) => {
    const wrong = releaseMismatches(text, tag);
    if (wrong.length > 0) return [`${name} names another release than ${tag} (line ${wrong[0]}${wrong.length > 1 ? `, and ${wrong.length - 1} more` : ""}).`];
    return text.includes(`#${tag}`) ? [] : [`${name} names no release: it has no install address ending in #${tag}.`];
  });
}

const numbers = (tag) => /^v(\d+)\.(\d+)\.(\d+)$/.exec(tag)?.slice(1).map(Number);

/** Whether release tag `a` (vX.Y.Z) is a later version than `b`; false when either is no such tag. */
export function isNewer(a, b) {
  const [left, right] = [numbers(a ?? ""), numbers(b ?? "")];
  if (!left || !right) return false;
  const at = left.findIndex((part, index) => part !== right[index]);
  return at !== -1 && left[at] > right[at];
}

/** The one release every install address in the pages names, or undefined when they name none or several. */
export function namedRelease(pages) {
  const tags = Object.values(pages).map((text) => new Set(releaseMismatches(text, "").map((found) => found.split(/[#@]/)[1])));
  const all = new Set(tags.flatMap((found) => [...found]));
  return all.size === 1 && tags.every((found) => found.size === 1) ? [...all][0] : undefined;
}

/** Why GitHub does not list `tag` as a published stable release, or undefined when it does. */
export async function releaseProblem(tag, { repo, token, fetch = globalThis.fetch }) {
  try {
    const response = await fetch(`https://api.github.com/repos/${repo}/releases/tags/${tag}`, {
      headers: { accept: "application/vnd.github+json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    });
    if (response.status === 404) return `${tag} is not a published release`;
    if (!response.ok) return `GitHub could not say whether ${tag} is a published release (HTTP ${response.status})`;
    const release = await response.json();
    return release.draft === false && release.prerelease === false ? undefined : `${tag} is not a published stable release`;
  } catch (error) {
    return `GitHub could not say whether ${tag} is a published release (${error.message})`;
  }
}

/**
 * Whether `served`, the release the site serves, supersedes `tag`: `{ newer }` when it is a later,
 * published and stable release, `{ problem }` when it is later but `lookup` says why it is not, `{}` otherwise.
 */
export async function supersession(served, tag, lookup) {
  if (!isNewer(served, tag)) return {};
  const problem = await lookup(served);
  return problem ? { problem } : { newer: served };
}

/** Says, in the log and the job summary, that `newer` superseded `tag`, so `what` was not checked against it. */
export function reportSuperseded(tag, newer, what) {
  const text = `${tag} has been superseded: ${what} ${newer}, a newer published release, so there is nothing left to check for ${tag}.`;
  console.log(`::notice::${text}`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
}

async function read() {
  const pages = {};
  for (const [name, url] of Object.entries(sources())) {
    // A query string the cache has not seen, so Pages serves the newest deploy.
    const response = await globalThis.fetch(`${url}?t=${Date.now()}`);
    pages[name] = response.ok ? await response.text() : `HTTP ${response.status}`;
  }
  return pages;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const allowSuperseded = process.argv.includes("--allow-superseded");
  const [tag, ...rest] = process.argv.slice(2).filter((arg) => arg !== "--allow-superseded");
  if (!/^v\d+\.\d+\.\d+$/.test(tag ?? "")) throw new Error("usage: published-release.mjs v<x.y.z> [--wait <seconds>] [--allow-superseded]");
  const wait = rest[0] === "--wait" ? Number(rest[1]) * 1000 : 0;
  const deadline = Date.now() + wait;
  const lookup = (served) => releaseProblem(served, { repo: process.env.GITHUB_REPOSITORY ?? "ourostack/ouro-ui", token: process.env.GH_TOKEN });
  const check = async () => {
    const pages = await read();
    const problems = publishedProblems(pages, tag);
    const { newer, problem } = allowSuperseded && problems.length > 0 ? await supersession(namedRelease(pages), tag, lookup) : {};
    return { newer, problems: problem ? [...problems, `${problem}.`] : problems };
  };
  let { newer, problems } = await check();
  while (!newer && problems.length > 0 && Date.now() < deadline) {
    await sleep(20_000);
    ({ newer, problems } = await check());
  }
  if (newer) {
    reportSuperseded(tag, newer, "the published llms.txt names");
    process.exit(0);
  }
  for (const problem of problems) console.log(`::error::${problem}`);
  if (problems.length > 0) {
    console.log(`The site's llms.txt follows the newest release when Pages deploys (run the Pages workflow on main).`);
    process.exit(1);
  }
  console.log(`The published llms.txt names ${tag}.`);
}
