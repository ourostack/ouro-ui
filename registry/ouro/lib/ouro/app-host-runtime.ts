import { BrowserJobs, BrowserStoreLock, browserJobModelHost, type BrowserJob } from "./app-host-browser";
import { newAppHostModel, stepAppHostModel, type AppHostProtocol } from "./app-host-model";

type Input = Parameters<typeof stepAppHostModel>[1];
type Effect = ReturnType<typeof stepAppHostModel>["effects"][number];
type Start = Extract<Input, { type: "brain-fault" }>["start"];
type ExternalInput = Extract<Input, { type: "message" | "event" | "carry-on" | "time-up" }>;
type Entry = Extract<Input, { type: "inbox-arrived" }>["entry"];

/** Connects the value-only host model to browser Workers and storage.
 *
 * Use the model directly instead when testing decisions without browser resources.
 *
 * @internal
 * @example
 * const host = new BrowserAppHost({ name, appVersion, protocol, worker, start, present });
 */
export class BrowserAppHost {
  private model;
  private owner: BrowserStoreLock | null = null;
  private jobs: BrowserJobs | null = null;
  private chain = Promise.resolve();
  private waiter: AbortController | null = null;
  private wait: Promise<void> | null = null;
  private lockEpoch = 0;
  private opening: Promise<void> | null = null;
  private worker: { instance: Worker; generation: number; message: (event: MessageEvent) => void; fault: (event: Event) => void } | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private sentAt: number | null = null;
  private channel: BroadcastChannel;
  private dirty = false;
  private scanning = false;
  private disposed = false;
  private failed = false;
  private disposal: Promise<void> | null = null;
  private opened = false;
  private pending = new Map<string, { id: string; generation: number; saving: boolean; started: boolean; finish: boolean; runner: BrowserJobs }>();
  private pendingChanged: (() => void) | null = null;

  constructor(private readonly options: {
    name: string;
    appVersion: string;
    protocol: AppHostProtocol;
    parts?: Record<string, unknown>;
    worker: () => Worker;
    start: () => Start;
    present: (effect: Effect) => void | Promise<void>;
  }) {
    this.model = newAppHostModel(options.protocol, options.parts);
    this.channel = new BroadcastChannel(`ouro-app:${options.name}`);
    this.channel.onmessage = (event: MessageEvent<unknown>) => {
      try {
        if (event.data === "inbox") this.hint();
        if (event.data === "takeover") this.apply({ type: "takeover-asked", now: Date.now() });
      } catch (error) { this.fail(error); }
    };
  }

  open(options: { inBack?: boolean; keepAs?: string } = {}): Promise<void> {
    if (this.opened || this.disposed) throw new Error("Host is already open or disposed");
    this.opened = true;
    this.opening = this.openOnce(options);
    return this.opening;
  }

  private async openOnce(options: { inBack?: boolean; keepAs?: string }): Promise<void> {
    const controller = new AbortController();
    this.waiter = controller;
    let owner: BrowserStoreLock | null;
    try { owner = await BrowserStoreLock.acquire(this.options.name, false, controller.signal); }
    catch (error) { if (this.disposed) return; throw error; }
    if (this.disposed) { await owner?.release(); return; }
    this.waiter = null;
    if (owner) this.owner = owner;
    try {
      const start = this.freshStart();
      if (owner) {
      this.makeJobs(owner);
      let store;
      try { store = await owner.readStore(this.options.appVersion, this.options.protocol); }
      catch (error) {
        await owner.release();
        if (this.owner === owner) this.owner = null;
        throw error;
      }
      if (this.disposed) return;
      this.apply({ type: "open", platform: "web", now: Date.now(), lock: "acquired", store, start, ...options,
        ...(start.link !== null ? { keepAs: options.keepAs ?? crypto.randomUUID() } : {}) });
      } else {
        const errand = start.link === null ? undefined : { id: options.keepAs ?? crypto.randomUUID(), value: { link: start.link } };
        this.apply({ type: "open", platform: "web", now: Date.now(), lock: "busy", start,
          ...(errand ? { errand } : {}), ...(options.inBack === undefined ? {} : { inBack: options.inBack }) });
      }
    } catch (error) {
      if (owner && this.owner === owner) { this.owner = null; await owner.release(); }
      throw error;
    }
  }

  private freshStart(): Start {
    const start = this.options.start();
    const problems = this.options.protocol.checkMessage(start);
    if (problems.length || start.type !== "start") throw new Error(`Invalid start: ${problems.join("; ")}`);
    return start;
  }

  dispatch(input: ExternalInput): void {
    if (!this.opened || this.disposed) return;
    this.apply(input);
  }

