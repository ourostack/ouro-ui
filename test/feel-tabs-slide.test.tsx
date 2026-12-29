import { createRoot } from "react-dom/client";
import { expect, it, onTestFinished, vi } from "vitest";
import { commands, page } from "vitest/browser";
import { judgeSlidingIndicator, type Box, type IndicatorFrameSample } from "../feel/checks/sliding-indicator.ts";
import { Tabs } from "../registry/ouro/components/ouro/tabs/tabs.tsx";
import { act } from "../registry/ouro/lib/ouro/testing/act.ts";
import { holdFrames } from "../registry/ouro/lib/ouro/testing/frames.ts";

// Ouro Feel's sliding-indicator check on the real Tabs. The frames are the test's to step, so a busy machine cannot change
// what it finds.

const boxOf = (element: Element): Box => {
  const { x, y, width, height } = element.getBoundingClientRect();
  return { x, y, width, height };
};

it("Ouro Feel finds the line under Tabs still moving when another tab is chosen mid-slide, early or late in a frame", async () => {
  await page.viewport(1024, 800);
  await commands.emulateMedia({ reducedMotion: "no-preference" });
  const host = document.createElement("div");
  document.body.append(host);
  const root = createRoot(host);
  onTestFinished(async () => {
    await act(async () => root.unmount());
    host.remove();
  });
  const items = ["Ingredients", "Method", "Notes"].map((label) => ({ value: label, label, content: label }));
  for (const lateMs of [0, 8, 15]) {
    await act(async () => root.render(<Tabs key={lateMs} label="Recipe" items={items} />));
    const line = () => host.querySelector<HTMLElement>("[data-ouro-tabs-indicator]");
    await expect.poll(() => line()?.hidden).toBe(false);
    const indicator = line()!;
    const tabs = [...host.querySelectorAll<HTMLElement>('[role="tab"]')];
    const choose = (index: number) => act(async () => tabs[index]!.click());
    const held = holdFrames();
    const baselineIndicatorBox = boxOf(indicator);
    const frames: IndicatorFrameSample[] = [];
    const look = () => {
      held.step(16);
      frames.push({ frame: frames.length, atMs: performance.now(), box: boxOf(indicator), opacity: 1, visible: true });
    };
    await choose(1);
    for (let frame = 0; frame < 4; frame++) look();
    const retargetFrameIndex = frames.length;
    const clock = vi.spyOn(performance, "now").mockReturnValue(performance.now() + lateMs);
    await choose(2);
    clock.mockRestore();
    do look(); while (indicator.hasAttribute("data-ouro-settling"));
    look();
    held.release();
    const result = judgeSlidingIndicator([
      { id: "tabs", fromItemBox: boxOf(tabs[0]!), toItemBox: boxOf(tabs[2]!), baselineIndicatorBox, frames, retargetFrameIndex },
    ]);
    expect(result.findings).toEqual([]);
    expect(result.measures).toEqual({ slidingIndicatorJumps: 0, slidingIndicatorKeepsMoving: 0 });
  }
});
