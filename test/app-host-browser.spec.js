/* eslint-disable no-undef -- Playwright evaluates these functions in the browser. */
import { test, expect } from "@playwright/test";

async function setup(page, name) {
  await page.goto("/test/fixtures/app-host/browser.html");
  await page.evaluate(async (storeName) => {
    const path = "/registry/ouro/lib/ouro/app-host-browser.ts";
    globalThis.platform = await import(path);
    const protocolPath = "/test/fixtures/app-host/core-v1.17.27/src/app-host.mts";
    const core = await import(protocolPath);
    globalThis.protocol = { version: core.APP_HOST_VERSION, checkReplyPart: core.replyProblems, checkMessage: core.messageProblems };
    globalThis.hostOf = (answer, more = {}) => ({ answer, committed() {}, report() {}, ...more });
    globalThis.storeName = storeName;
    globalThis.commits = [];
    globalThis.blobs = async (store = storeName) => {
      const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(store)));
      const folder = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
      const dir = await (await (await navigator.storage.getDirectory()).getDirectoryHandle("ouro-app-blobs")).getDirectoryHandle(folder);
      const names = [];
      for await (const name of dir.keys()) names.push(name);
      return names.sort();
    };
    globalThis.openStore = async () => {
      globalThis.store = await globalThis.platform.BrowserStoreLock.acquire(storeName);
      return !!globalThis.store;
    };
    globalThis.runJob = (kind, input, id = crypto.randomUUID()) => new Promise((resolve) => {
      const runner = new globalThis.platform.BrowserJobs(globalThis.store, hostOf((_id, result) => resolve(result), {
        committed: (_id, revision) => globalThis.commits.push(revision),
      }), globalThis.protocol);
      runner.start({ id, kind, input }, 1);
    });
  }, name);
}

test("durable files, settings, encrypted keys and revision stay separate", async ({ page }) => {
  const name = `browser-test-${crypto.randomUUID()}`;
  await setup(page, name);
  expect(await page.evaluate(() => openStore())).toBe(true);
  const result = await page.evaluate(async () => {
    const a = { path: "../a/b", bytes: btoa("first") };
    const b = { path: "a/b", bytes: btoa("second") };
    const writes = [
      await runJob("file-write", a),
      await runJob("file-write", b),
      await runJob("setting-write", { key: "../a/b", value: { enabled: true } }),
      ...(await Promise.all([
        runJob("key-write", { key: "one", bytes: btoa("secret-one") }),
        runJob("key-write", { key: "two", bytes: btoa("secret-two") }),
      ])),
    ];
    const revision = await store.revision(new AbortController().signal);
    await store.release();
    await openStore();
    const reads = await Promise.all([
      runJob("file-read", { path: a.path }), runJob("file-read", { path: b.path }),
      runJob("setting-read", { key: "../a/b" }), runJob("key-read", { key: "one" }),
      runJob("key-read", { key: "two" }), runJob("file-read", { path: "absent" }),
    ]);
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open(`ouro-app:${storeName}`);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const tx = db.transaction("data");
    const values = await Promise.all(["master", "key:one", "file:../a/b"].map((key) => new Promise((resolve, reject) => {
      const req = tx.objectStore("data").get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    })));
    db.close();
    const keyIsHidden = values[0] instanceof CryptoKey && !values[0].extractable;
    const ciphertext = new Uint8Array(values[1].bytes);
    const encrypted = !new TextDecoder().decode(ciphertext).includes("secret-one");
    const opaquePath = values[2] !== a.path && !values[2].includes("/");
    const removed = await runJob("file-delete", { path: a.path });
    const deleted = await runJob("file-read", { path: a.path });
    const revisionAfter = await store.revision(new AbortController().signal);
    await store.release();
    return { commits, writes, revision, reads, keyIsHidden, encrypted, opaquePath, removed, deleted, revisionAfter };
  });
  expect(result.commits).toEqual([1, 2, 3, 4, 5, 6]);
  expect(result.writes).toEqual(Array(5).fill({ ok: true, value: null }));
  expect(result.revision).toBe(5);
  expect(result.reads).toEqual([
    { ok: true, value: btoa("first") }, { ok: true, value: btoa("second") },
    { ok: true, value: { enabled: true } }, { ok: true, value: btoa("secret-one") },
    { ok: true, value: btoa("secret-two") }, { ok: false, error: "missing" },
  ]);
  expect(result).toMatchObject({ keyIsHidden: true, encrypted: true, opaquePath: true, removed: { ok: true, value: null }, deleted: { ok: false, error: "missing" }, revisionAfter: 6 });
});

test("two tabs never hold the same lock, and releasing lets a waiter proceed", async ({ context, page }) => {
  const name = `browser-test-${crypto.randomUUID()}`;
  const other = await context.newPage();
  await Promise.all([setup(page, name), setup(other, name)]);
  expect(await page.evaluate(async () => {
    store = await platform.BrowserStoreLock.acquire(storeName, false, new AbortController().signal);
    return !!store;
  })).toBe(true);
  expect(await other.evaluate(async () => platform.BrowserStoreLock.acquire(storeName, false, new AbortController().signal))).toBe(null);
  expect(await other.evaluate(async () => {
    const controller = new AbortController();
    controller.abort();
    try { await platform.BrowserStoreLock.acquire(storeName, false, controller.signal); return false; }
    catch (error) { return error.name === "AbortError"; }
  })).toBe(true);
  await other.evaluate(() => {
    globalThis.waiting = platform.BrowserStoreLock.acquire(storeName, true).then((lock) => { globalThis.store = lock; return !!lock; });
  });
  expect(await other.evaluate(async () => (await navigator.locks.query()).pending.some((lock) => lock.name === `ouro-app:${storeName}`))).toBe(true);
  await page.evaluate(() => store.release());
  expect(await other.evaluate(() => waiting)).toBe(true);
  expect(await other.evaluate(() => runJob("setting-write", { key: "k", value: "after" }))).toEqual({ ok: true, value: null });
  await other.evaluate(() => store.release());
  await other.close();
});

test("cancellation aborts a pending transaction and cannot save after lock release", async ({ context, page }) => {
  const name = `browser-test-${crypto.randomUUID()}`;
  const other = await context.newPage();
  await Promise.all([setup(page, name), setup(other, name)]);
  await page.evaluate(() => openStore());
  const result = await page.evaluate(async () => {
    const answers = [];
    let answerReceived;
    const answered = new Promise((resolve) => { answerReceived = resolve; });
    const runner = new platform.BrowserJobs(store, hostOf((id, result) => { answers.push({ id, result }); answerReceived(); }), protocol);
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      const result = original.call(this, value, key);
      if (key === "setting:cancel") runner.cancel("cancel", 1);
      return result;
    };
    runner.start({ id: "cancel", kind: "setting-write", input: { key: "cancel", value: "never" } }, 1);
    await answered;
    await store.release();
    IDBObjectStore.prototype.put = original;
    return answers;
  });
  expect(result).toEqual([{ id: "cancel", result: { ok: false, error: "cancelled" } }]);
  expect(await other.evaluate(() => openStore())).toBe(true);
  expect(await other.evaluate(() => runJob("setting-read", { key: "cancel" }))).toEqual({ ok: false, error: "missing" });
  expect(await other.evaluate(() => store.revision(new AbortController().signal))).toBe(0);
  await other.evaluate(() => store.release());
  await other.close();
});

