import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { chromium } from "playwright";
import { buildAll, work } from "../feel/engines.mts";
import { serveWithProbe } from "../feel/service.mts";

const story = (name) => `feel-reach-fixture/${name}`;

test("a tooltip is named by its own slot, through the page's naming, once the slot's sibling has gone, and a fresh lone slot does not inherit it", { timeout: 300_000 }, async () => {
  const probe = await buildAll();
  const service = await serveWithProbe(join(work, "page"), probe);
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`${service.url}motion.html`);
    await page.waitForFunction(() => globalThis.ouroFeelCalls);
    const names = () => page.evaluate(() => globalThis.ouroFeelCalls.targets().map((target) => target.target));
    await page.evaluate((name) => globalThis.ouroFeelCalls.prepare(name), story("QuickSlots"));
    const slots = (await names()).filter((name) => name.includes("quick"));
    assert.equal(slots.length, 2, slots.join(", "));
    const second = slots[1];
    await page.getByRole("button", { name: "Hide first" }).click();
    await page.getByRole("button", { name: "Second" }).hover();
    await page.getByText("Second slot").waitFor();
    const tip = (await names()).find((name) => name.includes("⇢"));
    assert.ok(tip, "the second slot's tooltip is not a control");
    assert.equal(tip.split("⇢")[0], second, `after the first slot left, its tooltip is named by ${second}`);
    await page.evaluate((name) => globalThis.ouroFeelCalls.prepare(name), story("QuickSlotAlone"));
    const lone = (await names()).find((name) => name.includes("quick"));
    assert.ok(lone && lone !== second, `a fresh lone slot is not named ${second}: ${lone}`);
  } finally {
    await browser.close();
    service.close();
  }
});
