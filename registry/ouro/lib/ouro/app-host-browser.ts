import type { AppHostProtocol, stepAppHostModel } from "./app-host-model";

type InboxEntry = Extract<Parameters<typeof stepAppHostModel>[1], { type: "inbox-arrived" }>["entry"];
type InboxProtocol = Pick<AppHostProtocol, "stringifyJson">;
/** `order` keeps arrival order, which the ids don't. */
type InboxRecord = InboxEntry & { order: number };

type Json = null | boolean | number | bigint | string | Json[] | { [key: string]: Json };
type Failure = "missing" | "damaged" | "locked" | "offline" | "refused" | "timed-out" | "cancelled" | "unsupported";
export type BrowserJob = { id: string; kind: string; input: Json; finish?: boolean };
export type BrowserResult = { ok: true; value: Json } | { ok: false; error: Failure };
type Inputs = {
  path: string; key: string; bytes: string; value: Json; count: number;
  url: string; method: string; headers: Record<string, string>; body?: string;
  retryable: boolean; idempotencyKey: string; name: string; input: Json;
};

const limits: Record<string, number> = {
  request: 30_000, "file-read": 10_000, "file-write": 30_000, "file-delete": 10_000,
  "setting-read": 10_000, "setting-write": 10_000, "key-read": 10_000, "key-write": 10_000,
  random: 10_000, action: 30_000,
};
const maxRandomBytes = 1_048_576;
// A longer setTimeout fires at once.
const maxTimeLimit = 2_147_483_647;

class JobFailure extends Error {
  constructor(readonly reason: Failure) { super(reason); }
}

function stopped(signal: AbortSignal): void {
  if (signal.aborted) throw new JobFailure("cancelled");
}

function encode(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
}

function decode(value: string): Uint8Array<ArrayBuffer> {
  try {
    const text = atob(value);
    return Uint8Array.from(text, (character) => character.charCodeAt(0));
  } catch {
    throw new JobFailure("damaged");
  }
}

function request<T>(value: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    value.onsuccess = () => resolve(value.result);
    value.onerror = () => reject(value.error);
  });
}

function validRevision(value: unknown): number {
  const revision = value === undefined ? 0 : value;
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0) throw new JobFailure("damaged");
  return revision;
}

function openDatabase(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open(`ouro-app:${name}`, 1);
    let blocked = false;
    opening.onupgradeneeded = () => opening.result.createObjectStore("data");
    opening.onsuccess = () => { if (blocked) opening.result.close(); else resolve(opening.result); };
    opening.onerror = () => reject(opening.error);
    opening.onblocked = () => { blocked = true; reject(new JobFailure("locked")); };
  });
}

