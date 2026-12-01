import { expect, test } from "vitest";

// Fails on purpose, only when scripts/failure-evidence.test.mjs runs it, to prove a failed browser test leaves its evidence.
test.skipIf(!import.meta.env["VITE_FAIL_ON_PURPOSE"])("fails on purpose to leave its evidence", async () => {
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(1).toBe(2);
});

// A title this long once made Vitest's own trace name too long for a file system (ENAMETOOLONG).
test.skipIf(!import.meta.env["VITE_FAIL_ON_PURPOSE"])(`fails on purpose with a very long title ${"and on ".repeat(60)}to prove traces are named by id`, async () => {
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(1).toBe(2);
});
