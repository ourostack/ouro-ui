// The adoption ledger: reads live state from GitHub (releases, repository files, code search, CI artifacts,
// merged pull requests, the `adoption` tracking issues) and writes site/src/adoption/ledger.json, which the
// /adoption/ page renders. Needs only Node and `gh`. See scripts/adoption/README.md.
//
//   node scripts/adoption/ledger.mjs [--out <file>] [--only <surface id>[,<id>]]
//
// Every cell is { value, note, source, measuredAt }. A measurement that could not be made is value null with a
// note saying why: nothing is invented.
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { currentTrials } from "../agent-benchmark/page.mjs";
import { summarize } from "../agent-benchmark/run.mjs";
import { webComponents } from "../parity-matrix.mjs";
import { headline as reviewHeadline, publishedRuns as publishedReviews, seriesOf, tally } from "../model-reviews/page.mjs";

const here = dirname(fileURLToPath(import.meta.url));
export const configPath = join(here, "ledger.config.json");
export const defaultOut = resolve(here, "../../site/src/adoption/ledger.json");

const sleepSync = (ms) => ms > 0 && Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** The real `gh`: returns stdout as a string, or a Buffer with `binary`. Throws with gh's message on failure. */
export function realGh(args, { binary = false } = {}) {
  try {
    return execFileSync("gh", args, { encoding: binary ? "buffer" : "utf8", maxBuffer: 512 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] });
  } catch (error) {
    const message = String(error.stderr || error.message).trim().split("\n")[0];
    throw new Error(`gh ${args.slice(0, 3).join(" ")}: ${message}`, { cause: error });
  }
}

const norm = (tag) => String(tag ?? "").replace(/^v/, "");
/** Two versions' order, part by part, as numbers: negative when a is older. */
const compareVersions = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split(".").map(Number));
  return [0, 1, 2].map((i) => (x[i] ?? 0) - (y[i] ?? 0)).find((d) => d !== 0) ?? 0;
};
const short = (sha) => String(sha).slice(0, 7);
const blob = (repo, path) => `https://github.com/${repo}/blob/HEAD/${path}`;

/** The repository whose `adoption-data` branch holds the published ledger and its history. */
const LEDGER_REPO = "ourostack/ouro-ui";

export function createContext({ gh = realGh, now = () => new Date(), sleep = sleepSync, searchGapMs = 6500, searchBudgetMs = 15 * 60_000, searchCache = null } = {}) {
  const cache = new Map();
  const memo = (key, make) => {
    if (!cache.has(key)) {
      try {
        cache.set(key, { ok: make() });
      } catch (error) {
        cache.set(key, { error: error.message });
      }
    }
    const entry = cache.get(key);
    if ("error" in entry) throw new Error(entry.error);
    return entry.ok;
  };
  let lastSearch = 0;
  const overBudget429 = { searches: 0, succeeded: 0, cappedSleeps: 0, cappedSleepMs: 0 };
  // GitHub rate-limits the workflow token's code search hard. Without a bound the waits add up past the hourly run's
  // timeout and nothing is published, so the waits share one budget; after it, a search is left unmeasured.
  const searchDeadline = now().getTime() + searchBudgetMs;
  const outOfTime = () => new Error("code search's time budget ran out (GitHub rate limited it)");
  const api = (path, extra = []) => JSON.parse(gh(["api", path, ...extra]));
  const text = (path) => Buffer.from(JSON.parse(gh(["api", path])).content, "base64").toString("utf8");
  const nextSearchCache = {};
  const SEARCH_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;
  const headCommit = (repo) => memo(`head:${repo}`, () => api(`repos/${repo}/commits/HEAD`).sha);
  const rememberSearch = (repo, query, entry) => {
    nextSearchCache[repo] = { ...nextSearchCache[repo], [query]: entry };
  };
  /** Code search is limited to 10 requests a minute, so each waits its turn and a refusal is retried. */
  const search = (query, repo) =>
    memo(`search:${repo}:${query}`, () => {
      const cached = searchCache?.[repo]?.[query];
      if (cached) {
        try {
          if (headCommit(repo) === cached.commit && now().getTime() - Date.parse(cached.at) < SEARCH_CACHE_MAX_AGE_MS) {
            rememberSearch(repo, query, cached);
            return { total: cached.total, paths: cached.paths };
          }
        } catch {
          // the repository's current commit could not be read; search live instead
        }
      }
      let counted = false;
      for (let attempt = 0; ; attempt += 1) {
        const wait = lastSearch + searchGapMs - now().getTime();
        if (now().getTime() + Math.max(wait, 0) > searchDeadline) throw outOfTime();
        if (wait > 0) sleep(wait);
        lastSearch = now().getTime();
        try {
          const data = JSON.parse(gh(["api", "-X", "GET", "search/code", "-f", `q=${query} repo:${repo}`, "-f", "per_page=100"]));
          const result = { total: data.total_count, paths: data.items.map((item) => item.path) };
          if (searchCache) {
            try {
              rememberSearch(repo, query, { commit: headCommit(repo), at: now().toISOString(), ...result });
            } catch {
              // the repository's current commit could not be read; the result still returns, just not cached
            }
          }
          if (counted) overBudget429.succeeded++;
          return result;
        } catch (error) {
          if (attempt >= 4 || !/rate limit|403|429|try again in|secondary|abuse/i.test(error.message)) throw error;
          // GitHub says how long to wait ("try again in 14.9s"); a long wait is capped, and the next attempt asks again.
          const told = /try again in ([\d.]+)(ms|s)/i.exec(error.message);
          const requested = told && Math.ceil(Number(told[1]) * (told[2] === "ms" ? 1 : 1000));
          const pause = told ? Math.min(90000, requested + 1000) : 30000;
          const at = now().getTime();
          if (at + pause > searchDeadline) throw new Error(`${error.message}; code search's time budget ran out`, { cause: error });
          sleep(pause);
          // Count only a wait the cap made possible, once per memoized term even if it is refused again.
          if (Number.isFinite(requested) && requested > searchDeadline - at && /\bHTTP 429\b/i.test(error.message)) {
            if (!counted) overBudget429.searches++;
            counted = true;
            overBudget429.cappedSleeps++;
            overBudget429.cappedSleepMs += pause;
          }
        }
      }
    });
  /** GitHub's code search returns nothing for a query with more than two OR terms, so each term is searched on its own and the files joined. */
  const searchAny = (query, repo) => {
    const paths = new Set();
    for (const term of query.split(" OR ")) for (const path of search(term, repo).paths) paths.add(path);
    const parts = query.split(" OR ").map((term) => search(term, repo));
    return { total: parts.length === 1 ? parts[0].total : paths.size, paths: [...paths] };
  };
  return {
    gh,
    now,
    sleep,
    memo,
    api,
    text,
    search: searchAny,
    searchCache: nextSearchCache,
    overBudget429: () => ({ ...overBudget429, failed: overBudget429.searches - overBudget429.succeeded }),
    stamp: () => now().toISOString(),
    releases: (repo) =>
      memo(`releases:${repo}`, () =>
        gh(["api", "--paginate", `repos/${repo}/releases`, "--jq", ".[]|select(.draft|not)|select(.prerelease|not)|{tag:.tag_name,at:.published_at,url:.html_url}"])
          .split("\n")
          .filter(Boolean)
          .map((line) => JSON.parse(line))
          .sort((a, b) => b.at.localeCompare(a.at)),
      ),
    tree: (repo) =>
      memo(`tree:${repo}`, () => {
        const data = api(`repos/${repo}/git/trees/HEAD?recursive=1`);
        return { paths: data.tree.filter((node) => node.type === "blob").map((node) => node.path), truncated: Boolean(data.truncated) };
      }),
    /** The text of many files, 50 to a request. One dropped request would lose the whole product, so each is tried three times. */
    texts: (repo, paths) => {
      const [owner, name] = repo.split("/");
      const out = [];
      for (let from = 0; from < paths.length; from += 50) {
        const files = paths.slice(from, from + 50).map((path, i) => `f${i}: object(expression: ${JSON.stringify(`HEAD:${path}`)}) { ... on Blob { text } }`);
        const query = `query={ repository(owner: ${JSON.stringify(owner)}, name: ${JSON.stringify(name)}) { ${files.join(" ")} } }`;
        for (let tries = 1; ; tries += 1) {
          try {
            for (const file of Object.values(JSON.parse(gh(["api", "graphql", "-f", query])).data.repository)) out.push(file?.text ?? "");
            break;
          } catch (error) {
            if (tries === 3) throw error;
            sleep(5000);
          }
        }
      }
      return out;
    },
    repoInfo: (repo) => memo(`repo:${repo}`, () => api(`repos/${repo}`)),
  };
}