// Completion, not the caller's signal, decides whether a write happened.
async function transact<T>(
  db: IDBDatabase,
  mode: IDBTransactionMode,
  signal: AbortSignal,
  work: (store: IDBObjectStore) => Promise<T>,
  onCommit?: () => void,
): Promise<T> {
  stopped(signal);
  const tx = db.transaction("data", mode, mode === "readwrite" ? { durability: "strict" } : undefined);
  const finished = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => {
      try { onCommit?.(); resolve(); } catch (error) { reject(error); }
    };
    tx.onabort = () => reject(tx.error ?? new JobFailure("cancelled"));
    tx.onerror = () => {};
  });
  const abort = () => { try { tx.abort(); } catch { /* Already committed or aborted. */ } };
  signal.addEventListener("abort", abort, { once: true });
  try {
    const result = await work(tx.objectStore("data"));
    await finished;
    return result;
  } catch (error) {
    abort();
    await finished.catch(() => {});
    throw error;
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

function validCount(value: unknown): boolean {
  return Number.isSafeInteger(value) && (value as number) >= 0;
}

function validId(id: unknown): id is string {
  return typeof id === "string" && id.trim() !== "";
}

// The host model's rules for an entry.
function isInboxEntry(entry: unknown, protocol: InboxProtocol): entry is InboxEntry {
  if (entry === null || typeof entry !== "object" || ![Object.prototype, null].includes(Object.getPrototypeOf(entry))) return false;
  const { id, value, tries, ...rest } = entry as Record<string, unknown>;
  if (Object.keys(rest).length || !validId(id) || !Object.hasOwn(entry, "value")) return false;
  if (Object.hasOwn(entry, "tries") && !validCount(tries)) return false;
  try {
    return typeof protocol.stringifyJson(value) === "string";
  } catch {
    return false;
  }
}

// A copy made at the call, so a caller's later change is not what gets saved.
function copyEntry(entry: InboxEntry, protocol: InboxProtocol): InboxEntry {
  if (!isInboxEntry(entry, protocol)) throw new TypeError("An inbox entry needs a non-empty id, a JSON value and, at most, a count of tries");
  return structuredClone(entry);
}

async function appendRecord(store: IDBObjectStore, entry: InboxEntry): Promise<void> {
  const key = `inbox:${entry.id}`;
  if (await request(store.getKey(key)) !== undefined) return;
  const order = validRevision(await request(store.get("inbox-order")));
  if (order === Number.MAX_SAFE_INTEGER) throw new JobFailure("refused");
  store.put({ ...entry, order }, key);
  store.put(order + 1, "inbox-order");
}

// Every entry is checked before any is changed, so a damaged one never leaves the others half reset.
async function loadInbox(store: IDBObjectStore, appVersion: string, protocol: InboxProtocol): Promise<InboxEntry[]> {
  const range = IDBKeyRange.bound("inbox:", "inbox;", false, true);
  const [keys, values, version] = await Promise.all([
    request(store.getAllKeys(range)),
    request(store.getAll(range) as IDBRequest<unknown[]>),
    request(store.get("inbox-version") as IDBRequest<unknown>),
  ]);
  const records = values.map((record, index) => {
    const { order, ...entry } = (record ?? {}) as InboxRecord;
    if (!validCount(order) || !isInboxEntry(entry, protocol) || keys[index] !== `inbox:${entry.id}`) throw new JobFailure("damaged");
    return { order, entry };
  }).sort((a, b) => a.order - b.order);
  if (version !== undefined && typeof version !== "string") throw new JobFailure("damaged");
  if (version !== appVersion) {
    if (version !== undefined) {
      for (const { order, entry } of records) {
        delete entry.tries;
        store.put({ ...entry, order }, `inbox:${entry.id}`);
      }
    }
    store.put(appVersion, "inbox-version");
  }
  return records.map(({ entry }) => entry);
}

function checkVersion(appVersion: string): void {
  if (!validId(appVersion)) throw new TypeError("The app version must be a non-empty string");
}

// Each store has its own directory, so one store's cleanup never sees another's files.
async function blobDirectory(name: string, create: boolean): Promise<FileSystemDirectoryHandle> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(name)));
  const folder = Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
  const root = await navigator.storage.getDirectory();
  return (await root.getDirectoryHandle("ouro-app-blobs", { create })).getDirectoryHandle(folder, { create });
}

/**
 * An exclusive Web Lock. Release stops the owner's work, then waits for its reads, writes and file cleanup to end
 * before another tab gets the lock.
 */
export class BrowserStoreLock {
  private readonly controller = new AbortController();
  private readonly pending = new Set<Promise<unknown>>();
  private readonly database: Promise<IDBDatabase>;
  private readonly reads = new Set<Promise<unknown>>();
  private writes: Promise<unknown>;
  private releaseGate!: () => void;
  private readonly gate = new Promise<void>((resolve) => { this.releaseGate = resolve; });
  private done: Promise<void> = Promise.resolve();

  private constructor(readonly name: string) {
    this.database = openDatabase(name);
    // An unopened database may fail even when no job was started.
    void this.database.catch(() => {});
    this.writes = this.track(this.sweep()).catch(() => {});
  }

  private track<T>(work: Promise<T>): Promise<T> {
    const settled = work.catch(() => {}).finally(() => { this.pending.delete(settled); });
    this.pending.add(settled);
    return work;
  }

  // Files a closed tab left. No write starts until the list is made, so it never names a file this owner is preparing.
  private async sweep(): Promise<void> {
    const dir = await blobDirectory(this.name, false);
    const names: string[] = [];
    for await (const name of dir.keys()) names.push(name);
    if (!names.length) return;
    const kept = new Set(await this.transaction("readonly", this.controller.signal, (store) =>
      request(store.getAll(IDBKeyRange.bound("file:", "file;", false, true)))));
    for (const name of names) if (!kept.has(name)) void this.track(dir.removeEntry(name)).catch(() => {});
  }

