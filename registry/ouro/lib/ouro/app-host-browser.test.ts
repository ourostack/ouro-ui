import { afterEach, describe, expect, it, vi } from "vitest";
import type { Job, JobError } from "@/registry/ouro/lib/ouro/app-host-core";
import { AppHostJobError, BrowserJobs, BrowserStore, holdStoreLock, type JobResult } from "./app-host-browser";

type StoreJob = Parameters<BrowserStore["perform"]>[0];
const live = new AbortController().signal;
const bytes = (...values: number[]) => new Uint8Array(values);
const write = (path: string, ...values: number[]): StoreJob => ({ id: "w", kind: "file-write", input: { path, bytes: bytes(...values) } });
const read = (path: string): StoreJob => ({ id: "r", kind: "file-read", input: { path } });
const cleanups: (() => unknown)[] = [];

function newStore(name = `test-${crypto.randomUUID()}`) {
  const store = new BrowserStore(name);
  cleanups.push(() => store.close());
  return { name, store, revision: async () => (await store.readState("1")).state.revision };
}

/** Lets everything that is ready to run, run. Fake timers don't hold it. */
const turn = () => new Promise<void>((resolve) => {
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => { port1.close(); resolve(); };
  port2.postMessage(null);
});

/** Reads or changes what is stored without going through the store. */
async function raw<T>(name: string, work: (data: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const opening = indexedDB.open(`ouro-app:${name}`);
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    opening.onsuccess = () => resolve(opening.result);
    opening.onerror = () => reject(opening.error);
  });
  try {
    const tx = db.transaction("data", "readwrite");
    const asked = work(tx.objectStore("data"));
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
    return asked.result;
  } finally {
    db.close();
  }
}

afterEach(async () => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  for (const cleanup of cleanups.splice(0)) await cleanup();
});

