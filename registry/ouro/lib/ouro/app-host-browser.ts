import {
  JOB_ERRORS,
  JOB_ERRORS_BY_KIND,
  STORE_JOBS,
  stringifyAppHostJson,
  type Job,
  type JobError,
  type JobResults,
  type Json,
} from "@/registry/ouro/lib/ouro/app-host-core";

export type InboxEntry = { id: string; value: Json; tries?: number };
export type StoreState = { revision: number; unprovedStarts: number; inbox: InboxEntry[] };
export type JobResult = { ok: true; value: unknown } | { ok: false; error: JobError };
/** Does an action or an `App.` job. Throw an `AppHostJobError` to say what went wrong. */
export type JobHandler = (input: Json, signal: AbortSignal) => Json | Promise<Json>;

type StoreJob = Extract<Job, { kind: "file-read" | "file-write" | "file-delete" | "setting-read" | "setting-write" | "key-read" | "key-write" }>;
/** `order` keeps arrival order, which the ids don't. */
type InboxRecord = InboxEntry & { order: number };
type KeyRecord = { iv: Uint8Array<ArrayBuffer>; bytes: ArrayBuffer };

const TIME_LIMITS: Record<string, number> = {
  request: 30_000, "file-read": 10_000, "file-write": 30_000, "file-delete": 10_000,
  "setting-read": 10_000, "setting-write": 10_000, "key-read": 10_000, "key-write": 10_000,
  random: 10_000, action: 30_000,
};
const APP_JOB_TIME_LIMIT = 30_000;
const MAX_RANDOM_BYTES = 1_048_576;
// getRandomValues refuses more than this at once.
const RANDOM_CHUNK = 65_536;

/**
 * What an app's own job handler throws to choose the error its brain is told.
 *
 * @internal
 * @example
 * throw new AppHostJobError("offline");
 */
export class AppHostJobError extends Error {
  constructor(readonly reason: JobError) {
    super(reason);
    this.name = "AppHostJobError";
  }
}

const failed = (reason: JobError) => new AppHostJobError(reason);

function stopIfCancelled(signal: AbortSignal): void {
  if (signal.aborted) throw failed("cancelled");
}

/** Waits for work that can't be stopped, but no longer than the job that wants it. */
function untilCancelled<T>(work: Promise<T>, signal: AbortSignal | undefined): Promise<T> {
  if (!signal) return work;
  return new Promise((resolve, reject) => {
    const stop = () => reject(failed("cancelled"));
    if (signal.aborted) stop();
    signal.addEventListener("abort", stop, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", stop));
  });
}

/** The error a brain is told. An error nobody named is `refused`, which claims the least about somebody's data. */
function reasonFor(kind: string, error: unknown): JobError {
  const name = error instanceof DOMException ? error.name : "";
  const reason: JobError =
    error instanceof AppHostJobError ? error.reason
    : kind === "request" ? (navigator.onLine ? "refused" : "offline")
    // A lost connection to the database. The data is still there, so it must not read as damage.
    : name === "InvalidStateError" || name === "UnknownError" ? "locked"
    : name === "NotReadableError" ? "damaged"
    : "refused";
  const allowed: readonly JobError[] = Object.hasOwn(JOB_ERRORS_BY_KIND, kind)
    ? JOB_ERRORS_BY_KIND[kind as keyof typeof JOB_ERRORS_BY_KIND] : JOB_ERRORS;
  return allowed.includes(reason) ? reason : "refused";
}

function resultOf<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function openDatabase(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open(`ouro-app:${name}`, 1);
    opening.onupgradeneeded = () => { opening.result.createObjectStore("data"); };
    opening.onsuccess = () => resolve(opening.result);
    opening.onerror = () => reject(opening.error);
  });
}

/** Whether a transaction committed is decided by its completion, not by the caller's signal. */
async function settled<T>(tx: IDBTransaction, signal: AbortSignal | undefined, work: (data: IDBObjectStore) => Promise<T>): Promise<T> {
  const finished = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? failed("cancelled"));
  });
  finished.catch(() => {});
  const abort = () => { try { tx.abort(); } catch { /* It has committed or stopped already. */ } };
  signal?.addEventListener("abort", abort, { once: true });
  try {
    const result = await work(tx.objectStore("data"));
    await finished;
    return result;
  } catch (error) {
    abort();
    await finished.catch(() => {});
    throw signal?.aborted ? failed("cancelled") : tx.error ?? error;
  } finally {
    signal?.removeEventListener("abort", abort);
  }
}

const isSave = (kind: string): boolean => (STORE_JOBS as readonly string[]).includes(kind);
const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;

