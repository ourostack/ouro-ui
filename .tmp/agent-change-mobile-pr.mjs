import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium, devices } from "playwright";

const number = process.env.MOBILE_PR;
const kind = process.env.MOBILE_KIND ?? "pull";
const anchor = process.env.MOBILE_ANCHOR ?? "";
const alts = JSON.parse(process.env.MOBILE_ALTS ?? "[]");
const expectedState = process.env.MOBILE_STATE ?? "Open";
assert.match(number ?? "", /^[1-9]\d*$/);
assert.ok(["pull", "issues"].includes(kind));
assert.match(anchor, /^(?:|issuecomment-[1-9]\d*)$/);
assert.ok(Array.isArray(alts) && alts.length > 0 && alts.every((alt) => typeof alt === "string" && alt.length > 0));
assert.ok(["Open", "Merged"].includes(expectedState));
await mkdir(".tmp/agent-change-mobile", { recursive: true });

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
try {
  const page = await context.newPage();
  const url = `https://github.com/ourostack/ouro-ui/${kind}/${number}${anchor ? `#${anchor}` : ""}`;
  const response = await page.goto(url, { waitUntil: "domcontentloaded" });
  assert.equal(response?.status(), 200);
  const state = page.getByText(expectedState, { exact: true }).filter({ visible: true }).first();
  await state.waitFor();
  await state.screenshot({ path: ".tmp/agent-change-mobile/pr-state.png" });
  const images = [];
  for (const [index, alt] of alts.entries()) {
    const image = page.getByRole("img", { name: alt, exact: true });
    await image.waitFor();
    await image.scrollIntoViewIfNeeded();
    const element = await image.elementHandle();
    assert.ok(element);
    await page.waitForFunction((node) => node.complete && node.naturalWidth > 0, element);
    const dimensions = await image.evaluate((node) => ({
      naturalWidth: node.naturalWidth,
      naturalHeight: node.naturalHeight,
      renderedWidth: node.getBoundingClientRect().width,
    }));
    assert.ok(dimensions.renderedWidth > 0 && dimensions.renderedWidth <= 390, JSON.stringify(dimensions));
    await image.screenshot({ path: `.tmp/agent-change-mobile/image-${index + 1}.png` });
    images.push({ alt, ...dimensions });
  }
  let video = null;
  if (process.env.MOBILE_VIDEO === "true") {
    const player = page.locator(".markdown-body video").first();
    await player.waitFor();
    await player.scrollIntoViewIfNeeded();
    const element = await player.elementHandle();
    assert.ok(element);
    await player.evaluate((node) => node.load());
    await page.waitForFunction((node) => node.readyState >= 2 && node.videoWidth > 0, element);
    video = await player.evaluate((node) => ({ width: node.videoWidth, height: node.videoHeight, duration: node.duration }));
    assert.ok(video.duration > 0 && Number.isFinite(video.duration));
    await player.screenshot({ path: ".tmp/agent-change-mobile/video.png" });
  }
  await writeFile(".tmp/agent-change-mobile/result.json", `${JSON.stringify({
    client: "Signed-out Chromium emulating an Android phone at 390px; not GitHub Mobile.",
    url,
    state: expectedState,
    images,
    video,
  }, null, 2)}\n`);
} finally {
  await context.close();
  await browser.close();
}
