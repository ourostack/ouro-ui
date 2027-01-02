import { FRONT_JOBS, JOB_ERRORS_BY_KIND, STORE_JOBS, type Job, type JobError, type JobInputs, type Json, type SendOutcome } from "@/registry/ouro/lib/ouro/app-host-core";
import type { AppFiles } from "@/registry/ouro/lib/ouro/app-files";
import type { stepAppHostModel } from "@/registry/ouro/lib/ouro/app-host-model";

type Input = Parameters<typeof stepAppHostModel>[1];
type InboxEntry = Extract<Input, { type: "inbox-arrived" }>["entry"];
type Stored = Extract<Input, { type: "lock-acquired" }>["store"];
type Answer = Extract<Input, { type: "job-result" }>["answer"];
/** `order` keeps arrival order, which the ids don't. */
type InboxRecord = InboxEntry & { order: number };
type KeyRecord = { iv: Uint8Array<ArrayBuffer>; bytes: ArrayBuffer };

const TIME_LIMITS: Record<string, number> = {
  request: 30_000, "file-read": 10_000, "file-write": 30_000, "file-delete": 10_000, "file-list": 10_000, "setting-read": 10_000,
  "setting-write": 10_000, "setting-delete": 10_000, "key-read": 10_000, "key-write": 10_000, "key-delete": 10_000, random: 10_000, action: 30_000,
};
const APP_JOB_LIMIT = 30_000;
/** The longest delay setTimeout takes: https://developer.mozilla.org/en-US/docs/Web/API/Window/setTimeout#maximum_delay_value */
export const LONGEST_TIMER = 2_147_483_647;
const MOST_RANDOM_BYTES = 1_048_576;
const OPEN_MS = 10_000;
/** How long a browser has to say how a share ended after the person is back at the page. */
const SHARE_SETTLE_MS = 1_000;

/**
 * Why a job failed. An app's own handler throws one to choose the reason its brain hears.
 *
 * @internal
 */
export class JobFailure extends Error {
  readonly reason: JobError;
  constructor(reason: JobError) {
    super(reason);
    this.reason = reason;
  }
}

const settled = (work: Promise<unknown>): Promise<void> => work.then(() => {}, () => {});

function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function openDatabase(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open(`ouro-app:${name}`, 1);
    let late = false;
    // An open that another page blocks says nothing, and the app would wait on it with no page to show.
    const timer = setTimeout(() => {
      late = true;
      reject(new Error("The browser didn't open the app's store"));
    }, OPEN_MS);
    opening.onupgradeneeded = () => opening.result.createObjectStore("data");
    opening.onsuccess = () => {
      clearTimeout(timer);
      if (late) opening.result.close();
      else resolve(opening.result);
    };
    opening.onerror = () => {
      clearTimeout(timer);
      reject(opening.error);
    };
  });
}

/** Storing a view of a larger buffer would store the whole buffer. */
// Stryker disable next-line ConditionalExpression: a copy of a whole buffer stores the same bytes, only slower
const ownBytes = (bytes: Uint8Array): Uint8Array => bytes.byteLength === bytes.buffer.byteLength ? bytes : bytes.slice();

/**
 * One app's saved files, settings, keys and inbox, in one IndexedDB store with its revision.
 *
 * @internal
 */
export class BrowserStore {
  private readonly name: string;
  private opened: Promise<IDBDatabase> | null = null;
  private closed = false;
  /**
   * Each stoppable job's last transaction, by the signal that stops it.
   *
   * @claim "Each stoppable job's last transaction" registry/ouro/lib/ouro/app-host-browser.test.ts verify:testExists(registry/ouro/lib/ouro/app-host-browser.test.ts::an app's jobs > changes nothing once a save's cancel has ended, even one with its transaction open)
   */
  private readonly changing = new WeakMap<AbortSignal, Promise<void>>();
  // Keys are encrypted before they are stored, so without a queue a later write could land first.
  private keys: Promise<void> = Promise.resolve();

  private readonly watchers = new Set<Parameters<AppFiles["watch"]>[0]>();
  /** The saved files, as the app's pictures read them. */
  readonly files: AppFiles = {
    read: (path) => this.get(`file:${path}`) as Promise<Uint8Array>,
    watch: (changed) => {
      this.watchers.add(changed);
      return () => { this.watchers.delete(changed); };
    },
  };