  // A blob name is never used twice, so once nothing points to it only reads that began earlier can need it.
  private removeReplaced(blob: string): void {
    void this.track(Promise.allSettled([...this.reads])
      .then(() => blobDirectory(this.name, false))
      .then((dir) => dir.removeEntry(blob)))
      .catch(() => { /* The next owner's sweep takes it. */ });
  }

  static async acquire(name: string, wait = false, signal?: AbortSignal): Promise<BrowserStoreLock | null> {
    let resolveAcquired!: (lock: BrowserStoreLock | null) => void;
    let rejectAcquired!: (error: unknown) => void;
    const acquired = new Promise<BrowserStoreLock | null>((resolve, reject) => {
      resolveAcquired = resolve;
      rejectAcquired = reject;
    });
    const options: LockOptions = wait ? {} : { ifAvailable: true };
    if (signal?.aborted) throw signal.reason;
    if (signal && wait) options.signal = signal;
    const rejectIfAborted = () => rejectAcquired(signal?.reason);
    if (signal && !wait) signal.addEventListener("abort", rejectIfAborted, { once: true });
    const done = navigator.locks.request<void>(`ouro-app:${name}`, options, async (lock) => {
      signal?.removeEventListener("abort", rejectIfAborted);
      if (signal?.aborted) { rejectAcquired(signal.reason); return; }
      if (!lock) { resolveAcquired(null); return; }
      const owner = new BrowserStoreLock(name);
      owner.done = done;
      resolveAcquired(owner);
      await owner.gate;
      // Work that ends can start a cleanup.
      while (owner.pending.size) await Promise.all(owner.pending);
      void owner.database.then((db) => db.close(), () => {});
    });
    void done.catch((error: unknown) => {
      signal?.removeEventListener("abort", rejectIfAborted);
      rejectAcquired(error);
    });
    return acquired;
  }

  async release(): Promise<void> {
    this.controller.abort();
    this.releaseGate();
    await this.done;
  }

  private signal(signal: AbortSignal): AbortSignal {
    return AbortSignal.any([signal, this.controller.signal]);
  }

  // Completion, not the caller's signal, decides whether a prepared blob became reachable.
  private async transaction<T>(
    mode: IDBTransactionMode,
    signal: AbortSignal,
    work: (store: IDBObjectStore) => Promise<T>,
    onCommit?: () => void,
  ): Promise<T> {
    return transact(await this.database, mode, signal, work, onCommit);
  }

  // Release aborts these, and waits for them before another owner gets the lock.
  private owned<T>(work: (store: IDBObjectStore) => Promise<T>): Promise<T> {
    return this.track(this.transaction("readwrite", this.controller.signal, work));
  }

  /**
   * Saves a call or errand for whichever tab owns the store, without taking the lock. It resolves once the entry is
   * committed. An id already there keeps its value and tries. Nothing tells a live owner: its runtime has to, and an
   * owner reads the whole inbox when it takes the lock.
   */
  static async appendInbox(name: string, entry: InboxEntry, protocol: InboxProtocol): Promise<void> {
    const copy = copyEntry(entry, protocol);
    const db = await openDatabase(name);
    try {
      await transact(db, "readwrite", new AbortController().signal, (store) => appendRecord(store, copy));
    } finally {
      db.close();
    }
  }

  /**
   * The saved entries, oldest first. A new app version clears every entry's tries, in the same transaction.
   *
   * @claim "A new app version clears every entry's tries" scripts/app-host-browser.test.mjs verify:testExists(scripts/app-host-browser.test.mjs::app host runs storage and lock cases in Chromium)
   */
  async readInbox(appVersion: string, protocol: InboxProtocol): Promise<InboxEntry[]> {
    checkVersion(appVersion);
    return this.owned((store) => loadInbox(store, appVersion, protocol));
  }

  /**
   * The `store` of the host model's `open` and `lock-acquired` inputs for a web host, read in one transaction. Its
   * `unprovedStarts` is 0, because only a phone host keeps that count.
   *
   * @claim "Its `unprovedStarts` is 0" registry/ouro/lib/ouro/app-host-browser.ts verify:fileLine(registry/ouro/lib/ouro/app-host-browser.ts, /unprovedStarts: 0, inbox:/)
   */
  async readStore(appVersion: string, protocol: InboxProtocol): Promise<{ revision: number; unprovedStarts: number; inbox: InboxEntry[] }> {
    checkVersion(appVersion);
    return this.owned(async (store) => {
      const revision = validRevision(await request(store.get("revision")));
      return { revision, unprovedStarts: 0, inbox: await loadInbox(store, appVersion, protocol) };
    });
  }

