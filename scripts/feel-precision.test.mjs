/* global window, document, requestAnimationFrame, KeyboardEvent, performance, ouroFeel, spring, springAt */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath, URL } from "node:url";
import { test } from "node:test";
import { chromium, webkit } from "playwright";
import { feelProbeScript } from "./registry.mts";
import ts from "typescript";
import { launchBrowser } from "./chromium-launch.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const clean = readFileSync(new URL("../feel/fixture/stability-precision-clean.html", import.meta.url), "utf8");
const prepend = readFileSync(new URL("../feel/fixture/stability-precision-prepend.html", import.meta.url), "utf8");

test("layout precision detects a single-frame prepend drift and resting physical pixels at each device scale", async () => {
  const browser = await launchBrowser(chromium);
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
      assert.deepEqual(scaled.details.filter((d) => d.measure === "restingOffPixelElements" && d.element.includes("#target")).map((d) => d.measurement).sort(), ["bottom-border-off-physical-pixel", "top-border-off-physical-pixel"]);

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
      assert.equal(edge, undefined, `a fraction from layout alone snaps to a whole pixel, so it is no finding at DPR ${dpr}`);
      await page.close();
    }
  } finally {
    await browser.close();
  }
});

test("layout precision suppresses input, real scroll and active animation, then resumes after settling", async () => {
  const browser = await launchBrowser(chromium);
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

test("layout precision ignores a one-layout-unit re-measure and still counts two", async () => {
  const browser = await launchBrowser(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
    await page.setContent(prepend);
    await page.addScriptTag({ content: feelProbeScript(root) });
    const widths = await page.evaluate(async () => {
      const found = {};
      for (const width of ["100.015625px", "100.03125px"]) {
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
        await step();
        await step();
        await step();
        target.style.width = width;
        await step();
        found[width] = watch.stop().details.filter((d) => d.measure === "subpixelShifts" && d.element.includes("#target")).map((d) => d.valuePx);
        target.style.width = "";
      }
      return found;
    });
    assert.deepEqual(widths, { "100.015625px": [], "100.03125px": [0.03125] });
    await page.close();
  } finally {
    await browser.close();
  }
});

test("layout precision counts an edge under a transformed ancestor, and excludes transparent ones, without excluding visible overrides or target transforms", async () => {
  const browser = await launchBrowser(chromium);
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
        ["ancestor translate", "transform:translateY(.25px)", "transform:none", "", true],
        ["ancestor scale", "transform:scale(1.25)", "transform:none", "", true],
        ["ancestor rotation", "transform:rotate(5deg)", "transform:none", "", true],
        ["individual translate", "translate:0 .25px", "transform:none", "", true],
        ["individual rotate", "rotate:5deg", "transform:none", "", true],
        ["individual scale", "scale:1.25", "transform:none", "", true],
        ["ancestor perspective", "perspective:500px", "transform:none", "", true],
        ["identity transform", "transform:translateY(0)", "transform:none", "", false],
        ["body transform", "", "transform:none", "body { transform:translateY(.25px) }", true],
        ["html transform", "", "transform:none", "html { transform:translateY(.25px) }", true],
        ["own transform", "", "transform:translateY(.125px) scale(1.25);transform-origin:top left", "", true],
        ["inherited visibility", "visibility:hidden", "", "", false],
        ["visible override", "visibility:hidden", "visibility:visible", "", true],
      ]) {
        await page.setContent(`<style>body { margin:0 } #target { position:absolute; top:100.25px; width:100px; height:20px; border:1px solid; box-sizing:border-box; transform:translateY(.25px) } ${rootStyle}</style><div style="${ancestor}"><div><div id="target" style="${target}"></div></div></div>`);
        await page.addScriptTag({ content: feelProbeScript(root) });
        const result = await page.evaluate(async () => {
          const watch = window.ouroFeel.layoutStability();
          await watch.ready();
          for (let i = 0; i < 3; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
          return watch.stop();
        });
        const edges = result.details.filter((detail) => detail.measure === "restingOffPixelElements" && detail.element.includes("#target"));
        assert.deepEqual(edges.map((detail) => detail.measurement).sort(), eligible ? ["bottom-border-off-physical-pixel", "top-border-off-physical-pixel"] : [], `${name}, DPR ${dpr}`);
      }
      await page.close();
    }
  } finally {
    await browser.close();
  }
});

test("layout precision keeps edges eligible when computed transform properties are unsupported", async () => {
  const browser = await launchBrowser(chromium);
  try {
    const page = await browser.newPage();
    await page.setContent('<style>body { margin:0 } #target { position:absolute; top:100.25px; width:100px; height:20px; border:1px solid; box-sizing:border-box; transform:translateY(.25px) }</style><div id="ancestor"><div id="target"></div></div>');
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
        // With the target's own transform unreadable there is no fraction to blame, so nothing counts.
        assert.deepEqual(edges.map((detail) => detail.measurement).sort(), property === "transform" ? [] : ["bottom-border-off-physical-pixel", "top-border-off-physical-pixel"], `${property}: ${String(missing)}`);
      }
    }
    await page.close();
  } finally {
    await browser.close();
  }
});

test("layout precision keeps excluded edges in drift comparisons and requires two eligible snapshots before reporting edges", async () => {
  const browser = await launchBrowser(chromium);
  try {
    const page = await browser.newPage();
    for (const ancestor of ["opacity:0"]) {
      await page.setContent(`<style>body { margin:0 } #target { position:absolute; top:100.25px; width:100px; height:20px; border:1px solid; box-sizing:border-box; transform:translateY(.25px) }</style><div id="ancestor" style="${ancestor}"><div id="target"></div></div>`);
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
      assert.deepEqual(targetDetails(result.settledVisible, "restingOffPixelElements").map((detail) => detail.measurement).sort(), ["bottom-border-off-physical-pixel", "top-border-off-physical-pixel"], ancestor);
    }
    await page.close();
  } finally {
    await browser.close();
  }
});

test("layout precision reports unavailable comparisons instead of a clean result", async () => {
  const browser = await launchBrowser(chromium);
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

test("resting off-pixel counts only a visible edge off the grid: a border, ring or outline when a transform puts its fraction there, and text only when it snaps apart from its row, never a bare box", async () => {
  const browser = await launchBrowser(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 1 });
    const edges = async (target) => {
      await page.setContent(`<style>body { margin:0 } #target { position:absolute; top:100.5px; left:10px; width:100px; height:20.25px; box-sizing:border-box; font:16px/20px sans-serif; ${target.style} }</style><div id="target">${target.text ?? ""}</div>`);
      await page.addScriptTag({ content: feelProbeScript(root) });
      const result = await page.evaluate(async () => {
        const watch = window.ouroFeel.layoutStability();
        await watch.ready();
        for (let i = 0; i < 3; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
        return watch.stop();
      });
      return result.details.filter((d) => d.measure === "restingOffPixelElements" && d.element.includes("#target")).map((d) => d.measurement);
    };
    assert.deepEqual(await edges({ style: "" }), [], "a bare box draws nothing");
    assert.deepEqual(await edges({ style: "border:1px solid transparent" }), [], "a transparent border draws nothing");
    assert.deepEqual(await edges({ style: "background:#ccc" }), [], "a fill's edge is not a hairline");
    assert.deepEqual(await edges({ style: "box-shadow:0 8px 16px #0006" }), [], "a blurred shadow is not a hairline");
    const screenReaderOnly = "width:1px; height:1px; overflow:hidden; clip:rect(0,0,0,0); white-space:nowrap";
    assert.deepEqual(await edges({ style: screenReaderOnly, text: "<span>Hello</span>" }), [], "text inside a screen-reader-only clip is not seen");
    assert.ok((await edges({ style: "border:1px solid #000; transform:translateY(.25px)" })).includes("top-border-off-physical-pixel"));
    assert.ok((await edges({ style: "box-shadow:0 0 0 1px #000; transform:translateY(.25px)" })).includes("top-ring-off-physical-pixel"));
    assert.ok((await edges({ style: "outline:2px solid #00f; transform:translateY(.25px)" })).includes("top-outline-off-physical-pixel"));
    assert.deepEqual(await edges({ style: "border:1px solid #000" }), [], "a border at a fraction layout gave it snaps to the pixel");
    assert.deepEqual(await edges({ style: "", text: "Hello" }), [], "a line of text is drawn on the nearest pixel, so its box's fraction is not a finding");
    await page.close();
  } finally {
    await browser.close();
  }
});

test("subpixel shifts count only visible content, and a panel toggle skips the panel's own subtree", async () => {
  const browser = await launchBrowser(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
    await page.setContent(`<style>body { margin:0 } #ink, #ghost, #panel, #other { position:absolute; left:0; width:50px; height:20px } #ink { top:10px; background:#000 } #ghost { top:40px } #panel { top:70px; background:#ccc } #other { top:200px; background:#ccc }</style><div id="ink"></div><div id="ghost"></div><div id="panel"><div id="inner" style="position:absolute;top:0;width:10px;height:10px;background:#000"></div></div><div id="other"></div>`);
    await page.addScriptTag({ content: feelProbeScript(root) });
    const result = await page.evaluate(async () => {
      const step = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const watch = window.ouroFeel.layoutStability();
      await watch.ready();
      await step();
      document.getElementById("ink").style.top = "10.25px";
      document.getElementById("ghost").style.top = "40.25px";
      await step();
      watch.phase("panel-toggle", document.getElementById("panel"));
      await step();
      document.getElementById("panel").style.height = "60px";
      document.getElementById("inner").style.top = "20px";
      document.getElementById("other").style.top = "260px";
      await step();
      await step();
      return watch.stop();
    });
    const named = (measure) => result.details.filter((d) => d.measure === measure).map((d) => d.element);
    assert.ok(named("subpixelShifts").some((e) => e.includes("#ink")));
    assert.ok(!named("subpixelShifts").some((e) => e.includes("#ghost")), "content with nothing painted cannot visibly shift");
    const jumps = named("panelToggleGeometryJumps");
    assert.ok(jumps.some((e) => e.includes("#other")), "a sibling outside the panel moved");
    assert.ok(!jumps.some((e) => e.includes("#panel") || e.includes("#inner")), "the panel's own change is its intended transition");
    await page.close();
  } finally {
    await browser.close();
  }
});

test("subpixel shifts excuse the frame after an animation reports finished for its own subtree only", async () => {
  const browser = await launchBrowser(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 900 } });
    await page.setContent(`<style>body { margin:0 } #fin { position:absolute; top:0; left:0; width:100px; height:60px } .ink { position:absolute; left:0; width:20px; height:20px; background:#000 } #inside { top:10px } #outside { top:300px }</style><div id="fin"><div class="ink" id="inside"></div></div><div class="ink" id="outside"></div>`);
    await page.addScriptTag({ content: feelProbeScript(root) });
    const result = await page.evaluate(async () => {
      const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
      const watch = window.ouroFeel.layoutStability();
      await watch.ready();
      await frame();
      await frame();
      watch.phase("panel-toggle", document.getElementById("fin"));
      const animation = document.getElementById("fin").animate([{ left: "0px" }, { left: "20px" }], { duration: 120, fill: "forwards" });
      while (animation.playState !== "finished") await frame();
      await frame();
      document.getElementById("inside").style.top = "10.25px";
      document.getElementById("outside").style.top = "300.25px";
      for (let i = 0; i < 6; i += 1) await frame();
      return watch.stop();
    });
        const shifted = result.details.filter((d) => d.measure === "subpixelShifts").map((d) => d.element);
    assert.ok(shifted.some((e) => e.includes("#outside")), "an element outside the animation's subtree still counts");
    assert.ok(!shifted.some((e) => e.includes("#inside")), "the animation's own subtree settles");
    await page.close();
  } finally {
    await browser.close();
  }
});