const cell = (ctx, value, { note, source } = {}) => ({ value, note: note ?? null, source: source ?? null, measuredAt: ctx.stamp() });
const unmeasured = (ctx, why, source) => cell(ctx, null, { note: `not measured: ${why}`, source });
const attempt = (ctx, source, make) => {
  try {
    return make();
  } catch (error) {
    return unmeasured(ctx, error.message, source);
  }
};

// ---- Ouro UI pins ----------------------------------------------------------------------------------------

export function latestReleases(ctx, config) {
  const out = {};
  for (const [key, entry] of Object.entries(config.latest)) {
    try {
      const list = ctx.releases(entry.repo);
      out[key] = { ...entry, tag: list[0].tag, at: list[0].at, url: list[0].url, count: list.length, error: null };
    } catch (error) {
      out[key] = { ...entry, tag: null, at: null, url: `https://github.com/${entry.repo}/releases`, count: 0, error: error.message };
    }
  }
  return out;
}

/** How many stable releases were published after `since` (an ISO date). */
const releasesAfter = (releases, since) => releases.filter((release) => release.at > since).length;

/** A product has a day to take a release: a missing release older than this is late. */
export const LATE_AFTER_MS = 24 * 60 * 60 * 1000;

/** How many of the releases published after `since` came out more than a day before `now`. */
const lateAfter = (ctx, releases, since) => {
  const cutoff = new Date(ctx.now().getTime() - LATE_AFTER_MS).toISOString();
  return releases.filter((release) => release.at > since && release.at <= cutoff).length;
};

/** The stable release `tag`, when it came out after every release in `releases` (the run's earlier read), else null. */
function releaseAfterSnapshot(ctx, repo, tag, releases) {
  try {
    const release = ctx.api(`repos/${repo}/releases/tags/${tag}`);
    if (!release || release.draft || release.prerelease) return null;
    const newest = releases.reduce((at, item) => (item.at > at ? item.at : at), "");
    return release.published_at > newest ? { at: release.published_at } : null;
  } catch {
    return null;
  }
}

function measurePin(ctx, surface, pin, latest, published = null) {
  const target = latest[pin.latest];
  const base = { label: pin.label, latestOf: target.repo, latestTag: target.tag };
  if (pin.from === "self") return { ...base, tag: target.tag, behind: 0, late: 0, note: "This repository is the release." };
  if (pin.from === "none") return { ...base, tag: null, behind: null, late: null, note: pin.reason };
  const file = pin.from === "published" ? published?.path : pin.file;
  const source = pin.from === "published" ? published?.source : blob(surface.repo, file);
  try {
    if (pin.from === "published" && !published) throw new Error("no published evidence");
    const raw = pin.from === "published" ? null : ctx.text(`repos/${surface.repo}/contents/${file}`);
    if (pin.from === "lock") {
      const entry = JSON.parse(raw).sources.find((item) => item.id === pin.source);
      if (!entry) throw new Error(`${file} has no source ${pin.source}`);
      const date = ctx.api(`repos/${entry.repository}/commits/${entry.commit}`).commit.committer.date;
      const releases = ctx.releases(target.repo);
      return { ...base, source, tag: `copy of ${date.slice(0, 10)}`, behind: releasesAfter(releases, date), late: lateAfter(ctx, releases, date), note: `Vendored copy of ${entry.repository}, committed ${date.slice(0, 10)}.` };
    }
    const tag = pin.from === "published" ? published.pins?.[pin.label] : pin.from === "json" ? JSON.parse(raw)[pin.key] : (new RegExp(pin.regex).exec(raw) ?? [])[1];
    if (!tag) throw new Error(`no version found in ${file}`);
    // A library's floor (SwiftPM's `from:`) with no resolved file committed builds against the newest release of its major,
    // so it lacks none while that release is in its range; it keeps the floor low on purpose, for apps on older minors.
    const [floorMajor] = norm(tag).split(".");
    if (pin.range === "major" && norm(target.tag).split(".")[0] === floorMajor && compareVersions(norm(target.tag), norm(tag)) >= 0) {
      return { ...base, source, tag: `${tag} and up`, behind: 0, late: 0, note: `A floor, from: "${tag}", with no resolved file: it builds against the newest ${floorMajor}.x, ${target.tag}.` };
    }
    const releases = ctx.releases(target.repo);
    const found = releases.find((release) => norm(release.tag) === norm(tag));
    if (!found) {
      // A release published after this run read the list is newer than every release in it, so the pin lacks none.
      const newer = releaseAfterSnapshot(ctx, target.repo, tag, releases);
      if (newer) return { ...base, source, tag, behind: 0, late: 0, note: `${tag} came out at ${newer.at}, after this run read ${target.repo}'s releases.` };
      return { ...base, source, tag, behind: null, late: null, note: `${tag} is not among ${target.repo}'s stable releases.` };
    }
    return { ...base, source, tag, behind: releasesAfter(releases, found.at), late: lateAfter(ctx, releases, found.at), note: null };
  } catch (error) {
    return { ...base, source, tag: null, behind: null, late: null, note: `not measured: ${error.message}` };
  }
}

export function measurePins(ctx, surface, latest, published = null) {
  const home = published?.source ?? `https://github.com/${surface.repo}`;
  const pins = surface.pins.map((pin) => measurePin(ctx, surface, pin, latest, published));
  if (pins.length === 0) return cell(ctx, [], { note: "No dependency on Ouro UI found in its files.", source: home });
  const known = pins.every((pin) => pin.behind !== null);
  return cell(ctx, pins, { note: known ? null : "At least one pin could not be read.", source: pins.find((pin) => pin.source)?.source ?? home });
}

/**
 * On current Ouro UI: it has pins, every pin could be read, and none lacks a release that has been out for more than a
 * day. Ouro UI releases several times a day, so "no release behind" would hold only for the minutes after a product
 * updates; a day is the program's own target (LATE_AFTER_MS), and the behind count stays in the cell for context.
 */
export const isCurrent = (pinsCell) => Array.isArray(pinsCell.value) && pinsCell.value.length > 0 && pinsCell.value.every((pin) => typeof pin.behind === "number" && pin.late === 0);

// ---- HX and AX -------------------------------------------------------------------------------------------

const searchUrl = (repo, query) => `https://github.com/search?q=${encodeURIComponent(`${query} repo:${repo}`)}&type=code`;

export function measureHx(ctx, surface) {
  const hx = surface.hx;
  const source = `https://github.com/${surface.repo}`;
  if (hx.kind === "na") return cell(ctx, "n/a", { note: hx.reason, source });
  return attempt(ctx, source, () => {
    if (hx.kind === "apple") {
      const components = ctx.search(hx.components, surface.repo).total;
      const foundation = ctx.search(hx.foundation, surface.repo).total;
      const value = components >= 5 ? "full" : components > 0 || foundation > 0 ? "partial" : "none";
      return cell(ctx, value, { note: `${components} source files use an OuroHX component (Button, Toast, Banner, Sheet, EmptyState); ${foundation} use OuroHX itself, tokens, motion, fonts or haptics.`, source: searchUrl(surface.repo, hx.components) });
    }
    let installed = null;
    let note = "";
    if (!hx.self) {
      const tree = ctx.tree(surface.repo);
      const names = new Set();
      for (const path of tree.paths) {
        const match = new RegExp(hx.treeDirs).exec(path);
        if (match && !/\.(test|stories)\./.test(path)) names.add(match[2]);
      }
      installed = names.size;
      note += `${installed} installed Ouro components${tree.truncated ? " (the file list was truncated)" : ""}; `;
    }
    const imports = ctx.search(hx.search, surface.repo).total;
    const tokens = ctx.search(hx.tokens, surface.repo).total;
    note += `${imports} files import them; ${tokens} files mention the Ouro tokens or theme.`;
    const used = hx.self ? imports : Math.min(installed, imports);
    const value = used >= 20 ? "full" : (installed ?? 0) > 0 || imports > 0 || tokens > 0 ? "partial" : "none";
    return cell(ctx, value, { note, source: searchUrl(surface.repo, hx.search) });
  });
}

