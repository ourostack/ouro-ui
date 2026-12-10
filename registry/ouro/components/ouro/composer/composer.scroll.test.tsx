import { createRoot, type Root } from "react-dom/client";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
const hosts: HTMLElement[] = [];

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const host of hosts.splice(0)) host.remove();
});

async function render(node: ReactNode, dir: "ltr" | "rtl" = "ltr") {
  const host = document.createElement("div");
  host.style.cssText = "width:480px;padding:24px";
  host.dir = dir;
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  await expect.poll(() => host.querySelector("textarea, [data-ouro-composer-editor][data-lexical-editor]")).not.toBeNull();
  const text = host.querySelector<HTMLElement>("textarea, [data-ouro-composer-editor]")!;
  const thumb = host.querySelector<HTMLElement>('[data-slot="composer-scroll-thumb"]')!;
  return { host, text, thumb, root };
}

const lines = (count: number) => Array.from({ length: count }, (_, line) => `Line ${line + 1}`).join("\n");
const frame = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

/** Where the thumb sits along the text's track: its top and bottom, past the text's top padding, and the track's length. */
function along(text: HTMLElement, thumb: HTMLElement) {
  const style = getComputedStyle(text);
  const box = text.getBoundingClientRect();
  const top = box.top + text.clientTop + parseFloat(style.paddingTop);
  const track = text.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
  const at = thumb.getBoundingClientRect();
  return { start: at.top - top, end: at.bottom - top, track, size: at.height };
}

describe("Composer scroll thumb", () => {
  it.each(["plain", "rich"] as const)("shows a thumb beside %s text only while it runs past the box, sized and placed by the scroll, with no scrollbar of the browser's own", async (format) => {
    const { text, thumb, root } = await render(<Composer label="Reply" format={format} maxRows={3} defaultValue={lines(2)} onSend={() => {}} />);
    await frame();
    expect(thumb.hidden).toBe(true);
    await act(async () => root.render(<Composer label="Reply" format={format} maxRows={3} value={lines(12)} onSend={() => {}} />));
    await expect.poll(() => thumb.hidden).toBe(false);
    await frame();
    expect(getComputedStyle(thumb).display).not.toBe("none");
    expect(text.offsetWidth - text.clientWidth - parseFloat(getComputedStyle(text).borderLeftWidth) - parseFloat(getComputedStyle(text).borderRightWidth)).toBe(0);
    // A test browser may hide its scrollbars of itself, so the text says outright that it draws none, and keeps its scroll from passing on to the page.
    expect(getComputedStyle(text).scrollbarWidth).toBe("none");
    expect(getComputedStyle(text).overscrollBehaviorY).toBe("contain");
    const top = along(text, thumb);
    expect(top.start).toBeCloseTo(0, 0);
    // As long as the share of the words in view, but never shorter than a line, so a long draft's thumb can still be seen.
    expect(top.size).toBeCloseTo(Math.max(top.track * (text.clientHeight / text.scrollHeight), parseFloat(getComputedStyle(text).lineHeight)), 0);
    expect(top.size).toBeLessThan(top.track * 0.6);
    // Halfway down the words, the thumb is halfway down its track.
    text.scrollTop = (text.scrollHeight - text.clientHeight) / 2;
    await frame();
    const middle = along(text, thumb);
    expect(middle.start).toBeCloseTo((middle.track - middle.size) / 2, 0);
    text.scrollTop = text.scrollHeight;
    await frame();
    const bottom = along(text, thumb);
    expect(bottom.end).toBeCloseTo(bottom.track, 0);
    const box = text.getBoundingClientRect();
    const at = thumb.getBoundingClientRect();
    expect(at.right).toBeLessThanOrEqual(box.right);
    expect(box.right - at.right).toBeLessThan(6);
    expect(at.width).toBeCloseTo(4, 1);
    await act(async () => root.render(<Composer label="Reply" format={format} maxRows={3} value={lines(1)} onSend={() => {}} />));
    await expect.poll(() => thumb.hidden).toBe(true);
  });

  it("shrinks the thumb as words go in above the ones in view, with no scroll or resize to say so", async () => {
    const { text, thumb } = await render(<Composer label="Reply" maxRows={3} defaultValue={lines(8)} onSend={() => {}} />);
    await expect.poll(() => thumb.hidden).toBe(false);
    await frame();
    const was = thumb.getBoundingClientRect().height;
    text.focus();
    (text as HTMLTextAreaElement).setSelectionRange(0, 0);
    // Words that wrap onto a line or two, so the caret stays in view and nothing scrolls. They go in as one edit, as a paste
    // does, with the input a keystroke fires: typed a key at a time they take most of the test's budget on a loaded runner.
    await act(async () => void document.execCommand("insertText", false, "More words go in at the top of the draft here ".repeat(2)));
    expect(text.scrollTop).toBe(0);
    await expect.poll(() => thumb.getBoundingClientRect().height).toBeLessThan(was - 1);
  });

  it("keeps the thumb at the text's inline end in a right-to-left page", async () => {
    const { text, thumb } = await render(<Composer label="Reply" maxRows={3} defaultValue={lines(12)} onSend={() => {}} />, "rtl");
    await expect.poll(() => thumb.hidden).toBe(false);
    await frame();
    const box = text.getBoundingClientRect();
    const at = thumb.getBoundingClientRect();
    expect(at.left).toBeGreaterThanOrEqual(box.left);
    expect(at.left - box.left).toBeLessThan(6);
  });
});
