import { expect, test } from "vitest";

// The file the run goes on to after scripts/page-watchdog.test.mjs's frozen page is closed.
test.skipIf(!import.meta.env["VITE_FREEZE_PAGE"])("runs after the frozen page was closed", () => {
  expect(1).toBe(1);
});
