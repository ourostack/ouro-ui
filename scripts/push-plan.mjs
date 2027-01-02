// How few machines a push to a pull request needs, for CI's plan job (.github/workflows/ci.yml).
//
//   FULL=<plan's full> COMPONENTS=<plan's components> node scripts/push-plan.mjs <base> <head>
//
// A pull request that lands is tested twice: on each push, and again by the merge queue on the merged tree, which
// decides. Both used to start the same jobs. This narrows the push alone, and only for a change that
// scripts/test-impact.mjs mapped to components (`full=false`):
//
//   - the browser tests, end-to-end specs and theme scans of a few components run in fewer, fuller jobs: the same tests;
//   - the site's sweeps run in one engine, and the queue runs both;
//   - Ouro check opens the pages the change can show, where a docs page's Markdown, a README or a platform page's source
//     made it open every page, and the queue opens those it always did;
//   - a change to the Platforms pages starts no install test, which reads none of them, and the queue runs it.
//
// A shared change, one the plan cannot map and a diff that cannot be read write nothing here, and the jobs then run
// everything, as they do for every other event. scripts/push-plan.test.mjs fails when a kind of job leaves the queue.
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { relevance } from "./ci-relevance.mjs";
import { closure, designPages, DOCS_SHELL_CANARIES, FULL_SHARDS, pageGlobs, shardsFor, voyagePaths } from "./design-pages.mjs";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The engine a push sweeps the site in. */
export const SWEEP_ENGINE = "chromium";

/**
 * The jobs a push folds to. On 2 January 2027 a change to one component held about 45 minutes of browser tests in 12
 * jobs, 40 of end-to-end specs in 10 and 3 of theme scans in 6, and every job took over a minute to start. Folded to
 * these, each should take about the eight or nine minutes the longest jobs of a full run take, which ci-budget compares
 * it with. Past `fewFolders` component folders the work grows, and the plan's own counts stand. One engine's sweeps are
 * about two thirds of both engines' work, in eight jobs.
 */
export const fewFolders = 6;
export const folded = { browser: 7, e2e: 7, themes: 2, sweeps: 8 };

const list = (count) => JSON.stringify(Array.from({ length: count }, (_, index) => index + 1));

/** Files no page shows: gen-docs writes the README's generated parts, and the pins write the Platforms pages from versions.json. */
export const notOnTheSite = ["README.md", "scripts/parity-data/versions.json"];
/** site/scripts/home-facts.mts counts its components for the voyage pages when the site builds. */
const builtIntoVoyage = ["scripts/parity-data/platforms.json"];

/** The site's address for a docs page's Markdown, from the lists `pnpm i` writes (site/src/docs/pages.ts), or undefined. */
function docsPageOf(path, root) {
  const read = (name) => JSON.parse(readFileSync(join(root, "site/src/docs", name), "utf8"));
  const page = read("pages.json").find(({ markdown }) => markdown === path)?.name ?? read("catalog.json").find(({ title }) => `docs/${title}.md` === path)?.name;
  return page && `/docs/${page}/`;
}

/**
 * The site pages a push's design jobs check, or null for every page. It adds to scripts/design-pages.mjs what that leaves
 * to every page: a docs page's Markdown (that page, the pages every docs page shares its shell with, and the voyage pages
 * when one of them shows it too) and a file only the voyage module loads (the voyage pages). Any other file is
 * design-pages' to map, and one it cannot map means every page.
 */