  private apply(input: Input): Effect[] {
    if (this.disposed) return [];
    const step = stepAppHostModel(this.model, input, this.options.protocol);
    this.model = step.host;
    for (const effect of step.effects) this.enqueue(() => this.effect(effect));
    return step.effects;
  }

  private enqueue(work: () => void | Promise<void>, always = false): void {
    this.chain = this.chain.then(async () => { if (always || !this.disposed) await work(); }).catch((error: unknown) => this.fail(error));
  }

  private fail(error: unknown): void {
    if (this.disposed) return;
    this.failed = true;
    try { void Promise.resolve(this.options.present({ type: "report", reason: `Host failed: ${String(error)}` })).catch(() => {}); } catch { /* The host still closes. */ }
    void this.dispose();
  }

  private makeJobs(owner: BrowserStoreLock): void {
    const callbacks = browserJobModelHost((input) => this.apply(input), () => Date.now(), (id, problems, generation) => {
      if (problems.includes("Could not deliver the committed revision")) {
        this.fail(new Error(`Could not deliver job ${id}'s committed revision`));
        return;
      }
      this.enqueue(() => this.options.present({ type: "report", reason: `job ${id} (${generation}): ${problems.join("; ")}` }));
    });
    this.jobs = new BrowserJobs(owner, {
      ...callbacks,
      started: (id, generation) => {
        const pending = this.pending.get(`${generation}:${id}`);
        if (pending) pending.started = true;
        callbacks.started?.(id, generation);
      },
      answer: (id, result, generation) => {
        callbacks.answer(id, result, generation);
        const key = `${generation}:${id}`;
        const pending = this.pending.get(key);
        if (!pending?.saving || !pending.started) this.pending.delete(key);
        this.pendingChanged?.();
      },
      settled: (id, generation) => {
        callbacks.settled?.(id, generation);
        this.pending.delete(`${generation}:${id}`);
        this.pendingChanged?.();
      },
    }, this.options.protocol);
  }

  private async effect(effect: Effect): Promise<void> {
    if (effect.type === "lock") {
      if (effect.action === "release") {
        this.lockEpoch++;
        this.waiter?.abort();
        this.waiter = null;
        await this.wait;
        const owner = this.owner;
        this.owner = null;
        this.jobs = null;
        await owner?.release();
      } else if (!this.owner && !this.wait) this.acquire();
    } else if (effect.type === "inbox") {
      if (effect.action === "append" && !this.owner) {
        await BrowserStoreLock.appendInbox(this.options.name, effect.entry as Entry, this.options.protocol);
      } else {
        if (!this.owner) throw new Error("Inbox change without its owner");
        await this.owner.performInbox(effect, this.options.protocol);
      }
      if (effect.action === "append") this.channel.postMessage("inbox");
    } else if (effect.type === "start-job") {
      if (!this.jobs) throw new Error("Job without its owner");
      const job = effect.job as BrowserJob;
      const generation = effect.generation as number;
      const runner = this.jobs;
      const key = `${generation}:${job.id}`;
      this.pending.set(key, { id: job.id, generation, saving: this.options.protocol.storeJobs.includes(job.kind), started: false, finish: job.finish === true, runner });
      try { runner.start(job, generation); }
      catch (error) { this.pending.delete(key); this.pendingChanged?.(); throw error; }
    } else if (effect.type === "cancel-job") {
      this.pending.get(`${effect.generation}:${effect.id}`)?.runner.cancel(effect.id as string, effect.generation as number);
    } else if (effect.type === "drop-brain") {
      this.drop(effect.generation as number);
    } else if (effect.type === "send") {
      this.send(effect);
    } else if (effect.type === "ask-takeover") {
      this.channel.postMessage("takeover");
    } else {
      await this.options.present(effect);
    }
  }

  private acquire(): void {
    const controller = new AbortController();
    const epoch = ++this.lockEpoch;
    this.waiter = controller;
    const busy = setTimeout(() => {
      try {
        if (!controller.signal.aborted && !this.disposed) this.apply({ type: "lock-busy", now: Date.now() });
      } catch (error) { this.fail(error); }
    }, 1_000);
    this.wait = BrowserStoreLock.acquire(this.options.name, true, controller.signal).then(async (owner) => {
      if (!owner) return;
      if (this.disposed || controller.signal.aborted || epoch !== this.lockEpoch) { await owner.release(); return; }
      this.enqueue(async () => {
        if (this.disposed || controller.signal.aborted || epoch !== this.lockEpoch || this.model.lock !== "waiting") { await owner.release(); return; }
        this.owner = owner;
        this.makeJobs(owner);
        const store = await owner.readStore(this.options.appVersion, this.options.protocol);
        if (this.disposed) return;
        this.apply({ type: "lock-acquired", now: Date.now(), store, start: this.freshStart() });
        if (this.dirty) this.hint();
      }, true);
    }).catch((error: unknown) => {
      if (!controller.signal.aborted && !this.disposed) this.enqueue(() => { throw error; });
    }).finally(() => {
      clearTimeout(busy);
      if (this.waiter === controller) this.waiter = null;
      this.wait = null;
    });
  }