  /**
   * Sets the tries of an entry that is still there. It never adds an entry or changes a value.
   *
   * @claim "It never adds an entry or changes a value" scripts/app-host-browser.test.mjs verify:testExists(scripts/app-host-browser.test.mjs::app host runs storage and lock cases in Chromium)
   */
  async countInbox(entry: InboxEntry): Promise<void> {
    const { id, tries = 0 } = entry;
    if (!validId(id) || !validCount(tries)) throw new TypeError("Counting needs a non-empty id and a count of tries");
    await this.owned(async (store) => {
      const key = `inbox:${id}`;
      const record = await request(store.get(key)) as InboxRecord | undefined;
      if (record === undefined) return;
      const { tries: _, ...rest } = record;
      store.put(tries ? { ...rest, tries } : rest, key);
    });
  }

  async deleteInbox(id: string): Promise<void> {
    if (!validId(id)) throw new TypeError("Deleting needs a non-empty id");
    await this.owned(async (store) => { store.delete(`inbox:${id}`); });
  }

  /**
   * Performs one of the host model's effects if it is an inbox effect, and says whether it was. Await it before the
   * next effect. A host without the lock appends with `appendInbox` instead.
   */
  async performInbox(effect: { type: string; action?: unknown; entry?: unknown }, protocol: InboxProtocol): Promise<boolean> {
    if (effect.type !== "inbox") return false;
    const entry = effect.entry as InboxEntry;
    if (effect.action === "append") {
      const copy = copyEntry(entry, protocol);
      await this.owned((store) => appendRecord(store, copy));
    } else if (effect.action === "count") await this.countInbox(entry);
    else if (effect.action === "delete") await this.deleteInbox(entry.id);
    else throw new TypeError(`Unknown inbox action ${String(effect.action)}`);
    return true;
  }

  async revision(signal: AbortSignal): Promise<number> {
    const active = this.signal(signal);
    return this.track(this.transaction("readonly", active, async (store) => validRevision(await request(store.get("revision")))));
  }

  /** Calls `landed` with the store's new revision once a write commits, even when its job was stopped first. */
  async perform(job: BrowserJob, signal: AbortSignal, landed?: (revision: number) => void): Promise<Json> {
    const active = this.signal(signal);
    if (["file-write", "file-delete", "setting-write", "key-write"].includes(job.kind)) {
      const operation = this.track(this.writes.then(() => this.performJob(job, active, landed)));
      this.writes = operation.catch(() => {});
      return operation;
    }
    const operation = this.track(this.performJob(job, active));
    if (job.kind === "file-read") {
      const reading = operation.catch(() => {}).finally(() => { this.reads.delete(reading); });
      this.reads.add(reading);
    }
    return operation;
  }

