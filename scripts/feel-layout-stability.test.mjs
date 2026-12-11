/* global window, document, performance, requestAnimationFrame, getComputedStyle, WheelEvent */
import assert from "node:assert/strict";
import { fileURLToPath, URL } from "node:url";
import { test } from "node:test";
import { chromium, webkit } from "playwright";
import { feelProbeScript } from "./registry.mts";

const root = fileURLToPath(new URL("..", import.meta.url));

test("Ouro Feel's layout sampler measures boot, toggle, split and capsule changes, skips expected motion, and reports missing targets", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    await page.setContent(`<div id="box" style="height:20px"></div>
    <div data-ouro="animated-demo">
      <div id="animated" style="height:20px;transition:height 100ms linear"></div>
      <div id="animated-sibling" style="height:10px"></div>
    </div>
      <div data-ouro="resizable" id="split" style="display:flex;width:100px;height:40px">
        <div data-ouro="resizable-panel" id="panel" style="width:50px;height:40px"></div>
        <div style="width:50px;height:40px"></div>
      </div>
      <div data-ouro="composer" id="composer" style="display:flex;flex-direction:column;width:200px;height:60px">
        <div role="separator" aria-orientation="horizontal" data-ouro-part="resize-edge" style="height:4px"></div>
        <textarea style="height:20px;resize:none"></textarea>
      </div>
      <div id="capsule" style="width:80px;height:24px;border-radius:9999px;overflow:hidden">
        <div style="width:110px;height:10px"></div>
      </div>`);
    await page.locator("#capsule").evaluate((capsule) => {
      capsule.insertAdjacentHTML("afterend", `<span id="sr-only" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap">A visually hidden label that is wider than one pixel</span>`);
    });

    await page.addScriptTag({ content: feelProbeScript(root) });
    const result = await page.evaluate(async () => {
      let requestedFrames = 0;
      const requestFrame = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = (callback) => {
        requestedFrames += 1;
        return requestFrame(callback);
      };
      const idleFrames = requestedFrames;
      const watch = window.ouroFeel.layoutStability();
      const watchStartedAt = performance.now();
      await watch.ready();
      const waitFrames = async (count) => {
        for (let i = 0; i < count; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
      };

      document.getElementById("box").style.height = "50px";
      await waitFrames(6);
      watch.phase("panel-toggle");
      document.getElementById("box").style.marginTop = "30px";
      await waitFrames(6);
      watch.phase("split");
      document.getElementById("split").style.width = "180px";
      document.getElementById("panel").style.width = "90px";
      document.getElementById("composer").style.height = "90px";
      document.querySelector("#composer textarea").style.height = "50px";
      await waitFrames(6);
      const animationStartedAt = performance.now() - watchStartedAt;
      document.getElementById("animated").style.height = "60px";
      await document.getElementById("animated").getAnimations()[0].finished;
      await waitFrames(6);
      return { result: watch.stop(), idleFrames, requestedFrames, animationStartedAt };
    });

    assert.equal(result.idleFrames, 0, "installing the probe starts no frame work");
    assert.ok(result.requestedFrames > 0, "an opt-in layout watch samples painted frames");
    assert.ok(result.result.measures.bootGeometryJumps > 0, JSON.stringify(result.result));
    assert.ok(result.result.measures.panelToggleGeometryJumps > 0);
    assert.ok(result.result.measures.splitContainerMotion > 0);
    assert.ok(result.result.measures.splitContentMotion > 0);
    assert.ok(result.result.details.some((detail) => detail.measure === "splitContainerMotion" && detail.element.includes("#composer[composer]")), "resizable Composer roots are split containers");
    assert.ok(result.result.details.some((detail) => detail.measure === "splitContentMotion" && detail.element.includes("composer[composer]") && detail.element.includes(">textarea:")), "resizable Composer editors are split content");
    assert.equal(result.result.measures.capsuleOverflows, 1);
    assert.ok(result.result.details.some((detail) => detail.measure === "capsuleOverflows" && detail.element.includes("#capsule") && detail.measurement === "horizontal-overflow" && detail.valuePx >= 1));
    assert.ok(!result.result.details.some((detail) => detail.element.includes("#sr-only")), "clipped screen-reader text is not a visible capsule");
    assert.ok(result.result.details.every((detail) => detail.before || detail.after), "every finding has measured box evidence");
    assert.ok(!result.result.details.some((detail) => detail.element.includes("#animated:") && detail.atMs >= result.animationStartedAt), "geometry changes on an active expected animation are ignored");
    assert.ok(!result.result.details.some((detail) => detail.element.includes("#animated-sibling") && detail.atMs >= result.animationStartedAt), "layout shifts in the animated Ouro component are expected too");
    assert.ok(!result.result.details.some((detail) => detail.atMs >= result.animationStartedAt), "expected animation does not report shifts in page ancestors or neighboring components");

    const absent = await page.evaluate(async () => {
      document.body.innerHTML = "<p>no split or capsule target</p>";
      const watch = window.ouroFeel.layoutStability();
      await watch.ready();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return watch.stop();
    });
    assert.equal(absent.measures.bootGeometryJumps, 0);
    assert.ok(absent.unmeasured?.splitContainerMotion);
    assert.ok(absent.unmeasured?.splitContentMotion);
    assert.ok(absent.unmeasured?.capsuleOverflows);
    assert.equal(absent.measures.capsuleOverflows, undefined, "a missing target is never a clean zero");

    const incomparable = await page.evaluate(async () => {
      document.body.innerHTML = '<div id="moving" style="width:20px;height:20px"></div>';
      const animation = document.getElementById("moving").animate([{ transform: "translateX(0)" }, { transform: "translateX(20px)" }], { duration: 100000 });
      let advance;
      const watch = window.ouroFeelLayoutStability({
        painted: () => new Promise((resolve) => { advance = resolve; }),
        quietly: (fn) => fn(),
      });
      advance();
      await watch.ready();
      animation.finish();
      advance();
      await Promise.resolve();
      return watch.stop();
    });
    assert.equal(incomparable.measures.bootGeometryJumps, undefined, "one suppressed frame followed by one readable frame is not a comparable pair");
    assert.ok(incomparable.unmeasured.bootGeometryJumps);

    const spinner = await page.evaluate(async () => {
      document.body.innerHTML = '<div id="spinner" style="width:20px;height:20px"><span style="display:block;width:10px;height:10px"></span></div><div id="neighbor" style="height:20px"></div>';
      document.getElementById("spinner").animate([{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }], { duration: 200, iterations: Infinity });
      const watch = window.ouroFeel.layoutStability();
      await watch.ready();
      document.getElementById("neighbor").style.height = "50px";
      for (let frame = 0; frame < 4; frame++) await new Promise((resolve) => requestAnimationFrame(resolve));
      return watch.stop();
    });
    assert.ok(spinner.details.some((detail) => detail.element.includes("#neighbor")), "continuous motion does not suppress unrelated layout changes");
    assert.ok(!spinner.details.some((detail) => detail.element.includes("#spinner")), "an infinite geometry animation and its descendants are not layout jumps");
  } finally {
    await browser.close();
  }
});