  constructor(name: string) {
    this.name = name;
  }

  private changed(path: string, change: "written" | "deleted"): null {
    this.watchers.forEach((tell) => tell(path, change));
    return null;
  }

  private database(): Promise<IDBDatabase> {
    if (this.closed) return Promise.reject(new JobFailure("cancelled"));
    if (this.opened) return this.opened;
    const opened = openDatabase(this.name);
    const forget = () => { this.opened = null; };
    this.opened = opened;
    // The browser closes a database whose data the person clears; the next use opens a new one.
    opened.then((db) => { db.onclose = forget; }, forget);
    return opened;
  }

  /** The transaction's completion, not the signal, says whether it happened. */
  private async transact<T>(mode: IDBTransactionMode, work: (data: IDBObjectStore) => Promise<T>, signal?: AbortSignal): Promise<T> {
    const db = await this.database();
    signal?.throwIfAborted();
    const transaction = db.transaction("data", mode, { durability: "strict" });
    const ended = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error ?? new JobFailure("cancelled"));
    });
    const abort = () => { try { transaction.abort(); } catch { /* It has ended. */ } };
    signal?.addEventListener("abort", abort);
    if (signal) this.changing.set(signal, settled(ended));
    try {
      const value = await work(transaction.objectStore("data"));
      await ended;
      return value;
    } catch (error) {
      abort();
      await settled(ended);
      throw error;
    }
  }

  /** What a host reads when the lock comes. A new version of the app clears the tries, so what stopped the old one gets another chance. */
  read(appVersion: string): Promise<Stored> {
    return this.transact("readwrite", async (data) => {
      const [revision = 0, version, records] = await Promise.all([
        result<number | undefined>(data.get("revision")), result<unknown>(data.get("inbox-version")), this.records(data),
      ]);
      if (version !== appVersion) {
        for (const record of records) {
          delete record.tries;
          data.put(record, `inbox:${record.id}`);
        }
        data.put(appVersion, "inbox-version");
      }
      return { revision, unprovedStarts: 0, inbox: records.map(({ order: _order, ...entry }) => entry) };
    });
  }

  /** The inbox alone, which a host without the lock may read. */
  inbox(): Promise<InboxEntry[]> {
    return this.transact("readonly", async (data) => (await this.records(data)).map(({ order: _order, ...entry }) => entry));
  }

  private async records(data: IDBObjectStore): Promise<InboxRecord[]> {
    const records = await result<InboxRecord[]>(data.getAll(IDBKeyRange.bound("inbox:", "inbox;")));
    return records.sort((a, b) => a.order - b.order);
  }

  /** Adds an entry, unless its id is there. */
  append(entry: InboxEntry): Promise<void> {
    return this.transact("readwrite", async (data) => {
      if (await result(data.getKey(`inbox:${entry.id}`)) !== undefined) return;
      const order = await result<number | undefined>(data.get("inbox-order")) ?? 0;
      data.put({ ...entry, order }, `inbox:${entry.id}`);
      data.put(order + 1, "inbox-order");
    });
  }

  /** Saves an entry's new `tries`, if the entry is still there. */
  count(entry: InboxEntry): Promise<void> {
    return this.transact("readwrite", async (data) => {
      const record = await result<InboxRecord | undefined>(data.get(`inbox:${entry.id}`));
      if (record) data.put({ ...entry, value: record.value, order: record.order }, `inbox:${entry.id}`);
    });
  }

  remove(id: string): Promise<void> {
    return this.transact("readwrite", async (data) => { data.delete(`inbox:${id}`); });
  }

  /**
   * Ends once a job whose signal has aborted can't change the store. Only an open transaction has to be waited for: the
   * signal is read again before one is opened.
   */
  async stopped(signal: AbortSignal): Promise<void> {
    await this.changing.get(signal);
  }

  /**
   * Does a job that reads or changes the store. A change and its revision land together or not at all.
   *
   * @claim "A change and its revision land together or not at all" registry/ouro/lib/ouro/app-host-browser.test.ts verify:testExists(registry/ouro/lib/ouro/app-host-browser.test.ts::an app's browser store > keeps the old file and the old revision when a save is stopped %s)
   */
  perform(job: Job, signal: AbortSignal): Promise<unknown> {
    switch (job.kind) {
      case "file-read": return this.get(`file:${job.input.path}`, signal);
      case "file-write": return this.put(`file:${job.input.path}`, ownBytes(job.input.bytes), signal).then(() => this.changed(job.input.path, "written"));
      case "file-delete": return this.erase(`file:${job.input.path}`, signal).then(() => this.changed(job.input.path, "deleted"));
      case "file-list": return this.list(job.input.folder, signal);
      case "setting-read": return this.get(`setting:${job.input.key}`, signal);
      case "setting-write": return this.put(`setting:${job.input.key}`, job.input.value, signal);
      case "setting-delete": return this.erase(`setting:${job.input.key}`, signal);
      case "key-read": return this.inTurn(() => this.readKey(job.input.key, signal));
      case "key-write": return this.inTurn(() => this.writeKey(job.input.key, ownBytes(job.input.bytes), signal));
      case "key-delete": return this.inTurn(() => this.erase(`key:${job.input.key}`, signal));
      default: return Promise.reject(new JobFailure("unsupported"));
    }
  }

  private inTurn<T>(work: () => Promise<T>): Promise<T> {
    const turn = this.keys.then(work);
    this.keys = settled(turn);
    return turn;
  }

  private get(key: string, signal?: AbortSignal): Promise<unknown> {
    return this.transact("readonly", async (data) => {
      const value = await result<unknown>(data.get(key));
      if (value === undefined) throw new JobFailure("missing");
      return value;
    }, signal);
  }

  private save(signal: AbortSignal, change: (data: IDBObjectStore) => void | Promise<void>): Promise<null> {
    return this.transact("readwrite", async (data) => {
      await change(data);
      data.put((await result<number | undefined>(data.get("revision")) ?? 0) + 1, "revision");
      return null;
    }, signal);
  }

  private put(key: string, value: unknown, signal: AbortSignal): Promise<null> {
    return this.save(signal, (data) => { data.put(value, key); });
  }

  private erase(key: string, signal: AbortSignal): Promise<null> {
    return this.save(signal, async (data) => {
      if (await result(data.getKey(key)) === undefined) throw new JobFailure("missing");
      data.delete(key);
    });
  }

  /**
   * The names of the files right in a folder.
   *
   * @claim "right in a folder" registry/ouro/lib/ouro/app-host-browser.test.ts verify:testExists(registry/ouro/lib/ouro/app-host-browser.test.ts::an app's browser store > lists the files right in %o by name)
   */
  private list(folder: string, signal: AbortSignal): Promise<string[]> {
    const start = `file:${folder === "" || folder.endsWith("/") ? folder : `${folder}/`}`;
    // Every key that begins with `start` comes before the same words with their last character, `:` or `/`, one higher.
    const after = start.slice(0, -1) + String.fromCharCode(start.charCodeAt(start.length - 1) + 1);
    return this.transact("readonly", async (data) => {
      // A key that is just `start` or `after` leaves no name here.
      const keys = await result(data.getAllKeys(IDBKeyRange.bound(start, after)));
      return keys.map((key) => (key as string).slice(start.length)).filter((name) => name !== "" && !name.includes("/"));
    }, signal);
  }

  // The key's name is sealed in with it, so one key's bytes can't be passed off as another's.
  private cipher(key: string, iv: Uint8Array<ArrayBuffer>): AesGcmParams {
    return { name: "AES-GCM", iv, additionalData: new TextEncoder().encode(key) };
  }

  private async readKey(key: string, signal: AbortSignal): Promise<Uint8Array> {
    const [record, master] = await this.transact("readonly", (data) => Promise.all([
      result<KeyRecord | undefined>(data.get(`key:${key}`)), result<CryptoKey | undefined>(data.get("master")),
    ]), signal);
    if (!record) throw new JobFailure("missing");
    if (!master) throw new JobFailure("damaged");
    return new Uint8Array(await crypto.subtle.decrypt(this.cipher(key, record.iv), master, record.bytes));
  }

  private async writeKey(key: string, bytes: Uint8Array, signal: AbortSignal): Promise<null> {
    const saved = await this.transact("readonly", (data) => result<CryptoKey | undefined>(data.get("master")), signal);
    // The browser never gives out this key's bytes.
    const master = saved ?? await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const record: KeyRecord = { iv, bytes: await crypto.subtle.encrypt(this.cipher(key, iv), master, bytes as Uint8Array<ArrayBuffer>) };
    return this.save(signal, (data) => {
      data.put(record, `key:${key}`);
      data.put(master, "master");
    });
  }

  /** Closes the store once its open transactions have ended. One that is still opening is closed when it comes. */
  close(): void {
    this.closed = true;
    void this.opened?.then((db) => db.close(), () => {});
  }
}