  private async performJob(job: BrowserJob, active: AbortSignal, landed?: (revision: number) => void): Promise<Json> {
    stopped(active);
    const input = job.input as unknown as Inputs;
    const id = job.kind.startsWith("file-") ? input.path : input.key;
    const entry = `${job.kind.split("-")[0]}:${id}`;
    if (job.kind === "file-read" || job.kind === "setting-read" || job.kind === "key-read") {
      const data = await this.transaction("readonly", active, async (store) => {
        const value = await request(store.get(entry));
        const master = job.kind === "key-read" ? await request(store.get("master")) : undefined;
        return { value, master };
      });
      if (data.value === undefined) throw new JobFailure("missing");
      if (job.kind === "setting-read") return data.value as Json;
      if (job.kind === "file-read") {
        try {
          const dir = await blobDirectory(this.name, false);
          const file = await (await dir.getFileHandle(data.value as string)).getFile();
          stopped(active);
          const reader = file.stream().getReader();
          const cancel = () => { void reader.cancel().catch(() => {}); };
          active.addEventListener("abort", cancel, { once: true });
          try {
            const chunks: Uint8Array[] = [];
            while (true) {
              const next = await reader.read();
              stopped(active);
              if (next.done) break;
              chunks.push(next.value);
            }
            const length = chunks.reduce((total, chunk) => total + chunk.length, 0);
            const bytes = new Uint8Array(length);
            let offset = 0;
            for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
            return encode(bytes);
          } finally {
            active.removeEventListener("abort", cancel);
            reader.releaseLock();
          }
        } catch (error) {
          stopped(active);
          if (error instanceof JobFailure) throw error;
          throw new JobFailure("damaged");
        }
      }
      try {
        if (!data.master) throw new Error("Missing encryption key");
        const record = data.value as { iv: Uint8Array<ArrayBuffer>; bytes: ArrayBuffer };
        const plaintext = await crypto.subtle.decrypt({ name: "AES-GCM", iv: record.iv, additionalData: new TextEncoder().encode(id) }, data.master as CryptoKey, record.bytes);
        stopped(active);
        return encode(new Uint8Array(plaintext));
      } catch (error) {
        if (error instanceof JobFailure) throw error;
        throw new JobFailure("damaged");
      }
    }

    let prepared: unknown;
    let master: CryptoKey | undefined;
    let preparedFile: { dir: FileSystemDirectoryHandle; blob: string } | undefined;
    let committed = false;
    let nextRevision = 0;
    let replaced: unknown;
    try {
      if (job.kind === "file-write") {
        const bytes = decode(input.bytes);
        const dir = await blobDirectory(this.name, true);
        const blob = crypto.randomUUID();
        const file = await dir.getFileHandle(blob, { create: true });
        preparedFile = { dir, blob };
        stopped(active);
        const writable = await file.createWritable();
        const abort = () => { void writable.abort().catch(() => {}); };
        active.addEventListener("abort", abort, { once: true });
        try { await writable.write(bytes); stopped(active); await writable.close(); }
        catch (error) { await writable.abort().catch(() => {}); throw error; }
        finally { active.removeEventListener("abort", abort); }
        prepared = blob;
      } else if (job.kind === "setting-write") {
        prepared = input.value;
      } else if (job.kind === "key-write") {
        master = await this.transaction("readonly", active, async (store) => await request(store.get("master")) as CryptoKey | undefined);
        master ??= await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const bytes = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(id) }, master, decode(input.bytes));
        prepared = { iv, bytes };
      } else if (job.kind !== "file-delete") {
        throw new JobFailure("unsupported");
      }
      stopped(active);
      await this.transaction("readwrite", active, async (store) => {
        const revision = validRevision(await request(store.get("revision")));
        if (revision === Number.MAX_SAFE_INTEGER) throw new JobFailure("refused");
        if (job.kind.startsWith("file-")) replaced = await request(store.get(entry));
        if (job.kind === "file-delete") {
          if (replaced === undefined) throw new JobFailure("missing");
          store.delete(entry);
        } else {
          store.put(prepared, entry);
          if (master) store.put(master, "master");
        }
        nextRevision = revision + 1;
        store.put(nextRevision, "revision");
      }, () => {
        committed = true;
        if (typeof replaced === "string") this.removeReplaced(replaced);
        landed?.(nextRevision);
      });
      return null;
    } finally {
      if (preparedFile && !committed) await preparedFile.dir.removeEntry(preparedFile.blob).catch(() => {});
    }
  }
}

type Handler = (input: Json, signal: AbortSignal) => Promise<Json>;

/**
 * Core's protocol checks: the host model's AppHostProtocol has them all.
 * @claim "the host model's AppHostProtocol has them all" registry/ouro/lib/ouro/app-host-model.ts verify:fileLine(registry/ouro/lib/ouro/app-host-model.ts, /^\s+version: number;/) verify:fileLine(registry/ouro/lib/ouro/app-host-model.ts, /^\s+checkReplyPart\(/) verify:fileLine(registry/ouro/lib/ouro/app-host-model.ts, /^\s+checkMessage\(/)
 */
export type BrowserJobProtocol = {
  version: number;
  checkReplyPart(value: unknown): string[];
  checkMessage(value: unknown, originatingJob?: unknown): string[];
};

/** What a runner tells its host. */
export type BrowserJobHost = {
  /** A store job is starting platform work that may outlive its answer. */
  started?(id: string, generation: number): void;
  /**
   * Called exactly once for each job.
   * @claim "Called exactly once for each job" scripts/app-host-browser.test.mjs verify:testExists(scripts/app-host-browser.test.mjs::app host runs storage and lock cases in Chromium)
   */
  answer(id: string, result: BrowserResult, generation: number): void;
  /**
   * A save landed, and the store is now at this revision. It comes before the store's lock is released, and before the
   * job's `ok`. A job answered `cancelled` or `timed-out` may still have landed, so it can also come after that answer.
   * If delivery throws, the runner reports the failure and withholds settlement; discard the host rather than restart
   * a brain with a potentially stale revision.
   */
  committed(id: string, revision: number, generation: number): void;
  /** The store job can no longer commit. */
  settled?(id: string, generation: number): void;
  /** A job gave a result it can't have. The job is answered `refused`. */
  report(id: string, problems: string[], generation: number): void;
};

