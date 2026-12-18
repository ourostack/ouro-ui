import type { CSSProperties, ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { commands, page } from "vitest/browser";
import { Composer, type ComposerMove } from "@/registry/ouro/components/ouro/composer/composer";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import type { PaintedColumn, PaintedFrames, PaintedRegion } from "./painted-frames-command";

// Composer's expand and collapse, read from the frames the browser painted (Playwright's screencast), not from the page's own
// clock: the clip's top edge and the parts that ride it are found by their brightness down columns of each frame, and each
// frame is checked on its own, so a part the compositor moves while the main thread, and with it the clip, stands still shows
// up. Repository-only: it uses this repository's painted-frame commands. Runs in Chromium and WebKit.

const roots: Root[] = [];
const hosts: HTMLElement[] = [];
afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  for (const host of hosts.splice(0)) host.remove();
});
beforeAll(() => page.viewport(720, 560));
afterAll(() => page.viewport(414, 896));

const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
const frames = async (count: number) => {
  for (let i = 0; i < count; i++) await nextFrame();
};
const busy = (ms: number) => {
  const until = performance.now() + ms;
  while (performance.now() < until) Math.random();
};

/** A black block, which the frames find by its top edge. */
const mark = (width: number, height: number, style: CSSProperties = {}) => <span style={{ display: "block", width, height, background: "#000", ...style }} />;
/** The text box filled grey, its words grey too, so its top edge is one step from the white card in every column. */
const greyText = { background: "#999", color: "#999", caretColor: "transparent" } as const;

/** A box at the foot of a white host, its edge black and its focus ring and outline off, so the clip's edge is its one black line. */
async function render(node: ReactNode, width: number) {
  const host = document.createElement("div");
  Object.assign(host.style, { width: `${width}px`, height: "520px", boxSizing: "border-box", padding: "16px", display: "flex", flexDirection: "column", justifyContent: "flex-end", background: "#fff" });
  for (const [name, value] of [["--ouro-composer-border", "#000"], ["--ring", "#000"], ["--ouro-composer-focus-stroke", "transparent"]]) host.style.setProperty(name!, value!);
  const sentinel = document.createElement("div");
  Object.assign(sentinel.style, { position: "absolute", width: "6px", height: "6px", background: "#fff" });
  host.append(sentinel);
  const mount = document.createElement("div");
  host.append(mount);
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(mount);
  roots.push(root);
  await act(async () => root.render(node));
  await frames(2);
  const moves: ComposerMove[] = [];
  host.addEventListener("ouro-composer-move", (event) => moves.push((event as CustomEvent<ComposerMove>).detail));
  return {
    host,
    moves,
    rerender: (next: ReactNode) => act(async () => root.render(next)),
    frame: () => host.querySelector<HTMLElement>("[data-ouro-composer-frame]")!,
    textarea: () => host.querySelector<HTMLTextAreaElement>("textarea")!,
    /** Paints one more frame, by flipping a corner block, and waits for the screencast to have one more. */
    async paint() {
      const seen = await commands.paintedCount();
      sentinel.style.background = sentinel.style.background === "rgb(0, 0, 0)" ? "#fff" : "#000";
      await expect.poll(() => commands.paintedCount()).toBeGreaterThan(seen);
    },
  };
}

const expand = () => act(async () => document.querySelector<HTMLButtonElement>('[data-ouro-control="composer"][data-ouro-part="expand"]')!.click());

/** How dark a row is between a bright and a dark level: 0 to 1. */
const cover = (value: number, bright: number, dark: number) => Math.min(1, Math.max(0, (bright - value) / (bright - dark)));

/**
 * Where a block's top edge is down a column, in image rows: the first row past `from` more than half as dark as the block
 * (its own darkest row a little below), with the rows on either side giving the fraction of a row. Null when none is.
 */
