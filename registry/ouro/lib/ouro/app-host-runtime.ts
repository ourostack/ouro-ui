import { screenCatalog, screenEventProblems, type ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";
import {
  APP_HOST_VERSION,
  JOB_ERRORS_BY_KIND,
  STORE_JOBS,
  messageProblems,
  packAppHost,
  replyProblems,
  replyTreeProblems,
  stringifyAppHostJson,
  unpackAppHostReply,
  type AppHostPacket,
  type DeviceChange,
  type DeviceState,
  type Job,
  type Message,
  type Reply,
} from "@/registry/ouro/lib/ouro/app-host-core";
import { BrowserJobs, BrowserStore, holdStoreLock, type InboxEntry, type JobHandler } from "./app-host-browser";
import { newAppHostModel, stepAppHostModel, type AppHostProtocol } from "./app-host-model";

type Input = Parameters<typeof stepAppHostModel>[1];
type Effect = ReturnType<typeof stepAppHostModel>["effects"][number];
type StartMessage = Extract<Message, { type: "start" }>;
type ScreenEvent = Omit<Extract<Message, { type: "event" }>, "v" | "now" | "type">;
type LifeState = Extract<Message, { type: "life" }>["state"];

/** What the page is asked to do. */
export type AppHostScreenEffect =
  | { type: "draw"; tree: ComposedNode }
  | { type: "focus"; id: string }
  | { type: "say"; words: string }
  | { type: "refuse-event"; id: string; event: string }
  | { type: "fallback"; reason: "version" | "brain-stopped" | "bad-starts" | "store-in-use" }
  | { type: "offer-takeover" }
  | { type: "platform-back" }
  | { type: "back-goes-to"; to: "brain" | "platform" }
  | { type: "report"; reason: string };

/** A brain that runs in the page. It is handed each message and gives its reply. */
export type AppHostBrain = (message: Message) => Reply | Promise<Reply>;

const BUSY_AFTER_MS = 1_000;
const SILENCE_MS = 10_000;
const TICK_MS = 1_000;
// A tick that comes later than this was held up by the browser, so the brain isn't blamed for the rest.
const LONGEST_TICK_MS = 1_500;
const GOOD_START_MS = 60_000;
const TAKEOVER_MS = 2_000;
// Another tab says when it leaves something in the inbox, unless it is closed before it can.
const SCAN_EVERY_MS = 30_000;
const SHORTEST_WAIT_MS = 50;
// A timer stops while a computer sleeps, so a far time is looked at again on the way.
const LONGEST_WAIT_MS = 60_000;

/**
 * Core's rules, as the host's decisions take them.
 *
 * @internal
 * @example
 * const model = newAppHostModel(appHostProtocol);
 */
export const appHostProtocol = {
  version: APP_HOST_VERSION,
  storeJobs: STORE_JOBS,
  jobKinds: Object.keys(JOB_ERRORS_BY_KIND),
  makeCatalog: screenCatalog,
  checkMessage: messageProblems,
  checkReplyPart: replyProblems,
  checkReplyTree: replyTreeProblems,
  checkEvent: screenEventProblems,
  stringifyJson: stringifyAppHostJson,
} as unknown as AppHostProtocol;

type RunningBrain = { generation: number; send: (message: Message) => void; stop: () => void };
type LockWait = { effect: Effect; controller: AbortController };

/**
 * Runs one app's brain in a browser tab: it does what the host's decisions say with a Worker, the browser's database and
 * the lock that lets one tab at a time write.
 *
 * Use `stepAppHostModel` instead to test a decision without a browser.
 *
 * @internal
 * @example
 * const host = new BrowserAppHost({ name: "shopping", appVersion: "1", brain, device, present });
 * await host.open();
 */
export class BrowserAppHost {
  private model;
  private readonly store: BrowserStore;
  private readonly jobs: BrowserJobs;
  private readonly channel: BroadcastChannel;
  private phase: "new" | "opening" | "open" | "disposed" = "new";
  private readonly inputs: Input[] = [];
  private draining = false;
  /** Lock and inbox work, one after another in the order it was decided. */
  private chain: Promise<void> = Promise.resolve();
  private letGo: (() => Promise<void>) | null = null;
  private waiting: LockWait | null = null;
  /** Requests for the lock that aren't settled. One can be granted while it is being called off. */
  private readonly asking = new Set<Promise<void>>();
  private lastLock: Effect | null = null;
  private busyTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly deleting = new Set<string>();
  private scanAsked = false;
  private scanTimer: ReturnType<typeof setInterval> | undefined;
  private knownDevice: DeviceState | null = null;
  private brain: RunningBrain | null = null;
  /** Up to when the running brain's time has been counted, while it owes a reply. */
  private countedTo: number | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private timerDue = 0;
  private onStopped: (() => void) | null = null;
  private closing: Promise<void> | null = null;
  private disposal: Promise<void> | null = null;

  constructor(private readonly options: {
    /** Names the app's data. Two apps on one site need two names. */
    name: string;
    appVersion: string;
    /** Makes a new brain. Called again whenever one has to start over. */
    brain: () => Worker | AppHostBrain;
    device: () => DeviceState;
    /** Draws, focuses and says. It runs at once, so it must not wait. */
    present: (effect: AppHostScreenEffect) => void;
    /** Is given what the app's own code threw. A `report` leaves that out, because it can hold somebody's data. */
    onError?: ((error: unknown) => void) | undefined;
    parts?: Record<string, unknown> | undefined;
    actions?: Record<string, JobHandler> | undefined;
    appJobs?: Record<string, JobHandler> | undefined;
    timeLimits?: Record<string, number> | undefined;
  }) {
    this.model = newAppHostModel(appHostProtocol, options.parts);
    this.store = new BrowserStore(options.name);
    this.jobs = new BrowserJobs({
      store: this.store,
      holdsStore: () => this.letGo !== null,
      answer: (id, generation, answer) => this.apply({ type: "job-result", id, generation, answer, now: Date.now() }),
      actions: options.actions,
      appJobs: options.appJobs,
      timeLimits: options.timeLimits,
    });
    this.channel = new BroadcastChannel(`ouro-app:${options.name}`);
    this.channel.onmessage = ({ data }: MessageEvent<unknown>) => {
      if (data === "inbox") this.askScan();
      if (data === "takeover") this.apply({ type: "takeover-asked", now: Date.now() });
    };
  }

  /** Starts the app, once. Whatever is asked of the host before this resolves is kept and done then. */
  open({ link = null, inBack = false }: { link?: string | null; inBack?: boolean } = {}): Promise<void> {
    if (this.phase !== "new") return Promise.reject(new Error("This host was opened or disposed before"));
    this.phase = "opening";
    const opening = this.chain.then(async () => {
      const common = { type: "open", platform: "web", inBack, start: this.freshStart(link) } as const;
      const letGo = await holdStoreLock(this.options.name);
      if (letGo) this.hold(letGo);
      const store = letGo && await this.readState();
      if (this.isDisposed()) return;
      this.phase = "open";
      const early = this.inputs.splice(0);
      const keepAs = crypto.randomUUID();
      if (store) this.apply({ ...common, lock: "acquired", now: Date.now(), store, ...(link === null ? {} : { keepAs }) });
      else this.apply({ ...common, lock: "busy", now: Date.now(), ...(link === null ? {} : { errand: { id: keepAs, value: { link } } }) });
      for (const input of early) this.apply(input);
    });
    this.chain = opening.catch(() => {});
    return opening.catch(async (error: unknown) => {
      await this.dispose();
      throw error;
    });
  }

  /** What a person did, with the tree they saw when they did it. */
  event(event: ScreenEvent, drawn: ComposedNode): void {
    this.apply({ type: "event", message: { v: APP_HOST_VERSION, now: Date.now(), type: "event", ...event }, drawn });
  }

  life(state: LifeState): void {
    this.apply({ type: "message", message: { v: APP_HOST_VERSION, now: Date.now(), type: "life", state } });
  }

  device(change: Exclude<DeviceChange, { change: "back" }>): void {
    const isCall = change.change === "link" || change.change === "push";
    this.apply({
      type: "message", message: { v: APP_HOST_VERSION, now: Date.now(), type: "device", ...change },
      ...(isCall ? { keepAs: crypto.randomUUID() } : {}),
    });
  }

  back(): void {
    this.apply({ type: "back", now: Date.now() });
  }

  /** Somebody tapped to use the app in this tab. */
  carryOn(): void {
    this.apply({ type: "carry-on", now: Date.now() });
  }

  /** Lets the brain do its last saves, then disposes. */
  close(): Promise<void> {
    this.closing ??= this.closeOnce();
    return this.closing;
  }

  private async closeOnce(): Promise<void> {
    if (this.phase === "opening") await this.chain;
    if (this.phase === "open") {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await new Promise<void>((resolve) => {
        this.onStopped = resolve;
        // Another tab has the store, and may keep it.
        timer = setTimeout(() => { if (this.model.lock !== "held") resolve(); }, BUSY_AFTER_MS);
        this.life("closing");
      });
      clearTimeout(timer);
    }
    await this.dispose();
  }

  /** Stops at once, but for a save under way, and lets another tab have the store. */
  dispose(): Promise<void> {
    this.disposal ??= this.disposeOnce();
    return this.disposal;
  }

  private async disposeOnce(): Promise<void> {
    this.phase = "disposed";
    this.onStopped?.();
    this.channel.onmessage = null;
    this.stopBrain();
    this.stopBusyTimer();
    if (this.timer !== null) clearTimeout(this.timer);
    this.waiting?.controller.abort();
    this.jobs.cancelAllButSaves();
    await Promise.all(this.asking);
    await this.chain;
    await this.unlock();
    await this.store.close();
    this.channel.close();
  }

  // A method, because TypeScript keeps an earlier check of the field across an await.
  private isDisposed(): boolean {
    return this.phase === "disposed";
  }

  private freshStart(link: string | null = null): StartMessage {
    try {
      this.knownDevice = this.options.device();
    } catch (error) {
      // What it said last will do for a brain that starts over.
      if (!this.knownDevice) throw error;
    }
    return {
      v: APP_HOST_VERSION, now: Date.now(), type: "start", capabilities: this.jobs.capabilities(), link,
      seed: crypto.getRandomValues(new Uint8Array(32)), device: this.knownDevice,
    };
  }

  /** Something done while an input is being dealt with waits for its turn, so effects keep their order. */
  private apply(input: Input): void {
    if (this.isDisposed()) return;
    this.inputs.push(input);
    if (this.phase !== "open" || this.draining) return;
    this.draining = true;
    try {
      while (this.inputs.length && !this.isDisposed()) this.step(this.inputs.shift()!);
      this.setTimer();
    } catch (error) {
      this.fail(error);
    } finally {
      this.draining = false;
    }
  }

  private step(input: Input): void {
    const { host, effects } = stepAppHostModel(this.model, input, appHostProtocol);
    this.model = host;
    for (const effect of effects) this.perform(effect);
    // A reply the host's rules refused leaves the message unanswered, so its time runs on.
    if (host.active === null) this.countedTo = null;
    if (host.phase === "stopped" || host.phase === "fallback") this.onStopped?.();
  }

  private perform(effect: Effect): void {
    switch (effect.type) {
      case "lock":
        this.lastLock = effect;
        this.enqueue(() => effect.action === "release" ? this.release() : this.wait(effect));
        return;
      case "inbox":
        this.performInbox(effect.action as string, effect.entry as InboxEntry);
        return;
      case "ask-takeover":
        // After the lock is asked for: the other tabs then go behind this one.
        this.enqueue(() => { this.channel.postMessage("takeover"); });
        return;
      case "send":
        this.send(effect.message as Message, effect.generation as number);
        return;
      case "drop-brain":
        this.stopBrain();
        return;
      case "start-job":
        this.jobs.start(effect.job as Job, effect.generation as number);
        return;
      case "cancel-job":
        this.jobs.cancel(effect.id as string, effect.generation as number);
        return;
      default:
        this.options.present(effect as AppHostScreenEffect);
    }
  }

  private report(reason: string, error?: unknown): void {
    if (error !== undefined) this.tellError(error);
    this.options.present({ type: "report", reason });
  }

  private tellError(error: unknown): void {
    try {
      this.options.onError?.(error);
    } catch (thrown) {
      reportError(thrown);
    }
  }

  private enqueue(work: () => void | Promise<void>): void {
    this.chain = this.chain.then(work).catch((error: unknown) => this.fail(error));
  }

  /** For what should not happen. The page is told, and the store is let go. */
  private fail(error: unknown): void {
    if (this.isDisposed()) return;
    void this.dispose();
    this.tellError(error);
    const last: AppHostScreenEffect[] = [{ type: "report", reason: "The host failed" }, { type: "fallback", reason: "brain-stopped" }];
    if (this.model.backTold === "brain") last.unshift({ type: "back-goes-to", to: "platform" });
    for (const effect of last) {
      try {
        this.options.present(effect);
      } catch (presenting) {
        reportError(presenting);
      }
    }
  }

  private wait(effect: Effect): void {
    if (this.letGo || this.isDisposed()) return;
    if (this.waiting) {
      this.waiting.effect = effect;
      return;
    }
    const waiting: LockWait = { effect, controller: new AbortController() };
    this.waiting = waiting;
    this.busyTimer ??= setTimeout(() => this.apply({ type: "lock-busy", now: Date.now() }), BUSY_AFTER_MS);
    const asked: Promise<void> = holdStoreLock(this.options.name, waiting.controller.signal).then(
      (letGo) => this.enqueue(() => this.take(waiting, letGo!)),
      (error: unknown) => { if (!waiting.controller.signal.aborted) this.fail(error); },
    ).finally(() => this.asking.delete(asked));
    this.asking.add(asked);
  }

  private async take(waiting: LockWait, letGo: () => Promise<void>): Promise<void> {
    if (this.waiting === waiting) this.waiting = null;
    if (this.isDisposed() || waiting.effect !== this.lastLock) return letGo();
    this.hold(letGo);
    this.stopBusyTimer();
    const store = await this.readState();
    // Let go of since: that is next in the chain.
    if (waiting.effect === this.lastLock) this.apply({ type: "lock-acquired", now: Date.now(), store, start: this.freshStart() });
  }

  private hold(letGo: () => Promise<void>): void {
    this.letGo = letGo;
    this.scanTimer = setInterval(() => this.askScan(), SCAN_EVERY_MS);
  }

  private async release(): Promise<void> {
    this.waiting?.controller.abort();
    this.waiting = null;
    if (this.model.lock !== "waiting") this.stopBusyTimer();
    await this.unlock();
  }

  private async unlock(): Promise<void> {
    if (!this.letGo) return;
    clearInterval(this.scanTimer);
    await this.store.idle();
    const { letGo } = this;
    this.letGo = null;
    await letGo();
  }

  private stopBusyTimer(): void {
    if (this.busyTimer !== null) clearTimeout(this.busyTimer);
    this.busyTimer = null;
  }

  private async readState() {
    const { state, unreadable } = await this.store.readState(this.options.appVersion);
    if (unreadable && !this.isDisposed()) this.report(`${unreadable} inbox entries could not be read`);
    return state;
  }

  private performInbox(action: string, entry: InboxEntry): void {
    if (action === "delete") this.deleting.add(entry.id);
    this.enqueue(async () => {
      try {
        if (action === "append") {
          await this.store.append(entry);
          // A tab that is closing says so too: another has to do its errand.
          this.channel.postMessage("inbox");
        } else if (action === "count") {
          await this.store.countTries(entry.id, entry.tries ?? 0);
        } else {
          await this.store.deleteEntry(entry.id);
        }
      } catch (error) {
        if (!this.isDisposed()) this.report(`The inbox could not ${action} an entry`, error);
      } finally {
        if (action === "delete") this.deleting.delete(entry.id);
      }
    });
  }

  /** Another tab left something in the inbox. A tab without the store reads it when it gets the store. */
  private askScan(): void {
    if (!this.letGo || this.scanAsked) return;
    this.scanAsked = true;
    this.enqueue(async () => {
      this.scanAsked = false;
      if (!this.letGo || this.isDisposed()) return;
      let inbox: InboxEntry[];
      try {
        ({ inbox } = await this.readState());
      } catch (error) {
        this.report("The inbox could not be read", error);
        return;
      }
      // One that was finished with while this read went on would be done twice.
      for (const entry of inbox) {
        if (!this.deleting.has(entry.id) && !this.model.inbox.some(({ id }) => id === entry.id)) {
          this.apply({ type: "inbox-arrived", entry, now: Date.now() });
        }
      }
    });
  }

  private send(message: Message, generation: number): void {
    try {
      if (this.brain?.generation !== generation) this.startBrain(generation);
      this.brain!.send(message);
      this.countedTo = performance.now();
    } catch (error) {
      this.brainFailed(generation, error);
    }
  }

  private brainFailed(generation: number, error: unknown): void {
    if (this.isDisposed()) return;
    this.report("The brain failed", error);
    this.apply({ type: "brain-fault", generation, now: Date.now(), start: this.freshStart() });
  }

  private startBrain(generation: number): void {
    this.stopBrain();
    const made = this.options.brain();
    let stopped = false;
    const reply = (value: unknown) => { if (!stopped) this.apply({ type: "reply", generation, now: Date.now(), reply: value }); };
    const broke = (error: unknown) => { if (!stopped) this.brainFailed(generation, error); };
    if (typeof made === "function") {
      this.brain = {
        generation,
        send: (message) => {
          const given = structuredClone(message);
          Promise.resolve().then(() => made(given)).then((value) => reply(structuredClone(value))).catch(broke);
        },
        stop: () => { stopped = true; },
      };
      return;
    }
    made.onmessage = ({ data }: MessageEvent<AppHostPacket>) => {
      let value: unknown = null;
      // One that can't be read goes on as null, which the host's rules refuse.
      try { value = unpackAppHostReply(data); } catch { /* It stays null. */ }
      reply(value);
    };
    made.onerror = (event) => {
      event.preventDefault();
      broke(new Error(event.message || "The brain's Worker stopped"));
    };
    made.onmessageerror = () => broke(new Error("The brain's reply could not be read"));
    this.brain = {
      generation,
      // The bytes are copied: the host keeps a message to give a brain that starts over.
      send: (message) => made.postMessage(packAppHost(message)),
      stop: () => {
        stopped = true;
        made.terminate();
      },
    };
  }

  private stopBrain(): void {
    this.brain?.stop();
    this.brain = null;
    this.countedTo = null;
  }

  private setTimer(): void {
    if (this.isDisposed()) return;
    const { activeMilliseconds, wakeAt, startedAt, takeoverAskedAt } = this.model;
    const until = (from: number | bigint | null, wait: number) => from === null ? [] : [Number(from) + wait - Date.now()];
    const waits = [
      ...(this.countedTo === null ? [] : [this.countedTo + Math.min(TICK_MS, SILENCE_MS - activeMilliseconds) - performance.now()]),
      ...until(wakeAt, 0),
      ...until(startedAt, GOOD_START_MS),
      // A clock that was set back would make this longer.
      ...until(takeoverAskedAt, TAKEOVER_MS).map((wait) => Math.min(wait, TAKEOVER_MS)),
    ].map((wait) => wait > 0 ? Math.max(wait, SHORTEST_WAIT_MS) : wait > -TICK_MS ? SHORTEST_WAIT_MS : TICK_MS);
    if (!waits.length) return;
    const wait = Math.min(...waits, LONGEST_WAIT_MS);
    const due = performance.now() + wait;
    // Set again at every step, a timer would never fire while somebody keeps the host busy.
    if (this.timer !== null) {
      if (this.timerDue <= due) return;
      clearTimeout(this.timer);
    }
    this.timerDue = due;
    this.timer = setTimeout(() => this.tick(), wait);
  }

  private tick(): void {
    this.timer = null;
    let ran = 0;
    if (this.countedTo !== null) {
      const now = performance.now();
      ran = Math.round(Math.min(now - this.countedTo, LONGEST_TICK_MS));
      this.countedTo = now;
    }
    this.apply({ type: "clock", now: Date.now(), ran, start: this.freshStart() });
  }
}