/**
 * Connects a BrowserJobs runner to the host model's synchronous input dispatcher.
 * Apply inputs synchronously and process effects in order; await lock release before reacquiring it.
 *
 * @internal
 * @example
 * const callbacks = browserJobModelHost(dispatch, () => Date.now(), report);
 */
export function browserJobModelHost(
  dispatch: (input: Parameters<typeof stepAppHostModel>[1]) => void,
  now: () => number | bigint,
  report: BrowserJobHost["report"],
): BrowserJobHost {
  return {
    started: (id, generation) => dispatch({ type: "job-started", id, generation, now: now() }),
    answer: (id, answer, generation) => dispatch({ type: "job-result", id, generation, answer, now: now() }),
    committed: (id, revision, generation) => dispatch({ type: "job-committed", id, revision, generation, now: now() }),
    settled: (id, generation) => dispatch({ type: "job-settled", id, generation, now: now() }),
    report,
  };
}

/**
 * Runs core's jobs for the host model. A generation is one brain's lifetime, as in the model's effects: core lets a new
 * brain use an old one's job ids, and an old brain's saves run on after it is dropped.
 */
export class BrowserJobs {
  private readonly jobs = new Map<string, { controller: AbortController; finish: (result: BrowserResult) => void }>();
  private readonly used = new Set<string>();
  private readonly timeLimits: Readonly<Record<string, number>>;
  private generation = -1;

  constructor(
    private readonly store: BrowserStoreLock,
    private readonly host: BrowserJobHost,
    private readonly protocol: BrowserJobProtocol,
    private readonly actions: Record<string, Handler> = {},
    timeLimits: Record<string, number> = {},
    private readonly appJobs: Record<string, Handler> = {},
  ) {
    for (const [kind, limit] of Object.entries(timeLimits)) {
      if (!this.capabilities().includes(kind)) throw new RangeError(`No job of kind ${kind} to limit`);
      if (!Number.isFinite(limit) || limit <= 0 || limit > maxTimeLimit) {
        throw new RangeError(`The time limit for ${kind} must be between 0 and ${maxTimeLimit} milliseconds`);
      }
    }
    this.timeLimits = { ...limits, ...timeLimits };
  }

  capabilities(): string[] {
    return [...Object.keys(limits), ...Object.keys(this.appJobs).filter((kind) => kind.startsWith("App.") && kind.length > 4)];
  }

  start(job: BrowserJob, generation: number): void {
    if (!Number.isSafeInteger(generation) || generation < 0 || generation < this.generation) {
      throw new RangeError(`Job ${job.id} is from generation ${generation}, before generation ${this.generation}`);
    }
    if (generation > this.generation) {
      this.generation = generation;
      this.used.clear();
    }
    if (this.used.has(job.id)) throw new Error(`Job ${job.id} was already started`);
    this.used.add(job.id);
    if (this.protocol.checkReplyPart({ v: this.protocol.version, jobs: [job] }).length) {
      this.host.answer(job.id, { ok: false, error: "refused" }, generation);
      return;
    }
    if (!this.capabilities().includes(job.kind)) {
      this.host.answer(job.id, { ok: false, error: "unsupported" }, generation);
      return;
    }
    const controller = new AbortController();
    const running = `${generation}:${job.id}`;
    const finish = (result: BrowserResult) => {
      if (!this.jobs.delete(running)) return;
      clearTimeout(timer);
      this.host.answer(job.id, result, generation);
    };
    const timer = setTimeout(() => {
      controller.abort();
      finish({ ok: false, error: "timed-out" });
    }, this.timeLimits[job.kind] ?? 30_000);
    this.jobs.set(running, { controller, finish });
    const saving = ["file-write", "file-delete", "setting-write", "key-write"].includes(job.kind);
    if (saving) {
      try {
        this.host.started?.(job.id, generation);
      } catch (error) {
        try { finish({ ok: false, error: "refused" }); } catch { /* Preserve the original callback error. */ }
        try { this.host.settled?.(job.id, generation); } catch { /* Preserve the original callback error. */ }
        throw error;
      }
    }
    let commitDeliveryFailed = false;
    const settle = (result: BrowserResult) => {
      if (!this.jobs.has(running)) return;
      const problems = this.problems(job, result);
      finish(problems.length ? { ok: false, error: "refused" } : result);
      if (problems.length) this.host.report(job.id, problems, generation);
    };
    const landed = (revision: number) => {
      try {
        this.host.committed(job.id, revision, generation);
      } catch (error) {
        commitDeliveryFailed = true;
        try { this.host.report(job.id, ["Could not deliver the committed revision"], generation); } catch { /* Fail closed. */ }
        throw error;
      }
    };
    void this.run(job, controller.signal, landed).then(
      (value) => { try { settle({ ok: true, value }); } finally { if (saving && !commitDeliveryFailed) this.host.settled?.(job.id, generation); } },
      (error: unknown) => { try { settle({ ok: false, error: this.reason(job.kind, error) }); } finally { if (saving && !commitDeliveryFailed) this.host.settled?.(job.id, generation); } },
    );
  }

