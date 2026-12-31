import { afterEach, describe, expect, it, vi } from "vitest";
import type { ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";
import type { DeviceState, Message, NormalReply } from "@/registry/ouro/lib/ouro/app-host-core";
import { BrowserStore, holdStoreLock } from "./app-host-browser";
import { BrowserAppHost, type AppHostBrain, type AppHostScreenEffect } from "./app-host-runtime";

type Options = ConstructorParameters<typeof BrowserAppHost>[0];
type Says = Omit<NormalReply, "v">;
const cleanups: (() => unknown)[] = [];
const device = (): DeviceState => ({ timeZone: "UTC", language: "en", network: "online", textSize: 1, reducedMotion: false });
const screen = (label: string): ComposedNode => ({
  id: "root", component: "Stack", props: {}, children: [{ id: "add", component: "Screen.Button", props: { label }, children: [] }],
});
const lockName = (name: string) => `ouro-app:${name}`;

/** A tab: its host, what its page was asked to do, and what its brain was told. */
function newTab({ name = `test-${crypto.randomUUID()}`, says = () => ({}), ...options }: Partial<Options> & {
  name?: string; says?: (message: Message, told: Message[]) => Says | Promise<Says>;
} = {}) {
  const seen: AppHostScreenEffect[] = [];
  const told: Message[] = [];
  const brain = (): AppHostBrain => async (message) => {
    told.push(message);
    return { v: 2, ...(message.type === "start" ? { tree: screen("Add") } : {}), ...await says(message, told) };
  };
  const host = new BrowserAppHost({ name, appVersion: "1", brain, device, present: (effect) => { seen.push(effect); }, ...options });
  cleanups.push(() => host.dispose());
  return {
    name, host, seen, told,
    types: () => seen.map((effect) => effect.type),
    reports: () => seen.flatMap((effect) => effect.type === "report" ? [effect.reason] : []),
    toldTypes: () => told.map((message) => message.type === "life" ? message.state : message.type),
  };
}

const locksOf = async (name: string) => {
  const { held = [], pending = [] } = await navigator.locks.query();
  const mine = (locks: LockInfo[]) => locks.filter((lock) => lock.name === lockName(name)).length;
  return { held: mine(held), pending: mine(pending) };
};

/** Lets everything that is ready to run, run. Fake timers don't hold it. */
const turn = () => new Promise<void>((resolve) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => { port1.close(); resolve(); };
  port2.postMessage(null);
});

/** Work a test ends when it is ready to. */
function held<T = void>() {
  let end!: (value: T) => void;
  let fail!: (error: unknown) => void;
  const promise = new Promise<T>((resolve, reject) => { end = resolve; fail = reject; });
  return { promise, end, fail };
}

/** Holds up the next read of the inbox until `gate` ends. */
function holdRead(gate: Promise<void>) {
  const real = BrowserStore.prototype.readState;
  return vi.spyOn(BrowserStore.prototype, "readState").mockImplementationOnce(async function (this: BrowserStore, version) {
    await gate;
    return real.call(this, version);
  });
}

