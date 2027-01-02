import type { BrainPort } from "@/registry/ouro/lib/ouro/app-host-brain";
import { BrowserJobs, BrowserStore, inWords, LockTicket, LONGEST_TIMER, type JobHandler } from "@/registry/ouro/lib/ouro/app-host-browser";
import { FRONT_JOBS, packAppHost, unpackAppHostReply, type AppHostPacket, type DeviceState, type Job, type Message } from "@/registry/ouro/lib/ouro/app-host-core";
import { BrowserDevice } from "@/registry/ouro/lib/ouro/app-host-device";
import { callEntry, newAppHostModel, stepAppHostModel, unansweredCalls, type AppHostProtocol } from "@/registry/ouro/lib/ouro/app-host-model";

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
/** A browser runs a hidden tab's timers up to a second late, and the tab that is asked is often hidden. */
const takeoverWait = (): number => document.hidden ? TAKEOVER_MS - 1_000 : TAKEOVER_MS;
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

/** What the host reads from the browser itself. It tells the brain of a change before anything that comes after it. */
const READ_BY_HOST = ["timeZone", "firstDayOfWeek", "foldedShut"] as const;

const isAsk = (data: unknown): data is Ask => {
  const { at, by } = (data ?? {}) as Partial<Ask>;
  return Number.isFinite(at) && typeof by === "string";
};
const isBefore = (one: Ask, other: Ask): boolean => {
  // Stryker disable next-line EqualityOperator: two tabs never have the same id
  const hasSmallerId = one.by < other.by;
  return one.at < other.at || (one.at === other.at && hasSmallerId);
};

/** Only the inbox's work appends or deletes anything. */
const appended = (work: Work): Entry | null => "action" in work && work.action === "append" ? work.entry as Entry : null;
const isFront = <W extends Work>(work: W): work is W & { job: Job; generation: number } =>
  work.type === "start-job" && (FRONT_JOBS as readonly string[]).includes((work.job as Job).kind);
