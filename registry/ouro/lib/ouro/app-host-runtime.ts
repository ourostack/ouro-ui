import type { BrainPort } from "@/registry/ouro/lib/ouro/app-host-brain";
import { BrowserJobs, BrowserStore, LockTicket, LONGEST_TIMER, type JobHandler } from "@/registry/ouro/lib/ouro/app-host-browser";
import { packAppHost, unpackAppHostReply, type AppHostPacket, type DeviceState, type Job, type Message } from "@/registry/ouro/lib/ouro/app-host-core";
import { newAppHostModel, stepAppHostModel, unansweredCalls, type AppHostProtocol } from "@/registry/ouro/lib/ouro/app-host-model";

type Input = Parameters<typeof stepAppHostModel>[1];
type Effect = ReturnType<typeof stepAppHostModel>["effects"][number];
type Start = Extract<Input, { type: "brain-fault" }>["start"];
type Entry = Extract<Input, { type: "inbox-arrived" }>["entry"];
type Work = Effect | { type: "lock-came"; ticket: LockTicket } | { type: "look-in-inbox" | "keep-again" };
/** When somebody asked to carry on in a tab, and which tab. */
type Ask = { at: number; by: string };

/** How often a busy brain is checked. A check that comes later than twice this counts as twice this: the page slept. */
const CHECK_MS = 1_000;
const BUSY_MS = 1_000;
const CLOSE_MS = 10_000;
const TAKEOVER_MS = 2_000;
const KEEP_AGAIN_MS = 5_000;

/**
 * What the host does itself, each after the one before it has ended. The app's page shows everything else.
 *
 * @claim "each after the one before it has ended" registry/ouro/lib/ouro/app-host-runtime.ts verify:fileLine(registry/ouro/lib/ouro/app-host-runtime.ts, /if \(this\.doing\) await this\.doing;/)
 * @claim "The app's page shows everything else" registry/ouro/lib/ouro/app-host-runtime.ts verify:fileLine(registry/ouro/lib/ouro/app-host-runtime.ts, /default: return this\.show\(work as Effect\);/)
 */
const IN_TURN: readonly string[] = [
  "lock", "lock-came", "look-in-inbox", "keep-again", "inbox", "start-job", "cancel-job", "drop-brain", "send", "ask-takeover",
];

const isAsk = (data: unknown): data is Ask => {
  const { at, by } = (data ?? {}) as Partial<Ask>;
  return Number.isFinite(at) && typeof by === "string";
};
const isBefore = (one: Ask, other: Ask): boolean => one.at < other.at || (one.at === other.at && one.by < other.by);
const appended = (work: Work): Entry | null => work.type === "inbox" && work.action === "append" ? work.entry as Entry : null;

/**
 * What a `BrowserAppHost` needs from its app.
 *
 * @internal
 */
export type BrowserAppHostOptions = {
  /** Names the app's store and its lock, so it has to differ from any other app's on the same site. */
  name: string;
  appVersion: string;
  protocol: AppHostProtocol;
  /** The app's own screen parts. */
  parts?: Record<string, unknown>;
  /** Makes a brain, such as a new Worker. It's asked again after one stops. */
  brain: () => BrainPort;
  device: () => DeviceState;
  actions?: Record<string, JobHandler>;
  appJobs?: Record<`App.${string}`, JobHandler>;
  timeLimits?: Record<string, number>;
  /** Shows one of the model's effects: a screen, focus, words, a fallback, who has back, or a report. */
  present: (effect: Effect) => void;
};

/**
 * Joins the host model to this browser: its storage, Web Locks, timers, other tabs and the app's Worker.
 *
 * Use the model directly instead to test what a host decides.
 *
 * @internal
 */
