import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { chromium } from "playwright";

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
  await page.getByRole("textbox", { name: "Message" }).focus();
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
  await page.evaluate(() => window.agentChangeProof.turnOnAlerts());
  const pane = page.getByRole("region", { name: "Agent settings" });
  await pane.getByText("Task alerts: off to on").waitFor();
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
  assert.ok(firstVisible && changed && changed.time - firstVisible.time >= 300, JSON.stringify({ firstVisible, changed }));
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
  await pane.getByRole("button", { name: "Close" }).click();
  await page.getByText("Task alerts are on.").waitFor();
  await page.waitForFunction(() => document.activeElement?.getAttribute("placeholder") === "Ask your agent");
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
  const chunks = [];
  const recorder = new MediaRecorder(canvas.captureStream(30), { mimeType: "video/mp4;codecs=avc1", videoBitsPerSecond: 1_500_000 });
  const finished = new Promise((resolve, reject) => {
    recorder.ondataavailable = (event) => chunks.push(event.data);
    recorder.onerror = () => reject(new Error("Cannot encode the mobile video"));
    recorder.onstop = () => resolve(new Blob(chunks, { type: "video/mp4" }));
  });
  recorder.start();
  await video.play();
  await new Promise((resolve) => {
    const draw = () => {
      drawing.drawImage(video, 0, 0);
      if (video.ended) resolve();
      else requestAnimationFrame(draw);
    };
    draw();
  });
  recorder.stop();
  const blob = await finished;
  return await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1]);
    reader.onerror = () => reject(new Error("Cannot read the encoded video"));
    reader.readAsDataURL(blob);
  });
}, source.toString("base64"));
await writeFile(`${out}/journey-phone.mp4`, Buffer.from(encoded, "base64"));
await browser.close();