const SOURCE_FILE = /\.(tsx?|jsx?|mdx|astro)$/;
const NOT_THE_APP = /(^|\/)(components|lib)\/ouro\/|\.(test|spec|stories)\.|(^|\/)(tests?|__tests__|e2e|scripts|node_modules)\//;
const PART_IMPORT = /(?:\bfrom|\bimport)\s*\(?\s*["'](?:[^"']*\bcomponents|\.\.?)\/ouro\/[^"'/]+\/([^"'/]+?)(?:-parts)?(?:\.tsx)?["']/g;

/**
 * The Ouro HX parts a web product uses, by the names web's registry gives them: those its own code imports. A part that is
 * only installed, or that only another part draws, doesn't count. It searches no code, so a search GitHub turns away
 * leaves it measured. scripts/part-needs.mjs ranks what the other kits lack by it.
 */
export function measureParts(ctx, surface, names) {
  const source = `https://github.com/${surface.repo}`;
  if (surface.privateRepo) return unmeasured(ctx, "the repository is private, so a public run cannot read it");
  if (surface.hx.kind !== "web" || surface.hx.self) return cell(ctx, "n/a", { source });
  return attempt(ctx, source, () => {
    const tree = ctx.tree(surface.repo);
    if (tree.truncated) throw new Error("the repository's file list was truncated");
    const inKit = new RegExp(surface.hx.treeDirs);
    if (!tree.paths.some((path) => inKit.test(path))) return cell(ctx, [], { source });
    const used = new Set();
    for (const text of ctx.texts(surface.repo, tree.paths.filter((path) => SOURCE_FILE.test(path) && !NOT_THE_APP.test(path)))) {
      for (const [, part] of text.matchAll(PART_IMPORT)) used.add(part);
    }
    return cell(ctx, names.filter((name) => used.has(name)), { source });
  });
}

export function measureAx(ctx, surface, config) {
  const ax = surface.ax;
  const source = `https://github.com/${surface.repo}`;
  if (ax.kind === "na") return cell(ctx, "n/a", { note: ax.reason, source });
  if (ax.kind === "none") return cell(ctx, "no", { note: ax.reason, source });
  return attempt(ctx, source, () => {
    if (ax.kind === "apple") {
      const total = ctx.search(`"import ${config.ax.appleImport}"`, surface.repo).total;
      return cell(ctx, total > 0 ? "yes" : "no", { note: `${total} source files import OuroAX.`, source: searchUrl(surface.repo, `"import ${config.ax.appleImport}"`) });
    }
    const exclude = ax.exclude ? new RegExp(ax.exclude) : null;
    const hits = ctx.search(ax.search, surface.repo).paths.filter((path) => !exclude || !exclude.test(path));
    const vendored = ax.vendored ? ctx.tree(surface.repo).paths.filter((path) => path.includes(ax.vendored)).length : 0;
    const value = hits.length > 0 || vendored > 0 ? "yes" : "no";
    const parts = [`${hits.length} files use defineCommand, bindAx or ax-mcp${exclude ? " outside the kit's own copy, its tests and fixtures" : ""}`];
    if (vendored) parts.push(`${vendored} kit files are vendored`);
    if (ax.note) parts.push(ax.note);
    return cell(ctx, value, { note: `${parts.join("; ")}.`, source: searchUrl(surface.repo, ax.search) });
  });
}

// ---- Actions on the one-action model --------------------------------------------------------------------

/** A declaration file the action generator writes: `actions.json`, with `generator: "ouro-actions <version>"`. */
const ACTIONS_FILE = /(^|\/)actions\.json$/;
/** Test fixtures and benchmark copies declare actions too, but are not the product's own. */
const ACTIONS_EXCLUDE = /(^|\/)(tests?|fixtures?|__fixtures__|agent-benchmark|node_modules)\//;

/**
 * The actions a product declares on the one-action model: the generated `actions.json` files in its repository
 * (ouro-ui-core's `ouro-actions` writes them from an `*.actions.mts` declaration), each action counted once per set.
 */
export function measureActions(ctx, surface) {
  const source = `https://github.com/${surface.repo}`;
  return attempt(ctx, source, () => {
    const tree = ctx.tree(surface.repo);
    const files = tree.paths.filter((path) => ACTIONS_FILE.test(path) && !ACTIONS_EXCLUDE.test(path));
    const ids = new Set();
    const sets = [];
    for (const file of files) {
      let data;
      try {
        data = JSON.parse(ctx.text(`repos/${surface.repo}/contents/${file}`));
      } catch {
        continue;
      }
      if (!/^ouro-actions\b/.test(String(data?.generator ?? "")) || !Array.isArray(data.actions)) continue;
      for (const action of data.actions) ids.add(`${data.set ?? file}:${action.id}`);
      sets.push({ file, set: data.set ?? null, generator: data.generator, count: data.actions.length });
    }
    if (sets.length === 0) {
      if (tree.truncated) throw new Error("the repository's file list was truncated and no declared actions were found in what it returned");
      return cell(ctx, 0, { note: "No actions declared on the one-action model: no actions.json written by ouro-actions in the repository.", source });
    }
    const parts = sets.map((item) => `${item.count} in ${item.set ? `the "${item.set}" set` : item.file} (${item.file}, ${item.generator})`);
    return cell(ctx, ids.size, { note: `Declared once and generated by ouro-actions: ${parts.join("; ")}.`, source: blob(surface.repo, sets[0].file) });
  });
}

// ---- X-ray -----------------------------------------------------------------------------------------------

function readArtifactReport(ctx, repo, artifact, tmp, wanted = "report.json") {
  return ctx.memo(`artifact:${repo}:${artifact.id}:${wanted}`, () => {
    const file = join(tmp, `${artifact.id}.zip`);
    writeFileSync(file, ctx.gh(["api", `repos/${repo}/actions/artifacts/${artifact.id}/zip`], { binary: true }));
    // `report.json` at the artifact's root, or in a folder when the upload named several paths (`xray/report.json`).
    const names = execFileSync("unzip", ["-Z1", file], { maxBuffer: 16 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] }).toString("utf8").split("\n").filter((name) => name === wanted || name.endsWith(`/${wanted}`));
    const name = names.sort((a, b) => a.split("/").length - b.split("/").length)[0];
    if (!name) throw new Error(`artifact ${artifact.name} has no ${wanted}`);
    const out = execFileSync("unzip", ["-p", file, name], { maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "ignore"] });
    return JSON.parse(out.toString("utf8"));
  });
}

/** The surfaces a report checks: those its claims are about (`cli`, `mcp`, `tools`, `app-intents`). An action claims report has none. */
const surfacesOf = (report) => [...new Set((report.claims ?? []).map((claim) => claim.surface).filter((surface) => typeof surface === "string"))].sort();

// ---- A released claim set ----------------------------------------------------------------------------------

const CLAIM_SETS = "scripts/ax-claim-sets.json";
/** The surfaces Ouro AX's claim set covers; an X-ray of other surfaces (App Intents) checks another kit's claim set. */
const OURO_AX_SURFACES = ["cli", "http", "mcp", "tools", "ui"];

/** The claim sets an Ouro UI release publishes, newest first, or null when that release publishes none. */
function releasedClaimSets(ctx, repo, tag) {
  return ctx.memo(`claim-sets:${repo}:${tag}`, () => {
    let manifest;
    try {
      manifest = JSON.parse(ctx.text(`repos/${repo}/contents/${CLAIM_SETS}?ref=${tag}`));
    } catch {
      return null;
    }
    return manifest?.tool === "ouro-ax-claim-sets" && Array.isArray(manifest.sets) ? manifest.sets : null;
  });
}

/**
 * How many Ouro UI releases have shipped claim set `set` (by hash) or a newer one: the release it first shipped in, and
 * every release after it. A release that publishes a claim set lists every one before it too, so the releases listing
 * `set` are the newest ones, and a binary search finds where they start.
 */
function releasesSince(ctx, web, set) {
  const releases = ctx.releases(web.repo);
  if (set.firstRelease) {
    const at = releases.findIndex((release) => release.tag === set.firstRelease);
    if (at >= 0) return at + 1;
  }
  const lists = (index) => (releasedClaimSets(ctx, web.repo, releases[index].tag) ?? []).some((item) => item.hash === set.hash);
  let low = 0;
  let high = releases.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (lists(mid)) low = mid + 1;
    else high = mid;
  }
  return low;
}

/**
 * Each Ouro AX X-ray report's claim set against the ones Ouro UI's latest release publishes. A claim set no release
 * published came from a local or branch build. A released one may be older: it says how far behind it is, and fails
 * only when a newer claim set adds a claim for a surface the product lists.
 */
