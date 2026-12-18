import { mkdir, writeFile } from "node:fs/promises";
import type {} from "@vitest/browser-playwright";
import type { Page } from "playwright";
import type { BrowserCommand } from "vitest/node";

// The browser commands that read what the browser painted, frame by frame, from Playwright's screencast (Chromium and
// WebKit): a test starts one, does what it watches, and reads back the frames' brightness down the columns and over the
// region it names, in the test frame's own CSS pixels. Repository-only: vitest.config.ts registers them for the repository's
// own projects. With OURO_PAINTED_DIR set, each frame is also kept there as the JPEG the browser sent.

/** A column of the test frame to read, at `x`, from `from` down to `to`, in the frame's CSS pixels. */
export interface PaintedColumn {
  x: number;
  from: number;
  to: number;
}

/** A rectangle of the test frame to read whole, in its CSS pixels. */
export interface PaintedRegion {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The frames painted between `paintedStart` and `paintedStop`, in the order they were drawn. Each column is the brightness
 * (0 to 255) of the image's rows from `top` down; image row `r` spans CSS y `(r - offset) / scale` to `(r + 1 - offset) / scale`.
 * A region is its rows of brightness, `width` image pixels each, from its own top row, as base64.
 */
export interface PaintedFrames {
  scale: number;
  offset: number;
  frames: { at: number; columns: { top: number; values: number[] }[]; region?: { top: number; left: number; width: number; height: number; data: string } }[];
}

const casts = new WeakMap<Page, { at: number; data: Buffer }[]>();

const paintedStart: BrowserCommand<[]> = async (ctx) => {
  const { page } = ctx;
  if (casts.has(page)) throw new Error("paintedStart: a screencast is already running on this page.");
  const size = page.viewportSize();
  if (!size) throw new Error("paintedStart: the page has no fixed viewport to cast at its own size.");
  const shots: { at: number; data: Buffer }[] = [];
  casts.set(page, shots);
  await page.screencast.start({
    size: { width: size.width & ~1, height: size.height & ~1 },
    quality: 100,
    onFrame: ({ data, timestamp }) => void shots.push({ at: timestamp, data }),
  });
};

/** How many frames the running screencast has delivered so far. */
const paintedCount: BrowserCommand<[]> = (ctx) => casts.get(ctx.page)?.length ?? 0;

const paintedStop: BrowserCommand<[{ columns: PaintedColumn[]; region?: PaintedRegion; keep?: string }]> = async (ctx, { columns, region, keep }) => {
  const { page } = ctx;
  const shots = casts.get(page);
  if (!shots) throw new Error("paintedStop: no screencast is running on this page.");
  await page.screencast.stop();
  casts.delete(page);
  const frame = await ctx.frame();
  const bounds = await (await frame.frameElement()).boundingBox();
  if (!bounds) throw new Error("paintedStop: the test frame has no visible bounds.");
  const inner = await frame.evaluate(() => innerWidth);
  const viewport = page.viewportSize()!;
  const dir = keep && process.env.OURO_PAINTED_DIR ? `${process.env.OURO_PAINTED_DIR}/${keep.replace(/[^\w-]+/g, "-")}` : null;
  if (dir) await mkdir(dir, { recursive: true });
  // Loaded here, so a run that reads no painted frames never loads the image library.
  const { default: sharp } = await import("sharp");
  let scale = 0;
  let offset = 0;
  const frames: PaintedFrames["frames"] = [];
  for (const [index, shot] of shots.sort((a, b) => a.at - b.at).entries()) {
    if (dir) await writeFile(`${dir}/${String(index).padStart(3, "0")}.jpg`, shot.data);
    const { data, info } = await sharp(shot.data).greyscale().raw().toBuffer({ resolveWithObject: true });
    // Image pixels per page pixel, then per test-frame pixel, which Vitest scales when the page is smaller than the frame.
    const perPage = info.width / viewport.width;
    scale = perPage * (bounds.width / inner);
    offset = bounds.y * perPage;
    const at = (x: number) => Math.floor((bounds.x + (x * bounds.width) / inner) * perPage);
    const row = (y: number) => Math.min(info.height, Math.max(0, Math.floor(y * scale + offset)));
    const read = columns.map(({ x, from, to }) => {
      const column = Math.min(info.width - 1, Math.max(0, at(x)));
      const top = row(from);
      const values: number[] = [];
      for (let r = top; r < row(to); r++) values.push(data[r * info.width + column]!);
      return { top, values };
    });
    let cut: PaintedFrames["frames"][number]["region"];
    if (region) {
      const left = Math.max(0, at(region.x));
      const top = row(region.y);
      const width = Math.min(info.width, at(region.x + region.width)) - left;
      const height = row(region.y + region.height) - top;
      const bytes = Buffer.alloc(width * height);
      for (let r = 0; r < height; r++) data.copy(bytes, r * width, (top + r) * info.width + left, (top + r) * info.width + left + width);
      cut = { top, left, width, height, data: bytes.toString("base64") };
    }
    frames.push({ at: shot.at, columns: read, ...(cut ? { region: cut } : {}) });
  }
  return { scale, offset, frames } satisfies PaintedFrames;
};

export const paintedCommands = { paintedStart, paintedCount, paintedStop };

declare module "vitest/browser" {
  interface BrowserCommands {
    paintedStart: () => Promise<void>;
    paintedCount: () => Promise<number>;
    paintedStop: (options: { columns: PaintedColumn[]; region?: PaintedRegion; keep?: string }) => Promise<PaintedFrames>;
  }
}
