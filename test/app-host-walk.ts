import type { Message } from "@/registry/ouro/lib/ouro/app-host-core";
import type { ReferenceHost, ReferenceInput } from "./fixtures/a2ui/app-host-reference";

type Start = Extract<Message, { type: "start" }>;

const button = (id: string) => ({ id, component: "Screen.Button", props: { label: id }, children: [] });
const note = (edit: string) => ({ id: "words", component: "App.Note", props: { label: "Note", text: "", edit }, children: [] });
const screen = (...children: unknown[]) => ({ id: "root", component: "Stack", props: {}, children });
const TREES = [screen(button("add")), screen(button("add"), note("0")), screen(note("1")), screen()];
const BAD_TREE = screen({ id: "odd", component: "App.Missing", props: {}, children: [] });
const START_MS = 1_000;

/** The same numbers for the same seed, so a walk that fails can be run again. */
function numbers(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/**
 * What a host might meet, one input at a time, picked from the seed and from where the host is now: a reply when a message is
 * in flight, a result for a job that runs, and at times one that comes late, twice or broken.
 */
export function createWalk(seed: number): (host: ReferenceHost) => ReferenceInput {
  const next = numbers(seed);
  const chance = (share: number) => next() < share;
  const whole = (below: number) => Math.floor(next() * below);
  const pick = <T,>(items: readonly T[]): T => items[whole(items.length)]!;
  // Past 2^53 only a bigint is exact.
  const base = seed % 5 === 0 ? 1n << 60n : null;
  let elapsed = START_MS;
  let made = 0;
  const now = () => (base === null ? elapsed : base + BigInt(elapsed));
  const later = (ms: number) => (base === null ? elapsed + ms : base + BigInt(elapsed + ms));
  const fresh = (kind: string) => `${kind}-${++made}`;
  const start = (link: string | null = null): Start => ({
    v: 3, now: now(), type: "start", capabilities: pick([[], ["App.refresh"]]), link, seed: new Uint8Array(32).fill(made % 251),
    device: {
      timeZone: { name: "UTC", from: -8_640_000_000_000_000, until: 8_640_000_000_000_000, offsetSeconds: 0, transitions: [] }, firstDayOfWeek: 1,
      language: "en", network: "online", textSize: 1, reducedMotion: false, foldedShut: false,
    },
  });
  const entry = () => ({ id: chance(0.3) ? pick(["mail", "feed"]) : fresh("entry"), value: { sync: whole(3) }, ...(chance(0.4) ? { tries: whole(4) } : {}) });
  const store = (host: ReferenceHost) => {
    const inbox = chance(0.7) ? structuredClone(host.inbox) : [];
    for (let left = pick([0, 0, 1, 2]); left > 0; left--) {
      const item = entry();
      if (!inbox.some((other) => other.id === item.id)) inbox.push(item);
    }
    return { revision: chance(0.6) ? host.revision : host.revision + whole(3), unprovedStarts: chance(0.6) ? host.unprovedStarts : whole(4), inbox };
  };
  const job = () => {
    const id = chance(0.4) ? pick(["a", "b", "c"]) : fresh("job");
    const finish = chance(0.2) ? { finish: true } : {};
    return pick<() => unknown>([
      () => ({ id, kind: "file-write", input: { path: "/log", bytes: new Uint8Array([made % 251]) } }),
      () => ({ id, kind: "file-write", input: { path: "/log", bytes: new Uint8Array([made % 251]) } }),
      () => ({ id, kind: "setting-write", input: { key: "sound", value: false } }),
      () => ({ id, kind: "setting-delete", input: { key: "sound" } }),
      () => ({ id, kind: "file-list", input: { folder: "logs" }, ...finish }),
      () => ({ id, kind: "share", input: { text: "Soup" }, ...finish }),
      () => ({ id, kind: "compose", input: { text: "Soup", to: "+15550100" }, ...finish }),
      () => ({ id, kind: "file-read", input: { path: "/log" }, ...finish }),
      () => ({ id, kind: "request", input: { url: "https://example.com/news", method: "GET", headers: {}, retryable: false }, ...finish }),
      () => ({ id, kind: "action", input: { name: "share", input: {} }, ...finish }),
      () => ({ id, kind: pick(["App.refresh", "App.unlisted", "future.kind"]), input: {}, ...finish }),
      () => pick<unknown>([{ id, kind: "file-write", input: {} }, { id: " ", kind: "request" }, { kind: "random" }, null, "save"]),
    ])();
  };
  const reply = (host: ReferenceHost): unknown => {
    if (chance(0.04)) return pick<unknown>([null, "words", [], {}, { v: 1 }, { v: 3, unsupportedVersion: true }, { v: 2, jobs: [] }]);
    const parts: Record<string, unknown> = { v: 3 };
    if (chance(0.3)) parts.canBack = chance(0.7);
    if (chance(0.4)) parts.tree = chance(0.1) ? BAD_TREE : pick(TREES);
    if (chance(0.15)) parts.focus = pick(["add", "words", "gone"]);
    if (chance(0.15)) parts.say = "Saved";
    if (chance(0.3)) parts.wakeAt = later(pick([-5, 5, 500, 5_000]));
    if (chance(0.5)) parts.jobs = Array.from({ length: 1 + whole(3) }, job);
    if (chance(0.15)) parts.cancel = [pick([...host.jobs.map((item) => item.job.id), "nobody"])];
    if (chance(0.4)) parts.errandsDone = [pick([...host.given, ...host.inbox.map((item) => item.id), "nothing"])];
    if (chance(0.05)) parts[pick(["canBack", "say", "wakeAt", "jobs", "cancel", "errandsDone", "extra"])] = pick<unknown>([7.5, "no", {}]);
    return parts;
  };
  const answer = (host: ReferenceHost) => {
    const running = host.jobs.filter((item) => item.state === "running" || item.state === "finishing");
    const item = pick(running.length && chance(0.9) ? running : host.jobs);
    const at = { id: item.job.id, generation: item.generation, now: now() };
    if (chance(0.15)) return { type: "job-timeout" as const, ...at };
    const good = item.job.kind === "request" ? { status: 200, headers: {}, body: new Uint8Array() }
      : item.job.kind === "file-read" ? new Uint8Array([1]) : item.job.kind === "file-list" ? ["may.json"]
      : ["share", "compose"].includes(item.job.kind) ? "unknown" : item.job.kind === "action" ? "done" : null;
    const result = chance(0.7) ? { ok: true as const, value: good }
      : { ok: false as const, error: pick(["cancelled", "locked", "failed", "refused", "damaged"]) };
    return { type: "job-result" as const, ...at, answer: result as Extract<ReferenceInput, { type: "job-result" }>["answer"] };
  };
  const event = (host: ReferenceHost): ReferenceInput => {
    const drawn = (host.tree && chance(0.8) ? host.tree : pick(TREES)) as Extract<ReferenceInput, { type: "event" }>["drawn"];
    const words = { value: { text: pick(["milk", "eggs"]), edit: whole(2) } };
    const message = { v: 3 as const, now: now(), type: "event" as const, ...pick([
      { id: "add", event: "press" }, { id: "words", event: "change", ...words }, { id: "words", event: "change", ...words },
      { id: "words", event: "submit", ...words }, { id: "gone", event: "press" },
    ]) };
    return { type: "event", message, drawn };
  };
  const call = (): ReferenceInput => {
    const message = { v: 3 as const, now: now(), type: "device" as const, ...pick([{ change: "link" as const, value: "app:recipe" }, { change: "push" as const, value: { news: 1 } }]) };
    return { type: "message", message, keepAs: fresh("call") };
  };
  const life = (state: "foreground" | "background" | "closing"): ReferenceInput => ({ type: "message", message: { v: 3, now: now(), type: "life", state } });

  return (host) => {
    elapsed += pick([0, 1, 1, 5, 40, 900, 2_000]);
    if (chance(0.01)) elapsed = Math.max(0, elapsed - 3_000);
    if (host.phase === "new") {
      const link = chance(0.3) ? "app:recipe" : null;
      const at = { type: "open" as const, platform: pick(["web", "web", "phone"] as const), now: now(), start: start(link), ...(chance(0.3) ? { inBack: true } : {}) };
      return chance(0.75)
        ? { ...at, lock: "acquired", store: store(host), ...(link ? { keepAs: fresh("call") } : {}) }
        : { ...at, lock: "busy", ...(link || chance(0.2) ? { errand: entry() } : {}) };
    }
    if (host.active && chance(0.5)) return { type: "reply", generation: chance(0.97) ? host.generation : host.generation - 1, now: now(), reply: reply(host) };
    if (host.lock === "waiting" && chance(0.3)) return { type: "lock-acquired", now: now(), store: store(host), start: start() };
    if (host.jobs.length && chance(0.3)) return answer(host);
    return pick<() => ReferenceInput>([
      () => event(host), () => event(host), () => event(host),
      () => ({ type: "back", now: now() }), () => ({ type: "back", now: now() }),
      () => ({ type: "message", message: { v: 3, now: now(), type: "device", change: "network", value: pick(["online", "offline"]) } }),
      call, call,
      () => life("foreground"), () => life("foreground"), () => life("background"), () => life("background"),
      () => (chance(0.3) ? life("closing") : life("background")),
      () => ({ type: "inbox-arrived", entry: entry(), now: now() }),
      () => ({ type: "takeover-asked", now: now() }),
      () => ({ type: "carry-on", now: now() }),
      () => ({ type: "time-up", now: now() }),
      () => ({ type: "lock-busy", now: now() }),
      () => ({ type: "lock-acquired", now: now(), store: store(host), start: start() }),
      () => ({ type: "brain-fault", generation: chance(0.8) ? host.generation : host.generation - 1, now: now(), start: start() }),
      () => ({ type: "reply", generation: host.generation, now: now(), reply: reply(host) }),
      ...Array.from({ length: 5 }, () => () => {
        const ran = pick([1, 100, 1_000, 5_000, 9_999, 10_000]);
        elapsed += chance(0.1) ? 60_000 : ran;
        return { type: "clock" as const, now: now(), ran, start: start() };
      }),
    ])();
  };
}