export class BrowserAppHost {
  private readonly options: BrowserAppHostOptions;
  private readonly store: BrowserStore;
  private readonly jobs: BrowserJobs;
  private readonly tabs: BroadcastChannel;
  private readonly queue: Work[] = [];
  /** What the page is still to be shown. More than one only while it shows one that calls the host. */
  private readonly toShow: Effect[] = [];
  private model: ReturnType<typeof newAppHostModel>;
  private working = false;
  private ended: Promise<void> | null = null;
  /** What came before the app opened. Null once it has. */
  private early: Input[] | null = [];
  private opening = false;
  private ticket: LockTicket | null = null;
  private brain: { port: BrainPort; generation: number } | null = null;
  private busyTimer: ReturnType<typeof setTimeout> | undefined;
  private clockTimer: ReturnType<typeof setTimeout> | undefined;
  /** When that timer goes off, by `performance.now()`. */
  private clockAt = Infinity;
  /** When another tab may have the lock, by `performance.now()`, which nobody can set back. */
  private takeoverDue: number | null = null;
  private readonly tabId: string = crypto.randomUUID();
  /** This tab's own request to carry on, until it has the lock or a later one comes. */
  private asked: Ask | null = null;
  private lastAskAt = 0;
  /** What the inbox didn't take. It's tried again, because nothing else holds it. */
  private unkept: Entry[] = [];
  private keepTimer: ReturnType<typeof setTimeout> | undefined;
  private doing: Promise<void> | void = undefined;
  /** The last thing done to the store that needs the lock. */
  private underLock: Promise<unknown> = Promise.resolve();
  /** When the message in flight was sent, or the last clock after that. Null until it has gone. */
  private countedFrom: number | null = null;
  private idle: (() => void)[] = [];

  constructor(options: BrowserAppHostOptions) {
    this.options = options;
    this.model = newAppHostModel(options.protocol, options.parts);
    this.store = new BrowserStore(options.name);
    this.jobs = new BrowserJobs({
      store: this.store,
      ...(options.actions ? { actions: options.actions } : {}),
      ...(options.appJobs ? { appJobs: options.appJobs } : {}),
      ...(options.timeLimits ? { timeLimits: options.timeLimits } : {}),
      answer: (id, generation, answer) => this.apply({ type: "job-result", id, generation, answer, now: Date.now() }),
      timeUp: (id, generation) => {
        if (this.ended) void this.jobs.cancel(id, generation);
        else this.apply({ type: "job-timeout", id, generation, now: Date.now() });
      },
      report: (reason) => options.present({ type: "report", reason }),
    });
    this.tabs = new BroadcastChannel(`ouro-app:${options.name}`);
    this.tabs.onmessage = (event: MessageEvent<unknown>) => {
      if (event.data === "inbox") this.add({ type: "look-in-inbox" });
      else if (isAsk(event.data)) this.heardAsk(event.data);
    };
  }

  /** Opens the app, with the link it was opened for. Call it once. */
  async open({ link = null, inBack = false }: { link?: string | null; inBack?: boolean } = {}): Promise<void> {
    this.opening = true;
    try {
      const ticket = this.ticket = new LockTicket(this.options.name, true);
      const start = this.start(link);
      const keepAs = crypto.randomUUID();
      const common = { type: "open", platform: "web", start, inBack } as const;
      if (await ticket.granted) {
        if (this.ended) return;
        const store = await this.holding(this.store.read(this.options.appVersion));
        this.opened({ ...common, now: Date.now(), lock: "acquired", store, ...(link === null ? {} : { keepAs }) });
      } else {
        await this.release();
        this.opened({ ...common, now: Date.now(), lock: "busy", ...(link === null ? {} : { errand: { id: keepAs, value: { link } } }) });
      }
    } catch (error) {
      this.fail(error);
    }
  }

  private opened(input: Input): void {
    const early = this.early ?? [];
    this.early = null;
    for (const next of [input, ...early]) this.apply(next);
  }

  /** The page came to the front or went to the back. */
  life(state: "foreground" | "background"): void {
    this.apply({ type: "message", message: { v: this.options.protocol.version, now: Date.now(), type: "life", state } });
  }