test("the lock stays held until an aborted transaction has settled", async ({ context, page }) => {
  const name = `browser-test-${crypto.randomUUID()}`;
  const other = await context.newPage();
  await Promise.all([setup(page, name), setup(other, name)]);
  await page.evaluate(() => openStore());
  await page.evaluate(() => {
    const descriptor = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, "onabort");
    Object.defineProperty(IDBTransaction.prototype, "onabort", {
      configurable: true,
      get: descriptor.get,
      set(handler) {
        descriptor.set.call(this, function (event) {
          globalThis.deliverAbort = () => handler.call(this, event);
        });
      },
    });
    const runner = new platform.BrowserJobs(store, hostOf(() => {}), protocol);
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      const request = put.call(this, value, key);
      if (key === "setting:held") runner.cancel("held", 1);
      return request;
    };
    runner.start({ id: "held", kind: "setting-write", input: { key: "held", value: true } }, 1);
  });
  await expect.poll(() => page.evaluate(() => typeof globalThis.deliverAbort === "function")).toBe(true);
  await page.evaluate(() => { globalThis.releasing = store.release(); });
  expect(await other.evaluate(() => openStore())).toBe(false);
  await page.evaluate(async () => { deliverAbort(); await releasing; });
  expect(await other.evaluate(() => openStore())).toBe(true);
  expect(await other.evaluate(() => runJob("setting-read", { key: "held" }))).toEqual({ ok: false, error: "missing" });
  await other.evaluate(() => store.release());
  await other.close();
});

test("a stopped prepared file and a closed tab cannot replace the last committed file", async ({ context, page }) => {
  const name = `browser-test-${crypto.randomUUID()}`;
  const other = await context.newPage();
  await Promise.all([setup(page, name), setup(other, name)]);
  await page.evaluate(() => openStore());
  expect(await page.evaluate(() => runJob("file-write", { path: "file", bytes: btoa("old") }))).toEqual({ ok: true, value: null });
  const filesBefore = await page.evaluate(() => blobs());
  await page.evaluate(() => {
    const original = FileSystemWritableFileStream.prototype.close;
    FileSystemWritableFileStream.prototype.close = async function () {
      await original.call(this);
      await new Promise((resolve) => { globalThis.resumePrepared = resolve; globalThis.prepared = true; });
    };
    globalThis.answers = [];
    globalThis.runner = new platform.BrowserJobs(store, hostOf((id, result) => answers.push({ id, result })), protocol);
    runner.start({ id: "stopped", kind: "file-write", input: { path: "file", bytes: btoa("new") } }, 1);
  });
  await expect.poll(() => page.evaluate(() => !!globalThis.prepared)).toBe(true);
  await page.evaluate(() => { runner.cancel("stopped", 1); globalThis.releasing = store.release(); });
  // The prepared file is still there, so the lock is too.
  expect(await other.evaluate(() => openStore())).toBe(false);
  await page.evaluate(async () => { resumePrepared(); await releasing; });
  expect(await page.evaluate(() => blobs())).toEqual(filesBefore);
  expect(await other.evaluate(() => openStore())).toBe(true);
  expect(await other.evaluate(() => runJob("file-read", { path: "file" }))).toEqual({ ok: true, value: btoa("old") });
  expect(await other.evaluate(() => store.revision(new AbortController().signal))).toBe(1);
  expect(await page.evaluate(() => answers)).toEqual([{ id: "stopped", result: { ok: false, error: "cancelled" } }]);
  await page.close();
  expect(await other.evaluate(() => runJob("file-read", { path: "file" }))).toEqual({ ok: true, value: btoa("old") });
  await other.evaluate(() => store.release());
  await other.close();
});

test("cancellation after an IndexedDB commit keeps the committed value and answers only once", async ({ page }) => {
  await setup(page, `browser-test-${crypto.randomUUID()}`);
  await page.evaluate(() => openStore());
  const result = await page.evaluate(async () => {
    let answered;
    const done = new Promise((resolve) => { answered = resolve; });
    const answers = [];
    const runner = new platform.BrowserJobs(store, hostOf((id, result) => { answers.push({ id, result }); answered(); }), protocol);
    const original = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (value, key) {
      if (key === "revision") this.transaction.addEventListener("complete", () => runner.cancel("committed", 1), { once: true });
      return original.call(this, value, key);
    };
    runner.start({ id: "committed", kind: "setting-write", input: { key: "after", value: "landed" } }, 1);
    await done;
    IDBObjectStore.prototype.put = original;
    const value = await runJob("setting-read", { key: "after" });
    const revision = await store.revision(new AbortController().signal);
    await store.release();
    return { answers, value, revision };
  });
  expect(result).toEqual({ answers: [{ id: "committed", result: { ok: true, value: null } }], value: { ok: true, value: "landed" }, revision: 1 });
});

test("a file cancelled at transaction completion keeps its committed blob", async ({ context, page }) => {
  const name = `browser-test-${crypto.randomUUID()}`;
  const other = await context.newPage();
  await Promise.all([setup(page, name), setup(other, name)]);
  await page.evaluate(() => openStore());
  await page.evaluate(() => {
    const descriptor = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, "oncomplete");
    const put = IDBObjectStore.prototype.put;
    let fileTransaction;
    let runner;
    Object.defineProperty(IDBTransaction.prototype, "oncomplete", {
      configurable: true,
      get: descriptor.get,
      set(handler) {
        descriptor.set.call(this, function (event) {
          if (this === fileTransaction) {
            runner.cancel("file-commit", 1);
            globalThis.deliverCommit = () => handler.call(this, event);
          } else handler.call(this, event);
        });
      },
    });
    IDBObjectStore.prototype.put = function (value, key) {
      if (key === "file:race") fileTransaction = this.transaction;
      return put.call(this, value, key);
    };
    globalThis.answer = new Promise((resolve) => {
      runner = new platform.BrowserJobs(store, hostOf((_id, result) => resolve(result)), protocol);
      runner.start({ id: "file-commit", kind: "file-write", input: { path: "race", bytes: btoa("committed") } }, 1);
    });
  });
  expect(await page.evaluate(() => answer)).toEqual({ ok: false, error: "cancelled" });
  await page.evaluate(() => { globalThis.releasing = store.release(); });
  expect(await other.evaluate(() => openStore())).toBe(false);
  await page.evaluate(async () => { deliverCommit(); await releasing; });
  expect(await other.evaluate(() => openStore())).toBe(true);
  expect(await other.evaluate(() => runJob("file-read", { path: "race" }))).toEqual({ ok: true, value: btoa("committed") });
  expect(await other.evaluate(() => store.revision(new AbortController().signal))).toBe(1);
  await other.evaluate(() => store.release());
  await other.close();
});

