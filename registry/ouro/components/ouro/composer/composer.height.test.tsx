import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { Composer, type ComposerMove } from "@/registry/ouro/components/ouro/composer/composer";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { watchLayoutReads } from "@/registry/ouro/lib/ouro/testing/layout-reads";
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
  const samples: Array<{ height: number; growing: boolean; foot: boolean }> = [];
  let sampling = true;
  // While it eases the frame shows its foot, the send button in it, and none of its words past its top edge.
  const showsItsFoot = () => {
    const box = frame.getBoundingClientRect();
    const above = document.elementFromPoint(box.left + box.width / 2, box.top - 2);
    return frame.querySelector('[data-ouro-part="send"]')!.getBoundingClientRect().bottom <= box.bottom + 0.5 && (above === null || !frame.contains(above));
  };
  const loop = () =>
    setTimeout(() => {
      const growing = frame.hasAttribute("data-growing");
      samples.push({ height: frame.getBoundingClientRect().height, growing, foot: !growing || showsItsFoot() });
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
  expect(after.filter((sample) => !sample.foot).map((sample) => sample.height.toFixed(1))).toEqual([]);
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

  /** Runs `change`, and gives back every value `data-growing` took on the frame while it ran, and a frame after. */
  async function growings(frame: HTMLElement, change: () => Promise<void>) {
    const values: string[] = [];
    const watch = new MutationObserver(() => {
      const value = frame.getAttribute("data-growing");
      if (value !== null) values.push(value);
    });
    watch.observe(frame, { attributes: true, attributeFilter: ["data-growing"] });
    await change();
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    await expect.poll(() => frame.hasAttribute("data-growing")).toBe(false);
    watch.disconnect();
    return values;
  }

  it("says which way it eases: grow for a line that comes, shrink for one that goes", async () => {
    const { frame, textarea } = await render(<Composer label="Reply" defaultValue="One" onSend={() => {}} />);
    textarea.focus();
    textarea.setSelectionRange(3, 3);
    expect(await growings(frame, () => userEvent.keyboard("{Shift>}{Enter}{/Shift}"))).toContain("grow");
    expect(await growings(frame, () => userEvent.keyboard("{Backspace}"))).toEqual(["shrink"]);
  });

  it("takes a new height at once when the width changes, when it expands, and from the resize edge's keys", async () => {
    const { host, frame, textarea } = await render(<Composer label="Reply" resizable defaultExpanded={false} defaultValue={"A sentence long enough to wrap onto a second line once the box is narrow"} onSend={() => {}} />);
    // The box has been on screen a few frames, as it has by the time a window is resized.
    for (let i = 0; i < 3; i++) await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    expect(await growings(frame, async () => void (host.style.width = "260px"))).toEqual([]);
    expect(await growings(frame, () => userEvent.click(host.querySelector<HTMLElement>('[data-ouro-part="expand"]')!))).toEqual([]);
    await expect.poll(() => frame.hasAttribute("data-ouro-moving")).toBe(false);
    expect(await growings(frame, () => userEvent.click(host.querySelector<HTMLElement>('[data-ouro-part="expand"]')!))).toEqual([]);
    await expect.poll(() => frame.hasAttribute("data-ouro-moving")).toBe(false);
    host.querySelector<HTMLElement>('[data-ouro-part="resize-edge"]')!.focus();
    expect(await growings(frame, () => userEvent.keyboard("{ArrowUp}"))).toEqual([]);
    expect(textarea.isConnected).toBe(true);
  });

  it("stops a line's easing when the box expands, so the move goes to the expanded box's own height", async () => {
    const { host, frame, textarea } = await render(<Composer label="Reply" defaultExpanded={false} defaultValue="One" onSend={() => {}} />);
    const moves: ComposerMove[] = [];
    host.addEventListener("ouro-composer-move", (event) => moves.push((event as CustomEvent<ComposerMove>).detail));
    textarea.focus();
    textarea.setSelectionRange(3, 3);
    // The expand is pressed the moment the line starts easing in.
    const easing = new Promise<void>((resolve) => {
      const watch = new MutationObserver(() => {
        if (!frame.hasAttribute("data-growing")) return;
        watch.disconnect();
        host.querySelector<HTMLElement>('[data-ouro-part="expand"]')!.click();
        resolve();
      });
      watch.observe(frame, { attributes: true, attributeFilter: ["data-growing"] });
    });
    await userEvent.keyboard("{Shift>}{Enter}{/Shift}");
    await act(async () => easing);
    expect(moves).toHaveLength(1);
    await moves[0]!.playing;
    expect(frame.getBoundingClientRect().height).toBeCloseTo(moves[0]!.to, 0);
    expect(frame.style.height).toBe("");
  });

  it("reads no height in a render that comes before the first frame has measured the box", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    // Both commits run now, one after the other, before the browser draws a frame.
    flushSync(() => root.render(<Composer label="Reply" value="One" onValueChange={() => {}} onSend={() => {}} />));
    const frame = host.querySelector<HTMLElement>("[data-ouro-composer-frame]")!;
    const reads = watchLayoutReads();
    flushSync(() => root.render(<Composer label="Reply" value="One more" onValueChange={() => {}} onSend={() => {}} />));
    reads.stop();
    await act(async () => {});
    // WebKit's textarea, which the browser cannot size by its content, reads its ancestors' scroll offsets as it measures (test/mount-reads.test.tsx says why).
    expect(reads.reads.filter(({ target, name }) => target === frame && name !== "scrollTop").map(({ name }) => name)).toEqual([]);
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
