import { afterEach, expect, it, vi } from "vitest";
import { APP_HOST_VERSION, JOB_ERRORS_BY_KIND, STORE_JOBS, messageProblems, replyProblems, replyTreeProblems, stringifyAppHostJson } from "../../../../test/fixtures/app-host/core-v1.17.27/src/app-host.mts";
import { screenCatalog, screenEventProblems } from "../../../../test/fixtures/app-host/core-v1.17.27/src/screen.mts";
import casesText from "../../../../test/fixtures/app-host/core-v1.17.27.cases.json?raw";
import { BrowserJobs, BrowserStoreLock, browserJobModelHost, type BrowserJob, type BrowserJobHost, type BrowserJobProtocol, type BrowserResult } from "./app-host-browser";
import { newAppHostModel, stepAppHostModel, type AppHostProtocol } from "./app-host-model";

const protocol = { version: APP_HOST_VERSION, checkReplyPart: replyProblems, checkMessage: messageProblems } as BrowserJobProtocol;
let store: BrowserStoreLock | null = null;
let name = "";
let restoreTransaction: (() => void) | undefined;

async function open() {
  name = `browser-vitest-${crypto.randomUUID()}`;
  store = await BrowserStoreLock.acquire(name);
  if (!store) throw new Error("Could not acquire test store");
  return store;
}

afterEach(async () => {
  vi.useRealTimers();
  restoreTransaction?.();
  restoreTransaction = undefined;
  vi.restoreAllMocks();
  await store?.release();
  store = null;
  if (name) {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(name)));
    const folder = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
    try {
      const root = await navigator.storage.getDirectory();
      const blobs = await root.getDirectoryHandle("ouro-app-blobs");
      await blobs.removeEntry(folder, { recursive: true });
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "NotFoundError")) throw error;
    }
  }
  if (name) await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(`ouro-app:${name}`);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error("Database deletion blocked"));
  });
  name = "";
});

function jobs(lock: BrowserStoreLock, committed: number[] = []) {
  return (kind: string, input: BrowserJob["input"]) => new Promise<BrowserResult>((resolve) => {
    const host: BrowserJobHost = {
      answer: (_id, result) => resolve(result),
      committed: (_id, revision) => committed.push(revision),
      report: () => {},
    };
    new BrowserJobs(lock, host, protocol).start({ id: crypto.randomUUID(), kind, input }, 1);
  });
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  const promise = new Promise<T>((finish) => { resolve = finish; });
  return { promise, resolve };
}

async function directory() {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(name)));
  const folder = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return (await (await navigator.storage.getDirectory()).getDirectoryHandle("ouro-app-blobs")).getDirectoryHandle(folder);
}

async function blobNames() {
  const names: string[] = [];
  for await (const entry of (await directory()).keys()) names.push(entry);
  return names.sort();
}

async function putData(key: string, value: unknown) {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(`ouro-app:${name}`);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("data", "readwrite");
      tx.objectStore("data").put(value, key);
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

  const modelProtocol = {
    ...protocol, storeJobs: STORE_JOBS, jobKinds: Object.keys(JOB_ERRORS_BY_KIND),
    makeCatalog: screenCatalog, checkReplyTree: replyTreeProblems, checkEvent: screenEventProblems,
    stringifyJson: stringifyAppHostJson,
  } as unknown as AppHostProtocol;

it("keeps the first inbox value, count and arrival order while the store is owned", async () => {
  const lock = await open();
  const json = { stringifyJson: stringifyAppHostJson };
  expect(await BrowserStoreLock.acquire(name)).toBeNull();
  const value = { nested: { n: 1 } };
  const first = BrowserStoreLock.appendInbox(name, { id: "z", value, tries: 2 }, json);
  value.nested.n = 9;
  await first;
  await BrowserStoreLock.appendInbox(name, { id: "a", value: "second", tries: 1 }, json);
  await BrowserStoreLock.appendInbox(name, { id: "z", value: "replacement", tries: 8 }, json);
  expect(await lock.readInbox("1", json)).toEqual([
    { id: "z", value: { nested: { n: 1 } }, tries: 2 },
    { id: "a", value: "second", tries: 1 },
  ]);
  await lock.countInbox({ id: "z", value: "ignored", tries: 3 });
  await lock.countInbox({ id: "a", value: null, tries: 0 });
  await lock.countInbox({ id: "missing", value: null, tries: 1 });
  expect(await lock.readInbox("1", json)).toEqual([
    { id: "z", value: { nested: { n: 1 } }, tries: 3 },
    { id: "a", value: "second" },
  ]);
  await lock.deleteInbox("z");
  expect(await lock.readInbox("1", json)).toEqual([{ id: "a", value: "second" }]);
  expect(await lock.revision(new AbortController().signal)).toBe(0);
});

it("rejects inbox changes and reads after release while a new owner can read them", async () => {
  const lock = await open();
  const json = { stringifyJson: stringifyAppHostJson };
  await BrowserStoreLock.appendInbox(name, { id: "kept", value: 1 }, json);
  await lock.release();
  await expect(lock.deleteInbox("kept")).rejects.toMatchObject({ reason: "cancelled" });
  await expect(lock.countInbox({ id: "kept", value: 1, tries: 1 })).rejects.toMatchObject({ reason: "cancelled" });
  await expect(lock.readInbox("1", json)).rejects.toMatchObject({ reason: "cancelled" });
  store = await BrowserStoreLock.acquire(name);
  expect(store).not.toBeNull();
  expect(await store!.readInbox("1", json)).toEqual([{ id: "kept", value: 1 }]);
});

it("resets inbox tries only on a new app version and reads the revision with the inbox", async () => {
  const lock = await open();
  const json = { stringifyJson: stringifyAppHostJson };
  await BrowserStoreLock.appendInbox(name, { id: "one", value: 1, tries: 2 }, json);
  await BrowserStoreLock.appendInbox(name, { id: "two", value: 2, tries: 1 }, json);
  expect(await jobs(lock)("setting-write", { key: "saved", value: true })).toEqual({ ok: true, value: null });
  expect(await lock.readStore("1", json)).toEqual({
    revision: 1, unprovedStarts: 0,
    inbox: [{ id: "one", value: 1, tries: 2 }, { id: "two", value: 2, tries: 1 }],
  });
  await lock.release();
  store = await BrowserStoreLock.acquire(name);
  expect(store).not.toBeNull();
  expect(await store!.readInbox("1", json)).toEqual([{ id: "one", value: 1, tries: 2 }, { id: "two", value: 2, tries: 1 }]);
  expect(await store!.readStore("2", json)).toEqual({
    revision: 1, unprovedStarts: 0, inbox: [{ id: "one", value: 1 }, { id: "two", value: 2 }],
  });
  await store!.countInbox({ id: "one", value: null, tries: 4 });
  expect(await store!.readInbox("2", json)).toEqual([{ id: "one", value: 1, tries: 4 }, { id: "two", value: 2 }]);
  await expect(store!.readInbox("", json)).rejects.toThrow("app version");
});

it("leaves all inbox tries and the version intact when a record is damaged", async () => {
  const lock = await open();
  const json = { stringifyJson: stringifyAppHostJson };
  await BrowserStoreLock.appendInbox(name, { id: "good", value: 1, tries: 2 }, json);
  await BrowserStoreLock.appendInbox(name, { id: "bad", value: 2, tries: 3 }, json);
  await lock.readInbox("1", json);
  await putData("inbox:bad", { id: "bad", value: 2, tries: -1, order: 1 });
  await expect(lock.readInbox("2", json)).rejects.toMatchObject({ reason: "damaged" });
  await putData("inbox:bad", { id: "bad", value: 2, tries: 3, order: 1 });
  expect(await lock.readInbox("1", json)).toEqual([{ id: "good", value: 1, tries: 2 }, { id: "bad", value: 2, tries: 3 }]);
  await putData("inbox-version", 5);
  await expect(lock.readStore("2", json)).rejects.toMatchObject({ reason: "damaged" });
});

it("rolls back an aborted inbox version reset", async () => {
  const lock = await open();
  const json = { stringifyJson: stringifyAppHostJson };
  await BrowserStoreLock.appendInbox(name, { id: "one", value: 1, tries: 2 }, json);
  await lock.readInbox("1", json);
  const put = IDBObjectStore.prototype.put;
  const spy = vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, value, key) {
    const request = put.call(this, value, key);
    if (key === "inbox-version") request.addEventListener("success", () => this.transaction.abort());
    return request;
  });
  try {
    await expect(lock.readInbox("2", json)).rejects.toMatchObject({ reason: "cancelled" });
  } finally {
    spy.mockRestore();
  }
  expect(await lock.readInbox("1", json)).toEqual([{ id: "one", value: 1, tries: 2 }]);
  expect(await lock.readInbox("2", json)).toEqual([{ id: "one", value: 1 }]);
});

