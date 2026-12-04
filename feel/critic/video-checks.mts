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

/** Streams a recording's frames, every one, scaled to `width`, to `onFrame` as raw pixels, and resolves with each frame's time in ms from the first frame (read from ffmpeg's own showinfo, matched by frame number). */
export function readFrames(input: string, { width, pixFmt, forS, ffmpeg = "ffmpeg", timeoutS = 900 }: { width: number; pixFmt: "rgb24" | "gray"; forS?: number; ffmpeg?: string; timeoutS?: number }, onFrame: (px: Uint8Array, index: number, info: VideoInfo) => void): Promise<{ info: VideoInfo; timesMs: number[] }> {
  const channels = pixFmt === "rgb24" ? 3 : 1;
  return new Promise((resolve, reject) => {
    const args = ["-nostdin", "-hide_banner", "-loglevel", "info", "-i", input, ...(forS ? ["-t", String(forS)] : []), "-vf", `scale=${width}:-2:flags=area,showinfo`, "-fps_mode", "passthrough", "-pix_fmt", pixFmt, "-f", "rawvideo", "pipe:1"];
    const child = spawn(ffmpeg, args);
    let info: VideoInfo | null = null;
    let tail = "";
    let line = "";
    const pts: number[] = [];
    const chunks: Buffer[] = [];
    let have = 0;
    let size = 0;
    let index = 0;
    let failed = false;
    const fail = (e: Error) => {
      if (failed) return;
      failed = true;
      child.kill("SIGKILL");
      clearTimeout(timer);
      reject(e);
    };
    const timer = setTimeout(() => fail(new Error(`ffmpeg took longer than ${timeoutS} s on ${input}`)), timeoutS * 1000);
    const drain = () => {
      try {
        while (info && size && have >= size && !failed) {
          const all = chunks.length === 1 ? (chunks[0] as Buffer) : Buffer.concat(chunks);
          chunks.length = 0;
          chunks.push(all.subarray(size));
          have = all.length - size;
          const frame = all.subarray(0, size);
          onFrame(new Uint8Array(frame.buffer, frame.byteOffset, size), index, info);
          index++;
          info.frames = index;
        }
      } catch (e) {
        fail(e as Error);
      }
    };
    child.stderr.on("data", (d: Buffer) => {
      line += d.toString();
      const lines = line.split("\n");
      line = lines.pop() ?? "";
      for (const l of lines) {
        const m = /showinfo.*?\bn:\s*(\d+).*?pts_time:\s*(-?[0-9.]+).*?\bs:(\d+)x(\d+)/.exec(l);
        if (m) {
          pts[Number(m[1])] = Number(m[2]) * 1000;
          if (!info) {
            info = { width: Number(m[3]), height: Number(m[4]), frames: 0, fps: 0 };
            size = info.width * info.height * channels;
            drain();
          }
        } else tail = (tail + "\n" + l).slice(-2000);
      }
    });
    child.stdout.on("data", (d: Buffer) => {
      chunks.push(d);
      have += d.length;
      drain();
    });
    child.on("error", fail);
    child.on("close", (code) => {
      clearTimeout(timer);
      if (failed) return;
      if (code !== 0 || !info || index === 0) return reject(new Error(`ffmpeg could not read frames from ${input}: ${tail.trim().split("\n").filter(Boolean).pop() ?? "no frames"}`));
      const base = pts[0] ?? 0;
      const timesMs = Array.from({ length: index }, (_, k) => Math.round((pts[k] ?? base + (k * 1000) / 30) - base));
      const span = (timesMs[index - 1] ?? 0) / 1000;
      info.fps = span > 0 ? (index - 1) / span : 0;
      resolve({ info, timesMs });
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

export interface Candidate {
  x: number;
  y: number;
}

// The cursor is about 10 px across in a recording scaled to 800 px wide, so the patch it must fill is small.
const SIDE = 16;

/** Whether the saturated pixels around (cx, cy) change hue as you go around the centre, as the wedges of the wait cursor do and a photo, an emoji or a still icon do not. */
function wheelAround(px: Uint8Array, width: number, height: number, cx: number, cy: number): boolean {
  const sectors: number[][] = Array.from({ length: 8 }, () => Array<number>(12).fill(0));
  let saturated = 0;
  for (let y = -SIDE / 2; y < SIDE / 2; y++)
    for (let x = -SIDE / 2; x < SIDE / 2; x++) {
      const px0 = cx + x;
      const py0 = cy + y;
      if (px0 < 0 || py0 < 0 || px0 >= width || py0 >= height || x * x + y * y > (SIDE / 2) ** 2) continue;
      const i = (py0 * width + px0) * 3;
      const h = hueBin(px[i] ?? 0, px[i + 1] ?? 0, px[i + 2] ?? 0);
      if (h < 0) continue;
      saturated++;
      const s = Math.floor(((Math.atan2(y, x) / (2 * Math.PI) + 1) % 1) * 8);
      (sectors[s] as number[])[h]!++;
    }
  if (saturated < 45) return false;
  const dominant = sectors.map((s) => s.indexOf(Math.max(...s)));
  return new Set(dominant).size >= 5;
}

/** Every place in a frame that looks like the wait cursor: many saturated hues in a small round patch, arranged around its centre. */
export function pinwheelsAt(px: Uint8Array, width: number, height: number, block = 6): Candidate[] {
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
  const found: Candidate[] = [];
  for (let by = 0; by + 1 < bh; by++)
    for (let bx = 0; bx + 1 < bw; bx++) {
      const cells = [by * bw + bx, by * bw + bx + 1, (by + 1) * bw + bx, (by + 1) * bw + bx + 1];
      const mask = cells.reduce((m, c) => m | (bits[c] ?? 0), 0);
      const count = cells.reduce((n, c) => n + (sat[c] ?? 0), 0);
      if (popcount(mask) < 7 || count < 40) continue;
      const cx = (bx + 1) * block;
      const cy = (by + 1) * block;
      if (found.some((f) => Math.abs(f.x - cx) < SIDE && Math.abs(f.y - cy) < SIDE)) continue;
      if (wheelAround(px, width, height, cx, cy)) found.push({ x: cx, y: cy });
    }
  return found;
}

interface Hit {
  index: number;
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

/** Every run of frames that shows the spinning wait cursor, with how long it lasted. A candidate counts when it stays within a few pixels of where it was in the previous frame and its pixels turn; scrolling or still content does not. */
export async function beachBall(input: string, { minMs = 250, width = 800, ffmpeg = "ffmpeg" }: { minMs?: number; width?: number; ffmpeg?: string } = {}): Promise<{ runs: Run[]; frames: number }> {
  const hits: Hit[] = [];
  let prev: { x: number; y: number; patch: Uint8Array }[] = [];
  const patchAt = (px: Uint8Array, w: number, h: number, c: Candidate) => {
    const out = new Uint8Array(SIDE * SIDE * 3);
    for (let j = 0; j < SIDE; j++)
      for (let i = 0; i < SIDE * 3; i++) {
        const y = Math.min(h - 1, Math.max(0, c.y - SIDE / 2 + j));
        const x = Math.min(w - 1, Math.max(0, c.x - SIDE / 2 + Math.floor(i / 3)));
        out[j * SIDE * 3 + i] = px[(y * w + x) * 3 + (i % 3)] ?? 0;
      }
    return out;
  };
  const { info, timesMs } = await readFrames(input, { width, pixFmt: "rgb24", ffmpeg }, (px, index, v) => {
    const now = pinwheelsAt(px, v.width, v.height).map((c) => ({ ...c, patch: patchAt(px, v.width, v.height, c) }));
    const turning = now.some((c) => {
      const before = prev.find((p) => Math.abs(p.x - c.x) <= 12 && Math.abs(p.y - c.y) <= 12);
      if (!before) return false;
      let d = 0;
      for (let k = 0; k < c.patch.length; k++) d += Math.abs((c.patch[k] ?? 0) - (before.patch[k] ?? 0));
      return d / c.patch.length > 2;
    });
    if (turning) hits.push({ index });
    prev = now;
  });
  const frameMs = info.fps ? 1000 / info.fps : 100;
  return { runs: runsOf(hits.map((h) => ({ atMs: timesMs[h.index] ?? 0 })), frameMs * 3 + 60, minMs), frames: info.frames };
}

export interface BootReport {
  /** True when the first frame already showed content, so the recording did not start at launch and the rest is not a boot. */
  startedWithContent: boolean;
  /** When anything but a blank window first showed. */
  contentAtMs: number | null;
  /** When the layout had most of its final detail: the skeleton, if there was one, came before this. */
  layoutAtMs: number | null;
  /** Time between content and layout showing. */
  skeletonMs: number;
  /** Changes after the layout showed: the window moving or laying out again. */
  relayouts: Run[];
  windowMs: number;
}

/** The first seconds of a recording at full rate: blank, then a skeleton, then the layout, then any re-layout. Detail is edge density, relative to the 90th-percentile frame in the window so one late picture doesn't set the bar. */
export async function boot(input: string, { windowS = 3, width = 320, ffmpeg = "ffmpeg", changeLevel = 2.5 }: { windowS?: number; width?: number; ffmpeg?: string; changeLevel?: number } = {}): Promise<BootReport> {
  const edge: number[] = [];
  const change: number[] = [];
  let prev: Uint8Array | null = null;
  const { timesMs } = await readFrames(input, { width, pixFmt: "gray", forS: windowS, ffmpeg }, (px, _i, v) => {
    let e = 0;
    for (let y = 0; y < v.height - 1; y++) for (let x = 0; x < v.width - 1; x++) e += Math.abs((px[y * v.width + x] ?? 0) - (px[y * v.width + x + 1] ?? 0)) + Math.abs((px[y * v.width + x] ?? 0) - (px[(y + 1) * v.width + x] ?? 0));
    edge.push(e / (v.width * v.height));
    let d = 0;
    if (prev) for (let k = 0; k < px.length; k++) d += Math.abs((px[k] ?? 0) - (prev[k] ?? 0));
    change.push(prev ? d / px.length : 0);
    prev = new Uint8Array(px);
  });
  const at = timesMs;
  const sorted = [...edge].sort((a, b) => a - b);
  const peak = sorted[Math.floor(sorted.length * 0.9)] ?? 0;
  const shows = (e: number) => peak > 0 && e >= Math.max(peak * 0.005, 0.05);
  // A skeleton is faint next to the finished layout, so "something showed" is a small share of the peak, above video noise.
  const content = edge.findIndex(shows);
  const layout = edge.findIndex((e) => peak > 0 && e >= peak * 0.6);
  const skeleton = content >= 0 && layout > content ? (at[layout] ?? 0) - (at[content] ?? 0) : 0;
  const after = layout < 0 ? [] : at.slice(layout + 1).map((atMs, k) => ({ atMs, big: (change[layout + 1 + k] ?? 0) > changeLevel }));
  const relayouts = runsOf(after.filter((a) => a.big), 150, 0);
  return { startedWithContent: edge.length > 0 && shows(edge[0] ?? 0), contentAtMs: content < 0 ? null : (at[content] ?? null), layoutAtMs: layout < 0 ? null : (at[layout] ?? null), skeletonMs: skeleton, relayouts, windowMs: at[at.length - 1] ?? 0 };
}

/** Exit codes: 0 nothing found, 1 a beach ball found, 2 bad input, 3 the recording could not be read. */
export async function main(argv: string[]): Promise<number> {
  const [which, input] = argv;
  if ((which !== "beach-ball" && which !== "boot") || !input) {
    console.error("usage: node feel/critic/video-checks.mts <beach-ball|boot> <recording>");
    return 2;
  }
  try {
    const result = which === "boot" ? await boot(input) : await beachBall(input);
    console.log(JSON.stringify(result, null, 2));
    return which === "beach-ball" && (result as { runs: Run[] }).runs.length ? 1 : 0;
  } catch (e) {
    console.error((e as Error).message);
    return 3;
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) process.exitCode = await main(process.argv.slice(2));
