// The parity matrix: every Ouro HX component and every core claim, across web, Apple, Android and Windows, with each gap
// shown as a cell rather than kept in a backlog. docs/platforms/parity.md is rendered from five sources:
//
// - web's components, from each folder's component.json (scripts/components.mts reads the same manifests);
// - the other platforms' components, recorded in scripts/parity-data/platforms.json: Apple's from the SwiftUI views in
//   ouro-ui-apple's Sources/OuroHX/Components and ComposedSurface in Sources/OuroA2UI at the release versions.json names
//   (WebNames.swift gives web's name where Apple's differs), and Windows's from the WinUI controls in
//   ouro-ui-windows' src/Ouro.UI.Windows at its newest release
//   (Ouro<Name>.cs, under web's name in kebab case), with the claims its vendored component specs name, which its CI
//   checks on Windows (tools/claims.mts), and Android's from the Compose functions in ouro-ui-android's ouro-hx at its
//   newest release (Ouro<Name>.kt, under web's name in kebab case), with the claims its vendored component specs name;
// - core's component and action claims (scripts/parity-data/*.claims.json, the copies the Apple page's tables use);
// - the pieces parts are made from (PIECES): which platforms' own tests run core's shared cases for each;
// - scripts/parity-data/gaps.json, written by hand: the gaps that are not work to do, and why.
//
//   node scripts/parity-matrix.mjs           fail when the page differs from what the data renders (offline)
//   node scripts/parity-matrix.mjs --render  rewrite the page from the data as it is, with no network (the Pages build runs it last)
//   node scripts/parity-matrix.mjs --live    also fail when platforms.json's Apple components differ from the release versions.json pins (network)
//   node scripts/parity-matrix.mjs --live --pins  only that: on main, Core pin re-renders a page a race left behind (core-pin.yml)
//   node scripts/parity-matrix.mjs --write   read GitHub, then rewrite platforms.json and the page (network; the Pages build runs it)
//   node scripts/parity-matrix.mjs --write --kit <apple|android|windows>  read only that kit, keeping the others as platforms.json has
//                                            them (Kit pin runs it for the kit it pins, kit-pin.yml)
//
//   --live holds only what is pinned. The kits' newest releases are not checked: --write reads them when the Pages build
//   runs, so no kit's release can fail --live.
//
//   Exits 1 on drift (and writes behind=true to GITHUB_OUTPUT), 2 when GitHub cannot be read, which is no drift.
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { sideState } from "./parity-rows.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
export const PAGE = "docs/platforms/parity.md";
export const PLATFORMS = "scripts/parity-data/platforms.json";
const VERSIONS = "scripts/parity-data/versions.json";
export const GAPS = "scripts/parity-data/gaps.json";
const COMPONENTS_DIR = "registry/ouro/components/ouro";
const APPLE = "ourostack/ouro-ui-apple";
const APPLE_FILES = /^Sources\/(?:OuroHX\/Components\/[^/]+|OuroA2UI\/(?:ComposedSurface|A2UISurface))\.swift$/;
const KITS = { android: "ourostack/ouro-ui-android", windows: "ourostack/ouro-ui-windows" };
/** Where a kit's component sources are, and how they become components. */
export const KIT_SOURCES = {
  apple: { files: APPLE_FILES, components: appleComponents },
  android: { files: /^ouro-hx\/src\/main\/kotlin\/.+\/Ouro\w+\.kt$/, components: androidComponents, specs: /^vendor\/core\/components\/[^/]+\.spec\.json$/ },
  windows: { files: /^src\/Ouro\.UI\.Windows\/[^/]+\.cs$/, components: windowsComponents, specs: /^vendor\/core\/components\/[^/]+\.spec\.json$/ },
};
/**
 * The pieces parts are made from. `cases` names a piece's shared cases in core (standard/hx/<cases>.cases.json); one with
 * none waits for them. A platform has a piece when its own tests load those cases, since a source name proves nothing
 * (Android's OuroPress records where a press came from).
 */