export function pushPages(files, root = repoRoot) {
  const isDemo = (path) => /\.(page-)?demo\.tsx$/.test(path);
  const voyagePage = join(root, "site/src/pages/voyage.tsx");
  const cache = new Map();
  const pages = new Set();
  const rest = [];
  try {
    const onVoyage = closure(root, [voyagePage], isDemo, cache);
    const elsewhere = closure(root, ["site/src/entry-server.tsx", "site/src/entry-client.tsx"].map((file) => join(root, file)), (target) => isDemo(target) || target === voyagePage, cache);
    // A demo shows on its component's page, which only design-pages maps.
    const demosDir = join(root, "site/src/docs/demos");
    const inDemos = closure(root, existsSync(demosDir) ? readdirSync(demosDir).filter(isDemo).map((name) => join(demosDir, name)) : [], undefined, cache);
    const addVoyage = () => {
      const voyage = voyagePaths(root);
      if (voyage === null) throw new Error("the voyage pages cannot be listed");
      for (const page of voyage) pages.add(page);
    };
    for (const path of files) {
      const file = join(root, path);
      if (notOnTheSite.includes(path)) continue;
      if (builtIntoVoyage.includes(path) && existsSync(file)) addVoyage();
      else if (/^docs\/.+\.md$/.test(path)) {
        const page = docsPageOf(path, root);
        if (!page || !existsSync(file) || elsewhere.has(file) || inDemos.has(file)) return null;
        for (const each of [page, ...DOCS_SHELL_CANARIES.map((canary) => canary.page)]) pages.add(each);
        if (onVoyage.has(file)) addVoyage();
      } else if (/^(site\/src\/.+\.(tsx?|json)|scripts\/parity-data\/[^/]+\.json)$/.test(path) && existsSync(file) && onVoyage.has(file) && !elsewhere.has(file) && !inDemos.has(file)) addVoyage();
      else rest.push(path);
    }
  } catch (error) {
    console.log(`The site's pages cannot be mapped (${error.message}), so every page is checked.`);
    return null;
  }
  if (rest.length > 0) {
    const mapped = designPages(rest, root);
    if (mapped.all) return null;
    for (const page of pageGlobs(mapped, root)) pages.add(page);
  }
  return [...pages].sort();
}

/** The plan outputs a push narrows, or none: `full`, `components` and `browserShards` (how many it planned) are the plan's own. */
export function pushPlan(files, { full, components, browserShards = Infinity }, root = repoRoot) {
  if (full !== "false" || files.length === 0) return {};
  const plan = { sweep_shards: list(folded.sweeps), sweep_engine: SWEEP_ENGINE };
  const folders = readdirSync(join(root, "registry/ouro/components/ouro")).filter((folder) => {
    const manifest = join(root, "registry/ouro/components/ouro", folder, "component.json");
    return components.includes(folder) || (existsSync(manifest) && JSON.parse(readFileSync(manifest, "utf8")).components.some((stem) => components.includes(stem)));
  });
  if (folders.length <= fewFolders) Object.assign(plan, browserShards > folded.browser && { browser_shards: list(folded.browser), browser_shard_count: folded.browser }, { e2e_shards: list(folded.e2e), theme_shards: list(folded.themes) });
  const pages = pushPages(files, root);
  // No page at all is the plan's own answer to give (`design`), and an empty list would mean every page.
  if (pages?.length > 0 && shardsFor(pages.length) < FULL_SHARDS) Object.assign(plan, { design_pages: pages.join(","), design_shards: shardsFor(pages.length), design_matrix: list(shardsFor(pages.length)) });
  const installed = files.filter((path) => !/^docs\/platforms\/[^/]+\.md$/.test(path));
  if (installed.length === 0 || !relevance("installs", installed).run) plan.installs = "skip";
  return plan;
}

/** The lines for $GITHUB_OUTPUT, written in one go so a failure leaves none of them. */
export const outputsFor = (plan) => Object.entries(plan).map(([key, value]) => `${key}=${value}\n`).join("");

function main([base, head]) {
  const { FULL: full, COMPONENTS: components = "", BROWSER_SHARDS: browserShards } = process.env;
  if (!base || !head) {
    console.error("[ouro-ui] push-plan: missing commits. Fix: FULL=<full> COMPONENTS=<components> node scripts/push-plan.mjs <base> <head>.");
    return 1;
  }
  const diff = spawnSync("git", ["diff", "--no-renames", "--name-only", base, head], { cwd: repoRoot, encoding: "utf8" });
  if (diff.status !== 0) {
    console.log(`git diff ${base} ${head} failed, so this push runs what the merge queue runs: ${diff.stderr}`);
    return 0;
  }
  const plan = pushPlan(diff.stdout.split("\n").filter(Boolean), { full, components: components.split(",").filter(Boolean), browserShards: Number(browserShards) || undefined });
  appendFileSync(process.env["GITHUB_OUTPUT"] ?? "/dev/null", outputsFor(plan));
  if (Object.keys(plan).length === 0) console.log("This change is shared or cannot be mapped, so the push runs what the merge queue runs.");
  else for (const [key, value] of Object.entries(plan)) console.log(`- ${key}: ${value}`);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