describe("browser store", () => {
  it("keeps files, settings and keys for the next visit, and moves on once for each save", async () => {
    const { name, store, revision } = newStore();
    expect(await revision()).toBe(0);
    expect(await store.perform(write("a", 1, 2), live)).toBeNull();
    await store.perform({ id: "s", kind: "setting-write", input: { key: "a", value: { dark: true } } }, live);
    await store.perform({ id: "k", kind: "key-write", input: { key: "a", bytes: bytes(7, 8) } }, live);
    await store.perform({ id: "k", kind: "key-write", input: { key: "b", bytes: bytes(9) } }, live);
    await store.close();

    const next = newStore(name);
    expect(await next.store.perform(read("a"), live)).toEqual(bytes(1, 2));
    expect(await next.store.perform({ id: "s", kind: "setting-read", input: { key: "a" } }, live)).toEqual({ dark: true });
    expect(await next.store.perform({ id: "k", kind: "key-read", input: { key: "a" } }, live)).toEqual(bytes(7, 8));
    expect(await next.store.perform({ id: "k", kind: "key-read", input: { key: "b" } }, live)).toEqual(bytes(9));
    expect(await next.revision()).toBe(4);
    await next.store.perform({ id: "d", kind: "file-delete", input: { path: "a" } }, live);
    await expect(next.store.perform(read("a"), live)).rejects.toMatchObject({ reason: "missing" });
    expect(await next.revision()).toBe(5);
  });

  it.each<StoreJob>([
    read("a"),
    { id: "d", kind: "file-delete", input: { path: "a" } },
    { id: "s", kind: "setting-read", input: { key: "a" } },
    { id: "k", kind: "key-read", input: { key: "a" } },
  ])("says $kind found nothing there, and does not move on", async (job) => {
    const { store, revision } = newStore();
    await expect(store.perform(job, live)).rejects.toMatchObject({ reason: "missing" });
    expect(await revision()).toBe(0);
  });

  it("stores the bytes a view shows, without the rest of its buffer", async () => {
    const { name, store } = newStore();
    await store.perform({ id: "w", kind: "file-write", input: { path: "a", bytes: new Uint8Array(1_000).fill(3).subarray(10, 12) } }, live);
    const stored = await raw(name, (data) => data.get("file:a") as IDBRequest<Uint8Array>);
    expect(stored).toEqual(bytes(3, 3));
    expect(stored.buffer.byteLength).toBe(2);
  });

  it("asks the browser to write each save out before it says so", async () => {
    const { store } = newStore();
    const begun = vi.spyOn(IDBDatabase.prototype, "transaction");
    await store.perform(write("a", 1), live);
    expect(begun.mock.calls).toEqual([["data", "readwrite", { durability: "strict" }]]);
  });

  it("reads a key that is still being sealed when it is asked for", async () => {
    const { store } = newStore();
    void store.perform({ id: "k", kind: "key-write", input: { key: "a", bytes: bytes(7) } }, live);
    expect(await store.perform({ id: "k", kind: "key-read", input: { key: "a" } }, live)).toEqual(bytes(7));
  });

  it("says a key was cancelled, not damaged, when that is what stopped it", async () => {
    const { store } = newStore();
    await store.perform({ id: "k", kind: "key-write", input: { key: "a", bytes: bytes(7) } }, live);
    const opening = vi.spyOn(crypto.subtle, "decrypt").mockReturnValueOnce(new Promise(() => {}));
    const controller = new AbortController();
    const refused = expect(store.perform({ id: "k", kind: "key-read", input: { key: "a" } }, controller.signal)).rejects.toMatchObject({ reason: "cancelled" });
    await expect.poll(() => opening.mock.calls.length).toBe(1);
    controller.abort();
    await refused;
  });

  it("passes on what the database says when a value can't be read", async () => {
    const { store } = newStore();
    await store.perform(write("a", 1), live);
    const failure = new DOMException("", "NotReadableError");
    vi.spyOn(IDBObjectStore.prototype, "get").mockImplementationOnce(() => {
      const asked = { error: failure } as unknown as IDBRequest<unknown>;
      queueMicrotask(() => asked.onerror!(new Event("error")));
      return asked;
    });
    await expect(store.perform(read("a"), live)).rejects.toBe(failure);
  });

  it("refuses a database that a newer version of itself made", async () => {
    const { name, store } = newStore();
    await new Promise<void>((resolve) => {
      const opening = indexedDB.open(`ouro-app:${name}`, 2);
      opening.onsuccess = () => { opening.result.close(); resolve(); };
    });
    await expect(store.perform(read("a"), live)).rejects.toMatchObject({ name: "VersionError" });
  });

  it("seals a key, and calls one that was changed or moved damaged", async () => {
    const { name, store } = newStore();
    const secret = new TextEncoder().encode("open sesame");
    await store.perform({ id: "k", kind: "key-write", input: { key: "a", bytes: secret } }, live);
    const record = await raw(name, (data) => data.get("key:a") as IDBRequest<{ iv: Uint8Array; bytes: ArrayBuffer }>);
    expect(new TextDecoder().decode(record.bytes)).not.toContain("sesame");
    const master = await raw(name, (data) => data.get("master") as IDBRequest<CryptoKey>);
    expect(master.extractable).toBe(false);

    await raw(name, (data) => data.put(record, "key:b"));
    await expect(store.perform({ id: "k", kind: "key-read", input: { key: "b" } }, live)).rejects.toMatchObject({ reason: "damaged" });
    await raw(name, (data) => data.delete("master"));
    await expect(store.perform({ id: "k", kind: "key-read", input: { key: "a" } }, live)).rejects.toMatchObject({ reason: "damaged" });
  });

  it("calls a file that holds no bytes damaged", async () => {
    const { name, store } = newStore();
    await store.readState("1");
    await raw(name, (data) => data.put("words", "file:a"));
    await expect(store.perform(read("a"), live)).rejects.toMatchObject({ reason: "damaged" });
  });

  it("does saves in the order they were asked for, and a read sees those before it", async () => {
    const { store } = newStore();
    const controller = new AbortController();
    const all = [store.perform(write("a", 1), live), store.perform(write("a", 2), controller.signal), store.perform(write("a", 3), live), store.perform(read("a"), live)];
    controller.abort();
    await expect(all[1]).rejects.toMatchObject({ reason: "cancelled" });
    expect(await all[3]).toEqual(bytes(3));
    expect((await store.readState("1")).state.revision).toBe(2);
  });

  it("leaves the old file whole when a save is stopped midway", async () => {
    const { store, revision } = newStore();
    await store.perform(write("a", 1), live);
    const controller = new AbortController();
    const put = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementationOnce(function (this: IDBObjectStore, ...args) {
      const asked = this.put(...args);
      controller.abort();
      return asked;
    });
    await expect(store.perform(write("a", 2), controller.signal)).rejects.toMatchObject({ reason: "cancelled" });
    expect(put).toHaveBeenCalled();
    expect(await store.perform(read("a"), live)).toEqual(bytes(1));
    expect(await revision()).toBe(1);
  });

  it("leaves the old file whole when a save fails after it wrote", async () => {
    const { store, revision } = newStore();
    await store.perform(write("a", 1), live);
    const real = IDBObjectStore.prototype.put;
    let puts = 0;
    vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, ...args) {
      if (puts++ === 1) throw new Error("no room");
      return real.apply(this, args);
    });
    await expect(store.perform(write("a", 2), live)).rejects.toThrow("no room");
    expect(await store.perform(read("a"), live)).toEqual(bytes(1));
    expect(await revision()).toBe(1);
  });

  it("closes its connection", async () => {
    const closed = vi.spyOn(IDBDatabase.prototype, "close");
    const { store } = newStore();
    await store.close();
    expect(closed).not.toHaveBeenCalled();
    await store.readState("1");
    await store.close();
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it("refuses to save over a revision it can't read", async () => {
    const { name, store } = newStore();
    await store.readState("1");
    for (const revision of ["1", -1, 0.5]) {
      await raw(name, (data) => data.put(revision, "revision"));
      await expect(store.perform(write("a", 1), live)).rejects.toMatchObject({ reason: "damaged" });
      await expect(store.readState("1")).rejects.toMatchObject({ reason: "damaged" });
    }
    expect(await raw(name, (data) => data.getKey("file:a"))).toBeUndefined();
  });

  it("goes on after the browser closes its connection", async () => {
    const { name, store } = newStore();
    await store.perform(write("a", 1), live);
    vi.spyOn(IDBDatabase.prototype, "transaction").mockImplementationOnce(() => { throw new DOMException("closing", "InvalidStateError"); });
    expect(await store.perform(read("a"), live)).toEqual(bytes(1));
    await new Promise((resolve, reject) => {
      const deleting = indexedDB.deleteDatabase(`ouro-app:${name}`);
      deleting.onsuccess = resolve;
      deleting.onerror = reject;
    });
    await expect(store.perform(read("a"), live)).rejects.toMatchObject({ reason: "missing" });
  });

  it("opens one new connection when two reads find the old one closed", async () => {
    const { store } = newStore();
    await store.perform(write("a", 1), live);
    const opened = vi.spyOn(indexedDB, "open");
    const closed = () => { throw new DOMException("closing", "InvalidStateError"); };
    vi.spyOn(IDBDatabase.prototype, "transaction").mockImplementationOnce(closed).mockImplementationOnce(closed);
    expect(await Promise.all([store.perform(read("a"), live), store.perform(read("a"), live)])).toEqual([bytes(1), bytes(1)]);
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it("does not wait for a cancelled key to be sealed, and never writes it", async () => {
    const { name, store, revision } = newStore();
    let sealed: (value: ArrayBuffer) => void = () => {};
    const sealing = vi.spyOn(crypto.subtle, "encrypt").mockReturnValueOnce(new Promise((resolve) => { sealed = resolve; }));
    const controller = new AbortController();
    const saving = store.perform({ id: "k", kind: "key-write", input: { key: "a", bytes: bytes(7) } }, controller.signal);
    const refused = expect(saving).rejects.toMatchObject({ reason: "cancelled" });
    await expect.poll(() => sealing.mock.calls.length).toBe(1);
    controller.abort();
    await refused;
    await store.idle();
    sealed(new ArrayBuffer(8));
    await store.perform(write("a", 1), live);
    expect(await revision()).toBe(1);
    expect(await raw(name, (data) => data.getKey("key:a"))).toBeUndefined();
  });

  it("begins nothing for a job cancelled before its turn, or while the database opens", async () => {
    const { store, revision } = newStore();
    const begun = vi.spyOn(IDBDatabase.prototype, "transaction");
    await expect(store.perform(write("a", 1), AbortSignal.abort())).rejects.toMatchObject({ reason: "cancelled" });
    const controller = new AbortController();
    const real = indexedDB.open.bind(indexedDB);
    vi.spyOn(indexedDB, "open").mockImplementationOnce((...args) => {
      controller.abort();
      return real(...args);
    });
    await expect(store.perform(write("a", 1), controller.signal)).rejects.toMatchObject({ reason: "cancelled" });
    expect(begun).not.toHaveBeenCalled();
    expect(await revision()).toBe(0);
  });

  it("tries again to open after it could not", async () => {
    const { store } = newStore();
    vi.spyOn(indexedDB, "open").mockImplementationOnce(() => { throw new DOMException("no", "UnknownError"); });
    await expect(store.perform(read("a"), live)).rejects.toMatchObject({ name: "UnknownError" });
    await expect(store.perform(read("a"), live)).rejects.toMatchObject({ reason: "missing" });
  });

  it("waits for work under way before it is idle", async () => {
    const { store } = newStore();
    const done: string[] = [];
    void store.perform(write("a", 1), live).then(() => done.push("saved"));
    await store.idle().then(() => done.push("idle"));
    expect(done).toEqual(["saved", "idle"]);
    await store.idle();
  });
});

describe("browser store's inbox", () => {
  it("keeps entries in the order they came, once each, until they are deleted", async () => {
    const { name, store } = newStore();
    await store.append({ id: "z", value: 1 });
    await store.append({ id: "a", value: { link: "/x" }, tries: 1 });
    await store.append({ id: "z", value: "again" });
    const other = newStore(name).store;
    await other.append({ id: "m", value: null });
    expect((await store.readState("1")).state.inbox).toEqual([{ id: "z", value: 1 }, { id: "a", value: { link: "/x" } }, { id: "m", value: null }]);
    await store.deleteEntry("z");
    expect((await store.readState("1")).state.inbox.map(({ id }) => id)).toEqual(["a", "m"]);
  });

  it("counts tries for one version of the app", async () => {
    const { store } = newStore();
    await store.append({ id: "a", value: 1 });
    await store.append({ id: "b", value: 2 });
    await store.readState("1");
    await store.countTries("a", 2);
    await store.countTries("gone", 2);
    await store.append({ id: "c", value: 3, tries: 1 });
    const counted = await store.readState("1");
    expect(counted.state.inbox).toEqual([{ id: "a", value: 1, tries: 2 }, { id: "b", value: 2 }, { id: "c", value: 3, tries: 1 }]);
    expect(counted.unreadable).toBe(0);
    const cleared = [{ id: "a", value: 1 }, { id: "b", value: 2 }, { id: "c", value: 3 }];
    expect((await store.readState("2")).state.inbox).toEqual(cleared);
    expect((await store.readState("2")).state.inbox).toEqual(cleared);
  });

  it("passes over entries it can't read, and says how many", async () => {
    const { name, store } = newStore();
    await store.append({ id: "good", value: 1 });
    const bad: [string, unknown][] = [
      ["null", null], ["text", "x"], ["other", { id: "elsewhere", value: 1, order: 1 }],
      ["order", { id: "order", value: 1 }], ["tries", { id: "tries", value: 1, order: 1, tries: -1 }], ["value", { id: "value", value: new Date(), order: 1 }],
    ];
    for (const [id, record] of bad) await raw(name, (data) => data.put(record, `inbox:${id}`));
    await raw(name, (data) => data.put({ id: 1, value: 1, order: 1 }, "inbox:1"));
    expect(await store.readState("1")).toEqual({ state: { revision: 0, unprovedStarts: 0, inbox: [{ id: "good", value: 1 }] }, unreadable: bad.length + 1 });
  });
});

describe("store lock", () => {
  it("is one holder's at a time, and the next in line gets it", async () => {
    const name = crypto.randomUUID();
    const letGo = await holdStoreLock(name);
    expect(await holdStoreLock(name)).toBeNull();
    const letOtherGo = await holdStoreLock(crypto.randomUUID());
    await letOtherGo!();
    const next = holdStoreLock(name, new AbortController().signal);
    await letGo!();
    const letNextGo = await next;
    expect(await holdStoreLock(name)).toBeNull();
    await letNextGo!();
    const last = await holdStoreLock(name);
    await last!();
  });

  it("stops waiting when it is told to", async () => {
    const name = crypto.randomUUID();
    const letGo = await holdStoreLock(name);
    const controller = new AbortController();
    const waiting = holdStoreLock(name, controller.signal);
    controller.abort();
    await expect(waiting).rejects.toMatchObject({ name: "AbortError" });
    await letGo!();
  });
});

describe("browser jobs", () => {
  function newJobs(options: Partial<ConstructorParameters<typeof BrowserJobs>[0]> = {}) {
    const { store } = newStore();
    const answers: [string, number, JobResult][] = [];
    const jobs = new BrowserJobs({ store, holdsStore: () => true, answer: (...answer) => answers.push(answer), ...options });
    const run = async (kind: string, input: unknown): Promise<JobResult> => {
      const before = answers.length;
      jobs.start({ id: "j", kind, input } as Job, 1);
      await expect.poll(() => answers.length).toBe(before + 1);
      return answers.at(-1)![2];
    };
    return { store, jobs, answers, run };
  }
  const error = (reason: JobError) => ({ ok: false, error: reason });

  it("answers for the store, by the job's id and generation", async () => {
    const { jobs, answers, run } = newJobs();
    jobs.start({ id: "save", kind: "file-write", input: { path: "a", bytes: bytes(1) } }, 3);
    await expect.poll(() => answers).toEqual([["save", 3, { ok: true, value: null }]]);
    expect(await run("file-read", { path: "a" })).toEqual({ ok: true, value: bytes(1) });
    expect(await run("file-read", { path: "b" })).toEqual(error("missing"));
  });

  it("says the store is locked while another tab has it", async () => {
    const { run } = newJobs({ holdsStore: () => false });
    expect(await run("setting-read", { key: "a" })).toEqual(error("locked"));
    expect(await run("random", { count: 1 })).toMatchObject({ ok: true });
  });

  it.each<[string, unknown, JobError]>([
    ["file-write", new DOMException("", "InvalidStateError"), "locked"],
    ["file-write", new DOMException("", "UnknownError"), "locked"],
    ["file-write", new DOMException("", "NotReadableError"), "damaged"],
    ["file-write", new DOMException("", "QuotaExceededError"), "refused"],
    ["file-write", new Error("x"), "refused"],
    ["file-write", null, "refused"],
    ["file-write", new AppHostJobError("damaged"), "damaged"],
    ["file-write", new AppHostJobError("offline"), "refused"],
  ])("tells the brain why a %s failed with %s: %s", async (kind, thrown, reason) => {
    const { store, run } = newJobs();
    vi.spyOn(store, "perform").mockRejectedValue(thrown);
    expect(await run(kind, { path: "a", bytes: bytes() })).toEqual(error(reason));
  });

  it("names the error an app's own job throws", () => {
    expect(String(new AppHostJobError("offline"))).toBe("AppHostJobError: offline");
  });

  it("does actions and the app's own jobs by name", async () => {
    const { jobs, run } = newJobs({
      actions: { add: (input) => ({ added: input }) },
      appJobs: { "App.scan": async (input) => [input], "App.odd": () => { throw new AppHostJobError("offline"); } },
    });
    expect(jobs.capabilities()).toEqual(expect.arrayContaining(["request", "random", "action", "key-write", "App.scan"]));
    expect(await run("action", { name: "add", input: 2 })).toEqual({ ok: true, value: { added: 2 } });
    expect(await run("action", { name: "toString", input: 2 })).toEqual(error("unsupported"));
    expect(await run("App.scan", 4)).toEqual({ ok: true, value: [4] });
    expect(await run("App.odd", 4)).toEqual(error("offline"));
    expect(await run("App.other", 4)).toEqual(error("unsupported"));
    expect(await newJobs().run("action", { name: "add", input: 2 })).toEqual(error("unsupported"));
  });

  it("gives as many random bytes as asked, up to a limit", async () => {
    const { run } = newJobs();
    const many = await run("random", { count: 1_048_576 }) as { value: Uint8Array };
    expect(many.value.length).toBe(1_048_576);
    // The last part is filled too: 64 zeros in a row don't happen by chance.
    expect(many.value.slice(-64).some((byte) => byte !== 0)).toBe(true);
    expect(await run("random", { count: 1_048_577 })).toEqual(error("refused"));
  });

  it("sends a request and gives back its status, headers and bytes", async () => {
    const { run } = newJobs();
    const fetched = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(bytes(5, 6), { status: 201, headers: { "x-one": "1" } }));
    const input = { url: "https://example.com/a", method: "POST", headers: { "x-two": "2" }, body: bytes(1), retryable: true, idempotencyKey: "once" };
    expect(await run("request", input)).toEqual({ ok: true, value: { status: 201, headers: { "x-one": "1" }, body: bytes(5, 6) } });
    const [url, sent] = fetched.mock.calls[0]!;
    expect(url).toBe("https://example.com/a");
    expect(sent).toMatchObject({ method: "POST", body: bytes(1) });
    expect(Object.fromEntries(sent!.headers as Headers)).toEqual({ "x-two": "2", "idempotency-key": "once" });

    await run("request", { url: "https://example.com/b", method: "GET", headers: {}, retryable: false });
    const plain = fetched.mock.calls[1]![1]!;
    expect("body" in plain).toBe(false);
    expect((plain.headers as Headers).has("idempotency-key")).toBe(false);
  });

  it.each([[true, "refused"], [false, "offline"]] as const)("says why a request failed while online is %s: %s", async (online, reason) => {
    const { run } = newJobs();
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));
    expect(await run("request", { url: "https://example.com", method: "GET", headers: {}, retryable: false })).toEqual(error(reason));
  });

  it("times out a job once, stops it, and ignores what it says later", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    let finish: (value: string) => void = () => {};
    let given: AbortSignal | undefined;
    const slow = (_input: unknown, signal: AbortSignal) => {
      given = signal;
      return new Promise<string>((resolve) => { finish = resolve; });
    };
    const { jobs, answers } = newJobs({ actions: { slow }, appJobs: { "App.slow": slow, "App.quick": slow }, timeLimits: { "App.quick": 5 } });
    for (const [kind, limit] of [["action", 30_000], ["App.slow", 30_000], ["App.quick", 5]] as const) {
      answers.length = 0;
      jobs.start({ id: "j", kind, input: { name: "slow", input: null } } as Job, 1);
      vi.advanceTimersByTime(limit - 1);
      expect(answers).toEqual([]);
      vi.advanceTimersByTime(1);
      expect(answers).toEqual([["j", 1, error("timed-out")]]);
      expect(given!.aborted).toBe(true);
      finish("late");
      await turn();
      expect(answers.length).toBe(1);
    }
    expect(vi.getTimerCount()).toBe(0);
  });

  it("says nothing of a job that was cancelled, and lets another generation use its id", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const signals: AbortSignal[] = [];
    const { jobs, answers } = newJobs({
      actions: { wait: (_input, signal) => { signals.push(signal); return new Promise((resolve) => { signal.addEventListener("abort", () => resolve(1)); }); }, now: () => 2 },
    });
    jobs.start({ id: "j", kind: "action", input: { name: "wait", input: null } }, 1);
    jobs.cancel("j", 2);
    expect(signals[0]!.aborted).toBe(false);
    jobs.cancel("j", 1);
    jobs.cancel("j", 1);
    expect(signals[0]!.aborted).toBe(true);
    jobs.start({ id: "j", kind: "action", input: { name: "now", input: null } }, 2);
    await expect.poll(() => answers).toEqual([["j", 2, { ok: true, value: 2 }]]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("lets a save land when it cancels everything else", async () => {
    let given: AbortSignal | undefined;
    const { jobs, answers } = newJobs({ actions: { wait: (_input, signal) => { given = signal; return new Promise(() => {}); } } });
    jobs.start({ id: "wait", kind: "action", input: { name: "wait", input: null } }, 1);
    jobs.start({ id: "save", kind: "setting-write", input: { key: "a", value: 1 } }, 1);
    jobs.cancelAllButSaves();
    expect(given!.aborted).toBe(true);
    await expect.poll(() => answers).toEqual([["save", 1, { ok: true, value: null }]]);
  });
});
