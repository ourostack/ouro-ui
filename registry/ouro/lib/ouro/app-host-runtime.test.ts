import { afterEach, describe, expect, it, vi } from "vitest";
import { screenCatalog, screenEventProblems } from "@/registry/ouro/lib/ouro/a2ui-core";
import { brainInPage, type Brain } from "./app-host-brain";
import {
  APP_HOST_VERSION, JOB_ERRORS_BY_KIND, STORE_JOBS, messageProblems, replyProblems, replyTreeProblems, stringifyAppHostJson,
  type Message, type NormalReply,
} from "./app-host-core";
import type { AppHostProtocol } from "./app-host-model";
import { BrowserAppHost, type BrowserAppHostOptions } from "./app-host-runtime";

const protocol = {
  version: APP_HOST_VERSION, storeJobs: STORE_JOBS, jobKinds: Object.keys(JOB_ERRORS_BY_KIND), makeCatalog: screenCatalog,
  checkMessage: messageProblems, checkReplyPart: replyProblems, checkReplyTree: replyTreeProblems, checkEvent: screenEventProblems,
  stringifyJson: stringifyAppHostJson,
} as unknown as AppHostProtocol;
const device = () => ({ timeZone: "UTC", language: "en", network: "online", textSize: 1, reducedMotion: false }) as const;
const worker = () => new Worker(new URL("../../../../test/app-host-worker.ts", import.meta.url), { type: "module" });

const hosts: BrowserAppHost[] = [];
const names: string[] = [];
afterEach(async () => {
  await Promise.all(hosts.splice(0).map((host) => host.dispose()));
  await Promise.all(names.splice(0).map((name) => new Promise((resolve) => {
    const request = indexedDB.deleteDatabase(`ouro-app:${name}`);
    request.onsuccess = request.onerror = resolve;
  })));
  vi.restoreAllMocks();
});
function appName(): string {
  const name = `test-${crypto.randomUUID()}`;
  names.push(name);
  return name;
}

/** One tab. `shown` holds what a person would see or hear. */
function tab(name: string, brain: Brain | BrowserAppHostOptions["brain"], isPort = false, more: Partial<BrowserAppHostOptions> = {}) {
  const shown: Record<string, unknown>[] = [];
  const got: Message[] = [];
  const port = isPort ? brain as BrowserAppHostOptions["brain"]
    : () => brainInPage((message) => { got.push(message); return (brain as Brain)(message); });
  const host = new BrowserAppHost({ name, appVersion: "1", protocol, brain: port, device, present: (effect) => { shown.push(effect); }, ...more });
  hosts.push(host);
  const words = () => shown.filter((effect) => effect.type === "say").map((effect) => effect.words);
  const pages = () => shown.filter((effect) => effect.type === "fallback").map((effect) => effect.reason);
  return { host, shown, got, words, pages };
}
const nothing: Brain = () => ({ v: 2 });
const save = (id: string, value: number): NormalReply => ({ v: 2, jobs: [{ id, kind: "setting-write", input: { key: "k", value } }] });
const locksOf = async (name: string) => {
  const { held = [], pending = [] } = await navigator.locks.query();
  return [held, pending].map((locks) => locks.filter((lock) => lock.name === `ouro-app:${name}`).length);
};

describe("a browser app host with its brain in a Worker", () => {
  it("saves a list and opens it again as it was", async () => {
    const name = appName();
    const first = tab(name, worker, true);
    await first.host.open();
    await expect.poll(first.words).toEqual(["open missing 0"]);
    first.host.device({ change: "language", value: "add" });
    first.host.device({ change: "language", value: "add" });
    await expect.poll(first.words).toEqual(["open missing 0", "save-1 ok 2", "save-2 ok 2"]);
    await first.host.close();
    const again = tab(name, worker, true);
    await again.host.open();
    await expect.poll(again.words).toEqual(["open ok 2"]);
    expect(again.shown.filter((effect) => effect.type === "report")).toEqual([]);
  });

  it("starts a new brain after one breaks", async () => {
    const { host, words, shown } = tab(appName(), worker, true);
    await host.open();
    await expect.poll(words).toHaveLength(1);
    host.device({ change: "language", value: "throw" });
    await expect.poll(words).toHaveLength(2);
    expect(shown.some((effect) => effect.type === "report" && String(effect.reason).includes("the brain broke"))).toBe(true);
  });

  // real clock: the host gives a hung brain ten seconds, and only a real Worker can hang without holding up the page.
  it("ends a brain that hangs, and starts another", { timeout: 40_000 }, async () => {
    const { host, words } = tab(appName(), worker, true);
    await host.open();
    await expect.poll(words).toHaveLength(1);
    host.device({ change: "language", value: "hang" });
    await expect.poll(words, { timeout: 30_000 }).toHaveLength(2);
  });
});