/**
 * One request for an app's lock. `release` lets the lock go, or takes the request back if it hasn't been met.
 *
 * @internal
 */
export class LockTicket {
  /** Whether the lock came. False when `ifAvailable` found it taken, or the request was taken back. */
  readonly granted: Promise<boolean>;
  private readonly taking = new AbortController();
  private readonly ended: Promise<void>;
  private letGo!: () => void;

  constructor(name: string, ifAvailable = false) {
    const gate = new Promise<void>((resolve) => { this.letGo = resolve; });
    let answer!: (granted: boolean) => void;
    let fail!: (error: unknown) => void;
    this.granted = new Promise((resolve, reject) => { answer = resolve; fail = reject; });
    // A browser refuses a signal together with ifAvailable, which is answered at once anyway.
    const options: LockOptions = ifAvailable ? { ifAvailable } : { signal: this.taking.signal };
    this.ended = navigator.locks.request(`ouro-app:${name}`, options, async (lock) => {
      const met = lock !== null && !this.released;
      answer(met);
      await gate;
    }).then(() => {}, (error: unknown) => { if (this.released) answer(false); else fail(error); });
  }

  get released(): boolean {
    return this.taking.signal.aborted;
  }

  async release(): Promise<void> {
    this.taking.abort();
    this.letGo();
    await this.ended;
  }
}

