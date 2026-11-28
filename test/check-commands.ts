import type { BrowserCommand } from "vitest/node";
import { walkStates, type StateDriver } from "../registry/ouro/check/state-check.ts";

type StoryStateDriver = Omit<StateDriver, "hover" | "park"> & { flush: () => Promise<void> };

declare global {
  interface Window {
    __ouroCheckStoryDriver?: StoryStateDriver;
  }
}

const walkStoryStates: BrowserCommand<[]> = async (ctx) => {
  const frame = await ctx.frame();
  const element = await frame.frameElement();
  const box = await element.boundingBox();
  if (!box) throw new Error("Ouro check: the test frame has no visible box");
  const border = await element.evaluate((el) => ({ x: el.clientLeft, y: el.clientTop }));
  const flush = () => frame.evaluate(() => window.__ouroCheckStoryDriver!.flush());
  await walkStates({
    targets: () => frame.evaluate(() => window.__ouroCheckStoryDriver!.targets()),
    remember: () => frame.evaluate(() => window.__ouroCheckStoryDriver!.remember()),
    point: (ref) => frame.evaluate((ref) => window.__ouroCheckStoryDriver!.point(ref), ref),
    hover: async ({ x, y }) => {
      await ctx.page.mouse.move(box.x + border.x + x, box.y + border.y + y);
      await flush();
    },
    focus: (ref) => frame.evaluate((ref) => window.__ouroCheckStoryDriver!.focus(ref), ref),
    capture: (target, state) => frame.evaluate(
      ({ target, state }) => window.__ouroCheckStoryDriver!.capture(target, state),
      { target, state },
    ),
    changes: () => frame.evaluate(() => window.__ouroCheckStoryDriver!.changes()),
    finish: (ref) => frame.evaluate((ref) => window.__ouroCheckStoryDriver!.finish(ref), ref),
    inspect: (target, state, changes, context) => frame.evaluate(
      ({ target, state, changes, context }) => window.__ouroCheckStoryDriver!.inspect(target, state, changes, context),
      { target, state, changes, context },
    ),
    park: async () => {
      await ctx.page.mouse.move(-1, -1);
      await flush();
    },
    restore: () => frame.evaluate(() => window.__ouroCheckStoryDriver!.restore()),
  });
};

export const checkCommands = { walkStoryStates };

declare module "vitest/browser" {
  interface BrowserCommands {
    walkStoryStates: () => Promise<void>;
  }
}
