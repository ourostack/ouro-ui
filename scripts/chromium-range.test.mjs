import assert from "node:assert/strict";
import test from "node:test";
import { chromium } from "playwright";
import { launchBrowser } from "./chromium-launch.mjs";

// ourostack/ouro-ui#3491: Chromium 149 to 157 drops every later rule in a stylesheet when a
// `shape()` in an ordinary property has a segment that is only a `var()` reference. Fixed in
// Chromium 158. The floor smoke test runs separately inside the affected range; this check reads
// CI's main Chromium so a downgrade into that range is not mistaken for a newer test browser.
test("CI's installed Chromium (from Playwright, pinned in package.json) is past the 149 to 157 shape()/var() regression range", async () => {
  const browser = await launchBrowser(chromium);
  try {
    const [major] = browser.version().split(".").map(Number);
    assert.ok(major >= 158, `Chromium ${browser.version()} is in or before the 149-157 shape()/var() regression range (ourostack/ouro-ui#3491); until it reads 158 or higher again, a failure in the browser tests can be that regression rather than the change under test. The static bareVarShapeDecls check and the floor smoke test still guard against it.`);
  } finally {
    await browser.close();
  }
});
