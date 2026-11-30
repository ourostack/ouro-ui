import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { BrowserCommand } from "vitest/node";
import { movePointer, parkPointer, pointerSettlement, watchShadowRoots } from "../registry/ouro/check/pointer.ts";
import { settleStateActivity, watchStateRequests } from "../registry/ouro/check/state-requests.ts";
import { settleStatePaint, walkStates, type StateDriver, type StatePartition } from "../registry/ouro/check/state-check.ts";
import { pauseStateTimers, startStateTimers, stopStateTimers } from "../registry/ouro/check/state-timers.ts";
import type { StoryStateEvidence, StoryStatePlan, StoryStateRecord } from "./story-state-evidence.ts";

export type StoryStateDriver = Omit<StateDriver, "hover" | "park" | "available"> & Required<Pick<StateDriver, "available" | "rebase">> & { settle: () => Promise<void>; cancelled: () => boolean };

const offsets = new WeakMap<object, { x: number; y: number }>();
const walks = new WeakMap<object, { done: Promise<void> }>();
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

const walkStoryStates: BrowserCommand<[StatePartition?, StoryStateEvidence?]> = async (ctx, partition, evidence) => {
  const frame = await ctx.frame();
  if (walks.has(frame)) throw new Error("Ouro check: a story state walk is already running");
  const requests = storyRequests.get(frame);
  if (!requests) throw new Error("Ouro check: start watching story requests before walking states");
  const { controller, watcher } = requests;
  let finish!: () => void;
  const done = new Promise<void>((resolve) => { finish = resolve; });
  walks.set(frame, { done });
  try {
    const offset = offsets.get(frame);
    if (!offset) throw new Error("Ouro check: prepare the story pointer before walking states");
    const driver = await frame.evaluateHandle(() => {
      const value = (window as unknown as { __ouroCheckStoryDriver?: StoryStateDriver }).__ouroCheckStoryDriver;
      if (!value) throw new Error("Ouro check: the story state driver is not installed");
      return value;
    });
    try {
      if (await driver.evaluate((value) => value.cancelled())) controller.abort();
      controller.signal.throwIfAborted();
      const shadow = await watchShadowRoots(ctx.page);
      const pointer = pointerSettlement();
      let timers = false;
      try {
        await frame.evaluate(startStateTimers);
        timers = true;
        const settle = async () => {
          await pointer.settle();
          await settleStateActivity(
            () => driver.evaluate((value) => value.settle()),
            watcher,
            () => frame.evaluate(pauseStateTimers),
            controller.signal,
          );
        };
        const proof = await walkStates({
          batchedTargets: true,
          checkedRestore: true,
          targets: () => driver.evaluate((value) => value.targets()),
          available: (ref) => driver.evaluate((value, name) => value.available(name), ref),
          prepare: (target, state, visibleOnly) => driver.evaluate((value, args) => value.prepare(args.target, args.state, args.visibleOnly), { target, state, visibleOnly }),
          beginFocus: () => driver.evaluate((value) => value.beginFocus()),
          endFocus: (refresh) => driver.evaluate((value, refreshTargets) => value.endFocus(refreshTargets), refresh),
          beginHover: () => driver.evaluate((value) => value.beginHover()),
          endHover: () => driver.evaluate((value) => value.endHover()),
          rebase: () => driver.evaluate((value) => value.rebase()),
          point: (ref, visibleOnly) => driver.evaluate((value, args) => value.point(args.ref, args.visibleOnly), { ref, visibleOnly }),
          hover: async ({ x, y }) => { await movePointer(ctx.page, offset.x + x, offset.y + y); pointer.moved(); },
          settle,
          inspect: async (target, state, context, relative, _fast, judge, discoverBefore, observePaint, scrolled, after) => {
            if (state === "hover" && scrolled) pointer.moved();
            await settle();
            const fast = await shadow.safe();
            return driver.evaluate(
              (value, args) => value.inspect(args.target, args.state, args.context, args.relative, args.fast, args.judge, args.discoverBefore, args.observePaint, args.scrolled, args.after),
              { target, state, context, relative, fast, judge, discoverBefore, observePaint, scrolled, after },
            );
          },
          park: async () => { await parkPointer(ctx.page); pointer.moved(); },
          restore: (keepScroll, refreshTargets) => driver.evaluate((value, args) => value.restore(args.keepScroll, args.refreshTargets), { keepScroll, refreshTargets }),
        }, controller.signal, partition);
        if (evidence) {
          if (!proof) throw new Error("Ouro check: a story state visit has no partition evidence");
          recordStoryState({ kind: "proof", ...evidence, proof });
        }
      } finally {
        try {
          if (timers) await frame.evaluate(stopStateTimers);
        } finally {
          try {
            await parkPointer(ctx.page, true);
          } finally {
            await shadow.close();
          }
        }
      }
    } finally {
      await driver.dispose();
    }
  } finally {
    walks.delete(frame);
    finish();
  }
};

const cancelStoryStates: BrowserCommand<[]> = async (ctx) => {
  const frame = await ctx.frame();
  storyRequests.get(frame)?.controller.abort();
  const walk = walks.get(frame);
  if (!walk) return;
  await frame.evaluate(stopStateTimers);
  await walk.done;
};

export const checkCommands = { prepareStoryPointer, moveStoryPointer, parkStoryPointer, delayStoryStateResponse, beginStoryRequests, settleStoryRequests, endStoryRequests, walkStoryStates, cancelStoryStates, recordStoryStatePlan };

declare module "vitest/browser" {
  interface BrowserCommands {
    prepareStoryPointer: () => Promise<void>;
    moveStoryPointer: (point: { x: number; y: number }) => Promise<void>;
    parkStoryPointer: () => Promise<void>;
    delayStoryStateResponse: (mode?: "after-remount" | "held") => Promise<void>;
    beginStoryRequests: () => Promise<void>;
    settleStoryRequests: () => Promise<void>;
    endStoryRequests: () => Promise<void>;
    walkStoryStates: (partition?: StatePartition, evidence?: StoryStateEvidence) => Promise<void>;
    cancelStoryStates: () => Promise<void>;
    recordStoryStatePlan: (plan: StoryStatePlan) => Promise<void>;
  }
}
