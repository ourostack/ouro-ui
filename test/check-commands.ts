import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { BrowserCommand } from "vitest/node";
import { movePointer, parkPointer, pointerSettlement, watchShadowRoots } from "../registry/ouro/check/pointer.ts";
import { settleStateActivity, watchStateRequests } from "../registry/ouro/check/state-requests.ts";
import { settleStatePaint, type StateDriver } from "../registry/ouro/check/state-check.ts";
import { pauseStateTimers, stopStateTimers } from "../registry/ouro/check/state-timers.ts";
import type { StateProof } from "../registry/ouro/check/state-proof.ts";
import type { StoryStateEvidence, StoryStatePlan, StoryStateRecord } from "./story-state-evidence.ts";

export type StoryStateDriver = Omit<StateDriver, "hover" | "park" | "available"> & Required<Pick<StateDriver, "available" | "rebase">> & { settle: () => Promise<void> };

const offsets = new WeakMap<object, { x: number; y: number }>();
const walks = new WeakMap<object, {
  done: Promise<void>;
  finish: () => void;
  pointer: ReturnType<typeof pointerSettlement>;
  shadow: Awaited<ReturnType<typeof watchShadowRoots>>;
}>();
const storyRequests = new WeakMap<object, { watcher: ReturnType<typeof watchStateRequests>; controller: AbortController }>();

function recordStoryState(record: StoryStateRecord): void {
  const dir = process.env["OURO_STORY_STATE_DIR"];
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  appendFileSync(join(dir, "records.jsonl"), `${JSON.stringify(record)}\n`);
}

const recordStoryStatePlan: BrowserCommand<[StoryStatePlan]> = async (_ctx, plan) => recordStoryState(plan);

const prepareStoryPointer: BrowserCommand<[]> = async (ctx) => {
  const frame = await ctx.frame();
  const element = await frame.frameElement();
  const box = await element.boundingBox();
  if (!box) throw new Error("Ouro check: the test frame has no visible box");
  const border = await element.evaluate((el) => {
    if (!(el instanceof HTMLIFrameElement)) throw new Error("Ouro check: the test frame is not an iframe");
    return { x: el.clientLeft, y: el.clientTop };
  });
  offsets.set(frame, { x: box.x + border.x, y: box.y + border.y });
};

const moveStoryPointer: BrowserCommand<[{ x: number; y: number }]> = async (ctx, point) => {
  const offset = offsets.get(await ctx.frame());
  if (!offset) throw new Error("Ouro check: prepare the story pointer before moving it");
  await movePointer(ctx.page, offset.x + point.x, offset.y + point.y);
};

const parkStoryPointer: BrowserCommand<[]> = async (ctx) => {
  await ctx.page.mouse.move(-1, -1);
};

const delayStoryStateResponse: BrowserCommand<[("after-remount" | "held")?]> = async (ctx, mode) => {
  const frame = await ctx.frame();
  await ctx.page.route("**/__ouro-check-story-state", async (route) => {
    if (mode === "after-remount") {
      await frame.waitForFunction(() => document.documentElement.hasAttribute("data-story-state-remounted"));
    } else if (mode === "held") {
      await frame.evaluate(() => document.documentElement.setAttribute("data-story-request-started", ""));
      await frame.waitForFunction(() => document.documentElement.hasAttribute("data-story-request-release"));
    }
    await frame.evaluate(() => new Promise<void>((resolve) => {
      let remaining = 6;
      const advance = () => {
        if (--remaining === 0) resolve();
        else requestAnimationFrame(advance);
      };
      requestAnimationFrame(advance);
    }));
    await route.fulfill({ body: "ready" });
  }, { times: 1 });
};

const beginStoryRequests: BrowserCommand<[]> = async (ctx) => {
  const frame = await ctx.frame();
  if (storyRequests.has(frame)) throw new Error("Ouro check: story requests are already being watched");
  storyRequests.set(frame, { watcher: watchStateRequests(ctx.page), controller: new AbortController() });
};

const settleStoryRequests: BrowserCommand<[]> = async (ctx) => {
  const frame = await ctx.frame();
  const requests = storyRequests.get(frame);
  if (!requests) throw new Error("Ouro check: story requests are not being watched");
  await requests.watcher.settle(
    () => frame.evaluate(settleStatePaint),
    requests.controller.signal,
  );
};

const endStoryRequests: BrowserCommand<[]> = async (ctx) => {
  const frame = await ctx.frame();
  const requests = storyRequests.get(frame);
  if (!requests) throw new Error("Ouro check: story requests are not being watched");
  requests.watcher.close();
  storyRequests.delete(frame);
};

