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
} from "../../../../test/fixtures/app-host/core-v1.17.25/src/app-host.mts";
import { screenCatalog, screenEventProblems } from "../../../../test/fixtures/app-host/core-v1.17.25/src/screen.mts";
import casesText from "../../../../test/fixtures/app-host/core-v1.17.25.cases.json?raw";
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
    expect(cases.version).toBe("1.0.0");
    expect(cases.cases).toHaveLength(116);
    expect(cases.cases.reduce((count, item) => count + item.steps.length, 0)).toBe(836);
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
  const firstInput = cases.cases[0].steps[0].input;
  if (firstInput.type !== "open") throw new Error("The first core case must open the host");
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
});
