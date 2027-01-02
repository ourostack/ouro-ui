import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { screenCatalog, screenEventProblems } from "@/registry/ouro/lib/ouro/a2ui-core";
import { brainInPage, type Brain } from "./app-host-brain";
import {
  APP_HOST_VERSION, FRONT_JOBS, JOB_ERRORS_BY_KIND, STORE_JOBS, messageProblems, replyProblems, replyTreeProblems, stringifyAppHostJson,
  type Message, type NormalReply,
} from "./app-host-core";
import type { AppHostProtocol } from "./app-host-model";
import { BrowserStore } from "./app-host-browser";
import { FOLD_INPUT_EVENT } from "./use-fold-posture";
import { BrowserAppHost, type BrowserAppHostOptions } from "./app-host-runtime";

const protocol = {
  version: APP_HOST_VERSION, storeJobs: STORE_JOBS, frontJobs: FRONT_JOBS, jobKinds: Object.keys(JOB_ERRORS_BY_KIND), makeCatalog: screenCatalog,
  checkMessage: messageProblems, checkReplyPart: replyProblems, checkReplyTree: replyTreeProblems, checkEvent: screenEventProblems,
  stringifyJson: stringifyAppHostJson,
} as unknown as AppHostProtocol;
const device = () => ({ language: "en", network: "online", textSize: 1, reducedMotion: false }) as const;
const worker = () => new Worker(new URL("../../../../test/app-host-worker.ts", import.meta.url), { type: "module" });