  private hint(): void {
    this.dirty = true;
    if (!this.owner || this.scanning || this.disposed) return;
    this.scanning = true;
    this.enqueue(async () => {
      try {
        while (this.dirty && this.owner && !this.disposed) {
          this.dirty = false;
          const owner = this.owner;
          const entries = await owner.readInbox(this.options.appVersion, this.options.protocol);
          if (owner !== this.owner || this.disposed) return;
          for (const entry of entries) if (!this.model.inbox.some((known) => known.id === entry.id)) {
            this.apply({ type: "inbox-arrived", entry, now: Date.now() });
          }
        }
      } finally { this.scanning = false; }
    });
  }

  private send(effect: Effect): void {
    const generation = effect.generation as number;
    if (!this.worker || this.worker.generation !== generation) {
      const instance = this.options.worker();
      const message = (event: MessageEvent) => {
        if (this.worker?.instance !== instance || this.disposed || this.model.generation !== generation || this.model.loadedRevision === null) return;
        try {
          this.clock();
          if (this.worker?.instance === instance && this.model.generation === generation) {
            const effects = this.apply({ type: "reply", generation, now: Date.now(), reply: event.data });
            if (!this.model.active || this.model.loadedRevision === null || effects.some((item) => item.type === "send")) this.sentAt = null;
          }
          this.schedule();
        } catch (error) { this.fail(error); }
      };
      const fault = (event: Event) => {
        event.preventDefault();
        if (this.worker?.instance !== instance || this.disposed || this.model.generation !== generation || this.model.loadedRevision === null) return;
        try { this.apply({ type: "brain-fault", generation, now: Date.now(), start: this.freshStart() }); }
        catch (error) { this.fail(error); }
      };
      this.worker = { instance, generation, message, fault };
      instance.addEventListener("message", message);
      instance.addEventListener("error", fault);
      instance.addEventListener("messageerror", fault);
    }
    this.worker.instance.postMessage(effect.message);
    this.sentAt = performance.now();
    this.schedule();
  }

  private clock(): void {
    const now = performance.now();
    const ran = this.sentAt === null ? 0 : Math.max(0, Math.floor(now - this.sentAt));
    if (this.sentAt !== null) this.sentAt += ran;
    const generation = this.model.generation;
    this.apply({ type: "clock", now: Date.now(), ran, start: this.freshStart() });
    if (this.model.generation !== generation || this.model.loadedRevision === null) this.sentAt = null;
  }

  private schedule(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    if (this.disposed) return;
    const delays: number[] = [];
    if (this.model.active && this.sentAt !== null) delays.push(Math.max(0, 10_000 - this.model.activeMilliseconds));
    if (this.model.wakeAt !== null) delays.push(Math.max(0, Number(this.model.wakeAt) - Date.now()));
    if (this.model.startedAt !== null) delays.push(Math.max(0, Number(this.model.startedAt) + 60_000 - Date.now()));
    if (delays.length) this.timer = setTimeout(() => {
      try { this.clock(); this.schedule(); } catch (error) { this.fail(error); }
    }, Math.min(...delays, 2_147_483_647));
  }

  private drop(generation: number): void {
    if (this.worker?.generation !== generation) return;
    const { instance, message, fault } = this.worker;
    instance.removeEventListener("message", message);
    instance.removeEventListener("error", fault);
    instance.removeEventListener("messageerror", fault);
    instance.terminate();
    this.worker = null;
    this.sentAt = null;
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }

  dispose(): Promise<void> {
    if (this.disposal) return this.disposal;
    this.disposed = true;
    this.waiter?.abort();
    this.channel.close();
    if (this.worker) this.drop(this.worker.generation);
    if (this.timer !== null) clearTimeout(this.timer);
    for (const job of this.pending.values()) if (this.failed || (!job.saving && !job.finish)) job.runner.cancel(job.id, job.generation);
    this.disposal = (async () => {
      try { await this.opening; } catch { /* Opening has already released its owner. */ }
      await this.wait;
      await this.chain;
      if (this.failed) {
        await this.owner?.release();
        this.owner = null;
        this.pending.clear();
      }
      while (this.pending.size) await new Promise<void>((resolve) => { this.pendingChanged = resolve; });
      this.pendingChanged = null;
      await this.owner?.release();
      this.owner = null;
      this.jobs = null;
    })();
    return this.disposal;
  }
}
