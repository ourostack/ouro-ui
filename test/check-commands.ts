import type { BrowserCommand } from "vitest/node";
import { movePointer, watchShadowRoots } from "../registry/ouro/check/pointer.ts";
import { walkStates, type StateDriver } from "../registry/ouro/check/state-check.ts";

export type StoryStateDriver = Omit<StateDriver, "hover" | "park"> & { settle: () => Promise<void> };

const offsets = new WeakMap<object, { x: number; y: number }>();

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
  const offset = offsets.get(frame);
  if (!offset) throw new Error("Ouro check: prepare the story pointer before walking states");
  const driver = await frame.evaluateHandle(() => {
    const value = (window as unknown as { __ouroCheckStoryDriver?: StoryStateDriver }).__ouroCheckStoryDriver;
    if (!value) throw new Error("Ouro check: the story state driver is not installed");
    return value;
  });
  try {
    const shadow = await watchShadowRoots(ctx.page);
    try {
      await walkStates({
      targets: () => driver.evaluate((value) => value.targets()),
      prepare: (target, state) => driver.evaluate((value, args) => value.prepare(args.target, args.state), { target, state }),
      beginFocus: () => driver.evaluate((value) => value.beginFocus()),
      endFocus: () => driver.evaluate((value) => value.endFocus()),
      beginHover: () => driver.evaluate((value) => value.beginHover()),
      endHover: () => driver.evaluate((value) => value.endHover()),
      point: (ref) => driver.evaluate((value, name) => value.point(name), ref),
      hover: ({ x, y }) => movePointer(ctx.page, offset.x + x, offset.y + y),
      inspect: async (target, state, context, relative) => {
        await driver.evaluate((value) => value.settle());
        const fast = state === "hover" && await shadow.safe();
        return driver.evaluate(
          (value, args) => value.inspect(args.target, args.state, args.context, args.relative, args.fast),
          { target, state, context, relative, fast },
        );
      },
      park: () => ctx.page.mouse.move(-1, -1),
      restore: () => driver.evaluate((value) => value.restore()),
      });
    } finally {
      await shadow.close();
    }
  } finally {
    await driver.dispose();
  }
};

export const checkCommands = { prepareStoryPointer, moveStoryPointer, parkStoryPointer, walkStoryStates };

declare module "vitest/browser" {
  interface BrowserCommands {
    prepareStoryPointer: () => Promise<void>;
    moveStoryPointer: (point: { x: number; y: number }) => Promise<void>;
    parkStoryPointer: () => Promise<void>;
    walkStoryStates: () => Promise<void>;
  }
}