describe("a browser app host", () => {
  it("gives the brain a start with a new seed, the link and what it can do", async () => {
    const name = appName();
    const first = tab(name, nothing, false, { appJobs: { "App.share": () => null } });
    await first.host.open({ link: "https://example.test/a" });
    await expect.poll(() => first.got).toHaveLength(1);
    const start = first.got[0] as Extract<Message, { type: "start" }>;
    expect(start).toMatchObject({ type: "start", link: "https://example.test/a", device: device() });
    expect(start.capabilities).toEqual(expect.arrayContaining(["file-read", "App.share"]));
    await first.host.close();
    const second = tab(name, nothing);
    await second.host.open();
    await expect.poll(() => second.got).toHaveLength(1);
    expect((second.got[0] as typeof start).seed).not.toEqual(start.seed);
  });

  it("holds what comes before it has opened, and gives it after the start", async () => {
    const { host, got } = tab(appName(), nothing);
    const opening = host.open();
    host.device({ change: "network", value: "offline" });
    host.life("background");
    await opening;
    await expect.poll(() => got.map((message) => message.type)).toEqual(["start", "device", "life"]);
  });

  it("wakes the brain when it asked to be woken", async () => {
    const { host, got } = tab(appName(), (message) => message.type === "start" ? { v: 2, wakeAt: Number(message.now) + 50 } : { v: 2 });
    await host.open();
    await expect.poll(() => got.map((message) => message.type)).toEqual(["start", "wake"]);
    expect(Number(got[1]!.now)).toBeGreaterThanOrEqual(Number(got[0]!.now) + 50);
  });

  it("answers a job that runs past its limit, once", async () => {
    const { host, got } = tab(appName(), (message) => message.type === "start"
      ? { v: 2, jobs: [{ id: "slow", kind: "action", input: { name: "slow", input: null } }] } : { v: 2 },
      false, { actions: { slow: () => new Promise(() => {}) }, timeLimits: { action: 5 } });
    await host.open();
    await expect.poll(() => got[1]).toMatchObject({ type: "answer", id: "slow", result: { ok: false, error: "timed-out" } });
  });

  it("shows its own page after a brain that fails to start twice", async () => {
    const name = appName();
    const { host, pages } = tab(name, () => { throw new Error("no"); });
    await host.open();
    await expect.poll(pages).toEqual(["bad-starts"]);
    await expect.poll(() => locksOf(name)).toEqual([0, 0]);
  });

  it("shows its own page when the store can't be read", async () => {
    const name = appName();
    vi.spyOn(indexedDB, "open").mockImplementation(() => { throw new DOMException("no", "UnknownError"); });
    const { host, pages, got } = tab(name, nothing);
    await host.open();
    expect(pages()).toEqual(["brain-stopped"]);
    expect(got).toEqual([]);
    await expect.poll(() => locksOf(name)).toEqual([0, 0]);
  });

  it("lets its last save land, then lets go of everything", async () => {
    const name = appName();
    const { host } = tab(name, (message) => message.type === "life" && message.state === "closing" ? save("last", 5) : { v: 2 });
    await host.open();
    await host.close();
    expect(await locksOf(name)).toEqual([0, 0]);
    const again = tab(name, (message) => message.type === "start"
      ? { v: 2, jobs: [{ id: "read", kind: "setting-read", input: { key: "k" } }] } : { v: 2 });
    await again.host.open();
    await expect.poll(() => again.got[1]).toMatchObject({ result: { ok: true, value: 5 } });
  });

  it("lets a save that is running land when it is ended without being told", async () => {
    const name = appName();
    let saving = false;
    const { host } = tab(name, (message) => { if (message.type !== "start") return { v: 2 }; saving = true; return save("only", 6); });
    await host.open();
    await expect.poll(() => saving).toBe(true);
    // The reply is handled before this poll resolves, so the save has started.
    await host.dispose();
    const again = tab(name, (message) => message.type === "start"
      ? { v: 2, jobs: [{ id: "read", kind: "setting-read", input: { key: "k" } }] } : { v: 2 });
    await again.host.open();
    await expect.poll(() => again.got[1]).toMatchObject({ result: { ok: true, value: 6 } });
  });

  it("leaves no lock behind when it is ended while it opens", async () => {
    const name = appName();
    const { host, got } = tab(name, nothing);
    const opening = host.open();
    await host.dispose();
    await opening;
    expect(await locksOf(name)).toEqual([0, 0]);
    expect(got).toEqual([]);
  });
});

