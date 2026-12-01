import { expect, test } from "vitest";

// Fails on purpose, only when scripts/failure-evidence.test.mjs runs it, to prove a failed browser test leaves its evidence.
test.skipIf(!import.meta.env["VITE_FAIL_ON_PURPOSE"])("fails on purpose to leave its evidence", async () => {
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(1).toBe(2);
});
