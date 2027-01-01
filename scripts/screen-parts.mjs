// The parts an app's own screens are made of (core's `Screen.*`): which ones each kit draws, and which of our apps' shared
// pages use them. They are on no component list, so scripts/part-needs.mjs reads them from here.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { treeFiles } from "./tree.mjs";

const CORE = "ourostack/ouro-ui-core";
const ORG = "ourostack";
/** Where an app describes its pages (scripts/page-needs.mjs says how). */
const CONFIG = "pages/pages.json";
const API = "https://api.github.com";
/** Each kit's repository, and the files that draw a screen's parts. Its rules, catalog, tests and stories name parts it can't draw yet. */
export const SCREEN_SOURCES = {
  web: { repo: "ourostack/ouro-ui", files: /^registry\/ouro\/components\/ouro\/ouro-screen\/[\w-]+\.tsx$/ },
  apple: { repo: "ourostack/ouro-ui-apple", files: /^Sources\/OuroA2UI\/OuroScreen(?!Rules|Catalog)\w*\.swift$/ },
  android: { repo: "ourostack/ouro-ui-android", files: /^ouro-hx\/src\/main\/kotlin\/bot\/ouro\/ui\/hx\/OuroScreen\w*\.kt$/ },
  windows: { repo: "ourostack/ouro-ui-windows", files: /^src\/Ouro\.UI\.Windows\/OuroScreen\w*\.cs$/ },
};
/** pages/pages.json's platforms, by the kit that draws them. */
const KIT_OF = { iphone: "apple", ipad: "apple", mac: "apple", android: "android", web: "web", windows: "windows" };
/** A part that is only ever inside another one, and is drawn with it. */
const INSIDE = { "Screen.Tab": "Screen.TabView", "Screen.Reaction": "Screen.ReactionRing" };

