type AnyObject = Record<string, unknown>;
type Timestamp = number | bigint;
const INT64_MIN = -(1n << 63n);
const INT64_MAX = (1n << 63n) - 1n;
const TAKEOVER_LIMIT_MS = 2_000n;
type HostMessage = AnyObject & { type: string; now?: Timestamp };
type InboxEntry = { id: string; value: unknown; tries?: number };
type StartMessage = HostMessage & { type: "start"; capabilities: string[]; link: string | null };
type EventMessage = HostMessage & { type: "event"; id: string; event: string };
type LifeMessage = HostMessage & { type: "life"; state: "foreground" | "background" | "closing" };
type CallMessage = HostMessage & { type: "device"; change: "link" | "push"; value: unknown };
type QueuedEvent = { queueType: "event"; message: EventMessage; drawn: unknown };
type QueuedCall = { queueType: "call"; message: CallMessage; keepAs: string };
type QueueItem = HostMessage | QueuedEvent | QueuedCall;
type JobRecord = AnyObject & { id: string; kind: string; input: unknown; finish?: boolean };
type RunningJob = {
  job: JobRecord;
  generation: number;
  status: "running" | "finishing" | "waiting" | "delivered" | "ended";
  holdsLock: boolean;
  platformPending?: boolean;
  committedRevision?: number;
};
type Effect = AnyObject & { type: string };
type HostAnswer = { ok: boolean; value?: unknown; error?: string };
type AppHostInput =
  | { type: "open"; platform: "web" | "phone"; now: Timestamp; lock: "acquired"; store: { revision: number; unprovedStarts: number; inbox: InboxEntry[] }; start: StartMessage; keepAs?: string; inBack?: boolean }
  | { type: "open"; platform: "web" | "phone"; now: Timestamp; lock: "busy"; start: StartMessage; errand?: InboxEntry; inBack?: boolean }
  | { type: "lock-busy"; now: Timestamp }
  | { type: "lock-acquired"; now: Timestamp; store: { revision: number; unprovedStarts: number; inbox: InboxEntry[] }; start: StartMessage }
  | { type: "message"; message: LifeMessage | CallMessage | HostMessage; keepAs?: string }
  | { type: "back"; now: Timestamp }
  | { type: "event"; message: EventMessage; drawn: unknown }
  | { type: "reply"; generation: number; now: Timestamp; reply: unknown }
  | { type: "job-result"; id: string; generation: number; answer: HostAnswer; now: Timestamp }
  | { type: "job-timeout"; id: string; generation: number; now: Timestamp }
  | { type: "job-started" | "job-settled"; id: string; generation: number; now: Timestamp }
  | { type: "job-committed"; id: string; generation: number; revision: number; now: Timestamp }
  | { type: "inbox-arrived"; entry: InboxEntry; now: Timestamp }
  | { type: "brain-fault"; generation: number; now: Timestamp; start: StartMessage }
  | { type: "takeover-asked"; now: Timestamp }
  | { type: "carry-on"; now: Timestamp }
  | { type: "time-up"; now: Timestamp }
  | { type: "clock"; now: Timestamp; ran: number; start: StartMessage };
type ReplyValue = AnyObject & {
  tree?: unknown;
  canBack?: boolean;
  focus?: string;
  say?: string;
  wakeAt?: Timestamp;
  jobs: JobRecord[];
  cancel?: string[];
  errandsDone?: string[];
};

/**
 * Protocol validators and rules the host model receives rather than importing from a particular version.
 *
 * Use a protocol package directly instead when the host implementation already owns validation.
 *
 * @group App setup
 *
 * @example
 * const protocol: AppHostProtocol = protocolForTheHostVersion;
 */
export interface AppHostProtocol {
  version: number;
  storeJobs: readonly string[];
  jobKinds: readonly string[];
  makeCatalog(parts?: Record<string, unknown>): unknown;
  checkMessage(value: unknown, originatingJob?: unknown): string[];
  checkReplyPart(value: unknown): string[];
  checkReplyTree(catalog: unknown, reply: unknown): { path: string; message: string }[];
  checkEvent(catalog: unknown, tree: unknown, event: unknown, drawn: unknown): unknown[];
  stringifyJson(value: unknown): string;
}

/**
 * Value-only state between host decisions; performing an effect remains the caller's responsibility.
 *
 * Use a platform host instead when the state itself must be stored or synchronized.
 *
 * @group App setup
 *
 * @example
 * const { host, effects } = stepAppHostModel(previous, input, protocol);
 */
export interface AppHostModel {
  platform: "web" | "phone";
  catalog: unknown;
  phase: "new" | "running" | "background" | "waiting" | "closing" | "stopped" | "fallback";
  inForeground: boolean;
  lock: "held" | "released" | "waiting";
  backWork: boolean;
  revision: number;
  loadedRevision: number | null;
  generation: number;
  nextStart: HostMessage | null;
  openedWith: { link: string; keepAs: string; tries: number } | null;
  capabilities: string[];
  unprovedStarts: number;
  startedAt: Timestamp | null;
  queue: QueueItem[];
  active: HostMessage | null;
  activeCall: QueuedCall | null;
  activeMilliseconds: number;
  jobs: RunningJob[];
  wakeAt: Timestamp | null;
  inbox: InboxEntry[];
  given: string[];
  counted: string[];
  takeover: null | "asked" | "given";
  /** When another tab asked for the store. The lock goes at most two seconds later. */
  takeoverAskedAt: Timestamp | null;
  /** Whether the brain said it has somewhere to go back to. */
  canBack: boolean;
  /** Who the platform was last told has back. */
  backTold: "brain" | "platform";
  lockBusy: boolean;
  inUsePage: boolean;
  keptInFlight: string | null;
  leaving: { entry: string; saves: string[]; generation: number; answered: boolean }[];
  tree: unknown | null;
  lastWords: Record<string, string>;
}

