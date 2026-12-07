import { useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commands, server, userEvent } from "vitest/browser";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { expectMotion, parseDuration } from "@/registry/ouro/lib/ouro/testing/motion";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

const roots: Root[] = [];
let hosts: HTMLElement[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) root.unmount();
  for (const host of hosts) host.remove();
  hosts = [];
  for (const sheet of sheets.splice(0)) sheet.remove();
});

const sheets: HTMLStyleElement[] = [];
function style(css: string) {
  const sheet = document.head.appendChild(document.createElement("style"));
  sheet.textContent = css;
  sheets.push(sheet);
  return sheet;
}

async function render(node: ReactNode) {
  const host = document.createElement("div");
  host.style.padding = "48px 24px";
  host.style.width = "480px";
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return {
    get edge() {
      return host.querySelector<HTMLElement>('[data-ouro-control="composer"][data-ouro-part="resize-edge"]')!;
    },
    get textarea() {
      return host.querySelector<HTMLTextAreaElement>("textarea")!;
    },
  };
}

const line = (textarea: HTMLElement) => parseFloat(getComputedStyle(textarea).lineHeight);
const offset = (textarea: HTMLElement) => {
  const style = getComputedStyle(textarea);
  return parseFloat(style.paddingTop) + parseFloat(style.paddingBottom) + parseFloat(style.borderTopWidth) + parseFloat(style.borderBottomWidth);
};
const height = (textarea: HTMLElement) => textarea.getBoundingClientRect().height;
const wholeLines = (textarea: HTMLElement) => (height(textarea) - offset(textarea)) / line(textarea);
const label = "Resize the reply box";

function edgePoint(edge: HTMLElement): [number, number] {
  edge.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
  const rect = edge.getBoundingClientRect();
  let x = rect.left + rect.width / 2;
  let y = rect.top + rect.height / 2;
  for (let view: Window = window; view !== view.parent; view = view.parent) {
    const frame = view.frameElement;
    if (!frame) throw new Error("The browser test frame is not accessible");
    frame.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
    const box = frame.getBoundingClientRect();
    x += box.left + frame.clientLeft;
    y += box.top + frame.clientTop;
  }
  return [x, y];
}