/**
 * What does an app's own job or declared action. Throw a `JobFailure` to choose the reason its brain hears.
 *
 * @internal
 */
export type JobHandler = (input: Json, signal: AbortSignal) => Json | Promise<Json>;

const opensPage = (job: Job): boolean => (FRONT_JOBS as readonly string[]).includes(job.kind);
const changesStore = (job: Job): boolean => (STORE_JOBS as readonly string[]).includes(job.kind);
const DAMAGE = ["DataError", "EncodingError", "NotReadableError", "OperationError", "UnknownError"];

/**
 * What was thrown, in words, whatever an app's own code throws.
 *
 * @internal
 */
export function inWords(error: unknown): string {
  try { return String(error); } catch { return "an error that can't be put in words"; }
}

function failure(job: Job, error: unknown): JobError {
  const allowed: readonly JobError[] | undefined = Object.hasOwn(JOB_ERRORS_BY_KIND, job.kind)
    ? JOB_ERRORS_BY_KIND[job.kind as keyof typeof JOB_ERRORS_BY_KIND] : undefined;
  // An app's own code can throw anything, null too.
  const { name } = Object(error) as { name?: unknown };
  const reason: JobError = error instanceof JobFailure ? error.reason
    : name === "AbortError" ? "cancelled"
    // fetch says the same for a server that refuses this page and for one it can't reach.
    : job.kind === "request" && error instanceof TypeError && !navigator.onLine ? "offline"
    : DAMAGE.includes(name as string) ? "damaged"
    : "refused";
  return !allowed || allowed.includes(reason) ? reason : "refused";
}

/**
 * Opens the browser's share sheet. A browser that never says how it ended is answered for once the person is back at the page.
 *
 * @claim "answered for once the person is back at the page" registry/ouro/lib/ouro/app-host-browser.test.ts verify:testExists(registry/ouro/lib/ouro/app-host-browser.test.ts::an app's share and compose > ends a share the browser never answers once the person %s)
 */