const hosts: BrowserAppHost[] = [];
const names: string[] = [];
const channels: BroadcastChannel[] = [];
const holds: (() => void)[] = [];
afterEach(async () => {
  holds.splice(0).forEach((goOn) => goOn());
  channels.splice(0).forEach((channel) => channel.close());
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
  const reports = () => shown.filter((effect) => effect.type === "report").map((effect) => String(effect.reason));
  return { host, shown, got, words, pages, reports };
}
const nothing: Brain = () => ({ v: 3 });
const save = (id: string, value: number): NormalReply => ({ v: 3, jobs: [{ id, kind: "setting-write", input: { key: "k", value } }] });
const readBack: Brain = (message) => message.type === "start"
  ? { v: 3, jobs: [{ id: "read", kind: "setting-read", input: { key: "k" } }] } : { v: 3 };
/** Counts the Workers a host ends. */
function countedWorker() {
  const ended: Worker[] = [];
  const make = () => {
    const made = worker();
    const terminate = made.terminate.bind(made);
    made.terminate = () => { ended.push(made); terminate(); };
    return made;
  };
  return { make, ended };
}
const locksOf = async (name: string) => {
  const { held = [], pending = [] } = await navigator.locks.query();
  return [held, pending].map((locks) => locks.filter((lock) => lock.name === `ouro-app:${name}`).length);
};

/** The timers the page has: `waiting` holds how long each that hasn't gone off or been cleared was set for. */
function timers() {
  const live = new Map<unknown, { delay: number; go: () => void }>();
  const delays: number[] = [];
  // Vitest sets a timer of its own the first time it's asked this, as `expect.poll` does.
  vi.isFakeTimers();
  const set = globalThis.setTimeout, clear = globalThis.clearTimeout;
  vi.spyOn(globalThis, "setTimeout").mockImplementation(((call: () => void, delay = 0) => {
    const go = () => { live.delete(id); call(); };
    const id = set(go, delay);
    live.set(id, { delay, go });
    delays.push(delay);
    return id;
  }) as unknown as typeof setTimeout);
  vi.spyOn(globalThis, "clearTimeout").mockImplementation((id) => { live.delete(id); clear(id); });
  const waiting = () => [...live.values()].map(({ delay }) => delay);
  /** Lets one go off now. */
  const fire = (delay: number) => {
    const [id, timer] = [...live].find(([, one]) => one.delay === delay)!;
    clear(id as number);
    timer.go();
  };
  return { waiting, delays, fire };
}
/** Whether a wait is the next check on a brain. The second counts from when its message went: the clock can move on before the wait is set, and a fraction can round it up to 1,001. */
const isCheck = (delay: number) => delay > 0 && delay <= 1_001;
/** Makes each call of one of the store's methods wait until `goOn`. */
function holdStore(method: "append" | "inbox" | "perform" | "read") {
  const real = BrowserStore.prototype[method] as (...args: unknown[]) => Promise<unknown>;
  const wait: { go: () => void; fail: (error: unknown) => void }[] = [];
  const spy = vi.spyOn(BrowserStore.prototype, method as "append").mockImplementation(async function (this: BrowserStore, ...args: unknown[]) {
    await new Promise<void>((resolve, reject) => { wait.push({ go: resolve, fail: reject }); });
    return real.apply(this, args) as Promise<void>;
  });
  const goOn = () => { spy.mockRestore(); wait.forEach(({ go }) => go()); };
  holds.push(goOn);
  return { spy, wait, goOn };
}
function giveShare(ends: () => Promise<void>) {
  const share = vi.fn(ends);
  Object.defineProperty(navigator, "share", { configurable: true, value: share });
  holds.push(() => { Reflect.deleteProperty(navigator, "share"); });
  return share;
}
/** Another tab, as the channel between tabs shows it. Made after the hosts', it hears each message after they do. */
function otherTab(name: string) {
  const channel = new BroadcastChannel(`ouro-app:${name}`);
  const heard: unknown[] = [];
  channel.onmessage = (event) => { heard.push(event.data); };
  channels.push(channel);
  return { heard, post: (data: unknown) => channel.postMessage(data) };
}
/** Waits until every tab's channel has had what was posted before this. */
async function allHeard(name: string): Promise<void> {
  const ear = otherTab(name);
  otherTab(name).post("heard");
  await expect.poll(() => ear.heard).toContain("heard");
}

describe("a browser app host with its brain in a Worker", () => {
  it("gives its screen the files its brain saves", async () => {
    const { host } = tab(appName(), (message) => message.type === "start"
      ? { v: 3, jobs: [{ id: "save", kind: "file-write", input: { path: "face", bytes: new Uint8Array([1, 2]) } }] } : { v: 3 });
    const changed: string[][] = [];
    host.files.watch((...change) => { changed.push(change); });
    await host.open();
    await expect.poll(() => changed).toEqual([["face", "written"]]);
    expect([...await host.files.read("face")]).toEqual([1, 2]);
  });

  it("saves a list and opens it again as it was", async () => {
    const name = appName();
    const first = tab(name, worker, true);
    await first.host.open();
    await expect.poll(first.words).toEqual(["open missing 0"]);
    expect(first.shown.filter((effect) => effect.type === "draw")).toHaveLength(1);
    first.host.device({ change: "language", value: "add" });
    first.host.device({ change: "language", value: "add" });
    await expect.poll(first.words).toEqual(["open missing 0", "save-1 ok 2", "save-2 ok 2"]);
    await first.host.close();
    const again = tab(name, worker, true);
    await again.host.open();
    await expect.poll(again.words).toEqual(["open ok 2"]);
    expect(again.shown.filter((effect) => effect.type === "report")).toEqual([]);
  });

  // real clock: only a real browser counts how long ago a real press was.
  it("opens a share from a press, and is refused one once the press has run out", { timeout: 40_000 }, async () => {
    const share = giveShare(() => navigator.userActivation.isActive ? Promise.resolve() : Promise.reject(new DOMException("", "NotAllowedError")));
    const { host, words } = tab(appName(), worker, true);
    await host.open();
    await expect.poll(words).toHaveLength(1);
    const button = document.createElement("button");
    button.textContent = "Share";
    button.onclick = () => host.device({ change: "language", value: "share" });
    document.body.append(button);
    try {
      await userEvent.click(button);
      await expect.poll(words).toEqual(["open missing 0", "share-1 ok 0"]);
      await expect.poll(() => navigator.userActivation.isActive, { timeout: 20_000 }).toBe(false);
      host.device({ change: "language", value: "share" });
      await expect.poll(words).toEqual(["open missing 0", "share-1 ok 0", "share-2 refused 0"]);
      expect(share).toHaveBeenCalledTimes(2);
    } finally {
      button.remove();
    }
  });

  it("starts a new brain after one breaks", async () => {
    const { make, ended } = countedWorker();
    const { host, words, reports } = tab(appName(), make, true);
    await host.open();
    await expect.poll(words).toHaveLength(1);
    host.device({ change: "language", value: "throw" });
    await expect.poll(words).toHaveLength(2);
    expect(reports().some((reason) => reason.includes("the brain broke"))).toBe(true);
    expect(ended).toHaveLength(1);
  });

  // real clock: the host gives a hung brain ten seconds, and only a real Worker can hang without holding up the page.
  it("ends a brain that hangs, and starts another, while a person goes on pressing", { timeout: 40_000 }, async () => {
    const { make, ended } = countedWorker();
    const { host, words } = tab(appName(), make, true);
    await host.open();
    await expect.poll(words).toHaveLength(1);
    host.device({ change: "language", value: "hang" });
    // Input that comes more often than the brain is checked must not put the check off.
    const pressing = setInterval(() => host.back(), 100);
    try {
      await expect.poll(words, { timeout: 30_000 }).toHaveLength(2);
    } finally {
      clearInterval(pressing);
    }
    expect(ended).toHaveLength(1);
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
    const { host, got } = tab(appName(), (message) => message.type === "start" ? { v: 3, wakeAt: Number(message.now) + 50 } : { v: 3 });
    await host.open();
    await expect.poll(() => got.map((message) => message.type)).toEqual(["start", "wake"]);
    expect(Number(got[1]!.now)).toBeGreaterThanOrEqual(Number(got[0]!.now) + 50);
  });

  it("takes one reply for a message, and doesn't use a second one for the next", async () => {
    let answer!: (event: Event) => void;
    const sent: string[] = [];
    const port = {
      addEventListener: (type: string, listener: (event: Event) => void) => { if (type === "message") answer = listener; },
      postMessage: (packet: { json: string }) => { sent.push((JSON.parse(packet.json) as { type: string }).type); },
      terminate: () => {},
    } as unknown as ReturnType<BrowserAppHostOptions["brain"]>;
    const { host, words, reports } = tab(appName(), () => port, true, { actions: { ask: () => new Promise(() => {}) } });
    const reply = (value: object) => answer(new MessageEvent("message", { data: { json: JSON.stringify({ v: 3, ...value }), bytes: [] } }));
    await host.open();
    await expect.poll(() => sent).toEqual(["start"]);
    reply({ jobs: [{ id: "ask", kind: "action", input: { name: "ask", input: null } }] });
    host.device({ change: "network", value: "offline" });
    expect(sent).toEqual(["start", "device"]);
    reply({ cancel: ["ask"] });
    // The next message is decided, but the host is still stopping the job, so this can't be its answer.
    expect(sent).toHaveLength(2);
    reply({ say: "too many" });
    await expect.poll(() => sent).toEqual(["start", "device", "answer"]);
    reply({ say: "done" });
    expect(words()).toEqual(["done"]);
    expect(reports()).toEqual(["a reply with no message in flight"]);
  });

  it("goes on after the page fails to show something", async () => {
    const shown: unknown[] = [];
    const { host, got } = tab(appName(), () => ({ v: 3 as const, say: "hello" }), false, { present: (effect) => {
      shown.push(effect);
      if (effect.type === "say") throw new Error("the page broke");
    } });
    await host.open();
    host.device({ change: "network", value: "offline" });
    await expect.poll(() => got.map((message) => message.type)).toEqual(["start", "device"]);
    expect(shown).toContainEqual({ type: "report", reason: "say: Error: the page broke" });
  });

  it("keeps the good parts of a reply when its jobs are broken", async () => {
    const { host, words, reports } = tab(appName(), () => ({ v: 3, say: "still here", jobs: [null, 7] }) as unknown as NormalReply);
    await host.open();
    await expect.poll(words).toEqual(["still here"]);
    expect(reports()).toHaveLength(2);
  });

  it("gives an answer its bytes when a second job took the first one's id", async () => {
    const { host, got } = tab(appName(), (message) => message.type === "start" ? { v: 3, jobs: [
      { id: "same", kind: "random", input: { count: 3 } }, { id: "same", kind: "setting-read", input: { key: "k" } },
    ] } : { v: 3 });
    await host.open();
    await expect.poll(() => got[1]).toMatchObject({ type: "answer", result: { ok: true, value: expect.any(Uint8Array) as unknown } });
  });

  it("answers a job that runs past its limit, once", async () => {
    const late: (() => void)[] = [];
    const { host, got } = tab(appName(), (message) => message.type === "start"
      ? { v: 3, jobs: [{ id: "slow", kind: "action", input: { name: "slow", input: null } }] } : { v: 3 },
      false, { actions: { slow: () => new Promise((resolve) => { late.push(() => resolve("late")); }) }, timeLimits: { action: 5 } });
    await host.open();
    await expect.poll(() => got[1]).toMatchObject({ type: "answer", id: "slow", result: { ok: false, error: "timed-out" } });
    late[0]!();
    host.device({ change: "network", value: "offline" });
    await expect.poll(() => got.at(-1)!.type).toBe("device");
    expect(got.filter((message) => message.type === "answer")).toHaveLength(1);
  });

  it("shows its own page after a brain that fails to start twice", async () => {
    const name = appName();
    const { host, pages } = tab(name, () => { throw new Error("no"); });
    await host.open();
    await expect.poll(pages).toEqual(["bad-starts"]);
    await expect.poll(() => locksOf(name)).toEqual([0, 0]);
  });

  it("shows its own page for a brain that speaks another version", async () => {
    const { host, pages } = tab(appName(), () => ({ v: 1 }) as unknown as NormalReply);
    await host.open();
    await expect.poll(pages).toEqual(["version"]);
  });

  it("closes at once when it shows its own page", async () => {
    const { host, pages } = tab(appName(), () => ({ v: 1 }) as unknown as NormalReply);
    await host.open();
    await expect.poll(pages).toEqual(["version"]);
    let over = false;
    void host.close().then(() => { over = true; });
    // short poll: a close that waits for a brain would end only after ten seconds.
    await expect.poll(() => over, { timeout: 5_000 }).toBe(true);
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
    const { host } = tab(name, (message) => message.type === "life" && message.state === "closing" ? save("last", 5) : { v: 3 });
    await host.open();
    await host.close();
    expect(await locksOf(name)).toEqual([0, 0]);
    const again = tab(name, readBack);
    await again.host.open();
    await expect.poll(() => again.got[1]).toMatchObject({ result: { ok: true, value: 5 } });
  });

  it("lets a save that is running land when it is ended without being told", async () => {
    const name = appName();
    let saving = false;
    const { host } = tab(name, (message) => { if (message.type !== "start") return { v: 3 }; saving = true; return save("only", 6); });
    await host.open();
    await expect.poll(() => saving).toBe(true);
    // The reply is handled before this poll resolves, so the save has started.
    await host.dispose();
    const again = tab(name, readBack);
    await again.host.open();
    await expect.poll(() => again.got[1]).toMatchObject({ result: { ok: true, value: 6 } });
  });

  it("leaves nothing behind after it is opened and closed 50 times", { timeout: 60_000 }, async () => {
    const name = appName();
    const { make, ended } = countedWorker();
    for (let turn = 0; turn < 50; turn += 1) {
      const { host, words } = tab(name, make, true);
      await host.open();
      await expect.poll(words).toHaveLength(1);
      await host.close();
    }
    expect(ended).toHaveLength(50);
    expect(await locksOf(name)).toEqual([0, 0]);
    // A store that was left open would block this.
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.deleteDatabase(`ouro-app:${name}`);
      request.onsuccess = () => resolve();
      request.onblocked = () => reject(new Error("The store is still open"));
    });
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

describe("a browser app host that is ended early", () => {
  const LINK = "https://example.test/early";
  const startsAgain = async (name: string) => {
    const next = tab(name, nothing);
    await next.host.open();
    await expect.poll(() => next.got).not.toHaveLength(0);
    return next;
  };

  it("keeps the link it was opened for, and a push that came meanwhile, when it is ended while it opens", async () => {
    const name = appName();
    const { host, got } = tab(name, nothing);
    const opening = host.open({ link: LINK });
    host.device({ change: "push", value: "two" });
    host.life("background");
    await host.dispose();
    await opening;
    expect(got).toEqual([]);
    const next = await startsAgain(name);
    await expect.poll(() => next.got.slice(1)).toMatchObject([{ value: { link: LINK } }, { value: { push: "two" } }]);
  });

  it("keeps the link when the store can't be read", async () => {
    const name = appName();
    const read = vi.spyOn(BrowserStore.prototype, "read").mockRejectedValue(new DOMException("no", "UnknownError"));
    const { host, pages } = tab(name, nothing);
    await host.open({ link: LINK });
    expect(pages()).toEqual(["brain-stopped"]);
    await host.dispose();
    read.mockRestore();
    const next = await startsAgain(name);
    await expect.poll(() => next.got[1]).toMatchObject({ type: "errand", value: { link: LINK } });
  });

  it("shows its own page and lets go of the lock when what it is opened with is wrong", async () => {
    const name = appName();
    const { host, pages, reports } = tab(name, nothing, false, { device: () => ({ ...device(), textSize: 0 }) });
    await host.open();
    expect(pages()).toEqual(["brain-stopped"]);
    expect(reports()).toHaveLength(2);
    expect(reports()[1]).toBe("the app couldn't open");
    await expect.poll(() => locksOf(name)).toEqual([0, 0]);
  });

  it("keeps the good links when the device is described wrong, and not a push that isn't JSON", async () => {
    const name = appName();
    const { host } = tab(name, nothing, false, { device: () => ({ ...device(), textSize: 0 }) });
    const opening = host.open({ link: LINK });
    host.device({ change: "push", value: new Date() });
    host.device({ change: "push", value: "two" });
    await opening;
    await host.dispose();
    const next = await startsAgain(name);
    await expect.poll(() => next.got.slice(1)).toMatchObject([{ value: { link: LINK } }, { value: { push: "two" } }]);
  });

  it("shows its own page when the device is described wrong as the lock comes", async () => {
    const name = appName();
    const first = tab(name, nothing);
    await first.host.open();
    let textSize = 1;
    const second = tab(name, nothing, false, { device: () => ({ ...device(), textSize }) });
    await second.host.open();
    textSize = 0;
    await first.host.close();
    await expect.poll(second.pages).toEqual(["store-in-use", "brain-stopped"]);
    expect(second.reports()).toContain("the app couldn't start");
    await expect.poll(() => locksOf(name)).toEqual([0, 0]);
  });

  it("doesn't give an errand again when its save lands after the end", async () => {
    const name = appName();
    const store = new BrowserStore(name);
    await store.append({ id: "errand", value: { link: LINK } });
    store.close();
    let done = false;
    const first = tab(name, (message) => {
      if (message.type !== "errand") return { v: 3 };
      done = true;
      return { ...save("keep", 3), errandsDone: [message.id] };
    });
    await first.host.open();
    await expect.poll(() => done).toBe(true);
    await first.host.dispose();
    expect(first.got.map((message) => message.type)).toEqual(["start", "errand"]);
    const next = tab(name, readBack);
    await next.host.open();
    await expect.poll(() => next.got.map((message) => message.type)).toEqual(["start", "answer"]);
    expect(next.got[1]).toMatchObject({ result: { ok: true, value: 3 } });
  });

  it("says why an errand couldn't be taken out after the end, and lets go of its lock", async () => {
    const name = appName();
    const store = new BrowserStore(name);
    await store.append({ id: "errand", value: { link: LINK } });
    store.close();
    const perform = holdStore("perform");
    const { host, reports } = tab(name, (message) => message.type === "errand" ? { ...save("keep", 3), errandsDone: [message.id] } : { v: 3 });
    await host.open();
    await expect.poll(() => perform.wait).toHaveLength(1);
    vi.spyOn(BrowserStore.prototype, "remove").mockRejectedValue(new DOMException("full", "QuotaExceededError"));
    const ending = host.dispose();
    perform.goOn();
    await ending;
    expect(reports()).toEqual(["QuotaExceededError: full"]);
    expect(await locksOf(name)).toEqual([0, 0]);
  });

  it("makes a save that was still waiting for its turn", async () => {
    const name = appName();
    let answer!: (reply: NormalReply) => void;
    const { host, got } = tab(name, (message) => message.type === "start" ? { v: 3 } : new Promise<NormalReply>((resolve) => { answer = resolve; }));
    await host.open();
    await expect.poll(() => got).toHaveLength(1);
    host.device({ change: "network", value: "offline" });
    await expect.poll(() => got).toHaveLength(2);
    const inbox = holdStore("inbox");
    otherTab(name).post("inbox");
    await expect.poll(() => inbox.wait).toHaveLength(1);
    answer(save("waits", 7));
    await expect.poll(() => host["queue"].map((work) => work.type)).toContain("start-job");
    const ending = host.dispose();
    inbox.goOn();
    await ending;
    const next = tab(name, readBack);
    await next.host.open();
    await expect.poll(() => next.got[1]).toMatchObject({ result: { ok: true, value: 7 } });
  });

  it("lets go of its lock while a job it began to finish goes on", async () => {
    const name = appName();
    const finish: (() => void)[] = [];
    const job = { id: "long", kind: "action", finish: true, input: { name: "long", input: null } };
    const { host } = tab(name, (message) => message.type === "start" ? { v: 3, jobs: [job] } as NormalReply : { v: 3 }, false, {
      actions: { long: () => new Promise((resolve) => { finish.push(() => resolve(null)); }) },
    });
    await host.open();
    await expect.poll(() => finish).toHaveLength(1);
    let over = false;
    const ending = host.dispose().then(() => { over = true; });
    await host.letGo;
    expect(await locksOf(name)).toEqual([0, 0]);
    expect(over).toBe(false);
    finish[0]!();
    await ending;
  });

  it.each(["before", "after"])("gives its lock to a tab that asks %s it ends, though a save hangs", async (when) => {
    const name = appName();
    const first = tab(name, (message) => message.type === "start" ? save("hangs", 9) : { v: 3 });
    const hung = vi.spyOn(BrowserStore.prototype, "perform").mockImplementation(() => new Promise(() => {}));
    await first.host.open();
    await expect.poll(() => hung.mock.calls).toHaveLength(1);
    const second = tab(name, nothing);
    await second.host.open();
    const third = new BroadcastChannel(`ouro-app:${name}`);
    const heard = new Promise((resolve) => { third.onmessage = resolve; });
    if (when === "before") {
      second.host.carryOn();
      await heard;
    }
    const ending = first.host.dispose();
    if (when === "after") second.host.carryOn();
    // short poll: the other tab is let in after two seconds, and a wait that runs on for longer has to fail here.
    await expect.poll(() => second.got.length, { timeout: 5_000 }).toBeGreaterThan(0);
    await ending;
    third.close();
  });

  it("lets go of everything though the page fails at each thing it is shown", async () => {
    const name = appName();
    const failed = vi.spyOn(globalThis, "reportError").mockImplementation(() => {});
    const { host } = tab(name, (message) => message.type === "start"
      ? { v: 3, jobs: [{ id: "odd", kind: "action", input: { name: "odd", input: null } }] } : { v: 3 }, false, {
      present: () => { throw new Error("the page broke"); },
      actions: { odd: () => { throw Object.create(null); } },
    });
    await host.open();
    await expect.poll(() => failed.mock.calls.length).toBeGreaterThan(0);
    await host.dispose();
    expect(await locksOf(name)).toEqual([0, 0]);
  });

  it("gives back to the browser when the store can't be read on return", async () => {
    const back: unknown[] = [];
    const name = appName();
    const first = tab(name, () => ({ v: 3 as const, canBack: true }), false, { present: (effect) => { if (effect.type === "back-goes-to") back.push(effect.to); } });
    await first.host.open();
    await expect.poll(() => back).toEqual(["brain"]);
    vi.spyOn(BrowserStore.prototype, "read").mockRejectedValue(new DOMException("no", "UnknownError"));
    first.host.life("background");
    await expect.poll(() => locksOf(name)).toEqual([0, 0]);
    first.host.life("foreground");
    await expect.poll(() => back.at(-1)).toBe("platform");
  });

  it("forgets a link the inbox refused once it is answered, and only that one", async () => {
    const name = appName();
    let breaks = true;
    const { host, got } = tab(name, (message) => {
      if (message.type === "device" && breaks) { breaks = false; throw new Error("the brain broke"); }
      return message.type === "errand" ? { v: 3, errandsDone: [message.id] } : { v: 3 };
    });
    await host.open();
    const append = vi.spyOn(BrowserStore.prototype, "append").mockRejectedValue(new DOMException("full", "QuotaExceededError"));
    host.device({ change: "link", value: LINK });
    await expect.poll(() => got.map((message) => message.type)).toEqual(["start", "device", "start"]);
    host["unkept"].push({ id: "other", value: { link: "https://example.test/other" } });
    // A new brain is given it once its start has proved good, which going to the back does.
    host.life("background");
    await expect.poll(() => got.map((message) => message.type)).toContain("errand");
    append.mockRestore();
    await host.close();
    const store = new BrowserStore(name);
    expect((await store.inbox()).map((entry) => entry.id)).toEqual(["other"]);
    store.close();
  });
});

describe("an app open in several tabs", () => {
  it("runs in the first, and gives it what the second was opened for", async () => {
    const name = appName();
    const first = tab(name, (message) => message.type === "errand" ? { ...save("keep", 3), errandsDone: [message.id] } : { v: 3 });
    await first.host.open();
    const second = tab(name, nothing);
    await second.host.open({ link: "https://example.test/b" });
    // It doesn't wait for the inbox to take the link.
    expect(second.pages()).toEqual(["store-in-use"]);
    await expect.poll(() => first.got.at(-1)).toMatchObject({ type: "answer", id: "keep", result: { ok: true } });
    expect(first.got.filter((message) => message.type === "errand")).toMatchObject([{ value: { link: "https://example.test/b" } }]);
    expect(second.got).toEqual([]);
    await second.host.close();
    // The save landed, so the next start doesn't get the errand again.
    await first.host.close();
    const next = tab(name, readBack);
    await next.host.open();
    await expect.poll(() => next.got.map((message) => message.type)).toEqual(["start", "answer"]);
    expect(next.got[1]).toMatchObject({ result: { ok: true, value: 3 } });
  });

  it("gives an errand again when the save it was done in failed", async () => {
    const name = appName();
    const first = tab(name, (message) => message.type === "errand" ? { ...save("keep", 3), errandsDone: [message.id] } : { v: 3 });
    await first.host.open();
    await expect.poll(() => first.got).toHaveLength(1);
    const put = IDBObjectStore.prototype.put;
    const refusing = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, value: unknown, key?: IDBValidKey) {
      if (key === "setting:k") throw new DOMException("full", "QuotaExceededError");
      return put.call(this, value, key);
    });
    const second = tab(name, nothing);
    await second.host.open({ link: "https://example.test/c" });
    await expect.poll(() => first.got.at(-1)).toMatchObject({ type: "answer", id: "keep", result: { ok: false } });
    refusing.mockRestore();
    await second.host.close();
    await first.host.close();
    const next = tab(name, nothing);
    await next.host.open();
    await expect.poll(() => next.got.map((message) => message.type)).toEqual(["start", "errand"]);
    expect(next.got[1]).toMatchObject({ value: { link: "https://example.test/c" } });
  });

  it("keeps a link the inbox refused at first, and gives it to the tab once it runs", async () => {
    const name = appName();
    const first = tab(name, nothing);
    await first.host.open();
    const refusing = vi.spyOn(BrowserStore.prototype, "append").mockRejectedValue(new DOMException("full", "QuotaExceededError"));
    const second = tab(name, nothing);
    await second.host.open({ link: "https://example.test/d" });
    await expect.poll(second.reports).toEqual(["inbox: QuotaExceededError: full"]);
    refusing.mockRestore();
    await first.host.close();
    await expect.poll(() => second.got.map((message) => message.type)).toEqual(["start", "errand"]);
    expect(second.got[1]).toMatchObject({ value: { link: "https://example.test/d" } });
  });

  it("shows a tab its page at once, while the link it was opened for is still being kept", async () => {
    const name = appName();
    const first = tab(name, nothing);
    await first.host.open();
    const append = BrowserStore.prototype.append;
    let goOn!: () => void;
    const held = new Promise<void>((resolve) => { goOn = resolve; });
    vi.spyOn(BrowserStore.prototype, "append").mockImplementation(async function (this: BrowserStore, entry) { await held; return append.call(this, entry); });
    const second = tab(name, nothing);
    try {
      await second.host.open({ link: "https://example.test/slow" });
      expect(second.pages()).toEqual(["store-in-use"]);
    } finally {
      goOn();
    }
    await expect.poll(() => first.got.at(-1)).toMatchObject({ type: "errand", value: { link: "https://example.test/slow" } });
  });

  it("tells the running tab about a link that was kept, though the next one was refused", async () => {
    const name = appName();
    const first = tab(name, nothing);
    await first.host.open();
    const append = BrowserStore.prototype.append;
    const refusing = vi.spyOn(BrowserStore.prototype, "append").mockRejectedValue(new DOMException("full", "QuotaExceededError"));
    const second = tab(name, nothing);
    await second.host.open({ link: "https://example.test/kept" });
    await expect.poll(second.reports).toHaveLength(1);
    refusing.mockImplementationOnce(function (this: BrowserStore, entry) { return append.call(this, entry); });
    second.host.device({ change: "link", value: "https://example.test/refused" });
    // Both links are tried now, one after the other.
    await second.host.dispose();
    await expect.poll(() => first.got.at(-1)).toMatchObject({ type: "errand", value: { link: "https://example.test/kept" } });
    expect(second.reports().at(-1)).toMatch(/couldn't be kept/);
  });

  it("says the app is open in another tab only once that tab can have the lock", async () => {
    const name = appName();
    const first = tab(name, (message) => message.type === "device" ? new Promise(() => {}) : { v: 3 });
    await first.host.open();
    await expect.poll(() => first.got).toHaveLength(1);
    first.host.device({ change: "link", value: "https://example.test/busy" });
    await expect.poll(() => first.got).toHaveLength(2);
    const second = tab(name, nothing);
    await second.host.open();
    const append = BrowserStore.prototype.append;
    let goOn!: () => void;
    const held = new Promise<void>((resolve) => { goOn = resolve; });
    const keeping = vi.spyOn(BrowserStore.prototype, "append").mockImplementation(async function (this: BrowserStore, entry) { await held; return append.call(this, entry); });
    try {
      second.host.carryOn();
      await expect.poll(() => keeping.mock.calls).toHaveLength(1);
      expect(first.pages()).toEqual([]);
    } finally {
      goOn();
    }
    await expect.poll(first.pages).toEqual(["store-in-use"]);
    await expect.poll(() => second.got.at(-1)).toMatchObject({ type: "errand", value: { link: "https://example.test/busy" } });
  });

  it.each([
    ["the link it was opened for", { link: "https://example.test/one" }, []],
    ["a link its brain was busy with", {}, ["https://example.test/one"]],
  ])("keeps %s and one that waits behind it, when it is ended before an answer", async (_, opened, links) => {
    const name = appName();
    const first = tab(name, (message) => message.type === "start" && !("link" in opened) ? { v: 3 } : new Promise(() => {}));
    await first.host.open(opened);
    for (const value of links) first.host.device({ change: "link", value });
    await expect.poll(() => first.got).toHaveLength(1 + links.length);
    first.host.device({ change: "push", value: "two" });
    await first.host.dispose();
    const next = tab(name, nothing);
    await next.host.open();
    await expect.poll(() => next.got.map((message) => message.type)).toEqual(["start", "errand", "errand"]);
    expect(next.got.slice(1)).toMatchObject([{ value: { link: "https://example.test/one" } }, { value: { push: "two" } }]);
  });

  it("keeps a link that came to a tab still waiting, when that tab is ended", async () => {
    const name = appName();
    const first = tab(name, nothing);
    await first.host.open();
    const second = tab(name, nothing);
    await second.host.open();
    second.host.device({ change: "link", value: "https://example.test/later" });
    await second.host.dispose();
    await expect.poll(() => first.got.at(-1)).toMatchObject({ type: "errand", value: { link: "https://example.test/later" } });
  });

  it("shows what comes of a call the page makes while it is shown something after the rest", async () => {
    const back: unknown[] = [];
    let closing: Promise<void> | undefined;
    const { host } = tab(appName(), () => ({ v: 3 as const, say: "hello", canBack: true }), false, {
      present: (effect) => {
        if (effect.type === "back-goes-to") back.push(effect.to);
        if (effect.type === "say") closing ??= host.close();
      },
    });
    await host.open();
    await expect.poll(() => closing !== undefined).toBe(true);
    await closing;
    expect(back).toEqual(["brain", "platform"]);
  });

  it("leaves the store alone once it has let go of the lock, when it is ended as the lock comes", async () => {
    const name = appName();
    const first = tab(name, nothing);
    await first.host.open();
    const keeping = vi.spyOn(BrowserStore.prototype, "append").mockRejectedValue(new DOMException("full", "QuotaExceededError"));
    const second = tab(name, nothing);
    await second.host.open({ link: "https://example.test/e" });
    await expect.poll(second.reports).toHaveLength(1);
    const keep: (() => void)[] = [];
    keeping.mockImplementation(() => new Promise((resolve) => { keep.push(resolve); }));
    await first.host.close();
    await expect.poll(() => keep).toHaveLength(1);
    const read = vi.spyOn(BrowserStore.prototype, "read");
    const ending = second.host.dispose();
    await expect.poll(() => locksOf(name)).toEqual([0, 0]);
    keep[0]!();
    await ending;
    expect(read).not.toHaveBeenCalled();
  });

  it("goes to the tab with the last tap, even if it hears of the earlier tap afterwards", async () => {
    const name = appName();
    let letGo!: (reply: NormalReply) => void;
    const lettingGo = new Promise<NormalReply>((resolve) => { letGo = resolve; });
    const first = tab(name, (message) => message.type === "life" ? lettingGo : { v: 3 });
    await first.host.open();
    await expect.poll(() => first.got).toHaveLength(1);
    const early = tab(name, nothing);
    await early.host.open();
    const last = tab(name, nothing);
    await last.host.open();
    // Made after the tabs' own channels, so it hears a message after they do.
    const ear = new BroadcastChannel(`ouro-app:${name}`);
    const heard: unknown[] = [];
    ear.onmessage = (event) => { heard.push(event.data); };
    const post = BroadcastChannel.prototype.postMessage;
    let sendEarly!: () => void;
    vi.spyOn(BroadcastChannel.prototype, "postMessage").mockImplementationOnce(function (this: BroadcastChannel, data: unknown) {
      sendEarly = () => post.call(this, data);
    });
    early.host.carryOn();
    const tapped = Date.now();
    while (Date.now() === tapped);
    last.host.carryOn();
    await expect.poll(() => heard).toHaveLength(1);
    sendEarly();
    await expect.poll(() => heard).toHaveLength(2);
    ear.close();
    letGo({ v: 3 });
    await expect.poll(() => last.got.map((message) => message.type)).toContain("start");
    expect(early.got).toEqual([]);
  });

  it("carries on in the tab where somebody asked, ahead of one that waited longer", async () => {
    const name = appName();
    const saver: Brain = (message) => message.type === "life" && message.state === "background" ? save("s", 9) : { v: 3 };
    const first = tab(name, saver);
    await first.host.open();
    await expect.poll(() => first.got).toHaveLength(1);
    const waiting = tab(name, nothing);
    await waiting.host.open();
    const asked = tab(name, readBack);
    await asked.host.open();
    asked.host.carryOn();
    // The first tab's save landed before the asked one read it.
    await expect.poll(() => asked.got[1]).toMatchObject({ type: "answer", result: { ok: true, value: 9 } });
    await expect.poll(first.pages).toEqual(["store-in-use"]);
    expect(waiting.got).toEqual([]);
    // The first tab is in the back, so it asks for nothing until somebody returns to it, and then it waits its turn.
    expect(await locksOf(name)).toEqual([1, 1]);
    first.host.life("foreground");
    await expect.poll(() => locksOf(name)).toEqual([1, 2]);
    expect(asked.pages()).toEqual(["store-in-use"]);
  });

  it("carries on within its limit when the other tab's brain won't answer", async () => {
    const name = appName();
    const first = tab(name, (message) => message.type === "life" ? new Promise(() => {}) : { v: 3 });
    await first.host.open();
    await expect.poll(() => first.got).toHaveLength(1);
    const second = tab(name, nothing);
    await second.host.open();
    const clock = Date.now.bind(Date);
    second.host.carryOn();
    await expect.poll(() => first.got.at(-1)!.type).toBe("life");
    const from = performance.now();
    // Somebody sets the device's clock back by a minute, which must not add to the two seconds.
    vi.spyOn(Date, "now").mockImplementation(() => clock() - 60_000);
    // Input goes on in the tab that has to let go, and must not put it off either.
    const typing = setInterval(() => first.host.back(), 50);
    let took: number;
    try {
      await expect.poll(() => second.got.map((message) => message.type)).toContain("start");
      took = performance.now() - from;
    } finally {
      clearInterval(typing);
    }
    // Two seconds, and room for a busy machine; without the limit it would be ten, when the brain counts as stopped.
    expect(took).toBeLessThan(8_000);
    expect(first.pages()).toEqual(["store-in-use"]);
  });

  it("says the app is open in another tab when that tab took the lock while this one was in the back", async () => {
    const name = appName();
    const { host, pages } = tab(name, nothing);
    await host.open();
    host.life("background");
    await expect.poll(() => locksOf(name)).toEqual([0, 0]);
    void navigator.locks.request(`ouro-app:${name}`, () => new Promise<void>((resolve) => { holds.push(resolve); }));
    await expect.poll(() => locksOf(name)).toEqual([1, 0]);
    host.life("foreground");
    expect(pages()).toEqual([]);
    await expect.poll(pages).toEqual(["store-in-use"]);
  });

  it("lets go again in the back when another tab did the errand it asked for the lock for", async () => {
    const name = appName();
    const { host, pages, got } = tab(name, nothing);
    await host.open();
    host.life("background");
    await expect.poll(() => locksOf(name)).toEqual([0, 0]);
    let letGo!: () => void;
    const other = navigator.locks.request(`ouro-app:${name}`, () => new Promise<void>((resolve) => { letGo = resolve; }));
    await expect.poll(() => locksOf(name)).toEqual([1, 0]);
    const store = new BrowserStore(name);
    const tabs = new BroadcastChannel(`ouro-app:${name}`);
    try {
      await store.append({ id: "errand", value: { link: "https://example.test/a" } } as Parameters<typeof store.append>[0]);
      tabs.postMessage("inbox");
      await expect.poll(() => locksOf(name)).toEqual([1, 1]);
      await store.remove("errand");
    } finally {
      store.close();
      tabs.close();
      letGo();
      await other;
    }
    await expect.poll(() => locksOf(name)).toEqual([0, 0]);
    const before = got.length;
    host.life("foreground");
    await expect.poll(() => got.length).toBeGreaterThan(before);
    expect(pages()).toEqual([]);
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
    const { host, got } = tab(name, (message) => message.type === "life" ? new Promise(() => {}) : { v: 3 });
    await host.open();
    await expect.poll(() => got).toHaveLength(1);
    host.life("background");
    host.device({ change: "link", value: "https://example.test/e" });
    host.timeUp();
    await expect.poll(() => locksOf(name)).toEqual([0, 0]);
    // The system may end the page now, so the link it held is in the inbox.
    const next = tab(name, nothing);
    await next.host.open();
    await expect.poll(() => next.got.map((message) => message.type)).toEqual(["start", "errand"]);
    expect(next.got[1]).toMatchObject({ value: { link: "https://example.test/e" } });
  });
});

describe("a browser app host, in detail", () => {
  const button = { id: "root", component: "Stack", props: {}, children: [{ id: "add", component: "Screen.Button", props: { label: "Add" }, children: [] }] };
  const types = (got: Message[]) => got.map((message) => message.type);
  /** An app that has answered its start, with both of its clocks stopped: `now` is the device's and `ran` the running time. */
  async function started() {
    const clocks = timers();
    const app = tab(appName(), nothing);
    await app.host.open();
    await expect.poll(() => app.got).toHaveLength(1);
    await expect.poll(() => clocks.waiting().map((delay) => delay > 50_000)).toEqual([true]);
    const time = { now: Date.now(), ran: Math.ceil(performance.now()) };
    vi.spyOn(Date, "now").mockImplementation(() => time.now);
    vi.spyOn(performance, "now").mockImplementation(() => time.ran);
    return { app, time, ...clocks };
  }

  it("gives the brain a press with the button's name, and back", async () => {
    const { host, got, reports } = tab(appName(), (message) => message.type === "start" ? { v: 3, tree: button, canBack: true } as NormalReply : { v: 3 });
    await host.open();
    await expect.poll(() => got).toHaveLength(1);
    await expect.poll(() => host["model"].tree).not.toBeNull();
    host.event({ id: "add", event: "press" }, button);
    host.back();
    await expect.poll(() => got.slice(1)).toMatchObject([{ v: 3, type: "event", id: "add", event: "press" }, { v: 3, type: "device", change: "back" }]);
    expect(reports()).toEqual([]);
  });

  it("shows and does nothing more once it has ended", async () => {
    const name = appName();
    const made = vi.fn();
    const { host, shown } = tab(name, () => { made(); return brainInPage(nothing); }, true);
    await host.open();
    await expect.poll(() => made.mock.calls).toHaveLength(1);
    await host.dispose();
    const before = [...shown];
    expect(before.every((effect) => typeof effect.type === "string")).toBe(true);
    host.life("background");
    host.device({ change: "network", value: "offline" });
    host.event({ id: "gone", event: "press" }, button);
    await new Promise((resolve) => setTimeout(resolve));
    expect(shown).toEqual(before);
    expect(made).toHaveBeenCalledOnce();
  });

  it("ends its brain and its channel when it is ended without being told", async () => {
    const { make, ended } = countedWorker();
    const closed = vi.spyOn(BroadcastChannel.prototype, "close");
    const { host, words } = tab(appName(), make, true);
    await host.open();
    await expect.poll(words).toHaveLength(1);
    await host.dispose();
    expect(ended).toHaveLength(1);
    expect(closed).toHaveBeenCalledOnce();
  });

  it("ends at once when it is closed before it was opened", async () => {
    const { waiting } = timers();
    const { host } = tab(appName(), nothing);
    const closing = host.close();
    expect(waiting()).toEqual([]);
    await closing;
  });

  it("keeps no link when it was opened without one and ended while it opens", async () => {
    const name = appName();
    const append = vi.spyOn(BrowserStore.prototype, "append");
    const { host } = tab(name, nothing);
    const opening = host.open();
    await host.dispose();
    await opening;
    expect(append).not.toHaveBeenCalled();
  });

  it("reports an action that broke, and goes on", async () => {
    const { host, got, reports } = tab(appName(), (message) => message.type === "start"
      ? { v: 3, jobs: [{ id: "odd", kind: "action", input: { name: "odd", input: null } }] } : { v: 3 },
      false, { actions: { odd: () => { throw new Error("no luck"); } } });
    await host.open();
    await expect.poll(() => got[1]).toMatchObject({ type: "answer", result: { ok: false } });
    expect(reports()).toEqual(["job odd (action): Error: no luck"]);
  });

  it("ends without a finish job whose time runs out after the end", async () => {
    const began = vi.fn();
    const { host } = tab(appName(), (message) => message.type === "start"
      ? { v: 3, jobs: [{ id: "long", kind: "action", finish: true, input: { name: "long", input: null } }] } as NormalReply : { v: 3 },
      false, { actions: { long: () => { began(); return new Promise(() => {}); } }, timeLimits: { action: 500 } });
    await host.open();
    await expect.poll(() => began.mock.calls).toHaveLength(1);
    let over = false;
    void host.dispose().then(() => { over = true; });
    // short poll: the job's limit is half a second, and an end that waits for the job would never come.
    await expect.poll(() => over, { timeout: 5_000 }).toBe(true);
  });

  it("hears nothing from a brain it has replaced, or after the end", async () => {
    const name = appName();
    const made: { emit: (event: Event) => void; sent: string[] }[] = [];
    const { host, words, reports } = tab(name, () => {
      const listeners: [string, (event: Event) => void][] = [];
      const sent: string[] = [];
      made.push({ sent, emit: (event) => { listeners.filter(([type]) => type === event.type).forEach(([, listener]) => listener(event)); } });
      return {
        addEventListener: (type: string, listener: (event: Event) => void) => { listeners.push([type, listener]); },
        postMessage: (packet: { json: string }) => { sent.push((JSON.parse(packet.json) as { type: string }).type); },
        terminate: () => {},
      } as unknown as ReturnType<BrowserAppHostOptions["brain"]>;
    }, true);
    const reply = (say: string) => new MessageEvent("message", { data: { json: JSON.stringify({ v: 3, say }), bytes: [] } });
    await host.open();
    await expect.poll(() => made.map(({ sent }) => sent)).toEqual([["start"]]);
    made[0]!.emit(new Event("messageerror"));
    await expect.poll(() => made.map(({ sent }) => sent)).toEqual([["start"], ["start"]]);
    made[1]!.emit(reply("new"));
    // While the next message still waits for the store, a late reply would be reported as one too many.
    const inbox = holdStore("inbox");
    otherTab(name).post("inbox");
    await expect.poll(() => inbox.wait).toHaveLength(1);
    host.device({ change: "network", value: "offline" });
    const late = () => [reply("late"), new Event("error")];
    for (const event of late()) made[0]!.emit(event);
    inbox.goOn();
    await host.dispose();
    for (const event of late()) made[1]!.emit(event);
    expect(words()).toEqual(["new"]);
    expect(reports()).toEqual(["the brain stopped: messageerror"]);
    expect(made).toHaveLength(2);
  });

  it("starts another brain when one doesn't take a message, and says why", async () => {
    let made = 0;
    const { host, got, reports } = tab(appName(), () => {
      const port = brainInPage((message) => { got.push(message); return { v: 3 }; });
      return ++made > 1 ? port : { ...port, postMessage: () => { throw new Error("full"); } };
    }, true);
    await host.open();
    // short poll: a host that doesn't notice would wait ten seconds for an answer.
    await expect.poll(() => types(got), { timeout: 5_000 }).toEqual(["start"]);
    expect(reports()).toEqual(["the brain didn't take a message: Error: full"]);
  });

  it("arranges nothing but the minute a start needs to prove good, when nothing is under way", async () => {
    const { waiting, delays } = timers();
    const { host, got } = tab(appName(), nothing);
    await host.open();
    await expect.poll(() => got).toHaveLength(1);
    await expect.poll(() => waiting().map((delay) => delay > 50_000 && delay <= 60_001)).toEqual([true]);
    expect(delays.filter((delay) => !(delay > 0))).toEqual([]);
  });

  it("arranges nothing more once a start has proved good", async () => {
    const { app, waiting, fire, time } = await started();
    time.now += 60_000;
    time.ran += 60_000;
    fire(waiting()[0]!);
    expect(app.host["model"].startedAt).toBeNull();
    expect(waiting()).toEqual([]);
  });

  it("arranges nothing for a start that was answered after the app let go of its lock", async () => {
    const { waiting } = timers();
    let answer!: (reply: NormalReply) => void;
    const { host } = tab(appName(), () => new Promise<NormalReply>((resolve) => { answer = resolve; }));
    await host.open();
    await expect.poll(() => answer).toBeDefined();
    host.life("background");
    host.timeUp();
    expect(host["model"].lock).toBe("released");
    expect(waiting().map(isCheck)).toEqual([true]);
    answer({ v: 3 });
    await expect.poll(() => host["model"].active).toBeNull();
    expect(host["model"].startedAt).not.toBeNull();
    expect(waiting()).toEqual([]);
  });

  it("only checks a brain that is still at its start, though a minute passed while the page slept", async () => {
    const { waiting } = timers();
    const { host, got } = tab(appName(), () => new Promise<NormalReply>(() => {}));
    await host.open();
    await expect.poll(() => got).toHaveLength(1);
    expect(waiting().map(isCheck)).toEqual([true]);
    const late = Date.now() + 61_000;
    vi.spyOn(Date, "now").mockReturnValue(late);
    host.back();
    expect(waiting().map(isCheck)).toEqual([true]);
  });

  it("keeps the clock it has until it would be more than a millisecond late", async () => {
    const { app, delays, time } = await started();
    const arranged = (later: number) => {
      delays.length = 0;
      time.now += later;
      app.host.back();
      return delays.length;
    };
    expect([arranged(10), arranged(0), arranged(1), arranged(1)]).toEqual([1, 0, 0, 1]);
  });

  it("wakes the brain when it asked, not when it next checks it", async () => {
    const { delays } = timers();
    const { host, got } = tab(appName(), (message) => message.type === "start" ? { v: 3, wakeAt: Number(message.now) + 300 } : { v: 3 });
    await host.open();
    await expect.poll(() => types(got)).toEqual(["start", "wake"]);
    expect(delays.some((delay) => delay < 900)).toBe(true);
  });

  it("starts to count a brain's time only when its message goes, and shows other things meanwhile", async () => {
    const name = appName();
    const { waiting } = timers();
    const { host, got, reports } = tab(name, (message) => message.type === "start" ? { v: 3 } : new Promise(() => {}));
    await host.open();
    await expect.poll(() => got).toHaveLength(1);
    await expect.poll(() => waiting().map((delay) => delay > 50_000)).toEqual([true]);
    const inbox = holdStore("inbox");
    otherTab(name).post("inbox");
    await expect.poll(() => inbox.wait).toHaveLength(1);
    host.device({ change: "network", value: "offline" });
    expect(waiting().every((delay) => delay > 50_000)).toBe(true);
    expect(got).toHaveLength(1);
    host.life("sideways" as "background");
    expect(reports()).toHaveLength(1);
    inbox.goOn();
    await expect.poll(() => got).toHaveLength(2);
    expect(waiting().map(isCheck)).toEqual([true]);
  });

  it("counts no time for a message that hasn't gone when its clock goes off", async () => {
    const name = appName();
    const { waiting, fire } = timers();
    const { host, got } = tab(name, (message) => message.type === "start" ? { v: 3, wakeAt: Number(message.now) + 30_000 } : new Promise(() => {}));
    await host.open();
    await expect.poll(() => waiting().map((delay) => delay > 20_000)).toEqual([true]);
    const inbox = holdStore("inbox");
    otherTab(name).post("inbox");
    await expect.poll(() => inbox.wait).toHaveLength(1);
    host.device({ change: "network", value: "offline" });
    fire(waiting()[0]!);
    expect(host["model"].active).toMatchObject({ type: "device" });
    expect(host["model"].activeMilliseconds).toBe(0);
    expect(waiting().map((delay) => delay > 20_000)).toEqual([true]);
    expect(types(got)).toEqual(["start"]);
  });

  it("counts the time a brain had, and not the time the page slept", async () => {
    const { waiting, fire } = timers();
    const { host, got } = tab(appName(), (message) => message.type === "start" ? { v: 3 } : new Promise(() => {}));
    await host.open();
    await expect.poll(() => got).toHaveLength(1);
    await expect.poll(() => waiting().map((delay) => delay > 50_000)).toEqual([true]);
    let time = Math.ceil(performance.now());
    vi.spyOn(performance, "now").mockImplementation(() => time);
    host.device({ change: "network", value: "offline" });
    expect(waiting()).toEqual([1_000]);
    time += 400;
    fire(1_000);
    expect(host["model"].activeMilliseconds).toBe(400);
    time += 60_000;
    fire(1_000);
    expect(host["model"].activeMilliseconds).toBe(2_400);
  });

  it("doesn't give an errand again that was done while it looked in the inbox", async () => {
    const name = appName();
    const store = new BrowserStore(name);
    await store.append({ id: "errand", value: { link: "https://example.test/once" } });
    store.close();
    let answer!: (reply: NormalReply) => void;
    const { host, got } = tab(name, (message) => message.type === "errand" ? new Promise<NormalReply>((resolve) => { answer = resolve; }) : { v: 3 });
    await host.open();
    await expect.poll(() => types(got)).toEqual(["start", "errand"]);
    let found!: () => void;
    const looking = vi.spyOn(BrowserStore.prototype, "inbox").mockImplementation(() => new Promise((resolve) => {
      found = () => resolve([{ id: "errand", value: { link: "https://example.test/once" } }]);
    }));
    otherTab(name).post("inbox");
    await expect.poll(() => looking.mock.calls).toHaveLength(1);
    answer({ v: 3, errandsDone: ["errand"] });
    await expect.poll(() => host["model"].inbox).toEqual([]);
    found();
    host.device({ change: "network", value: "offline" });
    await expect.poll(() => types(got)).toContain("device");
    host.device({ change: "network", value: "online" });
    await expect.poll(() => types(got).filter((type) => type === "device")).toHaveLength(2);
    expect(types(got).filter((type) => type === "errand")).toHaveLength(1);
    // One that came back here would be given to the next brain.
    expect(host["model"].inbox).toEqual([]);
  });

  /** An app that looks in its inbox, which has these errands, while its brain still works on the first. */
  async function looksWhileItWorks(ids: string[]) {
    const name = appName();
    const errands = ids.map((id) => ({ id, value: { link: `https://example.test/${id}` } }));
    const store = new BrowserStore(name);
    await store.append(errands[0]!);
    store.close();
    let answer!: (reply: NormalReply) => void;
    const app = tab(name, (message) => message.type === "errand" && message.id === ids[0]
      ? new Promise<NormalReply>((resolve) => { answer = resolve; }) : { v: 3 });
    await app.host.open();
    await expect.poll(() => types(app.got)).toEqual(["start", "errand"]);
    let found!: () => void;
    const looking = vi.spyOn(BrowserStore.prototype, "inbox").mockImplementation(() => new Promise((resolve) => { found = () => resolve(errands); }));
    otherTab(name).post("inbox");
    await expect.poll(() => looking.mock.calls).toHaveLength(1);
    answer({ v: 3, errandsDone: [ids[0]!] });
    await expect.poll(() => app.host["model"].inbox).toEqual([]);
    return { name, ...app, looking, found };
  }

  it("gives the next errand it found in the inbox while the one before it is being taken out", async () => {
    const { got, found } = await looksWhileItWorks(["one", "two"]);
    found();
    await expect.poll(() => got.flatMap((message) => message.type === "errand" ? message.id : [])).toEqual(["one", "two"]);
  });

  it("doesn't keep an errand again that was done just before it ended", async () => {
    const { name, host, looking, found } = await looksWhileItWorks(["one"]);
    const ending = host.dispose();
    found();
    await ending;
    looking.mockRestore();
    const store = new BrowserStore(name);
    expect(await store.inbox()).toEqual([]);
    store.close();
  });

  it("stops a finish job its brain cancelled just before it ended", async () => {
    const name = appName();
    const signals: AbortSignal[] = [];
    let answer!: (reply: NormalReply) => void;
    const job = { id: "long", kind: "action", finish: true, input: { name: "long", input: null } };
    const { host } = tab(name, (message) => {
      if (message.type === "start") return { v: 3, jobs: [job] } as NormalReply;
      return new Promise<NormalReply>((resolve) => { answer = resolve; });
    }, false, { actions: { long: (_, signal) => new Promise(() => { signals.push(signal); }) } });
    await host.open();
    await expect.poll(() => signals).toHaveLength(1);
    host.device({ change: "network", value: "offline" });
    await expect.poll(() => answer).toBeDefined();
    const looking = holdStore("inbox");
    otherTab(name).post("inbox");
    await expect.poll(() => looking.wait).toHaveLength(1);
    answer({ v: 3, cancel: ["long"] });
    await expect.poll(() => host["queue"].map((work) => work.type)).toContain("cancel-job");
    expect(signals[0]!.aborted).toBe(false);
    void host.dispose();
    expect(signals[0]!.aborted).toBe(true);
  });

  it("starts though another tab put something in the inbox while it was reading the store", async () => {
    const name = appName();
    const first = tab(name, nothing);
    await first.host.open();
    const { host, got } = tab(name, nothing);
    await host.open();
    const read = holdStore("read");
    await first.host.close();
    await expect.poll(() => read.wait).toHaveLength(1);
    otherTab(name).post("inbox");
    await allHeard(name);
    expect(host["queue"]).not.toHaveLength(0);
    read.goOn();
    await expect.poll(() => got).toMatchObject([{ type: "start" }]);
  });

  it("lets another tab in when its time is up by the running time, in the back and with the device's clock stopped", async () => {
    const name = appName();
    vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    const { waiting, fire } = timers();
    const { host, got } = tab(name, (message) => message.type === "start" ? { v: 3 } : new Promise(() => {}));
    await host.open();
    await expect.poll(() => got).toHaveLength(1);
    await expect.poll(() => waiting().map((delay) => delay > 50_000)).toEqual([true]);
    let time = Math.ceil(performance.now());
    vi.spyOn(performance, "now").mockImplementation(() => time);
    vi.spyOn(Date, "now").mockReturnValue(Date.now());
    host.device({ change: "network", value: "offline" });
    time += 400;
    otherTab(name).post({ at: Date.now(), by: "z" });
    await allHeard(name);
    time += 600;
    fire(1_000);
    expect(host["model"].lock).toBe("held");
    time += 400;
    fire(400);
    expect(host["model"].lock).toBe("released");
  });

  it("gives its lock only to a tab that asks for it in the right words", async () => {
    const name = appName();
    const { host, got, pages } = tab(name, nothing);
    await host.open();
    await expect.poll(() => got).toHaveLength(1);
    const other = otherTab(name);
    for (const data of [null, "hello", { at: "soon", by: "x" }, { at: 1 }]) other.post(data);
    await allHeard(name);
    host.device({ change: "network", value: "offline" });
    await expect.poll(() => types(got)).toEqual(["start", "device"]);
    expect(pages()).toEqual([]);
  });

  it.each([
    ["stands against an earlier tap", -1, "z", false],
    ["gives way to a later tap", 1, "0", true],
    ["stands against a tap at the same time in a tab before it", 0, "0", false],
    ["gives way to a tap at the same time in a tab after it", 0, "z", true],
  ])("%s", async (_, later, by, givesWay) => {
    const name = appName();
    const first = tab(name, (message) => message.type === "start" ? { v: 3 } : new Promise(() => {}));
    await first.host.open();
    const { host } = tab(name, nothing);
    await host.open();
    const other = otherTab(name);
    const from = Date.now();
    host.carryOn();
    await expect.poll(() => other.heard).toHaveLength(1);
    const { at } = other.heard[0] as { at: number };
    expect(at).toBeGreaterThanOrEqual(from);
    const asking = vi.spyOn(navigator.locks, "request");
    host.device({ change: "network", value: "offline" });
    other.post({ at: at + later, by });
    await allHeard(name);
    // One that gives way goes to the end of the line for the lock.
    expect(asking.mock.calls).toHaveLength(givesWay ? 1 : 0);
  });

  it("doesn't ask for the lock when a later tap came before it could", async () => {
    const name = appName();
    void navigator.locks.request(`ouro-app:${name}`, () => new Promise<void>((resolve) => { holds.push(resolve); }));
    await expect.poll(() => locksOf(name)).toEqual([1, 0]);
    const { host } = tab(name, nothing);
    const append = holdStore("append");
    await host.open({ link: "https://example.test/slow" });
    await expect.poll(() => append.wait).toHaveLength(1);
    const other = otherTab(name);
    host.carryOn();
    other.post({ at: Date.now() + 60_000, by: "z" });
    await allHeard(name);
    append.goOn();
    await expect.poll(() => host["working"]).toBe(false);
    await allHeard(name);
    expect(other.heard.filter((data) => data !== "heard")).toEqual(["inbox"]);
  });

  it("asks after every tap it has heard of, though this device's clock is behind", async () => {
    const name = appName();
    const first = tab(name, (message) => message.type === "start" ? { v: 3 } : new Promise(() => {}));
    await first.host.open();
    await expect.poll(() => first.got).toHaveLength(1);
    const { host } = tab(name, nothing);
    await host.open();
    const other = otherTab(name);
    const at = Date.now() + 60_000;
    other.post({ at, by: "0" });
    await allHeard(name);
    other.heard.length = 0;
    host.carryOn();
    await expect.poll(() => other.heard).toMatchObject([{ at: at + 1 }]);
  });

  it("lets another tab in within its limit when only a save keeps it", async () => {
    const name = appName();
    const first = tab(name, (message) => message.type === "start" ? save("hangs", 9) : { v: 3 });
    const hung = vi.spyOn(BrowserStore.prototype, "perform").mockImplementation(() => new Promise(() => {}));
    await first.host.open();
    await expect.poll(() => hung.mock.calls).toHaveLength(1);
    const second = tab(name, nothing);
    await second.host.open();
    second.host.carryOn();
    // short poll: the limit is two seconds, and without it the save would be waited for until its own.
    await expect.poll(() => second.got.length, { timeout: 6_000 }).toBeGreaterThan(0);
  });

  it.each([["in front", false, 2_000], ["in the back", true, 1_000]])("gives a save that still runs after the end its time in a tab %s, and leaves no timer behind", async (_, hidden, limit) => {
    const name = appName();
    vi.spyOn(document, "hidden", "get").mockReturnValue(hidden);
    const { waiting, delays } = timers();
    const { host } = tab(name, (message) => message.type === "start" ? save("slow", 9) : { v: 3 });
    const perform = holdStore("perform");
    await host.open();
    await expect.poll(() => perform.wait).toHaveLength(1);
    const ending = host.dispose();
    delays.length = 0;
    const other = otherTab(name);
    other.post({ at: Date.now(), by: "a" });
    other.post({ at: Date.now(), by: "b" });
    await allHeard(name);
    expect(delays).toHaveLength(2);
    expect(delays[0]).toBeGreaterThan(limit - 100);
    expect(delays[0]).toBeLessThanOrEqual(limit);
    expect((perform.spy.mock.calls[0] as unknown as [unknown, AbortSignal])[1].aborted).toBe(false);
    perform.goOn();
    await ending;
    expect(waiting()).toEqual([]);
    const next = tab(name, readBack);
    await next.host.open();
    await expect.poll(() => next.got[1]).toMatchObject({ result: { ok: true, value: 9 } });
  });

  it("leaves no timer behind when it is ended while its brain works", async () => {
    const { waiting } = timers();
    const { host, got } = tab(appName(), () => new Promise<NormalReply>(() => {}));
    await host.open();
    await expect.poll(() => got).toHaveLength(1);
    expect(waiting()).not.toEqual([]);
    await host.dispose();
    expect(waiting()).toEqual([]);
  });

  it("tries a link again that the inbox refused, and leaves no timer behind", async () => {
    const name = appName();
    const first = tab(name, nothing);
    await first.host.open();
    await expect.poll(() => first.got).toHaveLength(1);
    const refusing = vi.spyOn(BrowserStore.prototype, "append").mockRejectedValue(new DOMException("full", "QuotaExceededError"));
    const second = tab(name, nothing);
    const { waiting, fire } = timers();
    await second.host.open({ link: "https://example.test/again" });
    await expect.poll(waiting).toContain(5_000);
    fire(5_000);
    await expect.poll(() => refusing.mock.calls).toHaveLength(2);
    await expect.poll(waiting).toContain(5_000);
    refusing.mockRestore();
    fire(5_000);
    await expect.poll(() => first.got.at(-1)).toMatchObject({ type: "errand", value: { link: "https://example.test/again" } });
    vi.spyOn(BrowserStore.prototype, "append").mockRejectedValue(new DOMException("full", "QuotaExceededError"));
    const third = tab(name, nothing);
    await third.host.open({ link: "https://example.test/never" });
    await expect.poll(waiting).toContain(5_000);
    await third.host.dispose();
    expect(waiting()).not.toContain(5_000);
  });

  it("keeps two links that came while the inbox was slow, each once, when it is ended", async () => {
    const name = appName();
    const first = tab(name, nothing);
    await first.host.open();
    const second = tab(name, nothing);
    const append = holdStore("append");
    await second.host.open({ link: "https://example.test/1" });
    second.host.device({ change: "link", value: "https://example.test/2" });
    await expect.poll(() => append.wait).toHaveLength(1);
    const ending = second.host.close();
    const kept = vi.fn();
    append.spy.mockImplementation(async (entry: unknown) => { kept((entry as { value: unknown }).value); });
    append.wait[0]!.go();
    await ending;
    expect(append.spy.mock.calls.map(([entry]) => (entry as { value: { link: string } }).value.link)).toEqual(["https://example.test/1", "https://example.test/2"]);
    expect(kept).toHaveBeenCalledExactlyOnceWith({ link: "https://example.test/2" });
  });

  it("says once that a link couldn't be kept when it is ended meanwhile", async () => {
    const name = appName();
    await tab(name, nothing).host.open();
    const second = tab(name, nothing);
    const append = holdStore("append");
    await second.host.open({ link: "https://example.test/lost" });
    await expect.poll(() => append.wait).toHaveLength(1);
    const ending = second.host.dispose();
    append.spy.mockRejectedValue(new DOMException("full", "QuotaExceededError"));
    append.wait[0]!.fail(new DOMException("full", "QuotaExceededError"));
    await ending;
    expect(second.reports()).toEqual(["what the app was opened for couldn't be kept: QuotaExceededError: full"]);
  });

  it("shows its own page when the browser refuses it the lock", async () => {
    const name = appName();
    await tab(name, nothing).host.open();
    const { host, pages, reports } = tab(name, nothing);
    const request = navigator.locks.request.bind(navigator.locks) as (...args: unknown[]) => Promise<unknown>;
    vi.spyOn(navigator.locks, "request").mockImplementation(((...args: unknown[]) => (args[1] as LockOptions).ifAvailable
      ? request(...args) : Promise.reject(new DOMException("no", "SecurityError"))) as typeof navigator.locks.request);
    await host.open();
    await expect.poll(pages).toEqual(["store-in-use", "brain-stopped"]);
    expect(reports()).toEqual(["SecurityError: no"]);
  });

  it("has one timer to say the app is open in another tab, however often it asks for the lock again", async () => {
    const name = appName();
    const first = tab(name, (message) => message.type === "start" ? { v: 3 } : new Promise(() => {}));
    await first.host.open();
    await expect.poll(() => first.got).toHaveLength(1);
    const { host } = tab(name, nothing);
    const { waiting } = timers();
    await host.open();
    const asking = vi.spyOn(navigator.locks, "request");
    otherTab(name).post({ at: Date.now(), by: "a" });
    await allHeard(name);
    await expect.poll(() => asking.mock.calls).toHaveLength(1);
    await first.host.dispose();
    await host.dispose();
    expect(waiting()).toEqual([]);
  });

  it("shows what comes after it let go of the lock once the lock is free", async () => {
    const name = appName();
    const first = tab(name, (message) => message.type === "device" ? new Promise(() => {}) : { v: 3 });
    await first.host.open();
    await expect.poll(() => first.got).toHaveLength(1);
    first.host.device({ change: "link", value: "https://example.test/busy" });
    await expect.poll(() => first.got).toHaveLength(2);
    const second = tab(name, nothing);
    await second.host.open();
    const append = holdStore("append");
    second.host.carryOn();
    await expect.poll(() => append.wait).toHaveLength(1);
    first.host.life("sideways" as "background");
    expect(first.reports()).toEqual([]);
    append.goOn();
    await expect.poll(() => first.shown.slice(-3).map((effect) => effect.type)).toEqual(["fallback", "offer-takeover", "report"]);
  });

  it("gives its lock to a tab whose clock is behind, once it has it", async () => {
    const name = appName();
    await tab(name, nothing).host.open();
    const { host, got } = tab(name, (message) => message.type === "start" ? { v: 3 } : new Promise(() => {}));
    await host.open();
    host.carryOn();
    await expect.poll(() => got).toHaveLength(1);
    // The brain stays busy with the first, so the second changes nothing yet.
    host.device({ change: "network", value: "offline" });
    await expect.poll(() => got).toHaveLength(2);
    host.device({ change: "network", value: "online" });
    otherTab(name).post({ at: 1, by: "0" });
    await allHeard(name);
    expect(host["model"].takeoverAskedAt).not.toBeNull();
  });

  it("ends a close that waits for the brain when it is ended meanwhile", async () => {
    const { waiting } = timers();
    const { host, got } = tab(appName(), (message) => message.type === "start" ? { v: 3 } : new Promise(() => {}));
    await host.open();
    await expect.poll(() => got).toHaveLength(1);
    void host.close();
    expect(waiting()).toContain(10_000);
    await host.dispose();
    await new Promise((resolve) => setTimeout(resolve));
    expect(waiting()).toEqual([]);
  });

  it("shows nothing more to a page that ends it while it is shown something", async () => {
    const shown: string[] = [];
    const { host } = tab(appName(), () => ({ v: 3 as const, tree: button, say: "hello", canBack: true }) as NormalReply, false, {
      present: (effect) => { shown.push(effect.type); void host.dispose(); },
    });
    await host.open();
    await expect.poll(() => shown).not.toHaveLength(0);
    await host.dispose();
    expect(shown).toHaveLength(1);
  });

  it("shows no page of its own when a link can't be kept as the lock comes, after the end", async () => {
    const name = appName();
    const first = tab(name, nothing);
    await first.host.open();
    const refusing = vi.spyOn(BrowserStore.prototype, "append").mockRejectedValue(new DOMException("full", "QuotaExceededError"));
    const second = tab(name, nothing);
    await second.host.open({ link: "https://example.test/late" });
    await expect.poll(second.reports).toHaveLength(1);
    refusing.mockRestore();
    const append = holdStore("append");
    await first.host.close();
    await expect.poll(() => append.wait).toHaveLength(1);
    const ending = second.host.dispose();
    append.spy.mockRejectedValue(new DOMException("full", "QuotaExceededError"));
    append.wait[0]!.fail(new DOMException("full", "QuotaExceededError"));
    await ending;
    expect(second.pages()).toEqual(["store-in-use"]);
  });

  it("has only the timer that says the app is open in another tab while it waits, and none once the lock came", async () => {
    const name = appName();
    const first = tab(name, nothing);
    await first.host.open();
    await expect.poll(() => first.got).toHaveLength(1);
    const { host } = tab(name, nothing);
    const { waiting } = timers();
    await host.open();
    expect(waiting()).toEqual([1_000]);
    const read = holdStore("read");
    await first.host.dispose();
    await expect.poll(() => read.wait).toHaveLength(1);
    expect(waiting()).toEqual([]);
  });

  it("lets a tab go first that asked while this one was reading the store", async () => {
    const name = appName();
    const first = tab(name, nothing);
    await first.host.open();
    const { host, got } = tab(name, nothing);
    await host.open();
    const read = holdStore("read");
    await first.host.close();
    await expect.poll(() => read.wait).toHaveLength(1);
    let letGo: (() => void) | undefined;
    const asked = navigator.locks.request(`ouro-app:${name}`, () => new Promise<void>((resolve) => { letGo = resolve; }));
    await expect.poll(() => locksOf(name)).toEqual([1, 1]);
    otherTab(name).post({ at: Date.now(), by: "z" });
    await allHeard(name);
    read.goOn();
    await expect.poll(() => letGo).toBeDefined();
    expect(host["model"].lock).toBe("waiting");
    expect(got).toEqual([]);
    letGo!();
    await asked;
    await expect.poll(() => types(got)).toEqual(["start"]);
  });

  it("saves how often an errand was tried", async () => {
    const name = appName();
    const store = new BrowserStore(name);
    try {
      await store.append({ id: "errand", value: { link: "https://example.test/breaks" } });
      const { host } = tab(name, (message) => { if (message.type === "errand") throw new Error("the brain broke"); return { v: 3 }; });
      await host.open();
      await expect.poll(() => store.inbox()).toMatchObject([{ id: "errand", tries: 1 }]);
    } finally {
      store.close();
    }
  });

  it("has one timer to try refused links again, and tells the other tabs only once they are kept", async () => {
    const name = appName();
    const { waiting, fire } = timers();
    const { host, pages, reports } = tab(name, () => ({ v: APP_HOST_VERSION + 1 }) as never);
    await host.open();
    await expect.poll(pages).toEqual(["version"]);
    const other = otherTab(name);
    const refusing = vi.spyOn(BrowserStore.prototype, "append").mockRejectedValue(new DOMException("full", "QuotaExceededError"));
    host.device({ change: "link", value: "https://example.test/1" });
    host.device({ change: "link", value: "https://example.test/2" });
    await expect.poll(() => reports().filter((reason) => reason.startsWith("inbox"))).toHaveLength(2);
    expect(waiting().filter((delay) => delay === 5_000)).toHaveLength(1);
    await allHeard(name);
    expect(other.heard).not.toContain("inbox");
    refusing.mockRestore();
    fire(5_000);
    await expect.poll(() => other.heard).toContain("inbox");
    const store = new BrowserStore(name);
    expect((await store.inbox()).map((entry) => entry.value)).toEqual([{ link: "https://example.test/1" }, { link: "https://example.test/2" }]);
    store.close();
  });

  it("sets its clock for when the brain asked to be woken", async () => {
    const { waiting } = timers();
    const { host } = tab(appName(), (message) => ({ v: 3, wakeAt: Number(message.now) + 30_000 }));
    await host.open();
    await expect.poll(() => waiting().map((delay) => delay > 20_000 && delay <= 30_001)).toEqual([true]);
  });
});

describe("a browser app host and the system's pages", () => {
  const shares: Brain = (message) => message.type === "device"
    ? { v: 3, jobs: [{ id: "share", kind: "share", input: { text: "Join me" } }], ...(message.change === "network" ? { cancel: ["share"] } : {}) } : { v: 3 };
  const answers = (got: Message[]) => got.flatMap((message) => message.type === "answer" ? [message.result] : []);

  it("opens a share as soon as its brain asks, though the inbox is slow", async () => {
    const share = giveShare(() => Promise.resolve());
    const name = appName();
    let reply = () => {};
    const { host, got } = tab(name, (message) => message.type === "device"
      ? new Promise((resolve) => { reply = () => { resolve(shares(message)); }; }) : { v: 3 });
    await host.open();
    host.device({ change: "textSize", value: 2 });
    await expect.poll(() => got).toHaveLength(2);
    const { wait, goOn } = holdStore("inbox");
    otherTab(name).post("inbox");
    await expect.poll(() => wait).toHaveLength(1);
    reply();
    await expect.poll(() => share.mock.calls.length).toBe(1);
    expect(answers(got), "its answer waits its turn").toEqual([]);
    goOn();
    await expect.poll(() => answers(got)).toEqual([{ ok: true, value: "unknown" }]);
  });

  it("never opens a share its brain took back in the same breath", async () => {
    const share = giveShare(() => Promise.resolve());
    const { host, got } = tab(appName(), shares);
    await host.open();
    host.device({ change: "network", value: "offline" });
    await expect.poll(() => answers(got)).toEqual([{ ok: false, error: "cancelled" }]);
    expect(share).not.toHaveBeenCalled();
  });

  it("opens a share while its brain takes another job back and moves to a button with the share's name", async () => {
    const share = giveShare(() => Promise.resolve());
    const tree = { id: "root", component: "Stack", props: {}, children: [{ id: "share", component: "Screen.Button", props: { label: "Share" }, children: [] }] };
    const { host, got, shown } = tab(appName(), (message) => (message.type === "start"
      ? { v: 3, tree, jobs: [{ id: "long", kind: "action", input: { name: "long", input: null } }] }
      : message.type === "device" ? { ...shares(message), focus: "share", cancel: ["long"] } : { v: 3 }) as NormalReply,
    false, { actions: { long: () => new Promise(() => {}) } });
    await host.open();
    host.device({ change: "textSize", value: 2 });
    await expect.poll(() => answers(got)).toEqual([{ ok: false, error: "cancelled" }, { ok: true, value: "unknown" }]);
    expect(shown).toContainEqual({ type: "focus", id: "share" });
    expect(share).toHaveBeenCalledTimes(1);
  });
});

describe("what a browser app host reads itself", () => {
  const changes = (got: Message[]) => got.flatMap((message) => message.type === "device" ? [[message.change, message.change === "back" ? null : message.value]] : []);
  const fold = (kind: string) => window.dispatchEvent(new CustomEvent(FOLD_INPUT_EVENT, { detail: { hinge: { kind }, regions: [] } }));
  const started = async (got: Message[]) => {
    await expect.poll(() => got.length).toBeGreaterThan(0);
    return (got[0] as Extract<Message, { type: "start" }>).device;
  };
  const moveTo = (timeZone: string) => {
    const real = Intl.DateTimeFormat.prototype.resolvedOptions;
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockImplementation(function (this: Intl.DateTimeFormat) { return { ...real.call(this), timeZone }; });
  };

  it("starts a brain shut when the app said so before, and tells it of each change once", async () => {
    const { host, got } = tab(appName(), nothing);
    fold("closed");
    await host.open();
    expect(await started(got)).toMatchObject({ foldedShut: true });
    fold("closed");
    fold("fullyOpen");
    fold("fullyOpen");
    fold("none");
    fold("closed");
    host.back();
    host.device({ change: "network", value: "offline" });
    await expect.poll(() => changes(got)).toEqual([["foldedShut", false], ["foldedShut", true], ["network", "offline"]]);
  });

  it("tells of a new time zone ahead of what came after it", async () => {
    const { host, got } = tab(appName(), nothing);
    await host.open();
    await started(got);
    moveTo("Asia/Tokyo");
    host.device({ change: "network", value: "offline" });
    host.device({ change: "network", value: "online" });
    await expect.poll(() => changes(got)).toEqual([
      ["timeZone", expect.objectContaining({ name: "Asia/Tokyo", offsetSeconds: 32_400, transitions: [] })], ["network", "offline"], ["network", "online"],
    ]);
  });

  it("tells of a new time zone before it says another tab took over", async () => {
    const name = appName();
    const { host, got } = tab(name, nothing);
    await host.open();
    await started(got);
    moveTo("Asia/Tokyo");
    otherTab(name).post({ at: Date.now(), by: "other" });
    await expect.poll(() => got.slice(1)).toMatchObject([{ type: "device", change: "timeZone" }, { type: "life", state: "background" }]);
  });

  it("starts a new brain in the time zone it moved to as the last one broke", async () => {
    const { host, got } = tab(appName(), (message) => {
      if (message.type !== "device" || message.change !== "language") return { v: 3 };
      moveTo("Asia/Tokyo");
      throw new Error("the brain broke");
    });
    await host.open();
    await started(got);
    host.device({ change: "language", value: "de" });
    await expect.poll(() => got.slice(1)).toMatchObject([{ type: "device", change: "language" }, { type: "start", device: { timeZone: { name: "Asia/Tokyo" } } }]);
    host.device({ change: "network", value: "offline" });
    await expect.poll(() => changes(got)).toEqual([["language", "de"], ["network", "offline"]]);
  });

  it("tells a new brain once of a time zone that changed while it waited for a save", async () => {
    const { wait, goOn } = holdStore("perform");
    const { host, got, reports } = tab(appName(), (message) => {
      if (message.type === "start" && got.length === 1) return save("slow", 1);
      if (message.type === "device" && message.change === "language") throw new Error("the brain broke");
      return { v: 3 };
    });
    await host.open();
    await expect.poll(() => wait).toHaveLength(1);
    host.device({ change: "language", value: "de" });
    await expect.poll(reports).toHaveLength(1);
    moveTo("Asia/Tokyo");
    window.dispatchEvent(new Event("focus"));
    goOn();
    await expect.poll(() => got.filter((message) => message.type === "start")).toHaveLength(2);
    host.device({ change: "network", value: "offline" });
    await expect.poll(() => changes(got)).toEqual([["language", "de"], ["timeZone", expect.objectContaining({ name: "Asia/Tokyo" })], ["network", "offline"]]);
  });

  it("tells a new brain everything at its start, and nothing twice", async () => {
    let broken = false;
    const { host, got } = tab(appName(), (message) => {
      if (message.type === "device" && message.change === "language" && !broken) { broken = true; throw new Error("the brain broke"); }
      return { v: 3 };
    });
    await host.open();
    await started(got);
    host.device({ change: "language", value: "de" });
    await expect.poll(() => got.filter((message) => message.type === "start")).toHaveLength(2);
    window.dispatchEvent(new Event("focus"));
    host.device({ change: "network", value: "offline" });
    await expect.poll(() => changes(got)).toEqual([["language", "de"], ["network", "offline"]]);
  });

  it("hears of nothing after the end", async () => {
    const listen = vi.spyOn(window, "addEventListener");
    const { host, got } = tab(appName(), nothing);
    const signals = listen.mock.calls.flatMap(([type, , options]) => type === FOLD_INPUT_EVENT ? [(options as AddEventListenerOptions).signal!] : []);
    await host.open();
    await started(got);
    expect(signals.map((signal) => signal.aborted)).toEqual([false]);
    await host.dispose();
    expect(signals.map((signal) => signal.aborted), "nothing of the page keeps hold of it").toEqual([true]);
    const format = vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions");
    fold("closed");
    window.dispatchEvent(new Event("focus"));
    expect(format).not.toHaveBeenCalled();
    expect(changes(got)).toEqual([]);
  });
});
