import type { BrowserCommand } from "vitest/node";
import { movePointer, watchShadowRoots } from "../registry/ouro/check/pointer.ts";
import { walkStates, type StateDriver, type StatePartition } from "../registry/ouro/check/state-check.ts";

export type StoryStateDriver = Omit<StateDriver, "hover" | "park" | "available"> & Required<Pick<StateDriver, "available" | "rebase">> & { settle: () => Promise<void>; cancelled: () => boolean };

const offsets = new WeakMap<object, { x: number; y: number }>();
const walks = new WeakMap<object, { controller: AbortController; done: Promise<void> }>();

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

const walkStoryStates: BrowserCommand<[StatePartition?]> = async (ctx, partition) => {
  const frame = await ctx.frame();
  if (walks.has(frame)) throw new Error("Ouro check: a story state walk is already running");
  const controller = new AbortController();
  let finish!: () => void;
  const done = new Promise<void>((resolve) => { finish = resolve; });
  walks.set(frame, { controller, done });
  const profile = process.env.OURO_CHECK_PROFILE === "1";
  const timings = new Map<string, { count: number; ms: number; slowest: number }>();
  const measured = async <T>(name: string, work: () => Promise<T>): Promise<T> => {
    if (!profile) return work();
    const start = performance.now();
    try { return await work(); }
    finally {
      const duration = performance.now() - start;
      const prior = timings.get(name) ?? { count: 0, ms: 0, slowest: 0 };
      timings.set(name, { count: prior.count + 1, ms: prior.ms + duration, slowest: Math.max(prior.slowest, duration) });
    }
  };
  try {
    const offset = offsets.get(frame);
    if (!offset) throw new Error("Ouro check: prepare the story pointer before walking states");
    const driver = await frame.evaluateHandle(() => {
      const value = (window as unknown as { __ouroCheckStoryDriver?: StoryStateDriver }).__ouroCheckStoryDriver;
      if (!value) throw new Error("Ouro check: the story state driver is not installed");
      return value;
    });
    if (profile) await frame.evaluate(() => {
      const state = window as unknown as { __ouroCheckProfile?: Record<string, number>; __ouroCheckLayoutExamples?: unknown[] };
      state.__ouroCheckProfile = {};
      state.__ouroCheckLayoutExamples = [];
    });
    try {
      if (await driver.evaluate((value) => value.cancelled())) controller.abort();
      controller.signal.throwIfAborted();
      const shadow = await watchShadowRoots(ctx.page);
      try {
        await walkStates({
          batchedTargets: true,
          targets: () => measured("targets", () => driver.evaluate((value) => value.targets())),
          available: (ref) => measured("available", () => driver.evaluate((value, name) => value.available(name), ref)),
          prepare: (target, state, visibleOnly) => measured(`prepare:${state}`, () => driver.evaluate((value, args) => value.prepare(args.target, args.state, args.visibleOnly), { target, state, visibleOnly })),
          beginFocus: () => measured("beginFocus", () => driver.evaluate((value) => value.beginFocus())),
          endFocus: (refresh) => measured("endFocus", () => driver.evaluate((value, refreshTargets) => value.endFocus(refreshTargets), refresh)),
          beginHover: () => measured("beginHover", () => driver.evaluate((value) => value.beginHover())),
          endHover: () => measured("endHover", () => driver.evaluate((value) => value.endHover())),
          rebase: () => measured("rebase", () => driver.evaluate((value) => value.rebase())),
          point: (ref, visibleOnly) => measured("point", () => driver.evaluate((value, args) => value.point(args.ref, args.visibleOnly), { ref, visibleOnly })),
          hover: ({ x, y }) => measured("hover", () => movePointer(ctx.page, offset.x + x, offset.y + y)),
          settle: () => measured("settle", () => driver.evaluate((value) => value.settle())),
          inspect: async (target, state, context, relative, _fast, judge, discoverBefore, observePaint, scrolled) => {
            await measured("inspect:settle", () => driver.evaluate((value) => value.settle()));
            const fast = await measured("inspect:shadow", () => shadow.safe());
            return measured(`inspect:${state}:${judge === false ? "discover" : "judge"}:${fast ? "fast" : "full"}`, () => driver.evaluate(
              (value, args) => value.inspect(args.target, args.state, args.context, args.relative, args.fast, args.judge, args.discoverBefore, args.observePaint, args.scrolled),
              { target, state, context, relative, fast, judge, discoverBefore, observePaint, scrolled },
            ));
          },
          park: () => measured("park", () => ctx.page.mouse.move(-1, -1)),
          restore: (keepScroll, refreshTargets) => measured("restore", () => driver.evaluate((value, args) => value.restore(args.keepScroll, args.refreshTargets), { keepScroll, refreshTargets })),
        }, controller.signal, partition);
      } finally {
        await shadow.close();
      }
    } finally {
      await driver.dispose();
      if (profile) process.stderr.write(`OURO_CHECK_IN_PAGE ${JSON.stringify(await frame.evaluate(() => (window as unknown as { __ouroCheckProfile?: Record<string, number> }).__ouroCheckProfile))}\n`);
      if (profile) process.stderr.write(`OURO_CHECK_LAYOUT ${JSON.stringify(await frame.evaluate(() => (window as unknown as { __ouroCheckLayoutExamples?: unknown[] }).__ouroCheckLayoutExamples))}\n`);
    }
  } finally {
    if (profile) process.stderr.write(`OURO_CHECK_PROFILE ${JSON.stringify(Object.fromEntries(timings))}\n`);
    walks.delete(frame);
    finish();
  }
};

const cancelStoryStates: BrowserCommand<[]> = async (ctx) => {
  const walk = walks.get(await ctx.frame());
  if (!walk) return;
  walk.controller.abort();
  await walk.done;
};

export const checkCommands = { prepareStoryPointer, moveStoryPointer, parkStoryPointer, walkStoryStates, cancelStoryStates };

declare module "vitest/browser" {
  interface BrowserCommands {
    prepareStoryPointer: () => Promise<void>;
    moveStoryPointer: (point: { x: number; y: number }) => Promise<void>;
    parkStoryPointer: () => Promise<void>;
    walkStoryStates: (partition?: StatePartition) => Promise<void>;
    cancelStoryStates: () => Promise<void>;
  }
}