function revisionFrom(value: unknown): number {
  if (value === undefined) return 0;
  if (!isCount(value)) throw failed("damaged");
  return value;
}

/** A view on part of a bigger buffer would be stored with the whole of it. */
const ownBytes = (bytes: Uint8Array): Uint8Array =>
  bytes.byteLength === bytes.buffer.byteLength ? bytes : bytes.slice();

function entryFrom(key: IDBValidKey, record: unknown): { entry: InboxEntry; order: number } | null {
  if (record === null || typeof record !== "object") return null;
  const { id, value, tries, order } = record as Partial<InboxRecord>;
  if (typeof id !== "string" || key !== `inbox:${id}` || !isCount(order) || (tries !== undefined && !isCount(tries))) return null;
  try {
    stringifyAppHostJson(value as Json);
  } catch {
    return null;
  }
  return { entry: { id, value: value as Json, ...(tries ? { tries } : {}) }, order };
}

/**
 * One app's files, settings, keys and inbox, in the browser's database. Every save is one transaction that also moves
 * the revision on, so a tab closed midway leaves the old value or the new one.
 *
 * Only `append` may be used without the store's lock.
 *
 * File bytes are in the database too: WebKit has no private file system in a private window.
 *
 * @internal
 * @example
 * const store = new BrowserStore("shopping");
 */
export class BrowserStore {
  private opened: Promise<IDBDatabase> | null = null;
  private writes: Promise<unknown> = Promise.resolve();
  private readonly pending = new Set<Promise<unknown>>();

  constructor(private readonly name: string) {}

  /** The revision and the inbox, oldest entry first. A new version of the app clears every entry's tries. */
  readState(appVersion: string): Promise<{ state: StoreState; unreadable: number }> {
    return this.track(this.transaction("readwrite", undefined, async (data) => {
      const revision = revisionFrom(await resultOf(data.get("revision")));
      const range = IDBKeyRange.bound("inbox:", "inbox;", false, true);
      const [keys, records, version] = await Promise.all([
        resultOf(data.getAllKeys(range)), resultOf(data.getAll(range) as IDBRequest<unknown[]>), resultOf(data.get("inbox-version")),
      ]);
      const read = records.map((record, index) => entryFrom(keys[index]!, record));
      const found = read.filter((item) => item !== null).sort((a, b) => a.order - b.order);
      if (version !== appVersion) {
        for (const { entry, order } of found) {
          if (entry.tries === undefined) continue;
          delete entry.tries;
          data.put({ ...entry, order }, `inbox:${entry.id}`);
        }
        data.put(appVersion, "inbox-version");
      }
      // Only a phone keeps a count of starts: a browser can't be stopped from opening a page.
      const state = { revision, unprovedStarts: 0, inbox: found.map((item) => item.entry) };
      return { state, unreadable: read.length - found.length };
    }));
  }

  /** Keeps a link, a push or an errand for whichever tab has the store. An entry already there stays as it is. */
  append({ id, value, tries }: InboxEntry): Promise<void> {
    return this.track(this.transaction("readwrite", undefined, async (data) => {
      if (await resultOf(data.getKey(`inbox:${id}`)) !== undefined) return;
      const order = revisionFrom(await resultOf(data.get("inbox-order")));
      data.put({ id, value, order, ...(tries ? { tries } : {}) }, `inbox:${id}`);
      data.put(order + 1, "inbox-order");
    }));
  }

  deleteEntry(id: string): Promise<void> {
    return this.track(this.transaction("readwrite", undefined, async (data) => { data.delete(`inbox:${id}`); }));
  }

  /** Notes how often an entry has been tried, if it is still there. */
  countTries(id: string, tries: number): Promise<void> {
    return this.track(this.transaction("readwrite", undefined, async (data) => {
      const record = await resultOf(data.get(`inbox:${id}`) as IDBRequest<InboxRecord | undefined>);
      if (record) data.put({ ...record, tries }, `inbox:${id}`);
    }));
  }

  /** Does one job. A read sees every save asked for before it. */
  perform(job: StoreJob, signal: AbortSignal): Promise<Json | Uint8Array> {
    const work = this.track(this.writes.then(() => {
      stopIfCancelled(signal);
      return this.performNow(job, signal);
    }));
    if (isSave(job.kind)) this.writes = work.catch(() => {});
    return work;
  }

  /** Resolves once nothing is under way, so another tab can have the store. A cancelled save can't begin to write. */
  async idle(): Promise<void> {
    while (this.pending.size) await Promise.all(this.pending);
  }

  async close(): Promise<void> {
    await this.idle();
    const { opened } = this;
    this.opened = null;
    (await opened?.catch(() => null))?.close();
  }

