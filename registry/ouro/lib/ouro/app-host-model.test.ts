import { describe, expect, it } from "vitest";
import {
  APP_HOST_VERSION,
  JOB_ERRORS_BY_KIND,
  STORE_JOBS,
  messageProblems,
  parseAppHostJson,
  replyProblems,
  replyTreeProblems,
  stringifyAppHostJson,
} from "../../../../test/fixtures/app-host/core-v1.17.27/src/app-host.mts";
import { screenCatalog, screenEventProblems } from "../../../../test/fixtures/app-host/core-v1.17.27/src/screen.mts";
import casesText from "../../../../test/fixtures/app-host/core-v1.17.27.cases.json?raw";
import { newAppHostModel, stepAppHostModel, type AppHostModel, type AppHostProtocol } from "./app-host-model";

type Input = Parameters<typeof stepAppHostModel>[1];
type Example = {
  id: string;
  steps: { input: Input; expect: { effects: unknown; state?: Partial<AppHostModel> } }[];
};
const cases = parseAppHostJson(casesText) as { version: string; parts: Record<string, unknown>; cases: Example[] };
const protocol = {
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

describe("app host core replay", () => {
  it("loads every core case and step", () => {
    expect(cases.version).toBe("1.1.0");
    expect(cases.cases).toHaveLength(126);
    expect(cases.cases.reduce((count, item) => count + item.steps.length, 0)).toBe(892);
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
      expect(protocol.stringifyJson(effects), `${example.id}[${index}] effects`)
        .toBe(protocol.stringifyJson(step.expect.effects));
      for (const [key, expected] of Object.entries(step.expect.state ?? {})) {
        expect(protocol.stringifyJson(result.host[key as keyof AppHostModel]), `${example.id}[${index}] state.${key}`)
          .toBe(protocol.stringifyJson(expected));
      }
      host = result.host;
    }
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
      lockBusy: false, inUsePage: false, keptInFlight: null, leaving: [], tree: null, lastWords: {},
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
    host = stepAppHostModel(host, { type: "reply", generation: 1, now: 2, reply: { v: 1, tree, wakeAt: 10 } }, protocol).host;
    host = stepAppHostModel(host, { type: "message", message: { v: 1, now: 3, type: "device", change: "back" } }, protocol).host;
    const event = { v: 1, now: 4, type: "event" as const, id: "add", event: "press" };
    host = stepAppHostModel(host, { type: "event", message: event, drawn: tree }, protocol).host;
    const call = { v: 1, now: 5, type: "device" as const, change: "push" as const, value: {} };
    host = stepAppHostModel(host, { type: "message", message: call, keepAs: "push-1" }, protocol).host;
    host = stepAppHostModel(host, { type: "clock", now: 10, ran: 0, start }, protocol).host;
    expect(host.queue).toHaveLength(3);

    let result = stepAppHostModel(host, { type: "reply", generation: 1, now: 11, reply: { v: 1, wakeAt: 20 } }, protocol);
    expect(result.effects).toEqual([{ type: "send", generation: 1, message: event }]);
    expect(result.host.queue).toEqual([{ queueType: "call", message: call, keepAs: "push-1" }]);
    result = stepAppHostModel(result.host, { type: "reply", generation: 1, now: 12, reply: { v: 1 } }, protocol);
    expect(result.effects).toEqual([{ type: "send", generation: 1, message: call }]);
    expect(result.host.queue).toEqual([]);
  });

  it("does not wake on a clock tick without a scheduled wake", () => {
    let host = stepAppHostModel(newAppHostModel(protocol), {
      type: "open", platform: "web", now: 1, lock: "acquired",
      store: { revision: 1, unprovedStarts: 0, inbox: [] }, start,
    }, protocol).host;
    host = stepAppHostModel(host, { type: "reply", generation: 1, now: 2, reply: { v: 1 } }, protocol).host;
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
      type: "message", message: { v: 1, now: 2, type: "life", state: "background" },
    }, protocol).host;

    const acquired = stepAppHostModel(host, {
      type: "lock-acquired", now: 3,
      store: { revision: 1, unprovedStarts: 0, inbox: [] }, start,
    }, protocol);
    expect(acquired.effects).toEqual([{ type: "send", generation: 1, message: { ...start, now: 3 } }]);
    expect(acquired.host.queue).toEqual([{ v: 1, now: 2, type: "life", state: "background" }]);

    const life = stepAppHostModel(acquired.host, {
      type: "reply", generation: 1, now: 4, reply: { v: 1 },
    }, protocol);
    expect(life.effects).toEqual([
      { type: "send", generation: 1, message: { v: 1, now: 2, type: "life", state: "background" } },
    ]);
    expect(life.host.queue).toEqual([]);
  });

  it("announces background before delivering a queued call after acquiring the lock", () => {
    let host = stepAppHostModel(newAppHostModel(protocol), {
      type: "open", platform: "web", now: 1, lock: "busy", inBack: true, start,
    }, protocol).host;
    const call = { v: 1, now: 2, type: "device" as const, change: "push" as const, value: {} };
    host = stepAppHostModel(host, { type: "message", message: call, keepAs: "push-1" }, protocol).host;

    const acquired = stepAppHostModel(host, {
      type: "lock-acquired", now: 3,
      store: { revision: 1, unprovedStarts: 0, inbox: [] }, start,
    }, protocol);
    expect(acquired.effects).toEqual([{ type: "send", generation: 1, message: { ...start, now: 3 } }]);
    expect(acquired.host.queue).toEqual([
      { v: 1, now: 3, type: "life", state: "background" },
      { queueType: "call", message: call, keepAs: "push-1" },
    ]);
    const background = stepAppHostModel(acquired.host, {
      type: "reply", generation: 1, now: 4, reply: { v: 1 },
    }, protocol);
    expect(background.effects).toEqual([
      { type: "send", generation: 1, message: { v: 1, now: 3, type: "life", state: "background" } },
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
      reply: { v: 1, jobs: [{ id, kind: "file-write", input: { path: "/log", bytes: "e30=" } }] },
    }, protocol).host;
    host = stepAppHostModel(host, {
      type: "message", message: { v: 1, now: 3, type: "device", change: "back" },
    }, protocol).host;
    const omitted = stepAppHostModel(host, {
      type: "reply", generation: 1, now: 4, reply: { v: 1 },
    }, protocol);
    expect(omitted.effects).toEqual([]);
    expect(omitted.host.jobs.find((job) => job.job.id === id)?.status).toBe("running");

    host = stepAppHostModel(omitted.host, {
      type: "message", message: { v: 1, now: 5, type: "device", change: "back" },
    }, protocol).host;
    const unknown = stepAppHostModel(host, {
      type: "reply", generation: 1, now: 6, reply: { v: 1, cancel: ["missing"] },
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
      reply: { v: 1, jobs: [{ id: "old-save", kind: "file-write", input: { path: "/old", bytes: "e30=" } }] },
    }, protocol).host;
    host = stepAppHostModel(host, {
      type: "job-result", id: "old-save", generation: 1, now: 3, answer: { ok: true, value: null },
    }, protocol).host;
    host = stepAppHostModel(host, { type: "reply", generation: 1, now: 4, reply: { v: 1 } }, protocol).host;

    const completed = stepAppHostModel(host, {
      type: "reply", generation: 1, now: 5,
      reply: {
        v: 1,
        jobs: [
          { id: "save", kind: "file-write", input: { path: "/log", bytes: "e30=" } },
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
      answer: { ok: true, value: { status: 200, headers: {}, body: "" } },
    }, protocol);
    expect(fetched.effects).toEqual([
      { type: "send", generation: 1, message: { v: 1, now: 6, type: "answer", id: "fetch", result: { ok: true, value: { status: 200, headers: {}, body: "" } } } },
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
      type: "reply", generation: 1, now: 8, reply: { v: 1 },
    }, protocol);
    expect(saveAnswer.effects).toEqual([
      { type: "send", generation: 1, message: { v: 1, now: 7, type: "answer", id: "save", result: { ok: true, value: null } } },
    ]);
  });

  it("waits for an old generation's save before restarting the brain", () => {
    let host = stepAppHostModel(newAppHostModel(protocol), {
      type: "open", platform: "web", now: 1, lock: "acquired",
      store: { revision: 1, unprovedStarts: 0, inbox: [] }, start,
    }, protocol).host;
    host = stepAppHostModel(host, {
      type: "reply", generation: 1, now: 2,
      reply: { v: 1, jobs: [{ id: "old-save", kind: "file-write", input: { path: "/old", bytes: "e30=" } }] },
    }, protocol).host;
    host = stepAppHostModel(host, {
      type: "message", message: { v: 1, now: 3, type: "device", change: "back" },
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
    const restarted = stepAppHostModel(landed.host, { type: "reply", generation: 2, now: 6, reply: { v: 1 } }, protocol);
    expect(restarted.host.active).toBeNull();
    expect(restarted.host.jobs.find((job) => job.job.id === "old-save")?.status).toBe("ended");
  });

  it("cancels a pending errand save without deleting the errand", () => {
    let host = stepAppHostModel(newAppHostModel(protocol), {
      type: "open", platform: "web", now: 1, lock: "acquired",
      store: { revision: 1, unprovedStarts: 0, inbox: [{ id: "push-1", value: {} }] }, start,
    }, protocol).host;
    host = stepAppHostModel(host, { type: "reply", generation: 1, now: 2, reply: { v: 1 } }, protocol).host;
    host = stepAppHostModel(host, {
      type: "reply", generation: 1, now: 3,
      reply: { v: 1, jobs: [{ id: "save", kind: "file-write", input: { path: "/log", bytes: "e30=" } }], errandsDone: ["push-1"] },
    }, protocol).host;
    expect(host.leaving).toEqual([
      { entry: "push-1", saves: ["save"], generation: 1, answered: false },
    ]);

    host = stepAppHostModel(host, {
      type: "message", message: { v: 1, now: 4, type: "device", change: "push", value: {} }, keepAs: "next",
    }, protocol).host;
    const cancelled = stepAppHostModel(host, {
      type: "reply", generation: 1, now: 5, reply: { v: 1, cancel: ["save"] },
    }, protocol);
    expect(cancelled.effects).toEqual([
      { type: "cancel-job", id: "save", generation: 1 },
      { type: "send", generation: 1, message: { v: 1, now: 5, type: "answer", id: "save", result: { ok: false, error: "cancelled" } } },
    ]);
    expect(cancelled.host.jobs.find((job) => job.job.id === "save")?.status).toBe("delivered");
    expect(cancelled.host.leaving).toEqual([]);
    expect(cancelled.effects.some((effect) => effect.type === "inbox" && effect.action === "delete")).toBe(false);
  });
});