for (const error of ["cancelled", "timed-out"]) {
  test(`a save answered ${error} as it landed still reports its revision, so the brain is stale on return`, async ({ page }) => {
    await setup(page, `browser-test-${crypto.randomUUID()}`);
    await page.evaluate(() => openStore());
    await page.evaluate((reason) => {
      const descriptor = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, "oncomplete");
      const put = IDBObjectStore.prototype.put;
      let saving;
      Object.defineProperty(IDBTransaction.prototype, "oncomplete", {
        configurable: true,
        get: descriptor.get,
        set(handler) {
          descriptor.set.call(this, function (event) {
            if (this !== saving) { handler.call(this, event); return; }
            globalThis.deliverCommit = () => handler.call(this, event);
            if (reason === "cancelled") runner.cancel("save", 1);
          });
        },
      });
      IDBObjectStore.prototype.put = function (value, key) {
        if (key === "setting:late") saving = this.transaction;
        return put.call(this, value, key);
      };
      globalThis.log = [];
      const runner = new platform.BrowserJobs(store, hostOf(
        (id, result) => log.push({ answer: id, result }),
        { committed: (id, revision) => log.push({ committed: id, revision }) },
      ), protocol, {}, reason === "timed-out" ? { "setting-write": 2000 } : {});
      runner.start({ id: "save", kind: "setting-write", input: { key: "late", value: "landed" } }, 1);
    }, error);
    await expect.poll(() => page.evaluate(() => typeof globalThis.deliverCommit === "function" && log.length)).toBe(1);
    const result = await page.evaluate(async () => {
      const releasing = store.release().then(() => log.push("released"));
      deliverCommit();
      await releasing;
      await openStore();
      const stored = await store.revision(new AbortController().signal);
      await store.release();
      const { newAppHostModel, stepAppHostModel } = await import("/registry/ouro/lib/ouro/app-host-model.ts");
      const core = await import("/test/fixtures/app-host/core-v1.17.27/src/app-host.mts");
      const screen = await import("/test/fixtures/app-host/core-v1.17.27/src/screen.mts");
      const { cases } = await (await fetch("/test/fixtures/app-host/core-v1.17.27.cases.json")).json();
      const opening = cases.flatMap((example) => example.steps).map((step) => step.input)
        .find((input) => input.type === "open" && input.platform === "web" && input.lock === "acquired" && !input.inBack && input.start.link === null);
      const rules = {
        ...protocol, storeJobs: core.STORE_JOBS, jobKinds: Object.keys(core.JOB_ERRORS_BY_KIND), makeCatalog: screen.screenCatalog,
        checkReplyTree: core.replyTreeProblems, checkEvent: screen.screenEventProblems, stringifyJson: core.stringifyAppHostJson,
      };
      const returnTo = (revision) => {
        let host = newAppHostModel(rules);
        const now = opening.now;
        const steps = [
          { ...opening, store: { revision: 0, unprovedStarts: 0, inbox: [] } },
          { type: "reply", generation: 1, now, reply: { v: 1, jobs: [{ id: "save", kind: "setting-write", input: { key: "late", value: "landed" } }] } },
          { type: "job-result", id: "save", generation: 1, now, answer: log[0].result },
          { type: "message", message: { v: 1, now, type: "life", state: "background" } },
          { type: "time-up", now },
          { type: "message", message: { v: 1, now, type: "life", state: "foreground" } },
          { type: "lock-acquired", now, store: { revision, unprovedStarts: 0, inbox: [] }, start: opening.start },
        ];
        return steps.map((input) => {
          const next = stepAppHostModel(host, input, rules);
          host = next.host;
          return next.effects.map((effect) => effect.type);
        });
      };
      const landed = returnTo(stored);
      const unchanged = returnTo(0);
      return {
        log, stored, started: landed[1].includes("start-job"),
        staleWhenLanded: landed.at(-1).includes("drop-brain"), staleWhenUnchanged: unchanged.at(-1).includes("drop-brain"),
      };
    });
    expect(result).toEqual({
      log: [{ answer: "save", result: { ok: false, error } }, { committed: "save", revision: 1 }, "released"],
      stored: 1, started: true, staleWhenLanded: true, staleWhenUnchanged: false,
    });
  });
}

test("a tab closed after preparing a file leaves the last committed version readable", async ({ context, page }) => {
  const name = `browser-test-${crypto.randomUUID()}`;
  const other = await context.newPage();
  await Promise.all([setup(page, name), setup(other, name)]);
  await page.evaluate(() => openStore());
  expect(await page.evaluate(() => runJob("file-write", { path: "file", bytes: btoa("whole-old") }))).toEqual({ ok: true, value: null });
  await page.evaluate(() => {
    const original = FileSystemWritableFileStream.prototype.close;
    FileSystemWritableFileStream.prototype.close = async function () {
      await original.call(this);
      await new Promise(() => { globalThis.preparedForCrash = true; });
    };
    void runJob("file-write", { path: "file", bytes: btoa("whole-new") });
  });
  await expect.poll(() => page.evaluate(() => !!globalThis.preparedForCrash)).toBe(true);
  // Another store's owner, opened first, must leave this store's prepared file alone.
  await other.evaluate(async (elsewhere) => {
    const lock = await platform.BrowserStoreLock.acquire(elsewhere);
    const answer = await new Promise((resolve) => {
      new platform.BrowserJobs(lock, hostOf((_id, result) => resolve(result)), protocol)
        .start({ id: "elsewhere", kind: "file-write", input: { path: "file", bytes: btoa("elsewhere") } }, 1);
    });
    await lock.release();
    return answer;
  }, `${name}-elsewhere`);
  expect(await other.evaluate(() => blobs())).toHaveLength(2);
  await page.close();
  await other.evaluate(async () => { store = await platform.BrowserStoreLock.acquire(storeName, true); });
  await expect.poll(() => other.evaluate(() => blobs())).toHaveLength(1);
  expect(await other.evaluate((elsewhere) => blobs(elsewhere), `${name}-elsewhere`)).toHaveLength(1);
  expect(await other.evaluate(() => runJob("file-read", { path: "file" }))).toEqual({ ok: true, value: btoa("whole-old") });
  expect(await other.evaluate(() => store.revision(new AbortController().signal))).toBe(1);
  await other.evaluate(() => store.release());
  await other.close();
});

test("a tab closed after file commit leaves the complete new version readable", async ({ context, page }) => {
  const name = `browser-test-${crypto.randomUUID()}`;
  const other = await context.newPage();
  await Promise.all([setup(page, name), setup(other, name)]);
  await page.evaluate(() => openStore());
  expect(await page.evaluate(() => runJob("file-write", { path: "file", bytes: btoa("whole-old") }))).toEqual({ ok: true, value: null });
  await page.evaluate(() => {
    const descriptor = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, "oncomplete");
    const put = IDBObjectStore.prototype.put;
    let fileTransaction;
    Object.defineProperty(IDBTransaction.prototype, "oncomplete", {
      configurable: true,
      get: descriptor.get,
      set(handler) {
        descriptor.set.call(this, function (event) {
          if (this === fileTransaction) globalThis.commitBeforeClose = true;
          else handler.call(this, event);
        });
      },
    });
    IDBObjectStore.prototype.put = function (value, key) {
      if (key === "file:file") fileTransaction = this.transaction;
      return put.call(this, value, key);
    };
    void runJob("file-write", { path: "file", bytes: btoa("whole-new") });
  });
  await expect.poll(() => page.evaluate(() => !!globalThis.commitBeforeClose)).toBe(true);
  await page.close();
  await other.evaluate(async () => { store = await platform.BrowserStoreLock.acquire(storeName, true); });
  expect(await other.evaluate(() => runJob("file-read", { path: "file" }))).toEqual({ ok: true, value: btoa("whole-new") });
  expect(await other.evaluate(() => store.revision(new AbortController().signal))).toBe(2);
  await other.evaluate(() => store.release());
  await other.close();
});

