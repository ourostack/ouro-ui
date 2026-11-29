import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import sharp from "sharp";

const out = ".tmp/agent-change-proof";
const browser = await chromium.launch({ headless: true, ignoreDefaultArgs: ["--hide-scrollbars"] });
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  recordVideo: { dir: out, size: { width: 390, height: 844 } },
});
let video;
try {
  const page = await context.newPage();
  video = page.video();
  await page.goto("http://127.0.0.1:46175/?story=journey", { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  const message = page.getByRole("textbox", { name: "Message" });
  await message.focus();
  await page.evaluate(() => {
    window.__agentChangeTrace = [];
    const sample = () => {
      const control = [...document.querySelectorAll('[role="switch"]')].find((item) => {
        const label = document.getElementById(item.getAttribute("aria-labelledby") ?? "");
        return label?.textContent?.trim() === "Task alerts";
      });
      const thumb = control?.querySelector("[data-ouro-switch-thumb]");
      if (control && thumb) {
        const scroller = document.querySelector('[data-testid="settings-scroll"]');
        const receipt = document.querySelector('[data-ouro-part="dismiss"]')?.closest(".sticky");
        const bounds = control.getBoundingClientRect();
        const viewport = scroller?.getBoundingClientRect();
        const line = receipt?.getBoundingClientRect();
        window.__agentChangeTrace.push({
          time: performance.now(),
          checked: control.getAttribute("aria-checked"),
          translate: getComputedStyle(thumb).translate,
          visible: Boolean(viewport && line && bounds.top >= viewport.top && bounds.top >= line.bottom && bounds.bottom <= viewport.bottom),
        });
      }
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  await page.waitForTimeout(600);
  await message.press("Enter");
  const pane = page.getByRole("region", { name: "Agent settings" });
  await pane.getByText("Turning task alerts on").waitFor();
  await page.waitForFunction(() => window.__agentChangeTrace.some((item) => item.checked === "false" && item.visible));
  await page.screenshot({ path: `${out}/journey-phone-before-setting.png` });
  await page.waitForFunction(() => window.__agentChangeTrace.some((item) => {
    const offset = parseFloat(item.translate);
    return item.checked === "true" && offset > 0 && offset < 16;
  }));
  const trace = await page.evaluate(() => window.__agentChangeTrace);
  assert.ok(trace.some((item) => item.checked === "false"), JSON.stringify(trace));
  assert.ok(trace.some((item) => item.checked === "true"), JSON.stringify(trace));
  const firstVisible = trace.find((item) => item.checked === "false" && item.visible);
  const changed = trace.find((item) => item.checked === "true");
  assert.ok(firstVisible && changed && changed.time - firstVisible.time >= 100, JSON.stringify({ firstVisible, changed }));
  assert.ok(trace.some((item) => {
    const offset = parseFloat(item.translate);
    return item.checked === "true" && offset > 0 && offset < 16;
  }), "The natural recording did not sample the switch's intermediate motion");
  await writeFile(`${out}/journey-motion.json`, `${JSON.stringify(trace, null, 2)}\n`);
  await page.waitForTimeout(900);
  await pane.getByRole("button", { name: "Dismiss" }).click();
  const changedSetting = page.getByRole("switch", { name: "Task alerts" });
  await changedSetting.and(page.locator('[aria-checked="true"]')).waitFor();
  const changedControl = await changedSetting.elementHandle();
  await page.waitForFunction((element) => document.activeElement === element, changedControl);
  await page.waitForTimeout(600);
  await pane.getByRole("button", { name: "Close pane" }).click();
  await page.getByText("Task alerts are on.").waitFor();
  await page.waitForFunction(() => document.activeElement?.getAttribute("name") === "message");
  await page.waitForTimeout(600);
  await page.evaluate(() => window.agentChangeProof.reopen());
  await changedSetting.and(page.locator('[aria-checked="true"]')).waitFor();
  await changedSetting.scrollIntoViewIfNeeded();
  await page.waitForTimeout(600);
} finally {
  await context.close();
}

if (!video) throw new Error("The browser did not record the synthetic journey");
const source = await readFile(await video.path());
const encoder = await browser.newPage();
const encoded = await encoder.evaluate(async (data) => {
  const bytes = Uint8Array.from(atob(data), (character) => character.charCodeAt(0));
  const video = document.createElement("video");
  video.muted = true;
  video.src = URL.createObjectURL(new Blob([bytes], { type: "video/webm" }));
  await new Promise((resolve, reject) => {
    video.onloadedmetadata = resolve;
    video.onerror = () => reject(new Error("Cannot decode the captured video"));
  });
  const canvas = document.createElement("canvas");
  canvas.width = video.videoWidth;
  canvas.height = video.videoHeight;
  const drawing = canvas.getContext("2d");
  if (!drawing) throw new Error("Cannot create the video canvas");
  await video.play();
  await new Promise((resolve, reject) => {
    const findRenderedFrame = () => {
      drawing.drawImage(video, 0, 0);
      const pixels = drawing.getImageData(0, 0, canvas.width, canvas.height).data;
      let dark = 0;
      let light = 0;
      for (let index = 0; index < pixels.length; index += 64) {
        const brightness = pixels[index] + pixels[index + 1] + pixels[index + 2];
        if (brightness < 360) dark++;
        if (brightness > 650) light++;
      }
      if (dark > 20 && light > 500) resolve();
      else if (video.ended) reject(new Error("The video contains no rendered journey"));
      else requestAnimationFrame(findRenderedFrame);
    };
    findRenderedFrame();
  });
  const start = video.currentTime;
  const chunks = [];
  const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: "video/mp4;codecs=avc1", videoBitsPerSecond: 1_500_000 });
  const finished = new Promise((resolve, reject) => {
    recorder.ondataavailable = (event) => chunks.push(event.data);
    recorder.onerror = () => reject(new Error("Cannot encode the mobile video"));
    recorder.onstop = () => resolve(new Blob(chunks, { type: "video/mp4" }));
  });
  recorder.start();
  const frames = [];
  let nextFrame = 0;
  await new Promise((resolve) => {
    const draw = () => {
      drawing.drawImage(video, 0, 0);
      const elapsed = video.currentTime - start;
      if (elapsed >= nextFrame) {
        frames.push({ time: Math.round(elapsed * 1000), data: canvas.toDataURL("image/png").split(",")[1] });
        nextFrame += 1;
      }
      if (video.ended) resolve();
      else requestAnimationFrame(draw);
    };
    draw();
  });
  recorder.stop();
  const blob = await finished;
  const mp4 = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error("Cannot read the encoded video"));
    reader.readAsDataURL(blob);
  });
  return { mp4, start, frames };
}, source.toString("base64"));
await writeFile(`${out}/journey-phone.mp4`, Buffer.from(encoded.mp4, "base64"));
await writeFile(`${out}/journey-video.json`, `${JSON.stringify({
  trimmedSeconds: encoded.start,
  frameTimesMs: encoded.frames.map((frame) => frame.time),
}, null, 2)}\n`);
const columns = 3;
const cellWidth = 390;
const cellHeight = 884;
const layers = encoded.frames.flatMap((frame, index) => {
  const left = (index % columns) * cellWidth;
  const top = Math.floor(index / columns) * cellHeight;
  const label = Buffer.from(`<svg width="${cellWidth}" height="40" xmlns="http://www.w3.org/2000/svg"><text x="12" y="27" font-family="sans-serif" font-size="18" fill="#111">${frame.time} ms</text></svg>`);
  return [
    { input: label, left, top },
    { input: Buffer.from(frame.data, "base64"), left, top: top + 40 },
  ];
});
await sharp({ create: { width: columns * cellWidth, height: Math.ceil(encoded.frames.length / columns) * cellHeight, channels: 4, background: "#ffffff" } })
  .composite(layers)
  .png()
  .toFile(`${out}/journey-video-frames.png`);
await browser.close();