  private track<T>(work: Promise<T>): Promise<T> {
    const ended = work.then(() => {}, () => {}).finally(() => { this.pending.delete(ended); });
    this.pending.add(ended);
    return work;
  }

  private connect(): Promise<IDBDatabase> {
    if (this.opened) return this.opened;
    const opening = openDatabase(this.name);
    const forget = () => { if (this.opened === opening) this.opened = null; };
    this.opened = opening;
    opening.then((db) => {
      // The browser can close it by itself: Safari does while an app is in the back.
      db.onclose = forget;
      db.onversionchange = () => { forget(); db.close(); };
    }, forget);
    return opening;
  }

  private async transaction<T>(mode: IDBTransactionMode, signal: AbortSignal | undefined, work: (data: IDBObjectStore) => Promise<T>): Promise<T> {
    const begin = (db: IDBDatabase) => db.transaction("data", mode, mode === "readwrite" ? { durability: "strict" } : {});
    const opened = this.connect();
    const db = await untilCancelled(opened, signal);
    let tx: IDBTransaction;
    try {
      tx = begin(db);
    } catch {
      // The connection had closed. Nothing has begun, so it's safe to begin on a new one.
      db.close();
      // Other work may have opened the new one already.
      if (this.opened === opened) this.opened = null;
      tx = begin(await untilCancelled(this.connect(), signal));
    }
    return settled(tx, signal, work);
  }

  private save(signal: AbortSignal, put: (data: IDBObjectStore) => void | Promise<void>): Promise<null> {
    return this.transaction("readwrite", signal, async (data) => {
      const revision = revisionFrom(await resultOf(data.get("revision")));
      await put(data);
      data.put(revision + 1, "revision");
      return null;
    });
  }

  private async read(at: string, signal: AbortSignal): Promise<unknown> {
    const value = await this.transaction("readonly", signal, (data) => resultOf(data.get(at) as IDBRequest<unknown>));
    if (value === undefined) throw failed("missing");
    return value;
  }

  private async performNow(job: StoreJob, signal: AbortSignal): Promise<Json | Uint8Array> {
    switch (job.kind) {
      case "file-read": {
        const bytes = await this.read(`file:${job.input.path}`, signal);
        if (!(bytes instanceof Uint8Array)) throw failed("damaged");
        return bytes;
      }
      case "file-write": {
        const { path, bytes } = job.input;
        return this.save(signal, (data) => { data.put(ownBytes(bytes), `file:${path}`); });
      }
      case "file-delete": {
        const at = `file:${job.input.path}`;
        return this.save(signal, async (data) => {
          if (await resultOf(data.getKey(at)) === undefined) throw failed("missing");
          data.delete(at);
        });
      }
      case "setting-read":
        return await this.read(`setting:${job.input.key}`, signal) as Json;
      case "setting-write": {
        const { key, value } = job.input;
        return this.save(signal, (data) => { data.put(value, `setting:${key}`); });
      }
      case "key-read":
        return this.readKey(job.input.key, signal);
      case "key-write":
        return this.writeKey(job.input.key, job.input.bytes, signal);
    }
  }

  private async readKey(key: string, signal: AbortSignal): Promise<Uint8Array> {
    const record = await this.read(`key:${key}`, signal) as KeyRecord;
    const master = await this.transaction("readonly", signal, (data) => resultOf(data.get("master") as IDBRequest<CryptoKey>));
    try {
      return new Uint8Array(await untilCancelled(crypto.subtle.decrypt(sealFor(key, record.iv), master, record.bytes), signal));
    } catch {
      stopIfCancelled(signal);
      throw failed("damaged");
    }
  }

  private async writeKey(key: string, plain: Uint8Array, signal: AbortSignal): Promise<null> {
    const master = await this.transaction("readonly", signal, (data) => resultOf(data.get("master") as IDBRequest<CryptoKey | undefined>))
      ?? await untilCancelled(crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]), signal);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    // encrypt's types take no shared memory, so this is a copy.
    const record: KeyRecord = { iv, bytes: await untilCancelled(crypto.subtle.encrypt(sealFor(key, iv), master, new Uint8Array(plain)), signal) };
    return this.save(signal, (data) => {
      data.put(master, "master");
      data.put(record, `key:${key}`);
    });
  }
}

/** The key's name is sealed in with it, so one key's bytes can't be read under another's name. */
const sealFor = (key: string, iv: Uint8Array<ArrayBuffer>) => ({ name: "AES-GCM", iv, additionalData: new TextEncoder().encode(key) });

/**
 * Takes the lock that lets one tab at a time use a store. It resolves with what lets it go, or with null when another
 * tab has it and `wait` is off.
 *
 * @internal
 * @example
 * const letGo = await holdStoreLock("shopping");
 */