test("a timed-out file preparation keeps the lock until it has cleaned up, and never commits", async ({ context, page }) => {
  const name = `browser-test-${crypto.randomUUID()}`;
  const other = await context.newPage();
  await Promise.all([setup(page, name), setup(other, name)]);
  await page.evaluate(() => openStore());
  expect(await page.evaluate(() => runJob("file-write", { path: "file", bytes: btoa("old") }))).toEqual({ ok: true, value: null });
  await page.evaluate(() => {
    const close = FileSystemWritableFileStream.prototype.close;
    FileSystemWritableFileStream.prototype.close = async function () {
      await close.call(this);
      await new Promise((resolve) => { globalThis.resumeTimeout = resolve; globalThis.timeoutPrepared = true; });
    };
    globalThis.answer = new Promise((resolve) => {
      const runner = new platform.BrowserJobs(store, hostOf((_id, result) => resolve(result)), protocol, {}, { "file-write": 3000 });
      runner.start({ id: "timeout", kind: "file-write", input: { path: "file", bytes: btoa("timed-out") } }, 1);
    });
  });
  await expect.poll(() => page.evaluate(() => !!globalThis.timeoutPrepared)).toBe(true);
  expect(await page.evaluate(() => answer)).toEqual({ ok: false, error: "timed-out" });
  await page.evaluate(() => { globalThis.releasing = store.release(); });
  expect(await other.evaluate(() => openStore())).toBe(false);
  await page.evaluate(async () => { resumeTimeout(); await releasing; });
  expect(await other.evaluate(() => openStore())).toBe(true);
  expect(await other.evaluate(() => runJob("file-write", { path: "file", bytes: btoa("new owner") }))).toEqual({ ok: true, value: null });
  expect(await other.evaluate(() => runJob("file-read", { path: "file" }))).toEqual({ ok: true, value: btoa("new owner") });
  expect(await other.evaluate(() => store.revision(new AbortController().signal))).toBe(2);
  await other.evaluate(() => store.release());
  await other.close();
});

test("cancelling an OPFS read closes its reader and drops the late result", async ({ page }) => {
  await setup(page, `browser-test-${crypto.randomUUID()}`);
  await page.evaluate(() => openStore());
  expect(await page.evaluate(() => runJob("file-write", { path: "large", bytes: btoa("abc".repeat(90_000)) }))).toEqual({ ok: true, value: null });
  expect(await page.evaluate(async () => (await runJob("file-read", { path: "large" })).value === btoa("abc".repeat(90_000)))).toBe(true);
  await page.evaluate(() => {
    const read = ReadableStreamDefaultReader.prototype.read;
    const cancel = ReadableStreamDefaultReader.prototype.cancel;
    const release = ReadableStreamDefaultReader.prototype.releaseLock;
    globalThis.cancelCalls = 0;
    globalThis.releaseCalls = 0;
    ReadableStreamDefaultReader.prototype.read = function () {
      return read.call(this).then((value) => new Promise((resolve) => {
        globalThis.resumeRead = () => resolve(value);
        globalThis.readStarted = true;
      }));
    };
    ReadableStreamDefaultReader.prototype.cancel = function (...args) { cancelCalls++; return cancel.apply(this, args); };
    ReadableStreamDefaultReader.prototype.releaseLock = function () { releaseCalls++; return release.call(this); };
    globalThis.answers = [];
    globalThis.runner = new platform.BrowserJobs(store, hostOf((id, result) => answers.push({ id, result })), protocol);
    runner.start({ id: "read", kind: "file-read", input: { path: "large" } }, 1);
  });
  await expect.poll(() => page.evaluate(() => !!globalThis.readStarted)).toBe(true);
  await page.evaluate(() => { runner.cancel("read", 1); resumeRead(); });
  await expect.poll(() => page.evaluate(() => releaseCalls)).toBe(1);
  expect(await page.evaluate(() => ({ answers, cancelCalls }))).toEqual({
    answers: [{ id: "read", result: { ok: false, error: "cancelled" } }], cancelCalls: 1,
  });
  await page.evaluate(() => store.release());
});

test("a replaced or deleted file is removed once the reads that began before it have finished", async ({ page }) => {
  await setup(page, `browser-test-${crypto.randomUUID()}`);
  await page.evaluate(() => openStore());
  expect(await page.evaluate(() => runJob("file-write", { path: "file", bytes: btoa("old") }))).toEqual({ ok: true, value: null });
  const [old] = await page.evaluate(() => blobs());
  await page.evaluate(() => {
    const getFile = FileSystemFileHandle.prototype.getFile;
    FileSystemFileHandle.prototype.getFile = async function () {
      FileSystemFileHandle.prototype.getFile = getFile;
      await new Promise((resolve) => { globalThis.resumeRead = resolve; });
      return getFile.call(this);
    };
    globalThis.reading = runJob("file-read", { path: "file" });
  });
  await expect.poll(() => page.evaluate(() => typeof globalThis.resumeRead)).toBe("function");
  expect(await page.evaluate(() => runJob("file-write", { path: "file", bytes: btoa("new") }))).toEqual({ ok: true, value: null });
  expect(await page.evaluate(() => runJob("file-read", { path: "file" }))).toEqual({ ok: true, value: btoa("new") });
  expect(await page.evaluate(() => blobs())).toContain(old);
  await page.evaluate(() => resumeRead());
  expect(await page.evaluate(() => reading)).toEqual({ ok: true, value: btoa("old") });
  await expect.poll(() => page.evaluate(() => blobs())).toHaveLength(1);
  expect(await page.evaluate(() => blobs())).not.toContain(old);
  expect(await page.evaluate(() => runJob("file-delete", { path: "file" }))).toEqual({ ok: true, value: null });
  await expect.poll(() => page.evaluate(() => blobs())).toEqual([]);
  await page.evaluate(() => store.release());
});

test("release keeps the lock until a read and the removal of the file it was reading have finished", async ({ context, page }) => {
  const name = `browser-test-${crypto.randomUUID()}`;
  const other = await context.newPage();
  await Promise.all([setup(page, name), setup(other, name)]);
  await page.evaluate(() => openStore());
  expect(await page.evaluate(() => runJob("file-write", { path: "file", bytes: btoa("old") }))).toEqual({ ok: true, value: null });
  await page.evaluate(() => {
    const getFile = FileSystemFileHandle.prototype.getFile;
    FileSystemFileHandle.prototype.getFile = async function () {
      await new Promise((resolve) => { globalThis.resumeRead = resolve; });
      return getFile.call(this);
    };
    const removeEntry = FileSystemDirectoryHandle.prototype.removeEntry;
    FileSystemDirectoryHandle.prototype.removeEntry = async function (...args) {
      await new Promise((resolve) => { globalThis.resumeRemoval = resolve; });
      return removeEntry.apply(this, args);
    };
    globalThis.reading = runJob("file-read", { path: "file" });
  });
  await expect.poll(() => page.evaluate(() => typeof globalThis.resumeRead)).toBe("function");
  expect(await page.evaluate(() => runJob("file-write", { path: "file", bytes: btoa("new") }))).toEqual({ ok: true, value: null });
  await page.evaluate(() => { globalThis.releasing = store.release(); });
  expect(await other.evaluate(() => openStore())).toBe(false);
  await page.evaluate(() => resumeRead());
  expect(await page.evaluate(() => reading)).toEqual({ ok: false, error: "cancelled" });
  await expect.poll(() => page.evaluate(() => typeof globalThis.resumeRemoval)).toBe("function");
  expect(await other.evaluate(() => openStore())).toBe(false);
  await page.evaluate(async () => { resumeRemoval(); await releasing; });
  expect(await other.evaluate(() => openStore())).toBe(true);
  expect(await other.evaluate(() => blobs())).toHaveLength(1);
  expect(await other.evaluate(() => runJob("file-read", { path: "file" }))).toEqual({ ok: true, value: btoa("new") });
  await other.evaluate(() => store.release());
  await other.close();
});