function checkClaimSets(ctx, surface, latest, newest) {
  const checks = [];
  const problems = [];
  const web = latest?.web;
  for (const item of newest) {
    const surfaces = surfacesOf(item.report);
    if (item.report.tool !== "ax-xray" || surfaces.length === 0 || !surfaces.every((name) => OURO_AX_SURFACES.includes(name))) continue;
    const name = [item.report.tool, ...surfaces].join(" ");
    if (!web?.tag) {
      problems.push(`Ouro UI's latest release couldn't be read (${web?.error ?? "no release"}), so ${name}'s claim set can't be checked`);
      continue;
    }
    const sets = releasedClaimSets(ctx, web.repo, web.tag);
    if (!sets?.length) {
      problems.push(`Ouro UI ${web.tag} publishes no claim sets (${CLAIM_SETS}), so ${name}'s claim set can't be checked`);
      continue;
    }
    const { version, hash } = item.report.claimSet ?? {};
    const index = sets.findIndex((set) => set.hash === hash);
    if (index < 0) {
      problems.push(`${name}'s claim set ${version ?? "with no version"} (${String(hash).slice(0, 12)}) isn't one an Ouro UI release published, so it came from a local or branch build`);
      continue;
    }
    const [newestSet] = sets;
    const own = new Set(sets[index].claims.map((claim) => claim.id));
    const adds = newestSet.claims.filter((claim) => !own.has(claim.id) && (surface.xraySurfaces ?? []).includes(claim.surface)).map((claim) => claim.id);
    const releasesBehind = index === 0 ? 0 : releasesSince(ctx, web, sets[index - 1]);
    checks.push({ tool: `${item.report.tool} ${item.report.checker?.version ?? ""}`.trim(), surfaces, version: sets[index].version, latest: newestSet.version, setsBehind: index, releasesBehind, adds });
    if (adds.length) {
      const by = [...new Set(newestSet.claims.filter((claim) => adds.includes(claim.id)).map((claim) => claim.surface))];
      problems.push(`Ouro UI's claim set ${newestSet.version} adds ${orList(adds)} for its ${orList(by)} doors, which ${name}'s ${sets[index].version} doesn't check`);
    }
  }
  return { checks, problems };
}

/** How many of the newest pushes to look back over for a workflow whose unaffected pushes report nothing. */
export const SKIP_LOOKBACK = 100;

/**
 * The reports of the newest push that ran the X-ray, for a workflow that passes without a report when a push can't affect
 * the X-ray (the config's `skipsUnaffected`). Such a push leaves the last reports true, so it is passed over. Any other push
 * may have changed the answer, so nothing older counts once one is reached: a push that failed or was cancelled, or one whose
 * reports expired or can't be read. A push still running has no answer yet: it is
 * passed over, and the cell's note says so.
 */
function newestReporting(ctx, entry, runs, tmp) {
  let skipped = 0;
  let running = 0;
  for (const run of runs) {
    if (run.status !== "completed") {
      running += 1;
      continue;
    }
    if (run.conclusion !== "success") throw new Error(`${entry.workflow} ended in ${run.conclusion} on a newer push, so no older report counts (${run.html_url})`);
    const artifacts = ctx.api(`repos/${entry.repo}/actions/runs/${run.id}/artifacts?per_page=50`).artifacts.filter((artifact) => /xray/i.test(artifact.name));
    if (artifacts.length === 0) {
      skipped += 1;
      continue;
    }
    if (artifacts.some((artifact) => artifact.expired)) throw new Error(`the newest reports of ${entry.workflow} have expired (${run.html_url})`);
    const reports = artifacts.map((artifact) => ({ report: readArtifactReport(ctx, entry.repo, artifact, tmp), run, entry, artifact, skipped, running }));
    return reports
      .filter(({ report }) => !entry.app || report.target?.app?.name?.toLowerCase() === entry.app.toLowerCase())
      .map((item) => ({ ...item, key: `${item.report.tool} ${surfacesOf(item.report).join(",")}` }));
  }
  throw new Error(`none of the newest ${runs.length} pushes to ${entry.branch ?? "main"} in ${entry.repo} has a report from ${entry.workflow}`);
}

/**
 * The newest report of each checker and surface, over a surface's sources, from a successful push to main in the source's
 * own repository, for the right app and still downloadable.
 */
