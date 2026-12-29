import { expect, it, vi } from "vitest";
import { APP_HOST_VERSION, JOB_ERRORS_BY_KIND, STORE_JOBS, messageProblems, replyProblems, replyTreeProblems, stringifyAppHostJson } from "../../../../test/fixtures/app-host/core-v1.17.27/src/app-host.mts";
import { screenCatalog, screenEventProblems } from "../../../../test/fixtures/app-host/core-v1.17.27/src/screen.mts";
import { BrowserStoreLock } from "./app-host-browser";
import type { AppHostProtocol } from "./app-host-model";
import { BrowserAppHost } from "./app-host-runtime";

const protocol = {
  version: APP_HOST_VERSION, storeJobs: STORE_JOBS, jobKinds: Object.keys(JOB_ERRORS_BY_KIND),
  makeCatalog: screenCatalog, checkMessage: messageProblems, checkReplyPart: replyProblems,
  checkReplyTree: replyTreeProblems, checkEvent: screenEventProblems, stringifyJson: stringifyAppHostJson,
} as unknown as AppHostProtocol;

const start = () => ({
  v: APP_HOST_VERSION, now: Date.now(), type: "start" as const, capabilities: [], link: null,
  seed: btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))),
  device: { timeZone: "UTC", language: "en", network: "online", textSize: 1, reducedMotion: false },
});

it("restarts a thrown Worker with a fresh start in the browser", async () => {
  const effects: { type: string; words?: unknown }[] = [];
  const urls: string[] = [];
  const seeds: string[] = [];
  const host = new BrowserAppHost({
    name: `runtime-${crypto.randomUUID()}`, appVersion: "1", protocol,
    start: () => { const value = start(); seeds.push(value.seed); return value; },
    worker: () => {
      const code = urls.length === 0 ? 'onmessage = () => { throw Error("stopped"); }'
        : 'onmessage = () => postMessage({v: 1, say: "recovered"});';
      const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
      urls.push(url);
      return new Worker(url);
    },
    present: (effect) => { effects.push(effect); },
  });
  try {
    await host.open();
    await vi.waitFor(() => expect(effects.some((effect) => effect.type === "say" && effect.words === "recovered")).toBe(true), { timeout: 15_000 });
    expect(urls).toHaveLength(2);
    expect(new Set(seeds).size).toBeGreaterThan(1);
  } finally {
    await host.dispose();
    urls.forEach((url) => URL.revokeObjectURL(url));
  }
});

it("releases the browser lock when the start factory fails", async () => {
  const name = `runtime-${crypto.randomUUID()}`;
  const host = new BrowserAppHost({
    name, appVersion: "1", protocol, start: () => { throw new Error("failed start"); },
    worker: () => { throw new Error("unexpected worker"); }, present: () => {},
  });
  await expect(host.open()).rejects.toThrow("failed start");
  await host.dispose();
  const owner = await BrowserStoreLock.acquire(name);
  expect(owner).not.toBeNull();
  await owner?.release();
});