const beginStoryStates: BrowserCommand<[]> = async (ctx) => {
  const frame = await ctx.frame();
  if (walks.has(frame)) throw new Error("Ouro check: a story state walk is already running");
  const requests = storyRequests.get(frame);
  if (!requests) throw new Error("Ouro check: start watching story requests before walking states");
  if (!offsets.has(frame)) throw new Error("Ouro check: prepare the story pointer before walking states");
  requests.controller.signal.throwIfAborted();
  const shadow = await watchShadowRoots(ctx.page);
  if (requests.controller.signal.aborted) {
    await shadow.close();
    requests.controller.signal.throwIfAborted();
  }
  let finish!: () => void;
  const done = new Promise<void>((resolve) => { finish = resolve; });
  walks.set(frame, { done, finish, shadow, pointer: pointerSettlement() });
};

const hoverStoryState: BrowserCommand<[{ x: number; y: number }]> = async (ctx, { x, y }) => {
  const frame = await ctx.frame();
  const walk = walks.get(frame);
  const offset = offsets.get(frame);
  if (!walk || !offset) throw new Error("Ouro check: start the story state walk before moving the pointer");
  await movePointer(ctx.page, offset.x + x, offset.y + y);
  walk.pointer.moved();
};

const parkStoryState: BrowserCommand<[]> = async (ctx) => {
  const walk = walks.get(await ctx.frame());
  if (!walk) throw new Error("Ouro check: start the story state walk before parking the pointer");
  await parkPointer(ctx.page);
  walk.pointer.moved();
};

const settleStoryState: BrowserCommand<[boolean?, boolean?]> = async (ctx, scrolled, inspect) => {
  const frame = await ctx.frame();
  const walk = walks.get(frame);
  const requests = storyRequests.get(frame);
  if (!walk || !requests) throw new Error("Ouro check: start the story state walk before settling it");
  if (scrolled) walk.pointer.moved();
  await settleStateActivity(
    () => frame.evaluate(async () => {
      const driver = (window as unknown as { __ouroCheckStoryDriver?: StoryStateDriver }).__ouroCheckStoryDriver;
      if (!driver) throw new Error("Ouro check: the story state driver is not installed");
      await driver.settle();
    }),
    requests.watcher,
    () => frame.evaluate(pauseStateTimers),
    requests.controller.signal,
    walk.pointer.settle(),
  );
  return inspect ? walk.shadow.safe() : false;
};

const endStoryStates: BrowserCommand<[]> = async (ctx) => {
  const frame = await ctx.frame();
  const walk = walks.get(frame);
  if (!walk) throw new Error("Ouro check: a story state walk is not running");
  try {
    try {
      await parkPointer(ctx.page, true);
    } finally {
      await walk.shadow.close();
    }
  } finally {
    walks.delete(frame);
    walk.finish();
  }
};

const recordStoryStateProof: BrowserCommand<[StoryStateEvidence, StateProof]> = async (_ctx, evidence, proof) => {
  recordStoryState({ kind: "proof", ...evidence, proof });
};

const cancelStoryStates: BrowserCommand<[]> = async (ctx) => {
  const frame = await ctx.frame();
  storyRequests.get(frame)?.controller.abort();
  const walk = walks.get(frame);
  if (!walk) return;
  await frame.evaluate(stopStateTimers);
  await walk.done;
};

export const checkCommands = { prepareStoryPointer, moveStoryPointer, parkStoryPointer, delayStoryStateResponse, beginStoryRequests, settleStoryRequests, endStoryRequests, beginStoryStates, hoverStoryState, parkStoryState, settleStoryState, endStoryStates, cancelStoryStates, recordStoryStatePlan, recordStoryStateProof };

declare module "vitest/browser" {
  interface BrowserCommands {
    prepareStoryPointer: () => Promise<void>;
    moveStoryPointer: (point: { x: number; y: number }) => Promise<void>;
    parkStoryPointer: () => Promise<void>;
    delayStoryStateResponse: (mode?: "after-remount" | "held") => Promise<void>;
    beginStoryRequests: () => Promise<void>;
    settleStoryRequests: () => Promise<void>;
    endStoryRequests: () => Promise<void>;
    beginStoryStates: () => Promise<void>;
    hoverStoryState: (point: { x: number; y: number }) => Promise<void>;
    parkStoryState: () => Promise<void>;
    settleStoryState: (scrolled?: boolean, inspect?: boolean) => Promise<boolean>;
    endStoryStates: () => Promise<void>;
    cancelStoryStates: () => Promise<void>;
    recordStoryStatePlan: (plan: StoryStatePlan) => Promise<void>;
    recordStoryStateProof: (evidence: StoryStateEvidence, proof: StateProof) => Promise<void>;
  }
}
