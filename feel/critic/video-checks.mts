// Two Ouro Feel checks on a screen recording that need every frame, not a model: the macOS wait cursor (the beach ball) and
// what the first seconds of boot look like. Both read the recording at its full frame rate through ffmpeg and fail loudly.
import { spawn } from "node:child_process";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";

export interface Run {
  startMs: number;
  endMs: number;
  durationMs: number;
}

export interface VideoInfo {
  width: number;
  height: number;
  frames: number;
  fps: number;
}

/** Streams a recording's frames, every one, scaled to `width`, to `onFrame` as raw pixels. */
export function readFrames(input: string, { width, pixFmt, fromS = 0, forS, ffmpeg = "ffmpeg" }: { width: number; pixFmt: "rgb24" | "gray"; fromS?: number; forS?: number; ffmpeg?: string }, onFrame: (px: Uint8Array, index: number, atMs: number, info: VideoInfo) => void): Promise<VideoInfo> {
  const channels = pixFmt === "rgb24" ? 3 : 1;
  return new Promise((resolve, reject) => {
    const args = ["-hide_banner", "-loglevel", "info", ...(fromS ? ["-ss", String(fromS)] : []), "-i", input, ...(forS ? ["-t", String(forS)] : []), "-vf", `scale=${width}:-2:flags=area,showinfo`, "-fps_mode", "passthrough", "-pix_fmt", pixFmt, "-f", "rawvideo", "pipe:1"];
    const child = spawn(ffmpeg, args);
    let info: VideoInfo | null = null;
    let err = "";
    const times: number[] = [];
    let pending: Buffer = Buffer.alloc(0);
    let size = 0;
    let index = 0;
    child.stderr.on("data", (d: Buffer) => {
      err += d.toString();
      for (const m of d.toString().matchAll(/showinfo.*?pts_time:\s*([0-9.]+)/g)) times.push(Math.round(Number(m[1]) * 1000));
      const dim = /Stream #0.*Video:.*?, (\d+)x(\d+)/.exec(err);
      const rate = /([0-9.]+) fps/.exec(err);
      if (dim && !info) {
        const w = width;
        const h = Math.round((Number(dim[2]) * width) / Number(dim[1]) / 2) * 2;
        size = w * h * channels;
        info = { width: w, height: h, frames: 0, fps: rate ? Number(rate[1]) : 0 };
      }
    });
    child.stdout.on("data", (d: Buffer) => {
      pending = pending.length ? Buffer.concat([pending, d]) : d;
      while (info && size && pending.length >= size) {
        const frame = pending.subarray(0, size);
        pending = pending.subarray(size);
        onFrame(new Uint8Array(frame.buffer, frame.byteOffset, size), index, times[index] ?? Math.round((index * 1000) / (info.fps || 30)), info);
        index++;
        info.frames = index;
      }
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0 || !info) reject(new Error(`ffmpeg could not read ${input}: ${err.trim().split("\n").pop()}`));
      else resolve(info);
    });
  });
}

function hueBin(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (max < 128 || d * 2 < max) return -1;
  let h: number;
  if (max === r) h = ((g - b) / d + 6) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return Math.min(11, Math.floor(h * 2));
}

const popcount = (n: number) => {
  let c = 0;
  for (let v = n; v; v &= v - 1) c++;
  return c;
};

/** Where in a frame something has the many saturated hues of the spinning wait cursor, as the 2x2-block window's top-left. */
export function pinwheelAt(px: Uint8Array, width: number, height: number, block = 10): { x: number; y: number } | null {
  const bw = Math.floor(width / block);
  const bh = Math.floor(height / block);
  const bits = new Int32Array(bw * bh);
  const sat = new Int32Array(bw * bh);
  for (let by = 0; by < bh; by++)
    for (let bx = 0; bx < bw; bx++) {
      let mask = 0;
      let count = 0;
      for (let y = by * block; y < by * block + block; y++)
        for (let x = bx * block; x < bx * block + block; x++) {
          const i = (y * width + x) * 3;
          const h = hueBin(px[i] ?? 0, px[i + 1] ?? 0, px[i + 2] ?? 0);
          if (h >= 0) {
            mask |= 1 << h;
            count++;
          }
        }
      bits[by * bw + bx] = mask;
      sat[by * bw + bx] = count;
    }
  for (let by = 0; by + 1 < bh; by++)
    for (let bx = 0; bx + 1 < bw; bx++) {
      const cells = [by * bw + bx, by * bw + bx + 1, (by + 1) * bw + bx, (by + 1) * bw + bx + 1];
      const mask = cells.reduce((m, c) => m | (bits[c] ?? 0), 0);
      const count = cells.reduce((n, c) => n + (sat[c] ?? 0), 0);
      if (popcount(mask) >= 7 && count >= block * block * 0.4) return { x: bx * block, y: by * block };
    }
  return null;
}

function runsOf(hits: { atMs: number }[], gapMs: number, minMs: number): Run[] {
  const runs: Run[] = [];
  for (const h of hits) {
    const last = runs[runs.length - 1];
    if (last && h.atMs - last.endMs <= gapMs) {
      last.endMs = h.atMs;
      last.durationMs = last.endMs - last.startMs;
    } else runs.push({ startMs: h.atMs, endMs: h.atMs, durationMs: 0 });
  }
  return runs.filter((r) => r.durationMs >= minMs);
}