test("a new owner's sweep holds back its writes until it has listed, and its release until it has removed", async ({ context, page }) => {
  const name = `browser-test-${crypto.randomUUID()}`;
  const crashed = await context.newPage();
  const other = await context.newPage();
  await Promise.all([setup(page, name), setup(crashed, name), setup(other, name)]);
  await crashed.evaluate(() => openStore());
  expect(await crashed.evaluate(() => runJob("file-write", { path: "kept", bytes: btoa("kept") }))).toEqual({ ok: true, value: null });
  await crashed.evaluate(() => {
    FileSystemWritableFileStream.prototype.close = () => new Promise(() => { globalThis.stuck = true; });
    void runJob("file-write", { path: "orphan", bytes: btoa("orphan") });
  });
  await expect.poll(() => crashed.evaluate(() => !!globalThis.stuck)).toBe(true);
  await crashed.close();
  await page.evaluate(async () => {
    const keys = FileSystemDirectoryHandle.prototype.keys;
    FileSystemDirectoryHandle.prototype.keys = async function* () {
      FileSystemDirectoryHandle.prototype.keys = keys;
      await new Promise((resolve) => { globalThis.resumeList = resolve; });
      yield* keys.call(this);
    };
    const removeEntry = FileSystemDirectoryHandle.prototype.removeEntry;
    FileSystemDirectoryHandle.prototype.removeEntry = async function (...args) {
      await new Promise((resolve) => { globalThis.resumeRemoval = resolve; });
      return removeEntry.apply(this, args);
    };
    globalThis.store = await platform.BrowserStoreLock.acquire(storeName, true);
    globalThis.writing = runJob("file-write", { path: "new", bytes: btoa("new") });
  });
  await expect.poll(() => page.evaluate(() => typeof globalThis.resumeList)).toBe("function");
  // A read needs no sweep, and by the time it answers the write has still made no file.
  expect(await page.evaluate(() => runJob("file-read", { path: "kept" }))).toEqual({ ok: true, value: btoa("kept") });
  expect(await page.evaluate(() => blobs())).toHaveLength(2);
  await page.evaluate(() => resumeList());
  expect(await page.evaluate(() => writing)).toEqual({ ok: true, value: null });
  await expect.poll(() => page.evaluate(() => typeof globalThis.resumeRemoval)).toBe("function");
  await page.evaluate(() => { globalThis.releasing = store.release(); });
  expect(await other.evaluate(() => openStore())).toBe(false);
  await page.evaluate(async () => { resumeRemoval(); await releasing; });
  expect(await other.evaluate(() => openStore())).toBe(true);
  expect(await other.evaluate(() => blobs())).toHaveLength(2);
  expect(await other.evaluate(() => runJob("file-read", { path: "kept" }))).toEqual({ ok: true, value: btoa("kept") });
  expect(await other.evaluate(() => runJob("file-read", { path: "new" }))).toEqual({ ok: true, value: btoa("new") });
  await other.evaluate(() => store.release());
  await other.close();
});

test("a bad time limit fails when the runner is made", async ({ page }) => {
  await setup(page, `browser-test-${crypto.randomUUID()}`);
  await page.evaluate(() => openStore());
  const errors = await page.evaluate(async () => {
    const names = [{ action: 0 }, { action: Number.NaN }, { action: 2 ** 31 }, { "App.absent": 5 }].map((timeLimits) => {
      try { new platform.BrowserJobs(store, hostOf(() => {}), protocol, {}, timeLimits); return null; }
      catch (error) { return error.name; }
    });
    await store.release();
    return names;
  });
  expect(errors).toEqual(["RangeError", "RangeError", "RangeError", "RangeError"]);
});

test("a new brain can use an old one's job id while the old job still runs", async ({ page }) => {
  await setup(page, `browser-test-${crypto.randomUUID()}`);
  await page.evaluate(() => openStore());
  const result = await page.evaluate(async () => {
    const answers = [];
    const finish = [];
    let answered;
    const both = new Promise((resolve) => { answered = resolve; });
    const runner = new platform.BrowserJobs(store, hostOf((id, answer, generation) => {
      answers.push({ id, answer, generation });
      if (answers.length === 2) answered();
    }), protocol, { slow: () => new Promise((resolve) => finish.push(resolve)) });
    const job = { id: "same", kind: "action", input: { name: "slow", input: null } };
    const refused = (generation) => { try { runner.start(job, generation); return false; } catch { return true; } };
    runner.start(job, 1);
    const reused = refused(1);
    runner.start(job, 2);
    const old = refused(1);
    runner.cancel("same", 2);
    finish[0]("first");
    await both;
    await store.release();
    return { answers, reused, old };
  });
  expect(result).toEqual({
    answers: [
      { id: "same", answer: { ok: false, error: "cancelled" }, generation: 2 },
      { id: "same", answer: { ok: true, value: "first" }, generation: 1 },
    ],
    reused: true, old: true,
  });
});

test("capabilities, input validation and random limits follow the core protocol", async ({ page }) => {
  await setup(page, `browser-test-${crypto.randomUUID()}`);
  await page.evaluate(() => openStore());
  const result = await page.evaluate(async () => {
    const replies = [];
    const reports = [];
    let completed;
    const allAnswered = new Promise((resolve) => { completed = resolve; });
    const runner = new platform.BrowserJobs(store, hostOf((id, result) => {
      replies.push({ id, result });
      if (replies.length === 7) completed();
    }, { report: (id, problems) => reports.push({ id, problems }) }), protocol, {
      invalid: async () => ({ when: new Date(0) }),
      cyclic: async () => { const value = {}; value.self = value; return value; },
    }, {}, {
      "App.echo": async (input) => input,
      "App.invalid": async () => undefined,
    });
    const capabilities = runner.capabilities();
    runner.start({ id: "app", kind: "App.echo", input: { hello: "world" } }, 1);
    runner.start({ id: "invalid-result", kind: "App.invalid", input: null }, 1);
    runner.start({ id: "invalid-action", kind: "action", input: { name: "invalid", input: null } }, 1);
    runner.start({ id: "cyclic-action", kind: "action", input: { name: "cyclic", input: null } }, 1);
    runner.start({ id: "unknown", kind: "App.other", input: null }, 1);
    runner.start({ id: "random", kind: "random", input: { count: 1048577 } }, 1);
    await store.release();
    runner.start({ id: "invalid", kind: "file-write", input: { path: "x", bytes: "not base64" } }, 1);
    await allAnswered;
    await Promise.resolve();
    return { capabilities, replies, reports };
  });
  expect(result.capabilities).toContain("App.echo");
  expect(result.capabilities).not.toContain("App.other");
  expect(result.replies).toEqual(expect.arrayContaining([
    { id: "app", result: { ok: true, value: { hello: "world" } } },
    { id: "invalid-result", result: { ok: false, error: "refused" } },
    { id: "invalid-action", result: { ok: false, error: "refused" } },
    { id: "cyclic-action", result: { ok: false, error: "refused" } },
    { id: "unknown", result: { ok: false, error: "unsupported" } },
    { id: "random", result: { ok: false, error: "refused" } },
    { id: "invalid", result: { ok: false, error: "refused" } },
  ]));
  expect(result.replies).toHaveLength(7);
  expect(result.reports.map(({ id }) => id).sort()).toEqual(["cyclic-action", "invalid-action", "invalid-result"]);
  expect(result.reports.every(({ problems }) => problems.length > 0)).toBe(true);
});

