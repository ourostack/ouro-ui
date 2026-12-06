import { createRoot, type Root } from "react-dom/client";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { expectMotion, expectNoMotion, parseDuration } from "@/registry/ouro/lib/ouro/testing/motion";

const roots: Root[] = [];
const hosts: HTMLElement[] = [];

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const host of hosts.splice(0)) host.remove();
});

async function render(node: ReactNode) {
  const host = document.createElement("div");
  host.style.cssText = "width:480px;padding:24px";
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  const frame = host.querySelector<HTMLElement>("[data-ouro-composer-frame]")!;
  const textarea = host.querySelector<HTMLTextAreaElement>("textarea")!;
  return { host, frame, textarea, send: host.querySelector<HTMLButtonElement>('[data-ouro-part="send"]')! };
}

/**
 * Runs `change`, sampling the frame's painted height once per frame, until a frame after its easing ended. Each read is taken
 * just after the frame is drawn: a read inside the frame's own callback comes before the resize observer that starts the
 * easing, and forces a layout the page never paints.
 */
async function sampled(frame: HTMLElement, change: () => Promise<void>) {
  const samples: Array<{ height: number; growing: boolean }> = [];
  let sampling = true;
  const loop = () =>
    setTimeout(() => {
      samples.push({ height: frame.getBoundingClientRect().height, growing: frame.hasAttribute("data-growing") });
      if (sampling) requestAnimationFrame(loop);
    });
  requestAnimationFrame(loop);
  await expect.poll(() => samples.length).toBeGreaterThan(1);
  const before = samples.length;
  await change();
  await expect.poll(() => samples.slice(before).some((sample) => sample.growing)).toBe(true);
  await expect.poll(() => frame.hasAttribute("data-growing")).toBe(false);
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  sampling = false;
  // A read between the change and the frame that draws it lays the page out early, before the resize observer that starts
  // the easing has run, so it sees a height the page never paints; the frames drawn start where the easing does.
  const after = samples.slice(before);
  return [samples[before - 1]!, ...after.slice(after.findIndex((sample) => sample.growing))].map((sample) => sample.height);
}

describe("Composer height", () => {
  it("eases the frame's height to a new line, and takes it at once with reduced motion", async () => {
    const { frame, textarea } = await render(<Composer label="Reply" defaultValue="First line" onSend={() => {}} />);
    const base = parseDuration(getComputedStyle(document.documentElement).getPropertyValue("--ouro-duration-base"));
    try {
      for (const reduced of [false, true]) {
        await commands.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
        textarea.focus();
        textarea.setSelectionRange(textarea.value.length, textarea.value.length);
        // Checked the moment the frame takes the state: with reduced motion it lasts a single frame.
        const checked = new Promise<void>((resolve, reject) => {
          const watch = new MutationObserver(() => {
            if (!frame.hasAttribute("data-growing")) return;
            watch.disconnect();
            const check = reduced
              ? expectNoMotion(frame, { stem: "composer", state: "data-growing", reduced })
              : expectMotion(frame, { stem: "composer", state: "data-growing", properties: { height: base }, reduced });
            check.then(resolve, reject);
          });
          watch.observe(frame, { attributes: true, attributeFilter: ["data-growing"] });
        });
        await userEvent.keyboard("{Shift>}{Enter}{/Shift}");
        await checked;
        await expect.poll(() => frame.hasAttribute("data-growing")).toBe(false);
        expect(frame.style.overflow).toBe("");
        expect(frame.style.justifyContent).toBe("");
      }
    } finally {
      await commands.emulateMedia({ reducedMotion: "no-preference" });
    }
  });

  it("grows one way from the old height to the new one over several frames as a line comes, and shrinks the same way as a send clears it", async () => {
    const { frame, textarea, send } = await render(<Composer label="Reply" onSend={() => {}} />);
    const oneLine = frame.getBoundingClientRect().height;
    await userEvent.click(textarea);
    await userEvent.keyboard("One");
    for (const [change, grows] of [[() => userEvent.keyboard("{Shift>}{Enter}{/Shift}Two{Shift>}{Enter}{/Shift}Three"), true], [() => userEvent.click(send), false]] as const) {
      const heights = await sampled(frame, async () => void (await change()));
      const first = heights[0]!;
      const last = heights.at(-1)!;
      expect(Math.abs(last - first)).toBeGreaterThan(30);
      // At least two frames between the ends: it moved, rather than jumping to its new height.
      expect(heights.filter((height) => Math.abs(height - first) > 0.5 && Math.abs(height - last) > 0.5).length, heights.map((h) => h.toFixed(1)).join(" ")).toBeGreaterThanOrEqual(2);
      heights.slice(1).forEach((height, index) => expect(grows ? height - heights[index]! : heights[index]! - height, heights.map((h) => h.toFixed(1)).join(" ")).toBeGreaterThanOrEqual(-0.5));
    }
    expect(frame.getBoundingClientRect().height).toBeCloseTo(oneLine, 0);
    expect(document.activeElement).toBe(textarea);
  });

  it("stops growing at a share of the window, under maxRows, then scrolls", async () => {
    const was = [window.innerWidth, window.innerHeight] as const;
    await page.viewport(480, 400);
    try {
      const { frame, textarea } = await render(<Composer label="Reply" maxRows={30} onSend={() => {}} />);
      await userEvent.click(textarea);
      await userEvent.keyboard(Array.from({ length: 25 }, (_, line) => `Line ${line}`).join("{Shift>}{Enter}{/Shift}"));
      await expect.poll(() => frame.hasAttribute("data-growing")).toBe(false);
      expect(textarea.getBoundingClientRect().height).toBeLessThanOrEqual(400 * 0.4 + 0.5);
      expect(textarea.getBoundingClientRect().height).toBeGreaterThan(400 * 0.4 - parseFloat(getComputedStyle(textarea).lineHeight) - 0.5);
      expect(textarea.scrollHeight).toBeGreaterThan(textarea.clientHeight);
    } finally {
      await page.viewport(...was);
    }
  });
});
