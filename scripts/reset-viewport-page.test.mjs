import assert from "node:assert/strict";
import { test } from "node:test";
import { resetEnvironment, restoreEnvironment, setViewport, snapshotEnvironment, viewportState } from "../registry/ouro/lib/ouro/testing/commands.ts";

// Vitest always resolves `browser.viewport`, to 414x896 when a project leaves it unset: that is
// the size of the test frame, not of the page. The page's real size comes from the Playwright
// context, which `ouroTestProjects({ page })` sets (Spoonjoy sets 1600x1200). A file's reset must
// put back that real size, not shrink the page to the frame's (spoonjoy/spoonjoy-v2#1074).

function stand_in() {
  const sets = [];
  const page = {
    viewportSize: () => ({ width: 1600, height: 1200 }),
    setViewportSize: async (size) => sets.push(size),
    emulateMedia: async () => {},
  };
  const ctx = { page, project: { config: { browser: { viewport: { width: 414, height: 896 } } } }, frame: async () => ({ evaluate: async () => undefined }) };
  return { ctx, sets };
}

test("viewportState reads the page's real size, not Vitest's frame viewport", async () => {
  const { ctx } = stand_in();
  assert.deepEqual(await viewportState(ctx), { width: 1600, height: 1200 });
});

test("a test that resizes the page is put back to the context's size, not the frame's", async () => {
  const { ctx, sets } = stand_in();
  await resetEnvironment(ctx);
  const before = await snapshotEnvironment(ctx);
  await setViewport(ctx, { width: 390, height: 844 });
  await restoreEnvironment(ctx, before);
  assert.deepEqual(sets, [{ width: 390, height: 844 }, { width: 1600, height: 1200 }]);
});
