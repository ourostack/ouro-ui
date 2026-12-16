import assert from "node:assert/strict";
import { test } from "node:test";
import { LATENCY_SHARDS, shardArgs } from "./latency-shards.mjs";
import { e2eServersNeeded, latencyServersNeeded, parsePlaywrightArgs } from "./playwright-servers.mjs";
import { sweepFiles } from "./shard.mjs";

const pw = (...args) => ["node", "/repo/node_modules/.bin/playwright", "test", ...args];

test("parsePlaywrightArgs reads positional spec filters and --project flags after the test subcommand", () => {
  assert.deepEqual(parsePlaywrightArgs(["node", "scripts/workflows.test.mjs"]), { recognized: false, specs: [], projects: [] });
  assert.deepEqual(
    parsePlaywrightArgs(pw("-c", "playwright.latency.config.ts", "--grep", "alarm", "--project=site-latency", "site/e2e/chapter-one.latency.spec.ts")),
    { recognized: true, specs: ["site/e2e/chapter-one.latency.spec.ts"], projects: ["site-latency"] },
  );
  assert.deepEqual(
    parsePlaywrightArgs(pw("--project", "site-chromium", "--project", "site-webkit", "--", "site/e2e/catalog.spec.ts")),
    { recognized: true, specs: ["site/e2e/catalog.spec.ts"], projects: ["site-chromium", "site-webkit"] },
  );
});

test("e2eServersNeeded skips Storybook for sweeps and site-only runs, skips site:build for component-only runs, and fails closed otherwise", () => {
  // Every sweep shard passes only site/e2e/* specs: Storybook (:6006) is never touched.
  const sweeps = sweepFiles();
  assert.ok(sweeps.length > 0);
  assert.deepEqual(e2eServersNeeded(pw(...sweeps)), { storybook: false, site: true });
  assert.deepEqual(e2eServersNeeded(pw("./site/e2e/sameness-light-chromium.spec.ts:12")), { storybook: false, site: true });

  // Component-only e2e shards pass only registry/ouro/e2e/* specs: site:build (:4179) and warm-up are never touched.
  assert.deepEqual(e2eServersNeeded(pw("registry/ouro/e2e/ouro/button.spec.ts", "registry/ouro/e2e/ouro/dialog.spec.ts")), { storybook: true, site: false });
  assert.deepEqual(e2eServersNeeded(pw("ouro/button.spec.ts")), { storybook: true, site: false });

  // Mixed shards need both servers.
  assert.deepEqual(e2eServersNeeded(pw("registry/ouro/e2e/ouro/button.spec.ts", "site/e2e/catalog.spec.ts")), { storybook: true, site: true });

  // Project flags narrow servers when no spec filter overrides them.
  assert.deepEqual(e2eServersNeeded(pw("--project=site-chromium", "--project=site-webkit")), { storybook: false, site: true });
  assert.deepEqual(e2eServersNeeded(pw("--project", "chromium")), { storybook: true, site: false });

  // Fail-closed: bare `playwright test`, non-test invocations (e.g. importing the config in tests),
  // ambiguous substring filters, or unknown projects start both servers.
  assert.deepEqual(e2eServersNeeded(pw()), { storybook: true, site: true });
  assert.deepEqual(e2eServersNeeded(["node", "scripts/workflows.test.mjs"]), { storybook: true, site: true });
  assert.deepEqual(e2eServersNeeded(pw("button")), { storybook: true, site: true });
  assert.deepEqual(e2eServersNeeded(pw("--project=unknown")), { storybook: true, site: true });
});

test("latencyServersNeeded skips pattern-size builds on shards 1-5 and WebKit serve-pages on shards 1-4, while keeping shard 6 and bare runs full", () => {
  const byShard = LATENCY_SHARDS.map((_, index) => latencyServersNeeded(pw("--config", "playwright.latency.config.ts", ...shardArgs(index + 1))));
  assert.deepEqual(byShard, [
    { sitePreview: true, patterns: false, webkitPages: false },
    { sitePreview: true, patterns: false, webkitPages: false },
    { sitePreview: true, patterns: false, webkitPages: false },
    { sitePreview: true, patterns: false, webkitPages: false },
    { sitePreview: true, patterns: false, webkitPages: true },
    { sitePreview: true, patterns: true, webkitPages: true },
  ]);

  // Patterns-only run needs neither site:build nor serve-pages.
  assert.deepEqual(latencyServersNeeded(pw("--config", "playwright.latency.config.ts", "site/e2e/patterns.latency.spec.ts")), { sitePreview: false, patterns: true, webkitPages: false });
  // WebKit-only project still needs sitePreview because serve-pages serves site/dist.
  assert.deepEqual(latencyServersNeeded(pw("--config", "playwright.latency.config.ts", "--project=site-latency-webkit")), { sitePreview: true, patterns: false, webkitPages: true });
  // Fail-closed on bare run, unknown project, or ambiguous substring filter.
  assert.deepEqual(latencyServersNeeded(pw("--config", "playwright.latency.config.ts")), { sitePreview: true, patterns: true, webkitPages: true });
  assert.deepEqual(latencyServersNeeded(pw("--config", "playwright.latency.config.ts", "chapter")), { sitePreview: true, patterns: true, webkitPages: true });
  assert.deepEqual(latencyServersNeeded(["node", "scripts/workflows.test.mjs"]), { sitePreview: true, patterns: true, webkitPages: true });
});
