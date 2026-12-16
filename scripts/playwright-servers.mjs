// Which local web servers Playwright's main and latency configs need for the CLI invocation in
// `process.argv`. Each shard passes its explicit spec files (`pnpm test:e2e $specs`,
// `pnpm test:latency $(node scripts/latency-shards.mjs N)`), so sweep shards skip Storybook
// (:6006), component-only e2e shards skip `pnpm site:build` + warm-up (:4179), and latency
// shards 1-5 skip `scripts/pattern-size.mjs` (:4183; shards 1-4 also skip `serve-pages.mjs` :4181).
// Bare invocations, non-test imports and ambiguous substring filters fail closed and start all servers.

/** Playwright `test` options that consume the next argv token when passed without `=`. */
const VALUE_FLAGS = new Set([
  "--add-reporter",
  "--browser",
  "-c",
  "--config",
  "-g",
  "--grep",
  "-G",
  "--grep-invert",
  "--global-timeout",
  "-j",
  "--workers",
  "--last-failed-file",
  "--max-failures",
  "--output",
  "--project",
  "--repeat-each",
  "--reporter",
  "--retries",
  "--run-agents",
  "--shard",
  "--test-list",
  "--test-list-invert",
  "--timeout",
  "--trace",
  "--tsconfig",
  "--ui-host",
  "--ui-port",
  "--update-source-method",
]);

/** Extracts positional spec filters and `--project` values after Playwright's `test` subcommand. */
export function parsePlaywrightArgs(argv = process.argv) {
  const rest = argv.slice(2);
  const testAt = rest.indexOf("test");
  if (testAt < 0) return { recognized: false, specs: [], projects: [] };
  const specs = [];
  const projects = [];
  let positionalOnly = false;
  for (let i = testAt + 1; i < rest.length; i++) {
    const token = rest[i];
    if (positionalOnly) {
      specs.push(token);
      continue;
    }
    if (token === "--") {
      positionalOnly = true;
      continue;
    }
    if (token.startsWith("--project=")) {
      projects.push(token.slice("--project=".length));
      continue;
    }
    if (token === "--project") {
      if (i + 1 < rest.length) projects.push(rest[++i]);
      continue;
    }
    if (token.startsWith("-")) {
      if (!token.includes("=") && VALUE_FLAGS.has(token) && i + 1 < rest.length) i++;
      continue;
    }
    specs.push(token);
  }
  return { recognized: true, specs, projects };
}

const normalizeSpec = (raw) =>
  raw
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/:\d+(?::\d+)?$/, "");

/**
 * Which servers `playwright.config.ts` needs (`{ storybook, site }`): Storybook (:6006) for
 * `registry/ouro/e2e` specs, and the built site (:4179 + warm-up) for `site/e2e` specs.
 */
export function e2eServersNeeded(argv = process.argv) {
  const { recognized, specs, projects } = parsePlaywrightArgs(argv);
  if (!recognized) return { storybook: true, site: true };

  const projectNeedsStorybook = projects.length === 0 || projects.some((p) => p !== "site-chromium" && p !== "site-webkit");
  const projectNeedsSite = projects.length === 0 || projects.some((p) => p !== "chromium" && p !== "webkit");

  let specNeedsStorybook = specs.length === 0;
  let specNeedsSite = specs.length === 0;
  for (const raw of specs) {
    const spec = normalizeSpec(raw);
    if (spec.startsWith("site/e2e/")) {
      specNeedsSite = true;
    } else if (spec.startsWith("registry/ouro/e2e/") || spec.startsWith("ouro/")) {
      specNeedsStorybook = true;
    } else {
      specNeedsStorybook = true;
      specNeedsSite = true;
    }
  }
  return {
    storybook: projectNeedsStorybook && specNeedsStorybook,
    site: projectNeedsSite && specNeedsSite,
  };
}

/**
 * Which servers `playwright.latency.config.ts` needs (`{ sitePreview, patterns, webkitPages }`):
 * `sitePreview` (:4179, also builds `site/dist` for `webkitPages`), `patterns` (:4183, only for
 * `patterns.latency.spec.ts`), and `webkitPages` (:4181, only for `stage-switch` and `tabs`).
 */
export function latencyServersNeeded(argv = process.argv) {
  const { recognized, specs, projects } = parsePlaywrightArgs(argv);
  if (!recognized) return { sitePreview: true, patterns: true, webkitPages: true };

  const known = new Set(["site-latency", "patterns-latency", "site-latency-webkit"]);
  const unknownProject = projects.some((p) => !known.has(p));
  const pSite = projects.length === 0 || unknownProject || projects.includes("site-latency") || projects.includes("site-latency-webkit");
  const pPatterns = projects.length === 0 || unknownProject || projects.includes("patterns-latency");
  const pWebkit = projects.length === 0 || unknownProject || projects.includes("site-latency-webkit");

  let sSite = specs.length === 0;
  let sPatterns = specs.length === 0;
  let sWebkit = specs.length === 0;
  for (const raw of specs) {
    const spec = normalizeSpec(raw);
    if (/(?:^|\/)patterns\.latency\.spec\.ts$/.test(spec)) {
      sPatterns = true;
    } else if (/(?:^|\/)(?:stage-switch|tabs)\.latency\.spec\.ts$/.test(spec)) {
      sSite = true;
      sWebkit = true;
    } else if (/\.latency\.spec\.ts$/.test(spec)) {
      sSite = true;
    } else {
      sSite = true;
      sPatterns = true;
      sWebkit = true;
    }
  }
  const patterns = pPatterns && sPatterns;
  const webkitPages = pWebkit && sWebkit;
  const sitePreview = (pSite && sSite) || webkitPages;
  return { sitePreview, patterns, webkitPages };
}