test("a panel's wrappers and followers reflow with it without being panel-toggle jumps, while a sibling that moves sideways still is", async () => {
  const browser = await launchBrowser(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
    await page.setContent(`<style>body { margin:0 } #wrap { width:300px; background:#eee } #panel { height:50px; background:#ccc } #after { height:20px; background:#999 } #side { position:absolute; top:300px; left:400px; width:50px; height:20px; background:#ccc }</style><div id="wrap"><div id="panel"></div><div id="after"></div></div><div id="side"></div>`);
    await page.addScriptTag({ content: feelProbeScript(root) });
    const result = await page.evaluate(async () => {
      const step = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const watch = window.ouroFeel.layoutStability();
      await watch.ready();
      watch.phase("panel-toggle", document.getElementById("panel"));
      await step();
      document.getElementById("panel").style.height = "116px";
      await step();
      await step();
      document.getElementById("side").style.left = "440px";
      await step();
      await step();
      return watch.stop();
    });
    const jumps = result.details.filter((d) => d.measure === "panelToggleGeometryJumps").map((d) => d.element);
    assert.ok(!jumps.some((e) => e.includes("#wrap") || e.includes("#after") || e.includes("#panel")), "the panel's own reflow is not a jump");
    assert.ok(jumps.some((e) => e.includes("#side")), "an unrelated sideways move still is");
    await page.close();
  } finally {
    await browser.close();
  }
});

async function railToggle() {
  const browser = await launchBrowser(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
    await page.setContent(`<style>body { margin:0 } #row { display:flex; width:800px; height:200px } #main { flex:1; padding-right:20px; background:#eee } #inner { height:40px; background:#ccc } #open { width:80px; height:30px; margin-left:auto; background:#999 } #rail { display:none; width:300px; background:#ccc } </style><div id="row"><div id="main"><div id="inner"></div><div id="open"></div></div><div id="rail"></div></div>`);
    await page.addScriptTag({ content: feelProbeScript(root) });
    const result = await page.evaluate(async () => {
      const step = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const watch = window.ouroFeel.layoutStability();
      await watch.ready();
      watch.phase("panel-toggle", document.getElementById("rail"));
      await step();
      document.getElementById("rail").style.display = "block";
      await step();
      await step();
      return watch.stop();
    });
    await page.close();
    return result.details.filter((d) => d.measure === "panelToggleGeometryJumps").map((d) => d.element);
  } finally {
    await browser.close();
  }
}

test("what sits beside a side panel gives up its width when the panel opens without that being a panel-toggle jump", async () => {
  const jumps = await railToggle();
  assert.deepEqual(jumps, []);
});

test("a side panel's neighbour that moves further than the room it gave up, or down, is still a panel-toggle jump", async () => {
  const browser = await launchBrowser(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
    await page.setContent(`<style>body { margin:0 } #row { display:flex; width:800px; height:200px } #main { flex:1; background:#eee } #down { height:40px; background:#ccc } #rail { display:none; width:300px; background:#ccc } #far { position:absolute; top:400px; left:100px; width:50px; height:20px; background:#ccc }</style><div id="row"><div id="main"><div id="down"></div></div><div id="rail"></div></div><div id="far"></div>`);
    await page.addScriptTag({ content: feelProbeScript(root) });
    const result = await page.evaluate(async () => {
      const step = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const watch = window.ouroFeel.layoutStability();
      await watch.ready();
      watch.phase("panel-toggle", document.getElementById("rail"));
      await step();
      document.getElementById("rail").style.display = "block";
      document.getElementById("down").style.marginTop = "30px";
      document.getElementById("far").style.left = "160px";
      await step();
      await step();
      return watch.stop();
    });
    const jumps = result.details.filter((d) => d.measure === "panelToggleGeometryJumps").map((d) => d.element);
    assert.ok(jumps.some((e) => e.includes("#down")), "a neighbour that also drops vertically is still a jump");
    assert.ok(jumps.some((e) => e.includes("#far")), "an element outside the row that moves is still a jump");
    assert.ok(!jumps.some((e) => e.includes("#main") && !e.includes("#down")), "the column narrowing for the panel is not");
    await page.close();
  } finally {
    await browser.close();
  }
});

test("a panel that leaves the layout moves what follows it without that being a panel-toggle jump", async () => {
  const browser = await launchBrowser(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
    await page.setContent(`<style>body { margin:0 } #panel { height:80px; background:#ccc } #after { height:20px; background:#999 }</style><div id="panel"></div><div id="after"></div>`);
    await page.addScriptTag({ content: feelProbeScript(root) });
    const result = await page.evaluate(async () => {
      const step = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const watch = window.ouroFeel.layoutStability();
      await watch.ready();
      watch.phase("panel-toggle", document.getElementById("panel"));
      await step();
      document.getElementById("panel").style.display = "none";
      await step();
      await step();
      return watch.stop();
    });
    const jumps = result.details.filter((d) => d.measure === "panelToggleGeometryJumps");
    assert.deepEqual(jumps, [], "the element after a closed panel follows it up");
    await page.close();
  } finally {
    await browser.close();
  }
});

test("a panel's wrapper counts as a jump when it shifts sideways as well as growing", async () => {
  const browser = await launchBrowser(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
    await page.setContent(`<style>body { margin:0 } #wrap { position:relative; left:0; width:300px; background:#eee } #panel { height:50px; background:#ccc }</style><div id="wrap"><div id="panel"></div></div>`);
    await page.addScriptTag({ content: feelProbeScript(root) });
    const result = await page.evaluate(async () => {
      const step = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const watch = window.ouroFeel.layoutStability();
      await watch.ready();
      watch.phase("panel-toggle", document.getElementById("panel"));
      await step();
      document.getElementById("panel").style.height = "116px";
      document.getElementById("wrap").style.left = "30px";
      await step();
      await step();
      return watch.stop();
    });
    const jumps = result.details.filter((d) => d.measure === "panelToggleGeometryJumps").map((d) => d.element);
    assert.ok(jumps.some((e) => e.includes("#wrap")), "a wrapper that also shifts is a jump");
    await page.close();
  } finally {
    await browser.close();
  }
});

test("a scroll moves content without being a panel-toggle jump, while a real reflow in the same phase still is", async () => {
  const browser = await launchBrowser(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
    await page.setContent(`<style>body { margin:0 } #scroller { height:100px; width:200px; overflow:auto } #tall { height:1000px; background:#ccc } #other { position:absolute; top:300px; left:300px; width:50px; height:20px; background:#ccc }</style><div id="scroller"><div id="tall"></div></div><div id="other"></div>`);
    await page.addScriptTag({ content: feelProbeScript(root) });
    const result = await page.evaluate(async () => {
      const step = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const watch = window.ouroFeel.layoutStability();
      await watch.ready();
      watch.phase("panel-toggle");
      await step();
      document.getElementById("scroller").scrollTop = 300;
      await step();
      await step();
      document.getElementById("other").style.top = "340px";
      await step();
      await step();
      return watch.stop();
    });
    const jumps = result.details.filter((d) => d.measure === "panelToggleGeometryJumps").map((d) => d.element);
    assert.ok(!jumps.some((e) => e.includes("#tall")), "scrolled content is not a jump");
    assert.ok(jumps.some((e) => e.includes("#other")), "a reflow still is");
    await page.close();
  } finally {
    await browser.close();
  }
});

test("a clip-path reveal excuses only what lies wholly in the region it cuts away, and not for long when it is held", async () => {
  const browser = await launchBrowser(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
    const run = async (change, state = "running", settle = 2) => {
      await page.setContent(`<style>body { margin:0 } @keyframes reveal { from { clip-path: inset(100px 0 0 0) } to { clip-path: inset(99px 0 0 0) } } #before { height:20px; background:#ddd } #frame { position:relative; width:300px; height:300px; background:#eee; animation: reveal 100s linear both ${state} } #hid, #vis { position:absolute; left:0; width:50px; background:#ccc } #hid { top:0; height:40px } #vis { top:150px; height:40px }</style><div id="before"></div><div id="frame"><div id="hid"></div><div id="vis"></div></div>`);
      await page.addScriptTag({ content: feelProbeScript(root) });
      return page.evaluate(async ({ change, settle }) => {
        const step = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const watch = window.ouroFeel.layoutStability();
        await watch.ready();
        watch.phase("panel-toggle");
        for (let i = 0; i < settle; i += 1) await step();
        const [id, prop, value] = change;
        document.getElementById(id).style[prop] = value;
        await step();
        await step();
        return watch.stop();
      }, { change, settle });
    };
    const named = async (change, state, settle) => (await run(change, state, settle)).details.filter((d) => d.measure === "panelToggleGeometryJumps").map((d) => d.element.split(">").pop());
    const hide = ["hid", "height", "60px"];
    const show = ["vis", "top", "170px"];
    const outside = ["before", "height", "60px"];
    assert.deepEqual(await named(hide), [], "a change wholly in the cut-away band is hidden");
    assert.ok((await named(show)).length > 0, "a change in the visible part of a partial clip is a jump");
    assert.ok((await named(outside)).length > 0, "a box outside the clipped element that shifts is a jump");
    assert.ok((await named(hide, "paused", 12)).length > 0, "a clip held in place indefinitely excuses nothing");
    await page.close();
  } finally {
    await browser.close();
  }
});