test("core job answers use their permitted result shapes and errors", async ({ page }) => {
  await setup(page, `browser-test-${crypto.randomUUID()}`);
  await page.evaluate(() => openStore());
  const result = await page.evaluate(async () => {
    const jobs = [
      { id: "request", kind: "request", input: { url: "/test/fixtures/app-host/browser.html", method: "GET", headers: {}, retryable: false } },
      { id: "random", kind: "random", input: { count: 65537 } },
      { id: "delete", kind: "file-delete", input: { path: "absent" } },
      { id: "setting", kind: "setting-read", input: { key: "absent" } },
      { id: "key", kind: "key-read", input: { key: "absent" } },
      { id: "action", kind: "action", input: { name: "absent", input: null } },
    ];
    const answers = await Promise.all(jobs.map(async (job) => ({
      job, result: await runJob(job.kind, job.input, job.id),
    })));
    const problems = answers.map(({ job, result }) => protocol.checkMessage({ v: 1, now: 0, type: "answer", id: job.id, result }, job));
    await store.release();
    return { answers, problems };
  });
  expect(result.problems).toEqual([[], [], [], [], [], []]);
  expect(result.answers[0].result).toMatchObject({ ok: true, value: { status: 200 } });
  expect(result.answers.slice(2).map((answer) => answer.result)).toEqual([
    { ok: false, error: "missing" }, { ok: false, error: "missing" },
    { ok: false, error: "missing" }, { ok: false, error: "unsupported" },
  ]);
});

for (const damaged of [-1, null]) test(`a damaged revision of ${damaged} cannot be silently advanced`, async ({ page }) => {
  await setup(page, `browser-test-${crypto.randomUUID()}`);
  await page.evaluate(() => openStore());
  const result = await page.evaluate(async (revision) => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open(`ouro-app:${storeName}`);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await new Promise((resolve, reject) => {
      const tx = db.transaction("data", "readwrite");
      tx.objectStore("data").put(revision, "revision");
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error);
    });
    db.close();
    const answer = await runJob("setting-write", { key: "key", value: "value" });
    const read = await runJob("setting-read", { key: "key" });
    await store.release();
    return { answer, read };
  }, damaged);
  expect(result).toEqual({ answer: { ok: false, error: "damaged" }, read: { ok: false, error: "missing" } });
});

test("timeouts and cancellation answer once and ignore late handler completion", async ({ page }) => {
  await setup(page, `browser-test-${crypto.randomUUID()}`);
  await page.evaluate(() => openStore());
  const result = await page.evaluate(async () => {
    const answers = [];
    let finish;
    let answerReceived;
    const answered = new Promise((resolve) => { answerReceived = resolve; });
    const runner = new platform.BrowserJobs(store, hostOf((id, result) => { answers.push({ id, result }); answerReceived(); }), protocol, {
      slow: () => new Promise((resolve) => { finish = resolve; }),
    }, { action: 20 });
    runner.start({ id: "timed", kind: "action", input: { name: "slow", input: null } }, 1);
    await answered;
    finish("late");
    await Promise.resolve();
    runner.start({ id: "unknown", kind: "App.custom", input: null }, 1);
    runner.start({ id: "cancelled", kind: "action", input: { name: "slow", input: null } }, 1);
    runner.cancel("cancelled", 1);
    finish("late again");
    await Promise.resolve();
    await store.release();
    return answers;
  });
  expect(result).toEqual([
    { id: "timed", result: { ok: false, error: "timed-out" } },
    { id: "unknown", result: { ok: false, error: "unsupported" } },
    { id: "cancelled", result: { ok: false, error: "cancelled" } },
  ]);
});

const inboxSetup = async (page, name) => {
  await setup(page, name);
  await page.evaluate(async () => {
    const corePath = "/test/fixtures/app-host/core-v1.17.27/src/app-host.mts";
    const core = await import(corePath);
    globalThis.json = { stringifyJson: core.stringifyAppHostJson };
    globalThis.append = (entry) => platform.BrowserStoreLock.appendInbox(storeName, entry, json);
    globalThis.read = (version = "1") => store.readInbox(version, json);
    globalThis.failureOf = async (work) => {
      try { await work(); return null; } catch (error) { return error.message || error.name; }
    };
    globalThis.raw = async (work) => {
      const db = await new Promise((resolve, reject) => {
        const request = indexedDB.open(`ouro-app:${storeName}`);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      await new Promise((resolve, reject) => {
        const tx = db.transaction("data", "readwrite");
        work(tx.objectStore("data"));
        tx.oncomplete = resolve;
        tx.onabort = () => reject(tx.error);
      });
      db.close();
    };
  });
};

test("tabs without the lock append to the owner's inbox once each, in order, and only the owner changes it", async ({ context, page }) => {
  const name = `browser-test-${crypto.randomUUID()}`;
  const other = await context.newPage();
  await Promise.all([inboxSetup(page, name), inboxSetup(other, name)]);
  await page.evaluate(() => openStore());
  await other.evaluate(async () => {
    await append({ id: "z", value: { big: 9007199254740993n } });
    await append({ id: "a", value: "second", tries: 1 });
    await append({ id: "z", value: "replaced", tries: 2 });
  });
  await page.evaluate(() => append({ id: "a", value: "replaced" }));
  const result = await page.evaluate(async () => {
    const first = await read();
    const big = String(first[0].value.big);
    delete first[0].value.big;
    await store.countInbox({ id: "z", value: "ignored", tries: 2 });
    await store.countInbox({ id: "a", value: "ignored", tries: 0 });
    const counted = await read();
    counted[0].value.big = String(counted[0].value.big);
    await store.deleteInbox("z");
    await store.countInbox({ id: "z", value: "gone", tries: 1 });
    const left = await read();
    const revision = await store.revision(new AbortController().signal);
    const invalid = await failureOf(() => store.countInbox({ id: "a", value: null, tries: -1 }));
    const unknown = await failureOf(() => store.performInbox({ type: "inbox", action: "other", entry: left[0] }, json));
    const ignored = await store.performInbox({ type: "draw" }, json);
    return { big, first, counted, left, revision, invalid, unknown, ignored };
  });
  expect(result).toMatchObject({ big: "9007199254740993", revision: 0, ignored: false });
  expect(result.first).toEqual([{ id: "z", value: {} }, { id: "a", value: "second", tries: 1 }]);
  expect(result.counted).toEqual([{ id: "z", value: { big: "9007199254740993" }, tries: 2 }, { id: "a", value: "second" }]);
  expect(result.left).toEqual([{ id: "a", value: "second" }]);
  expect(result.invalid).toContain("count of tries");
  expect(result.unknown).toContain("Unknown inbox action");
  await page.evaluate(() => store.release());
  await other.close();
});

test("tries last across a reload of the same app version, and a new version clears them all", async ({ page }) => {
  const name = `browser-test-${crypto.randomUUID()}`;
  await inboxSetup(page, name);
  await page.evaluate(async () => {
    await append({ id: "one", value: 1, tries: 2 });
    await openStore();
    await read("1");
    await append({ id: "two", value: 2, tries: 1 });
    await store.release();
  });
  await inboxSetup(page, name);
  const result = await page.evaluate(async () => {
    await openStore();
    await append({ id: "one", value: "replaced" });
    const same = await read("1");
    const [next] = await Promise.all([store.readStore("2", json), append({ id: "one", value: "replaced", tries: 9 })]);
    await append({ id: "two", value: "replaced", tries: 9 });
    await store.countInbox({ id: "one", value: 1, tries: 1 });
    const again = await read("2");
    const empty = await failureOf(() => read(""));
    await store.release();
    return { same, next, again, empty };
  });
  expect(result.same).toEqual([{ id: "one", value: 1, tries: 2 }, { id: "two", value: 2, tries: 1 }]);
  expect(result.next).toEqual({ revision: 0, unprovedStarts: 0, inbox: [{ id: "one", value: 1 }, { id: "two", value: 2 }] });
  expect(result.again).toEqual([{ id: "one", value: 1, tries: 1 }, { id: "two", value: 2 }]);
  expect(result.empty).toContain("app version");
});

test("a released owner cannot change the inbox, and release waits for what it started", async ({ page }) => {
  await inboxSetup(page, `browser-test-${crypto.randomUUID()}`);
  const result = await page.evaluate(async () => {
    await append({ id: "kept", value: 1 });
    await openStore();
    const order = [];
    const started = failureOf(() => store.deleteInbox("kept")).then((error) => { order.push("delete"); return error; });
    await store.release().then(() => order.push("release"));
    const later = await Promise.all([
      failureOf(() => store.deleteInbox("kept")),
      failureOf(() => store.countInbox({ id: "kept", value: 1, tries: 1 })),
      failureOf(() => read()),
    ]);
    const during = await started;
    await openStore();
    const inbox = await read();
    await store.release();
    return { order, during, later, inbox };
  });
  expect(result).toEqual({ order: ["delete", "release"], during: "cancelled", later: Array(3).fill("cancelled"), inbox: [{ id: "kept", value: 1 }] });
});

test("an entry that is malformed, cannot be cloned or fails to commit is not saved", async ({ page }) => {
  await inboxSetup(page, `browser-test-${crypto.randomUUID()}`);
  const result = await page.evaluate(async () => {
    const bad = [
      null, { id: " ", value: 1 }, { id: "x" }, { id: "x", value: 1, extra: true }, { id: "x", value: 1, tries: 0.5 },
      { id: "x", value: undefined }, { id: "x", value: new Date(0) }, { id: "x", value: 1n << 64n },
    ];
    const refused = [];
    for (const entry of bad) refused.push(await failureOf(() => append(entry)));
    const clone = await failureOf(() => append({ id: "proxy", value: new Proxy({}, {}) }));
    await openStore();
    const inbox = await read();
    return { refused, clone, inbox };
  });
  expect(result.refused.every((message) => message.startsWith("An inbox entry needs"))).toBe(true);
  expect(result.clone).toContain("could not be cloned");
  expect(result.inbox).toEqual([]);
  // A transaction aborts after write requests succeed.
  const full = await page.evaluate(async () => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      if (args[1] === "inbox-order") request.addEventListener("success", () => this.transaction.abort());
      return request;
    };
    let error;
    try {
      error = await failureOf(() => append({ id: "large", value: 1 }));
    } finally {
      IDBObjectStore.prototype.put = put;
    }
    const inbox = await read();
    await store.release();
    return { error, inbox };
  });
  expect(full).toEqual({ error: "cancelled", inbox: [] });
});