export const PIECES = [
  { name: "Press feedback" },
  { name: "Spring settling" },
  { name: "Haptics" },
  { name: "Gestures" },
  { name: "Rotation", cases: "turn" },
];
/** The core issue for the pieces with no shared cases. */
const PIECE_CASES_ISSUE = "https://github.com/ourostack/ouro-ui-core/issues/404";
/** Where each platform's test of a piece's cases is, given the cases' name with a capital (Turn). */
const PIECE_TESTS = {
  web: (name) => new RegExp(`^test/${name.toLowerCase()}\\.test\\.tsx?$`),
  apple: (name) => new RegExp(`^Tests/OuroHXTests/(?:Ouro)?${name}Tests\\.swift$`),
  android: (name) => new RegExp(`^ouro-hx/src/test/kotlin/.+/(?:Ouro)?${name}Test\\.kt$`),
  windows: (name) => new RegExp(`^tests/Ouro\\.Tests/(?:Ouro)?${name}Tests\\.cs$`),
};
const START = "<!-- parity-matrix:start (generated by node scripts/parity-matrix.mjs --write; do not edit) -->";
const END = "<!-- parity-matrix:end -->";
const FIX = "Run node scripts/parity-matrix.mjs --write and commit what it changes.";

/** `EmptyState` to `empty-state`. */
export const kebab = (name) => name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();

/**
 * Web's components, in registry order: the stems each folder's component.json lists. `folders` maps a folder to its first
 * stem, so another platform's component named after the folder (Apple's OuroToast, web's toast folder) meets its web twin
 * (toaster).
 */
export function webComponents(dir = join(root, COMPONENTS_DIR)) {
  const manifests = readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(dir, entry.name, "component.json")))
    .map((entry) => ({ folder: entry.name, ...JSON.parse(readFileSync(join(dir, entry.name, "component.json"), "utf8")) }))
    .sort((a, b) => a.order - b.order || (a.folder < b.folder ? -1 : 1));
  return { names: manifests.flatMap((manifest) => manifest.components), folders: Object.fromEntries(manifests.map((manifest) => [manifest.folder, manifest.components[0]])) };
}

/**
 * Apple's components from Sources/OuroHX/Components and the composed surface in Sources/OuroA2UI: each Ouro<Name>.swift that declares the component itself,
 * a public struct Ouro<Name> (a view such as OuroButton, or a value a modifier shows, such as OuroToast) or a public
 * ouro<Name>( modifier (OuroSheet), and every other public struct Ouro<Other> that is a View, since one file can hold a
 * family (OuroLoading.swift: OuroSkeleton, OuroSpinner and OuroProgress), under web's name. Support types (OuroTone's
 * enum, a palette, OuroSegment) are not components.
 * WebNames.swift's renamed aliases (`typealias OuroEmpty… = OuroEmptyState…`) say where the names differ. A view that is a
 * part of another component (APPLE_PARTS) is not one either.
 */