// A field like Composer's: the frame draws the ring for the text inside it (an outline from the keyboard, or after a press
// the field cue, its border in the ring colour), and its expand clip runs from the top. #ring is the layer that can draw
// the frame's edge along the clip, outside it.
const focusField = `<style>
  body { margin:0 }
  #root { position:relative; margin:40px; width:300px }
  #frame { position:relative; box-sizing:border-box; height:120px; border:1px solid rgb(128, 128, 128); border-radius:12px; outline-offset:2px }
  #frame.keyboard { outline:2px solid rgb(0, 0, 255) }
  #frame.ouro-field-cue[data-ouro-pressed-within] { border-color:rgb(0, 0, 255) }
  textarea { display:block; width:100%; height:100%; margin:0; border:0; outline:0; box-sizing:border-box; resize:none }
  #ring { position:absolute; left:0; right:0; bottom:0; box-sizing:border-box; display:none; pointer-events:none; border-radius:12px }
</style><div id="root" data-ouro="composer"><div id="frame" class="ouro-field-cue" data-ouro-part="frame"><textarea></textarea></div><span id="ring"></span></div>`;

async function focusWatch(page, script, arg) {
  await page.addScriptTag({ content: feelProbeScript(root) });
  return page.evaluate(async ({ script, arg }) => {
    const step = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const watch = window.ouroFeel.layoutStability();
    await watch.ready();
    await new Function("step", "arg", `return (async () => { ${script} })()`)(step, arg);
    return watch.stop();
  }, { script, arg });
}

const moveClip = `
  const frame = document.getElementById("frame");
  const ring = document.getElementById("ring");
  document.querySelector("textarea").focus();
  if (arg.mode === "keyboard") frame.classList.add("keyboard");
  else frame.setAttribute("data-ouro-pressed-within", "");
  await step();
  for (const inset of [40, 30, 20, 10, 0]) {
    frame.style.clipPath = arg.shape === "polygon"
      ? "polygon(-4px calc(100% + 4px), -4px " + inset + "px, calc(100% + 4px) " + inset + "px, calc(100% + 4px) calc(100% + 4px))"
      : "inset(" + inset + "px -4px -4px -4px round 16px)";
    if (arg.ring) {
      const style = getComputedStyle(frame);
      ring.style.display = "block";
      ring.style.height = (120 - inset) + "px";
      ring.style.border = style.borderTopWidth + " " + style.borderTopStyle + " " + style.borderTopColor;
      ring.style.outline = style.outlineWidth + " " + style.outlineStyle + " " + style.outlineColor;
      ring.style.outlineOffset = style.outlineOffset;
    }
    await step();
  }
  frame.style.clipPath = "";
  ring.style.display = "none";
  await step();
  await step();
`;

