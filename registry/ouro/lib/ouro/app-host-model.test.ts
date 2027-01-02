import { describe, expect, it } from "vitest";
import { screenCatalog, screenEventProblems } from "@/registry/ouro/lib/ouro/a2ui-core";
import {
  APP_HOST_VERSION,
  FRONT_JOBS,
  JOB_ERRORS_BY_KIND,
  STORE_JOBS,
  messageProblems,
  packAppHost,
  parseAppHostCases,
  parseAppHostJson,
  replyProblems,
  replyTreeProblems,
  stringifyAppHostCase,
  stringifyAppHostJson,
  unpackAppHostMessage,
  unpackAppHostReply,
  type Json,
  type Message,
} from "@/registry/ouro/lib/ouro/app-host-core";
import { createWalk } from "@/test/app-host-walk";
import casesText from "../../../../test/fixtures/a2ui/app-host.cases.json?raw";
import { createReferenceHost, stepReferenceHost, type ReferenceHost } from "../../../../test/fixtures/a2ui/app-host-reference";
import { newAppHostModel, stepAppHostModel, unansweredCalls, type AppHostModel, type AppHostProtocol } from "./app-host-model";

type Input = Parameters<typeof stepAppHostModel>[1];
type Example = {
  id: string;
  steps: { input: Input; expect: { effects: unknown; state?: Partial<AppHostModel> } }[];
};
type Packet = { why: string; to: "host" | "brain"; answers?: string; only?: "read" | "refused"; value: unknown; json: Json; bytes: string[] };
const cases = parseAppHostCases(casesText) as { version: string; parts: Record<string, unknown>; cases: Example[]; packets: Packet[] };
const protocol = {
  version: APP_HOST_VERSION,
  storeJobs: STORE_JOBS,
  frontJobs: FRONT_JOBS,
  jobKinds: Object.keys(JOB_ERRORS_BY_KIND),
  makeCatalog: screenCatalog,
  checkMessage: messageProblems,
  checkReplyPart: replyProblems,
  checkReplyTree: replyTreeProblems,
  checkEvent: screenEventProblems,
  stringifyJson: stringifyAppHostJson,
} as unknown as AppHostProtocol;

describe("app host core replay", () => {
  it("loads every core case and step", () => {
    expect(cases.version.split(".")[0]).toBe(String(APP_HOST_VERSION));
    expect(cases.cases.length).toBeGreaterThan(0);
    expect(cases.cases.every((item) => item.steps.length > 0)).toBe(true);
    expect(cases.packets.length).toBeGreaterThan(0);
    expect(new Set(cases.cases.map((item) => item.id)).size).toBe(cases.cases.length);
  });

  it.each(cases.cases)("$id", (example) => {
    let host = newAppHostModel(protocol, cases.parts);
    for (const [index, step] of example.steps.entries()) {
      const result = stepAppHostModel(host, step.input, protocol);
      const effects = result.effects.map(({ generation: _generation, ...effect }) =>
        effect.type === "report" ? { type: "report" } : effect);
      expect(result.effects.some((effect) => effect.type === "report" && effect.reason === "invalid input or protocol data"),
        `${example.id}[${index}] internal exception`).toBe(false);
      expect(stringifyAppHostCase(effects), `${example.id}[${index}] effects`)
        .toBe(stringifyAppHostCase(step.expect.effects));
      for (const [key, expected] of Object.entries(step.expect.state ?? {})) {
        expect(stringifyAppHostCase(result.host[key as keyof AppHostModel]), `${example.id}[${index}] state.${key}`)
          .toBe(stringifyAppHostCase(expected));
      }
      host = result.host;
    }
  });
});

/** A host's state in one set of words, whichever host it is. A job that has stopped counts by its id: this host lets go of its input. */
function plainState(host: AppHostModel | ReferenceHost): string {
  const queued = (item: object | null) => {
    const { queueType, ...rest } = item as { queueType?: string };
    return queueType === undefined ? item : { type: `queued-${queueType}`, ...rest };
  };
  const { catalog: _catalog, ...rest } = host;
  return stringifyAppHostCase({
    ...rest,
    queue: host.queue.map(queued),
    activeCall: host.activeCall && queued(host.activeCall),
    jobs: host.jobs.map((item) => {
      const state = "state" in item ? item.state.replace("answer-", "") : item.status;
      const { generation, holdsLock } = item;
      return { id: item.job.id, generation, holdsLock, state, job: ["running", "finishing"].includes(state) ? item.job : null };
    }),
  });
}

describe("app host beside core's reference host", () => {
  it.each(Array.from({ length: 100 }, (_, seed) => seed))("decides the same on walk %i", (seed) => {
    const walk = createWalk(seed);
    let expected: ReferenceHost = createReferenceHost(screenCatalog(cases.parts as Parameters<typeof screenCatalog>[0]));
    let host = newAppHostModel(protocol, cases.parts);
    for (let index = 0; index < 80; index++) {
      const input = walk(expected);
      const from = stepReferenceHost(expected, input);
      const result = stepAppHostModel(host, input as unknown as Input, protocol);
      const where = `walk ${seed}, step ${index}, ${stringifyAppHostCase(input)}`;
      const shown = (effects: { type: string }[]) => stringifyAppHostCase(effects.map((effect) => (effect.type === "report" ? { type: "report" } : effect)));
      expect(shown(result.effects), where).toBe(shown(from.effects));
      expect(plainState(result.host), where).toBe(plainState(from.host));
      expected = from.host;
      host = result.host;
    }
  });
});

describe("app host core packets", () => {
  it.each(cases.packets)("$why", ({ to, answers, only, value, json, bytes }) => {
    const list = bytes.map((text) => parseAppHostCases(JSON.stringify({ $bytes: text })) as Uint8Array);
    const packet = { json: stringifyAppHostJson(json), bytes: list };
    const read = to === "host" ? unpackAppHostReply(packet) : unpackAppHostMessage(packet, answers);
    expect(stringifyAppHostCase(read)).toBe(stringifyAppHostCase(value));
    if (only === undefined) {
      const packed = packAppHost(value as Message);
      expect(stringifyAppHostCase([parseAppHostJson(packed.json), packed.bytes])).toBe(stringifyAppHostCase([json, list]));
    }
    const wrong = to === "host"
      ? replyProblems(read)
      : messageProblems(read, answers === undefined ? undefined : { id: "a", kind: answers, input: {} });
    expect(wrong.length > 0, wrong.join("; ")).toBe(only === "refused");
  });
});

