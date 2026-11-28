import type { BrowserCommand } from "vitest/node";
import { appendFile, writeFile } from "node:fs/promises";
import { walkStates, type StateDriver } from "../registry/ouro/check/state-check.ts";
import type { PageIssue } from "../registry/ouro/check/size-check.ts";

type StoryStateDriver = Omit<StateDriver, "hover" | "park">;

declare global {
  interface Window {
    __ouroCheckStoryDriver?: StoryStateDriver;
    __ouroCheckStoryFindings?: { rest: PageIssue[]; states: PageIssue[] };
  }
}

const walkStoryStates: BrowserCommand<[]> = async (ctx) => {
  const started = Date.now();
  const profile: Record<string, { count: number; ms: number }> = {};
  const changes = { none: 0, ring: 0, full: 0, revealed: 0 };
  const timed = async <T,>(name: string, callback: () => Promise<T>): Promise<T> => {
    const start = Date.now();
    try { return await callback(); } finally {
      const entry = profile[name] ??= { count: 0, ms: 0 };
      entry.count++;
      entry.ms += Date.now() - start;
    }
  };
  let visits = 0;
  const frame = await ctx.frame();
  const element = await frame.frameElement();
  const box = await element.boundingBox();
  if (!box) throw new Error("Ouro check: the test frame has no visible box");
  const border = await element.evaluate((el) => ({ x: el.clientLeft, y: el.clientTop }));
  await walkStates({
    targets: () => timed("targets", () => frame.evaluate(() => window.__ouroCheckStoryDriver!.targets())),
    prepare: (target, state) => timed(`prepare-${state}`, () => frame.evaluate(
      ({ target, state }) => window.__ouroCheckStoryDriver!.prepare(target, state),
      { target, state },
    )),
    point: (ref) => timed("point", () => frame.evaluate((ref) => window.__ouroCheckStoryDriver!.point(ref), ref)),
    hover: ({ x, y }) => timed("hover", () => ctx.page.mouse.move(box.x + border.x + x, box.y + border.y + y)),
    inspect: async (target, state, context) => {
      const result = await timed(`inspect-${state}`, () => frame.evaluate(
        ({ target, state, context }) => window.__ouroCheckStoryDriver!.inspect(target, state, context),
        { target, state, context },
      ));
      if (result.layout || result.paint) changes.full++;
      else if (result.ring) changes.ring++;
      else changes.none++;
      if (result.revealed) changes.revealed++;
      if (++visits % 20 === 0) {
        await appendFile(".tmp/clearance-profile.jsonl", `${JSON.stringify({ elapsed: Date.now() - started, target, state, profile, changes })}\n`);
        const found = await frame.evaluate(() => window.__ouroCheckStoryFindings!);
        await writeFile(".tmp/clearance-findings.json", JSON.stringify([...found.rest, ...found.states]));
      }
      return result;
    },
    park: () => timed("park", () => ctx.page.mouse.move(-1, -1)),
    restore: () => timed("restore", () => frame.evaluate(() => window.__ouroCheckStoryDriver!.restore())),
  });
  await appendFile(".tmp/clearance-profile.jsonl", `${JSON.stringify({ elapsed: Date.now() - started, complete: true, profile })}\n`);
};

const writeCheckFindings: BrowserCommand<[unknown]> = async (_ctx, findings) => {
  await writeFile(".tmp/clearance-findings.json", JSON.stringify(findings));
};

export const checkCommands = { walkStoryStates, writeCheckFindings };

declare module "vitest/browser" {
  interface BrowserCommands {
    walkStoryStates: () => Promise<void>;
    writeCheckFindings: (findings: unknown) => Promise<void>;
  }
}