export function appleComponents(files) {
  const webName = new Map();
  for (const text of Object.values(files)) {
    for (const match of text.matchAll(/typealias Ouro(\w+)(?:<[^>]*>)?\s*=\s*Ouro(\w+)/g)) webName.set(match[2], kebab(match[1]));
  }
  const views = new Set();
  for (const [path, text] of Object.entries(files)) {
    const surface = /^Sources\/OuroA2UI\/(\w+)\.swift$/.exec(path)?.[1];
    if (surface) {
      if (surface in APPLE_SURFACES && new RegExp(`public struct ${surface}\\s*:\\s*View\\b`).test(text)) views.add(surface);
      continue;
    }
    const name = /(?:^|\/)Ouro(\w+)\.swift$/.exec(path)?.[1];
    if (!name) continue;
    if (new RegExp(`public struct Ouro${name}\\b`).test(text) || new RegExp(`public func ouro${name}\\b`).test(text)) views.add(name);
    for (const match of text.matchAll(/public struct Ouro(\w+)(?:<[^{]*?>)?\s*:[^{]*\bView\b/g)) views.add(match[1]);
  }
  return [...views].filter((name) => !APPLE_PARTS.has(name)).sort().map((name) => ({ name: name in APPLE_SURFACES ? name : `Ouro${name}`, web: APPLE_SURFACES[name] ?? webName.get(name) ?? kebab(name) }));
}

/**
 * Apple views that are parts of a component, not components: ouro-ui-apple's Components.md lists each inside its
 * component's row, and web draws the same thing inside that component. A name alone can't tell a part from a component
 * declared beside another (OuroItemGroup lives in OuroItem.swift and is web's item-group), so the parts are named here.
 * OuroCheckboxMark (v1.4.0) is Checkbox's box on its own, for an app's own rows.
 */
const APPLE_PARTS = new Set(["CheckboxMark"]);

/** The views OuroA2UI names without the Ouro prefix, under web's name. */
const APPLE_SURFACES = { ComposedSurface: "composed-surface", A2UISurface: "a2ui-surface" };

/**
 * Windows's components from the files of src/Ouro.UI.Windows: each Ouro<Name>.cs whose public class Ouro<Name> derives from a
 * XAML control (`: Button`, `: Control`), under web's name in kebab case. The static helpers (OuroPaint, OuroPerson, OuroUI)
 * declare no base class, and the automation peers share a file with their control but are named differently, so none of them
 * is a component.
 */
export function windowsComponents(files) {
  return Object.entries(files)
    .flatMap(([path, text]) => {
      const name = /(?:^|\/)Ouro(\w+)\.cs$/.exec(path)?.[1];
      if (!name || !new RegExp(`public\\s+(?:(?:sealed|partial)\\s+)*class\\s+Ouro${name}\\s*:`).test(text)) return [];
      return [{ name: `Ouro${name}`, web: kebab(name) }];
    })
    .sort((a, b) => (a.name < b.name ? -1 : 1));
}

/**
 * Android's components from the Kotlin files of ouro-hx: each Ouro<Name>.kt that declares a composable `fun Ouro<Name>(`,
 * under web's name in kebab case. OuroTheme wraps the others and is not a component, and the helper files (OuroColor,
 * OuroPaint, OuroSemantics) declare no composable of their own name.
 */
export function androidComponents(files) {
  return Object.entries(files)
    .flatMap(([path, text]) => {
      const name = /(?:^|\/)Ouro(\w+)\.kt$/.exec(path)?.[1];
      if (!name || name === "Theme" || !new RegExp(`@Composable\\s+fun\\s+(?:<[^>]*>\\s+)?Ouro${name}\\(`).test(text)) return [];
      return [{ name: `Ouro${name}`, web: kebab(name) }];
    })
    .sort((a, b) => (a.name < b.name ? -1 : 1));
}

/** The claims a kit's vendored component specs name, which its CI must check on its platform to pass. */
export function kitClaims(specs) {
  return [...new Set(Object.values(specs).flatMap((text) => JSON.parse(text).claims ?? []))].sort();
}

const pieceTest = (id, cases) => PIECE_TESTS[id](cases[0].toUpperCase() + cases.slice(1));

/** Matches a path that is a platform's test of some piece's cases. */
const pieceTests = (id) => ({ test: (path) => PIECES.some(({ cases }) => cases && pieceTest(id, cases).test(path)) });

/** The pieces whose shared cases a platform's tests load, by the cases' name. `files` maps each test's path to its text. */
export function pieceNames(id, files) {
  return PIECES.filter(({ cases }) => cases && Object.entries(files).some(([path, text]) => pieceTest(id, cases).test(path) && new RegExp(`["/]${cases}\\.cases\\.json"`).test(text))).map(({ cases }) => cases);
}

/** The four platforms' rows: one per web component, then any component only another platform has. */
export function componentMatrix({ names: web, folders = {} }, platforms) {
  const others = ["apple", "android", "windows"];
  const twin = (name) => (web.includes(name) ? name : (folders[name] ?? name));
  const byWeb = Object.fromEntries(others.map((id) => [id, new Map((platforms[id]?.components ?? []).map((component) => [twin(component.web), component.name]))]));
  const names = [...web, ...others.flatMap((id) => [...byWeb[id].keys()]).filter((name) => !web.includes(name))];
  return [...new Set(names)].map((name) => ({
    name,
    web: web.includes(name) ? name : null,
    apple: byWeb.apple.get(name) ?? null,
    android: byWeb.android.get(name) ?? null,
    windows: byWeb.windows.get(name) ?? null,
  }));
}

/** Where each action surface runs (parity-rows.mjs SURFACES), as the platform columns. */
const SURFACE_PLATFORM = { cli: "any", mcp: "any", webmcp: "web", "web-control": "web", "app-intent": "apple", "swiftui-button": "apple", reins: "apple" };

/** One row per core claim: a component claim's check on each platform, or the surfaces an action claim covers there. */
export function claimMatrix(componentClaims, actionClaims, platforms = {}) {
  const windowsChecks = new Set(platforms.windows?.claims ?? []);
  const androidChecks = new Set(platforms.android?.claims ?? []);
  const component = componentClaims.claims.map((claim) => ({
    id: claim.id,
    tier: claim.tier,
    kind: "component",
    web: sideState(claim.checks?.web).state,
    apple: sideState(claim.checks?.apple).state,
    android: androidChecks.has(claim.id) ? "checked" : sideState(claim.checks?.android).state,
    windows: windowsChecks.has(claim.id) ? "checked" : sideState(claim.checks?.windows).state,
  }));
  const action = actionClaims.claims.map((claim) => {
    const on = (platform) => claim.appliesTo.some((surface) => SURFACE_PLATFORM[surface] === platform || SURFACE_PLATFORM[surface] === "any");
    const state = (platform) => (on(platform) ? "checked" : "none");
    return { id: claim.id, tier: claim.tier, kind: "action", web: state("web"), apple: state("apple"), android: "none", windows: "none" };
  });
  return [...component, ...action];
}

const PLATFORM_NAMES = { web: "Web", apple: "Apple", android: "Android", windows: "Windows" };
const CLAIM_CELL = { checked: "Mapped", partly: "Partly", none: "Not yet" };

/**
 * What a component's empty cell says: that the part doesn't apply there, what covers it, or that it isn't built yet. A
 * gap no entry names is one to build. A kit that builds the part fills the cell, so a left-over entry changes nothing, and
 * an entry covered by another Ouro component (`part`) counts only where the platform has it (`has`).
 */
export function gapText(gaps, component, platform, has = () => true) {
  const gap = gaps.find((entry) => entry.component === component && entry.platforms.includes(platform));
  if (!gap || (gap.part && !has(gap.part, platform))) return "Not built yet";
  return gap.kind === "covered" ? `Covered by ${gap.by}` : `Doesn't apply: ${gap.why}`;
}

/** The generated part of docs/platforms/parity.md. */
export function renderMatrix({ web, platforms, componentClaims, actionClaims, gaps = [], webPieces = [] }) {
  const components = componentMatrix(web, platforms);
  const claims = claimMatrix(componentClaims, actionClaims, platforms);
  const ids = ["web", "apple", "android", "windows"];
  const have = (id) => components.filter((row) => row[id]).length;
  const mapped = (id) => claims.filter((row) => row[id] === "checked").length;
  const has = (part, id) => components.some((row) => row.name === part && row[id]);
  const empty = components.flatMap((row) => ids.filter((id) => !row[id]).map((id) => ({ id, text: gapText(gaps, row.name, id, has) })));
  const count = (id, start) => empty.filter((cell) => cell.id === id && cell.text.startsWith(start)).length;
  const kinds = (id) => `${PLATFORM_NAMES[id]} ${count(id, "Not built")} not built yet, ${count(id, "Covered")} covered, ${count(id, "Doesn't")} not needed`;
  const kit = (id) => {
    if (id === "web") return "this repository";
    const platform = platforms[id];
    if (!platform?.repo) return "Not yet";
    return platform.tag ? `[${platform.repo} ${platform.tag}](https://github.com/${platform.repo}/releases/tag/${platform.tag} "verify:equals(${PLATFORMS}#${id}.tag)=${platform.tag}")` : `Not yet: [${platform.repo}](https://github.com/${platform.repo}) is waiting for a builder`;
  };
  const loads = (id, cases) => (id === "web" ? webPieces : (platforms[id]?.pieces ?? [])).includes(cases);
  const pieceRow = ({ name, cases }) =>
    cases
      ? `| ${name} | [\`${cases}.cases.json\`](https://github.com/ourostack/ouro-ui-core/blob/main/standard/hx/${cases}.cases.json) | ${ids.map((id) => (loads(id, cases) ? "Runs them" : "Not yet")).join(" | ")} |`
      : `| ${name} | [None yet](${PIECE_CASES_ISSUE}) | ${ids.map(() => "Needs cases").join(" | ")} |`;
  const lines = [
    START,
    "",
    // A blank line after each, so two kits' new versions don't conflict (#7302).
    ...ids.flatMap((id) => [`- **${PLATFORM_NAMES[id]}:** ${kit(id)}`, ""]),
    `Component names: ${ids.map((id) => `${PLATFORM_NAMES[id]} has ${have(id)} of ${components.length}`).join(", ")}.[^matrix]`,
    "",
    `Claim mappings: ${ids.map((id) => `${PLATFORM_NAMES[id]} ${mapped(id)} of ${claims.length}`).join(", ")}.[^matrix]`,
    "",
    `Components with no name there: ${ids.map(kinds).join("; ")}.[^matrix]`,
    "",
    "### Component implementations (source names only)",
    "",
    `| Component | ${ids.map((id) => `${PLATFORM_NAMES[id]} name`).join(" | ")} |`,
    `|---|${ids.map(() => "---").join("|")}|`,
    ...components.map((row) => `| ${row.web ? `[${row.name}](https://ui.ouroboros.bot/docs/${row.name}/)` : row.name} | ${ids.map((id) => (row[id] ? `\`${id === "web" ? row.name : row[id]}\`` : gapText(gaps, row.name, id, has))).join(" | ")} |`),
    "",
    "### Claim mappings (not test results)",
    "",
    `| Claim | Tier | Kind | ${ids.map((id) => PLATFORM_NAMES[id]).join(" | ")} |`,
    `|---|---|---|${ids.map(() => "---").join("|")}|`,
    ...claims.map((row) => `| \`${row.id}\` | ${row.tier} | ${row.kind} | ${ids.map((id) => CLAIM_CELL[row[id]]).join(" | ")} |`),
    "",
    "### Foundations",
    "",
    "The pieces parts are made from. A platform has a piece when its own tests run core's shared cases for it.[^foundations]",
    "",
    `| Piece | Shared cases | ${ids.map((id) => PLATFORM_NAMES[id]).join(" | ")} |`,
    `|---|---|${ids.map(() => "---").join("|")}|`,
    ...PIECES.map(pieceRow),
    "",
    END,
  ];
  return lines.join("\n");
}

/** The page with its generated part replaced. */
export function renderPage(page, data) {
  const start = page.indexOf(START);
  const end = page.indexOf(END);
  if (start < 0 || end < start) throw new Error(`${PAGE} has lost its generated region's markers. ${FIX}`);
  return `${page.slice(0, start)}${renderMatrix(data)}${page.slice(end + END.length)}`;
}

/** The data the page renders from, read from the repository. */
export function readData(read = (path) => readFileSync(join(root, path), "utf8")) {
  return {
    web: webComponents(),
    platforms: JSON.parse(read(PLATFORMS)),
    componentClaims: JSON.parse(read("scripts/parity-data/components.claims.json")),
    actionClaims: JSON.parse(read("scripts/parity-data/actions.claims.json")),
    gaps: JSON.parse(read(GAPS)).gaps,
    webPieces: pieceNames("web", Object.fromEntries(readdirSync(join(root, "test")).map((name) => `test/${name}`).filter((path) => pieceTests("web").test(path)).map((path) => [path, read(path)]))),
  };
}

export class Unreadable extends Error {}

/**
 * How long to wait before each retry of a 5xx or a network error: 5s, then 20s. Three attempts total, so a GitHub 503
 * (ourostack/ouro-ui-apple's run 45308495839) that clears before the third try never reaches Unreadable. A 4xx (a 404 is
 * real drift) throws on the first try, with no retry.
 */
const RETRY_DELAYS_MS = [5000, 20000];

/**
 * A GET of an address's text. It returns null for a 404 when `allow404`, retries a 5xx or a network error up to twice (the
 * delays above, logged before each; a body that breaks off partway is a network error, #7234), and throws Unreadable for
 * a 4xx straight away or once the retries are spent. A caller can name `second`, the same file by another route (#7157):
 * after two server errors the last try goes there, and so does every later file that has one, so an outage costs its waits
 * once a client and not once a file.
 */
const client = (fetch, token, { wait = (ms) => delay(ms), log = console.log } = {}) => {
  let firstRouteDown = false;
  return async (first, { allow404 = false, second } = {}) => {
    let serverErrors = 0;
    for (let attempt = 0; ; attempt++) {
      let response;
      let networkError;
      const { url, accept } = second && firstRouteDown ? second : { url: first };
      try {
        response = await fetch(url, { headers: { ...(accept ? { accept } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}) } });
        if (response.ok) return await response.text();
      } catch (error) {
        networkError = error;
      }
      if (!networkError) {
        if (allow404 && response.status === 404) return null;
        if (response.status < 500) throw new Unreadable(`${url} answered ${response.status}`);
        serverErrors += 1;
        if (second && serverErrors === RETRY_DELAYS_MS.length) firstRouteDown = true;
      }
      const message = networkError ? `${url}: ${networkError.message}` : `${url} answered ${response.status}`;
      if (attempt >= RETRY_DELAYS_MS.length) throw new Unreadable(message);
      const delayMs = RETRY_DELAYS_MS[attempt];
      log(`::warning::${message}. Retrying in ${delayMs / 1000}s (attempt ${attempt + 2} of ${RETRY_DELAYS_MS.length + 1}).`);
      await wait(delayMs);
    }
  };
};

/**
 * The text of every file under a commit whose path matches `pattern`, by path. Each comes from the raw host, or from
 * GitHub's API at the same commit when the raw host is down.
 */
async function readFiles(get, repo, commit, pattern) {
  const tree = JSON.parse(await get(`https://api.github.com/repos/${repo}/git/trees/${commit}?recursive=1`));
  const files = {};
  for (const path of tree.tree.map((node) => node.path).filter((path) => pattern.test(path))) {
    const second = { url: `https://api.github.com/repos/${repo}/contents/${path}?ref=${commit}`, accept: "application/vnd.github.raw+json" };
    files[path] = await get(`https://raw.githubusercontent.com/${repo}/${commit}/${path}`, { second });
  }
  return files;
}

/** Apple's facts: its components at the release versions.json pins, which the scheduled check holds to GitHub. */
export async function gatherApple({ fetch = globalThis.fetch, token, apple, wait, log }) {
  const get = client(fetch, token, { wait, log });
  const files = await readFiles(get, APPLE, apple.commit, KIT_SOURCES.apple.files);
  const tests = await readFiles(get, APPLE, apple.commit, pieceTests("apple"));
  return { repo: APPLE, tag: apple.tag, commit: apple.commit, components: KIT_SOURCES.apple.components(files), pieces: pieceNames("apple", tests) };
}

/**
 * Each other kit's newest release, its commit and the components its source names, with a note for a kit whose repository
 * does not exist. Given `only`, it reads that kit alone and keeps each other kit as `stored` has it.
 */
export async function gatherKits({ fetch = globalThis.fetch, token, only, stored, wait, log }) {
  const get = client(fetch, token, { wait, log });
  const kits = {};
  for (const [id, repo] of Object.entries(KITS)) {
    if (only !== undefined && id !== only) {
      kits[id] = stored[id];
      continue;
    }
    const found = await get(`https://api.github.com/repos/${repo}`, { allow404: true });
    const latest = found === null ? null : await get(`https://api.github.com/repos/${repo}/releases/latest`, { allow404: true });
    const tag = latest === null ? null : JSON.parse(latest).tag_name;
    const commit = tag ? JSON.parse(await get(`https://api.github.com/repos/${repo}/commits/${tag}`)).sha : null;
    const source = KIT_SOURCES[id];
    const components = source && commit ? source.components(await readFiles(get, repo, commit, source.files)) : [];
    const pieces = commit ? pieceNames(id, await readFiles(get, repo, commit, pieceTests(id))) : [];
    kits[id] = { repo, tag, commit, components, pieces };
    if (source?.specs && commit) kits[id].claims = kitClaims(await readFiles(get, repo, commit, source.specs));
  }
  return kits;
}

/** platforms.json's facts, read from GitHub: every kit's, or with `only`, that kit's, and the others as `stored` has them. */
export async function gather(options) {
  return {
    $comment: `Generated by node scripts/parity-matrix.mjs --write from GitHub; do not edit. ${PAGE} is rendered from it.`,
    apple: options.only === undefined || options.only === "apple" ? await gatherApple(options) : options.stored.apple,
    ...(await gatherKits(options)),
  };
}


/**
 * What `--live` reports: platforms.json's Apple components against the components of the release versions.json pins, read
 * from GitHub. A kit's newer release is no drift; the Pages build writes it.
 */
export function pinnedDrift(stored, apple) {
  if (JSON.stringify(apple) === JSON.stringify(stored.apple)) return [];
  return [`${PLATFORMS}'s Apple components differ from ${apple.tag} on GitHub, the release ${VERSIONS} pins. ${FIX}`];
}

async function main(args) {
  const read = (path) => readFileSync(join(root, path), "utf8");
  const report = (problems) => {
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `behind=${problems.length > 0}\n`);
    for (const problem of problems) console.log(`::error::${problem}`);
    return problems.length > 0 ? 1 : 0;
  };
  const unreadable = (error) => {
    if (!(error instanceof Unreadable)) throw error;
    console.log(`::error::${error.message}. Not drift: run it again later.`);
    return 2;
  };
  if (args.includes("--render")) {
    writeFileSync(join(root, PAGE), renderPage(read(PAGE), readData(read)));
    console.log(`Rendered ${PAGE} from its data.`);
    return 0;
  }
  if (args.includes("--write")) {
    const only = args.includes("--kit") ? args[args.indexOf("--kit") + 1] : undefined;
    if (only !== undefined && only !== "apple" && !(only in KITS)) {
      console.log(`::error::--kit takes apple, ${Object.keys(KITS).join(" or ")}, not ${only}.`);
      return 1;
    }
    const stored = only === undefined ? undefined : JSON.parse(read(PLATFORMS));
    let facts;
    try {
      facts = await gather({ token: process.env.GH_TOKEN, apple: JSON.parse(read(VERSIONS)).apple, only, stored });
    } catch (error) {
      return unreadable(error);
    }
    writeFileSync(join(root, PLATFORMS), `${JSON.stringify(facts, null, 2)}\n`);
    writeFileSync(join(root, PAGE), renderPage(read(PAGE), readData(read)));
    console.log(`Wrote ${PLATFORMS} and ${PAGE}.`);
    return 0;
  }
  if (args.includes("--live")) {
    let apple;
    try {
      apple = await gatherApple({ token: process.env.GH_TOKEN, apple: JSON.parse(read(VERSIONS)).apple });
    } catch (error) {
      return unreadable(error);
    }
    const problems = pinnedDrift(JSON.parse(read(PLATFORMS)), apple);
    if (problems.length > 0 || args.includes("--pins")) {
      if (problems.length === 0) console.log(`${PLATFORMS}'s Apple components are ${apple.tag}'s on GitHub.`);
      return report(problems);
    }
  }
  const problems = renderPage(read(PAGE), readData(read)) === read(PAGE) ? [] : [`${PAGE} differs from what its data renders. ${FIX}`];
  if (problems.length === 0) console.log(`${PAGE} shows what its data says.`);
  return report(problems);
}


if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
