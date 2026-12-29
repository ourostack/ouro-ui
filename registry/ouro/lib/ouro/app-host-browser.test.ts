import { afterEach, expect, it } from "vitest";
import { APP_HOST_VERSION, messageProblems, replyProblems } from "../../../../test/fixtures/app-host/core-v1.17.25/src/app-host.mts";
import { BrowserJobs, BrowserStoreLock, type BrowserJob, type BrowserJobHost, type BrowserJobProtocol, type BrowserResult } from "./app-host-browser";

const protocol = { version: APP_HOST_VERSION, checkReplyPart: replyProblems, checkMessage: messageProblems } as BrowserJobProtocol;
let store: BrowserStoreLock | null = null;
let name = "";

async function open() {
  name = `browser-vitest-${crypto.randomUUID()}`;
  store = await BrowserStoreLock.acquire(name);
  if (!store) throw new Error("Could not acquire test store");
  return store;
}

afterEach(async () => {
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