async function openShare({ text, url, subject }: JobInputs["share"], signal: AbortSignal): Promise<SendOutcome> {
  // Only a secure page in a browser that shares has this.
  if (typeof navigator.share !== "function") throw new JobFailure("unsupported");
  const sharing = navigator.share({
    ...(text === undefined ? {} : { text }), ...(url === undefined ? {} : { url }), ...(subject === undefined ? {} : { title: subject }),
  });
  const over = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const back = new Promise<SendOutcome>((resolve) => {
    const opened = performance.now();
    const listen = (target: EventTarget, type: string, heard: () => void) => target.addEventListener(type, () => {
      // The press that asked for it can still be going on, and the sheet takes a moment to cover the page.
      if (performance.now() - opened >= SHARE_SETTLE_MS) heard();
    }, { signal: over.signal, capture: true });
    const soon = () => { if (!document.hidden) timer ??= setTimeout(() => resolve("unknown"), SHARE_SETTLE_MS); };
    listen(window, "focus", soon);
    listen(document, "visibilitychange", soon);
    // An open sheet takes every press, so one that reaches the page comes after it has gone.
    for (const type of ["pointerdown", "keydown"]) listen(window, type, () => resolve("unknown"));
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      over.abort();
    });
  });
  try {
    return await Promise.race([back, sharing.then(
      // The browser says only that something was picked.
      () => "unknown" as const,
      (error: unknown) => {
        if ((Object(error) as { name?: unknown }).name === "AbortError") return "closed" as const;
        throw error;
      },
    )]);
  } finally {
    clearTimeout(timer);
    over.abort();
  }
}

/**
 * The link that opens a text, or an email when it goes to an email address. It's encoded, so no words in it can add a field.
 *
 * @claim "no words in it can add a field" registry/ouro/lib/ouro/app-host-browser.test.ts verify:testExists(registry/ouro/lib/ouro/app-host-browser.test.ts::an app's share and compose > opens a message with no field but its own: %o)
 */
function composeLink({ text, to = "", subject }: JobInputs["compose"]): string {
  if (to.includes("@")) {
    // Email ends its lines with both: https://www.rfc-editor.org/rfc/rfc6068#section-5
    const encode = (words: string) => encodeURIComponent(words.replace(/\r\n|\r|\n/g, "\r\n"));
    return `mailto:${encode(to).replaceAll("%40", "@")}?${subject === undefined ? "" : `subject=${encode(subject)}&`}body=${encode(text)}`;
  }
  // iPhones look for the words after an `&` and Android after a `?`, and both read this.
  return `sms:${encodeURIComponent(to.replaceAll(" ", "")).replaceAll("%2B", "+")}?&body=${encodeURIComponent(text)}`;
}

function openCompose(input: JobInputs["compose"]): SendOutcome {
  // A browser ignores a link like this without a press, and doesn't say so. An older one can't be asked.
  // Stryker disable next-line StringLiteral: a reason core doesn't list for the job is answered as "refused"
  if ((navigator.userActivation as UserActivation | undefined)?.isActive === false) throw new JobFailure("refused");
  const link = document.createElement("a");
  link.href = composeLink(input);
  link.click();
  return "unknown";
}

/**
 * Runs the jobs a brain asks for. `generation` is one brain's lifetime: a new brain may use an old one's job ids.
 *
 * @internal
 */
export class BrowserJobs {
  /** `over` resolves when the job has ended, or has been stopped and can't change the store. `late` is true once its time is up. */
  private readonly running = new Map<string, { job: Job; generation: number; stop: AbortController; timer: ReturnType<typeof setTimeout> | undefined; late: boolean; over: Promise<void> }>();
  private readonly options: {
    store: BrowserStore;
    actions?: Record<string, JobHandler>;
    appJobs?: Record<`App.${string}`, JobHandler>;
    timeLimits?: Record<string, number>;
    answer(id: string, generation: number, answer: Answer): void;
    /** The job ran past its limit. It goes on until `cancel`. */
    timeUp(id: string, generation: number): void;
    report(reason: string): void;
  };

  constructor(options: BrowserJobs["options"]) {
    this.options = options;
    for (const [kind, limit] of Object.entries(options.timeLimits ?? {})) {
      // A person may look at the system's page for as long as they like.
      if (!this.capabilities().includes(kind) || (FRONT_JOBS as readonly string[]).includes(kind)) throw new RangeError(`No job of kind ${kind} to limit`);
      if (!(limit > 0 && limit <= LONGEST_TIMER)) throw new RangeError(`The time limit for ${kind} must be from 1 to ${LONGEST_TIMER} milliseconds`);
    }
  }

  capabilities(): string[] {
    return [...Object.keys(JOB_ERRORS_BY_KIND), ...Object.keys(this.options.appJobs ?? {})];
  }