/**
 * Creates the initial host decision state.
 *
 * Use a platform host instead when work must touch external resources.
 *
 * @group App setup
 *
 * @example
 * const host = newAppHostModel(protocol);
 */
export function newAppHostModel(protocol: AppHostProtocol, parts: Record<string, unknown> = {}): AppHostModel {
  return {
    platform: "web", catalog: protocol.makeCatalog(parts), phase: "new", inForeground: true, lock: "released",
    backWork: false, revision: 0, loadedRevision: null, generation: 0, nextStart: null, openedWith: null,
    capabilities: [], unprovedStarts: 0, startedAt: null, queue: [], active: null, activeCall: null,
    activeMilliseconds: 0, jobs: [], wakeAt: null, inbox: [], given: [], counted: [], takeover: null,
    takeoverAskedAt: null, canBack: false, backTold: "platform", lockBusy: false, inUsePage: false, keptInFlight: null, leaving: [], tree: null, lastWords: {},
  };
}

const clone = <T,>(value: T): T => structuredClone(value);
const asBigInt = (value: Timestamp): bigint => BigInt(value);
const isObject = (value: unknown): value is AnyObject => value !== null && typeof value === "object" && !Array.isArray(value);
const isPlainObject = (value: unknown): value is AnyObject => isObject(value) &&
  (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const isTimestamp = (value: unknown): value is Timestamp =>
  typeof value === "bigint" ? value >= INT64_MIN && value <= INT64_MAX
    : typeof value === "number" && Number.isSafeInteger(value);
const isKeepAs = (value: unknown): value is string => typeof value === "string" && value.trim().length > 0;
const isCall = (message: HostMessage): message is CallMessage =>
  message.type === "device" && (message.change === "link" || message.change === "push");
const callIsBusy = (host: AppHostModel, id: string): boolean =>
  (host.active?.type === "errand" && host.active.id === id) || host.keptInFlight === id;
const isLife = (message: HostMessage): message is LifeMessage =>
  message.type === "life" && ["foreground", "background", "closing"].includes(String(message.state));
const isStoreJob = (job: JobRecord, protocol: AppHostProtocol): boolean => protocol.storeJobs.includes(job.kind);
const finished = (host: AppHostModel): boolean => ["closing", "stopped", "fallback"].includes(host.phase);
const closing = (host: AppHostModel): boolean =>
  [host.active, ...host.queue].some((item) => item && !("queueType" in item) && item.type === "life" && item.state === "closing");
const callEntry = (call: CallMessage | { change: "link"; value: string }, id: string, tries = 0): InboxEntry => ({
  id, value: { [call.change]: call.value }, ...(tries > 0 ? { tries } : {}),
});
function keepCallOnArrival(
  host: AppHostModel,
  message: CallMessage | { change: "link"; value: string },
  id: string,
  effects: Effect[],
): void {
  const entry = callEntry(message, id);
  effects.push({ type: "inbox", action: "append", entry });
  host.inbox.push(clone(entry));
}
const containsNode = (tree: unknown, id: string): boolean => {
  if (!isObject(tree)) return false;
  return tree.id === id || (Array.isArray(tree.children) && tree.children.some((child) => containsNode(child, id)));
};
function enqueueAnswer(host: AppHostModel, item: RunningJob, result: HostAnswer, now: Timestamp, protocol: AppHostProtocol): void {
  item.status = "waiting";
  host.queue.push({ v: protocol.version, now, type: "answer", id: item.job.id, result });
}

function jobFor(host: AppHostModel, id: string, generation: number): RunningJob | undefined {
  return host.jobs.find((item) => item.job.id === id && item.generation === generation);
}

function clearDepartedErrands(host: AppHostModel, effects: Effect[]): void {
  if (host.lock !== "held") return;
  for (const departed of host.leaving.filter((item) => item.saves.length === 0)) {
    const entry = host.inbox.find((item) => item.id === departed.entry);
    if (entry) effects.push({ type: "inbox", action: "delete", entry });
    host.inbox = host.inbox.filter((item) => item.id !== departed.entry);
  }
  host.leaving = host.leaving.filter((item) => item.saves.length !== 0);
}

function saveFinished(host: AppHostModel, job: RunningJob, landed: boolean, effects: Effect[]): void {
  const belongsTo = (item: AppHostModel["leaving"][number]) =>
    item.generation === job.generation && item.saves.includes(job.job.id);
  if (!landed) {
    host.leaving = host.leaving.filter((item) => !belongsTo(item));
    return;
  }
  for (const item of host.leaving) if (belongsTo(item)) item.saves = item.saves.filter((id) => id !== job.job.id);
  clearDepartedErrands(host, effects);
}

function persistGoodStart(host: AppHostModel, effects: Effect[]): void {
  if (host.lock !== "held" || host.loadedRevision === null || host.active?.type === "start") return;
  host.startedAt = null;
  if (host.unprovedStarts === 0) return;
  host.unprovedStarts = 0;
  if (host.platform === "phone") effects.push({ type: "persist-starts", count: 0 });
}

const takeoverIsDue = (host: AppHostModel, now: Timestamp): boolean => {
  if (host.takeoverAskedAt === null) return false;
  const waited = asBigInt(now) - asBigInt(host.takeoverAskedAt);
  // A clock that was set back can't say how long the other tab has waited.
  return waited >= TAKEOVER_LIMIT_MS || waited < 0n;
};

const minutePassed = (host: AppHostModel, now: Timestamp): boolean =>
  host.startedAt !== null && asBigInt(now) - asBigInt(host.startedAt) >= 60_000n;

function askLock(host: AppHostModel, effects: Effect[]): void {
  if (host.lock === "released") {
    host.lock = "waiting";
    effects.push({ type: "lock", action: "acquire" });
  }
}

function demandLockForWork(host: AppHostModel, effects: Effect[]): void {
  if (host.lock !== "released") return;
  if (!host.inForeground) host.backWork = true;
  askLock(host, effects);
}

function updateTries(entry: InboxEntry, amount: 1 | -1, effects: Effect[]): void {
  entry.tries = (entry.tries ?? 0) + amount;
  effects.push({ type: "inbox", action: "count", entry: clone(entry) });
}

function takeBackTries(host: AppHostModel, effects: Effect[]): void {
  if (host.lock !== "held") return;
  for (const entry of host.inbox) {
    if (host.counted.includes(entry.id) && !callIsBusy(host, entry.id)) updateTries(entry, -1, effects);
  }
}

/** A back that waits goes with its screen: done later, it could take a person somewhere they never asked to go. */
function forgetBacks(host: AppHostModel): void {
  host.queue = host.queue.filter((item) => "queueType" in item || item.type !== "device" || item.change !== "back");
}

const backIsTheBrains = (host: AppHostModel): boolean => host.canBack && !finished(host) && !host.inUsePage && !closing(host);

function settleBack(host: AppHostModel, effects: Effect[]): void {
  const to = backIsTheBrains(host) ? "brain" : "platform";
  if (to !== host.backTold) effects.push({ type: "back-goes-to", to });
  host.backTold = to;
}

function offerStoreInUse(host: AppHostModel, effects: Effect[]): void {
  forgetBacks(host);
  host.inUsePage = true;
  effects.push({ type: "fallback", reason: "store-in-use" }, { type: "offer-takeover" });
}

function releaseLock(host: AppHostModel, effects: Effect[]): void {
  forgetBacks(host);
  host.takeoverAskedAt = null;
  host.backWork = false;
  host.lockBusy = false;
  takeBackTries(host, effects);
  host.counted = host.counted.filter((id) => callIsBusy(host, id));
  if (host.lock !== "released") effects.push({ type: "lock", action: "release" });
  host.lock = "released";
  if (host.takeover !== null && !finished(host)) {
    host.takeover = "given";
    offerStoreInUse(host, effects);
    if (host.inForeground) askLock(host, effects);
  }
}

function forgetBrain(host: AppHostModel, effects: Effect[], protocol: AppHostProtocol, stopped = false): void {
  if (host.loadedRevision === null) return;
  forgetBacks(host);
  effects.push({ type: "drop-brain", generation: host.generation });
  if (host.active?.type === "event") effects.push({ type: "refuse-event", id: host.active.id, event: host.active.event });
  for (const job of host.jobs) {
    if (job.status === "running" && isStoreJob(job.job, protocol)) {
      job.status = "finishing";
    } else if (job.status === "running") {
      haltJob(host, job, effects, null, protocol);
    } else if (job.status !== "finishing") {
      job.status = "ended";
    }
  }
  host.queue = host.queue.filter((item) =>
    ("queueType" in item) || ["device", "life"].includes(item.type));

  if (!stopped) takeBackTries(host, effects);
  if (stopped) {
    if (host.activeCall && host.platform === "web") {
      const entry = callEntry(host.activeCall.message, host.activeCall.keepAs, 1);
      effects.push({ type: "inbox", action: "append", entry });
      host.inbox.push(clone(entry));
    }
    if (host.openedWith && host.active?.type === "start" && host.platform === "web") host.openedWith.tries++;
    if (host.lock === "held") {
      for (const entry of host.inbox) {
        if (host.given.includes(entry.id) && !host.counted.includes(entry.id)) updateTries(entry, 1, effects);
      }
    }
    host.backWork = false;
  } else if (host.activeCall) {
    host.queue.unshift(host.activeCall);
  }

  host.active = null;
  host.activeCall = null;
  host.keptInFlight = null;
  host.loadedRevision = null;
  host.canBack = false;
  host.startedAt = null;
  host.wakeAt = null;
  host.given = [];
  host.counted = [];
  host.leaving = host.leaving.filter((item) => !item.answered);
  host.lastWords = {};
}

function clearWaitingEvents(host: AppHostModel, effects: Effect[]): void {
  for (const item of host.queue) {
    if (isQueuedEvent(item)) {
      effects.push({ type: "refuse-event", id: item.message.id, event: item.message.event });
    }
  }
  host.queue = host.queue.filter((item) => !("queueType" in item && item.queueType === "event"));
}

function preserveWaitingCalls(host: AppHostModel, effects: Effect[]): void {
  if (host.platform === "web" && host.openedWith) {
    effects.push({ type: "inbox", action: "append", entry: callEntry({ change: "link", value: host.openedWith.link }, host.openedWith.keepAs, host.openedWith.tries) });
  }
  host.openedWith = null;
  if (host.platform === "web") {
    for (const item of host.queue) {
      if (isQueuedCall(item)) {
        effects.push({ type: "inbox", action: "append", entry: callEntry(item.message, item.keepAs) });
      }
    }
  }
  host.queue = host.queue.filter((item) => !("queueType" in item && item.queueType === "call"));
}

function holdInFlightCall(host: AppHostModel, effects: Effect[]): void {
  if (host.platform === "phone") {
    host.activeCall = null;
    return;
  }
  const id = host.activeCall?.keepAs ?? host.openedWith?.keepAs;
  if (!host.active || id === undefined) return;
  if (host.activeCall) effects.push({ type: "inbox", action: "append", entry: callEntry(host.activeCall.message, id) });
  host.activeCall = null;
  host.keptInFlight = id;
  host.given.push(id);
}

function dropToFallback(host: AppHostModel, reason: "version" | "brain-stopped" | "bad-starts", effects: Effect[], protocol: AppHostProtocol): void {
  if (reason === "version") host.keptInFlight = null;
  forgetBrain(host, effects, protocol);
  clearWaitingEvents(host, effects);
  preserveWaitingCalls(host, effects);
  host.queue = [];
  host.phase = "fallback";
  effects.push({ type: "fallback", reason });
  if (reason !== "brain-stopped") {
    host.unprovedStarts = 0;
    host.startedAt = null;
    if (host.platform === "phone") effects.push({ type: "persist-starts", count: 0 });
  }
}

function finishWithoutBrain(host: AppHostModel, effects: Effect[], protocol: AppHostProtocol): void {
  forgetBrain(host, effects, protocol);
  clearWaitingEvents(host, effects);
  preserveWaitingCalls(host, effects);
  host.queue = [];
  host.phase = "closing";
}

function onBrainFailure(host: AppHostModel, now: Timestamp, effects: Effect[], protocol: AppHostProtocol): void {
  if (finished(host) || host.loadedRevision === null) return;
  if (minutePassed(host, now)) persistGoodStart(host, effects);
  const isClosing = closing(host);
  forgetBrain(host, effects, protocol, true);
  if (!isClosing && host.unprovedStarts < 2 && host.platform === "web") {
    clearWaitingEvents(host, effects);
    return;
  }
  if (isClosing) finishWithoutBrain(host, effects, protocol);
  else dropToFallback(host, host.unprovedStarts >= 2 ? "bad-starts" : "brain-stopped", effects, protocol);
}

function loadStore(host: AppHostModel, store: { revision: number; unprovedStarts: number; inbox: InboxEntry[] }, effects: Effect[], protocol: AppHostProtocol): void {
  host.lock = "held";
  host.lockBusy = false;
  host.revision = store.revision;
  host.inbox = clone(store.inbox);
  if (host.platform === "phone") {
    host.queue = host.queue.filter((item) =>
      !isQueuedCall(item) || host.inbox.some((entry) => entry.id === item.keepAs && errandAvailable(entry)));
  }
  if (host.platform === "phone") host.unprovedStarts = store.unprovedStarts;
  if (host.loadedRevision !== null && host.loadedRevision !== store.revision) {
    const closingNow = closing(host);
    forgetBrain(host, effects, protocol);
    if (closingNow) finishWithoutBrain(host, effects, protocol);
  }
  clearDepartedErrands(host, effects);
  if (!finished(host) && host.loadedRevision === null && host.unprovedStarts >= 2) dropToFallback(host, "bad-starts", effects, protocol);
}

function errandAvailable(entry: InboxEntry): boolean {
  return (entry.tries ?? 0) < 2;
}

function nextErrand(host: AppHostModel): InboxEntry | undefined {
  if (host.loadedRevision === null || host.unprovedStarts > 1) return undefined;
  return host.inbox.find((entry) => !host.given.includes(entry.id) && errandAvailable(entry));
}

function isQueuedEvent(item: QueueItem): item is QueuedEvent {
  return "queueType" in item && item.queueType === "event";
}

function isQueuedCall(item: QueueItem): item is QueuedCall {
  return "queueType" in item && item.queueType === "call";
}

function eventIsStillValid(host: AppHostModel, item: QueuedEvent, protocol: AppHostProtocol): boolean {
  if (!host.tree) return false;
  const { v: _v, now: _now, type: _type, ...rest } = item.message;
  const value = rest.value;
  const isChange = rest.event === "change" && isObject(value) && typeof value.edit === "number";
  const key = isChange ? protocol.stringifyJson(value) : null;
  const present = containsNode(host.tree, item.message.id);
  if (!present && (!isChange || key === host.lastWords[item.message.id])) return false;
  const baseTree = present ? host.tree : item.drawn;
  const event = { ...rest, id: item.message.id, event: item.message.event };
  if (protocol.checkEvent(host.catalog, baseTree, event, item.drawn).length > 0) return false;
  if (isChange && key !== null) host.lastWords[item.message.id] = key;
  return true;
}

const phaseOfLock = (host: AppHostModel): AppHostModel["phase"] =>
  host.lock === "held" ? "running" : host.lock === "waiting" ? "waiting" : "background";

function settle(host: AppHostModel, now: Timestamp, effects: Effect[], protocol: AppHostProtocol): void {
  if (!finished(host)) host.phase = phaseOfLock(host);
  const activeJobs = host.jobs.filter((job) => job.status === "running" || job.status === "finishing" || job.platformPending);
  if (host.phase === "fallback") {
    if (!activeJobs.length) releaseLock(host, effects);
    return;
  }
  if (host.phase === "closing") {
    if (activeJobs.length) return;
    if (host.loadedRevision !== null) effects.push({ type: "drop-brain", generation: host.generation });
    persistGoodStart(host, effects);
    host.loadedRevision = null;
    host.phase = "stopped";
    releaseLock(host, effects);
    return;
  }

  if (host.lock === "held" && host.takeover === "given" && host.inForeground) host.takeover = null;
  if (host.lock === "held" && host.inUsePage) {
    host.inUsePage = false;
    if (host.tree) effects.push({ type: "draw", tree: clone(host.tree) });
  }
  if (host.lock !== "held" || host.active !== null) return;

  if (host.loadedRevision === null && (host.inForeground || host.backWork || host.queue.length > 0 || host.inbox.some(errandAvailable))) {
    if (host.nextStart === null || activeJobs.some((job) => job.status === "finishing" || job.platformPending)) return;
    const start = { ...clone(host.nextStart), now, link: host.openedWith?.link ?? null } as unknown as HostMessage & { capabilities: string[] };
    host.generation++;
    host.loadedRevision = host.revision;
    host.capabilities = start.capabilities;
    host.nextStart = null;
    host.startedAt = now;
    host.unprovedStarts++;
    if (host.platform === "phone") effects.push({ type: "persist-starts", count: host.unprovedStarts });
    if (!host.inForeground) host.backWork = true;
    if (!host.inForeground && !host.queue.some((item) => !isQueuedEvent(item) && !isQueuedCall(item) && item.type === "life")) {
      host.queue.unshift({ v: protocol.version, now, type: "life", state: "background" });
    }
    host.queue.unshift(start);
  }

  while (true) {
    if (!host.queue.length) {
      const errand = nextErrand(host);
      if (errand) {
        host.given.push(errand.id);
        if (host.platform === "phone") {
          host.counted.push(errand.id);
          updateTries(errand, 1, effects);
        }
        host.queue.push({ v: protocol.version, now, type: "errand", id: errand.id, value: errand.value });
      } else {
        if ((host.inForeground && host.takeover !== "asked") || activeJobs.some((job) => job.holdsLock || job.status === "finishing")) return;
        persistGoodStart(host, effects);
        if (nextErrand(host)) continue;
        releaseLock(host, effects);
        host.phase = phaseOfLock(host);
        return;
      }
    }
    const next = host.queue.shift()!;
    if (isQueuedEvent(next)) {
      if (!eventIsStillValid(host, next, protocol)) {
        effects.push({ type: "refuse-event", id: next.message.id, event: next.message.event });
        continue;
      }
      host.active = next.message;
    } else if (isQueuedCall(next)) {
      host.active = next.message;
      host.activeCall = next;
    } else {
      host.active = next;
      if (next.type === "answer" && typeof next.id === "string") {
        const job = jobFor(host, next.id, host.generation);
        if (job) job.status = "delivered";
      }
    }
    const active = host.active!;
    const call = host.activeCall?.keepAs ?? (active.type === "start" ? host.openedWith?.keepAs : undefined);
    if (host.platform === "phone" && call !== undefined) {
      const entry = host.inbox.find((item) => item.id === call);
      if (entry) {
        host.keptInFlight = call;
        host.given.push(call);
        host.counted.push(call);
        updateTries(entry, 1, effects);
      }
    }
    if (!host.inForeground && ["wake", "errand"].includes(active.type)) host.backWork = true;
    if (!host.inForeground && host.activeCall) host.backWork = true;
    host.activeMilliseconds = 0;
    effects.push({ type: "send", message: active, generation: host.generation });
    return;
  }
}

function haltJob(host: AppHostModel, item: RunningJob, effects: Effect[], answerAt: Timestamp | null, protocol: AppHostProtocol): void {
  if (item.status === "ended" || item.status === "delivered") return;
  if (item.status === "waiting" && item.committedRevision !== undefined && item.generation === host.generation && host.loadedRevision !== null) {
    host.loadedRevision = -1;
  }
  if (item.status === "running" || item.status === "finishing") effects.push({ type: "cancel-job", id: item.job.id, generation: item.generation });
  if (item.generation === host.generation) {
    host.queue = host.queue.filter((part) =>
      isQueuedEvent(part) || isQueuedCall(part) || part.type !== "answer" || part.id !== item.job.id);
  }
  const shouldAnswer = answerAt !== null && item.status !== "finishing";
  item.status = "ended";
  saveFinished(host, item, false, effects);
  if (shouldAnswer) enqueueAnswer(host, item, { ok: false, error: "cancelled" }, answerAt, protocol);
}

function takeReply(host: AppHostModel, raw: unknown, now: Timestamp, effects: Effect[], protocol: AppHostProtocol): void {
  const current = host.active;
  if (!current) {
    effects.push({ type: "report", reason: "a reply with no message in flight" });
    return;
  }
  if (!isObject(raw) || raw.v !== protocol.version || Object.hasOwn(raw, "unsupportedVersion")) {
    if (current.type === "start" && isObject(raw) && Object.hasOwn(raw, "v")) dropToFallback(host, "version", effects, protocol);
    else effects.push({ type: "report", reason: "not a reply" });
    return;
  }
  host.active = null;
  host.activeCall = null;
  if (current.type === "start") host.openedWith = null;
  const savedCalls = host.keptInFlight === null ? [] : [host.keptInFlight];
  host.keptInFlight = null;
  if (current.type === "answer" && typeof current.id === "string") {
    const item = jobFor(host, current.id, host.generation);
    if (item) item.status = "ended";
  }
  const isClosingReply = current.type === "life" && current.state === "closing";
  if (isClosingReply) host.phase = "closing";

  const clean: AnyObject = { v: protocol.version };
  const jobs: JobRecord[] = [];
  let omittedJob = false;
  const validate = (part: AnyObject) => {
    const faults = protocol.checkReplyPart({ v: protocol.version, ...part });
    if (faults.length) effects.push({ type: "report", reason: faults.join("; ") });
    return faults.length === 0;
  };
  if (isObject(raw)) {
    for (const [key, value] of Object.entries(raw)) {
      if (key === "v") continue;
      if (key !== "jobs" || !Array.isArray(value)) {
        if (validate({ [key]: value })) clean[key] = value;
        else if (key === "jobs") omittedJob = true;
        continue;
      }
      for (const candidate of value) {
        const id = isObject(candidate) && typeof candidate.id === "string" && candidate.id.trim() ? candidate.id : null;
        if (id && (jobFor(host, id, host.generation) || jobs.some((job) => job.id === id))) {
          effects.push({ type: "report", reason: `job ${id} has had its answer promised already` });
          omittedJob = true;
          continue;
        }
        if (validate({ jobs: [candidate] }) && isObject(candidate) && typeof candidate.id === "string" && typeof candidate.kind === "string") {
          jobs.push(candidate as JobRecord);
          continue;
        }
        omittedJob = true;
        if (id !== null) {
          const placeholder: RunningJob = {
            job: { id, kind: "", input: null }, generation: host.generation, status: "ended", holdsLock: false,
          };
          host.jobs.push(placeholder);
          enqueueAnswer(host, placeholder, { ok: false, error: "refused" }, now, protocol);
        }
      }
    }
  }
  clean.jobs = jobs;
  const reply = clean as ReplyValue;
  host.wakeAt = isClosingReply ? null : (reply.wakeAt ?? null);
  host.queue = host.queue.filter((part) =>
    isQueuedEvent(part) || isQueuedCall(part) || part.type !== "wake");

  const treeFaults = protocol.checkReplyTree(host.catalog, reply);
  if (treeFaults.length) {
    effects.push({ type: "report", reason: treeFaults.map((fault) => `${fault.path}: ${fault.message}`).join("; ") });
  } else {
    if (reply.canBack !== undefined) host.canBack = reply.canBack;
    if (reply.tree) {
      const prior = host.tree;
      host.lastWords = Object.fromEntries(Object.entries(host.lastWords)
        .filter(([id]) => !containsNode(reply.tree, id) || (prior !== null && containsNode(prior, id))));
      host.tree = clone(reply.tree);
      if (!host.inUsePage) effects.push({ type: "draw", tree: clone(reply.tree) });
    }
    if (reply.focus !== undefined) {
      if (host.tree && containsNode(host.tree, reply.focus)) effects.push({ type: "focus", id: reply.focus });
      else effects.push({ type: "report", reason: `focus ${reply.focus} is not on the screen` });
    }
    if (reply.say !== undefined) effects.push({ type: "say", words: reply.say });
  }

  for (const job of jobs) {
    const item: RunningJob = {
      job: clone(job), generation: host.generation, status: "ended",
      holdsLock: isStoreJob(job, protocol) || host.backWork,
    };
    host.jobs.push(item);
    const kind = typeof job.kind === "string" ? job.kind : "";
    const knownKind = protocol.jobKinds.includes(kind);
    const refusal: string | null =
      (!knownKind && !(kind.startsWith("App.") && host.capabilities.includes(kind))) ? "unsupported"
      : isStoreJob(job, protocol) && host.lock !== "held" ? "locked"
      : isClosingReply && job.finish !== true && !isStoreJob(job, protocol) ? "cancelled"
      : null;
    if (refusal) {
      enqueueAnswer(host, item, { ok: false, error: refusal }, now, protocol);
    } else {
      item.status = "running";
      effects.push({ type: "start-job", job: clone(job), generation: host.generation });
    }
  }
  for (const id of reply.cancel ?? []) {
    const item = jobFor(host, id, host.generation);
    if (item) haltJob(host, item, effects, now, protocol);
  }

  const saves = host.jobs.filter((item) =>
    item.generation === host.generation && isStoreJob(item.job, protocol) && item.status === "running").map((item) => item.job.id);
  const failedEarlier = omittedJob || host.queue.some((part) =>
    !isQueuedEvent(part) && !isQueuedCall(part) && part.type === "answer" &&
    isObject(part.result) && part.result.ok === false && host.jobs.some((item) =>
      item.job.id === part.id && item.generation === host.generation && isStoreJob(item.job, protocol)));
  for (const id of [...savedCalls, ...(reply.errandsDone ?? [])]) {
    const known = savedCalls.includes(id) || host.inbox.some((entry) => entry.id === id);
    if (!known || !host.given.includes(id)) {
      effects.push({ type: "report", reason: `no errand ${id} was given` });
    } else if (!failedEarlier) {
      host.leaving = host.leaving.filter((item) => item.entry !== id);
      host.leaving.push({ entry: id, saves: [...saves], generation: host.generation, answered: savedCalls.includes(id) });
    }
  }
  clearDepartedErrands(host, effects);

  if (isClosingReply) {
    for (const item of host.jobs) {
      if (item.status === "running" && item.job.finish !== true && !isStoreJob(item.job, protocol)) haltJob(host, item, effects, null, protocol);
    }
    clearWaitingEvents(host, effects);
    preserveWaitingCalls(host, effects);
    host.queue = [];
  }
}

/** Stops what holds the lock and lets go at once. */
function stopAndLetGo(host: AppHostModel, now: Timestamp, effects: Effect[], protocol: AppHostProtocol): void {
  for (const item of host.jobs) {
    if ((item.status === "running" && (item.holdsLock || finished(host))) || item.status === "finishing") {
      haltJob(host, item, effects, now, protocol);
    }
  }
  if (closing(host)) finishWithoutBrain(host, effects, protocol);
  if (finished(host)) return;
  holdInFlightCall(host, effects);
  preserveWaitingCalls(host, effects);
  persistGoodStart(host, effects);
  releaseLock(host, effects);
}

function inboxEntryProblems(value: unknown, protocol: AppHostProtocol, path: string): string[] {
  if (!isPlainObject(value)) return [`${path}: expected an inbox entry object`];
  const problems: string[] = [];
  for (const key of Object.keys(value)) {
    if (!["id", "value", "tries"].includes(key)) problems.push(`${path}.${key}: unexpected field`);
  }
  if (typeof value.id !== "string" || value.id.trim() === "") problems.push(`${path}.id: expected a non-empty string`);
  if (!Object.hasOwn(value, "value")) problems.push(`${path}.value: required`);
  else {
    try {
      if (typeof protocol.stringifyJson(value.value) !== "string") problems.push(`${path}.value: expected JSON`);
    } catch {
      problems.push(`${path}.value: expected JSON`);
    }
  }
  if (Object.hasOwn(value, "tries") && (!Number.isSafeInteger(value.tries) || (value.tries as number) < 0)) {
    problems.push(`${path}.tries: expected a non-negative safe integer`);
  }
  return problems;
}

function storeProblems(value: unknown, protocol: AppHostProtocol): string[] {
  if (!isPlainObject(value)) return ["store: expected an object"];
  const problems: string[] = [];
  if (!Number.isSafeInteger(value.revision) || (value.revision as number) < 0) {
    problems.push("store.revision: expected a non-negative safe integer");
  }
  if (!Number.isSafeInteger(value.unprovedStarts) || (value.unprovedStarts as number) < 0) {
    problems.push("store.unprovedStarts: expected a non-negative safe integer");
  }
  if (!Array.isArray(value.inbox)) problems.push("store.inbox: expected an array");
  else {
    const ids = new Set<string>();
    value.inbox.forEach((entry, index) => {
      problems.push(...inboxEntryProblems(entry, protocol, `store.inbox[${index}]`));
      if (isPlainObject(entry) && typeof entry.id === "string" && entry.id.trim() !== "") {
        if (ids.has(entry.id)) problems.push(`store.inbox[${index}].id: duplicate inbox id`);
        ids.add(entry.id);
      }
    });
  }
  for (const key of Object.keys(value)) {
    if (!["revision", "unprovedStarts", "inbox"].includes(key)) problems.push(`store.${key}: unexpected field`);
  }
  return problems;
}

function inputProblems(input: AppHostInput, protocol: AppHostProtocol): string[] {
  if (!isPlainObject(input)) return ["input: expected an object"];
  if (!["open", "lock-busy", "lock-acquired", "message", "back", "event", "reply", "job-result", "job-timeout",
    "job-started", "job-settled", "job-committed",
    "inbox-arrived", "brain-fault", "takeover-asked", "carry-on", "time-up", "clock"].includes(input.type)) {
    return ["input.type: unsupported host input"];
  }
  if ((input.type === "message" || input.type === "event") && !isPlainObject(input.message)) {
    return [`${input.type}: expected a message object`];
  }
  const messageInput = input.type === "message" || input.type === "event";
  const message = messageInput ? input.message : undefined;
  const now = messageInput ? (isPlainObject(message) ? message.now : undefined) : input.now;
  if (!isTimestamp(now)) return ["input.now: expected an exactly represented signed timestamp"];
  if (input.type === "job-committed" && (!Number.isSafeInteger(input.revision) || input.revision < 1)) {
    return ["job-committed.revision: expected a positive safe integer"];
  }
  if (input.type === "clock" && (!Number.isSafeInteger(input.ran) || input.ran < 0)) {
    return ["input.ran: expected a non-negative safe integer"];
  }
  if (input.type === "open") {
    if ((input.platform !== "web" && input.platform !== "phone") || (input.lock !== "acquired" && input.lock !== "busy")) {
      return ["open: invalid platform or lock state"];
    }
    if (input.lock === "acquired") {
      const storeFaults = storeProblems(input.store, protocol);
      if (storeFaults.length) return storeFaults;
    } else if (input.errand !== undefined) {
      const errandFaults = inboxEntryProblems(input.errand, protocol, "errand");
      if (errandFaults.length) return errandFaults;
    }
    const startProblems = protocol.checkMessage(input.start);
    if (input.start.link !== null) {
      if (input.lock === "acquired" && !isKeepAs(input.keepAs)) {
        startProblems.push("open.keepAs: a link needs a non-empty string id for the inbox");
      } else if (input.lock === "busy" && !input.errand) {
        startProblems.push("open.errand: a link needs an inbox entry");
      }
    }
    return startProblems;
  }
  if (input.type === "lock-acquired") {
    const storeFaults = storeProblems(input.store, protocol);
    return [...storeFaults, ...protocol.checkMessage(input.start)];
  }
  if (input.type === "brain-fault" || input.type === "clock") return protocol.checkMessage(input.start);
  if (input.type === "message") {
    if (!isPlainObject(input.message) || (input.message.type !== "life" && input.message.type !== "device")) {
      return ["message.type: only external life and device messages are accepted"];
    }
    if (input.message.type === "device" && input.message.change === "back") return ["message: back is an input of its own"];
    const problems = protocol.checkMessage(input.message);
    if (isCall(input.message) && !isKeepAs(input.keepAs)) {
      problems.push("keepAs: a link or a push needs a non-empty string id for the inbox");
    }
    return problems;
  }
  if (input.type === "event") {
    if (!isPlainObject(input.message) || input.message.type !== "event") return ["event.message: expected an event message"];
    return protocol.checkMessage(input.message);
  }
  if (input.type === "inbox-arrived") return inboxEntryProblems(input.entry, protocol, "entry");
  return [];
}

/**
 * Applies one observed input and returns the next state and the effects for the caller to perform.
 *
 * Use a platform host instead when inputs or effects must be connected to real resources.
 *
 * @group App setup
 *
 * @example
 * const { host, effects } = stepAppHostModel(previous, input, protocol);
 */
export function stepAppHostModel(before: AppHostModel, input: AppHostInput, protocol: AppHostProtocol): { host: AppHostModel; effects: Effect[] } {
  let original: AppHostModel;
  try {
    original = clone(before);
  } catch {
    return { host: before, effects: [{ type: "report", reason: "invalid host state" }] };
  }
  const host = clone(original);
  try {
    const effects: Effect[] = [];
    const invalid = inputProblems(input, protocol);
    if (invalid.length) return { host: original, effects: [{ type: "report", reason: invalid.join("; ") }] };
    const now = input.type === "message" || input.type === "event" ? input.message.now! : input.now;
    if ("start" in input) host.nextStart = clone(input.start);

    switch (input.type) {
    case "open":
      host.platform = input.platform;
      host.inForeground = !input.inBack;
      host.backWork = !host.inForeground;
      if (input.lock === "busy") {
        host.lock = "waiting";
        effects.push({ type: "lock", action: "wait" });
        if (input.errand) effects.push({ type: "inbox", action: "append", entry: clone(input.errand) });
        host.lockBusy = true;
        offerStoreInUse(host, effects);
      } else {
        effects.push({ type: "lock", action: "acquire" });
        if (input.start.link !== null && input.keepAs) host.openedWith = { link: input.start.link, keepAs: input.keepAs, tries: 0 };
        if (input.start.link !== null && input.keepAs && input.platform === "phone") {
          keepCallOnArrival(host, { change: "link", value: input.start.link }, input.keepAs, effects);
          loadStore(host, { ...input.store, inbox: [...input.store.inbox, ...host.inbox] }, effects, protocol);
        } else {
          loadStore(host, input.store, effects, protocol);
        }
      }
      break;

    case "lock-busy":
      if (!finished(host) && host.lock === "waiting") {
        host.lockBusy = true;
        if (host.inForeground && !host.inUsePage) offerStoreInUse(host, effects);
      }
      break;

    case "lock-acquired":
      if (host.lock === "held") effects.push({ type: "report", reason: "it has the lock already" });
      else if (host.lock === "released") effects.push({ type: "lock", action: "release" });
      else loadStore(host, input.store, effects, protocol);
      break;

    case "message": {
      const message = input.message;
      if (isLife(message)) host.inForeground = message.state === "foreground";
      if (isCall(message) && host.platform === "phone") keepCallOnArrival(host, message, input.keepAs!, effects);
      if (isCall(message)) {
        const keepAs = input.keepAs;
        if (!keepAs) break;
        if (finished(host) || (closing(host) && host.lock !== "held")) {
          if (host.platform === "web") effects.push({ type: "inbox", action: "append", entry: callEntry(message, keepAs) });
          break;
        }
        host.queue.push({ queueType: "call", message: clone(message), keepAs });
        demandLockForWork(host, effects);
        break;
      }
      if (finished(host)) break;
      host.queue.push(clone(message));
      if (!isLife(message)) break;
      if (host.inForeground) host.backWork = false;
      if (message.state === "closing" && host.lock !== "held") preserveWaitingCalls(host, effects);
      if (message.state === "closing" && host.loadedRevision === null) finishWithoutBrain(host, effects, protocol);
      else if (message.state !== "background") askLock(host, effects);
      if (host.inForeground && host.lockBusy && !host.inUsePage) offerStoreInUse(host, effects);
      break;
    }

    case "back":
      if (backIsTheBrains(host)) host.queue.push({ v: protocol.version, now, type: "device", change: "back" });
      else effects.push({ type: "platform-back" });
      break;

    case "event":
      if (finished(host)) effects.push({ type: "refuse-event", id: input.message.id, event: input.message.event });
      else host.queue.push({ queueType: "event", message: clone(input.message), drawn: clone(input.drawn) });
      break;

    case "reply":
      if (input.generation === host.generation && host.loadedRevision !== null) takeReply(host, input.reply, now, effects, protocol);
      break;

    case "job-started": {
      const item = jobFor(host, input.id, input.generation);
      if (item && item.status === "running" && item.platformPending === undefined && isStoreJob(item.job, protocol)) item.platformPending = true;
      break;
    }

    case "job-settled": {
      const item = jobFor(host, input.id, input.generation);
      if (item?.platformPending) item.platformPending = false;
      break;
    }

    case "job-committed": {
      const item = jobFor(host, input.id, input.generation);
      if (!item || !item.platformPending || !isStoreJob(item.job, protocol) || item.committedRevision !== undefined) break;
      item.committedRevision = input.revision;
      host.revision = Math.max(host.revision, input.revision);
      break;
    }

    case "job-result":
    case "job-timeout": {
      const item = jobFor(host, input.id, input.generation);
      if (!item || !["running", "finishing"].includes(item.status)) break;
      let result: HostAnswer = { ok: false, error: "timed-out" };
      if (input.type === "job-timeout") {
        effects.push({ type: "cancel-job", id: item.job.id, generation: item.generation });
      } else {
        const faults = protocol.checkMessage({ v: protocol.version, now, type: "answer", id: item.job.id, result: input.answer }, item.job);
        if (faults.length) effects.push({ type: "report", reason: faults.join("; ") });
        result = faults.length ? { ok: false, error: "refused" } : clone(input.answer);
      }
      const notifyBrain = item.status !== "finishing";
      item.status = "ended";
      if (isStoreJob(item.job, protocol)) {
        if (result.ok) {
          if (item.committedRevision === undefined && item.platformPending === undefined) {
            host.revision++;
            if (item.generation === host.generation && host.loadedRevision !== null) host.loadedRevision = host.revision;
          } else if (item.committedRevision !== undefined && item.generation === host.generation && host.loadedRevision === item.committedRevision - 1) {
            host.loadedRevision = item.committedRevision;
          }
        }
        saveFinished(host, item, result.ok, effects);
      }
      if (notifyBrain) enqueueAnswer(host, item, result, now, protocol);
      break;
    }

    case "inbox-arrived":
      if (!finished(host) && !host.inbox.some((item) => item.id === input.entry.id)) host.inbox.push(clone(input.entry));
      if (!finished(host)) demandLockForWork(host, effects);
      break;

    case "brain-fault":
      if (input.generation === host.generation) onBrainFailure(host, now, effects, protocol);
      break;

    case "takeover-asked":
      // Locks are given in order, so a tab already waiting goes behind the one where somebody tapped.
      if (host.lock === "waiting") effects.push({ type: "lock", action: "release" }, { type: "lock", action: "acquire" });
      if (host.lock !== "held" || host.takeoverAskedAt !== null) break;
      host.takeoverAskedAt = now;
      if (finished(host)) break;
      host.takeover = "asked";
      host.inForeground = false;
      host.queue.push({ v: protocol.version, now, type: "life", state: "background" });
      break;

    case "carry-on":
      if (!finished(host) && host.lock !== "held") {
        if (!host.inForeground) host.queue.push({ v: protocol.version, now, type: "life", state: "foreground" });
        host.inForeground = true;
        host.backWork = false;
        askLock(host, effects);
        effects.push({ type: "ask-takeover" });
      }
      break;

    case "time-up":
      if (!host.inForeground && host.lock !== "released") stopAndLetGo(host, now, effects, protocol);
      break;

    case "clock":
      if (host.active) host.activeMilliseconds += input.ran;
      if (takeoverIsDue(host, now)) {
        stopAndLetGo(host, now, effects, protocol);
        break;
      }
      if (host.active && host.activeMilliseconds >= 10_000) {
        onBrainFailure(host, now, effects, protocol);
        break;
      }
      if (minutePassed(host, now)) persistGoodStart(host, effects);
      if (host.wakeAt !== null && asBigInt(now) >= asBigInt(host.wakeAt)) {
        host.wakeAt = null;
        host.queue.push({ v: protocol.version, now, type: "wake" });
        demandLockForWork(host, effects);
      }
      break;
    }

    settle(host, now, effects, protocol);
    settleBack(host, effects);
    return { host, effects };
  } catch {
    return { host: original, effects: [{ type: "report", reason: "invalid input or protocol data" }] };
  }
}