it("routes model inbox effects and deletes an errand only after its save commits", async () => {
  const lock = await open();
  const entry = { id: "errand-1", value: { push: "new" } };
  const cases = JSON.parse(casesText) as { cases: { steps: { input: Parameters<typeof stepAppHostModel>[1] }[] }[] };
  const opening = cases.cases.flatMap((item) => item.steps).map((step) => step.input)
    .find((input) => input.type === "open" && input.platform === "web" && input.lock === "acquired" && !input.inBack && input.start.link === null);
  if (!opening || opening.type !== "open" || opening.lock !== "acquired") throw new Error("Missing open case");
  expect(await lock.performInbox({ type: "draw" }, modelProtocol)).toBe(false);
  expect(await lock.performInbox({ type: "inbox", action: "append", entry }, modelProtocol)).toBe(true);
  expect(await lock.performInbox({ type: "inbox", action: "count", entry: { ...entry, tries: 1 } }, modelProtocol)).toBe(true);
  let model = newAppHostModel(modelProtocol);
  const effects: { type: string; [key: string]: unknown }[] = [];
  const dispatch = (input: Parameters<typeof stepAppHostModel>[1]) => {
    const result = stepAppHostModel(model, input, modelProtocol);
    model = result.host;
    effects.push(...result.effects);
  };
  dispatch({ ...opening, store: await lock.readStore("1", modelProtocol) });
  dispatch({ type: "reply", generation: 1, now: opening.now, reply: { v: 1, jobs: [] } });
  dispatch({ type: "reply", generation: 1, now: opening.now, reply: {
    v: 1, jobs: [{ id: "save", kind: "setting-write", input: { key: "done", value: true } }], errandsDone: [entry.id],
  } });
  expect(await lock.readInbox("1", modelProtocol)).toEqual([{ ...entry, tries: 1 }]);
  expect(effects.filter((effect) => effect.type === "inbox" && effect.action === "delete")).toHaveLength(0);
  const job = effects.find((effect) => effect.type === "start-job");
  if (!job) throw new Error("Missing save effect");
  const runner = new BrowserJobs(lock, browserJobModelHost(dispatch, () => opening.now, () => {}), protocol);
  runner.start(job.job as BrowserJob, 1);
  await expect.poll(() => effects.some((effect) => effect.type === "inbox" && effect.action === "delete")).toBe(true);
  expect(await jobs(lock)("setting-read", { key: "done" })).toEqual({ ok: true, value: true });
  expect(await lock.readInbox("1", modelProtocol)).toEqual([{ ...entry, tries: 1 }]);
  const deletion = effects.find((effect) => effect.type === "inbox" && effect.action === "delete")!;
  expect(await lock.performInbox(deletion, modelProtocol)).toBe(true);
  expect(await lock.readInbox("1", modelProtocol)).toEqual([]);
});

  async function connectedSave(error?: "cancelled" | "timed-out", faultBeforeCommit = false, releaseInFlight = false, busyBrain = false) {
    const lock = await open();
    const cases = JSON.parse(casesText) as { cases: { steps: { input: Parameters<typeof stepAppHostModel>[1] }[] }[] };
    const opening = cases.cases.flatMap((item) => item.steps).map((step) => step.input)
      .find((input) => input.type === "open" && input.platform === "web" && input.lock === "acquired" && !input.inBack && input.start.link === null);
    if (!opening || opening.type !== "open" || opening.lock !== "acquired") throw new Error("Missing open case");
    let model = newAppHostModel(modelProtocol);
    const effects: { type: string; [key: string]: unknown }[] = [];
    const dispatch = (input: Parameters<typeof stepAppHostModel>[1]) => {
      const result = stepAppHostModel(model, input, modelProtocol);
      model = result.host;
      effects.push(...result.effects);
    };
    dispatch({ ...opening, store: { revision: 0, unprovedStarts: 0, inbox: [] } });
    dispatch({ type: "reply", generation: 1, now: opening.now, reply: {
      v: 1, jobs: [{ id: "save", kind: "setting-write", input: { key: "late", value: "landed" } }],
    } });
    const job = effects.find((effect) => effect.type === "start-job");
    if (!job) throw new Error("Missing save effect");
    if (busyBrain) dispatch({ type: "message", message: { v: 1, now: opening.now, type: "life", state: "foreground" } });
    let deliver: (() => void) | undefined;
    const reached = deferred<void>();
    if (error) {
      const descriptor = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, "oncomplete")!;
      const put = IDBObjectStore.prototype.put;
      let saving: IDBTransaction | undefined;
      vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, value, key) {
        if (key === "setting:late") saving = this.transaction;
        return put.call(this, value, key);
      });
      Object.defineProperty(IDBTransaction.prototype, "oncomplete", {
        ...descriptor,
        set(handler: ((this: IDBTransaction, event: Event) => void) | null) {
          descriptor.set!.call(this, function (this: IDBTransaction, event: Event) {
            if (this === saving) {
              deliver = () => { deliver = undefined; handler!.call(this, event); };
              reached.resolve();
            }
            else handler?.call(this, event);
          });
        },
      });
      restoreTransaction = () => {
        Object.defineProperty(IDBTransaction.prototype, "oncomplete", descriptor);
        deliver?.();
      };
    }
    const callback = browserJobModelHost(dispatch, () => opening.now, () => {});
    const runner = new BrowserJobs(lock, callback, protocol, {}, error === "timed-out" ? { "setting-write": 1000 } : {});
    if (error) vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    runner.start(job.job as BrowserJob, 1);
    if (error) {
      await reached.promise;
      if (error === "cancelled") runner.cancel("save", 1);
      else await vi.advanceTimersByTimeAsync(1000);
      vi.useRealTimers();
      expect(model.jobs.find((item) => item.job.id === "save")?.status).not.toBe("running");
      if (faultBeforeCommit) {
        dispatch({ type: "brain-fault", generation: 1, now: opening.now, start: opening.start });
        expect(model.generation).toBe(1);
        expect(effects.filter((effect) => effect.type === "send" && effect.generation === 2)).toHaveLength(0);
      }
      let release: Promise<void> | undefined;
      let reacquiring: Promise<BrowserStoreLock | null> | undefined;
      if (releaseInFlight) {
        dispatch({ type: "message", message: { v: 1, now: opening.now, type: "life", state: "background" } });
        dispatch({ type: "time-up", now: opening.now });
        release = lock.release();
        reacquiring = BrowserStoreLock.acquire(name, true);
        expect(await BrowserStoreLock.acquire(name)).toBeNull();
        expect(model.generation).toBe(1);
      }
      deliver!();
      if (releaseInFlight) {
        await release;
        const reacquired = await reacquiring;
        if (!reacquired) throw new Error("Could not reacquire store");
        store = reacquired;
        const revision = await reacquired.revision(new AbortController().signal);
        dispatch({ type: "message", message: { v: 1, now: opening.now, type: "life", state: "foreground" } });
        dispatch({ type: "lock-acquired", now: opening.now, store: { revision, unprovedStarts: 0, inbox: [] }, start: opening.start });
      }
    }
    await expect.poll(() => model.revision).toBe(1);
    if (!error) await expect.poll(() => model.jobs[0]?.status).not.toBe("running");
    if (faultBeforeCommit) await expect.poll(() => model.generation).toBe(2);
    return { lock, opening, dispatch, callback, effects, model: () => model };
  }

  it("connects an actual save commit and answer without counting the revision twice", async () => {
    const connected = await connectedSave();
    expect(connected.model().loadedRevision).toBe(1);
    connected.callback.committed("save", 1, 1);
    connected.callback.answer("save", { ok: true, value: null }, 1);
    expect(connected.model().revision).toBe(1);
    expect(connected.model().loadedRevision).toBe(1);
  });

  it("restarts when a successful save answer is cancelled before the brain hears it", async () => {
    const connected = await connectedSave(undefined, false, false, true);
    const { dispatch, opening, lock, effects } = connected;
    expect(connected.model().jobs[0]?.status).toBe("waiting");
    expect(connected.model().loadedRevision).toBe(1);
    dispatch({ type: "reply", generation: 1, now: opening.now, reply: { v: 1, cancel: ["save"] } });
    expect(connected.model().loadedRevision).not.toBe(1);
    dispatch({ type: "message", message: { v: 1, now: opening.now, type: "life", state: "background" } });
    dispatch({ type: "time-up", now: opening.now });
    await lock.release();
    const reacquired = await BrowserStoreLock.acquire(name);
    if (!reacquired) throw new Error("Could not reacquire store");
    store = reacquired;
    dispatch({ type: "message", message: { v: 1, now: opening.now, type: "life", state: "foreground" } });
    dispatch({ type: "lock-acquired", now: opening.now,
      store: { revision: await reacquired.revision(new AbortController().signal), unprovedStarts: 0, inbox: [] }, start: opening.start });
    expect(effects.some((effect) => effect.type === "drop-brain" && effect.generation === 1)).toBe(true);
    expect(connected.model().loadedRevision).toBe(1);
    expect(connected.model().generation).toBe(2);
  });

  it.each(["cancelled", "timed-out"] as const)("restarts after a %s save lands before lock reacquisition", async (error) => {
    const connected = await connectedSave(error);
    const { dispatch, opening, lock, callback, effects } = connected;
    expect(connected.model().loadedRevision).toBe(0);
    dispatch({ type: "message", message: { v: 1, now: opening.now, type: "life", state: "background" } });
    dispatch({ type: "time-up", now: opening.now });
    await lock.release();
    const reacquired = await BrowserStoreLock.acquire(name);
    if (!reacquired) throw new Error("Could not reacquire store");
    store = reacquired;
    const revision = await reacquired.revision(new AbortController().signal);
    dispatch({ type: "message", message: { v: 1, now: opening.now, type: "life", state: "foreground" } });
    dispatch({ type: "lock-acquired", now: opening.now, store: { revision, unprovedStarts: 0, inbox: [] }, start: opening.start });
    expect(effects.some((effect) => effect.type === "drop-brain" && effect.generation === 1)).toBe(true);
    expect(connected.model().generation).toBe(2);
    callback.committed("save", 1, 1);
    callback.answer("save", { ok: true, value: null }, 1);
    expect(connected.model().revision).toBe(1);
    expect(connected.model().loadedRevision).toBe(1);
    expect(connected.model().generation).toBe(2);
    dispatch({ type: "reply", generation: 2, now: opening.now, reply: {
      v: 1, jobs: [{ id: "save", kind: "setting-write", input: { key: "next", value: "next" } }],
    } });
    const next = effects.filter((effect) => effect.type === "start-job" && effect.generation === 2).at(-1);
    expect(next).toBeDefined();
    const runner = new BrowserJobs(reacquired, callback, protocol);
    runner.start(next!.job as BrowserJob, 2);
    callback.started?.("save", 1);
    callback.committed("save", 99, 1);
    callback.settled?.("save", 1);
    await expect.poll(() => connected.model().revision).toBe(2);
    await expect.poll(() => connected.model().loadedRevision).toBe(2);
    expect(await reacquired.revision(new AbortController().signal)).toBe(2);
  });

  it.each(["cancelled", "timed-out"] as const)("waits for the %s save to settle before starting another brain", async (error) => {
    const connected = await connectedSave(error, true);
    expect(connected.model().loadedRevision).toBe(1);
    expect(connected.effects.filter((effect) => effect.type === "send" && effect.generation === 2)).toHaveLength(1);
  });

  it.each(["cancelled", "timed-out"] as const)("waits for a %s save while the lock is being reacquired", async (error) => {
    const connected = await connectedSave(error, false, true);
    await expect.poll(() => connected.model().generation).toBe(2);
    expect(connected.model().loadedRevision).toBe(1);
    expect(connected.effects.some((effect) => effect.type === "drop-brain" && effect.generation === 1)).toBe(true);
  });

  it("tracks start, commit and settlement for every browser store job", async () => {
    const lock = await open();
    const examples = JSON.parse(casesText) as { cases: { steps: { input: Parameters<typeof stepAppHostModel>[1] }[] }[] };
    const opening = examples.cases.flatMap((item) => item.steps).map((step) => step.input)
      .find((input) => input.type === "open" && input.platform === "web" && input.lock === "acquired" && !input.inBack && input.start.link === null);
    if (!opening || opening.type !== "open" || opening.lock !== "acquired") throw new Error("Missing open case");
    let model = newAppHostModel(modelProtocol);
    const effects: { type: string; [key: string]: unknown }[] = [];
    const dispatch = (input: Parameters<typeof stepAppHostModel>[1]) => {
      const result = stepAppHostModel(model, input, modelProtocol);
      model = result.host;
      effects.push(...result.effects);
    };
    dispatch({ ...opening, store: { revision: 0, unprovedStarts: 0, inbox: [] } });
    const saves: BrowserJob[] = [
      { id: "file", kind: "file-write", input: { path: "file", bytes: btoa("value") } },
      { id: "delete", kind: "file-delete", input: { path: "file" } },
      { id: "setting", kind: "setting-write", input: { key: "key", value: true } },
      { id: "key", kind: "key-write", input: { key: "key", bytes: btoa("secret") } },
    ];
    dispatch({ type: "reply", generation: 1, now: opening.now, reply: { v: 1, jobs: saves } });
    expect(effects.filter((effect) => effect.type === "start-job")).toHaveLength(4);
    const bridge = browserJobModelHost(dispatch, () => opening.now, () => {});
    const log: string[] = [];
    const runner = new BrowserJobs(lock, {
      ...bridge,
      started: (id, generation) => { log.push(`start:${id}`); bridge.started?.(id, generation); },
      committed: (id, revision, generation) => { log.push(`commit:${id}:${revision}`); bridge.committed(id, revision, generation); },
      settled: (id, generation) => { log.push(`settled:${id}`); bridge.settled?.(id, generation); },
    }, protocol);
    for (const job of saves) runner.start(job, 1);
    await expect.poll(() => log.filter((entry) => entry.startsWith("settled:"))).toHaveLength(4);
    for (const [index, job] of saves.entries()) {
      expect(log.filter((entry) => entry === `start:${job.id}`)).toHaveLength(1);
      expect(log.filter((entry) => entry === `commit:${job.id}:${index + 1}`)).toHaveLength(1);
      expect(log.filter((entry) => entry === `settled:${job.id}`)).toHaveLength(1);
    }
    expect(model.revision).toBe(4);
    expect(model.loadedRevision).toBe(4);
    expect(await lock.revision(new AbortController().signal)).toBe(4);
  });

  it("settles and refuses a store job if its start callback throws", async () => {
    const lock = await open();
    const calls: string[] = [];
    const runner = new BrowserJobs(lock, {
      started: () => { calls.push("start"); throw new Error("dispatcher failed"); },
      answer: (_id, result) => calls.push(`answer:${result.ok ? "ok" : result.error}`),
      committed: () => calls.push("commit"),
      settled: () => calls.push("settled"),
      report: () => {},
    }, protocol, {}, { "setting-write": 1000 });
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      expect(() => runner.start({ id: "save", kind: "setting-write", input: { key: "key", value: true } }, 1))
        .toThrow("dispatcher failed");
      await vi.advanceTimersByTimeAsync(1000);
      expect(calls).toEqual(["start", "answer:refused", "settled"]);
      expect(await lock.revision(new AbortController().signal)).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it("fails closed if a committed revision cannot be delivered", async () => {
    const lock = await open();
    const answered = deferred<BrowserResult>();
    const calls: string[] = [];
    const runner = new BrowserJobs(lock, {
      started: () => calls.push("start"),
      committed: () => { calls.push("commit"); throw new Error("dispatcher failed"); },
      answer: (_id, result) => { calls.push("answer"); answered.resolve(result); },
      settled: () => calls.push("settled"),
      report: (_id, problems) => calls.push(problems.join()),
    }, protocol);
    runner.start({ id: "save", kind: "setting-write", input: { key: "key", value: true } }, 1);
    expect(await answered.promise).toEqual({ ok: false, error: "damaged" });
    expect(calls).toEqual(["start", "commit", "Could not deliver the committed revision", "answer"]);
    expect(await lock.revision(new AbortController().signal)).toBe(1);
    expect(calls).not.toContain("settled");
  });
it("persists separate files, settings and keys across owners and advances revisions only on writes", async () => {
  let lock = await open();
  const commits: number[] = [];
  let run = jobs(lock, commits);
  expect(await run("file-write", { path: "../a/b", bytes: btoa("first") })).toEqual({ ok: true, value: null });
  expect(await run("file-write", { path: "a/b", bytes: btoa("second") })).toEqual({ ok: true, value: null });
  expect(await run("setting-write", { key: "../a/b", value: { enabled: true } })).toEqual({ ok: true, value: null });
  expect(await run("key-write", { key: "key", bytes: btoa("secret") })).toEqual({ ok: true, value: null });
  expect(await lock.revision(new AbortController().signal)).toBe(4);
  await lock.release();
  lock = (await BrowserStoreLock.acquire(name))!;
  store = lock;
  run = jobs(lock, commits);
  expect(await run("file-read", { path: "../a/b" })).toEqual({ ok: true, value: btoa("first") });
  expect(await run("file-read", { path: "a/b" })).toEqual({ ok: true, value: btoa("second") });
  expect(await run("setting-read", { key: "../a/b" })).toEqual({ ok: true, value: { enabled: true } });
  expect(await run("key-read", { key: "key" })).toEqual({ ok: true, value: btoa("secret") });
  expect(await run("file-delete", { path: "../a/b" })).toEqual({ ok: true, value: null });
  expect(await run("file-read", { path: "../a/b" })).toEqual({ ok: false, error: "missing" });
  expect(await lock.revision(new AbortController().signal)).toBe(5);
  expect(commits).toEqual([1, 2, 3, 4, 5]);
});

it("creates the blob directory on the first file write", async () => {
  const root = await navigator.storage.getDirectory();
  const isolatedName = `browser-vitest-root-${crypto.randomUUID()}`;
  const isolated = await root.getDirectoryHandle(isolatedName, { create: true });
  const getDirectory = vi.spyOn(navigator.storage, "getDirectory").mockResolvedValue(isolated);
  try {
    const lock = await open();
    const run = jobs(lock);
    expect(await run("file-write", { path: "first", bytes: btoa("contents") })).toEqual({ ok: true, value: null });
    expect(await run("file-read", { path: "first" })).toEqual({ ok: true, value: btoa("contents") });
    await lock.release();
  } finally {
    await store?.release();
    getDirectory.mockRestore();
    await root.removeEntry(isolatedName, { recursive: true });
  }
});

it("does not read the master key for file or setting reads", async () => {
  const lock = await open();
  const run = jobs(lock);
  expect(await run("file-write", { path: "file", bytes: btoa("contents") })).toEqual({ ok: true, value: null });
  expect(await run("setting-write", { key: "setting", value: true })).toEqual({ ok: true, value: null });
  expect(await run("key-write", { key: "key", bytes: btoa("secret") })).toEqual({ ok: true, value: null });
  const get = vi.spyOn(IDBObjectStore.prototype, "get");
  expect(await run("file-read", { path: "file" })).toEqual({ ok: true, value: btoa("contents") });
  expect(await run("setting-read", { key: "setting" })).toEqual({ ok: true, value: true });
  expect(get.mock.calls.some(([key]) => key === "master")).toBe(false);
  expect(await run("key-read", { key: "key" })).toEqual({ ok: true, value: btoa("secret") });
  expect(get.mock.calls.some(([key]) => key === "master")).toBe(true);
});

it("rejects a stopped job before interpreting its kind", async () => {
  const lock = await open();
  const controller = new AbortController();
  controller.abort();
  await expect(lock.perform({ id: "stopped", kind: "unknown", input: {} }, controller.signal))
    .rejects.toMatchObject({ reason: "cancelled" });
});

it("excludes another owner until release and supports an aborted acquisition", async () => {
  const lock = await open();
  expect(await BrowserStoreLock.acquire(name)).toBeNull();
  const controller = new AbortController();
  controller.abort();
  await expect(BrowserStoreLock.acquire(name, true, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  const waiting = BrowserStoreLock.acquire(name, true);
  await expect.poll(async () => (await navigator.locks.query()).pending?.some((item) => item.name === `ouro-app:${name}`)).toBe(true);
  await lock.release();
  store = await waiting;
  expect(store).not.toBeNull();
  expect(await jobs(store!)("setting-write", { key: "owner", value: "next" })).toEqual({ ok: true, value: null });
});

it("aborts an in-flight transaction without committing its setting or revision", async () => {
  const lock = await open();
  const put = IDBObjectStore.prototype.put;
  let runner: BrowserJobs;
  try {
    const answer = new Promise<BrowserResult>((resolve) => {
      runner = new BrowserJobs(lock, { answer: (_id, result) => resolve(result), committed: () => {}, report: () => {} }, protocol);
      IDBObjectStore.prototype.put = function (value, key) {
        const request = put.call(this, value, key);
        if (key === "setting:cancel") runner.cancel("cancel", 1);
        return request;
      };
      runner.start({ id: "cancel", kind: "setting-write", input: { key: "cancel", value: "never" } }, 1);
    });
    expect(await answer).toEqual({ ok: false, error: "cancelled" });
    await lock.release();
  } finally {
    IDBObjectStore.prototype.put = put;
  }
  store = await BrowserStoreLock.acquire(name);
  expect(store).not.toBeNull();
  expect(await jobs(store!)("setting-read", { key: "cancel" })).toEqual({ ok: false, error: "missing" });
  expect(await store!.revision(new AbortController().signal)).toBe(0);
});

it("rejects a damaged revision without writing the setting", async () => {
  const lock = await open();
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(`ouro-app:${name}`);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("data", "readwrite");
      tx.objectStore("data").put(-1, "revision");
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
  const run = jobs(lock);
  expect(await run("setting-write", { key: "key", value: "value" })).toEqual({ ok: false, error: "damaged" });
  expect(await run("setting-read", { key: "key" })).toEqual({ ok: false, error: "missing" });
});

it("answers cancellation once while a new generation can reuse the job id", async () => {
  const lock = await open();
  const answers: { generation: number; result: BrowserResult }[] = [];
  let finish!: (value: string) => void;
  let completed!: () => void;
  const done = new Promise<void>((resolve) => { completed = resolve; });
  const runner = new BrowserJobs(lock, {
    answer: (_id, result, generation) => {
      answers.push({ generation, result });
      if (answers.length === 2) completed();
    },
    committed: () => {},
    report: () => {},
  }, protocol, { slow: () => new Promise((resolve) => { finish = resolve; }) });
  const job = { id: "same", kind: "action", input: { name: "slow", input: null } };
  runner.start(job, 1);
  expect(() => runner.start(job, 1)).toThrow();
  runner.start(job, 2);
  runner.cancel("same", 2);
  finish("late");
  runner.cancel("same", 1);
  await done;
  expect(answers).toEqual([
    { generation: 2, result: { ok: false, error: "cancelled" } },
    { generation: 1, result: { ok: false, error: "cancelled" } },
  ]);
});

it("removes an aborted waiter without releasing the current owner", async () => {
  const lock = await open();
  const controller = new AbortController();
  const waiting = BrowserStoreLock.acquire(name, true, controller.signal);
  const rejected = expect(waiting).rejects.toMatchObject({ name: "AbortError" });
  await expect.poll(async () => (await navigator.locks.query()).pending?.some((item) => item.name === `ouro-app:${name}`)).toBe(true);
  controller.abort();
  await rejected;
  expect(await BrowserStoreLock.acquire(name, false, new AbortController().signal)).toBeNull();
  expect(await jobs(lock)("setting-write", { key: "still-owned", value: true })).toEqual({ ok: true, value: null });
  await lock.release();
  await lock.release();
  await expect(jobs(lock)("setting-write", { key: "after-release", value: true })).resolves.toEqual({ ok: false, error: "cancelled" });
  store = await BrowserStoreLock.acquire(name);
  expect(await jobs(store!)("setting-read", { key: "after-release" })).toEqual({ ok: false, error: "missing" });
  expect(await store!.revision(new AbortController().signal)).toBe(1);
});

it.each(["cancelled", "timed-out"] as const)("keeps the lock until a %s prepared file is cleaned up", async (error) => {
  const lock = await open();
  const commits: number[] = [];
  expect(await jobs(lock, commits)("file-write", { path: "file", bytes: btoa("old") })).toEqual({ ok: true, value: null });
  const before = await blobNames();
  const prepared = deferred<void>();
  const resume = deferred<void>();
  const close = FileSystemWritableFileStream.prototype.close;
  vi.spyOn(FileSystemWritableFileStream.prototype, "close").mockImplementation(async function (this: FileSystemWritableFileStream) {
    await close.call(this);
    prepared.resolve();
    await resume.promise;
  });
  const answers: BrowserResult[] = [];
  const answered = deferred<BrowserResult>();
  const runner = new BrowserJobs(lock, {
    answer: (_id, result) => { answers.push(result); answered.resolve(result); },
    committed: (_id, revision) => commits.push(revision),
    report: () => {},
  }, protocol, {}, { "file-write": 1000 });
  // Hold only the job deadline; OPFS and IndexedDB keep their native scheduling.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  let releasing: Promise<void> | undefined;
  try {
    runner.start({ id: "prepared", kind: "file-write", input: { path: "file", bytes: btoa("new") } }, 1);
    await prepared.promise;
    expect(await blobNames()).toHaveLength(2);
    if (error === "cancelled") runner.cancel("prepared", 1);
    else await vi.advanceTimersByTimeAsync(1000);
    expect(await answered.promise).toEqual({ ok: false, error });
    vi.useRealTimers();
    releasing = lock.release();
    expect(await BrowserStoreLock.acquire(name)).toBeNull();
    resume.resolve();
    await releasing;
    expect(await blobNames()).toEqual(before);
    expect(answers).toEqual([{ ok: false, error }]);
    expect(commits).toEqual([1]);
    store = await BrowserStoreLock.acquire(name);
    expect(await jobs(store!)("file-read", { path: "file" })).toEqual({ ok: true, value: btoa("old") });
    expect(await store!.revision(new AbortController().signal)).toBe(1);
  } finally {
    vi.useRealTimers();
    resume.resolve();
    await releasing;
  }
});

it("retains replaced blobs for earlier reads and holds release through their removal", async () => {
  const lock = await open();
  const run = jobs(lock);
  expect(await run("file-write", { path: "file", bytes: btoa("old") })).toEqual({ ok: true, value: null });
  const [old] = await blobNames();
  const started = deferred<void>();
  const resumeRead = deferred<void>();
  const removing = deferred<void>();
  const resumeRemoval = deferred<void>();
  const getFile = FileSystemFileHandle.prototype.getFile;
  vi.spyOn(FileSystemFileHandle.prototype, "getFile").mockImplementationOnce(async function (this: FileSystemFileHandle) {
    started.resolve();
    await resumeRead.promise;
    return getFile.call(this);
  });
  const remove = FileSystemDirectoryHandle.prototype.removeEntry;
  vi.spyOn(FileSystemDirectoryHandle.prototype, "removeEntry").mockImplementation(async function (this: FileSystemDirectoryHandle, entry, options) {
    if (entry === old) {
      removing.resolve();
      await resumeRemoval.promise;
    }
    return remove.call(this, entry, options);
  });
  let releasing: Promise<void> | undefined;
  try {
    const reading = run("file-read", { path: "file" });
    await started.promise;
    expect(await run("file-write", { path: "file", bytes: btoa("new") })).toEqual({ ok: true, value: null });
    expect(await run("file-read", { path: "file" })).toEqual({ ok: true, value: btoa("new") });
    expect(await blobNames()).toContain(old);
    releasing = lock.release();
    expect(await BrowserStoreLock.acquire(name)).toBeNull();
    resumeRead.resolve();
    expect(await reading).toEqual({ ok: false, error: "cancelled" });
    await removing.promise;
    expect(await BrowserStoreLock.acquire(name)).toBeNull();
    resumeRemoval.resolve();
    await releasing;
    expect(await blobNames()).toHaveLength(1);
    expect(await blobNames()).not.toContain(old);
    store = await BrowserStoreLock.acquire(name);
    expect(await jobs(store!)("file-delete", { path: "file" })).toEqual({ ok: true, value: null });
    await expect.poll(blobNames).toEqual([]);
    expect(await jobs(store!)("file-delete", { path: "file" })).toEqual({ ok: false, error: "missing" });
    expect(await store!.revision(new AbortController().signal)).toBe(3);
  } finally {
    resumeRead.resolve();
    resumeRemoval.resolve();
    await releasing;
  }
});

it("sweeps orphan blobs before new writes and holds release until cleanup finishes", async () => {
  let lock = await open();
  expect(await jobs(lock)("file-write", { path: "kept", bytes: btoa("kept") })).toEqual({ ok: true, value: null });
  const dir = await directory();
  await dir.getFileHandle("orphan", { create: true });
  await lock.release();
  const listing = deferred<void>();
  const resumeList = deferred<void>();
  const removing = deferred<void>();
  const resumeRemoval = deferred<void>();
  const keys = FileSystemDirectoryHandle.prototype.keys;
  vi.spyOn(FileSystemDirectoryHandle.prototype, "keys").mockImplementationOnce(async function* (this: FileSystemDirectoryHandle): AsyncGenerator<string, undefined, unknown> {
    listing.resolve();
    await resumeList.promise;
    yield* keys.call(this);
    return undefined;
  });
  const remove = FileSystemDirectoryHandle.prototype.removeEntry;
  vi.spyOn(FileSystemDirectoryHandle.prototype, "removeEntry").mockImplementation(async function (this: FileSystemDirectoryHandle, entry, options) {
    if (entry === "orphan") {
      removing.resolve();
      await resumeRemoval.promise;
    }
    return remove.call(this, entry, options);
  });
  let releasing: Promise<void> | undefined;
  try {
    lock = (await BrowserStoreLock.acquire(name))!;
    store = lock;
    const writing = jobs(lock)("file-write", { path: "new", bytes: btoa("new") });
    await listing.promise;
    expect(await jobs(lock)("file-read", { path: "kept" })).toEqual({ ok: true, value: btoa("kept") });
    expect(await blobNames()).toHaveLength(2);
    resumeList.resolve();
    expect(await writing).toEqual({ ok: true, value: null });
    await removing.promise;
    releasing = lock.release();
    expect(await BrowserStoreLock.acquire(name)).toBeNull();
    resumeRemoval.resolve();
    await releasing;
    expect(await blobNames()).toHaveLength(2);
    expect(await blobNames()).not.toContain("orphan");
    store = await BrowserStoreLock.acquire(name);
    expect(await jobs(store!)("file-read", { path: "kept" })).toEqual({ ok: true, value: btoa("kept") });
    expect(await jobs(store!)("file-read", { path: "new" })).toEqual({ ok: true, value: btoa("new") });
  } finally {
    resumeList.resolve();
    resumeRemoval.resolve();
    await releasing;
  }
});

it.each([null, 1.5, Number.MAX_SAFE_INTEGER])("does not write or advance an invalid or exhausted revision of %s", async (revision) => {
  const lock = await open();
  await putData("revision", revision);
  const commits: number[] = [];
  expect(await jobs(lock, commits)("setting-write", { key: "key", value: true })).toEqual({
    ok: false, error: revision === Number.MAX_SAFE_INTEGER ? "refused" : "damaged",
  });
  expect(await jobs(lock)("setting-read", { key: "key" })).toEqual({ ok: false, error: "missing" });
  expect(commits).toEqual([]);
  if (revision === Number.MAX_SAFE_INTEGER) expect(await lock.revision(new AbortController().signal)).toBe(revision);
  else await expect(lock.revision(new AbortController().signal)).rejects.toMatchObject({ reason: "damaged" });
});

it.each(["1", -1, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1])("rejects a stored revision that is not a safe nonnegative integer: %s", async (revision) => {
  const lock = await open();
  await putData("revision", revision);
  const commits: number[] = [];
  await expect(lock.revision(new AbortController().signal)).rejects.toMatchObject({ reason: "damaged" });
  expect(await jobs(lock, commits)("setting-write", { key: "key", value: true })).toEqual({ ok: false, error: "damaged" });
  expect(await jobs(lock)("setting-read", { key: "key" })).toEqual({ ok: false, error: "missing" });
  expect(commits).toEqual([]);
});

it.each([0, Number.MAX_SAFE_INTEGER - 1])("reads and advances the valid revision %s", async (revision) => {
  const lock = await open();
  await putData("revision", revision);
  const commits: number[] = [];
  expect(await lock.revision(new AbortController().signal)).toBe(revision);
  expect(await jobs(lock, commits)("setting-write", { key: "key", value: true })).toEqual({ ok: true, value: null });
  expect(await lock.revision(new AbortController().signal)).toBe(revision + 1);
  expect(commits).toEqual([revision + 1]);
});

it("normalizes a damaged delete revision before checking the answer and preserves missing and refused", async () => {
  const lock = await open();
  const checked: BrowserResult[] = [];
  const reports: string[][] = [];
  const result = deferred<BrowserResult>();
  const runner = new BrowserJobs(lock, {
    answer: (_id, answer) => result.resolve(answer),
    committed: () => {},
    report: (_id, problems) => reports.push(problems),
  }, {
    ...protocol,
    checkMessage: (message, job) => {
      checked.push((message as { result: BrowserResult }).result);
      return protocol.checkMessage(message, job);
    },
  });
  await putData("revision", null);
  runner.start({ id: "damaged-delete", kind: "file-delete", input: { path: "file" } }, 1);
  expect(await result.promise).toEqual({ ok: false, error: "refused" });
  expect(checked).toEqual([{ ok: false, error: "refused" }]);
  expect(reports).toEqual([]);

  await putData("revision", 0);
  expect(await jobs(lock)("file-delete", { path: "file" })).toEqual({ ok: false, error: "missing" });
  await putData("revision", Number.MAX_SAFE_INTEGER);
  expect(await jobs(lock)("file-delete", { path: "file" })).toEqual({ ok: false, error: "refused" });
});

it("preserves a blocked database as a locked file-delete answer", async () => {
  name = `browser-vitest-${crypto.randomUUID()}`;
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const opening = indexedDB.open(`ouro-app:${name}`, 1);
    opening.onsuccess = () => resolve(opening.result);
    opening.onerror = () => reject(opening.error);
  });
  const openDatabase = indexedDB.open.bind(indexedDB);
  const opening = vi.spyOn(indexedDB, "open").mockImplementation((database, version) =>
    openDatabase(database, database === `ouro-app:${name}` && version === 1 ? 2 : version));
  try {
    store = await BrowserStoreLock.acquire(name);
    expect(store).not.toBeNull();
    expect(await jobs(store!)("file-delete", { path: "file" })).toEqual({ ok: false, error: "locked" });
  } finally {
    opening.mockRestore();
    db.close();
  }
});

it("preserves cancellation when a file-delete starts after its store is released", async () => {
  const lock = await open();
  await lock.release();
  expect(await jobs(lock)("file-delete", { path: "file" })).toEqual({ ok: false, error: "cancelled" });
});

it("rejects a failed IndexedDB request without committing and permits a later write", async () => {
  const lock = await open();
  await putData("revision", 2);
  const get = IDBObjectStore.prototype.get;
  const failedGet = vi.spyOn(IDBObjectStore.prototype, "get").mockImplementation(function (this: IDBObjectStore, key) {
    if (key === "revision") return this.add(3, "revision");
    return get.call(this, key);
  });
  const commits: number[] = [];
  expect(await jobs(lock, commits)("setting-write", { key: "key", value: "failed" })).toEqual({ ok: false, error: "damaged" });
  failedGet.mockRestore();
  expect(await lock.revision(new AbortController().signal)).toBe(2);
  expect(await jobs(lock)("setting-read", { key: "key" })).toEqual({ ok: false, error: "missing" });
  expect(await jobs(lock, commits)("setting-write", { key: "key", value: "saved" })).toEqual({ ok: true, value: null });
  expect(await jobs(lock)("setting-read", { key: "key" })).toEqual({ ok: true, value: "saved" });
  expect(commits).toEqual([3]);
});

it("cleans a file prepared with invalid bytes or a failed revision without poisoning later writes", async () => {
  const lock = await open();
  const run = jobs(lock);
  expect(await run("file-write", { path: "kept", bytes: btoa("old") })).toEqual({ ok: true, value: null });
  const before = await blobNames();
  expect(await run("file-write", { path: "kept", bytes: "%%%" })).toEqual({ ok: false, error: "refused" });
  await expect(lock.perform({ id: "bad-bytes", kind: "file-write", input: { path: "kept", bytes: "%%%" } }, new AbortController().signal)).rejects.toMatchObject({ reason: "damaged" });
  await putData("revision", null);
  expect(await run("file-write", { path: "kept", bytes: btoa("failed") })).toEqual({ ok: false, error: "damaged" });
  expect(await blobNames()).toEqual(before);
  expect(await run("file-read", { path: "kept" })).toEqual({ ok: true, value: btoa("old") });
  await putData("revision", 1);
  expect(await run("file-write", { path: "kept", bytes: btoa("new") })).toEqual({ ok: true, value: null });
  expect(await run("file-read", { path: "kept" })).toEqual({ ok: true, value: btoa("new") });
  await expect.poll(blobNames).toHaveLength(1);
  await (await directory()).removeEntry((await blobNames())[0]!);
  expect(await run("file-read", { path: "kept" })).toEqual({ ok: false, error: "damaged" });
});

it("reports committed revisions even when cancellation arrives before the completion callback", async () => {
  const lock = await open();
  const descriptor = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, "oncomplete")!;
  const reached = deferred<void>();
  let deliver!: () => void;
  let saving: IDBTransaction | undefined;
  const put = IDBObjectStore.prototype.put;
  vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (this: IDBObjectStore, value, key) {
    if (key === "setting:late") saving = this.transaction;
    return put.call(this, value, key);
  });
  const log: unknown[] = [];
  const runner = new BrowserJobs(lock, {
    answer: (id, result, generation) => log.push({ answer: id, result, generation }),
    committed: (id, revision, generation) => log.push({ committed: id, revision, generation }),
    report: () => {},
  }, protocol);
  Object.defineProperty(IDBTransaction.prototype, "oncomplete", {
    ...descriptor,
    set(handler: (this: IDBTransaction, event: Event) => void) {
      descriptor.set!.call(this, function (this: IDBTransaction, event: Event) {
        if (this !== saving) { handler.call(this, event); return; }
        deliver = () => handler.call(this, event);
        runner.cancel("save", 1);
        reached.resolve();
      });
    },
  });
  let releasing: Promise<void> | undefined;
  try {
    runner.start({ id: "save", kind: "setting-write", input: { key: "late", value: "landed" } }, 1);
    await reached.promise;
    releasing = lock.release().then(() => { log.push("released"); });
    expect(await BrowserStoreLock.acquire(name)).toBeNull();
    deliver();
    await releasing;
    expect(log).toEqual([
      { answer: "save", result: { ok: false, error: "cancelled" }, generation: 1 },
      { committed: "save", revision: 1, generation: 1 },
      "released",
    ]);
    store = await BrowserStoreLock.acquire(name);
    expect(await jobs(store!)("setting-read", { key: "late" })).toEqual({ ok: true, value: "landed" });
    expect(await store!.revision(new AbortController().signal)).toBe(1);
  } finally {
    Object.defineProperty(IDBTransaction.prototype, "oncomplete", descriptor);
    deliver?.();
    await releasing;
  }
});

