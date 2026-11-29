import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import sharp from "sharp";

const out = ".tmp/agent-change-proof";
await mkdir(out, { recursive: true });
const browser = await chromium.launch({ headless: true, ignoreDefaultArgs: ["--hide-scrollbars"] });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
});

try {
  const page = await context.newPage();
  await page.goto("http://127.0.0.1:46175/?story=journey", { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await page.getByRole("button", { name: "Replay change" }).focus();
  await page.evaluate(() => {
    const watch = () => {
      const control = [...document.querySelectorAll('[role="switch"]')].find((item) => {
        const label = document.getElementById(item.getAttribute("aria-labelledby") ?? "");
        return label?.textContent?.trim() === "Task alerts";
      });
      const thumb = control?.querySelector("[data-ouro-switch-thumb]");
      const slide = thumb?.getAnimations().find((animation) => animation.transitionProperty === "translate");
      if (control?.getAttribute("aria-checked") === "true" && slide) {
        const track = control.getAnimations().filter((animation) => animation instanceof CSSTransition);
        const target = control.closest('[data-ouro="switch"]')?.parentElement?.parentElement;
        const highlight = target?.querySelector('[data-ouro-part="highlight"]');
        for (const animation of highlight?.getAnimations() ?? []) animation.pause();
        window.__agentChangeMotion = [slide, ...track];
        for (const animation of window.__agentChangeMotion) {
          animation.pause();
          animation.currentTime = 0;
        }
        return;
      }
      requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
    window.agentChangeProof.turnOnAlerts();
  });
  await page.waitForFunction(() => window.__agentChangeMotion !== undefined);
  const duration = await page.evaluate(() => window.__agentChangeMotion[0].effect.getComputedTiming().duration);
  assert.equal(typeof duration, "number");
  assert.ok(duration > 0);

  const setting = page.getByRole("switch", { name: "Task alerts" });
  const row = setting.locator('xpath=ancestor::*[@data-ouro="switch"][1]');
  assert.match(await page.getByRole("region", { name: "Agent settings" }).textContent(), /Task alerts: off to on/);
  await page.screenshot({ path: `${out}/journey-phone-replaying.png` });
  const frames = [];
  for (const fraction of [0, 0.25, 0.5, 0.75, 0.95, 1]) {
    const time = Math.round(duration * fraction);
    await page.evaluate((sample) => {
      for (const animation of window.__agentChangeMotion) {
        if (sample.finished) animation.finish();
        else animation.currentTime = sample.time;
      }
    }, { time, finished: fraction === 1 });
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const offset = await setting.locator("[data-ouro-switch-thumb]").evaluate((thumb) => parseFloat(getComputedStyle(thumb).translate));
    const image = await row.screenshot({ animations: "allow" });
    frames.push({ time, offset, image });
  }
  assert.ok(frames[0].offset < frames[1].offset && frames[1].offset < frames[2].offset && frames[2].offset < frames[3].offset, JSON.stringify(frames.map(({ time, offset }) => ({ time, offset }))));
  assert.ok(frames.at(-1).offset >= 15.9);
  assert.equal(await page.getByRole("button", { name: "Replay change" }).evaluate((element) => document.activeElement === element), true);

  const size = await sharp(frames[0].image).metadata();
  assert.ok(size.width && size.height);
  const width = size.width + 32;
  const rowHeight = size.height + 52;
  const layers = frames.flatMap(({ time, image }, index) => {
    const label = Buffer.from(`<svg width="${width}" height="44" xmlns="http://www.w3.org/2000/svg"><text x="16" y="31" font-family="sans-serif" font-size="26" fill="#222">${time} ms</text></svg>`);
    return [
      { input: label, left: 0, top: index * rowHeight },
      { input: image, left: 16, top: index * rowHeight + 44 },
    ];
  });
  await sharp({ create: { width, height: rowHeight * frames.length, channels: 4, background: "#ffffff" } })
    .composite(layers)
    .png()
    .toFile(`${out}/journey-motion-sampled.png`);
  await writeFile(`${out}/journey-motion-sampled.json`, `${JSON.stringify({
    method: "Paused and sought the browser's real CSS transitions; each row is a rendered screenshot, not a natural-time recording.",
    duration,
    frames: frames.map(({ time, offset }) => ({ time, offset })),
  }, null, 2)}\n`);
  const snapGeometry = await page.evaluate(async () => {
    const highlight = document.querySelector('[data-ouro-part="highlight"]');
    const target = highlight?.parentElement;
    const scroller = document.querySelector('[data-testid="settings-scroll"]');
    if (!(highlight instanceof HTMLElement) || !(target instanceof HTMLElement) || !(scroller instanceof HTMLElement)) throw new Error("Missing snap diagnostic elements");
    const initial = scroller.scrollTop;
    const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const measure = (block) => {
      const bounds = target.getBoundingClientRect();
      const viewport = scroller.getBoundingClientRect();
      return {
        block,
        scrollTop: scroller.scrollTop,
        top: bounds.top - viewport.top,
        bottom: bounds.bottom - viewport.bottom,
        height: bounds.height,
        viewportHeight: viewport.height,
        outset: Number.parseFloat(getComputedStyle(highlight).outlineWidth),
        snap: getComputedStyle(scroller).scrollSnapType,
        paddingStart: getComputedStyle(scroller).scrollPaddingBlockStart,
        paddingEnd: getComputedStyle(scroller).scrollPaddingBlockEnd,
      };
    };
    const results = [measure("initial")];
    for (const paddingStart of ["0px", "4px", "8px", "12px"]) {
      scroller.style.scrollPaddingBlockStart = paddingStart;
      for (const block of ["nearest", "start", "center", "end"]) {
        scroller.scrollTop = initial;
        await frame();
        const previousStart = target.style.scrollMarginBlockStart;
        const previousEnd = target.style.scrollMarginBlockEnd;
        target.style.scrollMarginBlockStart = "8px";
        target.style.scrollMarginBlockEnd = "8px";
        target.scrollIntoView({ block, inline: "nearest", behavior: "instant" });
        target.style.scrollMarginBlockStart = previousStart;
        target.style.scrollMarginBlockEnd = previousEnd;
        await frame();
        results.push(measure(block));
      }
    }
    return results;
  });
  await writeFile(`${out}/journey-snap-geometry.json`, `${JSON.stringify(snapGeometry, null, 2)}\n`);
} finally {
  await context.close();
  await browser.close();
}