describe("Composer resizable edge", () => {
  it("is a focusable horizontal separator named by resizeLabel, with its range in px that refreshes on focus", async () => {
    const view = await render(<Composer label="Reply" resizable resizeLabel={label} rows={2} maxRows={6} onSend={() => {}} />);
    const edge = view.edge;
    expect(edge.getAttribute("role")).toBe("separator");
    expect(edge.getAttribute("aria-orientation")).toBe("horizontal");
    expect(edge.getAttribute("aria-label")).toBe(label);
    expect(edge.tabIndex).toBe(0);
    edge.focus();
    await expect.poll(() => Number(edge.getAttribute("aria-valuenow"))).toBeCloseTo(height(view.textarea), 0);
    expect(Number(edge.getAttribute("aria-valuemin"))).toBeCloseTo(2 * line(view.textarea) + offset(view.textarea), 0);
    expect(Number(edge.getAttribute("aria-valuemax"))).toBeGreaterThanOrEqual(6 * line(view.textarea) + offset(view.textarea) - 1);
    expect(edge.getAttribute("data-ouro-edge")).toBe("focus");
  });

  it("draws no edge unless resizable", async () => {
    const view = await render(<Composer label="Reply" onSend={() => {}} />);
    expect(view.edge).toBeNull();
  });

  it.skipIf(server.browser !== "chromium")("keeps a visible resting line and clears the drag highlight after the pointer leaves, including after keyboard focus", async () => {
    try {
      for (const [dark, reduced, context] of [[false, false, undefined], [true, true, "Out until Monday"]] as const) {
        await commands.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
        const view = await render(<Composer label="Reply" resizable context={context} rows={1} maxRows={6} onSend={() => {}} />);
        view.edge.closest<HTMLElement>("[data-ouro-composer-frame]")!.parentElement!.classList.toggle("dark", dark);
        const edge = view.edge;
        const base = edge.querySelector<HTMLElement>('[aria-hidden="true"].bg-input')!;
        const highlight = edge.querySelector<HTMLElement>('[data-ouro-part="resize-line"]')!;
        const frame = edge.closest<HTMLElement>("[data-ouro-composer-frame]")!;
        await commands.parkPointer();
        expect(base.getBoundingClientRect().height).toBe(1);
        expect(getComputedStyle(base).backgroundColor).toBe(getComputedStyle(frame).borderTopColor);
        expect(getComputedStyle(base).backgroundColor).not.toBe(getComputedStyle(frame).backgroundColor);
        expect(getComputedStyle(highlight).opacity).toBe("0");

        const [startX, startY] = edgePoint(edge);
        await commands.drag({ from: [startX, startY], to: [startX, startY - line(view.textarea)], steps: 6, durationMs: 200 });
        await commands.parkPointer();
        await expect.poll(() => getComputedStyle(highlight).opacity).toBe("0");
        expect(getComputedStyle(edge).outlineStyle).toBe("none");

        view.textarea.focus();
        await pressTab({ shift: true });
        expect(document.activeElement).toBe(edge);
        expect(edge.matches(":focus-visible")).toBe(true);
        expect(getComputedStyle(edge).outlineStyle).toBe("solid");
        expect(parseFloat(getComputedStyle(edge).outlineWidth)).toBeGreaterThan(0);

        const before = height(view.textarea);
        const [x, y] = edgePoint(edge);
        try {
          await commands.drag({ from: [x, y], to: [x, y - 2 * line(view.textarea)], steps: 6, durationMs: 200, hold: true });
          await expect.poll(() => parseFloat(getComputedStyle(highlight).opacity)).toBeGreaterThan(0);
        } finally {
          await commands.pointerPress({ action: "up" });
        }
        await expect.poll(() => height(view.textarea)).toBeGreaterThan(before);
        await commands.parkPointer();
        await expect.poll(() => getComputedStyle(highlight).opacity).toBe("0");
        expect(getComputedStyle(edge).outlineStyle).toBe("none");
        expect(getComputedStyle(base).opacity).toBe("1");
        view.textarea.focus();
        await pressTab({ shift: true });
        expect(document.activeElement).toBe(edge);
        expect(edge.matches(":focus-visible")).toBe(true);
        expect(getComputedStyle(edge).outlineStyle).toBe("solid");
      }
    } finally {
      await commands.emulateMedia({ reducedMotion: "no-preference" });
    }
  });

  it("moves a line with ArrowUp and ArrowDown, and to the smallest and largest with Home and End, reporting each", async () => {
    const onHeightChange = vi.fn();
    const view = await render(<Composer label="Reply" resizable resizeLabel={label} rows={1} maxRows={4} onHeightChange={onHeightChange} onSend={() => {}} />);
    view.edge.focus();
    await userEvent.keyboard("{ArrowUp}");
    await expect.poll(() => wholeLines(view.textarea)).toBeCloseTo(2, 1);
    await userEvent.keyboard("{ArrowUp}");
    await expect.poll(() => wholeLines(view.textarea)).toBeCloseTo(3, 1);
    expect(onHeightChange).toHaveBeenLastCalledWith(Math.round(3 * line(view.textarea) + offset(view.textarea)));
    await userEvent.keyboard("{ArrowDown}");
    await expect.poll(() => wholeLines(view.textarea)).toBeCloseTo(2, 1);
    await userEvent.keyboard("{End}");
    await expect.poll(() => wholeLines(view.textarea)).toBeGreaterThanOrEqual(4);
    await userEvent.keyboard("{Home}");
    await expect.poll(() => wholeLines(view.textarea)).toBeCloseTo(1, 1);
    expect(onHeightChange).toHaveBeenLastCalledWith(null);
  });

  it.skipIf(server.browser !== "chromium")("drags from the press with no threshold, snapping to whole lines that count the padding and border", async () => {
    const onHeightChange = vi.fn();
    const view = await render(<Composer label="Reply" resizable resizeLabel={label} rows={1} maxRows={6} onHeightChange={onHeightChange} onSend={() => {}} />);
    const [x, y] = edgePoint(view.edge);
    await commands.drag({ from: [x, y], to: [x, y - 2.4 * line(view.textarea)], steps: 6, durationMs: 200 });
    await expect.poll(() => wholeLines(view.textarea)).toBeCloseTo(3, 1);
    expect(onHeightChange).toHaveBeenCalledTimes(1);
    expect(onHeightChange).toHaveBeenCalledWith(Math.round(3 * line(view.textarea) + offset(view.textarea)));
  });

  it.skipIf(server.browser !== "chromium")("drags the resize edge when the browser test frame is offset and bordered", async () => {
    const frame = window.frameElement as HTMLIFrameElement | null;
    if (!frame) throw new Error("The browser test needs its iframe");
    const originalStyle = frame.style.cssText;
    frame.style.transform = "translate(80px, 80px)";
    frame.style.border = "7px solid transparent";
    try {
      const view = await render(<Composer label="Reply" resizable resizeLabel={label} rows={1} maxRows={6} onSend={() => {}} />);
      const [x, y] = edgePoint(view.edge);
      await commands.drag({ from: [x, y], to: [x, y - 2.4 * line(view.textarea)], steps: 6, durationMs: 200 });
      await expect.poll(() => wholeLines(view.textarea)).toBeCloseTo(3, 1);
    } finally {
      frame.style.cssText = originalStyle;
    }
  });

  it("takes its ceiling from tallest, the most the frame may be, and counts a context line in the frame", async () => {
    const frameHeight = (view: Awaited<ReturnType<typeof render>>) => view.textarea.closest<HTMLElement>("[data-ouro-composer-frame]")!.getBoundingClientRect().height;
    const view = await render(<Composer label="Reply" resizable resizeLabel={label} rows={1} maxRows={4} context={<span>Out until Monday</span>} tallest={(frame) => frame.getBoundingClientRect().height + 3 * line(view.textarea)} onSend={() => {}} />);
    const frame = view.textarea.closest<HTMLElement>("[data-ouro-composer-frame]")!;
    expect(frame.querySelector("[data-ouro-composer-context]")?.textContent).toBe("Out until Monday");
    const before = frameHeight(view);
    view.edge.focus();
    await userEvent.keyboard("{End}");
    await expect.poll(() => frameHeight(view)).toBeCloseTo(before + 3 * line(view.textarea), 0);
  });

  it("takes focus from a press on it, so the keys work straight after", async () => {
    const view = await render(<Composer label="Reply" resizable resizeLabel={label} rows={1} onSend={() => {}} />);
    await userEvent.click(view.edge);
    expect(document.activeElement).toBe(view.edge);
  });

  it("is named 'Resize the message box' unless the app names it", async () => {
    const view = await render(<Composer label="Reply" resizable onSend={() => {}} />);
    expect(view.edge.getAttribute("aria-label")).toBe("Resize the message box");
  });

  it("reads its floor from rows and its ceiling from maxRows, or from 60% of the window when that is taller", async () => {
    const tall = await render(<Composer label="Reply" resizable resizeLabel={label} rows={2} maxRows={50} onSend={() => {}} />);
    tall.edge.focus();
    const l = line(tall.textarea);
    const o = offset(tall.textarea);
    await expect.poll(() => tall.edge.getAttribute("aria-valuemin")).toBe(String(Math.round(2 * l + o)));
    expect(tall.edge.getAttribute("aria-valuemax")).toBe(String(Math.round(50 * l + o)));
    const short = await render(<Composer label="Reply" resizable resizeLabel={label} rows={1} maxRows={1} onSend={() => {}} />);
    short.edge.focus();
    await expect.poll(() => short.edge.getAttribute("aria-valuemax")).toBe(String(Math.floor(window.innerHeight * 0.6)));
  });

  it("leaves a controlled height to the app: a key reports the new height and the box stays until the app sets it", async () => {
    const onHeightChange = vi.fn();
    const view = await render(<Composer label="Reply" resizable resizeLabel={label} rows={1} height={100} onHeightChange={onHeightChange} onSend={() => {}} />);
    const before = height(view.textarea);
    view.edge.focus();
    await userEvent.keyboard("{ArrowUp}");
    await expect.poll(() => onHeightChange.mock.calls.length).toBe(1);
    expect(onHeightChange.mock.calls[0]![0]).toBeGreaterThan(before - 1);
    expect(height(view.textarea)).toBeCloseTo(before, 0);
  });

  it("counts a line as its font size and a half when the line height is normal, and its padding and borders in the offset", async () => {
    style("textarea { font-size: 20px; line-height: normal; border: solid 0 transparent; border-top-width: 3px; border-bottom-width: 5px; }");
    const view = await render(<Composer label="Reply" resizable resizeLabel={label} rows={2} maxRows={50} onSend={() => {}} />);
    view.edge.focus();
    const o = offset(view.textarea);
    expect(o).toBeGreaterThanOrEqual(8);
    await expect.poll(() => view.edge.getAttribute("aria-valuemin")).toBe(String(Math.round(2 * 30 + o)));
  });

  it.skipIf(server.browser !== "chromium")("follows the pointer while it drags, lands on release, and goes back to the floor with Home", async () => {
    const view = await render(<Composer label="Reply" resizable resizeLabel={label} rows={1} maxRows={8} onSend={() => {}} />);
    const [x, y] = edgePoint(view.edge);
    try {
      await commands.drag({ from: [x, y], to: [x, y - 3 * line(view.textarea)], steps: 6, durationMs: 200, hold: true });
      await expect.poll(() => wholeLines(view.textarea)).toBeCloseTo(4, 1);
    } finally {
      await commands.pointerPress({ action: "up" });
    }
    await expect.poll(() => wholeLines(view.textarea)).toBeCloseTo(4, 1);
    view.edge.focus();
    await userEvent.keyboard("{Home}");
    await expect.poll(() => wholeLines(view.textarea)).toBeCloseTo(1, 1);
  });

  it("reports null when released at its smallest", async () => {
    const onHeightChange = vi.fn();
    const view = await render(<Composer label="Reply" resizable resizeLabel={label} rows={1} defaultHeight={80} onHeightChange={onHeightChange} onSend={() => {}} />);
    view.edge.focus();
    await userEvent.keyboard("{Home}");
    await expect.poll(() => onHeightChange.mock.calls.at(-1)).toEqual([null]);
  });

  it("starts at defaultHeight", async () => {
    const first = await render(<Composer label="First" resizable resizeLabel={label} rows={1} onSend={() => {}} />);
    const l = line(first.textarea);
    const view = await render(<Composer label="Reply" resizable resizeLabel={label} rows={1} defaultHeight={Math.round(3 * l + offset(first.textarea))} onSend={() => {}} />);
    await expect.poll(() => wholeLines(view.textarea)).toBeCloseTo(3, 1);
  });

  it("counts from the text's new padding once it changes and the box is resized", async () => {
    const view = await render(<Composer label="Reply" resizable resizeLabel={label} rows={1} onSend={() => {}} />);
    const l = line(view.textarea);
    view.edge.focus();
    style(`textarea { --ouro-text-area-py: ${parseFloat(getComputedStyle(view.textarea).paddingTop) + l / 2}px; }`);
    await userEvent.keyboard("{ArrowUp}");
    await expect.poll(() => wholeLines(view.textarea)).toBeCloseTo(2, 1);
  });

  it("holds a controlled height on the nearest whole line, and follows the app's value", async () => {
    let set: (value: number | null) => void = () => {};
    function Controlled() {
      const [value, setValue] = useState<number | null>(null);
      set = setValue;
      return <Composer label="Reply" resizable resizeLabel={label} rows={1} height={value} onHeightChange={setValue} onSend={() => {}} />;
    }
    const view = await render(<Controlled />);
    await act(async () => set(Math.round(4 * line(view.textarea) + offset(view.textarea)) + 3));
    await expect.poll(() => wholeLines(view.textarea)).toBeCloseTo(4, 1);
    view.edge.focus();
    await userEvent.keyboard("{ArrowDown}");
    await expect.poll(() => wholeLines(view.textarea)).toBeCloseTo(3, 1);
  });

  it("drops the drag highlight at once when a drag ends with the pointer off the edge, and fades again after the pointer re-enters", async () => {
    const view = await render(<Composer label="Reply" resizable resizeLabel={label} rows={1} maxRows={6} onSend={() => {}} />);
    const lineEl = view.edge.querySelector<HTMLElement>('[data-ouro-part="resize-line"]')!;
    view.edge.setAttribute("data-dragging", "");
    await expect.poll(() => getComputedStyle(lineEl).opacity).toBe("1");
    view.edge.removeAttribute("data-dragging");
    const rect = view.edge.getBoundingClientRect();
    await act(async () => {
      view.edge.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 7, clientX: rect.left + 4, clientY: rect.bottom + 40 }));
    });
    expect(getComputedStyle(lineEl).opacity).toBe("0");
    expect(view.edge.getAttribute("data-released")).toBe("");
    await act(async () => {
      // React derives onPointerEnter from pointerover, so a native pointerenter event never reaches it.
      view.edge.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerId: 7 }));
    });
    expect(view.edge.hasAttribute("data-released")).toBe(false);
  });

  it.each([
    ["inside", 0.5, 0.5, false],
    ["on its start edge", 0, 0.5, false],
    ["on its end edge", 1, 0.5, true],
    ["on its top edge", 0.5, 0, false],
    ["on its bottom edge", 0.5, 1, true],
    ["past its start edge", -0.01, 0.5, true],
    ["past its end edge", 1.01, 0.5, true],
    ["above it", 0.5, -0.01, true],
  ])("marks a drag released only when it ends outside the edge's box: %s", async (_name, x, y, released) => {
    const view = await render(<Composer label="Reply" resizable resizeLabel={label} rows={1} maxRows={6} onSend={() => {}} />);
    const rect = view.edge.getBoundingClientRect();
    const clientX = rect.left + x * rect.width + (x < 0 ? -1 : x > 1 ? 1 : 0);
    const clientY = rect.top + y * rect.height + (y < 0 ? -1 : y > 1 ? 1 : 0);
    await act(async () => {
      view.edge.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, pointerId: 7, clientX, clientY }));
    });
    expect(view.edge.hasAttribute("data-released")).toBe(released);
  });

  it("fades its line in on a drag with opacity only, at rest and with reduced motion", async () => {
    const view = await render(<Composer label="Reply" resizable resizeLabel={label} rows={1} maxRows={6} onSend={() => {}} />);
    const fast = parseDuration(getComputedStyle(document.documentElement).getPropertyValue("--ouro-duration-fast"));
    const lineEl = view.edge.querySelector<HTMLElement>('[data-ouro-part="resize-line"]')!;
    expect(getComputedStyle(lineEl).opacity).toBe("0");
    try {
      for (const reduced of [false, true]) {
        await commands.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
        view.edge.setAttribute("data-ouro-edge", "drag");
        view.edge.setAttribute("data-dragging", "");
        await expectMotion(lineEl, { stem: "composer", state: "data-dragging", properties: { opacity: fast }, reduced });
        view.edge.removeAttribute("data-dragging");
        view.edge.removeAttribute("data-ouro-edge");
        await expect.poll(() => getComputedStyle(lineEl).opacity).toBe("0");
      }
    } finally {
      await commands.emulateMedia({ reducedMotion: "no-preference" });
    }
  });
});
