// The hero's proof line, from the sources each claim is about (site-design.md: "claims that mean
// what they say"), in words a person feels rather than test-suite terms, and with no component count
// (Ari, 2026-10-30):
//   - "From buttons and forms to calendars and chat": the registry:ui items in registry.json, the
//     components an app installs, include each of COVERS;
//   - "Typed, …": every one of their files is .ts or .tsx;
//   - "Tested in Chrome and Safari engines, by mouse and by touch": the browsers ouroTestProjects runs
//     (vitest.ts) and its touch project, a Chromium phone profile;
//   - "Passes accessibility checks in all six looks, …": the presets site/e2e/voyage-presets.spec.ts scans in
//     light and dark, each expected to pass the audit kit's strict audit (site/e2e/audit.ts);
//   - "Every line of code runs in a test": the coverage thresholds vitest.config.ts holds over
//     registry/, all 100;
// (Whether the stage's source imports its controls from registry/ is still computed, as `stage`, but is not a
// claim here: the console under the porthole says it already, "Every control here is a real Ouro HX component".)
// Each links to its evidence (EVIDENCE): the component inventory, CI's runs on main (the browser
// matrix), the line of voyage-presets.spec.ts that runs axe over every preset, the line of vitest.config.ts
// that holds the thresholds, and the stage's own source. A line link is computed from the source it
// points into, so it lands on the line that makes the claim. The module also says which component the install command
// adds: the first of PREFERRED_INSTALL in the latest release's registry.json (`install`).
//
// The site imports it as `virtual:site-proof` (proofPlugin, in site/vite.config.ts and the `site`
// Vitest project), so the line is computed at build time and is never stale.
// `node site/scripts/proof.mts` prints it.
import { execFileSync } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { currentHomeFacts } from "./home-facts.mts";

const repo = join(dirname(fileURLToPath(import.meta.url)), "../..");
const reader = (root: string) => (path: string) => readFileSync(join(root, path), "utf8");

/** One claim on the proof line, and where a reader checks it. */
export interface Claim {
  text: string;
  href: string;
}

export interface Proof {
  components: number;
  typescript: boolean;
  engines: string[];
  touch: boolean;
  coverage: number;
  themes: number;
  stage: boolean;
  claims: Claim[];
  line: string;
}

const REPO = "https://github.com/ourostack/ouro-ui";
/** Each claim's evidence: the docs, the source, the CI workflow, the theme matrix, the thresholds. */
export const EVIDENCE = {
  components: "/docs/",
  typescript: `${REPO}/tree/main/registry/ouro/components/ouro`,
  engines: `${REPO}/actions/workflows/ci.yml?query=branch%3Amain`,
  themes: `${REPO}/blob/main/site/e2e/voyage-presets.spec.ts`,
  coverage: `${REPO}/blob/main/vitest.config.ts`,
  stage: `${REPO}/tree/main/site/src/voyage/stage`,
};

/** The 1-based line where a pattern first matches, for a link that lands on it. */
export function lineOf(source: string, pattern: RegExp): number {
  const index = source.search(pattern);
  if (index < 0) throw new Error(`No line matches ${pattern}`);
  return source.slice(0, index).split("\n").length;
}

/** Each engine by the browser people know it from. */
const ENGINE_NAMES: Record<string, string> = { chromium: "Chrome", webkit: "Safari", firefox: "Firefox" };

/** The parts the first claim names, by registry item: buttons, forms, calendars and chat. */
export const COVERS = ["button", "form", "calendar", "message"] as const;

const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const inWords = (n: number) => WORDS[n] ?? String(n);