  cancel(id: string, generation: number): void {
    const job = this.jobs.get(`${generation}:${id}`);
    if (!job) return;
    job.controller.abort();
    job.finish({ ok: false, error: "cancelled" });
  }

  private problems(job: BrowserJob, result: BrowserResult): string[] {
    try {
      return this.protocol.checkMessage({ v: this.protocol.version, now: 0, type: "answer", id: job.id, result }, job);
    } catch (error) {
      return [`The result could not be checked: ${String(error)}`];
    }
  }

  private reason(kind: string, error: unknown): Failure {
    if (error instanceof JobFailure) {
      if (kind === "random" && !["refused", "timed-out", "cancelled", "unsupported"].includes(error.reason)) return "refused";
      if (kind === "file-delete" && !["missing", "locked", "refused", "timed-out", "cancelled", "unsupported"].includes(error.reason)) return "refused";
      if (kind === "request" && !["damaged", "offline", "refused", "timed-out", "cancelled", "unsupported"].includes(error.reason)) return "refused";
      if (kind !== "request" && !kind.startsWith("App.") && error.reason === "offline") return "refused";
      return error.reason;
    }
    if (kind === "request") return navigator.onLine ? "refused" : "offline";
    if (error instanceof DOMException && error.name === "NotFoundError") return kind === "file-delete" ? "missing" : "damaged";
    if (error instanceof DOMException && (error.name === "NotAllowedError" || error.name === "SecurityError" || error.name === "QuotaExceededError")) return "refused";
    return kind === "random" || kind === "file-delete" ? "refused" : "damaged";
  }

  private async run(job: BrowserJob, signal: AbortSignal, landed: (revision: number) => void): Promise<Json> {
    const input = job.input as unknown as Inputs;
    if (job.kind === "request") {
      const headers = new Headers(input.headers);
      if (input.retryable) headers.set("Idempotency-Key", input.idempotencyKey);
      const response = await fetch(input.url, {
        method: input.method, headers, signal,
        ...(input.body === undefined ? {} : { body: decode(input.body) }),
      });
      if (response.status < 100 || response.status > 599) throw new JobFailure("damaged");
      const responseHeaders: Record<string, string> = {};
      response.headers.forEach((value, key) => { responseHeaders[key] = value; });
      return { status: response.status, headers: responseHeaders, body: encode(new Uint8Array(await response.arrayBuffer())) };
    }
    if (job.kind === "random") {
      if (!Number.isSafeInteger(input.count) || input.count < 1 || input.count > maxRandomBytes) throw new JobFailure("refused");
      const bytes = new Uint8Array(input.count);
      for (let offset = 0; offset < bytes.length; offset += 65_536) crypto.getRandomValues(bytes.subarray(offset, offset + 65_536));
      return encode(bytes);
    }
    if (job.kind === "action") {
      const handler = Object.hasOwn(this.actions, input.name) ? this.actions[input.name] : undefined;
      if (!handler) throw new JobFailure("unsupported");
      return handler(input.input, signal);
    }
    if (job.kind.startsWith("App.") && Object.hasOwn(this.appJobs, job.kind)) {
      return this.appJobs[job.kind]!(job.input, signal);
    }
    return this.store.perform(job, signal, landed);
  }
}