function blockTop(values: number[], from: number, bright: number, threshold: number): number | null {
  for (let i = Math.max(1, Math.ceil(from)); i < values.length; i++) {
    if (values[i]! >= threshold) continue;
    const dark = Math.min(...values.slice(i, i + 4));
    return i - cover(values[i - 1]!, bright, dark) + (1 - cover(values[i]!, bright, dark));
  }
  return null;
}

/** Where a one-pixel line's top is down a column: the centre of its darkness, a row up. Null when there is none. */
function lineTop(values: number[], bright: number): number | null {
  const first = values.findIndex((value) => value < bright / 2);
  if (first < 0) return null;
  let weight = 0;
  let sum = 0;
  for (let r = Math.max(0, first - 1); r <= Math.min(values.length - 1, first + 1); r++) {
    const c = cover(values[r]!, bright, 0);
    weight += c;
    sum += c * r;
  }
  return sum / weight;
}

/** Where a one-pixel line's top is, reading up a column from its foot. */
function lineBottom(values: number[], bright: number): number | null {
  const top = lineTop([...values].reverse(), bright);
  return top === null ? null : values.length - 1 - top;
}

interface Tracked {
  /** The clip's edge (the black line along it), in CSS px down the test frame. */
  edge: number;
  /** The frame's foot. */
  foot: number;
  /** Each tracked part's top, in CSS px, or null where it was not drawn. */
  parts: Record<string, number | null>;
}

/** The column through the middle of the frame, which finds its edge and foot, and one column per part, with how to find its top. */
type Part = { x: number; bright: number; threshold: number };

async function capture(view: Awaited<ReturnType<typeof render>>, parts: Record<string, Part>, run: () => Promise<void>, keep: string, region?: PaintedRegion) {
  const hostBox = view.host.getBoundingClientRect();
  const frameBox = view.frame().getBoundingClientRect();
  const column = (x: number): PaintedColumn => ({ x, from: hostBox.top, to: hostBox.bottom });
  await commands.paintedStart();
  let painted: PaintedFrames;
  try {
    await view.paint();
    await run();
    await frames(2);
    await view.paint();
  } finally {
    painted = await commands.paintedStop({ columns: [column(frameBox.left + frameBox.width / 2), ...Object.values(parts).map((part) => column(part.x))], ...(region ? { region } : {}), keep });
  }
  const css = (row: number, top: number) => (row + top - painted.offset) / painted.scale;
  const names = Object.keys(parts);
  const tracked = painted.frames.map(({ columns: [middle, ...rest] }): Tracked => {
    const edge = lineTop(middle!.values, 255);
    const foot = lineBottom(middle!.values, 255);
    if (edge === null || foot === null) throw new Error(`a painted frame has no edge or foot in the frame's middle column (${keep})`);
    return {
      edge: css(edge, middle!.top),
      foot: css(foot, middle!.top),
      parts: Object.fromEntries(
        names.map((name, i) => {
          const { bright, threshold } = parts[name]!;
          // Every column starts on the same row, so a row of one is the same row of the others; the search starts just under the edge.
          const top = blockTop(rest[i]!.values, edge + 2 * painted.scale, bright, threshold);
          return [name, top === null ? null : css(top, rest[i]!.top)];
        }),
      ),
    };
  });
  return { tracked, painted };
}

/**
 * How far each part strays, in each frame, from where it would be if it kept in step with the clip's edge: from its offset
 * below the edge in the first frame (before the press) to its offset in the last (at rest), in proportion to how far the
 * edge has gone between those two frames' places.
 */
function strays(tracked: Tracked[], names: string[]) {
  const first = tracked[0]!;
  const last = tracked.at(-1)!;
  const span = last.edge - first.edge;
  return tracked.map((frame, index) => {
    const progress = (frame.edge - first.edge) / span;
    return {
      index,
      progress,
      off: Object.fromEntries(
        names.map((name) => {
          const now = frame.parts[name];
          const start = first.parts[name]! - first.edge;
          const end = last.parts[name]! - last.edge;
          return [name, now === null || now === undefined ? null : now - frame.edge - (start + (end - start) * progress)];
        }),
      ),
    };
  });
}

