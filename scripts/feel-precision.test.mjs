/* global window, document, requestAnimationFrame, KeyboardEvent */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import { test } from "node:test";
import { chromium, webkit } from "playwright";
import { feelProbeScript } from "./registry.mts";

const root = fileURLToPath(new URL("..", import.meta.url));
const clean = readFileSync(new URL("../feel/fixture/stability-precision-clean.html", import.meta.url), "utf8");
const prepend = readFileSync(new URL("../feel/fixture/stability-precision-prepend.html", import.meta.url), "utf8");
const opacity = readFileSync(new URL("../feel/fixture/stability-precision-opacity.html", import.meta.url), "utf8");

test("layout precision counts visible drift but not drift beneath zero opacity", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage();
      await page.setContent(opacity);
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
        for (const id of ["visible", "hidden"]) document.getElementById(id).style.top = "100.25px";
        await step();
        return watch.stop();
      });
      const shifts = result.details.filter((detail) => detail.measure === "subpixelShifts");
      assert.equal(shifts.find((detail) => detail.element.includes("#visible"))?.valuePx, 0.25, engine.name());
      assert.ok(!shifts.some((detail) => detail.element.includes("#hidden")), engine.name());
    } finally {
      await browser.close();
    }
  }
});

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

test("layout precision excludes transparent and ancestor-transformed edges without excluding visible overrides or target transforms", async () => {
  const browser = await chromium.launch();
  try {
    for (const dpr of [1, 2, 1.25]) {
      const page = await browser.newPage({ viewport: { width: 900, height: 900 }, deviceScaleFactor: dpr });
      for (const [name, ancestor, target, rootStyle, eligible] of [
        ["visible", "", "", "", true],
        ["own opacity zero", "", "opacity:0", "", false],
        ["ancestor opacity zero", "opacity:0", "opacity:1", "", false],
        ["partial opacity", "opacity:.5", "", "", true],
        ["body opacity zero", "", "", "body { opacity:0 }", false],
        ["html opacity zero", "", "", "html { opacity:0 }", false],
        ["ancestor translate", "transform:translateY(.25px)", "", "", false],
        ["ancestor scale", "transform:scale(1.25)", "", "", false],
        ["ancestor rotation", "transform:rotate(5deg)", "", "", false],
        ["individual translate", "translate:0 .25px", "", "", false],
        ["individual rotate", "rotate:5deg", "", "", false],
        ["individual scale", "scale:1.25", "", "", false],
        ["ancestor perspective", "perspective:500px", "", "", false],
        ["identity transform", "transform:translateY(0)", "", "", false],
        ["body transform", "", "", "body { transform:translateY(.25px) }", false],
        ["html transform", "", "", "html { transform:translateY(.25px) }", false],
        ["own transform", "", "transform:translateY(.125px) scale(1.25);transform-origin:top left", "", true],
        ["inherited visibility", "visibility:hidden", "", "", false],
        ["visible override", "visibility:hidden", "visibility:visible", "", true],
      ]) {
        await page.setContent(`<style>body { margin:0 } #target { position:absolute; top:100.25px; width:100px; height:20px; border:1px solid; box-sizing:border-box } ${rootStyle}</style><div style="${ancestor}"><div><div id="target" style="${target}"></div></div></div>`);
        await page.addScriptTag({ content: feelProbeScript(root) });
        const result = await page.evaluate(async () => {
          const watch = window.ouroFeel.layoutStability();
          await watch.ready();
          for (let i = 0; i < 3; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
          return watch.stop();
        });
        const edges = result.details.filter((detail) => detail.measure === "restingOffPixelElements" && detail.element.includes("#target"));
        assert.deepEqual(edges.map((detail) => detail.measurement).sort(), eligible ? ["bottom-off-physical-pixel", "top-off-physical-pixel"] : [], `${name}, DPR ${dpr}`);
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
});

test("layout precision keeps edges eligible when computed transform properties are unsupported", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent('<style>body { margin:0 } #target { position:absolute; top:100.25px; width:100px; height:20px; border:1px solid; box-sizing:border-box }</style><div id="ancestor"><div id="target"></div></div>');
    await page.addScriptTag({ content: feelProbeScript(root) });
    for (const property of ["transform", "translate", "rotate", "scale", "perspective"]) {
      for (const missing of ["", undefined]) {
        const result = await page.evaluate(async ({ property, missing }) => {
          const original = window.getComputedStyle;
          window.getComputedStyle = (...args) => {
            const style = original(...args);
            return new Proxy(style, {
              get(target, key) {
                if (key === property) return missing;
                const value = Reflect.get(target, key, target);
                return typeof value === "function" ? value.bind(target) : value;
              },
            });
          };
          const watch = window.ouroFeel.layoutStability();
          let result;
          try {
            await watch.ready();
            for (let i = 0; i < 3; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
          } finally {
            result = watch.stop();
            window.getComputedStyle = original;
          }
          return result;
        }, { property, missing });
        const edges = result.details.filter((detail) => detail.measure === "restingOffPixelElements" && detail.element.includes("#target"));
        assert.deepEqual(edges.map((detail) => detail.measurement).sort(), ["bottom-off-physical-pixel", "top-off-physical-pixel"], `${property}: ${String(missing)}`);
      }
    }
    await page.close();
  } finally {
    await browser.close();
  }
});

test("layout precision requires visible drift and two eligible snapshots before reporting edges", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    for (const ancestor of ["opacity:0", "transform:translateY(.25px)"]) {
      await page.setContent(`<style>body { margin:0 } #target { position:absolute; top:100.25px; width:100px; height:20px; border:1px solid; box-sizing:border-box }</style><div id="ancestor" style="${ancestor}"><div id="target"></div></div>`);
      await page.addScriptTag({ content: feelProbeScript(root) });
      const result = await page.evaluate(async () => {
        const run = async (reveal, settle) => {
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
          if (reveal) {
            // Removing an identity transform changes eligibility without moving the box.
            document.getElementById("ancestor").style.cssText = "";
          } else {
            target.style.top = "100.375px";
          }
          await step();
          if (settle) await step();
          return watch.stop();
        };
        const drift = await run(false, false);
        document.getElementById("target").style.top = "100.25px";
        const ancestor = document.getElementById("ancestor");
        const hiddenStyle = ancestor.style.opacity === "0" ? "opacity:0" : "transform:translateY(0)";
        ancestor.style.cssText = hiddenStyle;
        const firstVisible = await run(true, false);
        ancestor.style.cssText = hiddenStyle;
        const settledVisible = await run(true, true);
        return { drift, firstVisible, settledVisible };
      });
      const targetDetails = (result, measure) => result.details.filter((detail) => detail.measure === measure && detail.element.includes("#target"));
      assert.equal(targetDetails(result.drift, "subpixelShifts")[0]?.valuePx, ancestor === "opacity:0" ? undefined : 0.125, ancestor);
      assert.deepEqual(targetDetails(result.drift, "restingOffPixelElements"), [], ancestor);
      assert.deepEqual(targetDetails(result.firstVisible, "restingOffPixelElements"), [], ancestor);
      assert.deepEqual(targetDetails(result.settledVisible, "restingOffPixelElements").map((detail) => detail.measurement).sort(), ["bottom-off-physical-pixel", "top-off-physical-pixel"], ancestor);
    }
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