const found = (text, pattern) => [...text.replace(/^[ \t]*(?:\/\/|\/?\*).*$/gm, "").matchAll(pattern)].map(([, name]) => INSIDE[name] ?? name);
const named = (text) => found(text, /"(Screen\.\w+)"/g);
/** The parts a page builds. Code that only compares a node's name handles whatever pages there are, and uses nothing. */
const built = (text) => found(text, /\bNode\(\s*"(Screen\.\w+)"/g);

/** Core's screen parts, in its order, from src/screen.mts. */
export function screenParts(source) {
  const parts = [...source.matchAll(/^ {2}"(Screen\.\w+)": \{/gm)].map(([, name]) => name).filter((name) => !(name in INSIDE));
  if (parts.length === 0) throw new Error(`No Screen parts found in ${CORE}'s src/screen.mts. If they moved, update scripts/screen-parts.mjs in ourostack/ouro-ui.`);
  return parts;
}

/** The screen parts a kit's drawing files draw. Every kit draws the button, so not finding it means this looks in the wrong place. */
export function drawnBy(kit, files) {
  const drawn = new Set(Object.values(files).flatMap(named));
  if (!drawn.has("Screen.Button")) throw new Error(`No Screen.Button found in ${SCREEN_SOURCES[kit].repo}'s drawing files. If they moved, update SCREEN_SOURCES in ourostack/ouro-ui's scripts/screen-parts.mjs.`);
  return drawn;
}

/** Who uses each part: `{ app, url, kits, pages: [{ name, url }] }` by part name, a page under its title in pages/pages.json or else its file. */
export function usesOf(apps) {
  const uses = new Map();
  for (const { repo, config, files } of apps) {
    const titles = new Map(Object.entries(config.pages ?? {}).map(([title, page]) => [page.file, title]));
    const kits = [...new Set(Object.keys(config.platforms ?? {}).map((name) => KIT_OF[name.toLowerCase()]).filter(Boolean))];
    const byPart = new Map();
    for (const path of Object.keys(files).sort()) {
      const file = path.slice(config.shared.length + 1);
      for (const part of new Set(built(files[path]))) byPart.set(part, [...(byPart.get(part) ?? []), { name: titles.get(file) ?? file, url: `https://github.com/${repo}/blob/main/${path}` }]);
    }
    for (const [part, pages] of byPart) uses.set(part, [...(uses.get(part) ?? []), { app: repo.split("/")[1].replace(/^./, (letter) => letter.toUpperCase()), url: `https://github.com/${repo}`, kits, pages }]);
  }
  return uses;
}

/** What a kit has to draw now: each part it lacks that the shared pages of an app on its platform use. */
export const screenNeeds = ({ kit, parts, drawn, uses }) =>
  parts
    .filter((part) => !drawn.has(part))
    .map((part) => ({ name: part, screen: true, apps: (uses.get(part) ?? []).filter((use) => use.kits.includes(kit)) }))
    .filter((need) => need.apps.length > 0)
    .map((need) => ({ ...need, neededBy: { [kit]: need.apps.map((use) => use.app) } }));

/** A kit's drawing files from a checkout of it. */
export const drawingFiles = (kit, checkout) => Object.fromEntries(treeFiles(checkout).filter((path) => SCREEN_SOURCES[kit].files.test(path)).map((path) => [path, readFileSync(join(checkout, path), "utf8")]));

async function graph(call, query) {
  const answer = await call(`${API}/graphql`, { method: "POST", body: { query } });
  if (answer.errors?.length) throw new Error(`GitHub answered: ${answer.errors[0].message}`);
  return answer.data;
}

/** The files of a repository's main that `wanted` picks, by path: one call for the tree and one for all the text. */
async function filesOf(call, repo, wanted) {
  const { tree, truncated } = await call(`${API}/repos/${repo}/git/trees/HEAD?recursive=1`);
  if (truncated) throw new Error(`${repo} has more files than GitHub lists at once.`);
  const paths = tree.filter((node) => node.type === "blob" && wanted(node.path)).map((node) => node.path);
  if (paths.length === 0) return {};
  const [owner, name] = repo.split("/");
  const { repository } = await graph(call, `{repository(owner:${JSON.stringify(owner)},name:${JSON.stringify(name)}){${paths.map((path, i) => `f${i}:object(expression:${JSON.stringify(`HEAD:${path}`)}){...on Blob{text}}`).join(" ")}}}`);
  return Object.fromEntries(paths.map((path, i) => [path, repository[`f${i}`]?.text ?? ""]));
}

/** Our public apps that describe their pages once, with the text of those pages. */
async function appsOf(call) {
  const apps = [];
  for (let after = null; ; ) {
    const { organization } = await graph(call, `{organization(login:"${ORG}"){repositories(first:100,privacy:PUBLIC,isArchived:false,after:${JSON.stringify(after)}){nodes{nameWithOwner object(expression:"HEAD:${CONFIG}"){...on Blob{text}}} pageInfo{hasNextPage endCursor}}}}`);
    for (const { nameWithOwner: repo, object } of organization.repositories.nodes) {
      if (!object?.text) continue;
      const config = JSON.parse(object.text);
      if (config.shared) apps.push({ repo, config, files: await filesOf(call, repo, (path) => path.startsWith(`${config.shared}/`) && path.endsWith(".swift") && !/Tests?\//.test(path)) });
    }
    if (!organization.repositories.pageInfo.hasNextPage) return apps;
    after = organization.repositories.pageInfo.endCursor;
  }
}

/** Core's parts and what our apps use, read from GitHub. */
export async function readScreens(call) {
  const core = await filesOf(call, CORE, (path) => path === "src/screen.mts");
  return { parts: screenParts(Object.values(core).join("")), uses: usesOf(await appsOf(call)) };
}

/** `readScreens` with what every kit's main draws; `root` is a checkout of this repository. */
export async function readEveryKit(call, root) {
  const drawn = {};
  for (const [kit, { repo, files }] of Object.entries(SCREEN_SOURCES)) drawn[kit] = drawnBy(kit, kit === "web" ? drawingFiles(kit, root) : await filesOf(call, repo, (path) => files.test(path)));
  return { ...(await readScreens(call)), drawn };
}