it("aborts timed-out actions once and ignores their late result and repeated cancellation", async () => {
  const lock = await open();
  const late = deferred<string>();
  const ended = deferred<void>();
  const answers: BrowserResult[] = [];
  const reports: string[][] = [];
  let signal!: AbortSignal;
  const runner = new BrowserJobs(lock, {
    answer: (_id, result) => answers.push(result),
    committed: () => {},
    report: (_id, problems) => reports.push(problems),
  }, protocol, { slow: async (_input, active) => {
    signal = active;
    try { return await late.promise; } finally { ended.resolve(); }
  } }, { action: 1000 });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    runner.start({ id: "slow", kind: "action", input: { name: "slow", input: null } }, 1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(signal.aborted).toBe(true);
    expect(answers).toEqual([{ ok: false, error: "timed-out" }]);
    runner.cancel("slow", 1);
    runner.cancel("absent", 1);
    late.resolve("late");
    await ended.promise;
    await vi.runAllTimersAsync();
    expect(answers).toEqual([{ ok: false, error: "timed-out" }]);
    expect(reports).toEqual([]);
    expect(() => runner.start({ id: "slow", kind: "random", input: { count: 1 } }, 1)).toThrow(/already started/);
    expect(() => runner.start({ id: "old", kind: "random", input: { count: 1 } }, 0)).toThrow(RangeError);
  } finally {
    late.resolve("late");
    vi.useRealTimers();
  }
});