export function measureXray(ctx, surface, latest = null) {
  const source = `https://github.com/${surface.repo}/actions`;
  if (surface.xray.length === 0) return unmeasured(ctx, "no X-ray runs in CI for this product yet", source);
  const tmp = mkdtempSync(join(tmpdir(), "ouro-adoption-xray-"));
  const found = [];
  const errors = [];
  try {
    for (const entry of surface.xray) {
      try {
        // Only a push to main counts: a pull request, a fork's own `main` or another branch can't stand for the product.
        const branch = entry.branch ?? "main";
        const runsAt = `repos/${entry.repo}/actions/workflows/${entry.workflow}/runs`;
        const ofBranch = `branch=${branch}&event=push`;
        const isPush = (run) => run.event === "push" && run.head_branch === branch && run.head_repository?.full_name === entry.repo;
        if (entry.skipsUnaffected) {
          found.push(...newestReporting(ctx, entry, ctx.api(`${runsAt}?per_page=${SKIP_LOOKBACK}&${ofBranch}`).workflow_runs.filter(isPush), tmp));
          continue;
        }
        const runs = ctx.api(`${runsAt}?status=success&per_page=3&${ofBranch}`).workflow_runs.filter(isPush);
        for (const run of runs) {
          const artifacts = ctx.api(`repos/${entry.repo}/actions/runs/${run.id}/artifacts?per_page=50`).artifacts.filter((artifact) => !artifact.expired && /xray/i.test(artifact.name));
          for (const artifact of artifacts) {
            let report;
            try {
              report = readArtifactReport(ctx, entry.repo, artifact, tmp);
            } catch {
              continue;
            }
            const name = report.target?.app?.name;
            if (entry.app && name?.toLowerCase() !== entry.app.toLowerCase()) continue;
            found.push({ report, run, entry, artifact, key: `${report.tool} ${surfacesOf(report).join(",")}` });
          }
        }
      } catch (error) {
        errors.push(error.message);
      }
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  if (found.length === 0) return unmeasured(ctx, errors[0] ?? `no report from a push to main in ${surface.xray.map((entry) => entry.repo).join(" or ")} among the latest successful runs`, source);
  return xrayCell(ctx, surface, latest, found);
}

/** The X-ray cell from the reports found, each `{ report, run }`: the newest of each checker and surface, their claims added up. */
function xrayCell(ctx, surface, latest, found) {
  found.sort((a, b) => b.report.at.localeCompare(a.report.at));
  // One report per checker and surface: the CLI X-ray, the MCP X-ray, the in-turn tools X-ray and ouro-actions' action
  // claims each count once, newest first, and their claims add up.
  const newest = [];
  for (const item of found) if (!newest.some((kept) => kept.key === item.key)) newest.push(item);
  const { report, run } = newest[0];
  const sum = (key) => newest.reduce((total, item) => total + (item.report.summary[key] ?? 0), 0);
  // Since ax-xray 1.7.0 a report's summary.checks is an object ({ pass, fail, skip }), not a number: count its fields.
  const checksOf = (summary) => {
    const checks = summary.checks;
    return typeof checks === "object" && checks !== null ? (checks.pass ?? 0) + (checks.fail ?? 0) + (checks.skip ?? 0) : (checks ?? 0);
  };
  const must = sum("must");
  const scored = newest.find((item) => typeof item.report.summary.score === "number");
  const surfaces = [...new Set(newest.flatMap((item) => surfacesOf(item.report)))].sort();
  const missingSurfaces = (surface.xraySurfaces ?? []).filter((listed) => !surfaces.includes(listed));
  const claimSets = checkClaimSets(ctx, surface, latest, newest);
  const notes = [];
  for (const problem of claimSets.problems) notes.push(`${problem}.`);
  for (const check of claimSets.checks) if (check.setsBehind > 0 && !check.adds.length) notes.push(`${[check.tool.split(" ")[0], ...check.surfaces].join(" ")} checks claim set ${check.version}, ${check.setsBehind} claim set${check.setsBehind === 1 ? "" : "s"} and ${check.releasesBehind} Ouro UI release${check.releasesBehind === 1 ? "" : "s"} behind ${check.latest}; the newer ones add no claim for its surfaces.`);
  if (newest.some((item) => surfacesOf(item.report).includes("app-intents"))) notes.push("The App Intents X-ray's claim set comes from Ouro UI Apple, which publishes no claim-set history yet, so it isn't checked against a release.");
  for (const { skipped, running, run: from } of new Map(newest.filter((item) => item.skipped || item.running).map((item) => [item.run.id, item])).values()) {
    const since = [];
    if (skipped) since.push(`${skipped === 1 ? "1 newer push" : `${skipped} newer pushes`} can't affect the X-ray, so ran none`);
    if (running) since.push(`${running === 1 ? "1 newer push is" : `${running} newer pushes are`} still being checked`);
    notes.push(`From the push at ${String(from.head_sha).slice(0, 9)}: ${since.join(", and ")}.`);
  }
  if (missingSurfaces.length) notes.push(`No X-ray report checks its ${orList(missingSurfaces)} doors yet, so its must claims can't pass.`);
  if (must === 0) notes.push("The claim set has no must claims yet, so conforming is trivial.");
  else if (newest.length > 1) notes.push(`Adds up the newest report of each checker and surface: ${newest.map((item) => [item.report.tool, ...surfacesOf(item.report)].join(" ")).join(", ")}.`);
  return cell(
    ctx,
    {
      claims: sum("claims"),
      holding: sum("holding"),
      must,
      mustHolding: sum("mustHolding"),
      score: scored?.report.summary.score ?? null,
      checks: newest.reduce((total, item) => total + checksOf(item.report.summary), 0),
      claimSet: report.claimSet?.version ?? null,
      tool: `${report.tool} ${report.checker?.version ?? ""}`.trim(),
      app: report.target?.app?.name ?? null,
      commit: report.target?.commit ?? null,
      reportAt: report.at,
      run: run.html_url,
      surfaces,
      missingSurfaces,
      claimSets: claimSets.checks,
      claimSetProblems: claimSets.problems,
      reports: newest.map((item) => ({ tool: `${item.report.tool} ${item.report.checker?.version ?? ""}`.trim(), surfaces: surfacesOf(item.report), claimSet: item.report.claimSet?.version ?? null, must: item.report.summary.must, mustHolding: item.report.summary.mustHolding, reportAt: item.report.at, run: item.run.html_url })),
    },
    { note: notes.length ? notes.join(" ") : null, source: run.html_url },
  );
}

/**
 * AX `must` claims pass in CI: a report exists, has must claims, every one holds, and the reports check every surface the
 * product lists, each with a claim set an Ouro UI release published and no newer one adding a claim for a listed surface. A
 * claim set with none is vacuous.
 */
export const mustPasses = (xrayCell) => Boolean(xrayCell.value) && xrayCell.value.must > 0 && xrayCell.value.mustHolding === xrayCell.value.must && (xrayCell.value.missingSurfaces ?? []).length === 0 && (xrayCell.value.claimSetProblems ?? []).length === 0;

// ---- A private product's published evidence ------------------------------------------------------------------

/** Published evidence older than this no longer says how the product stands. */
export const PUBLISHED_MAX_AGE_DAYS = 7;

/**
 * A private product's evidence, as its own CI publishes it to a public repository (the config's `published`), since a public
 * run can read neither its repository nor its runs. It is the product's word, so it counts only when it is schema 1, for this
 * product, dated in the past, at most a week old, and its counts are whole numbers.
 */
export function readPublished(ctx, surface) {
  const { repo, path } = surface.published;
  const data = JSON.parse(ctx.text(`repos/${repo}/contents/${path}`));
  if (data?.schema !== 1 || data.product !== surface.id) throw new Error(`${repo}/${path} isn't schema 1 evidence for ${surface.id}`);
  const at = Date.parse(data.publishedAt);
  const now = ctx.now().getTime();
  if (!Number.isFinite(at) || at > now + 5 * 60_000) throw new Error(`${repo}/${path} has no publishedAt in the past`);
  if (now - at > PUBLISHED_MAX_AGE_DAYS * 86_400_000) throw new Error(`${repo}/${path} was published ${data.publishedAt.slice(0, 10)}, more than ${PUBLISHED_MAX_AGE_DAYS} days ago`);
  const reports = data.xray?.reports ?? [];
  if (!Array.isArray(reports) || !reports.every((report) => typeof report?.tool === "string" && typeof report.at === "string" && report.summary && typeof report.summary === "object")) throw new Error(`${repo}/${path} has an X-ray report with no tool, date or summary`);
  const counts = [...(data.hx ? ["installed", "used", "otherControls", "statesRead"].map((key) => data.hx[key]) : []), ...reports.flatMap((report) => ["claims", "holding", "must", "mustHolding"].map((key) => report.summary[key]))];
  if (!counts.every(isCount)) throw new Error(`${repo}/${path} has a count that isn't a whole number`);
  return { ...data, path, source: blob(repo, path) };
}

/**
 * The pins, HX and X-ray cells from a private product's published evidence. HX is full when 20 or more Ouro components are
 * in use across the screens its X-ray read and no other control is on them. Each note says the product published it.
 */
export function measurePublished(ctx, surface, latest) {
  let published;
  try {
    published = readPublished(ctx, surface);
  } catch (error) {
    const why = `the repository is private, and its published evidence can't be read: ${error.message}`;
    return { pins: unmeasured(ctx, why), hx: unmeasured(ctx, why), xray: unmeasured(ctx, why) };
  }
  const { source, hx: seen, xray: checked } = published;
  const by = `Published by its own CI at ${published.publishedAt}; its repository is private.`;
  const pins = measurePins(ctx, surface, latest, published);
  const hx = !seen
    ? unmeasured(ctx, "its published evidence has no X-ray reading of its screens", source)
    : cell(ctx, seen.used >= 20 && seen.otherControls === 0 ? "full" : seen.used > 0 ? "partial" : "none", { note: `${seen.used} Ouro components in use across the ${seen.statesRead} screens its X-ray read, of ${seen.installed} installed; ${seen.otherControls} other controls. ${by}`, source });
  const reports = (checked?.reports ?? []).map((given) => {
    const report = { tool: given.tool, at: given.at, summary: given.summary, claimSet: given.claimSet, checker: { version: given.checker }, claims: (given.surfaces ?? []).map((name) => ({ surface: name })), target: { app: { name: null }, commit: published.commit ?? null } };
    return { report, run: { html_url: source }, key: `${report.tool} ${surfacesOf(report).join(",")}` };
  });
  const xray = reports.length ? xrayCell(ctx, surface, latest, reports) : unmeasured(ctx, "its published evidence has no X-ray report", source);
  if (xray.value) xray.note = [xray.note, by].filter(Boolean).join(" ");
  return { pins, hx, xray };
}

// ---- Ouro AX census --------------------------------------------------------------------------------------

/** A census report older than this no longer says how the product's doors stand. */
export const CENSUS_MAX_AGE_DAYS = 7;
const CENSUS_FILE = "census.json";
const CENSUS_MANIFEST = "scripts/ouro-census/dist-manifest.json";
const GAP_KEYS = ["weak", "undeclared", "unwalked", "stale"];
const orList = (items) => (items.length <= 1 ? items.join("") : `${items.slice(0, -1).join(", ")} or ${items.at(-1)}`);

/** The census checker hash an Ouro UI release ships in its manifest, or null when that release has none. */
function releasedChecker(ctx, repo, tag) {
  return ctx.memo(`census-manifest:${repo}:${tag}`, () => {
    let manifest;
    try {
      manifest = JSON.parse(ctx.text(`repos/${repo}/contents/${CENSUS_MANIFEST}?ref=${tag}`));
    } catch {
      return null;
    }
    return manifest?.tool === "ouro-census" && typeof manifest.checker === "string" ? manifest.checker : null;
  });
}

/**
 * The checker hashes a census may carry: the latest web release's, and those of the releases it replaced less than a day
 * ago, since a product has a day to take a release (the "On current Ouro UI" grace).
 */
function acceptedCheckers(ctx, web) {
  if (!web.tag) throw new Error(`Ouro UI's latest release couldn't be read (${web.error ?? "no release"}), so the census's checker can't be checked`);
  const latest = releasedChecker(ctx, web.repo, web.tag);
  if (!latest) throw new Error(`Ouro UI ${web.tag} has no census manifest (${CENSUS_MANIFEST})`);
  const accepted = new Map([[latest, web.tag]]);
  let releases = [];
  try {
    releases = ctx.releases(web.repo);
  } catch {
    // The latest release alone is the strict reading.
  }
  for (let i = 1; i < releases.length; i += 1) {
    // A release stays accepted until the one after it has been out for a day.
    if (ctx.now().getTime() - new Date(releases[i - 1].at).getTime() > LATE_AFTER_MS) break;
    const checker = releasedChecker(ctx, web.repo, releases[i].tag);
    if (checker && !accepted.has(checker)) accepted.set(checker, releases[i].tag);
  }
  return { latest, accepted };
}

const isCount = (value) => Number.isInteger(value) && value >= 0;
const shown = (value) => (typeof value === "string" ? JSON.stringify(value) : String(value));

/**
 * A product's Ouro AX census: the `census.json` in the `ax-census` artifact of the newest successful push to main of its
 * workflow, in its own repository. It counts only when the report is for main at that run's own commit, its checker is
 * one Ouro UI released (so a product can't weaken a walker and keep reporting), it is at most a week old and its counts
 * add up.
 */
export function measureCensus(ctx, surface, latest) {
  const census = surface.census;
  const repo = census?.repo ?? surface.repo;
  const source = `https://github.com/${repo}/actions`;
  if (!census) return unmeasured(ctx, "no Ouro AX census runs in CI for this product yet", source);
  return attempt(ctx, source, () => {
    if (!Array.isArray(census.kinds) || census.kinds.length === 0) throw new Error(`the ledger config lists no door kinds for ${census.product}'s census`);
    // Only a push to main counts: a pull request from a fork's own `main` branch also matches `branch=main`.
    const [run] = ctx.api(`repos/${repo}/actions/workflows/${census.workflow}/runs?status=success&per_page=1&branch=main&event=push`).workflow_runs;
    if (!run) throw new Error("no successful census run on main yet");
    if (run.event !== "push") throw new Error(`the newest census run on main was a ${run.event} run, not a push`);
    if (run.head_branch !== "main") throw new Error(`the newest census run on main ran on ${run.head_branch}`);
    if (run.head_repository?.full_name !== repo) throw new Error(`the newest census run on main came from ${run.head_repository?.full_name ?? "another repository"}, not ${repo}`);
    const artifact = ctx.api(`repos/${repo}/actions/runs/${run.id}/artifacts?per_page=50`).artifacts.find((item) => !item.expired && item.name === "ax-census");
    if (!artifact) throw new Error("no ax-census artifact in the latest successful run on main");
    const tmp = mkdtempSync(join(tmpdir(), "ouro-adoption-census-"));
    let report;
    try {
      report = readArtifactReport(ctx, repo, artifact, tmp, CENSUS_FILE);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
    if (report?.ax !== "census/1") throw new Error("the ax-census artifact holds no census/1 report");
    if (report.target?.ref !== "refs/heads/main") throw new Error(`the census ran on ${report.target?.ref ?? "an unknown ref"}, not main`);
    if (report.target?.commit !== run.head_sha) throw new Error(`the census reports commit ${short(report.target?.commit)}, but its run built ${short(run.head_sha)}`);
    const { latest: checker, accepted } = acceptedCheckers(ctx, latest.web);
    if (!accepted.has(report.checker?.sha256)) throw new Error(`the census's checker ${String(report.checker?.sha256).slice(0, 12)} is not one Ouro UI released in the last day (${latest.web.tag} ships ${checker.slice(0, 12)})`);
    const at = new Date(report.at).getTime();
    const age = ctx.now().getTime() - at;
    if (age < -5 * 60_000) throw new Error(`the census is dated ${report.at}, after the ledger's own clock`);
    if (!(age <= CENSUS_MAX_AGE_DAYS * 86_400_000)) throw new Error(`the newest census is from ${String(report.at).slice(0, 10)}, more than ${CENSUS_MAX_AGE_DAYS} days ago`);
    const product = (report.products ?? []).find((item) => item.product === census.product);
    if (!product) throw new Error(`the census reports no ${census.product} product yet`);
    const summary = product.summary ?? {};
    for (const key of ["found", "declared", ...GAP_KEYS]) if (!isCount(summary[key])) throw new Error(`the census's summary has ${key} ${shown(summary[key])}, not a count`);
    if (summary.declared + summary.weak + summary.undeclared !== summary.found) throw new Error(`the census's summary doesn't add up: ${summary.declared} declared and ${summary.weak + summary.undeclared} weak or undeclared of ${summary.found} found`);
    const gaps = GAP_KEYS.reduce((total, key) => total + summary[key], 0);
    // The released checker's hash vouches for its built-in walkers only. A kind a product's own walker walks (a built-in
    // kind too: the report doesn't say which walker found each door) counts once that walker's code, by its hash, is on
    // the surface's reviewed list.
    const walkers = report.checker.walkers ?? [];
    if (walkers.some((walker) => typeof walker?.name !== "string")) throw new Error("the census lists a product walker with no name");
    const reviewed = census.reviewed ?? {};
    const unreviewed = walkers.filter((walker) => typeof walker.sha256 !== "string" || !Object.hasOwn(reviewed, walker.name) || reviewed[walker.name] !== walker.sha256);
    const productOnly = (kind) => unreviewed.some((walker) => Array.isArray(walker.kinds) && walker.kinds.includes(kind));
    const walkedKinds = product.walked?.kinds ?? [];
    const walked = walkedKinds.filter((kind) => !productOnly(kind));
    const notWalked = census.kinds.filter((kind) => !walkedKinds.includes(kind));
    const missingKinds = census.kinds.filter((kind) => !walked.includes(kind));
    // Doors of kinds the config doesn't list (say, from a walker nobody reviewed) don't make the census find something.
    const listedFound = product.byKind ? census.kinds.reduce((total, kind) => total + (product.byKind[kind]?.found ?? 0), 0) : summary.found;
    const productWalkers = walkers.map((walker) => walker.name);
    const parts = [`${summary.declared} of ${summary.found} doors declared; ${gaps === 0 ? "no gaps" : `${gaps} gaps (${GAP_KEYS.map((key) => `${summary[key]} ${key}`).join(", ")})`}`];
    if (notWalked.length) parts.push(`it doesn't walk ${orList(notWalked)} doors yet`);
    for (const walker of unreviewed) {
      const kinds = (walker.kinds ?? []).filter((kind) => census.kinds.includes(kind));
      if (kinds.length) parts.push(`${orList(kinds)} doors are walked by ${walker.name}, whose code ${String(walker.sha256).slice(0, 12)} is not on the reviewed list`);
    }
    if (productWalkers.length) parts.push(`with the product's own walker${productWalkers.length === 1 ? "" : "s"} ${productWalkers.join(", ")}`);
    return cell(
      ctx,
      { found: listedFound, declared: summary.declared, gaps, ...Object.fromEntries(GAP_KEYS.map((key) => [key, summary[key]])), baseline: summary.baseline ?? 0, walked, missingKinds, productWalkers, checker: report.checker.sha256, commit: report.target.commit, reportAt: report.at, run: run.html_url },
      { note: `${parts.join("; ")}.`, source: run.html_url },
    );
  });
}

/** Ouro HX in full: the product's screens are built from Ouro HX, as `measureHx` counts it (`full`), not partly or not at all. */
export const hxFull = (hxCell) => hxCell.value === "full";

/** Census at zero: the census finds doors, every one is declared with a valid card, and it walks every kind the product has. */
export const censusAtZero = (censusCell) => Boolean(censusCell.value) && censusCell.value.found > 0 && censusCell.value.gaps === 0 && censusCell.value.missingKinds.length === 0;

/** An n/a product's census holds only when it walks the product and finds no door at all. */
const censusFindsNothing = (censusCell) => Boolean(censusCell.value) && censusCell.value.found === 0 && censusCell.value.gaps === 0 && censusCell.value.missingKinds.length === 0;

// ---- Give-back -------------------------------------------------------------------------------------------

const RELEASE_TITLE = /^(Prepare main|Release |Version Packages|Bump |chore\(release\))/i;

export function mergedPrs(ctx, repos) {
  const all = [];
  for (const repo of repos) {
    const prs = ctx.memo(`prs:${repo}`, () => JSON.parse(ctx.gh(["pr", "list", "-R", repo, "--state", "merged", "--limit", "3000", "--json", "number,title,body,url,mergedAt,headRefName"])));
    for (const pr of prs) all.push({ ...pr, repo });
  }
  return all;
}

/** Merged pull requests into the Ouro UI repositories whose title, text or branch names the product. */
export function measureGiveBack(ctx, surface, prs, config) {
  const source = `https://github.com/search?q=${encodeURIComponent(`${(surface.giveBackTerms[0] ?? surface.name)} is:pr is:merged ${config.giveBackRepos.map((repo) => `repo:${repo}`).join(" ")}`)}&type=pullrequests`;
  if (surface.upstream) return { ...cell(ctx, null, { note: "n/a: this is the upstream; it is where the others give back to.", source }), prs: [] };
  const terms = surface.giveBackTerms.map((term) => new RegExp(`(?<![\\w-])${term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\w-])`, "i"));
  const hits = prs.filter((pr) => !RELEASE_TITLE.test(pr.title) && terms.some((term) => term.test(`${pr.title}\n${pr.body ?? ""}\n${pr.headRefName}`)));
  const list = hits.sort((a, b) => b.mergedAt.localeCompare(a.mergedAt)).map((pr) => ({ repo: pr.repo, number: pr.number, title: pr.title, url: pr.url, mergedAt: pr.mergedAt }));
  const result = cell(ctx, list.length, { note: surface.giveBackTerms.length ? `Merged pull requests whose title, text or branch mentions ${surface.giveBackTerms.map((term) => `"${term}"`).join(" or ")}.` : "No terms to match: none counted.", source });
  result.prs = list;
  return result;
}

export const gaveBack = (cellValue) => typeof cellValue.value === "number" && cellValue.value >= 1;

// ---- Tracking issues and the program ---------------------------------------------------------------------

export function readIssues(ctx, config) {
  const list = JSON.parse(ctx.gh(["issue", "list", "-R", config.home, "-l", config.label, "--state", "all", "--limit", "200", "--json", "number,title,body,state,url,updatedAt,closedAt"]));
  const byCard = {};
  let program = null;
  for (const issue of list) {
    const card = /<!--\s*adoption:card=([a-z0-9-]+)\s*-->/.exec(issue.body ?? "");
    if (card) byCard[card[1]] = issue;
    if (/<!--\s*adoption:program\s*-->/.test(issue.body ?? "")) program = issue;
  }
  return { byCard, program, count: list.length, open: list.filter((issue) => issue.state === "OPEN").length };
}

const issueView = (issue) => ({ number: issue.number, title: issue.title, url: issue.url, state: issue.state.toLowerCase(), updatedAt: issue.updatedAt });

/** The steps table of the program issue: `| Step | Depends on | Repo | State | Evidence |`. */
export function parseSteps(body) {
  const rows = [];
  for (const line of String(body ?? "").split("\n")) {
    if (!line.trim().startsWith("|")) continue;
    const cells = line.trim().replace(/^\||\|$/g, "").split("|").map((part) => part.trim());
    if (cells.length < 5 || /^[-: ]+$/.test(cells[0]) || cells[0].toLowerCase() === "step") continue;
    rows.push({ id: cells[0].replace(/`/g, ""), dependsOn: cells[1] === "—" || cells[1] === "-" ? [] : cells[1].split(",").map((part) => part.trim()), repo: cells[2] === "—" ? null : cells[2], state: cells[3].toLowerCase(), evidence: cells[4] });
  }
  return rows;
}

const BENCHMARK_ARMS = { "action-model": "Action model", browser: "browser driving", bridge: "SDK-style bridge", "plain-mcp": "plain MCP" };
export const BENCHMARK_PAGE = "https://ui.ouroboros.bot/docs/agent-interfaces/";

/**
 * The agent interface benchmark's published runs on the web repository's main branch, counted as its page counts
 * them (scripts/agent-benchmark/page.mjs): for each model, interface and task, the latest run. The value is each
 * interface's tasks done out of trials run, across every model and task.
 */
export function measureBenchmark(ctx, config) {
  const repo = config.latest.web.repo;
  const dir = "scripts/agent-benchmark/results";
  return attempt(ctx, BENCHMARK_PAGE, () => {
    const folders = ctx.api(`repos/${repo}/contents/${dir}`).filter((entry) => entry.type === "dir").map((entry) => entry.name).sort();
    const runs = folders
      .map((folder) => ({ folder, ...JSON.parse(ctx.text(`repos/${repo}/contents/${dir}/${folder}/results.json`)) }))
      .filter((run) => !run.invalid && !run.models.every((model) => model.provider === "oracle"))
      .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    const trials = currentTrials(runs);
    if (!trials.length) return unmeasured(ctx, `no published run in ${repo}'s ${dir}`, BENCHMARK_PAGE);
    const arms = summarize(trials.map((trial) => ({ ...trial, model: "all" }))).arms.filter((row) => BENCHMARK_ARMS[row.arm]);
    arms.sort((a, b) => Object.keys(BENCHMARK_ARMS).indexOf(a.arm) - Object.keys(BENCHMARK_ARMS).indexOf(b.arm));
    const models = new Set(trials.map((trial) => trial.model)).size;
    const value = arms.map((row) => `${BENCHMARK_ARMS[row.arm]} ${row.successes} of ${row.trials} done`).join("; ");
    return cell(ctx, value, { note: `Tasks done, checked on the app's state, across ${trials.length} trials by ${models} models in the published runs. The page has steps, time, tokens and every transcript.`, source: BENCHMARK_PAGE });
  });
}

const MODEL_REVIEWS_PAGE = "https://ui.ouroboros.bot/docs/model-reviews/";

/** The newest model review's verdicts, counted as its page counts them (scripts/model-reviews/page.mjs), from this checkout's results. */
export function measureModelReviews(ctx, { runs = publishedReviews() } = {}) {
  return attempt(ctx, MODEL_REVIEWS_PAGE, () => {
    const latest = seriesOf(runs).at(-1);
    if (!latest) return unmeasured(ctx, "no published review in scripts/model-reviews/results", MODEL_REVIEWS_PAGE);
    const counts = tally(latest);
    const when = latest.runs[0].startedAt.slice(0, 10);
    const bar = counts.barMet ? "More than half chose Ouro UI, the bar for saying models choose it." : "Not more than half chose Ouro UI, so the bar for saying models choose it is not met.";
    return cell(ctx, reviewHeadline(latest), { note: `The ${when} review: ${counts.tried} models asked, ${counts.completed} gave a verdict. ${bar}`, source: MODEL_REVIEWS_PAGE });
  });
}

export function measureProgram(ctx, config, issues, latest, prsAll, giveBackCount, treeCount) {
  const programIssue = issues.program;
  const source = programIssue?.url ?? `https://github.com/${config.home}/issues?q=label%3A${config.label}`;
  const steps = programIssue ? parseSteps(programIssue.body).map((step) => ({ ...step, source })) : [];
  const headline = [];
  const add = (key, label, value, note, from) => headline.push({ key, label, ...cell(ctx, value, { note, source: from }) });
  for (const [key, entry] of Object.entries(latest)) add(`release-${key}`, `${entry.name} latest release`, entry.tag, entry.error ? `not measured: ${entry.error}` : `Published ${String(entry.at).slice(0, 10)}.`, entry.url);
  add("components", "Ouro HX components in the registry", treeCount.value, treeCount.note, `https://github.com/${config.latest.web.repo}/tree/main/registry/ouro/components/ouro`);
  add("merged-prs", "Merged pull requests across the three Ouro UI repositories", prsAll.length, "Counted from each repository's merged pull requests.", `https://github.com/${config.latest.web.repo}/pulls?q=is%3Apr+is%3Amerged`);
  add("give-back", "Merged pull requests that name a product", giveBackCount, "Distinct pull requests counted by the give-back column.", `https://github.com/${config.home}/issues?q=label%3A${config.label}`);
  headline.push({ key: "benchmark", label: "Benchmark against browser driving, an SDK-style bridge and plain MCP", ...measureBenchmark(ctx, config) });
  headline.push({ key: "model-reviews", label: "Frontier models pick Ouro UI in the model-reviews run", ...measureModelReviews(ctx) });
  return { issue: programIssue ? issueView(programIssue) : null, steps, headline, source, note: programIssue ? null : "not measured: the program tracking issue was not found" };
}

// ---- The whole ledger ------------------------------------------------------------------------------------

const hxRank = { full: 0, partial: 1, none: 2 };

/** A cell nobody could measure. An `n/a` cell (the upstream's own give-back) has nothing to measure, so it is not one. */
const isUnmeasured = (value) => value.value === null && !/^n\/a\b/.test(value.note ?? "");

// ---- The day before --------------------------------------------------------------------------------------

/** Each product's checks from an earlier ledger: what the page's "changed since" line compares, kept small. */
export function previousOf(earlier) {
  if (!earlier || !Array.isArray(earlier.surfaces) || typeof earlier.generatedAt !== "string") return null;
  return {
    generatedAt: earlier.generatedAt,
    surfaces: earlier.surfaces
      .filter((surface) => surface.conditions)
      .map((surface) => ({ id: surface.id, conditions: Object.fromEntries(Object.entries(surface.conditions).map(([key, value]) => [key, { met: Boolean(value?.met) }])) })),
  };
}

/**
 * The checks as the hourly run left them a day before `generatedAt`, read here, signed in, from the data branch's history,
 * so the page needs no call to GitHub's API (60 an hour unsigned) to say what changed. Null when there is none yet.
 */
export function measurePrevious(ctx, generatedAt, repo = LEDGER_REPO) {
  try {
    const until = new Date(Date.parse(generatedAt) - 24 * 60 * 60 * 1000).toISOString();
    const [commit] = ctx.api(`repos/${repo}/commits?sha=adoption-data&path=ledger.json&per_page=1&until=${until}`);
    if (!commit?.sha) return null;
    return previousOf(ctx.api(`repos/${repo}/contents/ledger.json?ref=${commit.sha}`, ["-H", "Accept: application/vnd.github.raw+json"]));
  } catch {
    return null;
  }
}

export function build(ctx, config, { only = null } = {}) {
  const latest = latestReleases(ctx, config);
  const issues = readIssues(ctx, config);
  const prs = (() => {
    try {
      return mergedPrs(ctx, config.giveBackRepos);
    } catch {
      return [];
    }
  })();
  const distinctGiveBack = new Set();
  const selected = config.surfaces.filter((surface) => !only || only.includes(surface.id));
  const partNames = webComponents().names;
  const surfaces = selected.map((surface) => {
    const url = surface.privateRepo ? null : `https://github.com/${surface.repo}`;
    const cards = config.cards.filter((card) => card.surfaces.includes(surface.id));
    const tracking = cell(ctx, cards.map((card) => (issues.byCard[card.id] ? issueView(issues.byCard[card.id]) : { number: null, title: card.title, url: null, state: "missing" })), {
      note: cards.length ? null : "No tracking issue yet: this product has no card.",
      source: `https://github.com/${config.home}/issues?q=label%3A${config.label}`,
    });
    let pins;
    let hx;
    let ax;
    let xray;
    let giveBack;
    let actions;
    let census;
    if (surface.privateRepo) {
      const why = "the repository is private, so a public run cannot read it";
      ({ pins, hx, xray } = surface.published ? measurePublished(ctx, surface, latest) : { pins: unmeasured(ctx, why), hx: unmeasured(ctx, why), xray: unmeasured(ctx, why) });
      ax = unmeasured(ctx, why);
      actions = unmeasured(ctx, why);
      census = unmeasured(ctx, why);
    } else {
      pins = measurePins(ctx, surface, latest);
      hx = measureHx(ctx, surface);
      ax = measureAx(ctx, surface, config);
      xray = measureXray(ctx, surface, latest);
      actions = measureActions(ctx, surface);
      census = measureCensus(ctx, surface, latest);
    }
    giveBack = measureGiveBack(ctx, surface, prs, config);
    for (const pr of giveBack.prs) distinctGiveBack.add(pr.url);
    // A product with no agent interface of its own (the config's AX is `n/a`, with its reason) has nothing for the X-ray
    // to check, so that check does not apply, as give-back does not apply to the upstream. Census at zero is different:
    // a written reason is not enough, and the product's own census has to find no doors for it to hold as n/a.
    const axNa = surface.ax.kind === "na" && !surface.privateRepo;
    if (axNa && !mustPasses(xray)) xray = cell(ctx, null, { note: `n/a: ${surface.ax.reason}`, source: xray.source });
    const censusNa = axNa && censusFindsNothing(census);
    if (censusNa) census = cell(ctx, null, { note: `n/a: ${surface.ax.reason} Its census finds no doors.`, source: census.source });
    // A product with screens is confirmed only on Ouro HX in full, so the ledger can't show one confirmed while its screens
    // are hand-built. A product with no screen of its own (its config's HX is `n/a`, with its reason) has nothing to build.
    const hxNa = surface.hx.kind === "na" && hx.value === "n/a";
    const conditions = {
      current: { label: "On current Ouro UI", met: isCurrent(pins) },
      hx: { label: "Ouro HX in full", met: hxFull(hx) || hxNa },
      census: { label: "Census at zero", met: censusAtZero(census) || censusNa },
      must: { label: "AX must claims pass in CI", met: mustPasses(xray) || axNa },
      gaveBack: { label: "Has given back", met: surface.upstream ? true : gaveBack(giveBack) },
    };
    const met = Object.values(conditions).filter((condition) => condition.met).length;
    return {
      id: surface.id,
      name: surface.name,
      kind: surface.kind,
      product: surface.product ?? surface.id,
      platform: { web: "web", apple: "apple", android: "android", windows: "windows" }[surface.hx.kind] ?? null,
      parts: measureParts(ctx, surface, partNames),
      repo: surface.privateRepo ? null : surface.repo,
      url,
      inScope: surface.inScope !== false,
      scopeNote: surface.scopeNote ?? null,
      cells: { pins, hx, ax, actions, census, xray, giveBack, tracking },
      conditions,
      met,
      confirmed: met === Object.keys(conditions).length,
    };
  });
  const inScope = surfaces.filter((surface) => surface.inScope);
  const treeCount = (() => {
    try {
      const names = new Set();
      for (const path of ctx.tree(config.latest.web.repo).paths) {
        const match = /^registry\/ouro\/components\/ouro\/([^/]+)\//.exec(path);
        if (match) names.add(match[1]);
      }
      return { value: names.size, note: "Folders under registry/ouro/components/ouro." };
    } catch (error) {
      return { value: null, note: `not measured: ${error.message}` };
    }
  })();
  const program = measureProgram(ctx, config, issues, latest, prs, distinctGiveBack.size, treeCount);
  // Releases behind: every in-scope product's measured pins added up, and the products with a release they have lacked for a day.
  const pinsOf = (surface) => (Array.isArray(surface.cells.pins.value) ? surface.cells.pins.value : []);
  const releasesBehind = inScope.reduce((sum, surface) => sum + pinsOf(surface).reduce((total, pin) => total + (pin.behind ?? 0), 0), 0);
  const late = inScope
    .map((surface) => ({ id: surface.id, name: surface.name, late: pinsOf(surface).reduce((total, pin) => total + (pin.late ?? 0), 0), behind: pinsOf(surface).reduce((total, pin) => total + (pin.behind ?? 0), 0) }))
    .filter((item) => item.late > 0);
  const order = [...inScope].sort((a, b) => a.met - b.met || (hxRank[a.cells.hx.value] ?? 3) - (hxRank[b.cells.hx.value] ?? 3) || a.name.localeCompare(b.name));
  const generatedAt = ctx.stamp();
  return {
    schema: 3,
    generatedAt,
    summary: { total: inScope.length, confirmed: inScope.filter((surface) => surface.confirmed).length, listed: surfaces.length, unmeasuredCells: surfaces.reduce((sum, surface) => sum + Object.values(surface.cells).filter(isUnmeasured).length, 0), releasesBehind, late, order: order.map((surface) => surface.id) },
    latest,
    program,
    cards: config.cards.map((card) => ({ id: card.id, title: card.title, outcome: card.outcome, surfaces: card.surfaces, issue: issues.byCard[card.id] ? issueView(issues.byCard[card.id]) : null })),
    surfaces,
    previous: measurePrevious(ctx, generatedAt),
  };
}

export function main(argv = process.argv.slice(2)) {
  const args = { out: defaultOut, only: null, searchCacheIn: null, searchCacheOut: null };
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--out") args.out = resolve(argv[++index]);
    else if (argv[index] === "--only") args.only = argv[++index].split(",");
    else if (argv[index] === "--search-cache-in") args.searchCacheIn = resolve(argv[++index]);
    else if (argv[index] === "--search-cache-out") args.searchCacheOut = resolve(argv[++index]);
    else throw new Error(`unknown argument ${argv[index]}`);
  }
  const config = JSON.parse(readFileSync(configPath, "utf8"));
  // Caching is opt-in: a plain run with neither flag keeps searching live, as it always has.
  let searchCache = null;
  if (args.searchCacheIn || args.searchCacheOut) {
    searchCache = {};
    if (args.searchCacheIn) {
      try {
        searchCache = JSON.parse(readFileSync(args.searchCacheIn, "utf8"));
      } catch {
        // no cache yet, or it is not valid JSON: start from empty and let this run rebuild it
      }
    }
  }
  const ctx = createContext({ searchCache });
  const ledger = build(ctx, config, { only: args.only });
  mkdirSync(dirname(args.out), { recursive: true });
  writeFileSync(args.out, `${JSON.stringify(ledger, null, 2)}\n`);
  if (args.searchCacheOut) {
    mkdirSync(dirname(args.searchCacheOut), { recursive: true });
    writeFileSync(args.searchCacheOut, `${JSON.stringify(ctx.searchCache, null, 2)}\n`);
  }
  if (process.env.GITHUB_EVENT_NAME === "schedule") console.log(JSON.stringify({ overBudget429: ctx.overBudget429() }));
  console.log(`${ledger.summary.confirmed} of ${ledger.summary.total} confirmed; ${ledger.summary.unmeasuredCells} cells not measured; wrote ${args.out}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