/** Every run of frames that shows the spinning wait cursor, with how long it lasted. The cursor has to be turning (its pixels change between frames), so a still, colourful picture is not one. */
export async function beachBall(input: string, { minMs = 250, gapMs = 120, width = 800, ffmpeg = "ffmpeg" }: { minMs?: number; gapMs?: number; width?: number; ffmpeg?: string } = {}): Promise<{ runs: Run[]; frames: number }> {
  const hits: { atMs: number }[] = [];
  let prev: { x: number; y: number; patch: Uint8Array } | null = null;
  const patchAt = (px: Uint8Array, w: number, x: number, y: number) => {
    const out = new Uint8Array(20 * 20 * 3);
    for (let j = 0; j < 20; j++) for (let i = 0; i < 20 * 3; i++) out[j * 60 + i] = px[((y + j) * w + x) * 3 + i] ?? 0;
    return out;
  };
  const info = await readFrames(input, { width, pixFmt: "rgb24", ffmpeg }, (px, _i, atMs, v) => {
    const at = pinwheelAt(px, v.width, v.height);
    if (!at) {
      prev = null;
      return;
    }
    const patch = patchAt(px, v.width, at.x, at.y);
    if (prev) {
      let d = 0;
      for (let k = 0; k < patch.length; k++) d += Math.abs((patch[k] ?? 0) - (prev.patch[k] ?? 0));
      if (d / patch.length > 3) hits.push({ atMs });
    }
    prev = { ...at, patch };
  });
  return { runs: runsOf(hits, gapMs, minMs), frames: info.frames };
}

export interface BootReport {
  /** When anything but a blank window first showed. */
  contentAtMs: number | null;
  /** When the layout had most of its final detail: the skeleton, if there was one, came before this. */
  layoutAtMs: number | null;
  /** Frames between content and layout that looked like a low-detail skeleton. */
  skeletonMs: number;
  /** Changes after the layout showed: the window moving or laying out again. */
  relayouts: Run[];
  windowMs: number;
}

/** The first seconds of a recording at full rate: blank, then a skeleton, then the layout, then any re-layout. Detail is edge density, relative to the most detailed frame in the window. */
export async function boot(input: string, { windowS = 3, width = 320, ffmpeg = "ffmpeg", changeLevel = 2.5 }: { windowS?: number; width?: number; ffmpeg?: string; changeLevel?: number } = {}): Promise<BootReport> {
  const edge: number[] = [];
  const change: number[] = [];
  const at: number[] = [];
  let prev: Uint8Array | null = null;
  await readFrames(input, { width, pixFmt: "gray", forS: windowS, ffmpeg }, (px, _i, atMs, v) => {
    let e = 0;
    for (let y = 0; y < v.height - 1; y++) for (let x = 0; x < v.width - 1; x++) e += Math.abs((px[y * v.width + x] ?? 0) - (px[y * v.width + x + 1] ?? 0)) + Math.abs((px[y * v.width + x] ?? 0) - (px[(y + 1) * v.width + x] ?? 0));
    edge.push(e / (v.width * v.height));
    let d = 0;
    if (prev) for (let k = 0; k < px.length; k++) d += Math.abs((px[k] ?? 0) - (prev[k] ?? 0));
    change.push(prev ? d / px.length : 0);
    at.push(atMs);
    prev = new Uint8Array(px);
  });
  const peak = Math.max(0, ...edge);
  const first = (rel: number) => edge.findIndex((e) => peak > 0 && e >= peak * rel);
  // A skeleton is faint next to the finished layout, so "something showed" is a small share of the peak, above video noise.
  const content = edge.findIndex((e) => peak > 0 && e >= Math.max(peak * 0.005, 0.05));
  const layout = first(0.6);
  const skeleton = content >= 0 && layout > content ? (at[layout] ?? 0) - (at[content] ?? 0) : 0;
  const after = layout < 0 ? [] : at.slice(layout + 1).map((atMs, k) => ({ atMs, big: (change[layout + 1 + k] ?? 0) > changeLevel }));
  const relayouts = runsOf(after.filter((a) => a.big), 150, 0);
  return { contentAtMs: content < 0 ? null : (at[content] ?? null), layoutAtMs: layout < 0 ? null : (at[layout] ?? null), skeletonMs: skeleton, relayouts, windowMs: at[at.length - 1] ?? 0 };
}

export async function main(argv: string[]): Promise<number> {
  const [which, input] = argv;
  if ((which !== "beach-ball" && which !== "boot") || !input) {
    console.error("usage: node feel/critic/video-checks.mts <beach-ball|boot> <recording>");
    return 2;
  }
  const result = which === "boot" ? await boot(input) : await beachBall(input);
  console.log(JSON.stringify(result, null, 2));
  return which === "beach-ball" && (result as { runs: Run[] }).runs.length ? 1 : 0;
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) process.exitCode = await main(process.argv.slice(2));
