import { afterEach, describe, expect, it, vi } from "vitest";
import { BrowserJobs, BrowserStore, JobFailure, LockTicket } from "./app-host-browser";
import type { Job, JobInputs } from "./app-host-core";

type Answers = ConstructorParameters<typeof BrowserJobs>[0]["answer"];
const cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const clean of cleanups.splice(0).reverse()) await clean();
  vi.restoreAllMocks();
});

function deleteDatabase(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.deleteDatabase(`ouro-app:${name}`);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("The database is still open"));
  });
}
function appName(): string {
  const name = `test-${crypto.randomUUID()}`;
  cleanups.push(() => deleteDatabase(name));
  return name;
}
function openStore(name: string): BrowserStore {
  const store = new BrowserStore(name);
  cleanups.push(() => store.close());
  return store;
}
const live = new AbortController().signal;
const job = <K extends keyof JobInputs>(kind: K, input: JobInputs[K], id = "a"): Job => ({ id, kind, input }) as Job;
const write = (path: string, ...bytes: number[]): Job => job("file-write", { path, bytes: new Uint8Array(bytes) });
/** Everything the browser keeps for an app, as another program would find it. */
async function rawRecords(name: string): Promise<Map<string, unknown>> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(`ouro-app:${name}`);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const data = db.transaction("data").objectStore("data");
  const [keys, values] = await Promise.all([data.getAllKeys(), data.getAll()].map((request) => new Promise<unknown[]>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result as unknown[]);
    request.onerror = () => reject(request.error);
  })));
  db.close();
  return new Map(keys!.map((key, index) => [String(key), values![index]]));
}