export function holdStoreLock(name: string, wait?: AbortSignal): Promise<(() => Promise<void>) | null> {
  return new Promise((resolve, reject) => {
    const done: Promise<void> = navigator.locks.request(`ouro-app:${name}`, wait ? { signal: wait } : { ifAvailable: true }, (lock) => {
      if (!lock) { resolve(null); return undefined; }
      return new Promise<void>((free) => { resolve(() => { free(); return done; }); });
    });
    done.catch(reject);
  });
}

/**
 * Does the jobs a brain asks for. It answers each job at most once, and not at all once it is cancelled: whoever
 * cancels a job has said so already.
 *
 * @internal
 * @example
 * const jobs = new BrowserJobs({ store, holdsStore: () => true, answer });
 */
export class BrowserJobs {
  private readonly running = new Map<string, { controller: AbortController; timer: ReturnType<typeof setTimeout>; saves: boolean }>();

  constructor(private readonly options: {
    store: BrowserStore;
    holdsStore: () => boolean;
    answer: (id: string, generation: number, result: JobResult) => void;
    /** What the `action` job does, by name. */
    actions?: Record<string, JobHandler> | undefined;
    /** The app's own jobs, by kind: each kind begins `App.`. */
    appJobs?: Record<string, JobHandler> | undefined;
    timeLimits?: Record<string, number> | undefined;
  }) {}

  capabilities(): string[] {
    return [...Object.keys(TIME_LIMITS), ...Object.keys(this.options.appJobs ?? {})];
  }

  start(job: Job, generation: number): void {
    const key = `${generation}:${job.id}`;
    const controller = new AbortController();
    const answer = (result: JobResult) => {
      const running = this.running.get(key);
      if (running?.controller !== controller) return;
      this.running.delete(key);
      clearTimeout(running.timer);
      this.options.answer(job.id, generation, result);
    };
    const timer = setTimeout(() => {
      answer({ ok: false, error: "timed-out" });
      controller.abort();
    }, this.options.timeLimits?.[job.kind] ?? TIME_LIMITS[job.kind] ?? APP_JOB_TIME_LIMIT);
    this.running.set(key, { controller, timer, saves: isSave(job.kind) });
    this.run(job, controller.signal).then(
      (value) => answer({ ok: true, value }),
      (error: unknown) => answer({ ok: false, error: reasonFor(job.kind, error) }),
    );
  }

  cancel(id: string, generation: number): void {
    this.stop(`${generation}:${id}`);
  }

  /** Cancels everything but the saves, which are left to land. */
  cancelAllButSaves(): void {
    for (const [key, { saves }] of [...this.running]) if (!saves) this.stop(key);
  }

  private stop(key: string): void {
    const running = this.running.get(key);
    if (!running) return;
    this.running.delete(key);
    clearTimeout(running.timer);
    running.controller.abort();
  }

  private async run(job: Job, signal: AbortSignal): Promise<unknown> {
    if (job.kind === "request") return request(job.input, signal);
    if (job.kind === "random") return randomBytes(job.input.count);
    if (job.kind === "action") return handle(this.options.actions, job.input.name, job.input.input, signal);
    if (job.kind.startsWith("App.")) return handle(this.options.appJobs, job.kind, job.input as Json, signal);
    if (!this.options.holdsStore()) throw failed("locked");
    return this.options.store.perform(job as StoreJob, signal);
  }
}

function handle(handlers: Record<string, JobHandler> | undefined, name: string, input: Json, signal: AbortSignal): Json | Promise<Json> {
  const handler = handlers && Object.hasOwn(handlers, name) ? handlers[name] : undefined;
  if (!handler) throw failed("unsupported");
  return handler(input, signal);
}

async function request(input: Extract<Job, { kind: "request" }>["input"], signal: AbortSignal): Promise<JobResults["request"]> {
  const headers = new Headers(input.headers);
  if (input.retryable) headers.set("Idempotency-Key", input.idempotencyKey);
  const response = await fetch(input.url, {
    method: input.method, headers, signal, ...(input.body === undefined ? {} : { body: new Uint8Array(input.body) }),
  });
  return { status: response.status, headers: Object.fromEntries(response.headers), body: new Uint8Array(await response.arrayBuffer()) };
}

function randomBytes(count: number): Uint8Array {
  if (count > MAX_RANDOM_BYTES) throw failed("refused");
  const bytes = new Uint8Array(count);
  for (let offset = 0; offset < count; offset += RANDOM_CHUNK) crypto.getRandomValues(bytes.subarray(offset, offset + RANDOM_CHUNK));
  return bytes;
}
