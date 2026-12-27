import { expect, it } from "vitest";

// The browsers these tests run in reach only this machine (scripts/offline-browser.mjs), so a link a test follows, or a
// file a component asks for, never loads a live page (#7198). A refused connection rejects; any answer resolves.
it.each(["https://ui.ouroboros.bot/docs/badge/", "https://github.com/ourostack/ouro-ui"])("a test's browser cannot reach %s", async (url) => {
  await expect(fetch(url, { mode: "no-cors", cache: "no-store" })).rejects.toThrow(TypeError);
});