export function deriveProof(files: { registry: string; testProjects: string; vitestConfig: string; themes: string; voyageSpec: string; stage: string }): Proof {
  const ui = (JSON.parse(files.registry) as { items: Array<{ name?: string; type: string; files?: Array<{ path: string }> }> }).items.filter((item) => item.type === "registry:ui");
  const components = ui.length;
  const typescript = ui.every((item) => (item.files ?? []).length > 0 && item.files!.every((file) => /\.tsx?$|\.usage\.md$/.test(file.path)));
  const browsers = /browsers = (\[[^\]]*\])/.exec(files.testProjects)?.[1];
  if (!browsers) throw new Error("vitest.ts no longer names its default browsers");
  const engines = [...new Set(JSON.parse(browsers) as string[])];
  if (/ouroTestProjects\(\{[^}]*browsers:/.test(files.vitestConfig)) throw new Error("vitest.config.ts overrides the browsers; read them there");
  const touch = /name: "ouro-touch"/.test(files.testProjects) && /isMobile: true/.test(files.testProjects);
  // Every registry source, and any other file it names (the census kit's in-page collector).
  const include = /coverage: \{[\s\S]*?include: \["registry\/\*\*\/\*\.\{ts,tsx\}"(?:, "[^"]+")*\]/.test(files.vitestConfig);
  const thresholds = /thresholds: \{ lines: (\d+), branches: (\d+), functions: (\d+), statements: (\d+) \}/.exec(files.vitestConfig);
  if (!include || !thresholds) throw new Error("vitest.config.ts no longer holds coverage thresholds over registry/");
  const coverage = Math.min(...thresholds.slice(1).map(Number));
  const presets = (JSON.parse(files.themes) as unknown[]).length;
  const scanned = /for \(const preset of PRESET_NAMES\)[\s\S]*?for \(const mode of \["light", "dark"\]/.test(files.voyageSpec) && /expect\(await auditPage\(page, browserName\)\)\.toBe\(""\)/.test(files.voyageSpec);
  const themes = scanned ? presets : 0;
  const stage = /from "@\/registry\/ouro\/components\/ouro\//.test(files.stage);
  const themesLine = lineOf(files.voyageSpec, /test\.describe\("every preset, light and dark"/);
  const coverageLine = lineOf(files.vitestConfig, /thresholds: \{ lines:/);
  const names = ui.map((item) => item.name);
  const covers = COVERS.every((name) => names.includes(name));
  const shown = engines.map((engine) => ENGINE_NAMES[engine] ?? engine);
  const browserList = shown.length > 1 ? `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)} engines` : `${shown[0]} engine`;
  const tested = `Tested in ${browserList}${touch ? ", by mouse and by touch" : ""}`;
  const claims: Claim[] = [
    { text: covers ? "From buttons and forms to calendars and chat" : "React components for whole apps", href: EVIDENCE.components },
    ...(typescript ? [{ text: "Typed, so editors and agents see every prop", href: EVIDENCE.typescript }] : []),
    { text: tested, href: EVIDENCE.engines },
    ...(themes ? [{ text: `Passes accessibility checks in all ${inWords(themes)} looks, light and dark`, href: `${EVIDENCE.themes}#L${themesLine}` }] : []),
    { text: coverage === 100 ? "Every line of code runs in a test" : `${coverage}% of lines run in a test`, href: `${EVIDENCE.coverage}#L${coverageLine}` },
  ];
  return { components, typescript, engines, touch, coverage, themes, stage, claims, line: claims.map((claim) => claim.text).join(" · ") };
}

export function currentProof(root = repo): Proof {
  const read = reader(root);
  return deriveProof({
    registry: read("registry.json"),
    testProjects: read("registry/ouro/lib/ouro/testing/vitest.ts"),
    vitestConfig: read("vitest.config.ts"),
    themes: read("site/src/themes/themes.json"),
    voyageSpec: read("site/e2e/voyage-presets.spec.ts"),
    stage: read("site/src/voyage/stage/stage.tsx"),
  });
}

/** The components the hero would most like to advertise, first choice first. */
export const PREFERRED_INSTALL = ["checklist", "switch"] as const;

export interface Install {
  item: string;
  release: string;
  /** The components that release has. */
  count: number;
}

/** The first preferred component the release has: Checklist once a release includes it. */
export function pickInstall(release: string, registry: string): Install {
  const names = (JSON.parse(registry) as { items: Array<{ name: string; type: string }> }).items.filter((item) => item.type === "registry:ui").map((item) => item.name);
  const item = PREFERRED_INSTALL.find((name) => names.includes(name));
  if (!item) throw new Error(`${release} has none of ${PREFERRED_INSTALL.join(", ")}`);
  return { item, release, count: names.length };
}

function browserRegistryUrl(tag: string, root: string): string | undefined {
  if (process.env["VITEST"] !== "true" || process.env["GITHUB_ACTIONS"] !== "true" || process.env["GITHUB_REPOSITORY"] !== "ourostack/ouro-ui" || !/^v\d+\.\d+\.\d+$/.test(tag)) return;
  const git = (...args: string[]) => execFileSync("git", args, { cwd: root, encoding: "utf8", timeout: 1000 }).trim();
  if (git("rev-parse", "--is-shallow-repository") !== "true" || git("remote", "get-url", "origin").replace(/\.git$/, "") !== REPO) return;
  return `https://raw.githubusercontent.com/ourostack/ouro-ui/refs/tags/${tag}/registry.json`;
}

function readTaggedRegistry(url: string, tag: string, root: string, timeout: number, maxBuffer: number): string {
  const text = execFileSync("curl", ["--disable", "--fail", "--silent", "--show-error", url], {
    cwd: root, encoding: "utf8", timeout, maxBuffer, stdio: ["ignore", "pipe", "pipe"],
  });
  const registry = JSON.parse(text) as { version?: string; items?: unknown };
  if (registry.version !== tag.slice(1) || !Array.isArray(registry.items)) throw new Error(`Expected ${tag}'s registry.json at ${url}`);
  console.log(`Site proof: read ${tag}'s registry.json without fetching the release tree.`);
  return text;
}

/**
 * registry.json as it was at a tag. A shallow browser shard needs only the file, not a checkout
 * of the release. On the release commit for that tag (release.yml), whose registry.json records the
 * tag's version (scripts/registry.mts --release), it is this checkout's own: CI on that commit runs
 * before the tag exists, and has to pass for the tag to be pushed.
 */
export function registryAt(tag: string, root = repo, retryAfter = 2000, tries = 3, fetchTimeout = 16_000, maxBuffer = 64 * 1024 * 1024): string {
  const own = reader(root)("registry.json");
  if (tag === `v${(JSON.parse(own) as { version?: string }).version}`) return own;
  const show = () => execFileSync("git", ["show", `${tag}:registry.json`], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer });
  const overflowed = (error: unknown) => (error as { code?: string }).code === "ENOBUFS";
  try {
    return show();
  } catch (error) {
    if (overflowed(error)) throw error;
    // A shallow checkout lacks the tag. A registry.json past Node's default 1 MiB buffer failed the read with ENOBUFS,
    // which looked like a missing tag, so the read has a larger one (v1.3.692's was 1,049,102 bytes). A runner's fetch of it can fail for a moment while every other job's succeeds
    // (ourostack/ouro-ui#1715), and processes that fetch it at once contend for .git/shallow.lock, so the loser's fetch
    // fails while the winner's brings the tag in (ourostack/ouro-ui#1746). So after a failed fetch the tag is read
    // again before the next try, and a failure says what git said first and last. A fetch that stalls is ended, by git
    // when its transfer stops and by a time limit otherwise, so the tries end within the 60 s Vite gives this module
    // (ourostack/ouro-ui#1757): 3 tries of 16 s and 2 waits of 2 s, 52 s in all, leaving 8 s of margin. A measured
    // depth=1 fetch of one tag took 8-9.5 s on an ordinary connection, and a loaded runner's fetch of v1.3.506 for
    // #3375 still timed out at 10 s four times running, so 10 s left no real headroom; 16 s is the longest a try can
    // run and still end three tries, two waits and the read that follows inside the 60 s. The time limit ends git with
    // SIGTERM, on which it removes its lock files (git's tempfile.c), and git's stderr goes to a file, so a helper
    // git leaves behind cannot hold the call open. A shallow.lock older than the time limit is no live fetch's, so
    // it is removed before a retry rather than failing every one (ourostack/ouro-ui#1781).
    const logs = mkdtempSync(join(tmpdir(), "ouro-proof-fetch-"));
    const shallowLock = () => {
      try {
        return resolve(root, execFileSync("git", ["rev-parse", "--git-path", "shallow.lock"], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim());
      } catch {
        return undefined;
      }
    };
    const clearStaleLock = () => {
      const lock = shallowLock();
      try {
        if (lock && Date.now() - statSync(lock).mtimeMs > fetchTimeout) rmSync(lock);
      } catch {
        // no lock, or another process removed it first
      }
    };
    const fetch = (attempt: number) => {
      const log = join(logs, `${attempt}.log`);
      const stderr = openSync(log, "w");
      try {
        execFileSync("git", ["-c", "http.lowSpeedLimit=1000", "-c", `http.lowSpeedTime=${Math.ceil(fetchTimeout / 1000)}`, "fetch", "--quiet", "--depth=1", "origin", `refs/tags/${tag}:refs/tags/${tag}`], {
          cwd: root,
          stdio: ["ignore", "ignore", stderr],
          timeout: fetchTimeout,
          killSignal: "SIGTERM",
        });
      } catch (error) {
        throw Object.assign(error as Error, { stderr: readFileSync(log) });
      } finally {
        closeSync(stderr);
      }
    };
    const said = (error: unknown) => String((error as { stderr?: Buffer }).stderr ?? "").trim() || String(error);
    const failures: unknown[] = [];
    let registryUrl: string | undefined;
    try {
      for (let attempt = 0; attempt < tries; attempt++) {
        if (attempt > 0) {
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, retryAfter);
          clearStaleLock();
        }
        try {
          // Spend the first attempt on the file alone. The remaining attempts still use Git.
          if (attempt === 0) {
            registryUrl = browserRegistryUrl(tag, root);
            if (registryUrl) return readTaggedRegistry(registryUrl, tag, root, fetchTimeout, maxBuffer);
          }
          fetch(attempt);
          return show();
        } catch (error) {
          failures.push(error);
          try {
            return show();
          } catch (shown) {
            if (overflowed(shown)) throw shown;
            // still missing: try the fetch again
          }
        }
      }
    } finally {
      rmSync(logs, { recursive: true, force: true });
    }
    const operation = registryUrl ? "registry read" : "git fetch";
    throw new Error(`${operation} of ${tag} failed ${tries} times, ${retryAfter} ms apart, each within ${fetchTimeout} ms. First: ${said(failures[0])}. Last: ${said(failures.at(-1))}`, { cause: error });
  }
}

export function currentInstall(root = repo): Install {
  const release = (JSON.parse(reader(root)("package.json")) as { ouro: { latestRelease: string } }).ouro.latestRelease;
  return pickInstall(release, registryAt(release, root));
}

const id = "virtual:site-proof";
/** The home page's story numbers, a module of their own so they load with its islands, not the page's first JavaScript. */
const factsId = "virtual:site-home-facts";

/**
 * Serves `virtual:site-proof`, the proof computed from the repository (`root`) when the site builds, and
 * `virtual:site-home-facts`, the home page's benchmark and components per platform (home-facts.mts). It is computed in
 * `buildStart`, when Vite starts, and not in `load`: the work is synchronous, with up to 52 s of waits for the release
 * tag's fetch, and Vite's module runner gives a module 60 s from its request (ourostack/ouro-ui#2469), a request that
 * also waits behind everything else the loaded runner is doing. `load` serves what `buildStart` computed, or the error.
 */
export function proofPlugin(root = repo): { name: string; buildStart: () => void; resolveId: (source: string) => string | undefined; load: (source: string) => string | undefined } {
  let computed: { text: string; facts: string } | { error: unknown } | undefined;
  const compute = () => {
    if (!computed) {
      try {
        const facts = currentHomeFacts(root);
        computed = {
          text: `export default ${JSON.stringify(currentProof(root))};\nexport const install = ${JSON.stringify(currentInstall(root))};`,
          facts: `export const benchmark = ${JSON.stringify(facts.benchmark)};\nexport const counts = ${JSON.stringify(facts.counts)};`,
        };
      } catch (error) {
        computed = { error };
      }
    }
    return computed;
  };
  return {
    name: "site-proof",
    buildStart: () => void compute(),
    resolveId: (source) => (source === id || source === factsId ? `\0${source}` : undefined),
    load: (source) => {
      if (source !== `\0${id}` && source !== `\0${factsId}`) return undefined;
      const result = compute();
      if ("error" in result) throw result.error;
      return source === `\0${id}` ? result.text : result.facts;
    },
  };
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(currentProof().line);