  /** Something about the device changed, or a link or a push came. */
  device(change: { change: string; value: unknown }): void {
    const message = { v: this.options.protocol.version, now: Date.now(), type: "device", ...change };
    this.apply({ type: "message", message, ...(["link", "push"].includes(change.change) ? { keepAs: crypto.randomUUID() } : {}) });
  }

  /** Something a person did, with the tree that was on the screen when they did it. */
  event(event: { id: string; event: string; value?: unknown; origin?: unknown }, drawn: unknown): void {
    this.apply({ type: "event", message: { v: this.options.protocol.version, now: Date.now(), type: "event", ...event }, drawn });
  }

  back(): void {
    this.apply({ type: "back", now: Date.now() });
  }

  carryOn(): void {
    this.apply({ type: "carry-on", now: Date.now() });
  }

  /** The browser is about to stop the page's scripts. */
  timeUp(): void {
    this.apply({ type: "time-up", now: Date.now() });
  }

  /**
   * Tells the app it is closing and lets it save, then ends it. An app that hasn't finished after ten seconds, such as
   * one that waits for another tab's lock, is ended anyway.
   *
   * @claim "after ten seconds" registry/ouro/lib/ouro/app-host-runtime.ts verify:fileLine(registry/ouro/lib/ouro/app-host-runtime.ts, /CLOSE_MS = 10_000/)
   */
  async close(): Promise<void> {
    if (!this.opening) return this.dispose();
    this.apply({ type: "message", message: { v: this.options.protocol.version, now: Date.now(), type: "life", state: "closing" } });
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      new Promise<void>((resolve) => { this.idle.push(resolve); this.tellIdle(); }),
      new Promise<void>((resolve) => { timer = setTimeout(resolve, CLOSE_MS); }),
    ]);
    clearTimeout(timer);
    await this.dispose();
  }

  /** Ends the app without telling it. A save or a `finish` job that is running goes on until it ends or is late, and a link the brain hasn't answered is kept in the inbox. */
  dispose(): Promise<void> {
    this.ended ??= (async () => {
      clearTimeout(this.busyTimer);
      clearTimeout(this.clockTimer);
      clearTimeout(this.keepTimer);
      const waiting = this.queue.splice(0).flatMap((work) => appended(work) ?? []);
      waiting.push(...unansweredCalls(this.model));
      this.dropBrain();
      await this.jobs.end();
      await this.underLock;
      await this.ticket?.release();
      // An inbox needs no lock, so another tab doesn't wait for this.
      await Promise.resolve(this.doing).catch(() => {});
      this.unkept.push(...waiting);
      await this.keepAgain().catch((error: unknown) => {
        this.options.present({ type: "report", reason: `what the app was opened for couldn't be kept: ${String(error)}` });
      });
      this.tabs.close();
      this.store.close();
      this.idle.forEach((tell) => tell());
    })();
    return this.ended;
  }

  /** Marks work that needs the lock, so the lock isn't let go before it ends. */
  private holding<T>(work: Promise<T>): Promise<T> {
    this.underLock = work.catch(() => {});
    return work;
  }

  private start(link: string | null = null): Start {
    return {
      v: this.options.protocol.version, type: "start", now: Date.now(), link, capabilities: this.jobs.capabilities(),
      seed: crypto.getRandomValues(new Uint8Array(32)), device: this.options.device(),
    };
  }

  private apply(input: Input): void {
    if (this.ended) return;
    if (this.early) {
      this.early.push(input);
      return;
    }
    const { host, effects } = stepAppHostModel(this.model, input, this.options.protocol);
    this.model = host;
    if (effects.some((effect) => effect.type === "send")) this.countedFrom = null;
    if (host.takeoverAskedAt === null) this.takeoverDue = null;
    else this.takeoverDue ??= performance.now() + TAKEOVER_MS;
    if (host.lock === "held") this.asked = null;
    if (effects.some((effect) => effect.type === "ask-takeover")) {
      this.lastAskAt = Math.max(Date.now(), this.lastAskAt + 1);
      this.asked = { at: this.lastAskAt, by: this.tabId };
    }
    this.add(...effects);
    this.setClock();
  }

  /**
   * The last tap wins. Two tabs can ask before either hears the other, so the one with the earlier tap gives way.
   *
   * @claim "the one with the earlier tap gives way" registry/ouro/lib/ouro/app-host-runtime.test.ts verify:testExists(registry/ouro/lib/ouro/app-host-runtime.test.ts::an app open in several tabs > goes to the tab with the last tap, even if it hears of the earlier tap afterwards)
   */
  private heardAsk(ask: Ask): void {
    this.lastAskAt = Math.max(this.lastAskAt, ask.at);
    if (this.asked && isBefore(ask, this.asked)) return;
    this.asked = null;
    this.apply({ type: "takeover-asked", now: Date.now() });
  }

  private add(...work: Work[]): void {
    if (this.ended) return;
    const now: Effect[] = [];
    // What follows a release waits for it: "open in another tab" is only true once that tab can have the lock.
    let waits = this.queue.some((one) => !IN_TURN.includes(one.type));
    for (const one of work) {
      if (waits || IN_TURN.includes(one.type)) this.queue.push(one);
      else now.push(one as Effect);
      waits ||= one.type === "lock" && one.action === "release";
    }
    // The rest is shown now, or a person would look at an empty page for as long as the store takes to answer.
    this.show(...now);
    void this.work();
  }

  /** Shows these in order. If the page calls the host while it shows one, what comes of that is shown after them. */
  private show(...effects: Effect[]): void {
    const showing = this.toShow.length > 0;
    this.toShow.push(...effects);
    if (showing) return;
    for (let effect = this.toShow[0]; effect; effect = this.toShow[0]) {
      try {
        this.options.present(effect);
      } catch (error) {
        this.report(`${effect.type}: ${String(error)}`);
      }
      this.toShow.shift();
    }
  }

  /** Does the work in order, and at once while nothing has to be waited for. */
  private async work(): Promise<void> {
    if (this.working) return;
    this.working = true;
    for (let next = this.queue.shift(); next; next = this.queue.shift()) {
      try {
        this.doing = this.perform(next);
        if (this.doing) await this.doing;
      } catch (error) {
        if (next.type === "lock-came") this.fail(error);
        else this.report(`${next.type}: ${String(error)}`);
      }
    }
    this.working = false;
    this.tellIdle();
  }

  private tellIdle(): void {
    if (this.working || this.model.lock !== "released" || !["stopped", "fallback"].includes(this.model.phase)) return;
    this.idle.forEach((tell) => tell());
  }

  private report(reason: string): void {
    if (!this.ended) this.options.present({ type: "report", reason });
  }

  /** Without its store or its lock the app can't go on, so a person sees its own page for that. */
  private fail(error: unknown): void {
    if (this.ended) return;
    this.report(String(error));
    this.options.present({ type: "fallback", reason: "brain-stopped" });
    void this.dispose();
  }

  private perform(work: Work): Promise<void> | void {
    switch (work.type) {
      case "lock": return work.action === "release" ? this.release() : this.ask(work.action === "acquire");
      case "lock-came": return this.lockCame((work as unknown as { ticket: LockTicket }).ticket);
      case "look-in-inbox": return this.lookInInbox();
      case "keep-again": return this.keepAgain().finally(() => this.keepLater());
      case "inbox": return this.changeInbox(work as unknown as { action: string; entry: Entry });
      case "start-job": return this.startJob(work as unknown as { job: Job; generation: number });
      case "cancel-job": return this.cancelJob(work as unknown as { id: string; generation: number });
      case "drop-brain": return this.dropBrain();
      case "send": return this.send(work as unknown as { message: Message; generation: number });
      // No request of its own is left when a later one came first, and then that one stands.
      case "ask-takeover": return this.asked ? this.tabs.postMessage(this.asked) : undefined;
      default: return this.show(work as Effect);
    }
  }

  private startJob({ job, generation }: { job: Job; generation: number }): void {
    this.jobs.start(job, generation);
  }

  private cancelJob({ id, generation }: { id: string; generation: number }): Promise<void> {
    return this.jobs.cancel(id, generation);
  }

  private ask(saysBusy: boolean): void {
    if (this.ticket) return;
    const ticket = this.ticket = new LockTicket(this.options.name);
    ticket.granted.then(
      (granted) => { if (granted) this.add({ type: "lock-came", ticket }); },
      (error: unknown) => this.fail(error),
    );
    if (saysBusy) this.busyTimer ??= setTimeout(() => {
      this.busyTimer = undefined;
      this.apply({ type: "lock-busy", now: Date.now() });
    }, BUSY_MS);
  }

  private async lockCame(ticket: LockTicket): Promise<void> {
    if (ticket !== this.ticket) return;
    clearTimeout(this.busyTimer);
    this.busyTimer = undefined;
    // Before the read, so the brain gets it with the rest. If it still can't be kept, the app stops instead of losing it.
    await this.keepAgain();
    if (this.ended) return;
    const store = await this.holding(this.store.read(this.options.appVersion));
    // While it was reading, the model may have taken its request back: that waits in the queue, and this lock goes with it.
    if (this.queue.some((next) => next.type === "lock" && next.action === "release")) return;
    this.apply({ type: "lock-acquired", now: Date.now(), store, start: this.start() });
  }

  private async release(): Promise<void> {
    const ticket = this.ticket;
    this.ticket = null;
    // A request made again at once still waits on the same tab, so its second goes on.
    if (this.queue[0]?.type !== "lock") {
      clearTimeout(this.busyTimer);
      this.busyTimer = undefined;
    }
    await ticket?.release();
  }

  private async changeInbox({ action, entry }: { action: string; entry: Entry }): Promise<void> {
    if (action === "count") return this.holding(this.store.count(entry));
    if (action === "delete") return this.holding(this.store.remove(entry.id));
    this.unkept.push(entry);
    try {
      await this.keepAgain();
    } finally {
      this.keepLater();
    }
  }

  /** Puts in the inbox what it hasn't taken yet, oldest first. The other tabs hear of what was kept, even if the next one is refused. */
  private async keepAgain(): Promise<void> {
    let kept = false;
    try {
      while (this.unkept.length) {
        await this.store.append(this.unkept[0]!);
        this.unkept.shift();
        kept = true;
      }
    } finally {
      if (kept) this.tabs.postMessage("inbox");
    }
  }

  private keepLater(): void {
    if (this.ended || !this.unkept.length) return;
    clearTimeout(this.keepTimer);
    this.keepTimer = setTimeout(() => this.add({ type: "keep-again" }), KEEP_AGAIN_MS);
  }

  private async lookInInbox(): Promise<void> {
    for (const entry of await this.store.inbox()) {
      // It was read before what waits in the queue, which may be about to delete it.
      const leaving = this.queue.some((next) => next.type === "inbox" && next.action === "delete" && (next.entry as Entry).id === entry.id);
      if (!leaving && !this.model.inbox.some((known) => known.id === entry.id)) this.apply({ type: "inbox-arrived", entry, now: Date.now() });
    }
  }

  private send({ message, generation }: { message: Message; generation: number }): void {
    try {
      if (!this.brain) this.newBrain(generation);
      // Copied, not handed over: the model still holds this message.
      this.brain!.port.postMessage(packAppHost(message));
      this.countedFrom = performance.now();
      this.setClock();
    } catch (error) {
      this.report(`the brain didn't take a message: ${String(error)}`);
      this.brainStopped(generation);
    }
  }

  private newBrain(generation: number): void {
    const port = this.options.brain();
    this.brain = { port, generation };
    port.addEventListener("message", (event) => {
      let reply: unknown = null;
      if (this.brain?.port !== port) return;
      // The model may have a message that waits its turn here, and this can't be the answer to it.
      if (this.countedFrom === null) return this.report("a reply with no message in flight");
      try { reply = unpackAppHostReply((event as MessageEvent<AppHostPacket>).data); } catch { /* The model reports what isn't a reply. */ }
      this.apply({ type: "reply", generation, now: Date.now(), reply });
    });
    const stopped = (event: Event) => {
      event.preventDefault();
      if (this.brain?.port !== port) return;
      this.report(`the brain stopped: ${(event as Partial<ErrorEvent>).message ?? event.type}`);
      this.brainStopped(generation);
    };
    port.addEventListener("error", stopped);
    port.addEventListener("messageerror", stopped);
  }

  private brainStopped(generation: number): void {
    this.apply({ type: "brain-fault", generation, now: Date.now(), start: this.start() });
  }

  private dropBrain(): void {
    this.brain?.port.terminate();
    this.brain = null;
  }

  /**
   * Arranges the next clock the model needs. Each limit counts from its own start, so input that keeps coming can't put one off.
   *
   * @claim "input that keeps coming can't put one off" registry/ouro/lib/ouro/app-host-runtime.test.ts verify:testExists(registry/ouro/lib/ouro/app-host-runtime.test.ts::a browser app host with its brain in a Worker > ends a brain that hangs, and starts another, while a person goes on pressing)
   * @claim "input that keeps coming can't put one off" registry/ouro/lib/ouro/app-host-runtime.test.ts verify:testExists(registry/ouro/lib/ouro/app-host-runtime.test.ts::an app open in several tabs > carries on within its limit when the other tab's brain won't answer)
   */
  private setClock(): void {
    const { active, wakeAt, startedAt, lock, loadedRevision } = this.model;
    const now = Date.now();
    const time = performance.now();
    const dues: number[] = [];
    if (active && this.countedFrom !== null) dues.push(this.countedFrom + CHECK_MS);
    if (this.takeoverDue !== null) dues.push(this.takeoverDue);
    if (wakeAt !== null) dues.push(time + Number(wakeAt) - now);
    // At other times a clock can't prove a start, so arranging one would only repeat it.
    if (startedAt !== null && lock === "held" && loadedRevision !== null && active?.type !== "start") dues.push(time + Number(startedAt) + 60_000 - now);
    const due = this.ended ? Infinity : Math.min(Infinity, ...dues);
    // One that goes off in time stays, even when it's early: input could otherwise keep a clock that is due from ever going off.
    if (this.clockTimer !== undefined && due !== Infinity && this.clockAt <= due + 1) return;
    clearTimeout(this.clockTimer);
    this.clockTimer = undefined;
    this.clockAt = due;
    if (due === Infinity) return;
    this.clockTimer = setTimeout(() => this.clock(), Math.min(Math.max(0, Math.ceil(due - time)), LONGEST_TIMER));
  }

  private clock(): void {
    this.clockTimer = undefined;
    const time = performance.now();
    // A check that comes much later than arranged means the page slept, and only time it was running counts.
    const ran = this.countedFrom === null ? 0 : Math.floor(Math.min(time - this.countedFrom, 2 * CHECK_MS));
    if (this.countedFrom !== null) this.countedFrom = time;
    const { takeoverAskedAt } = this.model;
    // If the device's clock was set back meanwhile, the time it would have shown without that.
    const now = this.takeoverDue !== null && time >= this.takeoverDue ? Math.max(Date.now(), Number(takeoverAskedAt) + TAKEOVER_MS) : Date.now();
    this.apply({ type: "clock", now, ran, start: this.start() });
    this.setClock();
  }
}
