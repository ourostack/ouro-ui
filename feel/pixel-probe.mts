// Probe: pictures the EmojiTokens popover opening in an engine, stepping its transition by hand, and reads the painted width.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { buildAll, open, work, type EngineName } from "./engines.mts";
import { serveWithProbe } from "./service.mts";

const engine = (process.argv[2] ?? "webkit") as EngineName;
const out = join(work, "pixel-probe", engine);
mkdirSync(out, { recursive: true });
const probe = await buildAll();
const service = await serveWithProbe(join(work, "page"), probe);
const hello = service.hello();
const opened = await open({ engine, url: `${service.url}stability.html`, service, size: { width: 900, height: 900 } });
await hello;
const info = await service.send({ type: "call", name: "info", args: [] });
const stories = ((info as { value?: { stories: string[] } }).value?.stories ?? []);
const name = stories.find((story) => story.endsWith("/EmojiTokens"));
if (!name) throw new Error("No EmojiTokens story.");
await service.send({ type: "call", name: "targets", args: [name] });

const page = (opened as unknown as { page?: import("playwright").Page }).page;
if (!page) throw new Error("This engine gives no page.");

async function crop(path: string): Promise<{ w: number; h: number; left: number; top: number }> {
  const { data, info: meta } = await sharp(path).raw().toBuffer({ resolveWithObject: true });
  return { w: meta.width, h: meta.height, left: 0, top: 0, ...{ data } } as never;
}
void crop;

const base = join(out, "base.png");
await page.screenshot({ path: base });
const baseline = await sharp(base).raw().toBuffer({ resolveWithObject: true });

async function paintedBox(path: string): Promise<{ width: number; height: number; left: number; top: number } | null> {
  const shot = await sharp(path).raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = shot.info;
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * channels;
      const diff = Math.abs(shot.data[i] - baseline.data[i]) + Math.abs(shot.data[i + 1] - baseline.data[i + 1]) + Math.abs(shot.data[i + 2] - baseline.data[i + 2]);
      if (diff > 24) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  return maxX < 0 ? null : { width: maxX - minX + 1, height: maxY - minY + 1, left: minX, top: minY };
}

// Open, and pause every animation in the frame it starts.
const animations = await page.evaluate(async () => {
  (document.querySelector('[aria-label="Insert emoji"]') as HTMLElement).click();
  let list: Animation[] = [];
  for (let i = 0; i < 120 && list.length === 0; i++) {
    await new Promise((done) => requestAnimationFrame(() => done(null)));
    list = document.getAnimations();
  }
  for (const a of list) a.pause();
  const mark = (a: Animation) => (a.effect as KeyframeEffect).target as HTMLElement;
  list.forEach((a, i) => mark(a).setAttribute("data-probe-target", String(i)));
  return list.map((a) => ({ name: (a as CSSTransition).transitionProperty ?? (a as CSSAnimation).animationName, duration: a.effect?.getComputedTiming().duration, startedAt: a.currentTime }));
});
const rows: unknown[] = [];
for (const t of [0, 20, 40, 60, 80, 100, 120, 140, 160, 170, 180, 190, 195, 199, 200, 205, 210]) {
  const state = await page.evaluate((time) => {
    for (const a of document.getAnimations()) a.currentTime = time;
    const target = document.querySelector('[data-probe-target]')!;
    const rect = target.getBoundingClientRect();
    return { rectWidth: rect.width, innerWidth: target.clientWidth, transform: getComputedStyle(target).transform, running: document.getAnimations().length };
  }, t);
  const path = join(out, `t${String(t).padStart(3, "0")}.png`);
  await page.screenshot({ path });
  rows.push({ t, ...state, painted: await paintedBox(path) });
}
writeFileSync(join(out, "result.json"), JSON.stringify({ engine, version: opened.engineVersion, animations, rows }, null, 2));
console.log(JSON.stringify({ engine, animations, rows }, null, 1));
await opened.close();
service.close();
