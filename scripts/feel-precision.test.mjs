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
      if (dpr === 2) assert.equal(edge, undefined, "a half CSS pixel is a whole physical pixel at DPR 2");
      else {
        assert.ok(edge, `resting fractional edge DPR ${dpr}`);
        assert.equal(edge.devicePixelRatio, dpr);
        assert.equal(edge.physicalPosition, 660.5 * dpr);
        assert.deepEqual(result.result.details.filter((d) => d.measure === "restingOffPixelElements" && d.element.includes("#target")).map((d) => d.measurement).sort(), ["bottom-border-off-physical-pixel", "top-border-off-physical-pixel"]);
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
        assert.deepEqual(edges.map((detail) => detail.measurement).sort(), eligible ? ["bottom-border-off-physical-pixel", "top-border-off-physical-pixel"] : [], `${name}, DPR ${dpr}`);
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
        assert.deepEqual(edges.map((detail) => detail.measurement).sort(), ["bottom-border-off-physical-pixel", "top-border-off-physical-pixel"], `${property}: ${String(missing)}`);
      }
    }
    await page.close();
  } finally {
    await browser.close();
  }
});

test("layout precision keeps excluded edges in drift comparisons and requires two eligible snapshots before reporting edges", async () => {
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
      assert.deepEqual(targetDetails(result.settledVisible, "restingOffPixelElements").map((detail) => detail.measurement).sort(), ["bottom-border-off-physical-pixel", "top-border-off-physical-pixel"], ancestor);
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

test("resting off-pixel counts only a visible edge off the grid: a border, ring, outline or text line, never a bare box", async () => {
  const browser = await chromium.launch();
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
    assert.ok((await edges({ style: "border:1px solid #000" })).includes("top-border-off-physical-pixel"));
    assert.ok((await edges({ style: "box-shadow:0 0 0 1px #000" })).includes("top-ring-off-physical-pixel"));
    assert.ok((await edges({ style: "outline:2px solid #00f" })).includes("top-outline-off-physical-pixel"));
    assert.ok((await edges({ style: "", text: "Hello" })).some((m) => m.startsWith("text-baseline")), "a line of text");
    await page.close();
  } finally {
    await browser.close();
  }
});

test("subpixel shifts count only visible content, and a panel toggle skips the panel's own subtree", async () => {
  const browser = await chromium.launch();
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
  const browser = await chromium.launch();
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
  const browser = await chromium.launch();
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

test("a panel's wrapper counts as a jump when it shifts sideways as well as growing", async () => {
  const browser = await chromium.launch();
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
  const browser = await chromium.launch();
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
  const browser = await chromium.launch();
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
