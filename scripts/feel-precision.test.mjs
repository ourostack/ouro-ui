/* global window, document, requestAnimationFrame, KeyboardEvent */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import { test } from "node:test";
import { chromium } from "playwright";
import { feelProbeScript } from "./registry.mts";

const root = fileURLToPath(new URL("..", import.meta.url));
const clean = readFileSync(new URL("../feel/fixture/stability-precision-clean.html", import.meta.url), "utf8");
const prepend = readFileSync(new URL("../feel/fixture/stability-precision-prepend.html", import.meta.url), "utf8");

test("layout precision detects a single-frame prepend drift and resting physical pixels at each device scale", async () => {
  const browser = await chromium.launch();
  try {
    for (const dpr of [1, 2, 1.25]) {
      const page = await browser.newPage({ viewport: { width: 900, height: 900 }, deviceScaleFactor: dpr });
      await page.setContent(clean);
      await page.addScriptTag({ content: feelProbeScript(root) });
      const stable = await page.evaluate(async () => {
        const watch = window.ouroFeel.layoutStability();
        await watch.ready();
        for (let i = 0; i < 3; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
        return watch.stop();
      });
      assert.equal(stable.measures.restingOffPixelElements, 0, `clean DPR ${dpr}`);
      assert.equal(stable.measures.subpixelShifts, 0, `clean DPR ${dpr}`);
      const scaled = await page.evaluate(async () => {
        const target = document.getElementById("target");
        target.style.transformOrigin = "top left";
        target.style.transform = "translateY(0.25px) scale(1.25)";
        const watch = window.ouroFeel.layoutStability();
        await watch.ready();
        for (let i = 0; i < 3; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
        return watch.stop();
      });
      assert.equal(scaled.measures.restingOffPixelElements, 1, `scaled element DPR ${dpr}`);
      assert.deepEqual(scaled.details.filter((d) => d.measure === "restingOffPixelElements" && d.element.includes("#target")).map((d) => d.measurement).sort(), ["bottom-off-physical-pixel", "top-off-physical-pixel"]);

      await page.setContent(prepend);
      const result = await page.evaluate(async () => {
        let advance;
        const watch = window.ouroFeelLayoutStability({
          painted: () => new Promise((resolve) => { advance = resolve; }),
          quietly: (fn) => fn(),
        });
        const step = async () => {
          await new Promise((resolve) => requestAnimationFrame(resolve));
          advance();
          await Promise.resolve();
          await Promise.resolve();
        };
        await step();
        await watch.ready();
        await step();
        const target = document.getElementById("target");
        const scroller = document.getElementById("scroller");
        const row = document.createElement("div");
        row.style.height = "20px";
        document.getElementById("content").prepend(row);
        scroller.scrollTop += 20;
        await step();
        await step();
        const before = target.getBoundingClientRect().top;
        target.style.transform = "translateY(0.109375px)";
        target.style.width = "102px";
        await step();
        const shifted = target.getBoundingClientRect().top;
        target.style.transform = "";
        target.style.width = "100px";
        await step();
        return { result: watch.stop(), before, shifted };
      });
      assert.equal(result.before, 660.5);
      assert.equal(result.shifted, 660.609375);
      const shift = result.result.details.find((d) => d.measure === "subpixelShifts" && d.element.includes("#target"));
      assert.equal(shift?.valuePx, 0.109375, `one-frame drift DPR ${dpr}`);
      assert.equal(shift.before.y, 660.5);
      assert.equal(shift.after.y, 660.609375);
      assert.equal(shift.after.width - shift.before.width, 2, "a larger width change does not hide the vertical drift");
      const edge = result.result.details.find((d) => d.measure === "restingOffPixelElements" && d.element.includes("#target"));
      if (dpr === 2) assert.equal(edge, undefined, "a half CSS pixel is a whole physical pixel at DPR 2");
      else {
        assert.ok(edge, `resting fractional edge DPR ${dpr}`);
        assert.equal(edge.devicePixelRatio, dpr);
        assert.equal(edge.physicalPosition, 660.5 * dpr);
        assert.deepEqual(result.result.details.filter((d) => d.measure === "restingOffPixelElements" && d.element.includes("#target")).map((d) => d.measurement).sort(), ["bottom-off-physical-pixel", "top-off-physical-pixel"]);
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
});

test("layout precision suppresses input, real scroll and active animation, then resumes after settling", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
    await page.setContent(prepend);
    await page.addScriptTag({ content: feelProbeScript(root) });
    const result = await page.evaluate(async () => {
      let advance;
      const watch = window.ouroFeelLayoutStability({
        painted: () => new Promise((resolve) => { advance = resolve; }),
        quietly: (fn) => fn(),
      });
      const step = async () => {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        advance();
        await Promise.resolve();
        await Promise.resolve();
      };
      await step();
      await watch.ready();
      const target = document.getElementById("target");
      document.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, key: "ArrowDown" }));
      target.style.transform = "translateY(0.25px)";
      await step();
      document.getElementById("scroller").scrollTop = 10;
      await step();
      const animation = target.animate([{ transform: "translateY(0.25px)" }, { transform: "translateY(0.5px)" }], { duration: 5000, fill: "forwards" });
      await step();
      animation.finish();
      await step();
      animation.cancel();
      target.style.transform = "translateY(0.5px)";
      await step();
      target.style.transform = "translateY(0.625px)";
      await step();
      return watch.stop();
    });
    const shifts = result.details.filter((d) => d.measure === "subpixelShifts" && d.element.includes("#target"));
    assert.equal(shifts.length, 1, JSON.stringify(result));
    assert.equal(shifts[0].valuePx, 0.125);
    await page.close();
  } finally {
    await browser.close();
  }
});

test("layout precision reports unavailable comparisons instead of a clean result", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(clean);
    await page.addScriptTag({ content: feelProbeScript(root) });
    const result = await page.evaluate(async () => {
      const watch = window.ouroFeel.layoutStability();
      await watch.ready();
      return watch.stop();
    });
    for (const measure of ["restingOffPixelElements", "subpixelShifts"]) {
      assert.equal(result.measures[measure], undefined);
      assert.ok(result.unmeasured[measure]);
    }
    const newPhase = await page.evaluate(async () => {
      const watch = window.ouroFeel.layoutStability();
      await watch.ready();
      for (let i = 0; i < 3; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
      watch.phase("panel-toggle");
      return watch.stop();
    });
    for (const measure of ["restingOffPixelElements", "subpixelShifts"]) {
      assert.equal(newPhase.measures[measure], undefined, "a prior phase cannot supply this phase's comparison");
      assert.ok(newPhase.unmeasured[measure]);
    }
    await page.close();
  } finally {
    await browser.close();
  }
});