const isDeletion = <W extends Work>(work: W): work is W & { entry: Entry } => "action" in work && work.action === "delete";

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
  parts?: Record<string, unknown> | undefined;
  /** Makes a brain, such as a new Worker. It's asked again after one stops. */
  brain: () => BrainPort;
  /** The rest of what a brain is told of the device. The host reads the time zone, the week's first day and the fold itself. */
  device: () => Omit<DeviceState, (typeof READ_BY_HOST)[number]>;
  actions?: Record<string, JobHandler> | undefined;
  appJobs?: Record<`App.${string}`, JobHandler> | undefined;
  timeLimits?: Record<string, number> | undefined;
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
  private readonly readings: BrowserDevice;
  /** What this brain was last told of what the host reads, in JSON. Null until one has its start. */
  private told: Record<(typeof READ_BY_HOST)[number], string> | null = null;
  private readonly queue: Work[] = [];
  /** What the page is still to be shown. More than one only while it shows one that calls the host. */
  private readonly toShow: Effect[] = [];
  private model: ReturnType<typeof newAppHostModel>;
  private working = false;
  private ended: Promise<void> | null = null;
  /** What came before the app opened. Null once it has. */
  private early: Input[] | null = [];
  /** The link the app is being opened for, until the model has it. */
  private openedFor: Entry | null = null;
  private opening = false;
  private ticket: LockTicket | null = null;
  private brain: { port: BrainPort; generation: number } | null = null;
  private releasing: Promise<void> | undefined;
  private busyTimer: ReturnType<typeof setTimeout> | undefined;
  private clockTimer: ReturnType<typeof setTimeout> | undefined;
  private letGoTimer: ReturnType<typeof setTimeout> | undefined;
  /** When that timer goes off, by `performance.now()`. */
  private clockAt = Infinity;
  /** When another tab may have the lock, by `performance.now()`, which nobody can set back. */
  private takeoverDue: number | null = null;
  private tellLetGo!: () => void;
  /** Resolves once the app has ended and its lock is free, though a `finish` job may still run. */
  readonly letGo = new Promise<void>((resolve) => { this.tellLetGo = resolve; });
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
  /** The errands whose save landed after the app ended. */
  private readonly done: Work[] = [];

  constructor(options: BrowserAppHostOptions) {
    this.options = options;
    this.model = newAppHostModel(options.protocol, options.parts);
    this.store = new BrowserStore(options.name);
    this.jobs = new BrowserJobs({
      store: this.store,
      ...(options.actions ? { actions: options.actions } : {}),
      ...(options.appJobs ? { appJobs: options.appJobs } : {}),
      ...(options.timeLimits ? { timeLimits: options.timeLimits } : {}),
      answer: (id, generation, answer) => {
        const result = { type: "job-result", id, generation, answer, now: Date.now() } as const;
        if (!this.ended) return this.apply(result);
        // No brain hears of it, but an errand that was done in this save mustn't be given again.
        const { host, effects } = stepAppHostModel(this.model, result, this.options.protocol);
        this.model = host;
        this.done.push(...effects.filter(isDeletion));
      },
      timeUp: (id, generation) => {
        if (this.ended) void this.jobs.cancel(id, generation);
        else this.apply({ type: "job-timeout", id, generation, now: Date.now() });
      },
      report: (reason) => this.tell({ type: "report", reason }),
    });
    this.readings = new BrowserDevice(() => this.tellReadings());
    this.tabs = new BroadcastChannel(`ouro-app:${options.name}`);
    this.tabs.onmessage = (event: MessageEvent<unknown>) => {
      if (event.data === "inbox") this.add({ type: "look-in-inbox" });
      else if (isAsk(event.data)) this.heardAsk(event.data);
    };
  }

  /** Opens the app, with the link it was opened for. Call it once. */
  async open({ link = null, inBack = false }: { link?: string | null; inBack?: boolean } = {}): Promise<void> {
    this.opening = true;
    const keepAs = crypto.randomUUID();
    if (link) this.openedFor = callEntry({ change: "link", value: link }, keepAs);
    try {
      const ticket = this.ticket = new LockTicket(this.options.name, true);
      const start = this.start(link);
      const common = { type: "open", platform: "web", start, inBack } as const;
      if (await ticket.granted) {
        const store = await this.holding(this.store.read(this.options.appVersion));
        this.opened({ ...common, now: Date.now(), lock: "acquired", store, keepAs });
      } else {
        await this.release();
        this.opened({ ...common, now: Date.now(), lock: "busy", ...(link === null ? {} : { errand: { id: keepAs, value: { link } } }) });
      }
    } catch (error) {
      this.fail(error);
    }
  }

  private opened(input: Input): void {
    const early = this.early!;
    this.early = null;
    this.apply(input);
    // It has reported what is wrong with the link or the device, and would never let go of the lock.
    if (this.model.phase === "new") {
      this.early = early;
      return this.fail("the app couldn't open");
    }
    this.openedFor = null;
    for (const next of early) this.apply(next);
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

  /** Ends the app without telling it. A save that is running keeps the lock until it lands, or until another tab has waited long enough. A `finish` job goes on without the lock. And a link the brain hasn't answered is kept in the inbox. */
  dispose(): Promise<void> {
    this.ended ??= (async () => {
      clearTimeout(this.clockTimer);
      clearTimeout(this.keepTimer);
      const left = this.queue.splice(0);
      const waiting = left.flatMap((work) => appended(work) ?? []);
      waiting.push(...this.unopened(), ...unansweredCalls(this.model));
      this.dropBrain();
      // Only these still change the store. `end` stops a job that isn't to go on.
      for (const work of left) {
        if (work.type === "start-job" || work.type === "cancel-job") void this.perform(work);
      }
      this.letGoInTime();
      const jobsOver = this.jobs.end();
      await this.jobs.saved();
      clearTimeout(this.letGoTimer);
      await this.underLock;
      for (const work of [...left.filter(isDeletion), ...this.done]) {
        await Promise.resolve(this.perform(work)).catch((error: unknown) => { this.tell({ type: "report", reason: inWords(error) }); });
      }
      await this.release();
      this.tellLetGo();
      // What is left needs no lock, so another tab doesn't wait for this.
      await Promise.resolve(this.doing).catch(() => {});
      this.unkept.push(...waiting);
      await this.keepAgain().catch((error: unknown) => {
        this.tell({ type: "report", reason: `what the app was opened for couldn't be kept: ${inWords(error)}` });
      });
      await jobsOver;
      this.tabs.close();
      this.readings.close();
      this.store.close();
      this.idle.forEach((tell) => tell());
    })();
    return this.ended;
  }

  /** The links and pushes that came before the model. One that isn't valid would make the whole store unreadable. */
  private unopened(): Entry[] {
    // Stryker disable next-line ArrayDeclaration,ConditionalExpression: a string in the empty list has no `keepAs`, and only a message has one
    const calls = (this.early ?? []).flatMap((input) => input.type === "message" && input.keepAs && !this.options.protocol.checkMessage(input.message).length
      ? callEntry(input.message as Parameters<typeof callEntry>[0], input.keepAs) : []);
    return this.openedFor ? [this.openedFor, ...calls] : calls;
  }

  /** Once this app has ended, stops a save that still holds the lock when another tab has waited long enough for it. */
  private letGoInTime(): void {
    if (this.takeoverDue === null) return;
    clearTimeout(this.letGoTimer);
    this.letGoTimer = setTimeout(() => void this.jobs.stopSaves(), this.takeoverDue - performance.now());
  }

  /** Marks work that needs the lock, so the lock isn't let go before it ends. */
  private holding<T>(work: Promise<T>): Promise<T> {
    this.underLock = work.catch(() => {});
    return work;
  }

  private start(link: string | null = null): Start {
    return {
      v: this.options.protocol.version, type: "start", now: Date.now(), link, capabilities: this.jobs.capabilities(),
      seed: crypto.getRandomValues(new Uint8Array(32)), device: { ...this.options.device(), ...this.readings.read() },
    };
  }

  private apply(input: Input): void {
    if (this.ended) return;
    if (this.early) {
      this.early.push(input);
      return;
    }
    // The start that comes with a fault has them all, for the next brain.
    if (input.type !== "brain-fault") this.tellReadings();
    this.step(input);
  }

  /** Tells the brain what has changed in what the host reads, and nothing that hasn't. */
  private tellReadings(): void {
    const { told } = this;
    if (this.ended || !told) return;
    const readings = this.readings.read();
    for (const change of READ_BY_HOST) {
      const value = readings[change];
      const words = JSON.stringify(value);
      if (words === told[change]) continue;
      told[change] = words;
      this.step({ type: "message", message: { v: this.options.protocol.version, now: Date.now(), type: "device", change, value } });
    }
  }

  private step(input: Input): void {
    const { host, effects } = stepAppHostModel(this.model, input, this.options.protocol);
    this.model = host;
    for (const effect of effects) {
      if (effect.type === "drop-brain") this.told = null;
      if (effect.type !== "send") continue;
      this.countedFrom = null;
      const message = effect.message as Message;
      if (message.type === "start") {
        const { timeZone, firstDayOfWeek, foldedShut } = message.device;
        this.told = { timeZone: JSON.stringify(timeZone), firstDayOfWeek: JSON.stringify(firstDayOfWeek), foldedShut: JSON.stringify(foldedShut) };
      }
    }
    if (host.takeoverAskedAt === null) this.takeoverDue = null;
    else this.takeoverDue ??= performance.now() + takeoverWait();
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
    const overtaken = this.asked !== null;
    this.asked = null;
    if (!this.ended) {
      this.apply({ type: "takeover-asked", now: Date.now() });
      // Its page waits for an app that now goes to the other tab, so it's shown again and can be asked again.
      if (overtaken && this.model.inUsePage) this.tell({ type: "fallback", reason: "store-in-use" });
      return;
    }
    this.takeoverDue ??= performance.now() + takeoverWait();
    this.letGoInTime();
  }

  private add(...work: Work[]): void {
    // Ahead of everything: a browser opens its share sheet only for a moment after the press that asked for it.
    for (const one of work) {
      // One asked for in the brain's last reply is stopped in the same breath, so it isn't opened at all.
      const stopped = work.some((other) => other.type === "cancel-job" && isFront(one) && other.id === one.job.id);
      if (isFront(one) && !stopped) this.startJob(one);
    }
    const now: Effect[] = [];
    // What follows a release waits for it: "open in another tab" is only true once that tab can have the lock.
    let waits = this.queue.some((one) => !IN_TURN.includes(one.type));
    for (const one of work) {
      if (isFront(one)) continue;
      if (waits || IN_TURN.includes(one.type)) this.queue.push(one);
      else now.push(one as Effect);
      // Stryker disable next-line ConditionalExpression: only a lock is released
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
        this.report(`${effect.type}: ${inWords(error)}`);
      }
      this.toShow.shift();
      // The page that ended the app while it was shown this has no use for the rest.
      if (this.ended) this.toShow.length = 0;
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
        else this.report(`${next.type}: ${inWords(error)}`);
      }
    }
    this.working = false;
    this.tellIdle();
  }

  private tellIdle(): void {
    if (["stopped", "fallback"].includes(this.model.phase)) this.idle.forEach((tell) => tell());
  }

  private report(reason: string): void {
    if (!this.ended) this.tell({ type: "report", reason });
  }

  /** Shows the page something that the host has to go on after, even if the page fails. */
  private tell(effect: Effect): void {
    try {
      this.options.present(effect);
    } catch (error) {
      reportError(error);
    }
  }

  /** Without its store or its lock the app can't go on, so a person sees its own page for that. */
  private fail(error: unknown): void {
    if (this.ended) return;
    this.report(inWords(error));
    this.tell({ type: "back-goes-to", to: "platform" });
    this.tell({ type: "fallback", reason: "brain-stopped" });
    void this.dispose();
  }

  private perform(work: Work): Promise<void> | void {
    switch (work.type) {
      case "lock": return work.action === "release" ? this.release() : this.ask();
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

  private ask(): void {
    if (this.ticket) return;
    const ticket = this.ticket = new LockTicket(this.options.name);
    ticket.granted.then(
      () => this.add({ type: "lock-came", ticket }),
      (error: unknown) => this.fail(error),
    );
    this.busyTimer ??= setTimeout(() => {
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
    // While it was reading, the model may have taken its request back: a release waits in the queue, and this lock goes with it.
    if (this.queue.some((next) => next.type === "lock")) return;
    this.apply({ type: "lock-acquired", now: Date.now(), store, start: this.start() });
    // Still waiting means it refused this. One that had nothing to do may have let go again already.
    if (this.model.lock === "waiting" && !this.ended) this.fail("the app couldn't start");
  }

  private async release(): Promise<void> {
    const ticket = this.ticket;
    this.ticket = null;
    clearTimeout(this.busyTimer);
    this.busyTimer = undefined;
    if (ticket) this.releasing = ticket.release();
    await this.releasing;
  }

  private async changeInbox({ action, entry }: { action: string; entry: Entry }): Promise<void> {
    if (action === "count") return this.holding(this.store.count(entry));
    if (action === "delete") {
      // One the inbox refused is only here, and would be tried again.
      this.unkept = this.unkept.filter((one) => one.id !== entry.id);
      return this.holding(this.store.remove(entry.id));
    }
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
        const entry = this.unkept[0]!;
        await this.store.append(entry);
        // Another may have been taken out meanwhile.
        this.unkept = this.unkept.filter((one) => one !== entry);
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
      const leaving = this.queue.some((next) => isDeletion(next) && next.entry.id === entry.id);
      if (!leaving) this.apply({ type: "inbox-arrived", entry, now: Date.now() });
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
      this.report(`the brain didn't take a message: ${inWords(error)}`);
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
    const { active, wakeAt, startedAt, lock } = this.model;
    const now = Date.now();
    const time = performance.now();
    const dues: number[] = [];
    if (active && this.countedFrom !== null) dues.push(this.countedFrom + CHECK_MS);
    if (this.takeoverDue !== null) dues.push(this.takeoverDue);
    if (wakeAt !== null) dues.push(time + Number(wakeAt) - now);
    // At other times a clock can't prove a start, so arranging one would only repeat it.
    if (startedAt !== null && lock === "held" && active?.type !== "start") dues.push(time + Number(startedAt) + 60_000 - now);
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
    const now = time >= (this.takeoverDue ?? Infinity) ? Math.max(Date.now(), Number(takeoverAskedAt) + TAKEOVER_MS) : Date.now();
    this.apply({ type: "clock", now, ran, start: this.start() });
  }
}