test("an exhausted arrival counter refuses a new entry and keeps the inbox readable", async ({ page }) => {
  await inboxSetup(page, `browser-test-${crypto.randomUUID()}`);
  const result = await page.evaluate(async () => {
    await openStore();
    await raw((data) => data.put(Number.MAX_SAFE_INTEGER - 1, "inbox-order"));
    await append({ id: "last", value: 1 });
    const full = await failureOf(() => append({ id: "over", value: 2 }));
    await append({ id: "last", value: 3 });
    const inbox = await read();
    await store.release();
    return { full, inbox };
  });
  expect(result).toEqual({ full: "refused", inbox: [{ id: "last", value: 1 }] });
});

test("a damaged saved entry fails the whole read and resets nothing", async ({ page }) => {
  await inboxSetup(page, `browser-test-${crypto.randomUUID()}`);
  const result = await page.evaluate(async () => {
    await append({ id: "good", value: 1, tries: 2 });
    await openStore();
    await read("1");
    await raw((data) => data.put({ id: "bad", value: 1, tries: -1, order: 9 }, "inbox:bad"));
    const damaged = await failureOf(() => read("2"));
    await raw((data) => data.delete("inbox:bad"));
    const kept = await read("1");
    await raw((data) => data.put(5, "inbox-version"));
    const version = await failureOf(() => read("1"));
    await store.release();
    return { damaged, kept, version };
  });
  expect(result).toEqual({ damaged: "damaged", kept: [{ id: "good", value: 1, tries: 2 }], version: "damaged" });
});

test("the host model's inbox effects keep an errand until its save has landed", async ({ page }) => {
  await inboxSetup(page, `browser-test-${crypto.randomUUID()}`);
  const result = await page.evaluate(async () => {
    const modelPath = "/registry/ouro/lib/ouro/app-host-model.ts";
    const corePath = "/test/fixtures/app-host/core-v1.17.27/src/app-host.mts";
    const screenPath = "/test/fixtures/app-host/core-v1.17.27/src/screen.mts";
    const [model, core, screen] = await Promise.all([import(modelPath), import(corePath), import(screenPath)]);
    const full = {
      version: core.APP_HOST_VERSION, storeJobs: core.STORE_JOBS, jobKinds: Object.keys(core.JOB_ERRORS_BY_KIND),
      makeCatalog: screen.screenCatalog, checkMessage: core.messageProblems, checkReplyPart: core.replyProblems,
      checkReplyTree: core.replyTreeProblems, checkEvent: screen.screenEventProblems, stringifyJson: core.stringifyAppHostJson,
    };
    await append({ id: "errand-1", value: { push: "new" } });
    await openStore();
    let host = model.newAppHostModel(full);
    let chain = Promise.resolve();
    let settled;
    const jobSettled = new Promise((resolve) => { settled = resolve; });
    const log = [];
    let runner;
    const dispatch = (input) => {
      const step = model.stepAppHostModel(host, input, full);
      host = step.host;
      for (const effect of step.effects) {
        chain = chain.then(async () => {
          if (effect.type === "start-job") runner.start(effect.job, effect.generation);
          if (await store.performInbox(effect, full)) {
            const saved = await new Promise((resolve) => {
              runner.start({ id: "check", kind: "setting-read", input: { key: "done" } }, 1);
              globalThis.checked = resolve;
            });
            log.push({ action: effect.action, id: effect.entry.id, saved });
          }
        });
      }
      if (input.type === "job-settled") settled();
    };
    const callbacks = platform.browserJobModelHost(dispatch, () => 2, () => {});
    runner = new platform.BrowserJobs(store, {
      ...callbacks,
      started: (id, generation) => callbacks.started(id, generation),
      answer: (id, answer, generation) => id === "check" ? globalThis.checked(answer) : callbacks.answer(id, answer, generation),
    }, full);
    dispatch({
      type: "open", platform: "web", now: 1, lock: "acquired", store: await store.readStore("1", full),
      start: {
        v: 1, now: 1, type: "start", capabilities: runner.capabilities(), link: null, seed: btoa("a".repeat(32)),
        device: { timeZone: "UTC", language: "en", network: "online", textSize: 1, reducedMotion: false },
      },
    });
    dispatch({ type: "reply", generation: 1, now: 2, reply: { v: 1, jobs: [] } });
    dispatch({
      type: "reply", generation: 1, now: 2,
      reply: { v: 1, jobs: [{ id: "save", kind: "setting-write", input: { key: "done", value: true } }], errandsDone: ["errand-1"] },
    });
    const before = await read();
    await chain;
    await jobSettled;
    await chain;
    const after = await read();
    await store.release();
    return { before, after, log };
  });
  expect(result.before).toEqual([{ id: "errand-1", value: { push: "new" } }]);
  expect(result.after).toEqual([]);
  expect(result.log).toEqual([{ action: "delete", id: "errand-1", saved: { ok: true, value: true } }]);
});