it("validates deadlines and advertises only namespaced app jobs", async () => {
  const lock = await open();
  const host: BrowserJobHost = { answer: () => {}, committed: () => {}, report: () => {} };
  for (const timeLimits of [{ action: 0 }, { action: -1 }, { action: NaN }, { action: Infinity }, { action: 2 ** 31 }, { "App.absent": 5 }]) {
    expect(() => new BrowserJobs(lock, host, protocol, {}, timeLimits)).toThrow(RangeError);
  }
  const runner = new BrowserJobs(lock, host, protocol, {}, { "App.echo": 1, action: 2 ** 31 - 1 }, {
    "App.echo": async (input) => input,
    "App.": async () => null,
    other: async () => null,
  });
  expect(runner.capabilities()).toContain("App.echo");
  expect(runner.capabilities()).not.toContain("App.");
  expect(runner.capabilities()).not.toContain("other");
});

it("runs app jobs and rejects inherited actions, malformed jobs and invalid handler results", async () => {
  const lock = await open();
  const answers: { id: string; result: BrowserResult; generation: number }[] = [];
  const reports: { id: string; problems: string[]; generation: number }[] = [];
  const runner = new BrowserJobs(lock, {
    answer: (id, result, generation) => answers.push({ id, result, generation }),
    committed: () => {},
    report: (id, problems, generation) => reports.push({ id, problems, generation }),
  }, protocol, { invalid: async () => undefined as unknown as BrowserJob["input"] }, {}, { "App.echo": async (input) => input });
  runner.start({ id: "echo", kind: "App.echo", input: { text: "value" } }, 1);
  runner.start({ id: "inherited", kind: "action", input: { name: "toString", input: null } }, 1);
  runner.start({ id: "unknown", kind: "App.absent", input: null }, 1);
  runner.start({ id: "malformed", kind: "random", input: { count: "bad" } }, 1);
  runner.start({ id: "invalid", kind: "action", input: { name: "invalid", input: null } }, 1);
  await expect.poll(() => answers.length).toBe(5);
  expect(answers).toEqual(expect.arrayContaining([
    { id: "echo", result: { ok: true, value: { text: "value" } }, generation: 1 },
    { id: "inherited", result: { ok: false, error: "unsupported" }, generation: 1 },
    { id: "unknown", result: { ok: false, error: "unsupported" }, generation: 1 },
    { id: "malformed", result: { ok: false, error: "refused" }, generation: 1 },
    { id: "invalid", result: { ok: false, error: "refused" }, generation: 1 },
  ]));
  expect(reports).toEqual([{ id: "invalid", problems: expect.any(Array), generation: 1 }]);
  expect(reports[0]!.problems.length).toBeGreaterThan(0);
});