const within = (value: number | null) => value !== null && Math.abs(value) <= 1;

describe("Composer's expand and collapse, in painted frames", () => {
  const twoDirections = [
    ["collapses", true],
    ["expands", false],
  ] as const;

  it.each(twoDirections)("keeps its text, its buttons and its context in step with the clip's edge in every painted frame when the main thread stalls as it %s", async (direction, startExpanded) => {
    const view = await render(
      <Composer
        label="Reply"
        defaultExpanded={startExpanded}
        toolbar={<span style={{ marginInlineStart: 200 }}>Tools</span>}
        context={mark(16, 6, { marginInlineStart: 400 })}
        actions={mark(16, 16)}
        defaultValue={"One\nTwo\nThree"}
        style={greyText}
        onSend={() => {}}
      />,
      640,
    );
    const frameLeft = view.frame().getBoundingClientRect().left;
    const actionsMark = view.host.querySelector<HTMLElement>('[data-ouro-composer-body] span[style*="background"]')!.getBoundingClientRect();
    const parts = {
      text: { x: frameLeft + 140, bright: 255, threshold: 204 },
      buttons: { x: actionsMark.left + 8, bright: 255, threshold: 64 },
      context: { x: frameLeft + 420, bright: 255, threshold: 64 },
    };
    let stalled = 0;
    const { tracked } = await capture(view, parts, async () => {
      await expand();
      await frames(3);
      const start = performance.now();
      busy(150);
      stalled = performance.now() - start;
      await view.moves[0]!.playing;
    }, `stall-${direction}`);
    expect(stalled).toBeGreaterThanOrEqual(150);
    const results = strays(tracked, Object.keys(parts));
    // The frames saw the move: some of them with the edge part of the way.
    expect(results.filter((frame) => frame.progress > 0.05 && frame.progress < 0.95).length).toBeGreaterThan(3);
    const astray = results.filter((frame) => !Object.values(frame.off).every(within));
    expect(astray, JSON.stringify(results)).toEqual([]);
  });

  it.each(twoDirections)("moves a quote and an attachment that arrive mid-way with the text in every painted frame as it %s", async (direction, startExpanded) => {
    const quote = { author: "A", excerpt: "B", avatar: mark(16, 16), onRemove: () => {} };
    const composer = (arrived: boolean) => (
      <Composer
        label="Reply"
        defaultExpanded={startExpanded}
        toolbar={<span style={{ marginInlineStart: 200 }}>Tools</span>}
        defaultValue={"One\nTwo\nThree"}
        style={greyText}
        quote={arrived ? quote : undefined}
        attachments={arrived ? mark(16, 16, { marginInlineStart: 60 }) : undefined}
        onSend={() => {}}
      />
    );
    const view = await render(composer(false), 640);
    const frameLeft = view.frame().getBoundingClientRect().left;
    const parts = {
      text: { x: frameLeft + 140, bright: 255, threshold: 204 },
      quote: { x: frameLeft + 34, bright: 255, threshold: 64 },
      attachment: { x: frameLeft + 76, bright: 255, threshold: 64 },
    };
    const { tracked } = await capture(view, parts, async () => {
      await expand();
      await frames(4);
      await view.rerender(composer(true));
      await view.moves[0]!.playing;
    }, `arrive-${direction}`);
    const last = tracked.at(-1)!;
    // Once they are drawn, the quote and the attachment sit where they rest beside the text, in every frame.
    const arrived = tracked.filter((frame) => frame.parts.attachment !== null);
    expect(arrived.length).toBeGreaterThan(3);
    expect(arrived.filter((frame) => frame.edge !== last.edge).length, "frames with the edge still moving after they arrived").toBeGreaterThan(1);
    const offsets = arrived.map((frame) => ({
      quote: frame.parts.quote === null ? null : frame.parts.quote! - frame.parts.text! - (last.parts.quote! - last.parts.text!),
      attachment: frame.parts.attachment! - frame.parts.text! - (last.parts.attachment! - last.parts.text!),
    }));
    expect(offsets.filter((offset) => !within(offset.attachment) || (offset.quote !== null && !within(offset.quote))), JSON.stringify(offsets)).toEqual([]);
    // And the text goes on with the edge from where the arrival left it to where it rests.
    const from = arrived[0]!;
    const span = last.edge - from.edge;
    const off = arrived.map((frame) => {
      const progress = span === 0 ? 1 : (frame.edge - from.edge) / span;
      const start = from.parts.text! - from.edge;
      const end = last.parts.text! - last.edge;
      return frame.parts.text! - frame.edge - (start + (end - start) * progress);
    });
    expect(off.filter((value) => !within(value)), JSON.stringify(off)).toEqual([]);
  });

  const long = "The quick brown fox jumps over the lazy dog, then naps in the warm afternoon sun by the river. ".repeat(3).trim();

  it.each([
    ["collapses", true, 640],
    ["expands", false, 640],
    ["collapses", true, 420],
    ["expands", false, 420],
  ] as const)("redraws long text that wraps differently at its two widths with no jump and no cut as it %s at %ipx", async (direction, startExpanded, width) => {
    const view = await render(
      <Composer
        label="Reply"
        defaultExpanded={startExpanded}
        toolbar={<span style={{ marginInlineStart: 200 }}>Tools</span>}
        defaultValue={long}
        style={{ background: "#a0a0a0", color: "#000", caretColor: "transparent" }}
        onSend={() => {}}
      />,
      width,
    );
    const before = view.textarea().getBoundingClientRect();
    const parts = { text: { x: before.left + 4, bright: 255, threshold: 208 } };
    let after = before;
    const region = { x: before.left, y: view.host.getBoundingClientRect().top, width: before.width, height: view.host.getBoundingClientRect().height };
    const { tracked, painted } = await capture(view, parts, async () => {
      await expand();
      after = view.textarea().getBoundingClientRect();
      await view.moves[0]!.playing;
    }, `rewrap-${direction}-${width}`, region);
    // The text box keeps inside the box, under its edge and over its foot, in every frame the edge moves in.
    const moving = tracked.filter((frame) => frame.edge !== tracked[0]!.edge && frame.edge !== tracked.at(-1)!.edge);
    expect(moving.length).toBeGreaterThan(3);
    const cut = moving.filter((frame) => frame.parts.text === null || frame.parts.text < frame.edge - 1 || frame.parts.text + after.height > frame.foot + 1);
    expect(cut.map((frame) => ({ edge: frame.edge, foot: frame.foot, text: frame.parts.text, height: after.height }))).toEqual([]);
    // Between any two frames, the words inside the text box, read from its top, change by less than a jump: a word that
    // moves to another line at once turns pixels from the box's grey to black, or back, in one frame.
    const inner = { left: 14, width: Math.min(before.width, after.width) - 28, height: Math.min(before.height, after.height) - 8 };
    const rows = (index: number) => {
      const shot = painted.frames[index]!.region!;
      const bytes = Uint8Array.from(atob(shot.data), (char) => char.charCodeAt(0));
      const top = Math.round(tracked[index]!.parts.text! * painted.scale + painted.offset) - shot.top + 4;
      const read: number[] = [];
      for (let r = 0; r < Math.floor(inner.height * painted.scale); r++) {
        for (let c = Math.round(inner.left * painted.scale); c < Math.round((inner.left + inner.width) * painted.scale); c++) read.push(bytes[(top + r) * shot.width + c] ?? 255);
      }
      return read;
    };
    const jumps: { index: number; share: number }[] = [];
    for (let index = 1; index < tracked.length; index++) {
      const [was, now] = [rows(index - 1), rows(index)];
      const changed = now.filter((value, i) => Math.abs(value - was[i]!) > 100).length / now.length;
      if (changed > 0.005) jumps.push({ index, share: Math.round(changed * 1000) / 1000 });
    }
    expect(jumps).toEqual([]);
  });
});
