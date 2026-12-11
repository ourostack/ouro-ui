import { test } from "vitest";

// Freezes the page's main thread on purpose, only when scripts/page-watchdog.test.mjs runs it, to prove the Node-side watchdog closes a page whose own timeout cannot fire.
test.skipIf(!import.meta.env["VITE_FREEZE_PAGE"])("freezes the page on purpose", { timeout: 1000 }, () => {
  for (;;) {
    // A synchronous loop: the timeout, which runs in this page, never gets a turn.
  }
});