async function runtimeSetup(page, name) {
  await setup(page, name);
  await page.evaluate(async () => {
    const [runtime, core, screen] = await Promise.all([
      import("/registry/ouro/lib/ouro/app-host-runtime.ts"),
      import("/test/fixtures/app-host/core-v1.17.27/src/app-host.mts"),
      import("/test/fixtures/app-host/core-v1.17.27/src/screen.mts"),
    ]);
    globalThis.fullProtocol = {
      version: core.APP_HOST_VERSION, storeJobs: core.STORE_JOBS, jobKinds: Object.keys(core.JOB_ERRORS_BY_KIND),
      makeCatalog: screen.screenCatalog, checkMessage: core.messageProblems, checkReplyPart: core.replyProblems,
      checkReplyTree: core.replyTreeProblems, checkEvent: screen.screenEventProblems, stringifyJson: core.stringifyAppHostJson,
    };
    globalThis.start = () => ({
      v: 1, now: Date.now(), type: "start", capabilities: [], link: null,
      seed: btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))),
      device: { timeZone: "UTC", language: "en", network: "online", textSize: 1, reducedMotion: false },
    });
    globalThis.createHost = (worker, extra = {}) => {
      globalThis.effects = [];
      globalThis.urls = [];
      globalThis.workerFaults = [];
      globalThis.host = new runtime.BrowserAppHost({
        name: storeName, appVersion: "1", protocol: fullProtocol, start,
        worker: () => {
          const url = URL.createObjectURL(new Blob([worker(urls.length)], { type: "text/javascript" }));
          urls.push(url);
          const instance = new Worker(url);
          instance.addEventListener("error", () => workerFaults.push(url));
          return instance;
        },
        present: (effect) => { effects.push(effect); }, ...extra,
      });
      return host;
    };
    globalThis.closeHost = async () => { await host.dispose(); urls.forEach((url) => URL.revokeObjectURL(url)); };
  });
}

test("a thrown Worker starts a fresh generation without losing the page", async ({ page }) => {
  await runtimeSetup(page, `browser-runtime-${crypto.randomUUID()}`);
  await page.evaluate(async () => {
    createHost((generation) => generation === 0
      ? 'onmessage = () => { throw new Error("stopped"); };'
      : 'onmessage = () => postMessage({v: 1, say: "recovered"});');
    await host.open();
  });
  await expect.poll(() => page.evaluate(() => effects.some((effect) => effect.type === "say" && effect.words === "recovered"))).toBe(true);
  expect(await page.evaluate(() => urls.length)).toBe(2);
  await page.evaluate(() => closeHost());
});

test("a malformed reply from a hung Worker cannot suppress the running-time deadline", async ({ page }) => {
  test.setTimeout(30_000);
  await runtimeSetup(page, `browser-runtime-${crypto.randomUUID()}`);
  await page.evaluate(async () => {
    createHost((generation) => generation === 0
      ? 'onmessage = () => { postMessage("not a reply"); while (true) {} };'
      : 'onmessage = () => postMessage({v: 1, say: "after hang"});');
    await host.open();
  });
  await expect.poll(() => page.evaluate(() => effects.some((effect) => effect.type === "report" && effect.reason === "not a reply"))).toBe(true);
  await expect.poll(() => page.evaluate(() => effects.some((effect) => effect.type === "say" && effect.words === "after hang")), { timeout: 20_000 }).toBe(true);
  expect(await page.evaluate(() => urls.length)).toBe(2);
  await page.evaluate(() => closeHost());
});

test("a stopped Worker waits for its old save before reusing its job id", async ({ page }) => {
  await runtimeSetup(page, `browser-runtime-${crypto.randomUUID()}`);
  try {
    await page.evaluate(async () => {
    const marked = new WeakSet();
    const put = IDBObjectStore.prototype.put;
    const descriptor = Object.getOwnPropertyDescriptor(IDBTransaction.prototype, "oncomplete");
    IDBObjectStore.prototype.put = function (value, key) {
      if (key === "setting:held") marked.add(this.transaction);
      return put.call(this, value, key);
    };
    Object.defineProperty(IDBTransaction.prototype, "oncomplete", {
      configurable: true, get: descriptor.get,
      set(handler) {
        descriptor.set.call(this, function (event) {
          if (marked.has(this)) globalThis.deliverSave = () => { delete globalThis.deliverSave; handler.call(this, event); };
          else handler.call(this, event);
        });
      },
    });
    globalThis.restoreSave = () => {
      IDBObjectStore.prototype.put = put;
      Object.defineProperty(IDBTransaction.prototype, "oncomplete", descriptor);
    };
    createHost((generation) => generation === 0
      ? 'onmessage = ({data}) => { if (data.type === "start") postMessage({v: 1, jobs: [{id:"same",kind:"setting-write",input:{key:"held",value:true}}]}); else throw Error("stopped"); };'
      : 'onmessage = ({data}) => { if (data.type === "start") postMessage({v: 1, jobs: [{id:"same",kind:"setting-read",input:{key:"held"}}]}); else if (data.type === "answer") postMessage({v: 1, say: data.result.value === true ? "save landed" : "missing"}); };');
    await host.open();
    });
    await expect.poll(() => page.evaluate(() => typeof globalThis.deliverSave === "function")).toBe(true);
    await page.evaluate(() => host.dispatch({ type: "message", message: { v: 1, now: Date.now(), type: "life", state: "foreground" } }));
    await expect.poll(() => page.evaluate(() => workerFaults.length)).toBe(1);
    expect(await page.evaluate(() => urls.length)).toBe(1);
    await page.evaluate(() => deliverSave());
    await expect.poll(() => page.evaluate(() => effects.some((effect) => effect.type === "say" && effect.words === "save landed"))).toBe(true);
    expect(await page.evaluate(() => urls.length)).toBe(2);
  } finally {
    await page.evaluate(async () => {
      globalThis.deliverSave?.();
      globalThis.restoreSave?.();
      if (globalThis.host) await closeHost();
    });
  }
});

test("a failing start factory releases its acquired lock", async ({ page }) => {
  await runtimeSetup(page, `browser-runtime-${crypto.randomUUID()}`);
  expect(await page.evaluate(async () => {
    createHost(() => "", { start: () => { throw new Error("start failed"); } });
    let failed = false;
    try { await host.open(); } catch { failed = true; }
    await closeHost();
    const next = await platform.BrowserStoreLock.acquire(storeName);
    await next?.release();
    return failed && !!next;
  })).toBe(true);
});

test("a later start factory failure reports and releases the Worker and lock", async ({ page }) => {
  await runtimeSetup(page, `browser-runtime-${crypto.randomUUID()}`);
  await page.evaluate(async () => {
    let calls = 0;
    createHost(() => 'onmessage = () => postMessage({v: 1});', {
      start: () => { if (++calls > 1) throw new Error("later start failed"); return start(); },
    });
    await host.open();
  });
  await expect.poll(() => page.evaluate(() => effects.some((effect) => effect.type === "report" && effect.reason.includes("later start failed")))).toBe(true);
  expect(await page.evaluate(async () => {
    await closeHost();
    const next = await platform.BrowserStoreLock.acquire(storeName);
    await next?.release();
    return !!next;
  })).toBe(true);
});

test("disposing a waiting host cancels its request before a late lock grant", async ({ page }) => {
  await runtimeSetup(page, `browser-runtime-${crypto.randomUUID()}`);
  expect(await page.evaluate(async () => {
    const held = await platform.BrowserStoreLock.acquire(storeName);
    createHost(() => 'onmessage = () => postMessage({v: 1});');
    await host.open();
    await closeHost();
    await held.release();
    const next = await platform.BrowserStoreLock.acquire(storeName);
    await next?.release();
    return !!next && urls.length === 0;
  })).toBe(true);
});
