import { writeFile } from "node:fs/promises";
import type { BrowserCommand } from "vitest/node";

const offsets = new WeakMap<object, { x: number; y: number }>();

const prepareStoryPointer: BrowserCommand<[]> = async (ctx) => {
  const frame = await ctx.frame();
  const element = await frame.frameElement();
  const box = await element.boundingBox();
  if (!box) throw new Error("Ouro check: the test frame has no visible box");
  const border = await element.evaluate((el) => ({ x: el.clientLeft, y: el.clientTop }));
  offsets.set(frame, { x: box.x + border.x, y: box.y + border.y });
};

const moveStoryPointer: BrowserCommand<[{ x: number; y: number }]> = async (ctx, point) => {
  const offset = offsets.get(await ctx.frame());
  if (!offset) throw new Error("Ouro check: prepare the story pointer before moving it");
  await ctx.page.mouse.move(offset.x + point.x, offset.y + point.y);
};

const parkStoryPointer: BrowserCommand<[]> = async (ctx) => {
  await ctx.page.mouse.move(-1, -1);
};

const writeCheckFindings: BrowserCommand<[unknown]> = async (_ctx, findings) => {
  await writeFile(".tmp/clearance-findings.json", JSON.stringify(findings));
};

export const checkCommands = { prepareStoryPointer, moveStoryPointer, parkStoryPointer, writeCheckFindings };

declare module "vitest/browser" {
  interface BrowserCommands {
    prepareStoryPointer: () => Promise<void>;
    moveStoryPointer: (point: { x: number; y: number }) => Promise<void>;
    parkStoryPointer: () => Promise<void>;
    writeCheckFindings: (findings: unknown) => Promise<void>;
  }
}
