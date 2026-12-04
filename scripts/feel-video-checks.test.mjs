import { Buffer } from 'node:buffer';
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { beachBall, boot, main } from '../feel/critic/video-checks.mts';
import { scratchDir } from './scratch.mjs';

const haveFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const W = 640;
const H = 360;
const FPS = 30;

// Made-up recordings: frames drawn here, encoded by ffmpeg. No real app or person's data.
function video(dir, name, frames) {
  const file = path.join(dir, name);
  const buf = Buffer.alloc(W * H * 3 * frames.length);
  frames.forEach((draw, n) => draw(buf.subarray(n * W * H * 3, (n + 1) * W * H * 3)));
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${W}x${H}`, '-r', String(FPS), '-i', 'pipe:0', '-c:v', 'libx264', '-crf', '12', '-pix_fmt', 'yuv420p', file], { input: buf, maxBuffer: 1 << 28 });
  assert.equal(r.status, 0, String(r.stderr));
  return file;
}
const fill = (b, v) => b.fill(v);
const rect = (b, x0, y0, w, h, rgb) => {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) { const i = (y * W + x) * 3; b[i] = rgb[0]; b[i + 1] = rgb[1]; b[i + 2] = rgb[2]; }
};
const hsv = (h) => { const f = (n) => { const k = (n + h * 6) % 6; return Math.round(255 * (1 - Math.max(0, Math.min(k, 4 - k, 1)))); }; return [f(5), f(3), f(1)]; };
const pinwheel = (b, cx, cy, turn) => {
  for (let y = -14; y <= 14; y++) for (let x = -14; x <= 14; x++) {
    if (x * x + y * y > 196) continue;
    const a = (Math.atan2(y, x) / (2 * Math.PI) + 1 + turn) % 1;
    const i = ((cy + y) * W + cx + x) * 3; const c = hsv(a);
    b[i] = c[0]; b[i + 1] = c[1]; b[i + 2] = c[2];
  }
};

test('the beach ball is found as a run of frames with its duration, and a still colourful picture is not one', { skip: !haveFfmpeg }, async () => {
  const dir = scratchDir('feel-video-');
  const ui = (b) => { fill(b, 235); rect(b, 0, 0, W, 30, [200, 200, 205]); };
  const frames = Array.from({ length: 120 }, (_, n) => (b) => { ui(b); if (n >= 30 && n < 75) pinwheel(b, 300 + (n % 3), 180, (n * 0.07) % 1); });
  const spun = await beachBall(video(dir, 'spin.mp4', frames));
  assert.equal(spun.runs.length, 1);
  assert.ok(Math.abs(spun.runs[0].startMs - 1000) < 150, `starts near 1.0 s, was ${spun.runs[0].startMs}`);
  assert.ok(spun.runs[0].durationMs > 1200 && spun.runs[0].durationMs < 1700, `lasts about 1.5 s, was ${spun.runs[0].durationMs}`);
  const still = await beachBall(video(dir, 'still.mp4', Array.from({ length: 60 }, () => (b) => { ui(b); pinwheel(b, 300, 180, 0.3); })));
  assert.deepEqual(still.runs, []);
});

test('a still decoy earlier in the frame does not hide the ball, and scrolling colour is not a ball', { skip: !haveFfmpeg }, async () => {
  const dir = scratchDir('feel-video-');
  const ui = (b) => { fill(b, 235); pinwheel(b, 60, 60, 0.2); };
  const hidden = await beachBall(video(dir, 'decoy.mp4', Array.from({ length: 90 }, (_, n) => (b) => { ui(b); if (n >= 20 && n < 60) pinwheel(b, 400, 250, (n * 0.07) % 1); })));
  assert.equal(hidden.runs.length, 1);
  const strip = (b, n) => { fill(b, 235); for (let k = 0; k < 40; k++) rect(b, ((k * 30 - n * 9) % 1200 + 1200) % 1200 - 100, 100, 26, 26, hsv((k * 0.13) % 1)); };
  const scrolled = await beachBall(video(dir, 'scroll.mp4', Array.from({ length: 90 }, (_, n) => (b) => strip(b, n))));
  assert.deepEqual(scrolled.runs, []);
});

test('an unreadable recording exits 3, and a recording that starts on content says so', { skip: !haveFfmpeg }, async () => {
  const dir = scratchDir('feel-video-');
  assert.equal(await main(['beach-ball', path.join(dir, 'missing.mp4')]), 3);
  const r = await boot(video(dir, 'mid.mp4', Array.from({ length: 40 }, () => (b) => { fill(b, 20); rect(b, 0, 0, W, 36, [240, 240, 240]); for (let k = 0; k < 6; k++) rect(b, 20, 60 + k * 40, 500, 26, [90, 140, 230]); })), { windowS: 1 });
  assert.equal(r.startedWithContent, true);
});

test('boot is read as blank, then a skeleton, then the layout, then a re-layout', { skip: !haveFfmpeg }, async () => {
  const dir = scratchDir('feel-video-');
  const blank = (b) => fill(b, 20);
  const skeleton = (b) => { fill(b, 20); rect(b, 40, 60, 200, 14, [34, 34, 34]); rect(b, 40, 100, 300, 14, [34, 34, 34]); };
  const layout = (shift) => (b) => { fill(b, 20); rect(b, 0, 0, W, 36, [240, 240, 240]); for (let k = 0; k < 6; k++) { rect(b, 20, 60 + k * 40, 160, 26, [230, 230, 230]); rect(b, 220 + shift, 60 + k * 40, 380, 26, [90, 140, 230]); } };
  const frames = [...Array(9).fill(blank), ...Array(21).fill(skeleton), ...Array(30).fill(layout(0)), ...Array(30).fill(layout(60))];
  const r = await boot(video(dir, 'boot.mp4', frames), { windowS: 4 });
  assert.ok(Math.abs(r.contentAtMs - 300) < 100, `content near 0.3 s, was ${r.contentAtMs}`);
  assert.ok(Math.abs(r.layoutAtMs - 1000) < 100, `layout near 1.0 s, was ${r.layoutAtMs}`);
  assert.ok(r.skeletonMs > 500, `a skeleton shows, was ${r.skeletonMs}`);
  assert.equal(r.relayouts.length, 1);
  assert.ok(Math.abs(r.relayouts[0].startMs - 2000) < 100, `re-layout near 2.0 s, was ${r.relayouts[0].startMs}`);
});
