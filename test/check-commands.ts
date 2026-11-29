import type { BrowserCommand } from "vitest/node";
import { movePointer, watchShadowRoots } from "../registry/ouro/check/pointer.ts";
import { walkStates, type StateDriver } from "../registry/ouro/check/state-check.ts";

export type StoryStateDriver = Omit<StateDriver, "hover" | "park"> & { settle: () => Promise<void>; cancelled: () => boolean };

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

const walkStoryStates: BrowserCommand<[]> = async (ctx) => {
  const frame = await ctx.frame();
  if (walks.has(frame)) throw new Error("Ouro check: a story state walk is already running");
  const controller = new AbortController();
  let finish!: () => void;
  const done = new Promise<void>((resolve) => { finish = resolve; });
  walks.set(frame, { controller, done });
  const profile: Record<string, { calls: number; ms: number }> = {};
  const trace: unknown[] = [];
  const timed = async <T>(name: string, operation: () => Promise<T>): Promise<T> => {
    const start = performance.now();
    try { return await operation(); }
    finally {
      const sample = profile[name] ??= { calls: 0, ms: 0 };
      sample.calls++;
      sample.ms += performance.now() - start;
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
    try {
      if (await driver.evaluate((value) => value.cancelled())) controller.abort();
      controller.signal.throwIfAborted();
      const shadow = await watchShadowRoots(ctx.page);
      try {
        await walkStates({
          targets: () => timed("targets", () => driver.evaluate((value) => value.targets())),
          prepare: async (target, state) => {
            const result = await timed(`prepare ${state}`, () => driver.evaluate((value, args) => value.prepare(args.target, args.state), { target, state }));
            if (trace.length < 60 && result.changes?.revealed) trace.push({ phase: "prepare", state, target: target.element, point: result.point, focused: result.focused });
            return result;
          },
          beginFocus: () => timed("beginFocus", () => driver.evaluate((value) => value.beginFocus())),
          endFocus: () => timed("endFocus", () => driver.evaluate((value) => value.endFocus())),
          beginHover: () => timed("beginHover", () => driver.evaluate((value) => value.beginHover())),
          endHover: () => timed("endHover", () => driver.evaluate((value) => value.endHover())),
          point: (ref) => driver.evaluate((value, name) => value.point(name), ref),
          hover: ({ x, y }) => timed("hover", () => movePointer(ctx.page, offset.x + x, offset.y + y)),
          inspect: async (target, state, context, relative) => {
            await timed("settle", () => driver.evaluate((value) => value.settle()));
            const fast = await timed("shadow", () => shadow.safe());
            const result = await timed(`inspect ${state}`, () => driver.evaluate(
              (value, args) => value.inspect(args.target, args.state, args.context, args.relative, args.fast),
              { target, state, context, relative, fast },
            ));
            if (trace.length < 60 && result.revealed) trace.push({ phase: "inspect", state, target: target.element, context, changes: result });
            return result;
          },
          park: () => ctx.page.mouse.move(-1, -1),
          restore: () => timed("restore", () => driver.evaluate((value) => value.restore())),
        }, controller.signal);
      } finally {
        await shadow.close();
      }
    } finally {
      await driver.dispose();
    }
  } finally {
    if (process.env.OURO_CHECK_PROFILE === "1") console.log("Ouro state profile", JSON.stringify(profile), JSON.stringify(trace));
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
    walkStoryStates: () => Promise<void>;
    cancelStoryStates: () => Promise<void>;
  }
}