describe("an app's browser store", () => {
  it("gives back what was saved after the app is opened again, and counts each save once", async () => {
    const name = appName();
    const first = new BrowserStore(name);
    await first.perform(write("list", 1, 2, 3), live);
    await first.perform(job("setting-write", { key: "theme", value: { dark: true, at: 9007199254740993n } }), live);
    await first.perform(job("key-write", { key: "token", bytes: new Uint8Array([7, 8]) }), live);
    first.close();
    const again = openStore(name);
    expect(await again.perform(job("file-read", { path: "list" }), live)).toEqual(new Uint8Array([1, 2, 3]));
    expect(await again.perform(job("setting-read", { key: "theme" }), live)).toEqual({ dark: true, at: 9007199254740993n });
    expect(await again.perform(job("key-read", { key: "token" }), live)).toEqual(new Uint8Array([7, 8]));
    expect((await again.read("1")).revision).toBe(3);
  });

  it("says missing for what was never saved, and a refused delete is no save", async () => {
    const store = openStore(appName());
    for (const read of [job("file-read", { path: "x" }), job("setting-read", { key: "x" }), job("key-read", { key: "x" }), job("file-delete", { path: "x" })]) {
      await expect(store.perform(read, live)).rejects.toMatchObject({ reason: "missing" });
    }
    expect((await store.read("1")).revision).toBe(0);
  });

  it("deletes a file", async () => {
    const store = openStore(appName());
    await store.perform(write("list", 1), live);
    await store.perform(job("file-delete", { path: "list" }), live);
    await expect(store.perform(job("file-read", { path: "list" }), live)).rejects.toMatchObject({ reason: "missing" });
    expect((await store.read("1")).revision).toBe(2);
  });

  it.each(["before its transaction", "in its transaction"])("keeps the old file and the old revision when a save is stopped %s", async (when) => {
    const store = openStore(appName());
    await store.perform(write("list", 1), live);
    const stop = new AbortController();
    const put = vi.spyOn(IDBObjectStore.prototype, "put");
    const saving = store.perform(write("list", 2), stop.signal);
    const failed = expect(saving).rejects.toThrow();
    // A microtask each: the save writes the file in one of these, and nothing it asked for can have ended yet.
    if (when === "in its transaction") for (let turn = 0; turn < 50 && !put.mock.calls.length; turn += 1) await Promise.resolve();
    expect(put.mock.calls.length > 0).toBe(when === "in its transaction");
    stop.abort();
    await failed;
    expect(await store.perform(job("file-read", { path: "list" }), live)).toEqual(new Uint8Array([1]));
    expect((await store.read("1")).revision).toBe(1);
  });

  it("stores a file's own bytes, not the larger buffer they are part of", async () => {
    const name = appName();
    const store = openStore(name);
    await store.perform(job("file-write", { path: "part", bytes: new Uint8Array(1_000).subarray(10, 12) }), live);
    expect(((await rawRecords(name)).get("file:part") as Uint8Array).buffer.byteLength).toBe(2);
  });

  it("encrypts a key, with a master key that the browser won't give out", async () => {
    const name = appName();
    const store = openStore(name);
    const secret = new TextEncoder().encode("a secret nobody should read");
    await store.perform(job("key-write", { key: "token", bytes: secret }), live);
    const raw = await rawRecords(name);
    const sealed = raw.get("key:token") as { bytes: ArrayBuffer };
    expect(new TextDecoder().decode(sealed.bytes)).not.toContain("secret");
    expect((raw.get("master") as CryptoKey).extractable).toBe(false);
  });

  it("keeps the last of two keys written at once", async () => {
    const store = openStore(appName());
    // The first takes longer to encrypt, so without a queue it would land last.
    const writes = [new Uint8Array(4_000_000).fill(1), new Uint8Array([2])].map((bytes) => store.perform(job("key-write", { key: "token", bytes }), live));
    await Promise.all(writes);
    expect(await store.perform(job("key-read", { key: "token" }), live)).toEqual(new Uint8Array([2]));
  });

  it("keeps the inbox in the order things came, each id once", async () => {
    const store = openStore(appName());
    await store.append({ id: "z", value: { link: "one" } });
    await store.append({ id: "a", value: { link: "two" } });
    await store.count({ id: "z", value: { link: "one" }, tries: 1 });
    await store.append({ id: "z", value: { link: "again" } });
    expect(await store.inbox()).toEqual([{ id: "z", value: { link: "one" }, tries: 1 }, { id: "a", value: { link: "two" } }]);
    await store.remove("z");
    // A count that comes after the entry went doesn't bring it back.
    await store.count({ id: "z", value: { link: "one" }, tries: 2 });
    expect(await store.inbox()).toEqual([{ id: "a", value: { link: "two" } }]);
  });

  it("gives an errand that failed another chance when a new version of the app opens", async () => {
    const store = openStore(appName());
    await store.read("1");
    await store.append({ id: "a", value: 1 });
    await store.count({ id: "a", value: 1, tries: 2 });
    expect((await store.read("1")).inbox).toEqual([{ id: "a", value: 1, tries: 2 }]);
    expect((await store.read("2")).inbox).toEqual([{ id: "a", value: 1 }]);
    expect((await store.read("2")).inbox).toEqual([{ id: "a", value: 1 }]);
  });

  it("tries to open again after an opening failed", async () => {
    const store = openStore(appName());
    const opening = vi.spyOn(indexedDB, "open").mockImplementationOnce(() => { throw new DOMException("no", "UnknownError"); });
    await expect(store.inbox()).rejects.toThrow("no");
    opening.mockRestore();
    expect(await store.inbox()).toEqual([]);
  });

  it("stays closed", async () => {
    const store = openStore(appName());
    await store.inbox();
    await store.close();
    await expect(store.inbox()).rejects.toMatchObject({ reason: "cancelled" });
  });
});

describe("an app's lock", () => {
  it("goes to one request at a time, in order", async () => {
    const name = appName();
    const first = new LockTicket(name, true);
    expect(await first.granted).toBe(true);
    expect(await new LockTicket(name, true).granted).toBe(false);
    const second = new LockTicket(name);
    await first.release();
    expect(await second.granted).toBe(true);
    await second.release();
    const third = new LockTicket(name, true);
    expect(await third.granted).toBe(true);
    await third.release();
  });

  it("can be asked for and taken back, which leaves nothing waiting", async () => {
    const name = appName();
    const holder = new LockTicket(name, true);
    await holder.granted;
    const waiting = new LockTicket(name);
    await waiting.release();
    expect(await waiting.granted).toBe(false);
    await holder.release();
    const held = await navigator.locks.query();
    expect([...held.held ?? [], ...held.pending ?? []].filter((lock) => lock.name === `ouro-app:${name}`)).toEqual([]);
  });
});

