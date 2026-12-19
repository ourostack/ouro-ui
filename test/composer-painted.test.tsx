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
  // A move three times its usual length, on a straight curve, so even WebKit's screencast, which sends fewer frames, paints
  // many of them part of the way.
  for (const [name, value] of [["--ouro-composer-border", "#000"], ["--ring", "#000"], ["--ouro-composer-focus-stroke", "transparent"], ["--ouro-duration-slow", "900ms"], ["--ouro-ease-drawer", "linear"]]) host.style.setProperty(name!, value!);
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
 * Where a block's top edge is down a column, in image rows: the first row past `from` that starts three rows darker than
 * `threshold` (so a one-pixel line, such as the frame's foot, is no block), with the rows on either side, against the block's
 * own level, giving the fraction of a row. Null when there is none.
 */
function blockTop(values: number[], from: number, bright: number, threshold: number): number | null {
  for (let i = Math.max(1, Math.ceil(from)); i < values.length - 2; i++) {
    if (values[i]! >= threshold || values[i + 1]! >= threshold || values[i + 2]! >= threshold) continue;
    // The block's own level, from the rows just inside it, so a dark pixel of the image's own noise sets no level.
    const dark = [...values.slice(i + 1, i + 5)].sort((a, b) => a - b)[1]!;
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

/**
 * A part to find down its own column: how bright what is above it is, how dark it must be, and where its top is at rest
 * before the press (the page's own reading), which the first frame must agree with, so the column finds the part itself.
 */
type Part = { x: number; bright: number; threshold: number; at: number };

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
  for (const name of names) {
    const found = tracked[0]!.parts[name] ?? null;
    const at = parts[name]!.at;
    const agrees = Number.isNaN(at) ? found === null : found !== null && Math.abs(found - at) <= 1.5;
    if (!agrees) throw new Error(`the first painted frame finds ${name} at ${found}, not at its top on the page, ${at} (${keep})`);
  }
  return { tracked, painted };
}

/** Runs frames until the clip's edge has gone `share` of the way, read from the page. */
async function until(frame: HTMLElement, share: number) {
  const inset = () => parseFloat(getComputedStyle(frame).getPropertyValue("--ouro-composer-inset")) || 0;
  const gap = parseFloat(frame.style.getPropertyValue("--ouro-composer-gap"));
  const start = inset();
  await expect.poll(async () => {
    await nextFrame();
    return Math.abs(inset() - start) / gap;
  }).toBeGreaterThanOrEqual(share);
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
    const top = (selector: string) => view.host.querySelector(selector)!.getBoundingClientRect();
    const actionsMark = top('[data-ouro-composer-body] span[style*="background"]');
    const parts = {
      text: { x: frameLeft + 140, bright: 255, threshold: 204, at: top("textarea").top },
      buttons: { x: actionsMark.left + 8, bright: 255, threshold: 64, at: actionsMark.top },
      context: { x: frameLeft + 420, bright: 255, threshold: 64, at: top('[data-ouro-composer-context] span[style*="background"]').top },
    };
    let stalled = 0;
    const { tracked } = await capture(view, parts, async () => {
      await expand();
      // A stall of a sixth of the move, once the edge is on its way.
      await until(view.frame(), 0.15);
      const start = performance.now();
      busy(150);
      stalled = performance.now() - start;
      await view.moves[0]!.playing;
    }, `stall-${direction}`);
    expect(stalled).toBeGreaterThanOrEqual(150);
    const results = strays(tracked, Object.keys(parts));
    // The frames saw the move: some of them with the edge part of the way.
    const moving = results.filter((frame) => frame.progress > 0 && frame.progress < 1);
    expect(moving.filter((frame) => frame.progress > 0.05 && frame.progress < 0.95).length).toBeGreaterThan(3);
    // A box at rest is drawn on whole pixels and one on its way at fractions of one, as is the ring along the clip's edge, so
    // each part's offset while it moves is read as a steady part, at most a pixel, and what strays from that, at most a
    // pixel in every frame: a part the compositor runs ahead of the clip strays by tens of pixels.
    const astray = Object.keys(parts).flatMap((name) => {
      const offs = moving.map((frame) => frame.off[name] ?? Number.NaN);
      const steady = offs.reduce((sum, off) => sum + off, 0) / offs.length;
      return [steady, ...offs.map((off) => off - steady)].some((value) => !within(value)) ? [{ name, steady, offs }] : [];
    });
    expect(astray, JSON.stringify(results)).toEqual([]);
  });

  it.each(twoDirections)("moves a quote and an attachment that arrive mid-way with the text in every painted frame as it %s", async (direction, startExpanded) => {
    const quote = { author: "A", excerpt: "B", avatar: mark(16, 16), onRemove: () => {} };
    // Expanded, the box holds more rows than the text has, so a collapse still has height to give up once they arrive.
    const composer = (arrived: boolean) => (
      <Composer
        label="Reply"
        defaultExpanded={startExpanded}
        expandedRows={7}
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
    // Before they arrive, the quote's and the attachment's columns find nothing (NaN): the frame's foot is no block.
    const parts = {
      text: { x: frameLeft + 140, bright: 255, threshold: 204, at: view.textarea().getBoundingClientRect().top },
      quote: { x: frameLeft + 34, bright: 255, threshold: 64, at: Number.NaN },
      attachment: { x: frameLeft + 76, bright: 255, threshold: 64, at: Number.NaN },
    };
    const { tracked } = await capture(view, parts, async () => {
      await expand();
      await until(view.frame(), 0.15);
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

  // Short lines that fit both widths: the text's box changes its width at once, and its letters stay where they are.
  const short = "Proofing times for Saturday's class:\nRye, three hours at room temperature.\nWhite, overnight in the fridge.";

  it.each([
    ["collapses", 640, true, long],
    ["expands", 640, false, long],
    ["collapses", 420, true, long],
    ["expands", 420, false, long],
  ] as const)("redraws long text that wraps differently at its two widths with no jump and no cut as it %s at %ipx", (direction, width, startExpanded, value) => rewraps(direction, width, startExpanded, value));

  it.each([
    ["collapses", 640, true, short],
    ["expands", 640, false, short],
  ] as const)("keeps the letters of short lines that fit both widths where they are, with no cut, as it %s at %ipx", (direction, width, startExpanded, value) => rewraps(direction, width, startExpanded, value));

  async function rewraps(direction: string, width: number, startExpanded: boolean, value: string) {
    const view = await render(
      <Composer
        label="Reply"
        defaultExpanded={startExpanded}
        toolbar={<span style={{ marginInlineStart: 200 }}>Tools</span>}
        defaultValue={value}
        style={{ background: "#a0a0a0", color: "#000", caretColor: "transparent" }}
        onSend={() => {}}
      />,
      width,
    );
    const before = view.textarea().getBoundingClientRect();
    const parts = { text: { x: before.left + 4, bright: 255, threshold: 208, at: before.top } };
    let after = before;
    const hostBox = view.host.getBoundingClientRect();
    const region = { x: before.left, y: hostBox.top, width: Math.max(before.width, view.frame().getBoundingClientRect().width - 2), height: hostBox.height };
    const { tracked, painted } = await capture(view, parts, async () => {
      await expand();
      after = view.textarea().getBoundingClientRect();
      await view.moves[0]!.playing;
    }, `rewrap-${direction}-${width}-${value.length}`, region);
    const first = tracked[0]!;
    const last = tracked.at(-1)!;
    const moving = tracked.filter((frame) => frame.edge !== first.edge && frame.edge !== last.edge);
    expect(moving.length).toBeGreaterThan(3);
    // No line is cut: the text's box starts under the clip's edge in every frame, and no letter reaches the two rows over the
    // frame's foot, where one that the foot cut would show.
    const inner = { left: 14, width: Math.min(before.width, after.width) - 28, height: Math.min(before.height, after.height) - 8 };
    const shotOf = (index: number) => {
      const shot = painted.frames[index]!.region!;
      return { shot, bytes: Uint8Array.from(atob(shot.data), (char) => char.charCodeAt(0)) };
    };
    const cut = tracked.flatMap((frame, index) => {
      const { shot, bytes } = shotOf(index);
      const foot = Math.round(frame.foot * painted.scale + painted.offset) - shot.top;
      let ink = 0;
      for (const r of [foot - 3, foot - 2]) {
        for (let c = Math.round(inner.left * painted.scale); c < Math.round((inner.left + inner.width) * painted.scale); c++) if ((bytes[r * shot.width + c] ?? 255) < 80) ink++;
      }
      const text = frame.parts.text ?? null;
      return text === null || text < frame.edge - 1 || ink > 0 ? [{ index, edge: frame.edge, foot: frame.foot, text, ink }] : [];
    });
    // Between any two frames, the words inside the text box, read from its top, change by less than a jump: a word that
    // moves to another line at once darkens or lightens whole letters in one frame, which stays so with the frame softened
    // over five pixels, where a box that moves by a fraction of a pixel, or a fade by one frame's step, does not.
    const size = { width: Math.round(inner.width * painted.scale), height: Math.floor(inner.height * painted.scale) };
    const softened = (index: number) => {
      const { shot, bytes } = shotOf(index);
      const top = Math.round(tracked[index]!.parts.text! * painted.scale + painted.offset) - shot.top + 4;
      const left = Math.round(inner.left * painted.scale);
      const read = (r: number, c: number) => bytes[(top + r) * shot.width + left + c] ?? 255;
      const out = new Float32Array(size.width * size.height);
      for (let r = 0; r < size.height; r++) {
        for (let c = 0; c < size.width; c++) {
          let sum = 0;
          for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) sum += read(r + dr, Math.min(size.width - 1, Math.max(0, c + dc)));
          out[r * size.width + c] = sum / 25;
        }
      }
      return out;
    };
    const jumps: { index: number; share: number }[] = [];
    let was = softened(0);
    for (let index = 1; index < tracked.length; index++) {
      const now = softened(index);
      let changed = 0;
      for (let i = 0; i < now.length; i++) if (Math.abs(now[i]! - was[i]!) > 40) changed++;
      if (changed / now.length > 0.01) jumps.push({ index, share: Math.round((changed / now.length) * 1000) / 1000 });
      was = now;
    }
    expect({ cut, jumps }).toEqual({ cut: [], jumps: [] });
  }
  // As a move ends, the content's box, cut by the clip's top edge, becomes its own box a pixel lower, under the frame's top border,
  // and the ring that drew that border hands it back to the frame: the rows along the top edge paint the same.
  it.each(twoDirections)("paints the rows along the box's top edge the same in the frame its move ends as in the frame before, as it %s", async (direction, startExpanded) => {
    const view = await render(<Composer label="Reply" defaultExpanded={startExpanded} toolbar={<span>Tools</span>} defaultValue={"One\nTwo\nThree"} onSend={() => {}} />, 640);
    // The corner block that makes a frame to paint goes to the page's corner, away from the rows read.
    Object.assign((view.host.firstElementChild as HTMLElement).style, { top: "0px", left: "0px" });
    const ring = view.host.querySelector<HTMLElement>("[data-ouro-composer-ring]")!;
    const own = () => [...view.frame().getAnimations({ subtree: true }), ...ring.getAnimations()].filter((animation) => animation instanceof CSSAnimation && animation.animationName.startsWith("ouro-composer-"));
    let held: number;
    let painted: PaintedFrames;
    await commands.paintedStart();
    try {
      await view.paint();
      await expand();
      await expect.poll(() => own().length > 0 && own().every((animation) => animation.startTime !== null)).toBe(true);
      // Every part of the move held where it ends, as its last frame draws it, then the move let end.
      for (const animation of own()) {
        animation.pause();
        animation.currentTime = animation.effect!.getComputedTiming().endTime as number;
      }
      await view.paint();
      await view.paint();
      held = await commands.paintedCount();
      for (const animation of own()) animation.finish();
      await view.moves[0]!.playing;
      await frames(2);
      await view.paint();
      await view.paint();
    } finally {
      // The two rows above the top edge, the edge and the two rows under it, between the rounded corners.
      const box = view.frame().getBoundingClientRect();
      const radius = parseFloat(getComputedStyle(view.frame()).borderTopLeftRadius);
      painted = await commands.paintedStop({ columns: [], region: { x: box.left + radius + 2, y: box.top - 2, width: box.width - 2 * radius - 4, height: 5 }, keep: `end-${direction}` });
    }
    const pixels = (index: number) => Uint8Array.from(atob(painted.frames[index]!.region!.data), (char) => char.charCodeAt(0));
    const last = pixels(held - 1);
    const rest = pixels(painted.frames.length - 1);
    // The edge itself is in the rows read: dark in both frames.
    expect(Math.min(...last)).toBeLessThan(64);
    // JPEG's own noise, where a block also holds a pixel that changed outside the rows, is a level or two.
    const most = last.reduce((worst, value, index) => Math.max(worst, Math.abs(value - rest[index]!)), 0);
    expect(most).toBeLessThanOrEqual(2);
  });
});