test("capsule overflow counts each non-visible computed axis without hiding clipping on the other axis", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    await page.setContent(`
      <style>
        .capsule { width: 80px; height: 24px; border-radius: 9999px; }
        .wide { width: 110px; height: 10px; }
        .tall { width: 10px; height: 54px; }
        .both { width: 120px; height: 54px; }
      </style>
      <div id="visible-x" class="capsule" style="overflow:visible"><div class="wide"></div></div>
      <div id="visible-y" class="capsule" style="overflow:visible"><div class="tall"></div></div>
      <div id="text-x" class="capsule" style="overflow:hidden;white-space:nowrap">A long text label that is clipped inside its capsule</div>
      <div id="icon-y" class="capsule" style="overflow:clip"><svg class="tall"><rect width="10" height="54"></rect></svg></div>
      <div id="clip-x" class="capsule" style="overflow-x:clip;overflow-y:visible"><div class="both"></div></div>
      <div id="clip-y" class="capsule" style="overflow-x:visible;overflow-y:clip"><div class="both"></div></div>
      <div id="computed-auto" class="capsule" style="overflow-x:visible;overflow-y:hidden"><div class="wide"></div></div>
      <div id="scroll-y" class="capsule" style="overflow:scroll"><div class="tall"></div></div>
      <div id="one-pixel" class="capsule" style="overflow:hidden"><div style="width:81px;height:10px"></div></div>
      <div id="fits" class="capsule" style="overflow:hidden"><div style="width:80px;height:24px"></div></div>
    `);
    await page.addScriptTag({ content: feelProbeScript(root) });
    const { result, dimensions } = await page.evaluate(async () => {
      const dimensions = Object.fromEntries([...document.querySelectorAll(".capsule")].map((element) => {
        const style = getComputedStyle(element);
        return [element.id, {
          overflowX: style.overflowX,
          overflowY: style.overflowY,
          excessX: element.scrollWidth - element.clientWidth,
          excessY: element.scrollHeight - element.clientHeight,
        }];
      }));
      const watch = window.ouroFeel.layoutStability();
      await watch.ready();
      return { result: watch.stop(), dimensions };
    });

    assert.ok(dimensions["visible-x"].excessX >= 1);
    assert.ok(dimensions["visible-y"].excessY >= 1);
    assert.deepEqual([dimensions["clip-x"].overflowX, dimensions["clip-x"].overflowY], ["clip", "visible"]);
    assert.deepEqual([dimensions["clip-y"].overflowX, dimensions["clip-y"].overflowY], ["visible", "clip"]);
    assert.ok(dimensions["clip-x"].excessX >= 1 && dimensions["clip-x"].excessY >= 1);
    assert.ok(dimensions["clip-y"].excessX >= 1 && dimensions["clip-y"].excessY >= 1);
    assert.equal(dimensions["computed-auto"].overflowX, "auto");
    assert.equal(dimensions["scroll-y"].overflowY, "scroll");
    assert.equal(dimensions["one-pixel"].excessX, 1);
    const details = result.details.filter((detail) => detail.measure === "capsuleOverflows");
    assert.equal(result.measures.capsuleOverflows, 7, JSON.stringify(result));
    for (const [id, axis, excess] of [
      ["text-x", "horizontal-overflow", "excessX"],
      ["icon-y", "vertical-overflow", "excessY"],
      ["clip-x", "horizontal-overflow", "excessX"],
      ["clip-y", "vertical-overflow", "excessY"],
      ["computed-auto", "horizontal-overflow", "excessX"],
      ["scroll-y", "vertical-overflow", "excessY"],
      ["one-pixel", "horizontal-overflow", "excessX"],
    ]) {
      const detail = details.find((entry) => entry.element.includes(`#${id}:`));
      assert.ok(detail, `${id} must be reported`);
      assert.equal(detail.measurement, axis, id);
      assert.equal(detail.valuePx, dimensions[id][excess], id);
    }
    for (const id of ["visible-x", "visible-y", "fits"]) {
      assert.ok(!details.some((detail) => detail.element.includes(`#${id}:`)), `${id} must not be reported`);
    }
  } finally {
    await browser.close();
  }
});