describe("an app open in several tabs", () => {
  it("runs in the first, and gives it what the second was opened for", async () => {
    const name = appName();
    const first = tab(name, (message) => message.type === "errand" ? { v: 2, errandsDone: [message.id] } : { v: 2 });
    await first.host.open();
    const second = tab(name, nothing);
    await second.host.open({ link: "https://example.test/b" });
    expect(second.pages()).toEqual(["store-in-use"]);
    await expect.poll(() => first.got.at(-1)).toMatchObject({ type: "errand", value: { link: "https://example.test/b" } });
    expect(second.got).toEqual([]);
  });

  it("carries on in the tab where somebody asked, ahead of one that waited longer", async () => {
    const name = appName();
    const saver: Brain = (message) => message.type === "life" && message.state === "background" ? save("s", 9) : { v: 2 };
    const first = tab(name, saver);
    await first.host.open();
    await expect.poll(() => first.got).toHaveLength(1);
    const waiting = tab(name, nothing);
    await waiting.host.open();
    const asked = tab(name, (message) => message.type === "start"
      ? { v: 2, jobs: [{ id: "read", kind: "setting-read", input: { key: "k" } }] } : { v: 2 });
    await asked.host.open();
    asked.host.carryOn();
    // The first tab's save landed before the asked one read it.
    await expect.poll(() => asked.got[1]).toMatchObject({ type: "answer", result: { ok: true, value: 9 } });
    expect(first.pages()).toEqual(["store-in-use"]);
    expect(waiting.got).toEqual([]);
    // One tab has the lock and the other two wait.
    await expect.poll(() => locksOf(name)).toEqual([1, 2]);
  });

  it("carries on within its limit when the other tab's brain won't answer", async () => {
    const name = appName();
    const first = tab(name, (message) => message.type === "life" ? new Promise(() => {}) : { v: 2 });
    await first.host.open();
    await expect.poll(() => first.got).toHaveLength(1);
    const second = tab(name, nothing);
    await second.host.open();
    second.host.carryOn();
    await expect.poll(() => second.got.map((message) => message.type)).toContain("start");
    expect(first.pages()).toEqual(["store-in-use"]);
  });

  it("opens in a waiting tab when the first one closes", async () => {
    const name = appName();
    const first = tab(name, nothing);
    await first.host.open();
    const second = tab(name, nothing);
    await second.host.open();
    await first.host.close();
    await expect.poll(() => second.got.map((message) => message.type)).toEqual(["start"]);
  });

  it("lets go of the store at once when the browser is about to stop a page in the back", async () => {
    const name = appName();
    const { host, got } = tab(name, (message) => message.type === "life" ? new Promise(() => {}) : { v: 2 });
    await host.open();
    await expect.poll(() => got).toHaveLength(1);
    host.life("background");
    host.timeUp();
    await expect.poll(() => locksOf(name)).toEqual([0, 0]);
  });
});