describe("app host model boundaries", () => {
  const firstInput = cases.cases[0]?.steps[0]?.input;
  if (firstInput?.type !== "open") throw new Error("The first core case must open the host");
  const start = firstInput.start;

  it("creates independent hosts with the requested catalog and empty initial state", () => {
    const parts = { custom: { name: "custom" } };
    const catalog = { parts };
    const localProtocol = { ...protocol, makeCatalog: (received: Record<string, unknown> = {}) => {
      expect(received).toBe(parts);
      return catalog;
    } };
    const host = newAppHostModel(localProtocol, parts);
    expect(host).toEqual({
      platform: "web", catalog, phase: "new", inForeground: true, lock: "released",
      backWork: false, revision: 0, loadedRevision: null, generation: 0, nextStart: null, openedWith: null,
      capabilities: [], unprovedStarts: 0, startedAt: null, queue: [], active: null, activeCall: null,
      activeMilliseconds: 0, jobs: [], wakeAt: null, inbox: [], given: [], counted: [], takeover: null,
      takeoverAskedAt: null, canBack: false, backTold: "platform", lockBusy: false, inUsePage: false, keptInFlight: null, leaving: [], tree: null, lastWords: {},
    });
    const other = newAppHostModel(localProtocol, parts);
    host.queue.push({ type: "wake", now: 1 });
    host.lastWords.example = "edited";
    expect(other.queue).toEqual([]);
    expect(other.lastWords).toEqual({});
  });

  it("accepts exactly the signed 64-bit timestamp bounds", () => {
    const host = newAppHostModel(protocol);
    for (const now of [-(1n << 63n), (1n << 63n) - 1n]) {
      const result = stepAppHostModel(host, { type: "time-up", now }, protocol);
      expect(result.effects).toEqual([]);
    }
    for (const now of [-(1n << 63n) - 1n, 1n << 63n]) {
      const result = stepAppHostModel(host, { type: "time-up", now }, protocol);
      expect(result.host).toEqual(host);
      expect(result.effects).toEqual([{ type: "report", reason: "input.now: expected an exactly represented signed timestamp" }]);
    }
  });

  it("rejects malformed stored state without opening or changing the host", () => {
    const host = newAppHostModel(protocol);
    const valid = { revision: 1, unprovedStarts: 0, inbox: [] };
    const cases: [unknown, string][] = [
      [{ ...valid, revision: -1 }, "store.revision: expected a non-negative safe integer"],
      [{ ...valid, unprovedStarts: -1 }, "store.unprovedStarts: expected a non-negative safe integer"],
      [{ ...valid, inbox: null }, "store.inbox: expected an array"],
      [{ ...valid, extra: true }, "store.extra: unexpected field"],
      [{ ...valid, inbox: [{ id: "  ", value: null }] }, "store.inbox[0].id: expected a non-empty string"],
      [{ ...valid, inbox: [{ id: "a" }] }, "store.inbox[0].value: required"],
      [{ ...valid, inbox: [{ id: "a", value: null, tries: -1 }] }, "store.inbox[0].tries: expected a non-negative safe integer"],
      [{ ...valid, inbox: [{ id: "a", value: null }, { id: "a", value: null }] }, "store.inbox[1].id: duplicate inbox id"],
    ];
    for (const [store, reason] of cases) {
      const input = { type: "open", platform: "web", now: 1, lock: "acquired", store, start } as Input;
      const result = stepAppHostModel(host, input, protocol);
      expect(result.host).toEqual(host);
      expect(result.effects).toEqual([{ type: "report", reason }]);
    }
  });

  it("rejects an inbox value the protocol cannot serialize", () => {
    const host = newAppHostModel(protocol);
    const localProtocol = { ...protocol, stringifyJson: () => { throw new Error("not JSON"); } };
    const result = stepAppHostModel(host, {
      type: "inbox-arrived", now: 1, entry: { id: "a", value: null },
    }, localProtocol);
    expect(result.host).toEqual(host);
    expect(result.effects).toEqual([{ type: "report", reason: "entry.value: expected JSON" }]);
  });

  it("removes an overtaken wake without losing queued events or calls", () => {
    const tree = {
      id: "root", component: "Stack", props: {}, children: [
        { id: "add", component: "Screen.Button", props: { label: "Add" }, children: [] },
      ],
    };
    let host = stepAppHostModel(newAppHostModel(protocol, cases.parts), {
      type: "open", platform: "web", now: 1, lock: "acquired",
      store: { revision: 1, unprovedStarts: 0, inbox: [] }, start,
    }, protocol).host;
    host = stepAppHostModel(host, { type: "reply", generation: 1, now: 2, reply: { v: 3, tree, wakeAt: 10 } }, protocol).host;
    host = stepAppHostModel(host, { type: "message", message: { v: 3, now: 3, type: "device", change: "network", value: "offline" } }, protocol).host;
    const event = { v: 3, now: 4, type: "event" as const, id: "add", event: "press" };
    host = stepAppHostModel(host, { type: "event", message: event, drawn: tree }, protocol).host;
    const call = { v: 3, now: 5, type: "device" as const, change: "push" as const, value: {} };
    host = stepAppHostModel(host, { type: "message", message: call, keepAs: "push-1" }, protocol).host;
    host = stepAppHostModel(host, { type: "clock", now: 10, ran: 0, start }, protocol).host;
    expect(host.queue).toHaveLength(3);

    let result = stepAppHostModel(host, { type: "reply", generation: 1, now: 11, reply: { v: 3, wakeAt: 20 } }, protocol);
    expect(result.effects).toEqual([{ type: "send", generation: 1, message: event }]);
    expect(result.host.queue).toEqual([{ queueType: "call", message: call, keepAs: "push-1" }]);
    result = stepAppHostModel(result.host, { type: "reply", generation: 1, now: 12, reply: { v: 3 } }, protocol);
    expect(result.effects).toEqual([{ type: "send", generation: 1, message: call }]);
    expect(result.host.queue).toEqual([]);
  });

  it("does not wake on a clock tick without a scheduled wake", () => {
    let host = stepAppHostModel(newAppHostModel(protocol), {
      type: "open", platform: "web", now: 1, lock: "acquired",
      store: { revision: 1, unprovedStarts: 0, inbox: [] }, start,
    }, protocol).host;
    host = stepAppHostModel(host, { type: "reply", generation: 1, now: 2, reply: { v: 3 } }, protocol).host;
    const result = stepAppHostModel(host, { type: "clock", now: 3, ran: 10_000, start }, protocol);
    expect(result.effects).toEqual([]);
    expect(result.host.active).toBeNull();
    expect(result.host.activeMilliseconds).toBe(0);
    expect(result.host.queue).toEqual([]);
    expect(result.host.wakeAt).toBeNull();
  });

  it("counts clock time only while a message is in flight and restarts at the limit", () => {
    const host = stepAppHostModel(newAppHostModel(protocol), {
      type: "open", platform: "web", now: 1, lock: "acquired",
      store: { revision: 1, unprovedStarts: 0, inbox: [] }, start,
    }, protocol).host;
    const beforeLimit = stepAppHostModel(host, { type: "clock", now: 2, ran: 9_999, start }, protocol);
    expect(beforeLimit.effects).toEqual([]);
    expect(beforeLimit.host.activeMilliseconds).toBe(9_999);
    expect(beforeLimit.host.generation).toBe(1);
    const atLimit = stepAppHostModel(beforeLimit.host, { type: "clock", now: 3, ran: 1, start }, protocol);
    expect(atLimit.host.generation).toBe(2);
    expect(atLimit.host.activeMilliseconds).toBe(0);
    expect(atLimit.effects).toEqual([
      { type: "drop-brain", generation: 1 },
      { type: "send", generation: 2, message: { ...start, now: 3 } },
    ]);
  });

  it("does not enqueue a second background life message when loading a waiting host", () => {
    let host = stepAppHostModel(newAppHostModel(protocol), {
      type: "open", platform: "web", now: 1, lock: "busy", inBack: true, start,
    }, protocol).host;
    host = stepAppHostModel(host, {
      type: "message", message: { v: 3, now: 2, type: "life", state: "background" },
    }, protocol).host;

    const acquired = stepAppHostModel(host, {
      type: "lock-acquired", now: 3,
      store: { revision: 1, unprovedStarts: 0, inbox: [] }, start,
    }, protocol);
    expect(acquired.effects).toEqual([{ type: "send", generation: 1, message: { ...start, now: 3 } }]);
    expect(acquired.host.queue).toEqual([{ v: 3, now: 2, type: "life", state: "background" }]);

    const life = stepAppHostModel(acquired.host, {
      type: "reply", generation: 1, now: 4, reply: { v: 3 },
    }, protocol);
    expect(life.effects).toEqual([
      { type: "send", generation: 1, message: { v: 3, now: 2, type: "life", state: "background" } },
    ]);
    expect(life.host.queue).toEqual([]);
  });

  it("announces background before delivering a queued call after acquiring the lock", () => {
    let host = stepAppHostModel(newAppHostModel(protocol), {
      type: "open", platform: "web", now: 1, lock: "busy", inBack: true, start,
    }, protocol).host;
    const call = { v: 3, now: 2, type: "device" as const, change: "push" as const, value: {} };
    host = stepAppHostModel(host, { type: "message", message: call, keepAs: "push-1" }, protocol).host;

    const acquired = stepAppHostModel(host, {
      type: "lock-acquired", now: 3,
      store: { revision: 1, unprovedStarts: 0, inbox: [] }, start,
    }, protocol);
    expect(acquired.effects).toEqual([{ type: "send", generation: 1, message: { ...start, now: 3 } }]);
    expect(acquired.host.queue).toEqual([
      { v: 3, now: 3, type: "life", state: "background" },
      { queueType: "call", message: call, keepAs: "push-1" },
    ]);
    const background = stepAppHostModel(acquired.host, {
      type: "reply", generation: 1, now: 4, reply: { v: 3 },
    }, protocol);
    expect(background.effects).toEqual([
      { type: "send", generation: 1, message: { v: 3, now: 3, type: "life", state: "background" } },
    ]);
  });

  it("leaves a running job alone when cancellation is omitted or names another job", () => {
    const id = "Stryker was here";
    let host = stepAppHostModel(newAppHostModel(protocol), {
      type: "open", platform: "web", now: 1, lock: "acquired",
      store: { revision: 1, unprovedStarts: 0, inbox: [] }, start,
    }, protocol).host;
    host = stepAppHostModel(host, {
      type: "reply", generation: 1, now: 2,
      reply: { v: 3, jobs: [{ id, kind: "file-write", input: { path: "/log", bytes: new Uint8Array([123, 125]) } }] },
    }, protocol).host;
    host = stepAppHostModel(host, {
      type: "message", message: { v: 3, now: 3, type: "device", change: "network", value: "offline" },
    }, protocol).host;
    const omitted = stepAppHostModel(host, {
      type: "reply", generation: 1, now: 4, reply: { v: 3 },
    }, protocol);
    expect(omitted.effects).toEqual([]);
    expect(omitted.host.jobs.find((job) => job.job.id === id)?.status).toBe("running");

    host = stepAppHostModel(omitted.host, {
      type: "message", message: { v: 3, now: 5, type: "device", change: "network", value: "offline" },
    }, protocol).host;
    const unknown = stepAppHostModel(host, {
      type: "reply", generation: 1, now: 6, reply: { v: 3, cancel: ["missing"] },
    }, protocol);
    expect(unknown.effects).toEqual([]);
    expect(unknown.host.jobs.find((job) => job.job.id === id)?.status).toBe("running");
    expect(unknown.host.active).toBeNull();
  });

  it("tracks only unfinished store jobs as saves for a completed errand", () => {
    let host = stepAppHostModel(newAppHostModel(protocol), {
      type: "open", platform: "web", now: 1, lock: "acquired",
      store: { revision: 1, unprovedStarts: 0, inbox: [{ id: "push-1", value: {} }] }, start,
    }, protocol).host;

    host = stepAppHostModel(host, {
      type: "reply", generation: 1, now: 2,
      reply: { v: 3, jobs: [{ id: "old-save", kind: "file-write", input: { path: "/old", bytes: new Uint8Array([123, 125]) } }] },
    }, protocol).host;
    host = stepAppHostModel(host, {
      type: "job-result", id: "old-save", generation: 1, now: 3, answer: { ok: true, value: null },
    }, protocol).host;
    host = stepAppHostModel(host, { type: "reply", generation: 1, now: 4, reply: { v: 3 } }, protocol).host;

    const completed = stepAppHostModel(host, {
      type: "reply", generation: 1, now: 5,
      reply: {
        v: 3,
        jobs: [
          { id: "save", kind: "file-write", input: { path: "/log", bytes: new Uint8Array([123, 125]) } },
          { id: "fetch", kind: "request", input: { url: "https://example.com/sync", method: "GET", headers: {}, retryable: false } },
        ],
        errandsDone: ["push-1"],
      },
    }, protocol);
    expect(completed.host.leaving).toEqual([
      { entry: "push-1", saves: ["save"], generation: 1, answered: false },
    ]);

    const fetched = stepAppHostModel(completed.host, {
      type: "job-result", id: "fetch", generation: 1, now: 6,
      answer: { ok: true, value: { status: 200, headers: {}, body: new Uint8Array() } },
    }, protocol);
    expect(fetched.effects).toEqual([
      { type: "send", generation: 1, message: { v: 3, now: 6, type: "answer", id: "fetch", result: { ok: true, value: { status: 200, headers: {}, body: new Uint8Array() } } } },
    ]);
    expect(fetched.host.leaving).toEqual([
      { entry: "push-1", saves: ["save"], generation: 1, answered: false },
    ]);

    const saved = stepAppHostModel(fetched.host, {
      type: "job-result", id: "save", generation: 1, now: 7, answer: { ok: true, value: null },
    }, protocol);
    expect(saved.effects).toEqual([
      { type: "inbox", action: "delete", entry: { id: "push-1", value: {} } },
    ]);
    expect(saved.host.leaving).toEqual([]);

    const saveAnswer = stepAppHostModel(saved.host, {
      type: "reply", generation: 1, now: 8, reply: { v: 3 },
    }, protocol);
    expect(saveAnswer.effects).toEqual([
      { type: "send", generation: 1, message: { v: 3, now: 7, type: "answer", id: "save", result: { ok: true, value: null } } },
    ]);
  });

  it("waits for an old generation's save before restarting the brain", () => {
    let host = stepAppHostModel(newAppHostModel(protocol), {
      type: "open", platform: "web", now: 1, lock: "acquired",
      store: { revision: 1, unprovedStarts: 0, inbox: [] }, start,
    }, protocol).host;
    host = stepAppHostModel(host, {
      type: "reply", generation: 1, now: 2,
      reply: { v: 3, jobs: [{ id: "old-save", kind: "file-write", input: { path: "/old", bytes: new Uint8Array([123, 125]) } }] },
    }, protocol).host;
    host = stepAppHostModel(host, {
      type: "message", message: { v: 3, now: 3, type: "device", change: "network", value: "offline" },
    }, protocol).host;
    const timedOut = stepAppHostModel(host, { type: "clock", now: 4, ran: 10_000, start }, protocol);
    expect(timedOut.host.generation).toBe(1);
    expect(timedOut.host.jobs.find((job) => job.job.id === "old-save")?.status).toBe("finishing");
    expect(timedOut.effects).toContainEqual({ type: "drop-brain", generation: 1 });

    const landed = stepAppHostModel(timedOut.host, {
      type: "job-result", id: "old-save", generation: 1, now: 5, answer: { ok: true, value: null },
    }, protocol);
    expect(landed.host.generation).toBe(2);
    expect(landed.host.jobs.find((job) => job.job.id === "old-save")?.status).toBe("ended");
    expect(landed.effects).toContainEqual({ type: "send", generation: 2, message: { ...start, now: 5 } });
    const restarted = stepAppHostModel(landed.host, { type: "reply", generation: 2, now: 6, reply: { v: 3 } }, protocol);
    expect(restarted.host.active).toBeNull();
    expect(restarted.host.jobs.find((job) => job.job.id === "old-save")?.status).toBe("ended");
  });

  it("cancels a pending errand save without deleting the errand", () => {
    let host = stepAppHostModel(newAppHostModel(protocol), {
      type: "open", platform: "web", now: 1, lock: "acquired",
      store: { revision: 1, unprovedStarts: 0, inbox: [{ id: "push-1", value: {} }] }, start,
    }, protocol).host;
    host = stepAppHostModel(host, { type: "reply", generation: 1, now: 2, reply: { v: 3 } }, protocol).host;
    host = stepAppHostModel(host, {
      type: "reply", generation: 1, now: 3,
      reply: { v: 3, jobs: [{ id: "save", kind: "file-write", input: { path: "/log", bytes: new Uint8Array([123, 125]) } }], errandsDone: ["push-1"] },
    }, protocol).host;
    expect(host.leaving).toEqual([
      { entry: "push-1", saves: ["save"], generation: 1, answered: false },
    ]);

    host = stepAppHostModel(host, {
      type: "message", message: { v: 3, now: 4, type: "device", change: "push", value: {} }, keepAs: "next",
    }, protocol).host;
    const cancelled = stepAppHostModel(host, {
      type: "reply", generation: 1, now: 5, reply: { v: 3, cancel: ["save"] },
    }, protocol);
    expect(cancelled.effects).toEqual([
      { type: "cancel-job", id: "save", generation: 1 },
      { type: "send", generation: 1, message: { v: 3, now: 5, type: "answer", id: "save", result: { ok: false, error: "cancelled" } } },
    ]);
    expect(cancelled.host.jobs.find((job) => job.job.id === "save")?.status).toBe("delivered");
    expect(cancelled.host.leaving).toEqual([]);
    expect(cancelled.effects.some((effect) => effect.type === "inbox" && effect.action === "delete")).toBe(false);
  });

  const opened = (more: Partial<Extract<Input, { type: "open" }>> = {}) => stepAppHostModel(newAppHostModel(protocol, cases.parts), {
    type: "open", platform: "web", now: 1, lock: "acquired",
    store: { revision: 1, unprovedStarts: 0, inbox: [] }, start, ...more,
  } as Input, protocol).host;
  const reply = (host: AppHostModel, now: number, words: object = {}) =>
    stepAppHostModel(host, { type: "reply", generation: host.generation, now, reply: { v: 3, ...words } }, protocol);

  it("gives back to the brain only while it says it has somewhere to go", () => {
    const quiet = reply(opened(), 2);
    expect(quiet.effects).toEqual([]);
    expect(stepAppHostModel(quiet.host, { type: "back", now: 3 }, protocol).effects).toEqual([{ type: "platform-back" }]);

    const deep = reply(opened(), 2, { canBack: true });
    expect(deep.effects).toEqual([{ type: "back-goes-to", to: "brain" }]);
    const gone = stepAppHostModel(deep.host, { type: "back", now: 3 }, protocol);
    expect(gone.effects).toEqual([{ type: "send", generation: 1, message: { v: 3, now: 3, type: "device", change: "back" } }]);
    const kept = reply(gone.host, 4);
    expect(kept.effects).toEqual([]);
    const again = stepAppHostModel(kept.host, { type: "back", now: 5 }, protocol).host;
    expect(reply(again, 6, { canBack: false }).effects).toEqual([{ type: "back-goes-to", to: "platform" }]);
  });

  it("keeps who has back when the reply's screen is refused", () => {
    const deep = reply(opened(), 2, { canBack: true }).host;
    const busy = stepAppHostModel(deep, { type: "back", now: 3 }, protocol).host;
    const refused = reply(busy, 4, { canBack: false, tree: { id: "root", component: "Nothing", props: {}, children: [] } });
    expect(refused.effects.map((effect) => effect.type)).toEqual(["report"]);
    expect(refused.host.canBack).toBe(true);
  });

  it("refuses back sent as an ordinary message", () => {
    const host = opened();
    const result = stepAppHostModel(host, { type: "message", message: { v: 3, now: 2, type: "device", change: "back" } }, protocol);
    expect(result.host).toEqual(host);
    expect(result.effects).toEqual([{ type: "report", reason: "message: back is an input of its own" }]);
  });

  it("drops only the waiting backs when the brain stops", () => {
    let host = reply(opened(), 2, { canBack: true }).host;
    host = stepAppHostModel(host, { type: "message", message: { v: 3, now: 3, type: "device", change: "network", value: "offline" } }, protocol).host;
    host = stepAppHostModel(host, { type: "back", now: 4 }, protocol).host;
    host = stepAppHostModel(host, { type: "message", message: { v: 3, now: 5, type: "device", change: "network", value: "online" } }, protocol).host;
    host = stepAppHostModel(host, { type: "message", message: { v: 3, now: 6, type: "device", change: "push", value: {} }, keepAs: "push-1" }, protocol).host;
    const stopped = stepAppHostModel(host, { type: "brain-fault", generation: 1, now: 7, start } as Input, protocol);
    expect(stopped.effects).toContainEqual({ type: "back-goes-to", to: "platform" });
    expect(stopped.host.canBack).toBe(false);
    expect(stopped.host.queue).toEqual([
      { v: 3, now: 5, type: "device", change: "network", value: "online" },
      { queueType: "call", message: { v: 3, now: 6, type: "device", change: "push", value: {} }, keepAs: "push-1" },
    ]);
  });

  it.each([
    ["the same moment", 0, false],
    ["one millisecond short", 1_999, false],
    ["exactly two seconds", 2_000, true],
    ["a clock that was set back", -1, true],
  ])("lets a busy tab's lock go two seconds after another tab asks: %s", (_when, waited, goes) => {
    const asked = stepAppHostModel(opened(), { type: "takeover-asked", now: 100 }, protocol).host;
    // Asking again doesn't start the two seconds over.
    const twice = stepAppHostModel(asked, { type: "takeover-asked", now: 1_100 }, protocol);
    expect(twice.effects).toEqual([]);
    expect(twice.host).toEqual(asked);
    const later = stepAppHostModel(asked, { type: "clock", now: 100 + waited, ran: 0, start }, protocol);
    expect(later.effects.some((effect) => effect.type === "lock" && effect.action === "release")).toBe(goes);
    expect(later.host.takeoverAskedAt).toBe(goes ? null : 100);
    expect(later.host.lock).toBe(goes ? "released" : "held");
  });

  it("keeps its brain when a takeover falls due as it reaches ten seconds of running", () => {
    const asked = stepAppHostModel(opened(), { type: "takeover-asked", now: 100 }, protocol).host;
    const later = stepAppHostModel(asked, { type: "clock", now: 2_100, ran: 10_000, start }, protocol);
    expect(later.effects.some((effect) => effect.type === "drop-brain")).toBe(false);
    expect(later.host.lock).toBe("released");
  });

  it("leaves an errand's count alone when time runs up again after it let the lock go", () => {
    const life = { v: 3, now: 3, type: "life" as const, state: "background" as const };
    const push = { v: 3, now: 5, type: "device" as const, change: "push" as const, value: {} };
    let host = reply(opened({ platform: "phone" }), 2).host;
    host = reply(stepAppHostModel(host, { type: "message", message: life }, protocol).host, 4).host;
    host = stepAppHostModel(host, { type: "message", message: push, keepAs: "push-1" }, protocol).host;
    host = stepAppHostModel(host, {
      type: "lock-acquired", now: 6, store: { revision: 1, unprovedStarts: 0, inbox: host.inbox }, start,
    }, protocol).host;
    expect(host.active).toEqual(push);
    const first = stepAppHostModel(host, { type: "time-up", now: 7 }, protocol);
    expect(first.effects).toContainEqual({ type: "lock", action: "release" });
    const answered = reply(first.host, 8, { jobs: [save("late")] }).host;
    expect(answered.counted).toEqual(["push-1"]);
    const asking = stepAppHostModel(answered, { type: "inbox-arrived", now: 9, entry: { id: "mail", value: 1 } }, protocol).host;
    expect(asking.lock).toBe("waiting");
    const again = stepAppHostModel(asking, { type: "time-up", now: 10 }, protocol);
    expect(again.effects.filter((effect) => effect.type === "inbox")).toEqual([]);
  });

  it("refuses a change from a field that has gone when it has no edit to tell it is new", () => {
    const mood = { ...cases.parts, "App.Mood": {
      description: "How a person feels.", namedBy: "label",
      props: { label: { description: "What to pick.", required: true, type: { kind: "string" } } },
      events: { change: { description: "What they picked.", value: { face: { description: "The face.", type: "string" } } } },
    } };
    const screen = (...children: object[]) => ({ id: "root", component: "Stack", props: {}, children });
    const drawn = screen({ id: "mood", component: "App.Mood", props: { label: "Mood" }, children: [] });
    const pick = (host: AppHostModel, now: number, face: string) => stepAppHostModel(host, {
      type: "event", drawn, message: { v: 3, now, type: "event", id: "mood", event: "change", value: { face } },
    }, protocol);
    let host = stepAppHostModel(newAppHostModel(protocol, mood), { ...opening } as Input, protocol).host;
    host = reply(host, 2, { tree: drawn }).host;
    const there = pick(host, 3, "happy");
    expect(there.effects.map((effect) => effect.type)).toEqual(["send"]);
    host = reply(there.host, 4, { tree: screen() }).host;
    expect(pick(host, 5, "sad").effects).toEqual([{ type: "refuse-event", id: "mood", event: "change" }]);
  });

  it("goes on with a job when an errand of the same name is given to the brain", () => {
    let host = reply(opened(), 2, { jobs: [save("same")] }).host;
    host = stepAppHostModel(host, { type: "inbox-arrived", now: 3, entry: { id: "same", value: 1 } }, protocol).host;
    expect(host.active).toMatchObject({ type: "errand", id: "same" });
    expect(host.jobs.map((job) => job.status)).toEqual(["running"]);
  });

  it("goes on with a job when the brain replies to an event from a component of the same name", () => {
    const drawn = { id: "root", component: "Stack", props: {}, children: [{ id: "same", component: "Screen.Button", props: { label: "Go" }, children: [] }] };
    let host = reply(opened(), 2, { tree: drawn, jobs: [save("same")] }).host;
    host = stepAppHostModel(host, {
      type: "event", drawn, message: { v: 3, now: 3, type: "event", id: "same", event: "press" },
    }, protocol).host;
    expect(host.active).toMatchObject({ type: "event", id: "same" });
    host = reply(host, 4).host;
    expect(host.active).toBeNull();
    expect(host.jobs.map((job) => job.status)).toEqual(["running"]);
  });

  it("counts no try on the web for a call an errand shares its name with", () => {
    const host = opened({ store: { revision: 1, unprovedStarts: 0, inbox: [{ id: "same", value: 1 }] } } as object);
    const waiting = stepAppHostModel(host, {
      type: "message", message: { v: 3, now: 2, type: "device", change: "push", value: {} }, keepAs: "same",
    }, protocol).host;
    const sent = reply(waiting, 3);
    expect(sent.host.active).toMatchObject({ type: "device", change: "push" });
    expect(sent.effects.filter((effect) => effect.type === "inbox")).toEqual([]);
  });

  it("can't do a job outside the app's own names, even one the page says it can do", () => {
    const able = { ...start, capabilities: ["Zap", "App.Zap"] };
    const asked = reply(opened({ start: able } as object), 2, { jobs: [{ id: "a", kind: "Zap", input: null }, { id: "b", kind: "App.Zap", input: null }] });
    expect(asked.effects).toEqual([
      { type: "start-job", job: { id: "b", kind: "App.Zap", input: null }, generation: 1 },
      { type: "send", generation: 1, message: { v: 3, now: 2, type: "answer", id: "a", result: { ok: false, error: "unsupported" } } },
    ]);
  });

  it("goes behind the tab where somebody tapped when it was already waiting", () => {
    const waiting = opened({ lock: "busy", store: undefined } as object);
    expect(waiting.lock).toBe("waiting");
    const asked = stepAppHostModel(waiting, { type: "takeover-asked", now: 2 }, protocol);
    expect(asked.effects).toEqual([{ type: "lock", action: "release" }, { type: "lock", action: "acquire" }]);
    expect(asked.host.takeoverAskedAt).toBeNull();
  });

  const save = (id: string, more: object = {}) => ({ id, kind: "file-write", input: { path: `/${id}`, bytes: new Uint8Array([1, 2, 3]) }, ...more });
  const landed = (host: AppHostModel, id: string, now: number) =>
    stepAppHostModel(host, { type: "job-result", id, generation: host.generation, now, answer: { ok: true, value: null } }, protocol);

  it("lets a closing tab's save finish, but for no more than two seconds once another tab asks", () => {
    let host = reply(opened(), 2, { jobs: [save("save")] }).host;
    host = stepAppHostModel(host, { type: "message", message: { v: 3, now: 3, type: "life", state: "closing" } }, protocol).host;
    host = reply(host, 4).host;
    expect(host.phase).toBe("closing");
    host = stepAppHostModel(host, { type: "takeover-asked", now: 100 }, protocol).host;
    expect(host.lock).toBe("held");
    const due = stepAppHostModel(host, { type: "clock", now: 2_100, ran: 0, start }, protocol);
    expect(due.effects).toContainEqual({ type: "cancel-job", id: "save", generation: 1 });
    expect(due.effects).toContainEqual({ type: "lock", action: "release" });
    expect(due.host.lock).toBe("released");
    expect(due.host.phase).toBe("stopped");
  });

  it("keeps the brain when two saves land in the other order", () => {
    let host = reply(opened(), 2, { jobs: [save("one"), save("two")] }).host;
    host = landed(host, "two", 3).host;
    host = landed(host, "one", 4).host;
    expect(host.revision).toBe(3);
    expect(host.loadedRevision).toBe(3);
  });

  it("starts a new brain when a stopped save landed after all", () => {
    let host = reply(opened(), 2, { jobs: [save("save")] }).host;
    host = stepAppHostModel(host, { type: "takeover-asked", now: 3 }, protocol).host;
    host = stepAppHostModel(host, { type: "clock", now: 2_003, ran: 0, start }, protocol).host;
    expect(host.lock).toBe("released");
    host = stepAppHostModel(host, { type: "carry-on", now: 2_004 }, protocol).host;
    const back = stepAppHostModel(host, {
      type: "lock-acquired", now: 2_005, store: { revision: 2, unprovedStarts: 0, inbox: [] }, start,
    }, protocol);
    expect(back.effects).toContainEqual({ type: "drop-brain", generation: 1 });
    expect(back.host.loadedRevision).toBe(2);
    expect(back.host.generation).toBe(2);
  });

  it("lets go of a job's input once it ends, and still refuses its id", () => {
    let host = reply(opened(), 2, { jobs: [save("landed"), save("stopped"), { id: "refused", kind: "App.unknown", input: { any: "words" } }] }).host;
    expect(host.jobs.find((item) => item.job.id === "landed")?.job.input).toEqual({ path: "/landed", bytes: new Uint8Array([1, 2, 3]) });
    host = landed(host, "landed", 3).host;
    host = reply(host, 4, { cancel: ["stopped"] }).host;
    expect(host.jobs.map((item) => item.job)).toEqual([
      { id: "landed", kind: "file-write", input: null },
      { id: "stopped", kind: "file-write", input: null },
      { id: "refused", kind: "App.unknown", input: null },
    ]);
    const again = reply(host, 5, { jobs: [save("landed")] });
    expect(again.effects).toContainEqual({ type: "report", reason: "job landed has had its answer promised already" });
  });

  it.each([
    ["held", 1, [{ type: "persist-starts", count: 0 }]],
    ["held", 0, []],
    ["released", 1, []],
  ] as const)("writes a cleared start count only while it may save: lock %s, count %i", (lock, unprovedStarts, writes) => {
    const host = { ...opened({ platform: "phone" }), lock, unprovedStarts };
    const shown = stepAppHostModel(host, { type: "reply", generation: 1, now: 2, reply: { v: 1 } }, protocol);
    expect(shown.effects).toContainEqual({ type: "fallback", reason: "version" });
    expect(shown.effects.filter((effect) => effect.type === "persist-starts")).toEqual(writes);
    expect(shown.host.unprovedStarts).toBe(lock === "held" ? 0 : unprovedStarts);
  });

  const reason = (host: AppHostModel, input: unknown, using: typeof protocol = protocol) => {
    const result = stepAppHostModel(host, input as Input, using);
    expect(result.host).toEqual(host);
    expect(result.effects).toHaveLength(1);
    const effect = result.effects[0];
    return effect?.type === "report" ? effect.reason : effect;
  };
  const emptyStore = { revision: 1, unprovedStarts: 0, inbox: [] };
  const linked = { ...start, link: "/list" };
  const opening = { type: "open", platform: "web", now: 1, lock: "acquired", store: emptyStore, start };
  const timestamp = "input.now: expected an exactly represented signed timestamp";
  const count = "expected a non-negative safe integer";

  it.each<[string, unknown, string]>([
    ["no input", null, "input: expected an object"],
    ["a list", [], "input: expected an object"],
    ["an object of a class", new Map(), "input: expected an object"],
    ["an unknown input", { type: "sleep", now: 1 }, "input.type: unsupported host input"],
    ["a message with no message", { type: "message" }, "message: expected a message object"],
    ["an event with no message", { type: "event", message: null }, "event: expected a message object"],
    ["no time", { type: "back" }, timestamp],
    ["a fraction of a millisecond", { type: "back", now: 1.5 }, timestamp],
    ["a message with no time", { type: "message", now: 1, message: { v: 3, type: "life", state: "background" } }, timestamp],
    ["a negative run", { type: "clock", now: 1, ran: -1, start }, `input.ran: ${count}`],
    ["part of a run", { type: "clock", now: 1, ran: 0.5, start }, `input.ran: ${count}`],
    ["an unknown platform", { ...opening, platform: "watch" }, "open: invalid platform or lock state"],
    ["an unknown lock state", { ...opening, lock: "lost" }, "open: invalid platform or lock state"],
    ["no store", { ...opening, store: undefined }, "store: expected an object"],
    ["an inbox entry that is no object", { ...opening, store: { ...emptyStore, inbox: [1] } }, "store.inbox[0]: expected an inbox entry object"],
    ["an inbox entry of nothing in the store", { ...opening, store: { ...emptyStore, inbox: [null] } }, "store.inbox[0]: expected an inbox entry object"],
    ["two inbox entries with ids of spaces", { ...opening, store: { ...emptyStore, inbox: [{ id: " ", value: null }, { id: " ", value: null }] } }, "store.inbox[0].id: expected a non-empty string; store.inbox[1].id: expected a non-empty string"],
    ["two inbox entries with empty ids", { ...opening, store: { ...emptyStore, inbox: [{ id: "", value: null }, { id: "", value: null }] } }, "store.inbox[0].id: expected a non-empty string; store.inbox[1].id: expected a non-empty string"],
    ["an inbox entry whose id is a number", { ...opening, store: { ...emptyStore, inbox: [{ id: 1, value: null }] } }, "store.inbox[0].id: expected a non-empty string"],
    ["an inbox entry with a field too many", { ...opening, store: { ...emptyStore, inbox: [{ id: "a", value: null, more: 1 }] } }, "store.inbox[0].more: unexpected field"],
    ["an inbox entry with half a try", { ...opening, store: { ...emptyStore, inbox: [{ id: "a", value: null, tries: 0.5 }] } }, `store.inbox[0].tries: ${count}`],
    ["two faults in the store", { ...opening, store: { ...emptyStore, revision: 0.5, unprovedStarts: 0.5 } }, `store.revision: ${count}; store.unprovedStarts: ${count}`],
    ["an errand that is no entry", { ...opening, lock: "busy", store: undefined, errand: { id: "a" } }, "errand.value: required"],
    ["a link with nothing to keep it as", { ...opening, start: linked }, "open.keepAs: a link needs a non-empty string id for the inbox"],
    ["a link kept as spaces", { ...opening, start: linked, keepAs: "  " }, "open.keepAs: a link needs a non-empty string id for the inbox"],
    ["a waiting link with no errand", { ...opening, lock: "busy", store: undefined, start: linked }, "open.errand: a link needs an inbox entry"],
    ["a bad store with the lock", { type: "lock-acquired", now: 1, store: null, start }, "store: expected an object"],
    ["an answer from outside", { type: "message", message: { v: 3, now: 1, type: "answer", id: "a", result: { ok: true, value: null } } }, "message.type: only external life, device and wake messages are accepted"],
    ["a push with nothing to keep it as", { type: "message", message: { v: 3, now: 1, type: "device", change: "push", value: {} } }, "keepAs: a link or a push needs a non-empty string id for the inbox"],
    ["a life message as an event", { type: "event", drawn: null, message: { v: 3, now: 1, type: "life", state: "background" } }, "event.message: expected an event message"],
    ["an inbox entry of nothing", { type: "inbox-arrived", now: 1, entry: null }, "entry: expected an inbox entry object"],
  ])("changes nothing and says what is wrong with %s", (_what, input, expected) => {
    expect(reason(newAppHostModel(protocol), input)).toBe(expected);
  });

  it.each<[string, object]>([
    ["open", opening],
    ["lock-acquired", { type: "lock-acquired", now: 1, store: emptyStore }],
    ["brain-fault", { type: "brain-fault", generation: 1, now: 1 }],
    ["clock", { type: "clock", now: 1, ran: 0 }],
    ["message", { type: "message", message: { v: 3, now: 1, type: "life", state: "asleep" } }],
    ["event", { type: "event", drawn: null, message: { v: 3, now: 1, type: "event", id: "", event: "press" } }],
  ])("reports every fault the protocol finds in the message of %s", (type, input) => {
    const checked: unknown[] = [];
    const strict = { ...protocol, checkMessage: (message: unknown) => {
      checked.push(message);
      return ["first fault", "second fault"];
    } };
    const bad = { ...start, seed: "short" };
    const full = type === "message" || type === "event" ? input : { ...input, start: bad };
    expect(reason(newAppHostModel(protocol), full, strict)).toBe("first fault; second fault");
    expect(checked).toEqual([type === "message" || type === "event" ? (full as { message: unknown }).message : bad]);
  });

  it("takes an errand while it waits for the lock, whether or not a link opened it", () => {
    const errand = { id: "push-1", value: { change: "push", value: {} } };
    for (const from of [start, linked]) {
      const result = stepAppHostModel(newAppHostModel(protocol), {
        type: "open", platform: "web", now: 1, lock: "busy", errand, start: from,
      } as Input, protocol);
      expect(result.effects).toContainEqual({ type: "inbox", action: "append", entry: errand });
    }
  });

  it("still checks the start message when the errand beside it is good", () => {
    const errand = { id: "push-1", value: { change: "push", value: {} } };
    const host = newAppHostModel(protocol);
    const result = stepAppHostModel(host, {
      type: "open", platform: "web", now: 1, lock: "busy", errand, start: { ...start, seed: "not bytes" },
    } as unknown as Input, protocol);
    expect(result.host).toEqual(host);
    expect(result.effects.map((effect) => effect.type)).toEqual(["report"]);
  });

  it("refuses an inbox value that has no JSON text", () => {
    const silent = { ...protocol, stringifyJson: () => undefined as unknown as string };
    expect(reason(newAppHostModel(protocol), { type: "inbox-arrived", now: 1, entry: { id: "a", value: null } }, silent)).toBe("entry.value: expected JSON");
  });

  it("gives back a state it cannot copy, and says so", () => {
    const broken = { ...newAppHostModel(protocol), wakeAt: (() => 1) as unknown as number };
    const result = stepAppHostModel(broken, { type: "back", now: 1 }, protocol);
    expect(result.host).toBe(broken);
    expect(result.effects).toEqual([{ type: "report", reason: "invalid host state" }]);
  });

  it("undoes the whole step when the protocol throws partway", () => {
    const host = opened();
    const throwing = { ...protocol, checkReplyTree: () => { throw new Error("no catalog"); } };
    expect(reason(host, { type: "reply", generation: 1, now: 2, reply: { v: 3, wakeAt: 9 } }, throwing)).toBe("invalid input or protocol data");
  });

  it("joins every fault of a reply's part, and every fault of its screen, into one report", () => {
    const parts = { ...protocol, checkReplyPart: () => ["one", "two"] };
    expect(stepAppHostModel(opened(), { type: "reply", generation: 1, now: 2, reply: { v: 3, wakeAt: 9 } }, parts).effects)
      .toEqual([{ type: "report", reason: "one; two" }]);
    const screens = { ...protocol, checkReplyTree: () => [{ path: "tree.a", message: "one" }, { path: "tree.b", message: "two" }] };
    expect(stepAppHostModel(opened(), { type: "reply", generation: 1, now: 2, reply: { v: 3 } }, screens as unknown as typeof protocol).effects)
      .toEqual([{ type: "report", reason: "tree.a: one; tree.b: two" }]);
  });

  it("says why it passed over a reply, a focus, an errand or a lock", () => {
    const quiet = reply(opened(), 2).host;
    expect(reply(quiet, 3).effects).toEqual([{ type: "report", reason: "a reply with no message in flight" }]);
    expect(reply(opened(), 2, { focus: "gone" }).effects).toEqual([{ type: "report", reason: "focus gone is not on the screen" }]);
    expect(reply(opened(), 2, { errandsDone: ["gone"] }).effects).toEqual([{ type: "report", reason: "no errand gone was given" }]);
    for (const words of [null, "v", { unsupportedVersion: 1 }]) {
      expect(stepAppHostModel(opened(), { type: "reply", generation: 1, now: 2, reply: words } as Input, protocol).effects)
        .toEqual([{ type: "report", reason: "not a reply" }]);
    }
    expect(stepAppHostModel(opened(), { type: "lock-acquired", now: 2, store: emptyStore, start } as Input, protocol).effects)
      .toEqual([{ type: "report", reason: "it has the lock already" }]);
  });

  it("refuses a job's answer that breaks the protocol, with every fault in one report", () => {
    const host = reply(opened(), 2, { jobs: [save("save")] }).host;
    const strict = { ...protocol, checkMessage: () => ["one", "two"] };
    const result = stepAppHostModel(host, { type: "job-result", id: "save", generation: 1, now: 3, answer: { ok: true, value: null } }, strict);
    expect(result.effects).toEqual([
      { type: "report", reason: "one; two" },
      { type: "send", generation: 1, message: { v: 3, now: 3, type: "answer", id: "save", result: { ok: false, error: "refused" } } },
    ]);
    expect(result.host.revision).toBe(1);
  });

  it("lists the link it was opened for, then the calls in hand and in line, and no event", () => {
    const host = newAppHostModel(protocol);
    expect(unansweredCalls(host)).toEqual([]);
    const call = (change: "link" | "push", value: string, keepAs: string) =>
      ({ queueType: "call" as const, message: { v: APP_HOST_VERSION, now: 1, type: "device" as const, change, value }, keepAs });
    host.openedWith = { link: "https://example.test/a", keepAs: "a", tries: 2 };
    host.activeCall = call("push", "two", "b");
    host.queue.push(
      { queueType: "event", message: { v: APP_HOST_VERSION, now: 1, type: "event", id: "add", event: "press" }, drawn: null },
      call("link", "https://example.test/c", "c"),
    );
    expect(unansweredCalls(host)).toEqual([
      { id: "a", value: { link: "https://example.test/a" }, tries: 2 }, { id: "b", value: { push: "two" } }, { id: "c", value: { link: "https://example.test/c" } },
    ]);
  });

  it("takes an input with no prototype", () => {
    const input = Object.assign(Object.create(null), { type: "back", now: 1 }) as Input;
    expect(stepAppHostModel(newAppHostModel(protocol), input, protocol).effects).toEqual([{ type: "platform-back" }]);
  });
});