test("Ouro Feel counts a scroller that moves its own content after first paint, before any input, and not one that opens there, pays for a change above or answers a person", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
      await page.setContent("<p>ready</p>");
      await page.addScriptTag({ content: feelProbeScript(root) });
      const run = (mode) => page.evaluate(async (mode) => {
        const rows = Array.from({ length: 60 }, (_, i) => `<div class="row" style="height:20px">Row ${i}</div>`).join("");
        document.body.innerHTML = `<div id="list" style="height:200px;overflow:auto"><div id="above" style="height:0"></div>${rows}</div>`;
        const list = document.getElementById("list");
        // Where a list opens, set before its first frame is drawn.
        if (mode === "opens") list.scrollTop = 400;
        const frames = async (count) => {
          for (let i = 0; i < count; i++) await new Promise((resolve) => requestAnimationFrame(resolve));
        };
        const watch = window.ouroFeel.layoutStability();
        await watch.ready();
        await frames(2);
        if (mode === "jumps" || mode === "asked") {
          if (mode === "asked") list.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: 400 }));
          list.scrollTop = 400;
        }
        // Content grows above the view and the scroll pays for it in the same frame: nothing a person sees moves.
        if (mode === "pays") {
          document.getElementById("above").style.height = "300px";
          list.scrollTop += 300;
        }
        await frames(3);
        return watch.stop();
      }, mode);
      const label = (mode) => `${engine.name()} ${mode}`;
      const jumps = await run("jumps");
      assert.equal(jumps.measures.bootScrollJumps, 1, label("jumps"));
      const [detail] = jumps.details.filter((d) => d.measure === "bootScrollJumps");
      assert.equal(detail.measurement, "scroll-top", label("jumps"));
      assert.ok(Math.abs(detail.valuePx - 400) < 1, `${label("jumps")} ${detail.valuePx}`);
      assert.match(detail.element, /#list/, label("jumps"));
      for (const mode of ["opens", "pays", "asked"]) {
        const result = await run(mode);
        assert.equal(result.measures.bootScrollJumps, 0, `${label(mode)} ${JSON.stringify(result.details.filter((d) => d.measure === "bootScrollJumps"))}`);
      }
      await page.close();
    } finally {
      await browser.close();
    }
  }
});