it("reports a result checker failure and answers the job refused", async () => {
  const lock = await open();
  const answers: unknown[] = [];
  const reports: unknown[] = [];
  const checked = deferred<void>();
  const runner = new BrowserJobs(lock, {
    answer: (id, result, generation) => answers.push({ id, result, generation }),
    committed: () => {},
    report: (id, problems, generation) => { reports.push({ id, problems, generation }); checked.resolve(); },
  }, { ...protocol, checkMessage: () => { throw new Error("checker failed"); } }, {
    echo: async (input) => input,
  });
  runner.start({ id: "checked", kind: "action", input: { name: "echo", input: "value" } }, 4);
  await checked.promise;
  expect(answers).toEqual([{ id: "checked", result: { ok: false, error: "refused" }, generation: 4 }]);
  expect(reports).toEqual([{ id: "checked", problems: ["The result could not be checked: Error: checker failed"], generation: 4 }]);
});

it.each([
  ["NotFoundError", "damaged"],
  ["NotAllowedError", "refused"],
  ["SecurityError", "refused"],
  ["QuotaExceededError", "refused"],
  ["UnknownError", "damaged"],
] as const)("maps an action's %s to %s", async (name, expected) => {
  const lock = await open();
  const result = deferred<BrowserResult>();
  const runner = new BrowserJobs(lock, {
    answer: (_id, answer) => result.resolve(answer),
    committed: () => {},
    report: () => {},
  }, protocol, { fail: async () => { throw new DOMException("failure", name); } });
  runner.start({ id: "failure", kind: "action", input: { name: "fail", input: null } }, 1);
  expect(await result.promise).toEqual({ ok: false, error: expected });
});

it.each([[true, "refused"], [false, "offline"]] as const)("reports a failed request while online=%s as %s", async (online, expected) => {
  const lock = await open();
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("network failure"));
  expect(await jobs(lock)("request", {
    url: "https://example.com/", method: "GET", headers: {}, retryable: false,
  })).toEqual({ ok: false, error: expected });
});
