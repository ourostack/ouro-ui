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
  const timings = new Map<string, { count: number; ms: number }>();
  const paths = new Map<string, { count: number; ms: number }>();
  const measured = async <T>(name: string, work: () => Promise<T>): Promise<T> => {
    if (!profile) return work();
    const start = performance.now();
    try { return await work(); }
    finally {
      const current = timings.get(name) ?? { count: 0, ms: 0 };
      current.count++;
      current.ms += performance.now() - start;
      timings.set(name, current);
    }
  };
  let initial = "";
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
      try {
        await walkStates({
          batchedTargets: true,
          targets: async () => {
            const targets = await measured("targets", () => driver.evaluate((value) => value.targets()));
            if (profile && !initial) initial = JSON.stringify({ total: targets.length, focus: targets.filter((target) => target.focus).length, rows: targets.filter((target) => target.row).length, overlays: targets.filter((target) => target.overlay).length });
            return targets;
          },
          available: (ref) => driver.evaluate((value, name) => value.available(name), ref),
          prepare: (target, state, visibleOnly) => measured(`prepare:${state}`, () => driver.evaluate((value, args) => value.prepare(args.target, args.state, args.visibleOnly), { target, state, visibleOnly })),
          beginFocus: () => measured("beginFocus", () => driver.evaluate((value) => value.beginFocus())),
          endFocus: (refresh) => driver.evaluate((value, refreshTargets) => value.endFocus(refreshTargets), refresh),
          beginHover: () => measured("beginHover", () => driver.evaluate((value) => value.beginHover())),
          endHover: () => driver.evaluate((value) => value.endHover()),
          rebase: () => driver.evaluate((value) => value.rebase()),
          point: (ref, visibleOnly) => driver.evaluate((value, args) => value.point(args.ref, args.visibleOnly), { ref, visibleOnly }),
          hover: ({ x, y }) => movePointer(ctx.page, offset.x + x, offset.y + y),
          settle: () => driver.evaluate((value) => value.settle()),
          inspect: async (target, state, context, relative, _fast, judge, discoverBefore, observePaint, scrolled) => {
            await driver.evaluate((value) => value.settle());
            const fast = await shadow.safe();
            const start = performance.now();
            try {
              return await measured(`inspect:${state}:${judge === false ? "discover" : "judge"}:depth${context.length}:scroll${Boolean(scrolled)}`, () => driver.evaluate(
                (value, args) => value.inspect(args.target, args.state, args.context, args.relative, args.fast, args.judge, args.discoverBefore, args.observePaint, args.scrolled),
                { target, state, context, relative, fast, judge, discoverBefore, observePaint, scrolled },
              ));
            } finally {
              if (profile) {
                const key = context[0] ?? `${state} of ${target.element}`;
                const current = paths.get(key) ?? { count: 0, ms: 0 };
                current.count++;
                current.ms += performance.now() - start;
                paths.set(key, current);
              }
            }
          },
          park: () => ctx.page.mouse.move(-1, -1),
          restore: (keepScroll, refreshTargets) => driver.evaluate((value, args) => value.restore(args.keepScroll, args.refreshTargets), { keepScroll, refreshTargets }),
        }, controller.signal, partition);
      } finally {
        await shadow.close();
      }
    } finally {
      await driver.dispose();
    }
  } finally {
    if (profile) process.stderr.write(`OURO_CHECK_PROFILE ${JSON.stringify({ initial, timings: Object.fromEntries(timings), paths: [...paths].sort((a, b) => b[1].ms - a[1].ms).slice(0, 20) })}\n`);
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