describe("an app's jobs", () => {
  function setUp(options: Partial<ConstructorParameters<typeof BrowserJobs>[0]> = {}) {
    const answers: unknown[] = [];
    const reports: string[] = [];
    const late: string[] = [];
    const store = openStore(appName());
    const answer: Answers = (id, generation, result) => { answers.push([id, generation, result]); };
    const jobs = new BrowserJobs({ store, answer, timeUp: (id) => { late.push(id); }, report: (reason) => { reports.push(reason); }, ...options });
    return { jobs, store, answers, reports, late };
  }

  it("answers a save, and each of two brains' jobs with one id", async () => {
    const { jobs, answers } = setUp({ actions: { echo: (input) => input } });
    jobs.start(job("action", { name: "echo", input: 1 }), 1);
    jobs.start(job("action", { name: "echo", input: 2 }), 2);
    jobs.start(job("setting-write", { key: "k", value: 1 }, "b"), 2);
    await expect.poll(() => answers).toHaveLength(3);
    expect(answers).toEqual(expect.arrayContaining([
      ["a", 1, { ok: true, value: 1 }], ["a", 2, { ok: true, value: 2 }], ["b", 2, { ok: true, value: null }],
    ]));
  });

  it("sends a request as it was asked, and gives back bytes", async () => {
    const sent = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(new Uint8Array([1, 2]), { status: 404, headers: { "x-a": "b" } }));
    const { jobs, answers } = setUp();
    jobs.start(job("request", { url: "https://example.test/", method: "POST", headers: { "x-c": "d" }, body: new Uint8Array([3]), retryable: true, idempotencyKey: "once" }), 1);
    await expect.poll(() => answers).toEqual([["a", 1, { ok: true, value: { status: 404, headers: { "x-a": "b" }, body: new Uint8Array([1, 2]) } }]]);
    const [url, request] = sent.mock.calls[0]!;
    expect(url).toBe("https://example.test/");
    expect(request).toMatchObject({ method: "POST", body: new Uint8Array([3]) });
    expect(Object.fromEntries(request!.headers as Headers)).toMatchObject({ "x-c": "d", "idempotency-key": "once" });
  });

  it.each([[true, "refused"], [false, "offline"]])("says why a request got nowhere, with online %s", async (online, error) => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
    const { jobs, answers } = setUp();
    jobs.start(job("request", { url: "https://example.test/", method: "GET", headers: {}, retryable: false }), 1);
    await expect.poll(() => answers).toEqual([["a", 1, { ok: false, error }]]);
  });

  it("gives random bytes past what the browser gives at once, and refuses more than it could hold", async () => {
    const { jobs, answers } = setUp();
    jobs.start(job("random", { count: 70_000 }), 1);
    await expect.poll(() => answers).toHaveLength(1);
    const bytes = (answers[0] as [string, number, { value: Uint8Array }])[2].value;
    expect(bytes).toHaveLength(70_000);
    expect(bytes.subarray(65_536).some((byte) => byte !== 0)).toBe(true);
    jobs.start(job("random", { count: 2 ** 40 }, "b"), 1);
    await expect.poll(() => answers[1]).toEqual(["b", 1, { ok: false, error: "refused" }]);
  });

  it("tells the brain only the reasons core lists, and reports an app's own mistake", async () => {
    const { jobs, answers, reports } = setUp({
      actions: { gone: () => { throw new JobFailure("missing"); }, broken: () => { throw new Error("oops"); } },
      appJobs: { "App.known": () => "yes" },
    });
    jobs.start(job("action", { name: "gone", input: null }, "gone"), 1);
    jobs.start(job("action", { name: "broken", input: null }, "broken"), 1);
    jobs.start(job("action", { name: "toString", input: null }, "none"), 1);
    jobs.start({ id: "app", kind: "App.known", input: null }, 1);
    await expect.poll(() => answers).toHaveLength(4);
    expect(answers).toEqual(expect.arrayContaining([
      ["gone", 1, { ok: false, error: "missing" }], ["broken", 1, { ok: false, error: "refused" }],
      ["none", 1, { ok: false, error: "unsupported" }], ["app", 1, { ok: true, value: "yes" }],
    ]));
    expect(reports).toEqual(["job broken (action): Error: oops"]);
    expect(jobs.capabilities()).toEqual(expect.arrayContaining(["file-write", "App.known"]));
  });

  it("says when a job is late, stops it when told, and answers nothing after that", async () => {
    let stopped = false;
    const { jobs, answers, late } = setUp({
      actions: { slow: (_input, signal) => new Promise((_, reject) => { signal.onabort = () => { stopped = true; reject(signal.reason as Error); }; }) },
      timeLimits: { action: 5 },
    });
    jobs.start(job("action", { name: "slow", input: null }), 1);
    await expect.poll(() => late).toEqual(["a"]);
    expect(stopped).toBe(false);
    await jobs.cancel("a", 1);
    await expect.poll(() => stopped).toBe(true);
    await jobs.end();
    expect(answers).toEqual([]);
  });

  it("changes nothing once a save's cancel has ended, even one with its transaction open", async () => {
    const { jobs, store, answers } = setUp();
    await store.read("1");
    const put = vi.spyOn(IDBObjectStore.prototype, "put");
    jobs.start(write("list", 1), 1);
    for (let turn = 0; turn < 50 && !put.mock.calls.length; turn += 1) await Promise.resolve();
    expect(put).toHaveBeenCalled();
    await jobs.cancel("a", 1);
    const before = await store.read("1");
    await expect(store.perform(job("file-read", { path: "list" }), live)).rejects.toMatchObject({ reason: "missing" });
    expect(before.revision).toBe(0);
    expect(answers).toEqual([]);
  });

  it("doesn't wait for a key to be encrypted when its write is cancelled, and never stores it", async () => {
    const { jobs, store } = setUp();
    let finish!: () => void;
    const encrypt = crypto.subtle.encrypt.bind(crypto.subtle);
    const held = new Promise<void>((resolve) => { finish = resolve; });
    const encrypting = vi.spyOn(crypto.subtle, "encrypt").mockImplementation(async (...given) => { await held; return encrypt(...given); });
    jobs.start(job("key-write", { key: "token", bytes: new Uint8Array([1]) }), 1);
    await expect.poll(() => encrypting.mock.calls).toHaveLength(1);
    await jobs.cancel("a", 1);
    finish();
    // Keys take turns, so this read comes after the write has given up.
    await expect(store.perform(job("key-read", { key: "token" }), live)).rejects.toMatchObject({ reason: "missing" });
    expect((await store.read("1")).revision).toBe(0);
  });

  it("ends without a finish job that ignores its time limit", async () => {
    const { store } = setUp();
    const jobs = new BrowserJobs({
      store, actions: { stuck: () => new Promise(() => {}) }, timeLimits: { action: 5 },
      answer: () => {}, report: () => {}, timeUp: (id, generation) => { void jobs.cancel(id, generation); },
    });
    jobs.start({ ...job("action", { name: "stuck", input: null }), finish: true }, 1);
    await jobs.end();
  });

  it("ends without a finish job whose time was up before, even if nobody has stopped it yet", async () => {
    const { jobs, late } = setUp({ actions: { stuck: () => new Promise(() => {}) }, timeLimits: { action: 5 } });
    jobs.start({ ...job("action", { name: "stuck", input: null }), finish: true }, 1);
    await expect.poll(() => late).toEqual(["a"]);
    await jobs.end();
  });

  it("can still stop a new job after a cancelled one with its id ended late", async () => {
    const asked: { signal: AbortSignal; end: (value: string) => void }[] = [];
    const { jobs, store, answers } = setUp({ actions: { ask: (_input, signal) => new Promise<string>((end) => { asked.push({ signal, end }); }) } });
    const ask = job("action", { name: "ask", input: null });
    jobs.start(ask, 1);
    await expect.poll(() => asked).toHaveLength(1);
    await jobs.cancel("a", 1);
    jobs.start(ask, 1);
    await expect.poll(() => asked).toHaveLength(2);
    asked[0]!.end("old");
    // By the time the store has answered, the old job's end has been dealt with.
    await store.read("1");
    expect(answers).toEqual([]);
    await jobs.cancel("a", 1);
    expect(asked[1]!.signal.aborted).toBe(true);
  });

  it("lets a save and a finish job end, and stops the rest", async () => {
    const ended: string[] = [];
    const wait = (name: string, signal: AbortSignal) => new Promise<null>((resolve) => {
      const timer = setTimeout(() => { ended.push(name); resolve(null); }, 20);
      signal.onabort = () => { clearTimeout(timer); ended.push(`${name} stopped`); resolve(null); };
    });
    const { jobs, store } = setUp({ actions: { last: (_input, signal) => wait("last", signal), other: (_input, signal) => wait("other", signal) } });
    jobs.start(write("list", 1), 1);
    jobs.start({ ...job("action", { name: "last", input: null }, "last"), finish: true }, 1);
    jobs.start(job("action", { name: "other", input: null }, "other"), 1);
    await Promise.resolve();
    await jobs.end();
    expect(ended).toEqual(["other stopped", "last"]);
    expect(await store.perform(job("file-read", { path: "list" }), live)).toEqual(new Uint8Array([1]));
  });

  it("refuses a time limit for a job it can't do, or one the browser would read as none", () => {
    expect(() => setUp({ timeLimits: { reqest: 5 } })).toThrow("No job of kind reqest");
    expect(() => setUp({ timeLimits: { request: 2 ** 31 } })).toThrow("time limit for request");
  });
});