/** Holds the page's clock. Storage and locks go on by themselves. */
const holdClock = () => { vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date", "performance"] }); };

async function inboxOf(name: string) {
  const store = new BrowserStore(name);
  try { return (await store.readState("1")).state.inbox; } finally { await store.close(); }
}

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

describe("a host in one tab", () => {
  it("starts its brain with a seed and the link, draws, and sends what a person did", async () => {
    const tab = newTab({ says: (message) => message.type === "event" ? { tree: screen("Added"), focus: "add", say: "Added one" } : {} });
    await tab.host.open({ link: "/lists/1" });
    await expect.poll(() => tab.seen.slice()).toEqual([{ type: "draw", tree: screen("Add") }]);
    expect(tab.told).toEqual([expect.objectContaining({ v: 2, type: "start", link: "/lists/1", device: device() })]);
    const start = tab.told[0] as Extract<Message, { type: "start" }>;
    expect(start.seed.length).toBe(32);
    expect(start.capabilities).toContain("file-write");

    tab.host.event({ id: "add", event: "press" }, screen("Add"));
    await expect.poll(tab.types).toEqual(["draw", "draw", "focus", "say"]);
    tab.host.event({ id: "gone", event: "press" }, screen("Added"));
    await expect.poll(() => tab.seen.at(-1)).toEqual({ type: "refuse-event", id: "gone", event: "press" });
  });

  it("does what was asked of it while it opened, in order", async () => {
    const tab = newTab();
    const opening = tab.host.open();
    tab.host.device({ change: "network", value: "offline" });
    tab.host.device({ change: "link", value: "/a" });
    tab.host.device({ change: "push", value: { from: "b" } });
    await opening;
    await expect.poll(() => tab.told.map((message) => message.type === "device" ? message.change : message.type)).toEqual(["start", "network", "link", "push"]);
  });

  it("gives back to the brain only once it asks for it", async () => {
    const tab = newTab({ says: (message) => message.type === "device" ? { canBack: message.change !== "back" } : {} });
    await tab.host.open();
    await expect.poll(tab.types).toEqual(["draw"]);
    tab.host.back();
    expect(tab.types()).toEqual(["draw", "platform-back"]);
    tab.host.device({ change: "network", value: "offline" });
    await expect.poll(() => tab.seen.at(-1)).toEqual({ type: "back-goes-to", to: "brain" });
    tab.host.back();
    await expect.poll(() => tab.seen.at(-1)).toEqual({ type: "back-goes-to", to: "platform" });
    expect(tab.told.at(-1)).toMatchObject({ type: "device", change: "back" });
  });

  it("does the jobs a brain asks for, and finds what it saved next time", async () => {
    const answers: unknown[] = [];
    const says = (message: Message): Says => {
      if (message.type === "start") return { jobs: [{ id: "read", kind: "setting-read", input: { key: "count" } }] };
      if (message.type !== "answer") return {};
      answers.push(message.result);
      return message.id === "read" ? { jobs: [{ id: "save", kind: "setting-write", input: { key: "count", value: 5 } }] } : {};
    };
    const first = newTab({ says });
    await first.host.open();
    await expect.poll(() => answers.length).toBe(2);
    await first.host.close();
    const second = newTab({ name: first.name, says });
    await second.host.open();
    await expect.poll(() => answers).toEqual([{ ok: false, error: "missing" }, { ok: true, value: null }, { ok: true, value: 5 }, { ok: true, value: null }]);
  });

  it("stops a job the brain cancels", async () => {
    let given: AbortSignal | undefined;
    const tab = newTab({
      actions: { wait: (_input, signal) => { given = signal; return new Promise(() => {}); } },
      says: (message) => message.type === "start" ? { jobs: [{ id: "wait", kind: "action", input: { name: "wait", input: null } }] }
        : message.type === "device" ? { cancel: ["wait"] } : {},
    });
    await tab.host.open();
    await expect.poll(() => given?.aborted).toBe(false);
    tab.host.device({ change: "network", value: "offline" });
    await expect.poll(() => given?.aborted).toBe(true);
  });

  it("wakes its brain at the time it named", async () => {
    holdClock();
    const tab = newTab({ says: (message) => message.type === "start" ? { wakeAt: Date.now() + 90_000 } : {} });
    await tab.host.open();
    await expect.poll(tab.types).toEqual(["draw"]);
    vi.advanceTimersByTime(89_000);
    expect(tab.toldTypes()).toEqual(["start"]);
    vi.advanceTimersByTime(1_100);
    await expect.poll(tab.toldTypes).toEqual(["start", "wake"]);
  });

  it.each([
    ["a moment ago", 10, 50],
    ["long ago", 5_000, 1_000],
  ])("wakes its brain soon when the time it named was %s", async (_when, ago, after) => {
    holdClock();
    const tab = newTab({ says: (message) => message.type === "start" ? { wakeAt: Date.now() - ago } : {} });
    await tab.host.open();
    await expect.poll(tab.types).toEqual(["draw"]);
    vi.advanceTimersByTime(after - 1);
    await turn();
    expect(tab.toldTypes()).toEqual(["start"]);
    vi.advanceTimersByTime(1);
    await expect.poll(tab.toldTypes).toEqual(["start", "wake"]);
  });

  it("waits for a slow brain that has the store when it closes", async () => {
    holdClock();
    const last = held<Says>();
    const tab = newTab({ says: (message) => message.type === "life" ? last.promise : {} });
    await tab.host.open();
    await expect.poll(tab.types).toEqual(["draw"]);
    const closing = tab.host.close();
    await expect.poll(tab.toldTypes).toEqual(["start", "closing"]);
    vi.advanceTimersByTime(1_500);
    await turn();
    last.end({ jobs: [{ id: "last", kind: "file-write", finish: true, input: { path: "a", bytes: new Uint8Array([4]) } }] });
    await closing;
    const store = new BrowserStore(tab.name);
    cleanups.push(() => store.close());
    expect(await store.perform({ id: "r", kind: "file-read", input: { path: "a" } }, new AbortController().signal)).toEqual(new Uint8Array([4]));
  });

  it("starts no brain when it is disposed while it opens", async () => {
    const tab = newTab();
    const opened = tab.host.open();
    await tab.host.dispose();
    await opened;
    await turn();
    expect(tab.told).toEqual([]);
    expect(tab.seen).toEqual([]);
    expect(await locksOf(tab.name)).toEqual({ held: 0, pending: 0 });
  });

  it("leaves no timer when the page disposes it as it draws", async () => {
    holdClock();
    let disposing: Promise<void> | undefined;
    let dispose = (): Promise<void> => Promise.resolve();
    const { host } = newTab({ present: () => { disposing = dispose(); } });
    dispose = () => host.dispose();
    await host.open();
    await expect.poll(() => disposing !== undefined).toBe(true);
    await disposing;
    expect(vi.getTimerCount()).toBe(0);
  });

  it("lets the last save land before it closes, and the lock go after", async () => {
    const tab = newTab({
      says: (message) => message.type === "life" ? { jobs: [{ id: "last", kind: "file-write", finish: true, input: { path: "a", bytes: new Uint8Array([4]) } }] } : {},
    });
    await tab.host.open();
    await expect.poll(tab.types).toEqual(["draw"]);
    await tab.host.close();
    expect(await locksOf(tab.name)).toEqual({ held: 0, pending: 0 });
    const store = new BrowserStore(tab.name);
    expect(await store.perform({ id: "r", kind: "file-read", input: { path: "a" } }, new AbortController().signal)).toEqual(new Uint8Array([4]));
    await store.close();
  });

  it("closes once for everybody who asks, and leaves no timer", async () => {
    holdClock();
    const tab = newTab();
    await tab.host.open();
    await expect.poll(tab.types).toEqual(["draw"]);
    await Promise.all([tab.host.close(), tab.host.close()]);
    expect(tab.toldTypes()).toEqual(["start", "closing"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("closes while it is opening, and before it was opened", async () => {
    const opening = newTab();
    const opened = opening.host.open();
    await opening.host.close();
    await opened;
    expect(await locksOf(opening.name)).toEqual({ held: 0, pending: 0 });
    const unopened = newTab();
    await unopened.host.close();
    await expect(unopened.host.open()).rejects.toThrow("opened or disposed before");
  });

  it("does nothing more once it is disposed", async () => {
    const tab = newTab();
    await tab.host.open();
    await expect.poll(tab.types).toEqual(["draw"]);
    const disposing = tab.host.dispose();
    expect(tab.host.dispose()).toBe(disposing);
    tab.host.life("background");
    tab.host.back();
    await disposing;
    expect(tab.types()).toEqual(["draw"]);
    expect(tab.toldTypes()).toEqual(["start"]);
    expect(await locksOf(tab.name)).toEqual({ held: 0, pending: 0 });
  });

  it("lets the store go when it can't start", async () => {
    const tab = newTab({ device: () => { throw new Error("no device"); } });
    await expect(tab.host.open()).rejects.toThrow("no device");
    const store = newTab({ name: tab.name });
    vi.spyOn(BrowserStore.prototype, "readState").mockRejectedValueOnce(new Error("no store"));
    await expect(store.host.open()).rejects.toThrow("no store");
    expect(await locksOf(tab.name)).toEqual({ held: 0, pending: 0 });
    const next = newTab({ name: tab.name });
    await next.host.open();
    await expect.poll(next.types).toEqual(["draw"]);
  });

  it("falls back and lets the store go when the page can't do its part", async () => {
    const seen: string[] = [];
    const tab = newTab({ present: (effect) => { seen.push(effect.type); if (effect.type === "draw") throw new Error("no screen"); } });
    await tab.host.open();
    await expect.poll(() => seen).toEqual(["draw", "report", "fallback"]);
    await expect.poll(() => locksOf(tab.name)).toEqual({ held: 0, pending: 0 });
  });

  it("gives back to the browser when it falls back, even if the brain had it", async () => {
    const seen: AppHostScreenEffect[] = [];
    const tab = newTab({
      says: (message) => message.type === "start" ? { canBack: true } : { say: "Added" },
      present: (effect) => { seen.push(effect); if (effect.type === "say") throw new Error("no voice"); },
    });
    await tab.host.open();
    await expect.poll(() => seen.at(-1)).toEqual({ type: "back-goes-to", to: "brain" });
    tab.host.device({ change: "network", value: "offline" });
    await expect.poll(() => seen.slice(-3)).toEqual([
      { type: "back-goes-to", to: "platform" }, { type: "report", reason: "The host failed" }, { type: "fallback", reason: "brain-stopped" },
    ]);
  });

  it("tells the page's own error handler when it can't even be told of a failure", async () => {
    const reported = vi.spyOn(globalThis, "reportError").mockImplementation(() => {});
    const failure = new Error("no screen");
    const tab = newTab({ present: () => { throw failure; }, onError: () => { throw "no handler"; } });
    await tab.host.open();
    await expect.poll(() => reported.mock.calls).toEqual([["no handler"], [failure], [failure]]);
  });

  it("falls back when the browser refuses it the lock", async () => {
    const errors: unknown[] = [];
    const tab = newTab({ onError: (error) => { errors.push(error); } });
    await tab.host.open();
    await expect.poll(tab.types).toEqual(["draw"]);
    tab.host.life("background");
    await expect.poll(() => locksOf(tab.name)).toEqual({ held: 0, pending: 0 });
    const refusal = new DOMException("no", "SecurityError");
    vi.spyOn(navigator.locks, "request").mockRejectedValueOnce(refusal);
    tab.host.life("foreground");
    await expect.poll(() => tab.seen.at(-1)).toEqual({ type: "fallback", reason: "brain-stopped" });
    expect(errors).toEqual([refusal]);
  });
});

describe("a brain that fails", () => {
  it("starts over with a new seed when it throws, and falls back the second time", async () => {
    const failure = new Error("password123");
    const errors: unknown[] = [];
    const tab = newTab({ says: () => { throw failure; }, onError: (error) => { errors.push(error); } });
    await tab.host.open();
    await expect.poll(() => tab.seen.at(-1)).toMatchObject({ type: "fallback" });
    expect(errors).toEqual([failure, failure]);
    const seeds = tab.told.map((message) => (message as Extract<Message, { type: "start" }>).seed.join());
    expect(seeds.length).toBe(2);
    expect(new Set(seeds).size).toBe(2);
    expect(tab.reports()).toEqual(["The brain failed", "The brain failed"]);
    await expect.poll(() => locksOf(tab.name)).toEqual({ held: 0, pending: 0 });
    await tab.host.close();
  });

  it("is stopped after ten seconds of silence", async () => {
    holdClock();
    const tab = newTab({ says: (_message, told) => told.length === 1 ? new Promise(() => {}) : {} });
    await tab.host.open();
    await expect.poll(tab.toldTypes).toEqual(["start"]);
    vi.advanceTimersByTime(9_900);
    await Promise.resolve();
    expect(tab.toldTypes()).toEqual(["start"]);
    vi.advanceTimersByTime(200);
    await expect.poll(tab.toldTypes).toEqual(["start", "start"]);
    await expect.poll(tab.types).toEqual(["draw"]);
  });

  it("is stopped after ten seconds of silence when the page can no longer describe the device", async () => {
    holdClock();
    let asked = 0;
    const tab = newTab({
      says: (_message, told) => told.length === 1 ? new Promise(() => {}) : {},
      device: () => { if (asked++) throw new Error("no device"); return device(); },
    });
    await tab.host.open();
    await expect.poll(tab.toldTypes).toEqual(["start"]);
    vi.advanceTimersByTime(10_100);
    await expect.poll(tab.types).toEqual(["draw"]);
    expect(tab.told.at(-1)).toMatchObject({ type: "start", device: device() });
  });

  it("is stopped after ten seconds of silence when it had asked to be woken much later", async () => {
    holdClock();
    const tab = newTab({
      says: (message, told) => message.type === "device" ? new Promise(() => {}) : told.length === 1 ? { wakeAt: Date.now() + 90_000 } : {},
    });
    await tab.host.open();
    await expect.poll(tab.types).toEqual(["draw"]);
    vi.advanceTimersByTime(5_000);
    tab.host.device({ change: "network", value: "offline" });
    await expect.poll(tab.toldTypes).toEqual(["start", "device"]);
    vi.advanceTimersByTime(10_100);
    await expect.poll(() => tab.toldTypes().filter((type) => type === "start").length).toBe(2);
  });

  it("is not heard once another has taken over from it", async () => {
    holdClock();
    const silent = held<Says>();
    const tab = newTab({ says: (_message, told) => told.length === 1 ? silent.promise : {} });
    await tab.host.open();
    await expect.poll(tab.toldTypes).toEqual(["start"]);
    vi.advanceTimersByTime(10_100);
    await expect.poll(tab.types).toEqual(["draw"]);
    silent.fail(new Error("too late"));
    await turn();
    expect(tab.types()).toEqual(["draw"]);
    expect(tab.toldTypes()).toEqual(["start", "start"]);
  });

  it("is not blamed for time the browser held the page up", async () => {
    holdClock();
    const tab = newTab({ says: () => new Promise(() => {}) });
    await tab.host.open();
    await expect.poll(tab.toldTypes).toEqual(["start"]);
    const later = performance.now() + 60_000;
    vi.spyOn(performance, "now").mockReturnValue(later);
    vi.advanceTimersByTime(1_000);
    await Promise.resolve();
    expect(tab.toldTypes()).toEqual(["start"]);
  });

  it("starts over when a new one can't be made", async () => {
    let made = 0;
    const tab = newTab({ brain: () => { if (made++ === 0) throw "blocked"; return () => ({ v: 2, tree: screen("Add") }); } });
    await tab.host.open();
    await expect.poll(() => tab.seen.slice()).toEqual([{ type: "report", reason: "The brain failed" }, { type: "draw", tree: screen("Add") }]);
  });
});

describe("a brain in a Worker", () => {
  function workerOf(source: string) {
    const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
    cleanups.push(() => URL.revokeObjectURL(url));
    return () => new Worker(url);
  }
  const drawn = (label: string) => `postMessage({ json: ${JSON.stringify(JSON.stringify({ v: 2, tree: screen(label) }))}, bytes: [] })`;

  it("is sent each message as JSON with its bytes beside it, and is ended with the host", async () => {
    const ended = vi.spyOn(Worker.prototype, "terminate");
    const tab = newTab({ brain: workerOf(`
      onmessage = ({ data }) => {
        const message = JSON.parse(data.json);
        if (message.type === "start") ${drawn("Add")};
        else postMessage({ json: JSON.stringify({ v: 2, say: message.change }), bytes: [] });
        if (message.type === "start" && data.bytes[message.seed]?.length !== 32) throw new Error("no seed");
      };`) });
    await tab.host.open();
    tab.host.device({ change: "network", value: "offline" });
    await expect.poll(() => tab.seen.slice()).toEqual([{ type: "draw", tree: screen("Add") }, { type: "say", words: "network" }]);
    await tab.host.dispose();
    expect(ended).toHaveBeenCalledTimes(1);
  });

  /** A tab whose first Worker does what `source` says, and whose next one draws. */
  function tabAfter(source: string) {
    const workers: Worker[] = [];
    const errors: unknown[] = [];
    const tab = newTab({
      brain: () => {
        const worker = workerOf(workers.length ? `onmessage = () => ${drawn("Add")};` : source)();
        workers.push(worker);
        return worker;
      },
      onError: (error) => { errors.push(error); },
    });
    return { ...tab, workers, messages: () => errors.map((error) => (error as Error).message) };
  }

  it("starts over after an error, and tells only the app's own code what it was", async () => {
    const tab = tabAfter(`onmessage = () => { throw new Error("password123"); };`);
    await tab.host.open();
    await expect.poll(() => tab.seen.slice()).toEqual([{ type: "report", reason: "The brain failed" }, { type: "draw", tree: screen("Add") }]);
    expect(tab.messages()).toEqual([expect.stringContaining("password123")]);
  });

  it.each([
    ["stops without saying why", () => new ErrorEvent("error"), "The brain's Worker stopped"],
    ["sends what can't be received", () => new MessageEvent("messageerror"), "The brain's reply could not be read"],
  ])("starts over after one that %s", async (_what, event, message) => {
    const tab = tabAfter("");
    await tab.host.open();
    await expect.poll(() => tab.workers.length).toBe(1);
    tab.workers[0]!.dispatchEvent(event());
    await expect.poll(tab.types).toEqual(["report", "draw"]);
    expect(tab.messages()).toEqual([message]);
  });

  it("starts over ten seconds after a reply that can't be read, however busy the page is", async () => {
    holdClock();
    const tab = tabAfter(`onmessage = () => postMessage({ json: "{", bytes: [] });`);
    await tab.host.open();
    await expect.poll(() => tab.workers.length).toBe(1);
    let replied = false;
    tab.workers[0]!.addEventListener("message", () => { replied = true; });
    await expect.poll(() => replied).toBe(true);
    const keepBusy = (tenths: number) => {
      for (let tenth = 0; tenth < tenths; tenth++) {
        vi.advanceTimersByTime(100);
        tab.host.device({ change: "network", value: tenth % 2 ? "online" : "offline" });
      }
    };
    keepBusy(95);
    expect(tab.workers.length).toBe(1);
    keepBusy(10);
    await expect.poll(() => tab.types().at(-1)).toBe("draw");
    expect(tab.workers.length).toBe(2);
  });
});

describe("two tabs of one app", () => {
  /** A brain that says it is done with each errand it is given. */
  const doesErrands = (message: Message): Says => message.type === "errand" ? { errandsDone: [message.id] } : {};
  const values = (told: Message[]) => told.flatMap((message) => message.type === "errand" ? [message.value] : []);

  it("does a second tab's link in the first, once, and offers the second the app", async () => {
    const first = newTab({ says: doesErrands });
    await first.host.open();
    await expect.poll(first.types).toEqual(["draw"]);
    const second = newTab({ name: first.name });
    await second.host.open({ link: "/b" });
    expect(second.seen).toEqual([{ type: "fallback", reason: "store-in-use" }, { type: "offer-takeover" }]);
    await expect.poll(() => values(first.told)).toEqual([{ link: "/b" }]);
    await expect.poll(() => inboxOf(first.name)).toEqual([]);
    second.host.device({ change: "link", value: "/c" });
    await second.host.close();
    await expect.poll(() => values(first.told)).toEqual([{ link: "/b" }, { link: "/c" }]);
    expect(second.told).toEqual([]);
  });

  it("does an errand once when more arrive while it is being finished with", async () => {
    const tab = newTab({ says: doesErrands });
    await tab.host.open();
    await expect.poll(tab.types).toEqual(["draw"]);
    const other = new BrowserStore(tab.name);
    cleanups.push(() => other.close());
    const channel = new BroadcastChannel(lockName(tab.name));
    cleanups.push(() => channel.close());
    const wanted = Array.from({ length: 12 }, (_, index) => index);
    for (const value of wanted) {
      await other.append({ id: `e${value}`, value });
      channel.postMessage("inbox");
    }
    channel.postMessage("something else");
    await expect.poll(() => values(tab.told)).toEqual(wanted);
    await expect.poll(() => inboxOf(tab.name)).toEqual([]);
    expect(values(tab.told)).toEqual(wanted);
  });

  it("keeps count of an errand its brain stopped at, and tries it again once the new brain has run a minute", async () => {
    holdClock();
    const name = `test-${crypto.randomUUID()}`;
    const store = new BrowserStore(name);
    cleanups.push(() => store.close());
    await store.append({ id: "hard", value: 1 });
    let stops = 0;
    const tab = newTab({ name, says: (message) => { if (message.type === "errand" && stops++ === 0) throw new Error("too hard"); return {}; } });
    await tab.host.open();
    await expect.poll(() => inboxOf(name)).toEqual([{ id: "hard", value: 1, tries: 1 }]);
    await expect.poll(tab.types).toContain("draw");
    expect(values(tab.told)).toEqual([1]);
    vi.advanceTimersByTime(61_000);
    await expect.poll(() => values(tab.told)).toEqual([1, 1]);
  });

  it("finds an errand nobody told it of, and looks again after it could not", async () => {
    holdClock();
    const tab = newTab({ says: doesErrands });
    await tab.host.open();
    await expect.poll(tab.types).toEqual(["draw"]);
    const other = new BrowserStore(tab.name);
    cleanups.push(() => other.close());
    await other.append({ id: "quiet", value: 1 });
    vi.spyOn(BrowserStore.prototype, "readState").mockRejectedValueOnce(new Error("busy"));
    vi.advanceTimersByTime(30_000);
    await expect.poll(tab.reports).toEqual(["The inbox could not be read"]);
    expect(values(tab.told)).toEqual([]);
    vi.advanceTimersByTime(30_000);
    await expect.poll(() => values(tab.told)).toEqual([1]);
  });

  it("goes to the tab where somebody tapped, ahead of one that waited longer", async () => {
    const first = newTab();
    await first.host.open();
    await expect.poll(first.types).toEqual(["draw"]);
    const waited = newTab({ name: first.name });
    await waited.host.open();
    const tapped = newTab({ name: first.name });
    await tapped.host.open();
    await expect.poll(() => locksOf(first.name)).toEqual({ held: 1, pending: 2 });

    tapped.host.carryOn();
    await expect.poll(() => tapped.types().at(-1)).toBe("draw");
    expect(first.toldTypes()).toEqual(["start", "background"]);
    expect(first.types()).toEqual(["draw", "fallback", "offer-takeover"]);
    expect(waited.told).toEqual([]);

    first.host.carryOn();
    await expect.poll(() => first.types().at(-1)).toBe("draw");
    expect(tapped.toldTypes()).toEqual(["start", "background"]);
  });

  it("is taken from a tab whose brain is silent, after two seconds", async () => {
    holdClock();
    const first = newTab({ says: (message) => message.type === "life" ? new Promise(() => {}) : {} });
    await first.host.open();
    await expect.poll(first.types).toEqual(["draw"]);
    const second = newTab({ name: first.name });
    await second.host.open();
    second.host.carryOn();
    await expect.poll(first.toldTypes).toEqual(["start", "background"]);
    vi.advanceTimersByTime(1_900);
    expect(first.types()).toEqual(["draw"]);
    vi.advanceTimersByTime(150);
    await expect.poll(() => second.types().at(-1)).toBe("draw");
    expect(first.types()).toContain("offer-takeover");
  });

  it("is taken after two seconds from a tab that is still sealing a key", async () => {
    holdClock();
    const sealing = vi.spyOn(crypto.subtle, "encrypt").mockReturnValue(new Promise(() => {}));
    const first = newTab({
      says: (message) => message.type === "start" ? { jobs: [{ id: "key", kind: "key-write", finish: true, input: { key: "a", bytes: new Uint8Array([1]) } }] } : {},
    });
    await first.host.open();
    await expect.poll(() => sealing.mock.calls.length).toBe(1);
    const second = newTab({ name: first.name });
    await second.host.open();
    second.host.carryOn();
    await expect.poll(first.toldTypes).toEqual(["start", "background"]);
    vi.advanceTimersByTime(2_050);
    await expect.poll(() => second.types().at(-1)).toBe("draw");
  });

  it("says the app is open elsewhere a second after it comes back and can't have the store", async () => {
    holdClock();
    const first = newTab();
    await first.host.open();
    await expect.poll(first.types).toEqual(["draw"]);
    first.host.life("background");
    await expect.poll(() => locksOf(first.name)).toEqual({ held: 0, pending: 0 });
    const letGo = await holdStoreLock(first.name);
    first.host.life("foreground");
    await expect.poll(() => locksOf(first.name)).toEqual({ held: 1, pending: 1 });
    vi.advanceTimersByTime(999);
    expect(first.types()).toEqual(["draw"]);
    vi.advanceTimersByTime(1);
    expect(first.types()).toEqual(["draw", "fallback", "offer-takeover"]);
    await letGo!();
    await expect.poll(() => first.types().at(-1)).toBe("draw");
    expect(first.toldTypes()).toEqual(["start", "background", "foreground"]);
  });

  it("lets go of a store it gets after it stopped wanting it", async () => {
    const name = `test-${crypto.randomUUID()}`;
    const letGo = await holdStoreLock(name);
    const tab = newTab({ name });
    await tab.host.open({ inBack: true });
    await letGo!();
    await tab.host.dispose();
    await expect.poll(() => locksOf(name)).toEqual({ held: 0, pending: 0 });
    expect(tab.told).toEqual([]);
  });

  /** A tab that has given up the store and gone to the back. */
  async function tabInBack(options: Partial<Options> = {}) {
    const tab = newTab(options);
    await tab.host.open();
    await expect.poll(tab.types).toEqual(["draw"]);
    tab.host.life("background");
    await expect.poll(() => locksOf(tab.name)).toEqual({ held: 0, pending: 0 });
    return tab;
  }

  /** Says that somebody tapped to use the app in another tab. A tab that waits asks for the store again, behind that one. */
  async function tapElsewhere(name: string) {
    // Channels hear a message in the order they were made, so the tab has heard it once `last` has.
    const last = new BroadcastChannel(lockName(name));
    const channel = new BroadcastChannel(lockName(name));
    const heard = new Promise((resolve) => { last.onmessage = resolve; });
    channel.postMessage("takeover");
    await heard;
    last.close();
    channel.close();
  }

  it("lets go of a store the browser gives it as it calls that off", async () => {
    const tab = await tabInBack();
    const late = held();
    const real = navigator.locks.request.bind(navigator.locks) as (name: string, given: LockGrantedCallback<unknown>) => Promise<unknown>;
    const asked = vi.spyOn(navigator.locks, "request").mockImplementationOnce(((name: string, _options: LockOptions, given: LockGrantedCallback<unknown>) =>
      real(name, async (lock) => {
        await late.promise;
        return given(lock);
      })) as never);
    tab.host.life("foreground");
    await expect.poll(() => asked.mock.calls.length).toBe(1);
    await tapElsewhere(tab.name);
    await expect.poll(() => locksOf(tab.name)).toEqual({ held: 1, pending: 1 });
    late.end();
    await expect.poll(tab.toldTypes).toEqual(["start", "background", "foreground"]);
    expect(await locksOf(tab.name)).toEqual({ held: 1, pending: 0 });
  });

  it("tells its brain nothing of an inbox it read as it gave its place away", async () => {
    const tab = await tabInBack();
    const first = held();
    const second = held();
    holdRead(first.promise);
    const reading = holdRead(second.promise);
    tab.host.life("foreground");
    await expect.poll(() => reading.mock.calls.length).toBe(1);
    await tapElsewhere(tab.name);
    first.end();
    await expect.poll(() => reading.mock.calls.length).toBe(2);
    expect(tab.toldTypes()).toEqual(["start", "background"]);
    second.end();
    await expect.poll(tab.toldTypes).toEqual(["start", "background", "foreground"]);
  });

  it("does not wait for the store once it is disposed", async () => {
    const tab = await tabInBack();
    const letGo = await holdStoreLock(tab.name);
    tab.host.life("foreground");
    await tab.host.dispose();
    expect(await locksOf(tab.name)).toEqual({ held: 1, pending: 0 });
    await letGo!();
  });

  it("falls back when it gets the store and can't read it", async () => {
    const errors: unknown[] = [];
    const tab = await tabInBack({ onError: (error) => { errors.push(error); } });
    const failure = new Error("no store");
    vi.spyOn(BrowserStore.prototype, "readState").mockRejectedValueOnce(failure);
    tab.host.life("foreground");
    await expect.poll(() => tab.seen.slice(1)).toEqual([{ type: "report", reason: "The host failed" }, { type: "fallback", reason: "brain-stopped" }]);
    expect(errors).toEqual([failure]);
    await expect.poll(() => locksOf(tab.name)).toEqual({ held: 0, pending: 0 });
  });

  it("says nothing of a store it can't read once it is disposed", async () => {
    const errors: unknown[] = [];
    const tab = await tabInBack({ onError: (error) => { errors.push(error); } });
    const gate = held();
    const reading = holdRead(gate.promise);
    tab.host.life("foreground");
    await expect.poll(() => reading.mock.calls.length).toBe(1);
    const disposing = tab.host.dispose();
    gate.fail(new Error("no store"));
    await disposing;
    expect(tab.types()).toEqual(["draw"]);
    expect(errors).toEqual([]);
    expect(await locksOf(tab.name)).toEqual({ held: 0, pending: 0 });
  });

  it("says nothing of an errand it can't leave once it is disposed", async () => {
    const name = `test-${crypto.randomUUID()}`;
    const letGo = await holdStoreLock(name);
    const gate = held();
    const leaving = vi.spyOn(BrowserStore.prototype, "append").mockReturnValueOnce(gate.promise);
    const errors: unknown[] = [];
    const tab = newTab({ name, onError: (error) => { errors.push(error); } });
    await tab.host.open({ link: "/b" });
    await expect.poll(() => leaving.mock.calls.length).toBe(1);
    const disposing = tab.host.dispose();
    gate.fail(new Error("full"));
    await disposing;
    expect(tab.types()).toEqual(["fallback", "offer-takeover"]);
    expect(errors).toEqual([]);
    await letGo!();
  });

  it("does not read the inbox after it has let the store go", async () => {
    const tab = newTab();
    await tab.host.open();
    await expect.poll(tab.types).toEqual(["draw"]);
    const gate = held();
    const idling = vi.spyOn(BrowserStore.prototype, "idle").mockReturnValueOnce(gate.promise);
    const reading = vi.spyOn(BrowserStore.prototype, "readState");
    tab.host.life("background");
    await expect.poll(() => idling.mock.calls.length).toBe(1);
    const channel = new BroadcastChannel(lockName(tab.name));
    const other = new BroadcastChannel(lockName(tab.name));
    cleanups.push(() => { channel.close(); other.close(); });
    let heard = false;
    other.onmessage = () => { heard = true; };
    channel.postMessage("inbox");
    await expect.poll(() => heard).toBe(true);
    gate.end();
    await tab.host.dispose();
    expect(reading).not.toHaveBeenCalled();
  });

  it("closes within a second when another tab keeps the store", async () => {
    holdClock();
    const first = newTab();
    await first.host.open();
    first.host.life("background");
    await expect.poll(() => locksOf(first.name)).toEqual({ held: 0, pending: 0 });
    const letGo = await holdStoreLock(first.name);
    const closing = first.host.close();
    await expect.poll(() => vi.getTimerCount()).toBeGreaterThan(0);
    vi.advanceTimersByTime(1_000);
    await closing;
    await letGo!();
    expect(await locksOf(first.name)).toEqual({ held: 0, pending: 0 });
  });

  it("says so when the inbox can't be changed or read, and goes on", async () => {
    const first = newTab();
    await first.host.open();
    await expect.poll(first.types).toEqual(["draw"]);
    vi.spyOn(BrowserStore.prototype, "append").mockRejectedValueOnce(new Error("full"));
    const second = newTab({ name: first.name });
    await second.host.open({ link: "/b" });
    await expect.poll(second.reports).toEqual(["The inbox could not append an entry"]);
    const real = BrowserStore.prototype.readState;
    vi.spyOn(BrowserStore.prototype, "readState").mockImplementationOnce(async function (this: BrowserStore, version) {
      return { ...await real.call(this, version), unreadable: 2 };
    });
    second.host.carryOn();
    await expect.poll(() => second.types().at(-1)).toBe("draw");
    expect(second.reports()).toContain("2 inbox entries could not be read");
  });
});