  start(job: Job, generation: number): void {
    const key = `${generation}:${job.id}`;
    const stop = new AbortController();
    const end = (answer: Answer) => {
      // A stopped job may end long after, when another one has its id.
      if (stop.signal.aborted) return;
      clearTimeout(timer);
      this.running.delete(key);
      this.options.answer(job.id, generation, answer);
    };
    const stopped = new Promise<void>((resolve) => {
      stop.signal.addEventListener("abort", () => { void this.options.store.stopped(stop.signal).then(resolve); });
    });
    const begun = opensPage(job)
      // At once, while the browser still counts the press that asked for it.
      ? new Promise((resolve) => { resolve(this.run(job, stop.signal)); })
      : Promise.resolve().then(() => {
        stop.signal.throwIfAborted();
        return this.run(job, stop.signal);
      });
    const ended = begun.then(
      (value) => end({ ok: true, value }),
      (error: unknown) => {
        // An app's own code failed in a way it didn't name, which its brain can't be told.
        const unexpected = (job.kind === "action" || job.kind.startsWith("App.")) && !(error instanceof JobFailure) && !stop.signal.aborted;
        if (unexpected) this.options.report(`job ${job.id} (${job.kind}): ${inWords(error)}`);
        end({ ok: false, error: failure(job, error) });
      },
    );
    const limit = this.options.timeLimits?.[job.kind] ?? TIME_LIMITS[job.kind] ?? APP_JOB_LIMIT;
    const timer = opensPage(job) ? undefined : setTimeout(() => {
      running.late = true;
      this.options.timeUp(job.id, generation);
    }, limit);
    const running = { job, generation, stop, timer, late: false, over: Promise.race([ended, stopped]) };
    this.running.set(key, running);
  }

  /** Stops a job without an answer. Once this resolves the job can't change the store. An app's own handler isn't waited for. */
  async cancel(id: string, generation: number): Promise<void> {
    const key = `${generation}:${id}`;
    const running = this.running.get(key);
    if (!running) return;
    clearTimeout(running.timer);
    running.stop.abort();
    await running.over;
    if (this.running.get(key) === running) this.running.delete(key);
  }

  /** Lets saves and `finish` jobs end, and stops the others, a share and what is already late. The owner still cancels one whose time is up after this. */
  async end(): Promise<void> {
    await Promise.all([...this.running.values()].map(({ job, generation, late, over }) =>
      !late && (changesStore(job) || (job.finish && !opensPage(job))) ? over : this.cancel(job.id, generation)));
  }

  /** Ends once the running jobs that change the store have ended. */
  async saved(): Promise<void> {
    await Promise.all(this.saving().map(({ over }) => over));
  }

  /** Stops the jobs that may change the store. It stays as it was before a save that is stopped. */
  async stopSaves(): Promise<void> {
    await Promise.all(this.saving().map(({ job, generation }) => this.cancel(job.id, generation)));
  }

  private saving() {
    return [...this.running.values()].filter(({ job }) => changesStore(job));
  }

  private async run(job: Job, signal: AbortSignal): Promise<unknown> {
    if (job.kind === "request") {
      const { url, method, headers: sent, body, idempotencyKey } = job.input;
      const headers = new Headers(sent);
      if (idempotencyKey !== undefined) headers.set("Idempotency-Key", idempotencyKey);
      const response = await fetch(url, { method, headers, signal, ...(body ? { body: body as Uint8Array<ArrayBuffer> } : {}) });
      return { status: response.status, headers: Object.fromEntries(response.headers), body: new Uint8Array(await response.arrayBuffer()) };
    }
    if (job.kind === "random") {
      if (job.input.count > MOST_RANDOM_BYTES) throw new RangeError();
      const bytes = new Uint8Array(job.input.count);
      // The browser gives at most this many at a time.
      // Stryker disable next-line EqualityOperator: one more turn fills nothing
      for (let from = 0; from < bytes.length; from += 65_536) crypto.getRandomValues(bytes.subarray(from, from + 65_536));
      return bytes;
    }
    if (job.kind === "share") return openShare(job.input, signal);
    if (job.kind === "compose") return openCompose(job.input);
    const handlers = job.kind === "action" ? this.options.actions : this.options.appJobs;
    const name = job.kind === "action" ? job.input.name : job.kind;
    if (job.kind !== "action" && !job.kind.startsWith("App.")) return this.options.store.perform(job, signal);
    if (!handlers || !Object.hasOwn(handlers, name)) throw new JobFailure("unsupported");
    const handler = (handlers as Record<string, JobHandler>)[name]!;
    return handler(job.kind === "action" ? job.input.input : job.input as Json, signal);
  }
}