test("focus ring drops: a clip that cuts the focused field's ring or field cue is a finding, in Chromium and WebKit", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
      for (const [mode, shape, measurement, valuePx] of [
        ["keyboard", "inset", "outline-cut-top", 44],
        ["cue", "inset", "field-cue-cut-top", 40],
        ["keyboard", "polygon", "outline-cut-top", 44],
        ["cue", "polygon", "field-cue-cut-top", 40],
      ]) {
        await page.setContent(focusField);
        const result = await focusWatch(page, moveClip, { mode, shape, ring: false });
        const label = `${engine.name()} ${mode} ${shape}`;
        assert.equal(result.measures.focusRingDrops, 1, label);
        const [detail] = result.details.filter((d) => d.measure === "focusRingDrops");
        assert.match(detail.element, /div#frame:0$/, label);
        assert.equal(detail.measurement, measurement, label);
        assert.equal(detail.valuePx, valuePx, label);
        assert.equal(detail.after.y - detail.before.y, valuePx, `${label}: the clip's top is that far into the ring`);
        assert.ok(detail.clippers?.some((c) => /div#frame[^ ]* box=/.test(c)), `${label}: the finding names the clip that cut the ring`);
      }
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

test("focus ring drops: a frame whose box moves between the reads of one frame is not judged cut, in Chromium and WebKit", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
      await page.setContent(focusField);
      const result = await focusWatch(page, `
        const target = document.getElementById("frame");
        const read = target.getBoundingClientRect.bind(target);
        let calls = 0;
        target.getBoundingClientRect = () => {
          const rect = read();
          calls += 1;
          return new DOMRect(rect.x, rect.y, rect.width - calls, rect.height);
        };
        ` + moveClip, { mode: "keyboard", shape: "inset", ring: false });
      assert.equal(result.measures.focusRingDrops, 0, engine.name());
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

test("focus ring drops: a ring drawn along the clip's edge, outside it, keeps the indicator whole, in Chromium and WebKit", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
      for (const [mode, shape] of [["keyboard", "inset"], ["cue", "inset"], ["keyboard", "polygon"], ["cue", "polygon"]]) {
        await page.setContent(focusField);
        const result = await focusWatch(page, moveClip, { mode, shape, ring: true });
        const label = `${engine.name()} ${mode} ${shape}`;
        assert.equal(result.unmeasured?.focusRingDrops, undefined, label);
        assert.equal(result.measures.focusRingDrops, 0, label);
      }
      // A ring in another colour, or one that stops short of the clip's edge, draws nothing in the cut's place.
      for (const change of ['ring.style.outlineColor = "rgb(255, 0, 0)"', 'ring.style.height = (100 - inset) + "px"']) {
        await page.setContent(focusField);
        const result = await focusWatch(page, moveClip.replace("await step();\n  }", `${change};\n    await step();\n  }`), { mode: "keyboard", shape: "inset", ring: true });
        assert.equal(result.measures.focusRingDrops, 1, `${engine.name()} ${change}`);
      }
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

// The frame hands its edge to the ring layer while the clip moves: it paints its own border and ring transparent, so the edge is
// drawn once, and the ring draws them as they were.
const handOff = `
  const frame = document.getElementById("frame");
  const ring = document.getElementById("ring");
  document.querySelector("textarea").focus();
  if (arg.mode === "keyboard") frame.classList.add("keyboard");
  else frame.setAttribute("data-ouro-pressed-within", "");
  await step();
  const style = getComputedStyle(frame);
  const border = style.borderTopWidth + " " + style.borderTopStyle + " " + style.borderTopColor;
  const outline = (arg.width ?? style.outlineWidth) + " " + style.outlineStyle + " " + style.outlineColor;
  const offset = style.outlineOffset;
  for (const inset of [40, 20, 0]) {
    frame.style.clipPath = "polygon(-4px calc(100% + 4px), -4px " + inset + "px, calc(100% + 4px) " + inset + "px, calc(100% + 4px) calc(100% + 4px))";
    if (arg.ring) {
      ring.style.display = "block";
      ring.style.height = (120 - inset) + "px";
      ring.style.border = border;
      ring.style.outline = outline;
      ring.style.outlineOffset = offset;
    }
    frame.style.borderColor = "transparent";
    frame.style.outlineColor = "transparent";
    await step();
  }
  frame.style.clipPath = "";
  frame.style.borderColor = "";
  frame.style.outlineColor = "";
  ring.style.display = "none";
  await step();
  await step();
`;

test("focus ring drops: a ring handed to another element that draws it whole is kept, and one handed to nothing is a drop, in Chromium and WebKit", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
      for (const [mode, arg, expected] of [
        ["keyboard", { ring: true }, undefined],
        ["cue", { ring: true }, undefined],
        ["keyboard", { ring: false }, "outline-dropped"],
        ["cue", { ring: false }, "field-cue-dropped"],
        // A ring of another width is not the frame's.
        ["keyboard", { ring: true, width: "3px" }, "outline-dropped"],
      ]) {
        await page.setContent(focusField);
        const result = await focusWatch(page, handOff, { mode, ...arg });
        const label = `${engine.name()} ${mode} ${JSON.stringify(arg)}`;
        assert.equal(result.unmeasured?.focusRingDrops, undefined, label);
        assert.equal(result.measures.focusRingDrops, expected ? 1 : 0, label);
        if (expected) assert.equal(result.details.find((d) => d.measure === "focusRingDrops").measurement, expected, label);
      }
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

test("focus ring drops: an ancestor's overflow cuts a ring past its padding box, unless the ring sits inside or escapes it by position", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
      const ring = (layout) => `<style>body { margin:0 } .box { width:200px; height:60px; margin:40px; border:3px solid #ccc } button { display:block; margin:0; width:100px; height:30px; border:0; outline:2px solid rgb(0, 0, 255); outline-offset:2px }</style>${layout}`;
      const focus = 'document.getElementById("target").focus(); await step(); await step(); await step();';
      for (const [layout, expected, label] of [
        [`<div class="box" style="overflow:hidden"><button id="target">A</button></div>`, { measurement: "outline-cut-top", valuePx: 4 }, "flush in a clipped box"],
        [`<div class="box" style="overflow:auto"><button id="target">A</button></div>`, { measurement: "outline-cut-top", valuePx: 4 }, "flush in a scroller"],
        [`<div class="box" style="overflow-x:auto; overflow-y:visible"><button id="target" style="margin-left:4px">A</button></div>`, { measurement: "outline-cut-top", valuePx: 4 }, "a scroller on one axis clips the other too"],
        [`<div class="box" style="contain:paint"><button id="target">A</button></div>`, { measurement: "outline-cut-top", valuePx: 4 }, "contained paint"],
        [`<div class="box" style="clip-path:inset(10px 0 0 0)"><div style="padding:8px"><button id="target" style="margin-top:20px">A</button></div></div>`, undefined, "an ancestor's clip that stops above the ring"],
        [`<div class="box" style="clip-path:inset(30px 0 0 0)"><div style="padding:8px"><button id="target" style="margin-top:20px">A</button></div></div>`, { measurement: "outline-cut-top", valuePx: 3 }, "an ancestor's clip through the ring"],
        [`<div class="box" style="overflow:hidden; padding:4px"><button id="target">A</button></div>`, undefined, "inside the padding box"],
        [`<div class="box" style="overflow:hidden"><button id="target" style="outline-offset:-4px">A</button></div>`, undefined, "an inset ring"],
        [`<div class="box" style="overflow:hidden"><button id="target" style="position:absolute; top:100px; left:100px">A</button></div>`, undefined, "positioned out of a box that is not its containing block"],
        [`<div class="box" style="overflow:hidden; position:relative"><button id="target" style="position:absolute; top:-10px; left:10px">A</button></div>`, { measurement: "outline-cut-top", valuePx: 14 }, "positioned in its containing block"],
        [`<div class="box" style="overflow:hidden; position:relative"><button id="target" style="position:fixed; top:-10px; left:10px">A</button></div>`, undefined, "fixed, out of every box"],
      ]) {
        await page.setContent(ring(layout));
        const result = await focusWatch(page, focus);
        const found = result.details.filter((d) => d.measure === "focusRingDrops");
        const name = `${engine.name()} ${label}`;
        assert.equal(result.measures.focusRingDrops, expected ? 1 : 0, name);
        if (expected) {
          assert.equal(found[0].measurement, expected.measurement, name);
          assert.equal(Math.round(found[0].valuePx * 100) / 100, expected.valuePx, name);
          assert.match(found[0].element, /button#target:0$/, name);
        }
      }
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

test("focus ring drops: a ring that vanishes while focus stays is a drop, unless a press took it away, and focus with no ring is unmeasured", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
      const buttons = `<style>body { margin:0 } button { margin:40px; outline:none } .ring { outline:2px solid rgb(0, 0, 255) } #thumb { position:relative; display:inline-block; width:20px; height:20px; outline:2px solid rgb(0, 0, 255) } #thumb input { position:absolute; width:1px; height:1px; margin:-1px; padding:0; border:0; overflow:hidden; clip-path:inset(50%); outline:auto }</style>
        <button id="dropped" class="ring">Dropped</button><button id="pressed" class="ring">Pressed</button><button id="bare">Bare</button><span id="thumb"><input type="range"></span>`;
      await page.setContent(buttons);
      const result = await focusWatch(page, `
        for (const id of ["dropped", "pressed"]) {
          const button = document.getElementById(id);
          button.focus();
          await step();
          if (id === "pressed") button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
          button.classList.remove("ring");
          await step();
          await step();
        }
        document.querySelector("#thumb input").focus();
        await step();
        await step();
      `);
      const found = result.details.filter((d) => d.measure === "focusRingDrops");
      assert.equal(result.measures.focusRingDrops, 1, engine.name());
      assert.match(found[0].element, /button#dropped:0$/, engine.name());
      assert.equal(found[0].measurement, "outline-dropped", engine.name());
      assert.equal(found[0].valuePx, 2, engine.name());
      // A visually hidden input is not the ring: the thumb around it draws it, whole.
      assert.ok(!found.some((d) => d.element.includes("input")), engine.name());

      await page.setContent(buttons);
      const unmeasured = await focusWatch(page, 'document.getElementById("bare").focus(); await step(); await step();');
      assert.equal(unmeasured.measures.focusRingDrops, undefined, engine.name());
      assert.match(unmeasured.unmeasured.focusRingDrops, /focus indicator/, engine.name());
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

test("scroll affordance: an Ouro element that scrolls with no scrollbar taking room and no drawn affordance is a finding, in Chromium and WebKit", async () => {
  // Playwright's headless Chromium hides scrollbars unless asked not to; the last case below is the sweep's default launch.
  for (const [engine, options, hiddenBars] of [[chromium, { ignoreDefaultArgs: ["--hide-scrollbars"] }, false], [webkit, {}, false], [chromium, {}, true]]) {
    const browser = await launchBrowser(engine, options);
    try {
      const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
      // A styled ::-webkit-scrollbar takes room in both engines, so the classic case does not depend on the host's overlay setting.
      const surface = (scroller, beside = "", inside = "") => `<style>body { margin:0 } .classic::-webkit-scrollbar { width:8px; height:8px } .classic::-webkit-scrollbar-thumb { background:#888 }</style>
        <div data-ouro="list" style="position:relative; margin:40px; width:200px"><div id="target" style="height:60px; ${scroller}">${inside}<div style="width:120px; height:240px">Rows</div></div>${beside}</div>`;
      const thumb = (attributes, style = "") => `<span ${attributes} style="position:absolute; top:4px; right:2px; width:3px; height:20px; background:#888; ${style}"></span>`;
      for (const [label, html, expected] of [
        ["no scrollbar at all", surface("overflow-y:auto; scrollbar-width:none"), { measurement: "y-scroll-without-affordance", valuePx: 180 }],
        ["a scrollbar the page hides as overlay scrollbars hide at rest", surface("overflow-y:scroll; scrollbar-width:none"), { measurement: "y-scroll-without-affordance", valuePx: 180 }],
        ["sideways", surface("overflow-x:auto; overflow-y:hidden; scrollbar-width:none", "", '<div style="width:600px; height:1px"></div>'), { measurement: "x-scroll-without-affordance", valuePx: 400 }],
        ["a classic scrollbar that takes room", `${surface("overflow-y:auto").replace('id="target"', 'id="target" class="classic"')}`, hiddenBars ? { measurement: "y-scroll-without-affordance", valuePx: 180 } : undefined],
        ["an Ouro thumb beside it", surface("overflow-y:auto; scrollbar-width:none", thumb("data-ouro-scroll-affordance")), undefined],
        ["an Ouro thumb inside it", surface("overflow-y:auto; scrollbar-width:none", "", thumb("data-ouro-scroll-affordance")), undefined],
        ["Composer's thumb", surface("overflow-y:auto; scrollbar-width:none", thumb('data-slot="composer-scroll-thumb"')), undefined],
        ["a hidden thumb", surface("overflow-y:auto; scrollbar-width:none", thumb("data-ouro-scroll-affordance hidden")), { measurement: "y-scroll-without-affordance", valuePx: 180 }],
        ["a transparent thumb", surface("overflow-y:auto; scrollbar-width:none", thumb("data-ouro-scroll-affordance", "opacity:0")), { measurement: "y-scroll-without-affordance", valuePx: 180 }],
        ["a dialog's own controls that step it, marked for the dialog", `<div role="dialog">${surface("overflow-y:auto; scrollbar-width:none")}${thumb("data-ouro-scroll-affordance-in-dialog")}</div>`, undefined],
        ["a dialog's controls that are hidden", `<div role="dialog">${surface("overflow-y:auto; scrollbar-width:none")}${thumb("data-ouro-scroll-affordance-in-dialog hidden")}</div>`, { measurement: "y-scroll-without-affordance", valuePx: 180 }],
        ["a dialog's controls not marked for the dialog", `<div role="dialog">${surface("overflow-y:auto; scrollbar-width:none")}${thumb("")}</div>`, { measurement: "y-scroll-without-affordance", valuePx: 180 }],
        ["a marked control outside any dialog", `${surface("overflow-y:auto; scrollbar-width:none")}${thumb("data-ouro-scroll-affordance-in-dialog")}`, { measurement: "y-scroll-without-affordance", valuePx: 180 }],
        ["an unmarked thumb", surface("overflow-y:auto; scrollbar-width:none", thumb("")), { measurement: "y-scroll-without-affordance", valuePx: 180 }],
      ]) {
        await page.setContent(html);
        await page.addScriptTag({ content: feelProbeScript(root) });
        const result = await page.evaluate(async () => {
          const watch = window.ouroFeel.layoutStability();
          await watch.ready();
          for (let i = 0; i < 3; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
          // A surface is judged only once it has been at rest past a thumb's longest wait.
          await new Promise((resolve) => window.setTimeout(resolve, 2600));
          for (let i = 0; i < 3; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
          return watch.stop();
        });
        const name = `${engine.name()}${hiddenBars ? " with scrollbars hidden" : ""} ${label}`;
        assert.equal(result.unmeasured?.scrollAffordanceMissing, undefined, name);
        assert.equal(result.measures.scrollAffordanceMissing, expected ? 1 : 0, name);
        if (expected) {
          const [detail] = result.details.filter((d) => d.measure === "scrollAffordanceMissing");
          assert.match(detail.element, /div#target:0$/, name);
          assert.equal(detail.measurement, expected.measurement, name);
          assert.equal(detail.valuePx, expected.valuePx, name);
        }
      }
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

test("boot jumps are judged only until the boot ends: a block that moves after endBoot is no boot jump, while one that moves before it is", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
      for (const [label, endFirst, expected] of [["before the end", false, 1], ["after the end", true, 0]]) {
        await page.setContent('<div data-ouro="card" style="height:300px; display:flow-root"><p id="late" style="margin:0">Following content</p></div>');
        await page.addScriptTag({ content: feelProbeScript(root) });
        const result = await page.evaluate(async (endFirst) => {
          const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
          const watch = window.ouroFeel.layoutStability();
          await watch.ready();
          for (let i = 0; i < 3; i++) await frame();
          if (endFirst) watch.endBoot();
          document.getElementById("late").style.marginTop = "40px";
          for (let i = 0; i < 4; i++) await frame();
          return watch.stop();
        }, endFirst);
        assert.equal(result.measures.bootGeometryJumps, expected, `${engine.name()} ${label} ${JSON.stringify(result.details)}`);
      }
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

test("scroll affordance: content clipped without scrolling, a scroller outside Ouro's components, or one that only overflows mid-animation is unmeasured", async () => {
  const browser = await launchBrowser(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
    for (const [label, html, script] of [
      ["clipped, not scrolled", `<div data-ouro="card"><div style="height:60px; overflow:hidden"><div style="height:240px"></div></div></div>`, ""],
      ["outside any Ouro component", `<div style="height:60px; overflow:auto; scrollbar-width:none"><div style="height:240px"></div></div>`, ""],
      ["overflowing only while it grows", `<div data-ouro="list"><div id="grow" style="height:60px; overflow:auto; scrollbar-width:none"><div style="height:30px"></div></div></div>`,
        'document.querySelector("#grow > div").animate([{ height: "30px" }, { height: "240px" }, { height: "30px" }], { duration: 2000 });'],
    ]) {
      await page.setContent(html);
      await page.addScriptTag({ content: feelProbeScript(root) });
      const result = await page.evaluate(async (script) => {
        const watch = window.ouroFeel.layoutStability();
        await watch.ready();
        new Function(script)();
        for (let i = 0; i < 6; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
        return watch.stop();
      }, script);
      assert.equal(result.measures.scrollAffordanceMissing, undefined, label);
      assert.match(result.unmeasured.scrollAffordanceMissing, /scrolls/, label);
    }
    await page.close();
  } finally {
    await browser.close();
  }
});

// Ouro's own spring, as the page runs it, and an item a pointer drags and lets go: it springs back, jumps back at once,
// jumps half the way back and springs the rest, snaps back in two frames, or eases back linearly over 100 ms. The last two
// mark the item settling while they run, as Ouro's spring does.
const springScript = `${ts.transpile(readFileSync(new URL("../registry/ouro/lib/ouro/spring.ts", import.meta.url), "utf8").replace(/^export .*$/gm, ""), { target: 99 })}\nwindow.spring = spring;`;
const settlePage = `<style>:root { --ouro-duration-fast: 200ms; --ouro-ease-out: cubic-bezier(0.23, 1, 0.32, 1) } #item { position: absolute; left: 100px; top: 100px; width: 100px; height: 40px; }</style><div id="item"></div>
<script>
  window.offset = 0;
  const item = document.getElementById("item");
  const place = (value) => { window.offset = value; item.style.transform = "translateX(" + value + "px)"; };
  let start = 0, dragging = false;
  item.addEventListener("pointerdown", (event) => { if (window.handle) window.offset = window.handle.stop().value; dragging = true; start = event.clientX - window.offset; });
  document.addEventListener("pointermove", (event) => { if (dragging) place(event.clientX - start); });
  document.addEventListener("pointerup", () => {
    dragging = false;
    if (window.mode === "jump") return place(0);
    if (window.mode === "snap" || window.mode === "linear") {
      const from = window.offset;
      const begun = performance.now();
      let frames = 0;
      item.setAttribute("data-ouro-settling", "");
      const step = (now) => {
        frames++;
        // A frame's time can be a little before the release that asked for it, so the ease starts no earlier than 0.
        const done = window.mode === "snap" ? frames / 2 : Math.min(1, Math.max(0, (now - begun) / 100));
        place(from * (1 - Math.min(1, done)));
        if (done < 1) requestAnimationFrame(step);
        else item.removeAttribute("data-ouro-settling");
      };
      return requestAnimationFrame(step);
    }
    if (window.mode === "half") place(window.offset / 2);
    window.handle = spring({ from: window.offset, to: 0, element: item, onUpdate: place });
  });
</script>`;

async function settlePageIn(browser) {
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  await page.setContent(settlePage);
  await page.addScriptTag({ content: springScript });
  await page.addScriptTag({ content: feelProbeScript(root) });
  return page;
}

const frames = (page, count) => page.evaluate(async (count) => {
  for (let i = 0; i < count; i++) await new Promise((done) => requestAnimationFrame(done));
}, count);

async function dragAndRelease(page, mode, { interrupt = false, cut = false } = {}) {
  await page.evaluate(({ mode, cut }) => {
    window.mode = mode;
    window.handle?.stop();
    window.handle = undefined;
    window.offset = 0;
    document.getElementById("item").style.transform = "";
    ouroFeel.watchMotion({ case: mode, gesture: "#item" });
    // The sweep moving the page when no settle is under way cuts nothing.
    if (cut) ouroFeel.cutMotion();
  }, { mode, cut });
  await frames(page, 2);
  await page.mouse.move(150, 120);
  await page.mouse.down();
  for (const distance of [10, 20, 30]) {
    await page.mouse.move(150 + distance, 120);
    await frames(page, 2);
  }
  await page.mouse.up();
  if (interrupt) {
    await frames(page, 2);
    await page.mouse.down();
    await page.mouse.up();
  }
  await page.evaluate(async () => {
    while (document.querySelector("[data-ouro-settling]")) await new Promise((done) => requestAnimationFrame(done));
  });
  await frames(page, 4);
  return page.evaluate(() => ouroFeel.stopMotion(true));
}

test("settle jumps: Ouro's spring moves under a fifth of a settle in any one frame, in Chromium and WebKit", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await settlePageIn(browser);
      for (const distance of [4, 15, 30, 200]) {
        const steps = await page.evaluate(async (distance) => {
          const item = document.getElementById("item");
          const read = () => item.getBoundingClientRect().left;
          item.style.transform = "";
          await new Promise((done) => requestAnimationFrame(done));
          const seen = [read()];
          const times = [performance.now()];
          let resting = false;
          spring({ from: 0, to: distance, element: item, onUpdate: (value) => { item.style.transform = `translateX(${value}px)`; }, onRest: () => { resting = true; } });
          // Read after the spring's own frame callback, so each read pairs the frame's move with the frame's time.
          const sample = (now) => {
            seen.push(read());
            times.push(now);
            if (!resting || seen.length < 3) requestAnimationFrame(sample);
          };
          requestAnimationFrame(sample);
          while (!resting) await new Promise((done) => requestAnimationFrame(done));
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
          return seen.slice(1).map((value, index) => ({ px: Math.abs(value - seen[index]), ms: times[index + 1] - times[index] }));
        }, distance);
        const path = steps.reduce((sum, step) => sum + step.px, 0);
        // The spring moves by the time a frame took, so a frame a loaded runner delayed holds as much of it as the 60 Hz
        // frames it stood for: each step is read per 60 Hz frame.
        const perFrame = steps.map((step) => step.px / Math.max(1, step.ms / (1000 / 60)));
        const moving = perFrame.filter((_, index) => steps[index].px > 0.01);
        const label = `${engine.name()} ${distance}px`;
        assert.ok(Math.abs(path - distance) < 0.01, label);
        assert.ok(moving[0] / path < 0.1, `${label}: first frame ${moving[0] / path} ${JSON.stringify(steps.slice(0, 4))}`);
        assert.ok(Math.max(...perFrame) / path < 0.2, `${label}: largest frame ${Math.max(...perFrame) / path} ${JSON.stringify(steps)}`);
        assert.ok(moving.length >= 10, `${label}: ${moving.length} moving frames`);
      }
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

test("settle jumps: a spring back after a drag is clean, and one that jumps back on the release is a finding, in Chromium and WebKit", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await settlePageIn(browser);
      const sprung = await dragAndRelease(page, "spring");
      assert.equal(sprung.measures.motionSettleJumps, 0, `${engine.name()} spring: ${JSON.stringify(sprung.motionDetails)}`);
      assert.equal(sprung.unmeasured.motionSettleJumps, undefined, engine.name());
      assert.equal(sprung.measures.motionGesture, 0, engine.name());
      const jumped = await dragAndRelease(page, "jump");
      assert.equal(jumped.measures.motionSettleJumps, 1, engine.name());
      const [detail] = jumped.motionDetails.filter((d) => d.measure === "motionSettleJumps");
      assert.match(detail.element, /div#item$/, engine.name());
      assert.match(detail.detail, /jumped 30\.0px on the release/, engine.name());
      assert.match(detail.detail, /settled 30\.0px with 30\.0px \(100%\) in one step onto the release/, engine.name());
      // Half the way back at once, then a spring: the step onto the release is a jump, and half a settle in one step.
      const half = await dragAndRelease(page, "half");
      assert.equal(half.measures.motionSettleJumps, 1, engine.name());
      assert.match(half.motionDetails.find((d) => d.measure === "motionSettleJumps").detail, /^jumped 15\.0px on the release, before any settle frame; settled 30\.0px with 15\.0px \(50%\) in one step onto the release, over \d+ moving steps$/, engine.name());
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

test("settle jumps: a snap back in two frames and a 100 ms linear ease back are findings, and Ouro's spring is not, in Chromium and WebKit", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await settlePageIn(browser);
      const snapped = await dragAndRelease(page, "snap");
      assert.equal(snapped.measures.motionSettleJumps, 1, `${engine.name()} snap: ${JSON.stringify(snapped.motionDetails)}`);
      // Its first half lands in the frame of the release or the one after, by which callback runs first: a jump either way.
      assert.match(snapped.motionDetails.find((d) => d.measure === "motionSettleJumps").detail, /with 15\.0px \(50%\) in one|jumped 15\.0px on the release/, engine.name());
      const eased = await dragAndRelease(page, "linear");
      assert.equal(eased.measures.motionSettleJumps, 1, `${engine.name()} linear: ${JSON.stringify(eased.motionDetails)}`);
      assert.match(eased.motionDetails.find((d) => d.measure === "motionSettleJumps").detail, /settled 30\.0px, 95% of it in \d+ms, under the 11\dms a settle as quick as Ouro's stiffest spring takes \(steps, as px\/ms\/px scrolled: (\d+\.\d\/\d+\/0\.0(, )?)+\)$/, engine.name());
      const sprung = await dragAndRelease(page, "spring");
      assert.equal(sprung.measures.motionSettleJumps, 0, `${engine.name()} spring: ${JSON.stringify(sprung.motionDetails)}`);
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

// A spring under way, as a list's message springs after a scroll, which the sweep cuts short by scrolling to its next control
// (`cut`) or not, five frames in; then it comes home at once, as a list rests a message that scroll carried out of sight.
const cutShort = (page, cut) => page.evaluate(async (cut) => {
  const item = document.getElementById("item");
  const place = (value) => void (item.style.transform = `translateX(${value}px)`);
  const frame = () => new Promise((done) => requestAnimationFrame(done));
  item.style.transform = "";
  ouroFeel.watchMotion({ case: "cut" });
  await frame();
  const handle = spring({ from: 30, to: 0, element: item, onUpdate: place });
  for (let i = 0; i < 5; i++) await frame();
  if (cut) ouroFeel.cutMotion();
  handle.stop();
  item.removeAttribute("data-ouro-settling");
  place(0);
  for (let i = 0; i < 6; i++) await frame();
  return ouroFeel.stopMotion(true);
}, cut);

test("settle jumps: a settle the sweep's own scroll cuts short is not judged as a whole one, and one it leaves alone is, in Chromium and WebKit", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await settlePageIn(browser);
      const whole = await cutShort(page, false);
      assert.equal(whole.measures.motionSettleJumps, 1, `${engine.name()} not cut: ${JSON.stringify(whole.motionDetails)}`);
      const cut = await cutShort(page, true);
      assert.equal(cut.measures.motionSettleJumps, 0, `${engine.name()} cut: ${JSON.stringify(cut.motionDetails)}`);
      assert.equal(cut.unmeasured.motionSettleJumps, undefined, engine.name());
      // A cut with no settle under way leaves the next one whole: a spring is clean, and a snap back is still a jump.
      const sprung = await dragAndRelease(page, "spring", { cut: true });
      assert.equal(sprung.measures.motionSettleJumps, 0, `${engine.name()} spring: ${JSON.stringify(sprung.motionDetails)}`);
      const snapped = await dragAndRelease(page, "snap", { cut: true });
      assert.equal(snapped.measures.motionSettleJumps, 1, `${engine.name()} snap: ${JSON.stringify(snapped.motionDetails)}`);
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

test("settle jumps: with reduced motion a settle that lands at once is not judged, in Chromium and WebKit", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await settlePageIn(browser);
      await page.emulateMedia({ reducedMotion: "reduce" });
      for (const mode of ["spring", "jump"]) {
        const result = await dragAndRelease(page, mode);
        assert.equal(result.measures.motionSettleJumps, undefined, `${engine.name()} ${mode}`);
        assert.equal(result.unmeasured.motionSettleJumps, undefined, `${engine.name()} ${mode}`);
        assert.equal(result.motionDetails.filter((d) => d.measure === "motionSettleJumps").length, 0, `${engine.name()} ${mode}`);
      }
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

test("settle jumps: a settle a new press cuts short is not judged, and one still moving when the watch stops is unmeasured", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await settlePageIn(browser);
      const pressed = await dragAndRelease(page, "spring", { interrupt: true });
      assert.equal(pressed.measures.motionSettleJumps, 0, engine.name());
      assert.equal(pressed.unmeasured.motionSettleJumps, undefined, engine.name());
      const stopped = await page.evaluate(async () => {
        const item = document.getElementById("item");
        ouroFeel.watchMotion({ case: "stopped" });
        spring({ from: 0, to: 200, response: 2, element: item, onUpdate: (value) => { item.style.transform = `translateX(${value}px)`; } });
        for (let i = 0; i < 10; i++) await new Promise((done) => requestAnimationFrame(done));
        return ouroFeel.stopMotion(false);
      });
      assert.equal(stopped.measures.motionSettleJumps, undefined, engine.name());
      assert.match(stopped.unmeasured.motionSettleJumps, /still moving when the watch stopped/, engine.name());
      assert.match(stopped.unmeasured.motionSettleJumps, /watch stopped \(html > body:nth-child\(\d+\) > [^,]*, \d+\.\d+px over \d+ steps?\)$/, `${engine.name()} keeps the stopped settle's element and distance`);
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

test("settle jumps: an element that carries data-ouro-settling is watched with no drag, and a jump in a long frame is unmeasured", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await settlePageIn(browser);
      const run = (mode) => page.evaluate(async (mode) => {
        const item = document.getElementById("item");
        item.style.transform = "";
        await new Promise((done) => requestAnimationFrame(done));
        ouroFeel.watchMotion({ case: mode });
        await new Promise((done) => requestAnimationFrame(done));
        if (mode === "spring") {
          let resting = false;
          spring({ from: 0, to: 40, element: item, onUpdate: (value) => { item.style.transform = `translateX(${value}px)`; }, onRest: () => { resting = true; } });
          while (!resting) await new Promise((done) => requestAnimationFrame(done));
        } else {
          item.setAttribute("data-ouro-settling", "");
          await new Promise((done) => requestAnimationFrame(done));
          // A long frame just before the jump: the step's own read is short, but the gap before it is long.
          if (mode === "preceding") {
            await new Promise((done) => requestAnimationFrame(() => { for (const end = performance.now() + 120; performance.now() < end;); done(); }));
          }
          if (mode === "merged") {
            // Two reads of at least 40ms each, both scrolling, so the probe merges them into one step of two reads.
            document.body.style.height = "3000px";
            for (const [to, top] of [[20, 10], [40, 20]]) {
              await new Promise((done) => requestAnimationFrame(() => {
                for (const end = performance.now() + 40; performance.now() < end;);
                item.style.transform = `translateX(${to}px)`;
                window.scrollTo(0, top);
                done();
              }));
            }
            item.removeAttribute("data-ouro-settling");
          }
          await new Promise((done) => requestAnimationFrame(() => {
            // A long frame: the jump lands in a frame that could have held most of a real spring.
            if (mode === "long") for (const end = performance.now() + 120; performance.now() < end;);
            item.style.transform = "translateX(40px)";
            item.removeAttribute("data-ouro-settling");
            done();
          }));
        }
        for (let i = 0; i < 4; i++) await new Promise((done) => requestAnimationFrame(done));
        return ouroFeel.stopMotion(true);
      }, mode);
      const sprung = await run("spring");
      assert.equal(sprung.measures.motionSettleJumps, 0, engine.name());
      assert.equal(sprung.unmeasured.motionSettleJumps, undefined, engine.name());
      const jumped = await run("jump");
      assert.equal(jumped.measures.motionSettleJumps, 1, engine.name());
      assert.match(jumped.motionDetails.find((d) => d.measure === "motionSettleJumps").detail, /^settled 40\.0px with 40\.0px \(100%\) in one \d+ms frame, over 1 moving step$/, engine.name());
      const preceding = await run("preceding");
      assert.equal(preceding.measures.motionSettleJumps, undefined, engine.name());
      assert.match(preceding.unmeasured.motionSettleJumps, /step 1 of 1(, onto the release)?: 40\.0px of 40\.0px, read over \d+ms across 1 read, within a window of up to \d+ms: the gap before its reads or its reads combined\)$/, `${engine.name()} a long frame before the step widens its window, not its own read`);
      const merged = await run("merged");
      assert.equal(merged.measures.motionSettleJumps, undefined, engine.name());
      const [, readMs, reads, windowMs] = merged.unmeasured.motionSettleJumps.match(/read over (\d+)ms across (\d+) reads, within a window of up to (\d+)ms/);
      assert.equal(reads, "2", `${engine.name()} the two scrolling reads are one step`);
      assert.ok(Number(windowMs) >= Number(readMs), `${engine.name()} the window covers the combined reads`);
      const long = await run("long");
      assert.equal(long.measures.motionSettleJumps, undefined, engine.name());
      assert.match(long.unmeasured.motionSettleJumps, /within a window of up to \d+ms, which could hold most of a real spring/, engine.name());
      assert.match(long.unmeasured.motionSettleJumps, /real spring \(html > body:nth-child\(\d+\) > [^,]*, step 1 of 1(, onto the release)?: 40\.0px of 40\.0px, read over \d+ms across 1 read, within a window of up to \d+ms: the gap before its reads or its reads combined\)$/, `${engine.name()} keeps the settling element's place, step, distance and read timing, with no id`);
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

test("settle jumps: a long frame before a new baseline does not obscure its steps, but a long interval after it remains unmeasured (#8083)", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await settlePageIn(browser);
      const run = (mode) => page.evaluate(async (mode) => {
        const item = document.getElementById("item");
        const frame = () => new Promise((done) => requestAnimationFrame(done));
        item.style.transform = "";
        await frame();
        ouroFeel.watchMotion({ case: mode });
        await frame();
        await new Promise((done) => requestAnimationFrame(() => {
          for (const end = performance.now() + 120; performance.now() < end;);
          if (mode !== "after") item.setAttribute("data-ouro-settling", "");
          done();
        }));
        if (mode === "after") {
          item.setAttribute("data-ouro-settling", "");
          await new Promise((done) => requestAnimationFrame(() => {
            for (const end = performance.now() + 120; performance.now() < end;);
            item.style.transform = "translateX(40px)";
            item.removeAttribute("data-ouro-settling");
            done();
          }));
        } else {
          await frame();
          if (mode === "spring") {
            let resting = false;
            spring({ from: 0, to: 40, element: item, onUpdate: (value) => { item.style.transform = `translateX(${value}px)`; }, onRest: () => { resting = true; } });
            while (!resting) await frame();
          } else {
            item.style.transform = "translateX(40px)";
            item.removeAttribute("data-ouro-settling");
          }
        }
        for (let i = 0; i < 4; i++) await frame();
        return ouroFeel.stopMotion(true);
      }, mode);
      const sprung = await run("spring");
      assert.equal(sprung.measures.motionSettleJumps, 0, `${engine.name()}: ${JSON.stringify(sprung)}`);
      assert.equal(sprung.unmeasured.motionSettleJumps, undefined, engine.name());
      const jumped = await run("jump");
      assert.equal(jumped.measures.motionSettleJumps, 1, `${engine.name()}: ${JSON.stringify(jumped)}`);
      assert.equal(jumped.unmeasured.motionSettleJumps, undefined, engine.name());
      const blind = await run("after");
      assert.equal(blind.measures.motionSettleJumps, undefined, engine.name());
      assert.match(blind.unmeasured.motionSettleJumps, /within a window of up to \d+ms/, engine.name());
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

test("settle jumps: a frame a loaded machine delays is judged by the time it could have taken, so a spring through it is clean and a jump in it is a finding, in Chromium and WebKit", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await settlePageIn(browser);
      const run = (mode) => page.evaluate(async (mode) => {
        const item = document.getElementById("item");
        const busy = (ms) => {
          for (const end = performance.now() + ms; performance.now() < end;);
        };
        item.style.transform = "";
        await new Promise((done) => requestAnimationFrame(done));
        ouroFeel.watchMotion({ case: mode });
        await new Promise((done) => requestAnimationFrame(done));
        let resting = false;
        if (mode === "spring") {
          // A spring a little stiffer than Ouro's stiffest, under a fifth of the way in any 60 Hz frame, so a frame held for
          // about two covers more than a quarter of it.
          spring({ from: 0, to: 200, response: 0.2, element: item, onUpdate: (value) => { item.style.transform = `translateX(${value}px)`; }, onRest: () => { resting = true; } });
        } else item.setAttribute("data-ouro-settling", "");
        // Its second frame runs 25 ms of other work, so the frame after it comes late: the spring's fastest two in one.
        await new Promise((done) => requestAnimationFrame(done));
        await new Promise((done) => requestAnimationFrame(() => {
          busy(25);
          if (mode === "jump") {
            item.style.transform = "translateX(200px)";
            item.removeAttribute("data-ouro-settling");
            resting = true;
          }
          done();
        }));
        while (!resting) await new Promise((done) => requestAnimationFrame(done));
        for (let i = 0; i < 4; i++) await new Promise((done) => requestAnimationFrame(done));
        return ouroFeel.stopMotion(true);
      }, mode);
      const sprung = await run("spring");
      assert.equal(sprung.measures.motionSettleJumps, 0, `${engine.name()}: ${JSON.stringify(sprung.motionDetails)}`);
      assert.equal(sprung.unmeasured.motionSettleJumps, undefined, engine.name());
      const jumped = await run("jump");
      assert.equal(jumped.measures.motionSettleJumps, 1, `${engine.name()}: ${JSON.stringify(jumped.unmeasured)}`);
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

test("settle jumps: a scroll under a settling row, a row that lags it and a jump out of sight are no finding, while the row's own jump in view is, during the scroll or after it, in Chromium and WebKit", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await settlePageIn(browser);
      const run = (mode) => page.evaluate(async (mode) => {
        const frame = () => new Promise((done) => requestAnimationFrame(done));
        const inFrame = (change) => new Promise((done) => requestAnimationFrame(() => {
          change();
          done();
        }));
        document.getElementById("scroller")?.remove();
        document.getElementById("spacer")?.remove();
        window.scrollTo(0, 0);
        // A list that scrolls, with a row below its view until it scrolls 300 px, and a page taller than the window.
        const scroller = document.body.appendChild(document.createElement("div"));
        scroller.id = "scroller";
        scroller.style.cssText = "position: absolute; left: 300px; top: 200px; width: 200px; height: 200px; overflow: auto;";
        const row = scroller.appendChild(document.createElement("div"));
        row.id = "row";
        row.style.cssText = "height: 40px; margin-top: 400px; margin-bottom: 1600px;";
        const spacer = document.body.appendChild(document.createElement("div"));
        spacer.id = "spacer";
        spacer.style.cssText = "position: absolute; top: 0; width: 1px; height: 3000px;";
        const place = (value) => { row.style.transform = `translateY(${value}px)`; };
        await frame();
        ouroFeel.watchMotion({ case: mode });
        await frame();
        row.setAttribute("data-ouro-settling", "");
        await frame();
        if (mode === "page") await inFrame(() => window.scrollTo(0, 300));
        else if (mode === "lag") {
          // The list scrolls and the row trails it by 120 px, as a list's springy rows do, then springs to its place.
          await inFrame(() => {
            scroller.scrollTop = 300;
            place(120);
          });
          let resting = false;
          spring({ from: 120, to: 0, element: row, onUpdate: place, onRest: () => { resting = true; } });
          while (!resting) await frame();
        } else if (mode === "during") await inFrame(() => {
          // In the scroll's own frame the row jumps 40 px further than the scroll carries it.
          scroller.scrollTop = 300;
          place(-40);
        });
        else if (mode === "hidden") await inFrame(() => place(40));
        else {
          await inFrame(() => { scroller.scrollTop = 300; });
          await frame();
          if (mode === "after") await inFrame(() => place(40));
        }
        await frame();
        row.removeAttribute("data-ouro-settling");
        for (let i = 0; i < 4; i++) await frame();
        return ouroFeel.stopMotion(true);
      }, mode);
      for (const mode of ["box", "page", "hidden", "lag"]) {
        const clean = await run(mode);
        assert.equal(clean.measures.motionSettleJumps, 0, `${engine.name()} ${mode}: ${JSON.stringify(clean.motionDetails)}`);
        assert.equal(clean.unmeasured.motionSettleJumps, undefined, `${engine.name()} ${mode}`);
      }
      for (const mode of ["during", "after"]) {
        const jumped = await run(mode);
        assert.equal(jumped.measures.motionSettleJumps, 1, `${engine.name()} ${mode}: ${JSON.stringify(jumped.motionDetails)}`);
        // The jump in the scroll's own frame is judged with the frame next to it, as two frames.
        assert.match(jumped.motionDetails.find((d) => d.measure === "motionSettleJumps").detail, mode === "during" ? /^settled 40\.0px with 40\.0px \(100%\) in two frames, \d+ms, over 1 moving step$/ : /^settled 40\.0px with 40\.0px \(100%\) in one \d+ms frame, over 1 moving step$/, `${engine.name()} ${mode}`);
      }
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

test("settle jumps: a row a key moves focus to lands at once with no finding, while another row's jump in the same frame is a finding, in Chromium and WebKit", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await settlePageIn(browser);
      const run = async (mode) => {
        await page.evaluate((mode) => {
          document.getElementById("rows")?.remove();
          // Two rows of a list, each held 20 px off its place by a spring under way; a key moves focus to the first.
          const rows = document.body.appendChild(document.createElement("div"));
          rows.id = "rows";
          rows.style.cssText = "position: absolute; left: 300px; top: 200px; width: 200px;";
          const [first, second] = [0, 1].map(() => {
            const row = rows.appendChild(document.createElement("div"));
            row.tabIndex = 0;
            row.style.cssText = "height: 40px; transform: translateY(20px);";
            return row;
          });
          document.addEventListener("keydown", () => {
            first.focus();
            // The focused row lands at once, as keyboard navigation should.
            first.style.transform = "";
            first.removeAttribute("data-ouro-settling");
            // The other row comes to rest too: in place, or, with "other", by a jump in the same frame.
            if (mode === "other") second.style.transform = "";
            second.removeAttribute("data-ouro-settling");
          }, { once: true });
          ouroFeel.watchMotion({ case: mode });
          // Marked once the watch has begun, so it watches them.
          for (const row of [first, second]) row.setAttribute("data-ouro-settling", "");
        }, mode);
        await frames(page, 3);
        await page.keyboard.press("ArrowDown");
        await frames(page, 6);
        return page.evaluate(() => ouroFeel.stopMotion(true));
      };
      const focused = await run("focus");
      assert.equal(focused.measures.motionSettleJumps, 0, `${engine.name()}: ${JSON.stringify(focused.motionDetails)}`);
      const other = await run("other");
      assert.equal(other.measures.motionSettleJumps, 1, `${engine.name()}: ${JSON.stringify(other.motionDetails)}`);
      const [detail] = other.motionDetails.filter((d) => d.measure === "motionSettleJumps");
      assert.match(detail.element, /div#rows > div:nth-child\(2\)$/, engine.name());
      assert.match(detail.detail, /^settled 20\.0px with 20\.0px \(100%\) in one \d+ms frame, over 1 moving step$/, engine.name());
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

test("settle jumps: a scroll while a settling row is out of sight does not bleed into an adjacent visible frame, while a real jump on return does, in Chromium and WebKit", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await settlePageIn(browser);
      const run = (mode) => page.evaluate(async (mode) => {
        const frame = () => new Promise((done) => requestAnimationFrame(done));
        const inFrame = (change) => new Promise((done) => requestAnimationFrame(() => {
          change();
          done();
        }));
        document.getElementById("scroller")?.remove();
        const scroller = document.body.appendChild(document.createElement("div"));
        scroller.id = "scroller";
        scroller.style.cssText = "position: absolute; left: 300px; top: 200px; width: 200px; height: 200px; overflow: auto;";
        const row = scroller.appendChild(document.createElement("div"));
        row.id = "row";
        row.style.cssText = "height: 40px; margin-top: 20px; margin-bottom: 1600px;";
        const place = (value) => { row.style.transform = `translateY(${value}px)`; };
        if (mode !== "leave") scroller.scrollTop = 300;
        await frame();
        ouroFeel.watchMotion({ case: mode });
        await frame();
        row.setAttribute("data-ouro-settling", "");
        if (mode === "leave") {
          // A first scroll frame settles initial pending parity; then frame 2 scrolls the row out of view and frame 3 scrolls the other way while it is still out of sight.
          await inFrame(() => { scroller.scrollTop = 10; });
          await inFrame(() => { scroller.scrollTop = 600; });
          await inFrame(() => { scroller.scrollTop = 560; });
        } else {
          // Frame 2 scrolls while out of sight above; frame 3 scrolls the row back into view (with a real jump in enter-jump).
          await inFrame(() => { scroller.scrollTop = 310; });
          await inFrame(() => { scroller.scrollTop = 350; });
          await inFrame(() => {
            scroller.scrollTop = 0;
            if (mode === "enter-jump") place(40);
          });
        }
        await frame();
        row.removeAttribute("data-ouro-settling");
        for (let i = 0; i < 4; i++) await frame();
        return ouroFeel.stopMotion(true);
      }, mode);
      for (const mode of ["leave", "enter"]) {
        const clean = await run(mode);
        assert.equal(clean.measures.motionSettleJumps, 0, `${engine.name()} ${mode}: ${JSON.stringify(clean.motionDetails)}`);
        assert.equal(clean.unmeasured.motionSettleJumps, undefined, `${engine.name()} ${mode}`);
      }
      const jumped = await run("enter-jump");
      assert.equal(jumped.measures.motionSettleJumps, 1, `${engine.name()} enter-jump: ${JSON.stringify(jumped.motionDetails)}`);
      assert.match(jumped.motionDetails.find((d) => d.measure === "motionSettleJumps").detail, /^settled 40\.0px with 40\.0px \(100%\) in two frames, \d+ms, over 1 moving step$/, `${engine.name()} enter-jump`);
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

test("settle jumps: an even-length scroll run whose row trails a frame later is no finding, while a jump past the scroll is, in Chromium and WebKit", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await settlePageIn(browser);
      const run = (mode) => page.evaluate(async (mode) => {
        const frame = () => new Promise((done) => requestAnimationFrame(done));
        const inFrame = (change) => new Promise((done) => requestAnimationFrame(() => {
          change();
          done();
        }));
        document.getElementById("scroller")?.remove();
        const scroller = document.body.appendChild(document.createElement("div"));
        scroller.id = "scroller";
        scroller.style.cssText = "position: absolute; left: 300px; top: 200px; width: 200px; height: 200px; overflow: auto;";
        const row = scroller.appendChild(document.createElement("div"));
        row.id = "row";
        row.style.cssText = "height: 40px; margin-top: 250px; margin-bottom: 1600px;";
        const place = (value) => { row.style.transform = `translateY(${value}px)`; };
        scroller.scrollTop = 100;
        await frame();
        ouroFeel.watchMotion({ case: mode });
        await frame();
        row.setAttribute("data-ouro-settling", "");
        // Six consecutive scroll frames (even length), ending with a 40 px scroll up whose spring response lands in frame 7.
        await inFrame(() => { scroller.scrollTop = 130; place(2); });
        await inFrame(() => { scroller.scrollTop = 160; place(4); });
        await inFrame(() => { scroller.scrollTop = 190; place(6); });
        await inFrame(() => { scroller.scrollTop = 220; place(8); });
        await inFrame(() => { scroller.scrollTop = 250; place(8); });
        await inFrame(() => { scroller.scrollTop = 210; });
        if (mode === "even-trail") {
          await inFrame(() => { place(4.3); });
          // MessageList's own spring entering frame 8 with inward velocity from the preceding scroll settles the remaining 4.3 px in 7 frames.
          let x = 4.3;
          let v = -0.058;
          for (let i = 0; i < 12; i++) {
            await inFrame(() => {
              const next = springAt(x, 0, v, 1000 / 60, { response: 0.42, damping: 0.72 });
              if (Math.abs(next.value) < 0.25 && Math.abs(next.velocity) < 0.01) {
                place(0);
                row.removeAttribute("data-ouro-settling");
                x = 0;
                v = 0;
              } else {
                x = next.value;
                v = next.velocity;
                place(x);
              }
            });
            if (!row.hasAttribute("data-ouro-settling")) break;
          }
        } else if (mode === "even-hurry") {
          // A hurried 5-frame linear ease right after the scroll is still a finding.
          for (const at of [6.4, 4.8, 3.2, 1.6, 0]) await inFrame(() => { place(at); });
          row.removeAttribute("data-ouro-settling");
        } else {
          // A real 40 px jump further in the direction of frame 6's scroll, not a trail against it.
          await inFrame(() => { place(48); });
          await frame();
          row.removeAttribute("data-ouro-settling");
        }
        for (let i = 0; i < 4; i++) await frame();
        return ouroFeel.stopMotion(true);
      }, mode);
      const clean = await run("even-trail");
      assert.equal(clean.measures.motionSettleJumps, 0, `${engine.name()} even-trail: ${JSON.stringify(clean.motionDetails)}`);
      assert.equal(clean.unmeasured.motionSettleJumps, undefined, `${engine.name()} even-trail`);
      const hurried = await run("even-hurry");
      assert.equal(hurried.measures.motionSettleJumps, 1, `${engine.name()} even-hurry: ${JSON.stringify(hurried.motionDetails)}`);
      assert.match(hurried.motionDetails.find((d) => d.measure === "motionSettleJumps").detail, /under the 11\dms a settle as quick as Ouro's stiffest spring takes/, `${engine.name()} even-hurry`);
      const jumped = await run("even-jump");
      assert.equal(jumped.measures.motionSettleJumps, 1, `${engine.name()} even-jump: ${JSON.stringify(jumped.motionDetails)}`);
      assert.match(jumped.motionDetails.find((d) => d.measure === "motionSettleJumps").detail, /^settled 40\.0px with 40\.0px \(100%\) in two frames, \d+ms, over 1 moving step$/, `${engine.name()} even-jump`);
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

test("settle jumps: a mid-spring row cut short by keyboard focus or scrolling out of sight is not judged as a hurried settle, while a real hurried settle is, in Chromium and WebKit", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await settlePageIn(browser);
      const run = async (mode) => {
        await page.evaluate(async (mode) => {
          const frame = () => new Promise((done) => requestAnimationFrame(done));
          const inFrame = (change) => new Promise((done) => requestAnimationFrame(() => {
            change();
            done();
          }));
          document.getElementById("scroller")?.remove();
          const scroller = document.body.appendChild(document.createElement("div"));
          scroller.id = "scroller";
          scroller.style.cssText = "position: absolute; left: 300px; top: 200px; width: 200px; height: 200px; overflow: auto;";
          const row = scroller.appendChild(document.createElement("div"));
          row.id = "row";
          row.tabIndex = 0;
          row.style.cssText = "height: 40px; margin-top: 20px; margin-bottom: 1600px; transform: translateY(12px);";
          if (mode === "keyed-cut") {
            document.addEventListener("keydown", (event) => {
              event.preventDefault();
              row.focus();
              row.style.transform = "";
              row.removeAttribute("data-ouro-settling");
            }, { once: true });
          }
          await frame();
          ouroFeel.watchMotion({ case: mode });
          await frame();
          row.setAttribute("data-ouro-settling", "");
          // Six smooth 1.0 px spring frames (~80 ms, >= 4 px moved) before the spring finishes.
          for (const at of [11.0, 10.0, 9.0, 8.0, 7.0, 6.0]) await inFrame(() => { row.style.transform = `translateY(${at}px)`; });
          if (mode === "hidden-cut") {
            await inFrame(() => { scroller.scrollTop = 600; });
            await inFrame(() => {
              row.style.transform = "";
              row.removeAttribute("data-ouro-settling");
            });
          } else if (mode === "hurried-control") {
            await inFrame(() => { row.removeAttribute("data-ouro-settling"); });
          }
        }, mode);
        if (mode === "keyed-cut") await page.keyboard.press("ArrowDown");
        await frames(page, 8);
        return page.evaluate(() => ouroFeel.stopMotion(true));
      };
      for (const mode of ["keyed-cut", "hidden-cut"]) {
        const clean = await run(mode);
        assert.equal(clean.measures.motionSettleJumps, 0, `${engine.name()} ${mode}: ${JSON.stringify(clean.motionDetails)}`);
        assert.equal(clean.unmeasured.motionSettleJumps, undefined, `${engine.name()} ${mode}`);
      }
      const hurried = await run("hurried-control");
      assert.equal(hurried.measures.motionSettleJumps, 1, `${engine.name()} hurried-control: ${JSON.stringify(hurried.motionDetails)}`);
      assert.match(hurried.motionDetails.find((d) => d.measure === "motionSettleJumps").detail, /under the 11\dms a settle as quick as Ouro's stiffest spring takes/, `${engine.name()} hurried-control`);
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

test("resting off-pixel judges text at its snapped position: a fractional text box is fine, two lines for one row snapping apart are not", async () => {
  const browser = await launchBrowser(chromium);
  try {
    const found = async (dpr, tops) => {
      const page = await browser.newPage({ viewport: { width: 900, height: 900 }, deviceScaleFactor: dpr });
      await page.setContent(`<style>body { margin:0; font:16px/20px sans-serif } #row { position:absolute; top:0; left:0 } span { position:absolute; height:20px }</style><div id="row">${tops.map((top, i) => `<span id="t${i}" style="top:${top}px;left:${i * 60}px">Hi</span>`).join("")}</div>`);
      await page.addScriptTag({ content: feelProbeScript(root) });
      const result = await page.evaluate(async () => {
        const watch = window.ouroFeel.layoutStability();
        await watch.ready();
        for (let i = 0; i < 3; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
        return watch.stop();
      });
      await page.close();
      return result.details.filter((d) => d.measure === "restingOffPixelElements").map((d) => d.measurement);
    };
    assert.deepEqual(await found(1, [100.25]), [], "a lone text box at a fraction draws on the nearest pixel");
    assert.deepEqual(await found(1, [100.25, 100.3]), [], "two lines that snap to the same row agree");
    assert.ok((await found(1, [100.4, 100.6])).includes("text-baseline-snaps-apart"), "two lines that straddle a pixel boundary draw on different rows");
  } finally {
    await browser.close();
  }
});

test("resting off-pixel counts an edge only when a transform puts its fraction there, not layout", async () => {
  const run = async (body) => {
    const page = await browser.newPage({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 1 });
    await page.setContent(`<body style="margin:0">${body}</body>`);
    await page.addScriptTag({ content: feelProbeScript(root) });
    const result = await page.evaluate(async () => {
      const watch = window.ouroFeel.layoutStability();
      await watch.ready();
      for (let i = 0; i < 3; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
      return watch.stop();
    });
    await page.close();
    return result.details.filter((d) => d.measure === "restingOffPixelElements" && d.element.includes("#target")).map((d) => d.measurement).sort();
  };
  const browser = await launchBrowser(chromium);
  try {
    const ring = '<div id="target" style="width:30px;height:20px;box-shadow:0 0 0 1px #000"></div>';
    assert.deepEqual(await run(`<div style="position:absolute;top:10px;transform:translateY(.5px)">${ring}</div>`), ["bottom-ring-off-physical-pixel", "top-ring-off-physical-pixel"], "a ring under a fractional ancestor translate");
    assert.deepEqual(await run(`<div style="position:absolute;top:10px;translate:0 .5px">${ring}</div>`), ["bottom-ring-off-physical-pixel", "top-ring-off-physical-pixel"], "the translate property counts the same");
    assert.deepEqual(await run(`<div style="height:51px;display:flex;align-items:center">${ring}</div>`), [], "a ring centred at a half pixel by layout");
    assert.deepEqual(await run(`<div style="position:absolute;top:10px;left:0;width:30px;height:60px;background:#fff;z-index:1"></div><div style="position:absolute;top:10px;left:0;transform:translateY(.5px)">${ring}</div>`), [], "an edge another element covers is not seen");
    assert.deepEqual(await run(`<div style="position:absolute;top:10px;left:0;width:30px;height:60px;z-index:1;background:rgb(255 255 255 / .8)"></div><div style="position:absolute;top:10px;left:0;transform:translateY(.5px)">${ring}</div>`), ["bottom-ring-off-physical-pixel", "top-ring-off-physical-pixel"], "a translucent cover still shows the edge");
    assert.deepEqual(await run(`<div style="position:absolute;top:10px;left:0;width:30px;height:60px;z-index:1;background:#fff;opacity:.9"></div><div style="position:absolute;top:10px;left:0;transform:translateY(.5px)">${ring}</div>`), ["bottom-ring-off-physical-pixel", "top-ring-off-physical-pixel"], "a cover at partial opacity still shows the edge");
    assert.deepEqual(await run(`<div style="position:absolute;top:10px;left:0;width:30px;height:60px;z-index:1;background:#fff;backdrop-filter:blur(4px)"></div><div style="position:absolute;top:10px;left:0;transform:translateY(.5px)">${ring}</div>`), ["bottom-ring-off-physical-pixel", "top-ring-off-physical-pixel"], "a frosted cover still shows the edge");
    assert.deepEqual(await run(`<div style="position:absolute;top:10px;left:0;width:30px;height:60px;z-index:1;background:#fff;mix-blend-mode:multiply"></div><div style="position:absolute;top:10px;left:0;transform:translateY(.5px)">${ring}</div>`), ["bottom-ring-off-physical-pixel", "top-ring-off-physical-pixel"], "a blended cover still shows the edge");
    assert.deepEqual(await run(`<div style="position:absolute;top:10px;transform:translateY(1px)">${ring}</div>`), [], "a whole-pixel translate");
    assert.deepEqual(await run(`<div style="position:absolute;top:10px;left:0;width:30px;height:60px;background:#fff;z-index:1"><div style="height:100%"></div></div><div style="position:absolute;top:10px;left:0;transform:translateY(.5px)">${ring}</div>`), [], "an opaque cover is not seen through its own transparent content, as a front toast's");
    assert.deepEqual(await run(`<div style="position:absolute;top:10px;left:0;width:30px;height:60px;background:#fff"></div><div style="position:absolute;top:10px;left:0;transform:translateY(.5px)">${ring}</div><div style="position:absolute;top:10px;left:0;width:30px;height:60px;z-index:1"></div>`), ["bottom-ring-off-physical-pixel", "top-ring-off-physical-pixel"], "an opaque box under the edge does not cover it, though a clear one lies over it");
  } finally {
    await browser.close();
  }
});

test("resting off-pixel: a finished transition still listed is animating only while its element's computed value differs from the transition's end, in Chromium and WebKit", async () => {
  const run = async (launcher, settle) => {
    const browser = await launchBrowser(launcher);
    try {
      const page = await browser.newPage({ viewport: { width: 900, height: 900 }, deviceScaleFactor: 1 });
      await page.setContent('<body style="margin:0"><div id="wrap" style="position:absolute;top:10px;left:0;transition:transform 10s linear"><div id="target" style="width:30px;height:20px;box-shadow:0 0 0 1px #000"></div></div></body>');
      await page.addScriptTag({ content: feelProbeScript(root) });
      const result = await page.evaluate(async (mode) => {
        const wrap = document.getElementById("wrap");
        const watch = window.ouroFeel.layoutStability();
        await watch.ready();
        wrap.style.transform = mode === "mid" ? "translateY(101px)" : "translateY(.5px)";
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const transition = wrap.getAnimations()[0];
        if (mode === "mid") {
          transition.pause();
          transition.currentTime = 5000;
          transition.effect.updateTiming({ fill: "both" });
          // Report what WebKit reports: finished, while the computed value is still mid-transition.
          Object.defineProperty(transition, "playState", { value: "finished" });
        } else {
          transition.effect.updateTiming({ fill: "forwards", duration: 1 });
          transition.finish();
        }
        for (let i = 0; i < 4; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
        return watch.stop();
      }, settle);
      await page.close();
      return result.details.filter((d) => d.measure === "restingOffPixelElements" && d.element.includes("#target")).map((d) => d.measurement).sort();
    } finally {
      await browser.close();
    }
  };
  for (const launcher of [chromium, webkit]) {
    assert.deepEqual(await run(launcher, "mid"), [], `${launcher.name()}: a finished transition left mid-value is animating`);
    assert.deepEqual(await run(launcher, "settled"), ["bottom-ring-off-physical-pixel", "top-ring-off-physical-pixel"], `${launcher.name()}: a finished transition settled at a fractional translate is judged`);
  }
});
