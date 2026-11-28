import type { BrowserCommand } from "vitest/node";

const moveCheckPointer: BrowserCommand<[{ x: number; y: number }]> = async (ctx, { x, y }) => {
  const frame = await ctx.frame();
  const element = await frame.frameElement();
  const box = await element.boundingBox();
  if (!box) throw new Error("Ouro check: the test frame has no visible box");
  const border = await element.evaluate((el) => ({ x: el.clientLeft, y: el.clientTop }));
  await ctx.page.mouse.move(box.x + border.x + x, box.y + border.y + y);
};

export const checkCommands = { moveCheckPointer };

declare module "vitest/browser" {
  interface BrowserCommands {
    moveCheckPointer: (point: { x: number; y: number }) => Promise<void>;
  }
}
