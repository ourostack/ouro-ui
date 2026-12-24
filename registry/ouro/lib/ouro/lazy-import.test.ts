import { expect, it, vi } from "vitest";
import { lazyImport } from "@/registry/ouro/lib/ouro/lazy-import";

it.each([
  "Importing a module script failed.",
  "Failed to fetch dynamically imported module: https://example.com/chunk.js",
  "error loading dynamically imported module: https://example.com/chunk.js",
])("shares a background import, skips consumers and retries after %s", async (message) => {
  const start = vi.fn(async () => ({ part: "loaded" })).mockRejectedValueOnce(new TypeError(message));
  const select = vi.fn((module: { part: string }) => module.part);
  const ready = vi.fn();
  const load = lazyImport(start, select);
  const preload = load();
  await expect(Promise.all([preload, load(ready)])).resolves.toEqual([undefined, undefined]);
  expect(select).not.toHaveBeenCalled();
  expect(ready).not.toHaveBeenCalled();
  await expect(load(ready)).resolves.toBe("loaded");
  expect(ready).toHaveBeenCalledExactlyOnceWith("loaded");
  expect(await load()).toBe("loaded");
  expect(start).toHaveBeenCalledTimes(2);
  expect(select).toHaveBeenCalledTimes(1);
});

it("keeps errors from module evaluation, export selection and consumers visible", async () => {
  for (const bug of [
    new TypeError("Cannot read properties of undefined (reading 'Failed to fetch dynamically imported module')"),
    new Error("Importing a module script failed."),
    new TypeError("Importing a module script failedDuringSetup"),
  ]) {
    const failed = lazyImport(() => Promise.reject(bug), () => "unused");
    await expect(failed()).rejects.toBe(bug);
  }
  const sameMessage = new TypeError("Importing a module script failed.");
  const select = lazyImport(async () => ({}), () => { throw sameMessage; });
  await expect(select()).rejects.toBe(sameMessage);
  const load = lazyImport(async () => ({ part: "ready" }), (module) => module.part);
  await expect(load(() => { throw sameMessage; })).rejects.toBe(sameMessage);
  expect(await load()).toBe("ready");
});
