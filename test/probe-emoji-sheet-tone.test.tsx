import { composeStories } from "@storybook/react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import * as stories from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker.stories";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// Probe only (lane-wip): can the skin tone row of EmojiPicker/Sheet be opened, after a settled open and right after a
// reopen, as the motion sweep presses it? Each case fails with what it saw.

const { Sheet } = composeStories(stories);
let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(async () => {
  await act(async () => root?.unmount());
  host?.remove();
  await page.viewport(1280, 800);
});

const skinTone = () => document.querySelector<HTMLElement>('[data-ouro-part="skin-tone"]');
const tones = () => document.querySelectorAll('[data-ouro-part="tone"]').length;
const running = () => document.getAnimations().filter((animation) => animation.playState === "running" && animation.effect?.getComputedTiming().iterations !== Infinity).length;
const box = (element: Element | null) => {
  const rect = element?.getBoundingClientRect();
  return rect ? `${Math.round(rect.x)},${Math.round(rect.y)} ${Math.round(rect.width)}x${Math.round(rect.height)}` : "none";
};
const state = () => `skin-tone ${box(skinTone())} expanded=${skinTone()?.getAttribute("aria-expanded")}, tones ${tones()}, sheet ${box(document.querySelector('[data-ouro-control="sheet"][data-ouro-part="content"]'))}, running ${running()}`;

async function open(width: number, height: number) {
  await page.viewport(width, height);
  host = document.body.appendChild(document.createElement("div"));
  host.dataset["storyProbe"] = "";
  root = createRoot(host);
  await act(async () => root!.render(<Sheet />));
  await userEvent.click(host.querySelector("button")!);
  await expect.poll(() => skinTone()).not.toBeNull();
  await expect.poll(() => running()).toBe(0);
}

async function waitFor(check: () => boolean, ms: number): Promise<boolean> {
  const start = performance.now();
  while (performance.now() - start < ms) {
    if (check()) return true;
    await new Promise((done) => requestAnimationFrame(done));
  }
  return check();
}

describe.each([[900, 700], [390, 844]])("EmojiPicker/Sheet at %ix%i", (width, height) => {
  it("opens the tone row on a press once the sheet has settled", async () => {
    await open(width, height);
    const before = state();
    await commands.pointerPress({ selector: '[data-ouro-part="skin-tone"]', action: "click" });
    const opened = await waitFor(() => tones() === 6, 1500);
    expect(opened, `before: ${before}; after: ${state()}`).toBe(true);
  });

  it("opens the tone row on a press right after the sheet reopens", async () => {
    await open(width, height);
    await userEvent.click(document.querySelector<HTMLElement>('[data-ouro-part="emoji"]')!);
    await expect.poll(() => skinTone()).toBeNull();
    await expect.poll(() => running()).toBe(0);
    await commands.pointerPress({ selector: "[data-story-probe] button >> nth=0", action: "click" });
    await expect.poll(() => skinTone()).not.toBeNull();
    const before = state();
    await commands.pointerPress({ selector: '[data-ouro-part="skin-tone"]', action: "click" });
    const opened = await waitFor(() => tones() === 6, 1500);
    expect(opened, `at the press: ${before}; after: ${state()}`).toBe(true);
  });

  it("keeps the tone row open after three presses at once, as the motion sweep presses", async () => {
    await open(width, height);
    const presses: string[] = [];
    for (let press = 0; press < 3; press++) {
      await commands.pointerPress({ selector: '[data-ouro-part="skin-tone"]', action: "click" });
      presses.push(state());
    }
    const opened = await waitFor(() => tones() === 6, 1500);
    expect(opened, presses.join(" | ")).toBe(true);
  });
});
