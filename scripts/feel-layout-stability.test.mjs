/* global window, document, performance, requestAnimationFrame, getComputedStyle, WheelEvent */
import assert from "node:assert/strict";
import { fileURLToPath, URL } from "node:url";
import { test } from "node:test";
import { chromium, webkit } from "playwright";
import { feelProbeScript } from "./registry.mts";
import { launchBrowser } from "./chromium-launch.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const probeScript = feelProbeScript(root);

test("Ouro Feel's layout sampler measures boot, toggle, split and capsule changes, skips expected motion, and reports missing targets", async () => {
  const browser = await launchBrowser(chromium);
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
      capsule.insertAdjacentHTML("afterend", `<a id="sr-only-flow" style="display:inline-block;width:1px;height:1px;border-radius:9999px;overflow:hidden;white-space:nowrap;clip-path:inset(50%)">A visually hidden link wider than one pixel</a><span id="sr-only" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap">A visually hidden label that is wider than one pixel</span>`);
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
    assert.ok(!result.result.details.some((detail) => detail.element.includes("#sr-only-flow")), "a clip-path hidden capsule in the flow, as a resting skip link is, is not a visible capsule");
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
  const browser = await launchBrowser(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    await page.setContent(`
      <style>
        .capsule { width: 80px; height: 24px; border-radius: 9999px; }
        .wide { width: 110px; height: 10px; }
        .tall { width: 10px; height: 54px; }
        .both { width: 120px; height: 54px; }
        @keyframes slide { from { translate: -100% 0; } to { translate: 300% 0; } }
        .bar { width: 33%; height: 100%; animation: slide 1s linear infinite; background: gray; }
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
      <div id="slide-clean" class="capsule" style="overflow:hidden"><div class="bar"></div></div>
      <div id="slide-text" class="capsule" style="overflow:hidden;white-space:nowrap"><div class="bar"></div>A long static label that is clipped beside a sliding bar</div>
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
    assert.equal(result.measures.capsuleOverflows, 8, JSON.stringify(result));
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
    assert.ok(details.some((detail) => detail.element.includes("#slide-text:") && detail.valuePx >= 1), "static text clipped beside a sliding bar is reported");
    for (const id of ["visible-x", "visible-y", "fits", "slide-clean"]) {
      assert.ok(!details.some((detail) => detail.element.includes(`#${id}:`)), `${id} must not be reported`);
    }
  } finally {
    await browser.close();
  }
});

test("Ouro Feel counts a scroller that moves its own content after first paint, before any input, and not one that opens there, pays for a change above or answers a person", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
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

// Runs the layout watch over a page, then a script in it with `frames(n)` to wait, and returns what the watch saw.
async function watchScript(page, html, script) {
  await page.setContent(html);
  await page.addScriptTag({ content: probeScript });
  return page.evaluate(async (script) => {
    const frames = async (count) => {
      for (let i = 0; i < count; i++) await window.ouroFeel.painted();
    };
    const watch = window.ouroFeel.layoutStability();
    await watch.ready();
    await frames(2);
    await new Function("frames", "watch", `return (async () => { ${script} })();`)(frames, watch);
    await frames(3);
    return watch.stop();
  }, script);
}

test("text nudges: a heading a state change nudges by under a line is a finding, input or not, and reserved room or a whole line pushed is not, in Chromium and WebKit", async () => {
  const bar = (subtitle) => `<style>body { margin:0; font:14px/20px sans-serif } #bar { height:56px; display:flex; flex-direction:column; justify-content:center; padding:0 16px }
    #subtitle { font-size:12px; line-height:16px; ${subtitle} } .retry { display:inline-flex; align-items:center; height:20px; padding:0 8px; border:1px solid #888; border-radius:6px; font:inherit }</style>
    <div id="bar"><div id="title">Inbox</div><div id="subtitle"><span>Offline</span></div></div><div id="feed"><p id="first" style="margin:0">First</p></div>`;
  const retry = 'document.getElementById("subtitle").insertAdjacentHTML("beforeend", \'<button class="retry">Retry</button>\'); await frames(2);';
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await browser.newPage({ viewport: { width: 600, height: 400 } });
      const nudged = await watchScript(page, bar(""), `document.body.dispatchEvent(new MouseEvent("click", { bubbles: true })); ${retry}`);
      const [title] = nudged.details.filter((d) => d.measure === "textNudges" && /#title:0$/.test(d.element));
      assert.ok(title, `${engine.name()} ${JSON.stringify(nudged.details)}`);
      assert.equal(title.measurement, "vertical-nudge", engine.name());
      assert.ok(title.valuePx > 0.5 && title.valuePx <= 4, `${engine.name()} ${title.valuePx}`);

      const held = await watchScript(page, bar("display:flex; align-items:center; height:20px"), `${retry}
        document.getElementById("feed").insertAdjacentHTML("afterbegin", '<p style="margin:0">A new line</p>'); await frames(2);`);
      assert.equal(held.unmeasured?.textNudges, undefined, engine.name());
      assert.equal(held.measures.textNudges, 0, `${engine.name()} ${JSON.stringify(held.details.filter((d) => d.measure === "textNudges"))}`);
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

test("pending animations: a box that jumps on a frame whose animations are still pending before their first tick is a finding, and a stationary pending animation, a pending one with progress already (a reversal, a negative delay) or a running one is not, in Chromium and WebKit", async () => {
  const html = '<div id="anim" style="width:100px;height:20px"></div><div id="wrap"><div id="jumper" style="height:20px">Row</div><p style="margin:0">After</p></div>';
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage({ viewport: { width: 600, height: 400 } });
      for (const [label, state, jumps, expected] of [
        ["pending at progress 0 while a box jumps", { pending: true, progress: 0 }, true, true],
        ["pending at progress 0 and nothing moves", { pending: true, progress: 0 }, false, false],
        ["pending, reversed, at its first keyframe (progress at the end) while a box jumps", { pending: true, progress: 1, direction: "reverse" }, true, true],
        ["pending, reversed, part-way while a box jumps", { pending: true, progress: 0.5, direction: "reverse" }, true, false],
        ["pending but starting part-way (a reversal) while a box jumps", { pending: true, progress: 0.5 }, true, false],
        ["pending with a negative delay, so progress is above zero at currentTime 0", { pending: true, progress: 0.3 }, true, false],
        ["running while a box jumps", { pending: false, progress: 0.5 }, true, false],
      ]) {
        const result = await watchScript(
          tab,
          html,
          `watch.phase("panel-toggle");
          const target = document.getElementById("anim");
          const fake = new Animation(new KeyframeEffect(target, [{ width: "100px" }, { width: "120px" }], 100000), document.timeline);
          const state = ${JSON.stringify(state)};
          Object.defineProperties(fake, { pending: { get: () => state.pending }, playState: { get: () => "running" } });
          const timing = fake.effect.getComputedTiming.bind(fake.effect);
          fake.effect.getComputedTiming = () => ({ ...timing(), progress: state.progress, direction: state.direction ?? "normal", currentIteration: 0 });
          document.getAnimations = () => [fake];
          ${jumps ? 'document.getElementById("jumper").style.marginTop = "30px";' : ""}
          await frames(3);`,
        );
        const name = `${engine.name()} ${label}`;
        const excused = (state.direction === "reverse" ? 1 - state.progress : state.progress) > 0;
        assert.equal(result.unmeasured?.panelToggleGeometryJumps !== undefined, excused, `${name} ${JSON.stringify(result.unmeasured)}`);
        const found = result.details.filter((d) => d.measure === "panelToggleGeometryJumps");
        assert.equal(found.length > 0, expected, `${name} ${JSON.stringify(found)}`);
        if (excused) assert.equal(result.measures.panelToggleGeometryJumps, undefined, name);
        else assert.equal(result.measures.panelToggleGeometryJumps, expected ? found.length : 0, name);
        if (expected) assert.ok(found.some((d) => d.element.includes("#jumper") && d.valuePx >= 29), name);
      }
      await tab.close();
    } finally {
      await browser.close();
    }
  }
});

test("pinned control drift: a control in a fixed or sticky bar that moves sideways while the page scrolls is a finding, transitioned or not, and a bar that only changes color or a control that slides on purpose is not, in Chromium and WebKit", async () => {
  const page = (position) => `<style>body { margin:0; height:3000px } #bar { position:${position}; top:0; left:0; right:0; height:48px; display:flex; justify-content:flex-end; align-items:center; padding-inline:8px; box-sizing:border-box; transition:padding 150ms linear }
    #action { width:32px; height:32px }</style><div id="bar"><button id="action">A</button></div>`;
  const panelPage = (drifting) => `<style>body { margin:0; height:3000px } #bar { position:fixed; top:0; left:0; right:0; height:48px; display:flex; justify-content:flex-end; align-items:center; padding-inline:8px; box-sizing:border-box }
    #panel { display:flex } #action, #other { width:32px; height:32px }</style><div id="bar"><div id="panel">${drifting === "action" ? '<button id="action">A</button>' : ""}</div>${drifting === "other" ? '<button id="action">A</button>' : ""}</div>`;
  const panelChange = 'const bar = document.getElementById("bar"); if (!bar.dataset.toggled) { bar.dataset.toggled = "1"; watch.phase("panel-toggle", document.getElementById("panel")); } else if (!bar.dataset.moved) { bar.dataset.moved = "1"; bar.style.paddingInline = "16px"; }';
  const onScroll = (change) => `window.addEventListener("scroll", () => { if (window.scrollY > 30) { ${change} } });
    for (let y = 20; y <= 120; y += 20) { window.scrollTo(0, y); await frames(1); } await frames(10);`;
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage({ viewport: { width: 600, height: 400 } });
      for (const [label, html, change, expected] of [
        ["fixed bar gains padding at once", page("fixed"), 'const bar = document.getElementById("bar"); bar.style.transition = "none"; bar.style.paddingInline = "16px";', true],
        ["sticky bar's padding transitions", page("sticky"), 'document.getElementById("bar").style.paddingInline = "16px";', true],
        ["control inside the toggled panel", panelPage("action"), panelChange, false],
        ["control outside the toggled panel", panelPage("other"), panelChange, true],
        ["bar changes color only", page("fixed"), 'document.getElementById("bar").style.background = "rgb(0 0 0 / 0.1)";', false],
        ["control slides on purpose", page("fixed"), 'const action = document.getElementById("action"); if (!action.dataset.slid) { action.dataset.slid = "1"; action.animate([{ transform: "translateX(0)" }, { transform: "translateX(-8px)" }], { duration: 400, fill: "forwards" }); }', false],
      ]) {
        const result = await watchScript(tab, html, onScroll(change));
        const name = `${engine.name()} ${label}`;
        assert.equal(result.unmeasured?.pinnedControlDrift, undefined, name);
        assert.equal(result.measures.pinnedControlDrift, expected ? 1 : 0, `${name} ${JSON.stringify(result.details.filter((d) => d.measure === "pinnedControlDrift"))}`);
        if (expected) {
          const [detail] = result.details.filter((d) => d.measure === "pinnedControlDrift");
          assert.match(detail.element, /button#action:[01]$/, name);
          assert.equal(detail.measurement, "horizontal-drift-during-scroll", name);
          assert.ok(detail.valuePx > 0.5, name);
        }
      }
      const still = await watchScript(tab, page("fixed"), "");
      assert.equal(still.measures.pinnedControlDrift, undefined, engine.name());
      assert.match(still.unmeasured.pinnedControlDrift, /scrolled/, engine.name());
      await tab.close();
    } finally {
      await browser.close();
    }
  }
});

test("fade-masked jumps: an element whose box jumps while its opacity fades is a finding, and one whose size eases with the fade, that only fades, or whose ancestor's fade it rides is not, in Chromium and WebKit", async () => {
  const card = (transition, off) => `<style>body { margin:0 } #card { margin:40px; width:120px; height:36px; background:rgb(0 0 0 / 0.6); transition:${transition} }
    #card.off { ${off} }</style><div id="card">Card</div>`;
  const toggle = 'document.getElementById("card").classList.add("off"); await frames(6);';
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await browser.newPage({ viewport: { width: 600, height: 400 } });
      for (const [label, html, expected] of [
        ["height jumps as it fades", card("opacity 300ms linear", "opacity:0.2; height:80px"), true],
        ["it fades and holds its box", card("opacity 300ms linear", "opacity:0.2"), false],
        ["height eases with the fade", card("opacity 300ms linear, height 300ms linear", "opacity:0.2; height:80px"), false],
      ]) {
        const result = await watchScript(page, html, toggle);
        const name = `${engine.name()} ${label}`;
        const found = result.details.filter((d) => d.measure === "fadeMaskedJumps");
        assert.equal(found.length, expected ? 1 : 0, `${name} ${JSON.stringify(found)}`);
        if (expected) {
          assert.match(found[0].element, /div#card:0$/, name);
          assert.equal(found[0].measurement, "box-jump-during-fade", name);
          assert.equal(found[0].valuePx, 44, name);
        }
      }
      const carried = await watchScript(
        page,
        `<style>body { margin:0 } #above { height:36px } #above.off { height:80px } #row { width:120px; height:20px } #label { opacity:1; transition:opacity 300ms linear } #row.off #label { opacity:0.2 }</style><div id="above"></div><div id="row"><span id="label">Label</span></div>`,
        'document.getElementById("above").classList.add("off"); document.getElementById("row").classList.add("off"); await frames(6);',
      );
      assert.equal(carried.details.filter((d) => d.measure === "fadeMaskedJumps").length, 0, `${engine.name()} a fading label carried down by its parent`);
      const quiet = await watchScript(page, card("none", "height:80px"), toggle);
      assert.equal(quiet.measures.fadeMaskedJumps, undefined, `${engine.name()} a jump with no fade`);
      assert.match(quiet.unmeasured.fadeMaskedJumps, /opacity was transitioning/, engine.name());
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

test("radius snaps: a surface whose corners jump while its background or opacity fades is a finding, and one whose corners hold, animate with the fade or only follow a capsule's height is not, in Chromium and WebKit", async () => {
  const chip = (transition, off, radius = "18px") => `<style>body { margin:0 } #chip { margin:40px; width:120px; height:36px; border:0; border-radius:${radius}; background:rgb(0 0 0 / 0.6); transition:${transition} }
    #chip.off { ${off} }</style><button id="chip">Chip</button>`;
  const toggle = 'document.getElementById("chip").classList.add("off"); await frames(6);';
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await browser.newPage({ viewport: { width: 600, height: 400 } });
      for (const [label, html, expected] of [
        ["background fades, corners snap", chip("background-color 300ms linear", "background:rgb(0 0 0 / 0); border-radius:0"), true],
        ["opacity fades, corners snap", chip("opacity 300ms linear", "opacity:0.2; border-radius:0"), true],
        ["background fades, corners hold", chip("background-color 300ms linear", "background:rgb(0 0 0 / 0.1)"), false],
        ["capsule grows while it fades", chip("background-color 300ms linear", "background:rgb(0 0 0 / 0.1); height:60px", "9999px"), false],
        ["corners animate with the fade", chip("background-color 300ms linear, border-radius 300ms linear", "background:rgb(0 0 0 / 0); border-radius:0"), false],
      ]) {
        const result = await watchScript(page, html, toggle);
        const name = `${engine.name()} ${label}`;
        const found = result.details.filter((d) => d.measure === "radiusSnaps");
        assert.equal(found.length, expected ? 1 : 0, `${name} ${JSON.stringify(found)}`);
        if (expected) {
          assert.equal(result.measures.radiusSnaps, 1, name);
          assert.match(found[0].element, /button#chip:0$/, name);
          assert.equal(found[0].measurement, "corner-radius-snap-during-fade", name);
          assert.equal(found[0].valuePx, 18, name);
        }
      }
      const quiet = await watchScript(page, chip("none", "border-radius:0"), toggle);
      assert.equal(quiet.measures.radiusSnaps, undefined, `${engine.name()} a change with no fade`);
      assert.match(quiet.unmeasured.radiusSnaps, /transitioning/, engine.name());
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

test("transient disappearances: an element that vanishes mid-transition and reappears is a finding, and a steady element, a two-click toggle, a scroll, one-way exit or infinite pulse is not, in Chromium and WebKit", async () => {
  const frameHtml = (capStyle = "") => `<style>
    body { margin:0; font:14px/20px sans-serif }
    #frame { position:relative; margin:20px; width:360px; background:#fff; border:1px solid #d4d4d8; overflow:hidden }
    #cap { height:24px; padding:2px 12px; background:#f4f4f5; color:#18181b; ${capStyle} }
    #editor { height:48px; padding:8px 12px }
  </style>
  <div id="frame"><div id="cap">Out of office until Monday</div><div id="editor">Draft</div></div>`;
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await browser.newPage({ viewport: { width: 600, height: 400 } });
      for (const [label, html, script, expected, measurement] of [
        [
          "label of a loading control fades out and back",
          frameHtml(),
          `const cap = document.getElementById("cap");
           document.getElementById("frame").setAttribute("data-ouro", "button");
           document.getElementById("frame").setAttribute("data-loading", "");
           cap.style.opacity = "0";
           await frames(4);
           cap.style.opacity = "1";`,
          false,
          "vanished-opacity",
        ],
        [
          "child of a control that is not loading fades out and back",
          frameHtml(),
          `const cap = document.getElementById("cap");
           document.getElementById("frame").setAttribute("data-ouro", "button");
           cap.style.opacity = "0";
           await frames(4);
           cap.style.opacity = "1";`,
          true,
          "vanished-opacity",
        ],
        [
          "loading control itself fades out and back",
          frameHtml(),
          `const cap = document.getElementById("cap");
           cap.setAttribute("data-ouro", "button");
           cap.setAttribute("data-loading", "");
           cap.style.opacity = "0";
           await frames(4);
           cap.style.opacity = "1";`,
          true,
          "vanished-opacity",
        ],
        [
          "status cap clipped away mid-transition then restored",
          frameHtml(),
          `const frame = document.getElementById("frame");
           frame.style.clipPath = "inset(40px 0 0 0)";
           await frames(5);
           frame.style.clipPath = "none";`,
          true,
          "vanished-clipped",
        ],
        [
          "status cap opacity drops below 0.05 mid-transition then returns",
          frameHtml(),
          `const cap = document.getElementById("cap");
           cap.style.opacity = "0";
           await frames(4);
           cap.style.opacity = "1";`,
          true,
          "vanished-opacity",
        ],
        [
          "status cap collapses to 0px height mid-transition then returns",
          frameHtml("box-sizing:border-box; overflow:hidden"),
          `const cap = document.getElementById("cap");
           cap.style.height = "0px";
           cap.style.padding = "0";
           await frames(4);
           cap.style.height = "24px";
           cap.style.padding = "2px 12px";`,
          true,
          "vanished-collapsed",
        ],
        [
          "status cap stays visible throughout transition",
          frameHtml(),
          `const editor = document.getElementById("editor");
           editor.style.height = "120px";
           await frames(5);`,
          false,
          null,
        ],
        [
          "deliberate two-click hide then show",
          frameHtml(),
          `const cap = document.getElementById("cap");
           document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
           cap.style.display = "none";
           await frames(3);
           document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
           cap.style.display = "block";`,
          false,
          null,
        ],
        [
          "one-way exit never returns",
          frameHtml(),
          `document.getElementById("cap").style.display = "none"; await frames(4);`,
          false,
          null,
        ],
        [
          "scrolled out of view and back in",
          `<style>body { margin:0 } #scroller { height:80px; overflow-y:auto } .spacer { height:200px } #cap { height:24px; background:#f4f4f5 }</style>
           <div id="scroller"><div id="cap">Status</div><div class="spacer"></div></div>`,
          `const scroller = document.getElementById("scroller");
           scroller.scrollTop = 120; await frames(3);
           scroller.scrollTop = 0;`,
          false,
          null,
        ],
        [
          "vanish read on a transition's own final frame",
          frameHtml(),
          `const cap = document.getElementById("cap");
           const a = cap.animate([{ opacity: 0 }, { opacity: 0 }], { duration: 500 });
           a.playbackRate = 0.001; a.currentTime = 499;
           await frames(4);
           a.cancel();`,
          false,
          null,
        ],
        [
          "vanish mid-transition, with the transition's clock far from its end",
          frameHtml(),
          `const cap = document.getElementById("cap");
           const a = cap.animate([{ opacity: 0 }, { opacity: 0 }], { duration: 500 });
           a.playbackRate = 0.001; a.currentTime = 200;
           await frames(4);
           a.cancel();`,
          true,
          "vanished-opacity",
        ],
        [
          "vanish under an ancestor's transition on its final frame",
          frameHtml(),
          `const cap = document.getElementById("cap");
           const a = document.getElementById("frame").animate([{ opacity: 1 }, { opacity: 1 }], { duration: 500 });
           a.playbackRate = 0.001; a.currentTime = 499;
           cap.style.opacity = "0";
           await frames(4);
           cap.style.opacity = "1";
           a.cancel();`,
          false,
          null,
        ],
        [
          "vanish under an ancestor's transition far from its end",
          frameHtml(),
          `const cap = document.getElementById("cap");
           const a = document.getElementById("frame").animate([{ opacity: 1 }, { opacity: 1 }], { duration: 500 });
           a.playbackRate = 0.001; a.currentTime = 200;
           cap.style.opacity = "0";
           await frames(4);
           cap.style.opacity = "1";
           a.cancel();`,
          true,
          "vanished-opacity",
        ],
        [
          "vanish on the very sample an ancestor's transition finishes",
          frameHtml(),
          `const cap = document.getElementById("cap");
           const a = document.getElementById("frame").animate([{ opacity: 1 }, { opacity: 1 }], { duration: 500, fill: "forwards" });
           a.finish();
           cap.style.opacity = "0";
           await frames(4);
           cap.style.opacity = "1";
           a.cancel();`,
          false,
          null,
        ],
        [
          "vanish under an ancestor's transition that finished several samples earlier",
          frameHtml(),
          `const cap = document.getElementById("cap");
           const a = document.getElementById("frame").animate([{ opacity: 1 }, { opacity: 1 }], { duration: 500, fill: "forwards" });
           a.finish();
           await frames(4);
           cap.style.opacity = "0";
           await frames(4);
           cap.style.opacity = "1";
           a.cancel();`,
          true,
          "vanished-opacity",
        ],
        [
          "fade read as gone mid-way, then read back on that same fade's own last frame",
          frameHtml(),
          `const cap = document.getElementById("cap");
           const kf = [{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }];
           const a = cap.animate(kf, { duration: 500, fill: "both" });
           a.playbackRate = 0.001; a.currentTime = 200;
           await frames(4);
           a.currentTime = 497;
           await frames(3);
           a.cancel();`,
          false,
          null,
        ],
        [
          "fade read as gone mid-way, then back under a new fade that was not the one running",
          frameHtml(),
          `const cap = document.getElementById("cap");
           const kf = [{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }];
           const a = cap.animate(kf, { duration: 500, fill: "both" });
           a.playbackRate = 0.001; a.currentTime = 200;
           await frames(4);
           a.cancel();
           const b = cap.animate(kf, { duration: 500, fill: "both" });
           b.playbackRate = 0.001; b.currentTime = 497;
           await frames(3);
           b.cancel();`,
          true,
          "vanished-opacity",
        ],
        [
          "fade read as gone mid-way, then back while that fade is still far from its end",
          frameHtml(),
          `const cap = document.getElementById("cap");
           const kf = [{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1 }];
           const a = cap.animate(kf, { duration: 500, fill: "both" });
           a.playbackRate = 0.001; a.currentTime = 200;
           await frames(4);
           a.currentTime = 300;
           await frames(3);
           a.cancel();`,
          true,
          "vanished-opacity",
        ],
        [
          "infinite pulse animation is excluded",
          frameHtml(),
          `document.getElementById("cap").animate([{ opacity: 1 }, { opacity: 0 }, { opacity: 1 }], { duration: 120, iterations: Infinity }); await frames(8);`,
          false,
          null,
        ],
      ]) {
        const result = await watchScript(page, html, script);
        const name = `${engine.name()} ${label}`;
        const found = result.details.filter((d) => d.measure === "transientDisappearances");
        assert.equal(result.unmeasured?.transientDisappearances, undefined, name);
        assert.equal(result.measures.transientDisappearances, expected ? 1 : 0, `${name} ${JSON.stringify(found)}`);
        if (expected) {
          assert.equal(found.length, 1, name);
          assert.match(found[0].element, /#cap[:[]/, name);
          assert.equal(found[0].measurement, measurement, name);
          assert.ok(found[0].valuePx > 2 && found[0].before && found[0].after, name);
        }
      }
      // Fewer than 3 frames cannot observe visible -> gone -> visible, so it reports unmeasured.
      await page.setContent(frameHtml());
      await page.addScriptTag({ content: probeScript });
      const shortRun = await page.evaluate(async () => {
        const watch = window.ouroFeel.layoutStability();
        await watch.ready();
        return watch.stop();
      });
      assert.equal(shortRun.measures.transientDisappearances, undefined, engine.name());
      assert.match(shortRun.unmeasured.transientDisappearances, /fewer than three/, engine.name());
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

test("text-control collisions: visible text overlapping sibling interactive controls at rest or mid-animation is a finding, and clean spacing, scroll clipping, truncation, allow-overlap, own labels and overlays are not, in Chromium and WebKit", async () => {
  const baseStyle = `<style>body { margin:0; font:14px/20px sans-serif } button { height:32px; padding:0 8px; border:1px solid #d4d4d8; background:#fff }</style>`;
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await browser.newPage({ viewport: { width: 600, height: 400 } });
      for (const [label, html, script, expected, matchElement] of [
        [
          "editor text slides behind sibling action buttons during animation",
          `${baseStyle}<div id="composer" style="position:relative; width:300px; height:48px; display:flex; align-items:center">
             <div id="editor" style="white-space:nowrap; transition:transform 120ms linear">Draft message sliding behind icons</div>
             <div id="actions" style="position:absolute; right:0; top:8px; display:flex; gap:4px"><button id="fmt">Aa</button><button id="send">Send</button></div>
           </div>`,
          `const editor = document.getElementById("editor");
           editor.style.transform = "translateX(120px)";
           await frames(4);
           editor.style.transform = "translateX(0px)";
           await frames(4);`,
          true,
          /#editor:/,
        ],
        [
          "scrolled text collides with sibling interactive recipient status control at rest",
          `${baseStyle}<div id="composer" style="position:relative; width:300px; height:90px">
             <button id="status" data-ouro-control="status" style="position:absolute; top:0; left:0; width:300px; height:28px; z-index:2">Mia is out of office</button>
             <div id="body" style="padding-top:12px"><p id="draft" style="margin:0">Long message text overlapping status</p></div>
           </div>`,
          `await frames(2);`,
          true,
          /#draft:/,
        ],
        [
          "clean side-by-side editor text and action buttons",
          `${baseStyle}<div style="display:flex; width:360px; align-items:center; gap:8px">
             <div id="editor" style="flex:1">Draft message</div>
             <button id="fmt">Aa</button><button id="send">Send</button>
           </div>`,
          `await frames(2);`,
          false,
          null,
        ],
        [
          "scrolled text clipped by its scrollport before a sibling toolbar button",
          `${baseStyle}<div style="width:300px">
             <div id="toolbar" style="height:36px"><button id="bold">B</button></div>
             <div id="scroller" style="height:48px; overflow-y:auto"><p style="margin:0; line-height:24px">Line 1<br>Line 2<br>Line 3<br>Line 4<br>Line 5</p></div>
           </div>`,
          `document.getElementById("scroller").scrollTop = 48; await frames(2);`,
          false,
          null,
        ],
        [
          "truncated single-line text clipped by its own overflow:hidden next to a button",
          `${baseStyle}<div style="display:flex; width:200px; align-items:center; gap:8px">
             <span id="excerpt" style="flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap">A very long quoted message excerpt that must stay clipped before the button</span>
             <button id="remove">X</button>
           </div>`,
          `await frames(2);`,
          false,
          null,
        ],
        [
          "overlay badge marked data-ouro-allow=overlap is excluded",
          `${baseStyle}<div style="position:relative; width:240px; height:60px">
             <p id="copy" style="margin:0; line-height:24px">Background content under an intentional badge</p>
             <button data-ouro-allow="overlap" style="position:absolute; top:0; left:0">Jump</button>
           </div>`,
          `await frames(2);`,
          false,
          null,
        ],
        [
          "text beside a roving container is not a collision with the whole container",
          `${baseStyle}<div style="position:relative; width:240px; height:60px">
             <article id="row" data-ouro-control="message" tabindex="0" style="display:block; height:60px">Row</article>
             <time id="when" style="position:absolute; top:20px; right:4px">9:41</time>
           </div><button id="other" style="margin-top:12px">Other</button>`,
          `await frames(2);`,
          false,
          null,
        ],
        [
          "text on an opaque absolute panel drawn over a sibling button",
          `${baseStyle}<div style="position:relative; width:240px; height:60px">
             <button id="toggle" style="height:40px; width:200px">Toggle</button>
             <ul id="panel" style="position:absolute; z-index:10; top:10px; left:0; margin:0; padding:4px; list-style:none; background:#fff"><li>Detail line</li></ul>
           </div>`,
          `await frames(2);`,
          false,
          null,
        ],
        [
          "a floating pill's words over a button, in a positioned row that paints nothing itself",
          `${baseStyle}<div style="position:relative; width:300px; height:120px"><button style="width:300px; height:100px; display:flex; align-items:flex-start">An attachment</button>
             <div style="position:absolute; inset-inline:0; bottom:30px; display:flex; justify-content:center"><button id="jump" style="background:#222; color:#fff; border:0">Jump to latest</button></div>
           </div>`,
          `await frames(2);`,
          false,
          null,
        ],
        [
          "a raised bar of a row's actions drawn over the row's words",
          `${baseStyle}<div style="position:relative; width:300px; height:48px"><p id="preview" style="margin:0; padding-top:24px">A long preview of the latest message in this row</p>
             <div style="position:absolute; z-index:1; top:8px; right:8px; display:flex; background:#fff; box-shadow:0 1px 2px #0003"><button>Archive</button></div>
           </div>`,
          `await frames(2);`,
          false,
          null,
        ],
        [
          "a floating label over the scroller region a control marks",
          `${baseStyle}<div style="position:relative; width:300px">
             <div data-ouro-control="scroller" tabindex="0" style="height:120px; overflow:auto"><p style="margin:0">Message one</p><p style="margin:0">Message two</p></div>
             <span id="loading" style="position:absolute; top:40px; left:80px">Loading older</span>
           </div><button>Other</button>`,
          `await frames(2);`,
          false,
          null,
        ],
        [
          "text really over a button inside a running transform is still a collision",
          `${baseStyle}<div id="mover" style="transition:transform 30s linear; transform:translateY(0)"><div style="position:relative; width:240px; height:60px">
             <button id="toggle" style="height:40px; width:200px">Toggle</button>
             <span id="float" style="position:absolute; z-index:1; top:10px; left:10px">Floating</span>
           </div></div>`,
          `document.getElementById("mover").style.transform = "translateY(300px)"; await frames(4);`,
          true,
          /#float:/,
        ],
        [
          "a button the walk reads a moment late inside a running transform is not over text beside it",
          `${baseStyle}<div id="mover" style="transition:transform 30s linear; transform:translateY(0)"><div style="position:relative; width:240px; height:100px">
             <button id="toggle" style="height:40px; width:200px">Toggle</button>
             <span id="note" style="position:absolute; top:60px; left:10px">Note</span>
           </div></div>`,
          `const toggle = document.getElementById("toggle");
           const read = toggle.getBoundingClientRect.bind(toggle);
           toggle.getBoundingClientRect = () => {
             const rect = read();
             if (new Error().stack.includes("rectOf")) return rect;
             return new DOMRect(rect.x, rect.y + 50, rect.width, rect.height);
           };
           document.getElementById("mover").style.transform = "translateY(300px)"; await frames(4);`,
          false,
          null,
        ],
        [
          "transparent absolute text floating over a button is a collision",
          `${baseStyle}<div style="position:relative; width:240px; height:60px">
             <button id="toggle" style="height:40px; width:200px">Toggle</button>
             <span id="float" style="position:absolute; z-index:1; top:10px; left:10px">Floating</span>
           </div>`,
          `await frames(2);`,
          true,
          /#float:/,
        ],
        [
          "portaled dialog button above page text is in another overlay layer",
          `${baseStyle}<p style="margin:20px">Underlying page text behind an open dialog</p>
           <div role="dialog" style="position:fixed; top:10px; left:10px; background:#fff; padding:12px"><button>Confirm</button></div>`,
          `await frames(2);`,
          false,
          null,
        ],
      ]) {
        const result = await watchScript(page, html, script);
        const name = `${engine.name()} ${label}`;
        const found = result.details.filter((d) => d.measure === "textControlCollisions");
        if (expected) {
          assert.equal(result.unmeasured?.textControlCollisions, undefined, name);
          assert.ok(result.measures.textControlCollisions >= 1, `${name} ${JSON.stringify(result)}`);
          assert.ok(found.some((d) => matchElement.test(d.element) && d.measurement === "text-overlaps-control" && d.valuePx > 1 && d.before && d.after), `${name} ${JSON.stringify(found)}`);
        } else {
          assert.equal(result.measures.textControlCollisions ?? 0, 0, `${name} ${JSON.stringify(found)}`);
        }
      }
      // Page with no interactive controls reports unmeasured.
      const textOnly = await watchScript(page, `${baseStyle}<p>Just text with no controls</p>`, `await frames(1);`);
      assert.equal(textOnly.measures.textControlCollisions, undefined, engine.name());
      assert.match(textOnly.unmeasured.textControlCollisions, /sibling interactive control/, engine.name());
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

// The page layout a pair of controls must hold to collide: a flex row whose second control a negative margin pulls
// back over the first, in either writing direction, and a receipt chevron pinned over a flex-wrapped row of pills.
const overlapPages = (allow = "") => ({
  pulled: (dir) => `<div dir="${dir}" style="display:flex; width:300px"><button id="pill" style="width:160px">Audience</button><button id="chevron" ${allow} style="margin-inline-start:-40px">Open</button></div>`,
  pinned: `<div style="position:relative; width:200px">
     <div style="display:flex; flex-wrap:wrap; gap:4px"><button class="pill">Design</button><button class="pill">Engineering and research</button><button class="pill">Everyone</button></div>
     <button id="receipt" ${allow} style="position:absolute; top:0; right:0; width:32px">R</button>
   </div>`,
});

test("text over a skeleton: words on a loading skeleton's bone, or a status line floating over a pane of bones, are findings, and an error, allow-overlap, hidden text and text beside a skeleton are not, in Chromium and WebKit", async () => {
  const baseStyle = `<style>body { margin:0; font:14px/20px sans-serif }</style>`;
  const pane = (overlay) => `${baseStyle}<div style="position:relative; width:320px; height:160px">
     <div data-ouro="skeleton" style="height:16px; width:240px; background:#e4e4e7; border-radius:6px"></div>
     <div data-ouro="skeleton" style="height:16px; width:200px; margin-top:96px; background:#e4e4e7; border-radius:6px"></div>
     ${overlay}
   </div>`;
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await browser.newPage({ viewport: { width: 600, height: 400 } });
      for (const [label, html, measurement] of [
        ["a status line on a bone", pane(`<span id="status" style="position:absolute; top:0; left:24px">Waiting for the app to start</span>`), "text-overlaps-skeleton"],
        ["a status line floating in the gap between bones", pane(`<p id="status" style="position:absolute; top:56px; left:24px; margin:0">Waiting for the app to start</p>`), "text-floats-over-skeleton-pane"],
        ["shadcn's skeleton by its slot", `${baseStyle}<div style="position:relative; width:320px"><div data-slot="skeleton" style="height:40px; background:#e4e4e7; border-radius:6px"></div><span id="status" style="position:absolute; top:10px; left:24px">Loading</span></div>`, "text-overlaps-skeleton"],
        ["a status line on a bone that breathes without end, as Skeleton's shimmer does", `${baseStyle}<style>@keyframes breathe { 50% { opacity: 0.5 } }</style><div style="position:relative; width:320px"><div data-ouro="skeleton" style="height:40px; animation:breathe 1.2s ease-in-out infinite; background:#e4e4e7; border-radius:6px"></div><span id="status" style="position:absolute; top:10px; left:24px">Loading</span></div>`, "text-overlaps-skeleton"],
        ["a heading above a bone that breathes", `${baseStyle}<style>@keyframes breathe { 50% { opacity: 0.5 } }</style><h2 style="margin:0">Recipes</h2><div data-ouro="skeleton" style="height:40px; width:320px; animation:breathe 1.2s ease-in-out infinite; background:#e4e4e7; border-radius:6px"></div>`, null],
        ["an error over the bones", pane(`<p role="alert" style="position:absolute; top:56px; left:24px; margin:0">Couldn't load. Try again.</p>`), null],
        ["text allowed to overlap", pane(`<p data-ouro-allow="skeleton-overlay" data-ouro-allow-why="a progress caption the design asks for" style="position:absolute; top:56px; left:24px; margin:0">Syncing</p>`), null],
        ["text hidden from assistive technology", pane(`<p aria-hidden="true" style="position:absolute; top:56px; left:24px; margin:0">Syncing</p>`), null],
        ["text beside a skeleton", `${baseStyle}<div style="display:flex; gap:8px; align-items:center"><div data-ouro="skeleton" style="width:40px; height:40px; background:#e4e4e7; border-radius:6px"></div><span>Ada Lovelace</span></div>`, null],
        ["a floating label beside the pane, not over it", `${baseStyle}<div style="position:relative; width:320px; height:160px"><div style="width:200px"><div data-ouro="skeleton" style="height:16px; background:#e4e4e7; border-radius:6px"></div><div data-ouro="skeleton" style="height:16px; margin-top:96px; background:#e4e4e7; border-radius:6px"></div></div><span style="position:absolute; top:56px; left:220px">Side note</span></div>`, null],
      ]) {
        const result = await watchScript(page, html, `await frames(2);`);
        const name = `${engine.name()} ${label}`;
        const found = result.details.filter((d) => d.measure === "textOverSkeleton");
        assert.equal(result.unmeasured?.textOverSkeleton, undefined, name);
        if (measurement) {
          assert.equal(result.measures.textOverSkeleton, 1, `${name} ${JSON.stringify(result)}`);
          assert.ok(found.some((d) => /#status/.test(d.element) && d.measurement === measurement && d.valuePx > 1 && d.before && d.after), `${name} ${JSON.stringify(found)}`);
        } else {
          assert.equal(result.measures.textOverSkeleton, 0, `${name} ${JSON.stringify(found)}`);
        }
      }
      const bonesOnly = await watchScript(page, `${baseStyle}<div data-ouro="skeleton" style="width:240px; height:16px; background:#e4e4e7; border-radius:6px"></div>`, `await frames(1);`);
      assert.equal(bonesOnly.measures.textOverSkeleton, undefined, engine.name());
      assert.match(bonesOnly.unmeasured.textOverSkeleton, /loading skeleton/, engine.name());
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

test("control overlaps: two visible sibling controls drawn over each other is a finding, in both directions and over a wrapped row, and spacing, touching edges, allow-overlap, a panel or dialog drawn over, a control inside another, hidden and clipped controls are not, in Chromium and WebKit", async () => {
  const baseStyle = `<style>body { margin:0; font:14px/20px sans-serif } button { height:32px; padding:0 8px; border:1px solid #d4d4d8; background:#fff; white-space:nowrap } .pill { width:90px; overflow:hidden }</style>`;
  const pages = overlapPages();
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await browser.newPage({ viewport: { width: 600, height: 400 } });
      for (const [label, html, matchElement] of [
        ["a control a negative margin pulls over its sibling", pages.pulled("ltr"), /#chevron:/],
        ["the same pull right to left", pages.pulled("rtl"), /#chevron:/],
        ["a receipt chevron pinned over a flex-wrapped row of pills", pages.pinned, /#receipt:/],
        ["controls spaced by a gap", `<div style="display:flex; gap:8px"><button>One</button><button>Two</button></div>`, null],
        ["controls whose edges touch", `<div style="display:flex"><button>One</button><button>Two</button></div>`, null],
        ["the pull, allowed to overlap", overlapPages('data-ouro-allow="overlap"').pulled("ltr"), null],
        ["the pinned chevron, allowed to overlap", overlapPages('data-ouro-allow="overlap"').pinned, null],
        [
          "a button on an opaque panel drawn over a page button",
          `<div style="position:relative"><button style="width:200px; height:40px">Page</button>
             <div style="position:absolute; z-index:10; top:10px; left:0; background:#fff; padding:4px"><button>Inside</button></div></div>`,
          null,
        ],
        ["a dialog's button over a page button", `<button style="width:200px">Page</button><div role="dialog" style="position:fixed; top:0; left:0; background:#fff"><button>Confirm</button></div>`, null],
        ["a button inside a control row", `<div data-ouro-control="row" tabindex="0" style="display:block; height:40px"><button>Inner</button></div>`, null],
        ["a hidden control over another", `<button style="width:200px">Shown</button><button style="display:block; visibility:hidden; margin-top:-24px">Hidden</button>`, null],
        [
          "a splitter's hit area over the region a panel marks",
          `<div style="display:flex"><div data-ouro-control="panel" tabindex="0" style="width:200px; height:100px"></div><button style="width:13px; height:100px; margin-inline-start:-6px">|</button><div data-ouro-control="panel" tabindex="0" style="width:200px; height:100px; margin-inline-start:-6px"></div></div>`,
          null,
        ],
        [
          "a sheet's close button over a drag handle's transparent hit area",
          `<div style="position:relative; width:300px; margin-top:40px"><button style="width:300px; height:36px; border:0; background:transparent"><span style="display:block; margin:auto; width:36px; height:4px; background:#ccc"></span></button><button style="position:absolute; right:8px; top:-16px; width:32px">X</button></div>`,
          null,
        ],
        [
          "a row's own action sitting wholly inside the row's button",
          `<div style="position:relative; width:300px"><button style="width:300px; height:40px">Row</button><button style="position:absolute; right:8px; top:8px; height:24px">More</button></div>`,
          null,
        ],
        [
          "a control clipped out of its box before a sibling below it",
          `<div style="height:40px; overflow:hidden"><div style="padding-top:50px"><button>Clipped</button></div></div><button style="width:200px">Below</button>`,
          null,
        ],
      ]) {
        const result = await watchScript(page, `${baseStyle}${html}`, "await frames(2);");
        const name = `${engine.name()} ${label}`;
        const found = result.details.filter((d) => d.measure === "controlOverlaps");
        if (matchElement) {
          assert.equal(result.unmeasured?.controlOverlaps, undefined, name);
          assert.equal(result.measures.controlOverlaps, 1, `${name} ${JSON.stringify(found)}`);
          assert.ok(found.every((d) => matchElement.test(d.element) && d.measurement === "control-overlaps-control" && d.valuePx > 1 && d.before && d.after), `${name} ${JSON.stringify(found)}`);
        } else {
          // A layer of its own, or a control inside another, leaves no sibling pair to measure: unmeasured, never a finding.
          assert.equal(result.measures.controlOverlaps ?? 0, 0, `${name} ${JSON.stringify(found)}`);
          assert.equal(found.length, 0, name);
        }
      }
      const single = await watchScript(page, `${baseStyle}<p>Text</p><button>Only</button>`, "await frames(1);");
      assert.equal(single.measures.controlOverlaps, undefined, engine.name());
      assert.match(single.unmeasured.controlOverlaps, /two visible sibling interactive controls/, engine.name());
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

// A sidecar with a wrapped metadata row, one of whose chips can't wrap: with room it fits, with too long a word it runs
// past the sidecar's border.
const sidecar = ({ dir = "ltr", clip = "", allow = "", chip = "Everyone-in-the-organisation-and-guests" } = {}) =>
  `<aside dir="${dir}" style="width:200px; border:1px solid #ccc; ${clip}"><div style="display:flex; flex-wrap:wrap; gap:4px">
     <span>Audience</span><span id="chip" ${allow} style="white-space:nowrap">${chip}</span></div></aside>`;

test("container edge escapes: a control or text line running past the edge its container draws is a finding, either side, out of its own control and past a fixed height, and a clipping box, room to wrap, a hung badge, allow-escape, an edgeless box, hidden or transformed content are not, in Chromium and WebKit", async () => {
  const baseStyle = `<style>body { margin:8px; font:14px/20px sans-serif } button { height:32px; padding:0 8px; border:1px solid #d4d4d8; background:#fff }</style>`;
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await browser.newPage({ viewport: { width: 600, height: 400 } });
      for (const [label, html, matchElement, side] of [
        ["a wrapped metadata row whose long chip runs past a sidecar's border", sidecar(), /#chip:/, "right"],
        ["the same row right to left", sidecar({ dir: "rtl" }), /#chip:/, "left"],
        ["a long label running out of its own button", `<button id="label" style="width:80px; white-space:nowrap">Send to everyone in the room</button>`, /#label:/, "right"],
        ["a painted button taller than its painted bar", `<div style="display:flex; height:30px; background:#eee"><button id="tall" style="height:38px">Next</button></div>`, /#tall:/, "bottom"],
        ["a chip pushed past a card's fixed height", `<div style="height:24px; width:200px; background:#eee"><div style="padding-top:16px"><span id="low">Late</span></div></div>`, /#low:/, "bottom"],
      ]) {
        const result = await watchScript(page, `${baseStyle}${html}`, "await frames(2);");
        const name = `${engine.name()} ${label}`;
        const found = result.details.filter((d) => d.measure === "containerEdgeEscapes");
        assert.equal(result.unmeasured?.containerEdgeEscapes, undefined, name);
        assert.equal(result.measures.containerEdgeEscapes, 1, `${name} ${JSON.stringify(found)}`);
        assert.ok(found.every((d) => matchElement.test(d.element) && d.measurement === `escapes-${side}-edge` && d.valuePx > 1 && d.before && d.after), `${name} ${JSON.stringify(found)}`);
      }
      for (const [label, html] of [
        ["the same sidecar clipping its content", sidecar({ clip: "overflow:hidden" })],
        ["a chip with room to wrap", sidecar({ chip: "Everyone" })],
        ["a ghost button's hit area taller than its painted bar", `<div style="display:flex; height:30px; background:#eee"><button style="height:38px; border:0; background:transparent"><span style="display:block; width:16px; height:16px; background:#333"></span></button></div>`],
        ["a badge hung over a card's corner", `<div style="position:relative; width:120px; height:40px; background:#eee"><span style="position:absolute; top:-8px; right:-8px">3</span></div>`],
        ["the long chip, allowed to escape", sidecar({ allow: 'data-ouro-allow="edge-escape"' })],
        ["a long word in a box that draws no edge", `<div style="width:100px"><span style="white-space:nowrap">Everyone-in-the-organisation</span></div><div style="background:#eee">Edge</div>`],
        ["a long chip in a hidden sidecar", `<div style="visibility:hidden">${sidecar()}</div><div style="background:#eee">Edge</div>`],
        ["a long chip slid by a transform", `<div style="width:200px; background:#eee"><span style="display:inline-block; transform:translateX(150px)">Moved</span></div>`],
      ]) {
        const result = await watchScript(page, `${baseStyle}${html}`, "await frames(2);");
        const name = `${engine.name()} ${label}`;
        const found = result.details.filter((d) => d.measure === "containerEdgeEscapes");
        assert.equal(result.measures.containerEdgeEscapes ?? 0, 0, `${name} ${JSON.stringify(found)}`);
        assert.equal(found.length, 0, name);
      }
      const bare = await watchScript(page, `${baseStyle}<p>Plain text with no box around it</p>`, "await frames(1);");
      assert.equal(bare.measures.containerEdgeEscapes, undefined, engine.name());
      assert.match(bare.unmeasured.containerEdgeEscapes, /inside a box that draws an edge/, engine.name());
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

test("post-settle snaps: the next heading follows a closing grid row through repeated samples but still reports independent and late jumps", async () => {
  const browser = await launchBrowser(chromium);
  try {
    const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
    const title = (text) => `<h3><button>${text}<svg width="16" height="16"><path d="m4 6 4 4 4-4"/></svg></button></h3>`;
    const close = async (scenario) => {
      await page.setContent(`<style>
        body, h3 { margin:0 } #wrap { padding:24px } #card { display:grid; padding:24px; border:1px solid; max-width:510px }
        #list > div { border-bottom:1px solid } h3, button, #answer, #open { height:44px } button { width:100% }
        #panel { display:grid; grid-template-rows:1fr; transition:grid-template-rows 200ms cubic-bezier(0.23,1,0.32,1) }
        #clip { min-height:0; overflow:hidden }
      </style>
      <div id="root"><div id="wrap"><div id="card"><div id="list">
        <div><h3>First</h3><div id="panel"><div id="clip"><div id="answer">Answer</div></div></div></div>
        <div>${title("Second")}</div>
        <div id="third">${title("Third")}<div id="open"><div><div><p style="margin:0">Another answer</p></div></div></div></div>
      </div></div></div></div>`);
      await page.addScriptTag({ content: probeScript });
      return page.evaluate(async (scenario) => {
        let advance;
        const watch = window.ouroFeelLayoutStability({
          painted: () => new Promise((resolve) => { advance = resolve; }),
          quietly: (fn) => fn(),
        });
        advance();
        await watch.ready();
        const panel = document.getElementById("panel");
        const root = document.getElementById("root");
        const heading = document.querySelector("#third h3");
        watch.phase("panel-toggle", panel);
        panel.style.gridTemplateRows = "0fr";
        const row = panel.getAnimations()[0];
        row.playbackRate = 0;
        await row.ready;
        const frames = [];
        // Two unchanged samples mid-close look settled to the script-motion detector (#7121).
        for (const time of [0, 33.3, 66.75, 66.75, 66.75, 83.3, 100, 116.7, 133.3, 150, 166.7, 183.3, 200]) {
          row.currentTime = time;
          if (scenario === "held" && time === 83.3) {
            row.currentTime = 66.75;
            document.getElementById("answer").style.height = "88px";
          }
          if (scenario === "padding" && time === 133.3) panel.style.paddingBottom = "2px";
          if (scenario === "during" && time === 100) {
            root.style.width = "880px";
            heading.style.transform = "translateY(-2px)";
          }
          frames.push([panel.getBoundingClientRect().height, root.getBoundingClientRect().height, heading.getBoundingClientRect().y, row.playState]);
          advance();
          await Promise.resolve();
        }
        row.playbackRate = 1;
        row.finish();
        if (scenario === "after") heading.style.transform = "translateY(2px)";
        advance();
        await Promise.resolve();
        return { frames, result: watch.stop() };
      }, scenario);
    };
    const clean = await close("clean");
    assert.deepEqual(clean.frames[4], [5.390625, 282.390625, 144.390625, "running"]);
    assert.deepEqual(clean.frames[9], [0.109375, 277.109375, 139.109375, "running"]);
    const snaps = ({ result }) => result.details.filter((d) => d.measure === "postSettleSnaps");
    assert.equal(clean.result.measures.postSettleSnaps, 0, JSON.stringify(snaps(clean)));
    const during = snaps(await close("during"));
    assert.ok(during.some((d) => d.element.endsWith("#root:0") && d.after.width === 880), JSON.stringify(during));
    assert.ok(during.some((d) => d.element.endsWith("#third:2>h3:0")), JSON.stringify(during));
    for (const scenario of ["held", "padding"]) {
      const resized = snaps(await close(scenario));
      assert.ok(resized.some((d) => d.element.endsWith("#root:0") && d.after.height > d.before.height), `${scenario} ${JSON.stringify(resized)}`);
    }
    const after = snaps(await close("after"));
    assert.ok(after.some((d) => d.element.endsWith("#third:2>h3:0") && d.valuePx === 2), JSON.stringify(after));
  } finally {
    await browser.close();
  }
});

test("post-settle snaps: a box out of view before and after is not compared, and one in view at either end still is", async () => {
  // The spacer's place in the feed, which clips it, and what each case changes there or on the visible row beside it.
  const above = { top: "-800px", height: "400px" };
  const cases = [
    ["a spacer resized above the screen", above, { spacer: { height: "240px" } }, null],
    ["a border drawn above the screen", above, { spacer: { borderTop: "2px solid" } }, null],
    ["a spacer resized where the feed clips it", { top: "-100px", height: "80px" }, { spacer: { height: "40px" } }, null],
    ["a visible row that moves with it", above, { spacer: { height: "240px" }, row: { top: "110px" } }, ["row", "box"]],
    ["a visible row that moves in a feed that clips sideways only", above, { row: { top: "110px" } }, ["row", "box"], { overflow: "clip visible" }],
    ["a border drawn on a visible row", above, { row: { borderTop: "2px solid" } }, ["row", "border"]],
    ["a partly clipped spacer resized", { top: "-400px", height: "410px" }, { spacer: { height: "430px" } }, ["spacer", "box"]],
    ["a spacer that leaves", { top: "-390px", height: "400px" }, { spacer: { top: "-800px" } }, ["spacer", "box"]],
    ["a spacer that enters", above, { spacer: { top: "-390px" } }, ["spacer", "box"]],
  ];
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
      const run = async (start, change, moment, { alone = false, feed = {} } = {}) => {
        await page.setContent(`<style>
          body { margin:0 } #feed { position:absolute; top:200px; left:0; width:400px; height:300px; overflow:hidden }
          #feed > div { position:absolute; left:0; width:300px; box-sizing:border-box } #mover { top:20px; height:40px } #row { top:100px; height:40px }
        </style><div id="feed"><div id="spacer"></div><div id="mover">Loading</div>${alone ? "" : '<div id="row">Hello</div>'}</div>`);
        await page.addScriptTag({ content: probeScript });
        return page.evaluate(async ({ start, change, moment, alone, feed }) => {
          const apply = (styles) => {
            for (const [id, style] of Object.entries(styles)) Object.assign(document.getElementById(id).style, style);
          };
          apply({ feed, spacer: start, ...(alone ? { mover: { top: "-300px" } } : {}) });
          let advance;
          const watch = window.ouroFeelLayoutStability({
            painted: () => new Promise((resolve) => { advance = resolve; }),
            quietly: (fn) => fn(),
          });
          const sample = async () => {
            advance();
            await Promise.resolve();
            await Promise.resolve();
          };
          advance();
          await watch.ready();
          const fade = document.getElementById("mover").animate({ opacity: [0.5, 1] }, 200);
          fade.playbackRate = 0;
          await fade.ready;
          for (let i = 0; i < 3; i++) await sample();
          fade.playbackRate = 1;
          fade.finish();
          if (moment === "as it settles") apply(change);
          await sample();
          if (moment === "just after") apply(change);
          await sample();
          return watch.stop();
        }, { start, change, moment, alone, feed });
      };
      for (const moment of ["as it settles", "just after"]) {
        for (const [name, start, change, expected, feed] of cases) {
          const result = await run(start, change, moment, { feed });
          const found = result.details.filter((d) => d.measure === "postSettleSnaps");
          const label = `${engine.name()} ${name}, ${moment}: ${JSON.stringify(found)}`;
          assert.equal(result.unmeasured?.postSettleSnaps, undefined, label);
          if (!expected) {
            assert.equal(result.measures.postSettleSnaps, 0, label);
            continue;
          }
          const [id, kind] = expected;
          assert.ok(found.length > 0 && found.every((d) => d.element.includes(`#${id}:`)), label);
          assert.ok(found.some((d) => d.measurement === `post-settle-${kind}-snap`), label);
        }
        // With nothing in view to compare, it says so instead of reporting a zero.
        const alone = await run(above, { spacer: { height: "240px" } }, moment, { alone: true });
        assert.equal(alone.measures.postSettleSnaps, undefined, `${engine.name()} ${moment}`);
        assert.match(alone.unmeasured.postSettleSnaps, /in view/, `${engine.name()} ${moment}`);
      }
    } finally {
      await browser.close();
    }
  }
});

test("post-settle snaps: a declared collapse carries its ancestors' height, not a sibling, a width change or a jump on release", async () => {
  const html = `<style>
    @property --fade { syntax: "<number>"; inherits: false; initial-value: 1; }
    @keyframes dim { from { --fade:1 } to { --fade:0.8 } }
    @property --ouro-composer-inset { syntax: "<length>"; inherits: false; initial-value: 0px; }
    @keyframes ouro-composer-conceal { from { --ouro-composer-inset:0px } to { --ouro-composer-inset:200px } }
    body { margin:0 } #wrap { padding:24px } #inner { padding-block:17px }
    #panel { display:flex; flex-direction:column; padding-bottom:24px }
    #box { height:239px; opacity:var(--fade) } #sibling { position:absolute; top:0; left:0 }
  </style>
  <div id="root"><div id="wrap"><div id="inner"><div id="panel"><div id="box">Message</div></div></div><div id="sibling">Beside</div></div></div>`;
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
      const collapse = async (scenario) => {
        await page.setContent(html);
        await page.addScriptTag({ content: probeScript });
        return page.evaluate(async (scenario) => {
          let advance;
          const watch = window.ouroFeelLayoutStability({
            painted: () => new Promise((resolve) => { advance = resolve; }),
            quietly: (fn) => fn(),
          });
          advance();
          await watch.ready();
          watch.phase("panel-toggle");
          const box = document.getElementById("box");
          box.setAttribute("data-ouro-moving", "shrink");
          const stretch = scenario === "stretch" || scenario === "custom fade";
          const fadeOnly = scenario === "fade" || stretch;
          if (stretch) box.style.height = "100%";
          if (scenario === "custom fade") box.style.animation = "dim 200ms linear both";
          if (scenario === "custom collapse") {
            box.style.marginTop = "calc(0px - var(--ouro-composer-inset))";
            box.style.animation = "ouro-composer-conceal 200ms linear both";
          }
          const move = box.style.animation
            ? box.getAnimations()[0]
            : box.animate(fadeOnly ? [{ opacity: 1 }, { opacity: 0.8 }] : [{ marginTop: "0px" }, { marginTop: "-200px" }], { duration: 200, fill: "both" });
          move.playbackRate = 0;
          await move.ready;
          // Two subpixel steps look settled while the last 1.046875px of the collapse is still to come (#6966).
          for (const inset of [110, 135, 147.25, 147.625, 147.953125, 148.375, 148.75, 149]) {
            move.currentTime = inset;
            if (scenario === "fade") box.parentElement.style.paddingTop = `${200 - inset}px`;
            if (stretch) box.parentElement.style.height = `${239 - inset}px`;
            if (scenario === "jump" && inset === 149) {
              document.getElementById("sibling").style.left = "2px";
              document.getElementById("inner").style.width = "640px";
            }
            advance();
            await Promise.resolve();
          }
          if (!fadeOnly) box.style.marginTop = "-149px";
          move.cancel();
          box.removeAttribute("data-ouro-moving");
          if (scenario === "jump") document.getElementById("wrap").style.paddingBottom = "26px";
          advance();
          await Promise.resolve();
          return watch.stop();
        }, scenario);
      };
      for (const scenario of ["clean", "custom collapse"]) {
        const clean = await collapse(scenario);
        assert.equal(clean.measures.postSettleSnaps, 0, `${engine.name()} ${scenario} ${JSON.stringify(clean.details.filter((d) => d.measure === "postSettleSnaps"))}`);
      }
      const jumped = await collapse("jump");
      const snaps = jumped.details.filter((d) => d.measure === "postSettleSnaps");
      const reason = `${engine.name()} ${JSON.stringify(snaps)}`;
      assert.ok(snaps.some((d) => /#sibling:\d+$/.test(d.element) && d.after.x - d.before.x === 2), reason);
      assert.ok(snaps.some((d) => d.element.endsWith("#inner:0") && d.after.width === 640), reason);
      assert.ok(snaps.some((d) => d.element.endsWith("#root:0") && d.before.height === 196 && d.after.height === 198), reason);
      // A fading child can move or stretch with its parent without causing the resize.
      for (const scenario of ["fade", "stretch", "custom fade"]) {
        const unrelated = await collapse(scenario);
        assert.ok(unrelated.details.some((d) => d.measure === "postSettleSnaps" && d.element.endsWith("#root:0")), `${engine.name()} ${scenario}`);
      }
    } finally {
      await browser.close();
    }
  }
});

test("post-settle snaps: a bounding-box jump or painted border snap within 150ms after a transition finishes or stabilizes is a finding, and a clean settle, a border handoff or a new click is not, in Chromium and WebKit", async () => {
  const baseHtml = (extraCss = "", extraBody = "") => `<style>
    body { margin:0 }
    #wrap { padding:20px }
    #box { width:260px; height:48px; box-sizing:border-box; border:1px solid #a1a1aa; background:#fff; transition:height 120ms linear; ${extraCss} }
    #sib { width:260px; height:24px; background:#f4f4f5 }
  </style>
  <div id="wrap"><div id="box">Box</div><div id="sib">Sibling</div>${extraBody}</div>`;
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await browser.newPage({ viewport: { width: 600, height: 400 } });
      for (const [label, html, script, expected, measurement, targetRe] of [
        [
          "teardown 2px box jump after CSS transition finishes",
          baseHtml(),
          `const box = document.getElementById("box");
           box.style.height = "120px";
           await frames(1);
           await Promise.all(box.getAnimations().map((a) => a.finished));
           await frames(2);
           box.style.transition = "none";
           box.style.height = "122px";
           await frames(2);`,
          true,
          "post-settle-box-snap",
          /#box:/,
        ],
        [
          "teardown 2px sibling jump after CSS transition finishes",
          baseHtml(),
          `const box = document.getElementById("box");
           const sib = document.getElementById("sib");
           box.style.height = "120px";
           await frames(1);
           await Promise.all(box.getAnimations().map((a) => a.finished));
           await frames(2);
           sib.style.marginTop = "2px";
           await frames(2);`,
          true,
          "post-settle-box-snap",
          /#sib:/,
        ],
        [
          "border-thickness snap on teardown after CSS transition finishes",
          baseHtml(),
          `const box = document.getElementById("box");
           box.style.height = "120px";
           await frames(1);
           await Promise.all(box.getAnimations().map((a) => a.finished));
           await frames(2);
           box.style.borderWidth = "2px";
           await frames(2);`,
          true,
          "post-settle-border-snap",
          /#box:/,
        ],
        [
          "post-settle 2px jump after JS rAF transition stabilizes for 2 frames",
          baseHtml("transition:none"),
          `const box = document.getElementById("box");
           for (const h of [64, 82, 100, 120]) { box.style.height = h + "px"; await frames(1); }
           await frames(3);
           box.style.height = "122px";
           await frames(2);`,
          true,
          "post-settle-box-snap",
          /#box:/,
        ],
        [
          "box that holds its starting scale until a stepped transform transition ends is in transition, not a snap",
          baseHtml("transition:transform 120ms steps(1,end);transform:scale(.96)"),
          `const box = document.getElementById("box");
           box.setAttribute("data-starting-style", "");
           await frames(2);
           box.removeAttribute("data-starting-style");
           box.style.transform = "none";
           await frames(1);
           await Promise.all(box.getAnimations().map((a) => a.finished));
           await frames(12);`,
          false,
          null,
          null,
        ],
        [
          "a 12px box jump when an opacity-only fade ends is still a snap",
          baseHtml("transition:opacity 120ms linear;opacity:.5"),
          `const box = document.getElementById("box");
           box.style.opacity = "1";
           await frames(1);
           await Promise.all(box.getAnimations().map((a) => a.finished));
           box.style.width = "272px";
           await frames(3);`,
          true,
          "post-settle-box-snap",
          /#box:/,
        ],
        [
          "clean CSS transition stays still for >150ms after settle",
          baseHtml(),
          `const box = document.getElementById("box");
           box.style.height = "120px";
           await frames(1);
           await Promise.all(box.getAnimations().map((a) => a.finished));
           await frames(12);`,
          false,
          null,
          null,
        ],
        [
          "clean border-color fade in with a constant border width",
          baseHtml("border-color:transparent;transition:height 120ms linear, border-color 100ms linear"),
          `const box = document.getElementById("box");
           box.style.height = "120px";
           await frames(1);
           await Promise.all(box.getAnimations().map((a) => a.finished));
           await frames(2);
           box.style.borderColor = "#a1a1aa";
           await frames(8);`,
          false,
          null,
          null,
        ],
        [
          "abrupt border-color pop-in with no border-color transition is a snap",
          baseHtml("border-color:transparent"),
          `const box = document.getElementById("box");
           box.style.height = "120px";
           await frames(1);
           await Promise.all(box.getAnimations().map((a) => a.finished));
           await frames(2);
           box.style.borderColor = "#a1a1aa";
           await frames(8);`,
          true,
          "post-settle-border-snap",
          /#box:/,
        ],
        [
          "border-width jump is a snap even while the border colour transitions",
          baseHtml("border-color:#a1a1aa;transition:height 120ms linear, border-color 100ms linear"),
          `const box = document.getElementById("box");
           box.style.height = "120px";
           await frames(1);
           await Promise.all(box.getAnimations().map((a) => a.finished));
           await frames(2);
           box.style.borderWidth = "2px"; box.style.borderColor = "#52525b";
           await frames(8);`,
          true,
          "post-settle-border-snap",
          /#box:/,
        ],
        [
          "border handoff from a ring that matched the frame's box before it shrank in the same frame is clean",
          `<style>body { margin:0 } #wrap { position:relative; margin:20px; width:260px }
           #box { width:260px; height:48px; box-sizing:border-box; border:1px solid transparent; transition:height 120ms linear }
           #ring { position:absolute; top:0; left:0; width:260px; height:120px; box-sizing:border-box; border:1px solid #a1a1aa; pointer-events:none }</style>
           <div id="wrap"><div id="box">Box</div><div id="ring"></div></div>`,
          `const box = document.getElementById("box");
           const ring = document.getElementById("ring");
           box.style.height = "120px";
           await frames(1);
           await Promise.all(box.getAnimations().map((a) => a.finished));
           await frames(2);
           box.style.transition = "none";
           box.style.height = "119.2px";
           box.style.borderColor = "#a1a1aa";
           ring.style.display = "none";
           await frames(6);`,
          false,
          null,
          null,
        ],
        [
          "border handoff from a ring that matched neither the frame's box before nor after is a snap",
          `<style>body { margin:0 } #wrap { position:relative; margin:20px; width:260px }
           #box { width:260px; height:48px; box-sizing:border-box; border:1px solid transparent; transition:height 120ms linear }
           #ring { position:absolute; top:0; left:0; width:260px; height:200px; box-sizing:border-box; border:1px solid #a1a1aa; pointer-events:none }</style>
           <div id="wrap"><div id="box">Box</div><div id="ring"></div></div>`,
          `const box = document.getElementById("box");
           const ring = document.getElementById("ring");
           box.style.height = "120px";
           await frames(1);
           await Promise.all(box.getAnimations().map((a) => a.finished));
           await frames(2);
           box.style.transition = "none";
           box.style.height = "119.2px";
           box.style.borderColor = "#a1a1aa";
           ring.style.display = "none";
           await frames(6);`,
          true,
          "post-settle-border-snap",
          /#box:/,
        ],
        [
          "clean border handoff from ring layer to frame on teardown",
          `<style>body { margin:0 } #wrap { position:relative; margin:20px; width:260px }
           #box { width:260px; height:48px; box-sizing:border-box; border:1px solid transparent; transition:height 120ms linear }
           #ring { position:absolute; inset:0; box-sizing:border-box; border:1px solid #a1a1aa; pointer-events:none }</style>
           <div id="wrap"><div id="box">Box</div><div id="ring"></div></div>`,
          `const box = document.getElementById("box");
           const ring = document.getElementById("ring");
           box.style.height = "120px";
           await frames(1);
           await Promise.all(box.getAnimations().map((a) => a.finished));
           await frames(2);
           box.style.borderColor = "#a1a1aa";
           ring.style.display = "none";
           await frames(6);`,
          false,
          null,
          null,
        ],
        [
          "a box that announces its own move with data-ouro-moving is not snapping after settle",
          baseHtml(),
          `const box = document.getElementById("box");
           box.style.height = "120px";
           await frames(1);
           await Promise.all(box.getAnimations().map((a) => a.finished));
           await frames(2);
           box.setAttribute("data-ouro-moving", "shrink");
           box.style.transition = "none";
           box.style.height = "100px";
           await frames(1);
           box.removeAttribute("data-ouro-moving");
           await frames(3);`,
          false,
          null,
          null,
        ],
        [
          "a box that jumps after its data-ouro-moving clears is still a post-settle snap",
          baseHtml(),
          `const box = document.getElementById("box");
           box.style.height = "120px";
           await frames(1);
           await Promise.all(box.getAnimations().map((a) => a.finished));
           await frames(2);
           box.setAttribute("data-ouro-moving", "shrink");
           box.style.transition = "none";
           box.style.height = "100px";
           await frames(1);
           box.removeAttribute("data-ouro-moving");
           box.style.height = "112px";
           await frames(2);`,
          true,
          "post-settle-box-snap",
          /#box:/,
        ],
        [
          "a transition the sampler never saw run, because the page stalled past it, is not a post-settle snap",
          baseHtml("transition:height 120ms linear 250ms"),
          `const box = document.getElementById("box");
           await frames(2);
           box.style.height = "120px";
           await frames(4);
           const until = performance.now() + 600;
           while (performance.now() < until);
           await frames(4);`,
          false,
          null,
          null,
        ],
        [
          "a 12px box jump when an opacity-only fade ends is still a snap when the page stalled past the fade",
          baseHtml("transition:opacity 120ms linear;opacity:.5"),
          `const box = document.getElementById("box");
           box.style.opacity = "1";
           await frames(1);
           const until = performance.now() + 300;
           while (performance.now() < until);
           await Promise.all(box.getAnimations().map((a) => a.finished));
           box.style.width = "272px";
           await frames(3);`,
          true,
          "post-settle-box-snap",
          /#box:/,
        ],
        [
          "a 12px box jump when an opacity-only keyframe animation ends is still a snap when the page stalled past it",
          `<style>@keyframes test-fade { from { opacity:.5 } to { opacity:1 } }</style>${baseHtml("transition:none")}`,
          `const box = document.getElementById("box");
           box.style.animation = "test-fade 120ms linear";
           await frames(1);
           const until = performance.now() + 300;
           while (performance.now() < until);
           await Promise.all(box.getAnimations().map((a) => a.finished));
           box.style.width = "272px";
           await frames(3);`,
          true,
          "post-settle-box-snap",
          /#box:/,
        ],
        [
          "a size transition that starts and ends between two samples is not a post-settle snap when a fade ends in the same stall",
          baseHtml("transition:opacity 120ms linear, height 120ms linear;opacity:.5"),
          `const box = document.getElementById("box");
           box.style.opacity = "1";
           await frames(1);
           const until = performance.now() + 300;
           while (performance.now() < until);
           box.style.height = "120px";
           const size = box.getAnimations().find((a) => a.transitionProperty === "height");
           size.finish();
           await frames(4);`,
          false,
          null,
          null,
        ],
        [
          "a size transition the page stalled past is not a post-settle snap when a fade ran beside it",
          baseHtml("transition:opacity 370ms linear, height 120ms linear 250ms;opacity:.5"),
          `const box = document.getElementById("box");
           await frames(2);
           box.style.opacity = "1";
           box.style.height = "120px";
           await frames(4);
           const until = performance.now() + 600;
           while (performance.now() < until);
           await frames(4);`,
          false,
          null,
          null,
        ],
        [
          "new discrete user click after settle is not a post-settle snap",
          baseHtml(),
          `const box = document.getElementById("box");
           box.style.height = "120px";
           await frames(1);
           await Promise.all(box.getAnimations().map((a) => a.finished));
           await frames(2);
           document.body.dispatchEvent(new MouseEvent("click", { bubbles: true }));
           box.style.transition = "none";
           box.style.height = "140px";
           await frames(2);`,
          false,
          null,
          null,
        ],
        [
          "registered custom-property collapse animation paused before play or flat mid-curve is not a post-settle snap on its frame or sibling",
          `<style>
           @property --test-inset { syntax: "<length>"; inherits: false; initial-value: 0px; }
           @keyframes test-conceal {
             0% { --test-inset: 0px; }
             25% { --test-inset: 138px; }
             55% { --test-inset: 138px; }
             100% { --test-inset: 149px; }
           }
           body { margin:0 }
           #wrap { padding:20px; display:flex; flex-direction:column; gap:8px }
           #box { width:260px; height:239px; box-sizing:border-box; border:1px solid #a1a1aa; background:#fff; margin-block-start:calc(0px - var(--test-inset)); clip-path:inset(var(--test-inset) 0 0 0) }
           #sib { width:260px; height:16px; background:#f4f4f5 }
           </style>
           <div id="wrap"><div id="box">Box</div><div id="sib">Sibling</div></div>`,
          `const box = document.getElementById("box");
           box.style.animation = "test-conceal 320ms linear both";
           box.style.animationPlayState = "paused";
           await frames(2);
           box.style.animationPlayState = "";
           await Promise.all(box.getAnimations().map((a) => a.finished));
           await frames(1);
           box.style.animation = "none";
           box.style.marginBlockStart = "0px";
           box.style.clipPath = "none";
           box.style.height = "90px";
           await frames(8);`,
          false,
          null,
          null,
        ],
        [
          "teardown 4px box jump after registered custom-property collapse animation finishes is still a snap",
          `<style>
           @property --test-inset { syntax: "<length>"; inherits: false; initial-value: 0px; }
           @keyframes test-conceal { from { --test-inset: 0px; } to { --test-inset: 149px; } }
           body { margin:0 }
           #wrap { padding:20px; display:flex; flex-direction:column; gap:8px }
           #box { width:260px; height:239px; box-sizing:border-box; border:1px solid #a1a1aa; background:#fff; margin-block-start:calc(0px - var(--test-inset)); clip-path:inset(var(--test-inset) 0 0 0) }
           #sib { width:260px; height:16px; background:#f4f4f5 }
           </style>
           <div id="wrap"><div id="box">Box</div><div id="sib">Sibling</div></div>`,
          `const box = document.getElementById("box");
           box.style.animation = "test-conceal 160ms linear both";
           await frames(1);
           await Promise.all(box.getAnimations().map((a) => a.finished));
           await frames(1);
           box.style.animation = "none";
           box.style.marginBlockStart = "0px";
           box.style.clipPath = "none";
           box.style.height = "94px";
           await frames(4);`,
          true,
          "post-settle-box-snap",
          /#box:/,
        ],
      ]) {
        const result = await watchScript(page, html, script);
        const name = `${engine.name()} ${label}`;
        const found = result.details.filter((d) => d.measure === "postSettleSnaps");
        assert.equal(result.unmeasured?.postSettleSnaps, undefined, name);
        if (expected) {
          assert.ok(result.measures.postSettleSnaps >= 1, `${name} ${JSON.stringify(result)}`);
          assert.ok(found.some((d) => targetRe.test(d.element) && d.measurement === measurement && d.valuePx >= (measurement === "post-settle-border-snap" ? 0.5 : 1) && d.before && d.after), `${name} ${JSON.stringify(found)}`);
        } else {
          assert.equal(result.measures.postSettleSnaps, 0, `${name} ${JSON.stringify(found)}`);
        }
      }
      // Static page with no transitions reports unmeasured.
      const quiet = await watchScript(page, baseHtml("transition:none"), `await frames(2);`);
      assert.equal(quiet.measures.postSettleSnaps, undefined, engine.name());
      assert.match(quiet.unmeasured.postSettleSnaps, /finished a transition/, engine.name());
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

test("unframed scroll clips: mid-glyph text sliced at a scrollport edge against same-background chrome with no boundary is a finding, and a border, luminance delta, inset shadow, fade or clean line fit is not, in Chromium and WebKit", async () => {
  const lines = Array.from({ length: 10 }, (_, i) => `Line ${i + 1} of scrolling content`).join("<br>");
  const pageHtml = ({ bodyBg = "#ffffff", headerCss = "", scrollerCss = "", scrollerBg = "#ffffff", height = 60, extraInside = "" }) => `<style>
    body { margin:0; background:${bodyBg}; color:#18181b; font:14px/24px sans-serif }
    #header { height:36px; background:${bodyBg}; ${headerCss} }
    #scroller { width:260px; height:${height}px; overflow-y:auto; background:${scrollerBg}; ${scrollerCss} }
    #footer { height:36px; background:${bodyBg} }
  </style>
  <div id="header">Header</div><div id="scroller">${extraInside}<div>${lines}</div></div><div id="footer">Footer</div>`;
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await browser.newPage({ viewport: { width: 600, height: 400 } });
      for (const [label, html, script, expected, measurement] of [
        [
          "unframed bottom clip slices glyphs against same-background chrome",
          pageHtml({ height: 60 }),
          `await frames(2);`,
          true,
          "unframed-bottom-scroll-clip",
        ],
        [
          "unframed top clip slices scrolled glyphs against same-background header",
          pageHtml({ height: 72 }),
          `document.getElementById("scroller").scrollTop = 10; await frames(2);`,
          true,
          "unframed-top-scroll-clip",
        ],
        [
          "framed by a visible border on the scroller",
          pageHtml({ height: 60, scrollerCss: "border-top:1px solid #d4d4d8; border-bottom:1px solid #d4d4d8" }),
          `document.getElementById("scroller").scrollTop = 10; await frames(2);`,
          false,
          null,
        ],
        [
          "framed by an adjacent header bottom border",
          pageHtml({ height: 72, headerCss: "border-bottom:1px solid #d4d4d8", scrollerCss: "border-bottom:1px solid #d4d4d8" }),
          `document.getElementById("scroller").scrollTop = 10; await frames(2);`,
          false,
          null,
        ],
        [
          "framed by a distinct light-mode background luminance delta",
          pageHtml({ bodyBg: "#ffffff", scrollerBg: "#f4f4f5", height: 60 }),
          `document.getElementById("scroller").scrollTop = 10; await frames(2);`,
          false,
          null,
        ],
        [
          "framed by a distinct dark-mode background luminance delta",
          pageHtml({ bodyBg: "#09090b", scrollerBg: "#18181b", height: 60, scrollerCss: "color:#fafafa" }),
          `document.getElementById("scroller").scrollTop = 10; await frames(2);`,
          false,
          null,
        ],
        [
          "framed by an inset divider shadow",
          pageHtml({ height: 60, scrollerCss: "box-shadow: inset 0 1px 0 #d4d4d8, inset 0 -1px 0 #d4d4d8" }),
          `document.getElementById("scroller").scrollTop = 10; await frames(2);`,
          false,
          null,
        ],
        [
          "framed by an intentional gradient mask fade",
          pageHtml({ height: 60, scrollerCss: "mask-image: linear-gradient(to bottom, transparent, #000 12px, #000 calc(100% - 12px), transparent); -webkit-mask-image: linear-gradient(to bottom, transparent, #000 12px, #000 calc(100% - 12px), transparent)" }),
          `document.getElementById("scroller").scrollTop = 10; await frames(2);`,
          false,
          null,
        ],
        [
          "overflowing scroller whose lines align cleanly with no mid-glyph slice",
          pageHtml({ height: 72 }),
          `await frames(2);`,
          false,
          null,
        ],
      ]) {
        const result = await watchScript(page, html, script);
        const name = `${engine.name()} ${label}`;
        const found = result.details.filter((d) => d.measure === "unframedScrollClips");
        assert.equal(result.unmeasured?.unframedScrollClips, undefined, name);
        assert.equal(result.measures.unframedScrollClips, expected ? 1 : 0, `${name} ${JSON.stringify(found)}`);
        if (expected) {
          assert.equal(found.length, 1, name);
          assert.match(found[0].element, /#scroller:/, name);
          assert.equal(found[0].measurement, measurement, name);
          assert.ok(found[0].valuePx > 0.5 && found[0].before && found[0].after, name);
        }
      }
      // Non-overflowing page reports unmeasured.
      const shortPage = await watchScript(page, `<p>No overflowing scroll viewport here</p>`, `await frames(2);`);
      assert.equal(shortPage.measures.unframedScrollClips, undefined, engine.name());
      assert.match(shortPage.unmeasured.unframedScrollClips, /overflowing vertical scroll viewport/, engine.name());
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

test("toggle relabels: a pressed toggle that changes width only because its own words changed is the panel answering, and a width change with the same words, an unrelated element changing width or a sibling pushed sideways is a finding, in Chromium and WebKit", async () => {
  const page = (label, extra = "") => `<style>body { margin:0; font:14px/20px sans-serif } #panel { height:20px; overflow:hidden } #panel.open { height:80px }
    #toggle { display:block; padding:0; border:0; background:none; font:inherit; height:20px; ${label} } #row { display:flex } #aside { width:40px; height:20px; background:#ccc } ${extra}</style>
    <div id="panel">Panel</div><div id="row"><button id="toggle" aria-controls="panel"><span id="word">Show more</span></button></div><div id="aside">Aside</div><div id="beside" style="display:none">Beside</div>`;
  const press = (change) => `document.getElementById("panel").classList.add("open"); ${change} await frames(4);`;
  const phase = 'watch.phase("panel-toggle", document.getElementById("panel"));';
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage({ viewport: { width: 600, height: 400 } });
      const count = (result) => result.details.filter((d) => d.measure === "panelToggleGeometryJumps").length;
      const name = (label) => `${engine.name()} ${label}`;
      const relabelled = await watchScript(tab, page(""), `${phase} ${press('document.getElementById("word").textContent = "Show less";')}`);
      assert.equal(count(relabelled), 0, name(`the relabelled toggle ${JSON.stringify(relabelled.details)}`));
      const same = await watchScript(tab, page(""), `${phase} ${press('document.getElementById("toggle").style.width = "150px";')}`);
      assert.ok(count(same) > 0, name("a width change with the same words"));
      const other = await watchScript(tab, page(""), `${phase} ${press('document.getElementById("aside").style.width = "90px"; document.getElementById("aside").textContent = "Aside, wider";')}`);
      assert.ok(count(other) > 0, name("an unrelated element changing width, even with new words"));
      const pushed = await watchScript(tab, page(""), `${phase} ${press('document.getElementById("word").textContent = "Show less, and more"; document.getElementById("toggle").style.marginLeft = "12px";')}`);
      assert.ok(count(pushed) > 0, name("a toggle whose start edge shifts"));
      const beside = await watchScript(tab, page(""), `document.getElementById("row").insertAdjacentHTML("beforeend", '<span id="next">Next</span>'); await frames(2); ${phase} ${press('document.getElementById("word").textContent = "Show less";')}`);
      assert.ok(beside.details.some((d) => d.measure === "panelToggleGeometryJumps" && /span#next/.test(d.element)), name("a sibling beside the relabelled toggle shifts sideways"));
      await tab.close();
    } finally {
      await browser.close();
    }
  }
});

test("split composer: its own resize edge sets the height of the box and its text, while its width changing or its text sliding sideways is a finding, in Chromium and WebKit", async () => {
  const page = `<style>body { margin:0 } .box { width:200px; height:60px }</style>
    <div data-ouro="composer" id="composer" class="box" style="background:#eee"><div id="text" data-ouro-part="editor" style="width:180px;height:40px;background:#ccc"></div><div data-ouro-part="resize-edge"></div></div>
`;
  const split = 'watch.phase("split", document.getElementById("composer"));';
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage({ viewport: { width: 600, height: 400 } });
      const name = (label) => `${engine.name()} ${label}`;
      const grown = await watchScript(tab, page, `${split} document.getElementById("composer").style.height = "100px"; document.getElementById("text").style.height = "80px"; await frames(4);`);
      assert.equal(grown.details.filter((d) => d.measure.startsWith("split")).length, 0, name(JSON.stringify(grown.details)));
      const slid = await watchScript(tab, page, `${split} document.getElementById("composer").style.width = "260px"; document.getElementById("text").style.width = "240px"; await frames(4);`);
      assert.ok(slid.details.some((d) => d.measure === "splitContentMotion"), name(JSON.stringify(slid.details)));
      const slide = await watchScript(tab, page, `${split} document.getElementById("composer").style.height = "100px"; document.getElementById("text").style.marginLeft = "30px"; await frames(4);`);
      assert.ok(slide.details.some((d) => d.measure === "splitContentMotion"), name("the text sliding sideways"));
      await tab.close();
    } finally {
      await browser.close();
    }
  }
});

test("split panels: the panels either side of a separator trade length along its axis as intended, while another panel, a cross-axis change or a container that moves without a scroll are findings, in Chromium and WebKit", async () => {
  const page = `<style>body { margin:0 } .group { display:flex; width:300px; height:40px } .panel { height:40px; flex:none }</style>
    <div id="scroller" style="height:100px;overflow:auto"><div style="height:60px"></div>
      <div class="group" data-ouro="resizable" id="group"><div class="panel" data-ouro="resizable-panel" id="a" style="width:100px"></div><div role="separator" style="width:4px"></div><div class="panel" data-ouro="resizable-panel" id="b" style="width:196px"></div></div>
      <div style="height:300px"></div></div>
    <div class="group" data-ouro="resizable" id="other"><div class="panel" data-ouro="resizable-panel" id="c" style="width:100px"></div></div>`;
  const split = 'watch.phase("split", document.getElementById("a"));';
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage({ viewport: { width: 600, height: 400 } });
      const found = (result, measure, id) => result.details.some((d) => d.measure === measure && d.element.includes(`#${id}`));
      const name = (label) => `${engine.name()} ${label}`;
      const traded = await watchScript(tab, page, `${split} document.getElementById("a").style.width = "150px"; document.getElementById("b").style.width = "146px"; await frames(4);`);
      assert.equal(traded.details.filter((d) => d.measure === "splitContentMotion").length, 0, name(JSON.stringify(traded.details)));
      const another = await watchScript(tab, page, `${split} document.getElementById("a").style.width = "150px"; document.getElementById("c").style.width = "150px"; await frames(4);`);
      assert.ok(found(another, "splitContentMotion", "c"), name("a panel of another group moving"));
      const across = await watchScript(tab, page, `${split} document.getElementById("a").style.width = "150px"; document.getElementById("b").style.height = "30px"; await frames(4);`);
      assert.ok(found(across, "splitContentMotion", "b"), name("a panel changing across the split's axis"));
      const alone = await watchScript(tab, page, `${split} document.getElementById("b").style.height = "30px"; await frames(4);`);
      assert.ok(found(alone, "splitContentMotion", "b"), name("a panel changing only across the split's axis"));
      const moved = await watchScript(tab, page, `${split} document.getElementById("group").style.marginTop = "20px"; await frames(4);`);
      assert.ok(found(moved, "splitContainerMotion", "group"), name("a container that moves with no scroll"));
      const scrolled = await watchScript(tab, page, `${split} document.getElementById("scroller").scrollTop = 20; await frames(4);`);
      assert.equal(scrolled.details.filter((d) => d.measure.startsWith("split")).length, 0, name(JSON.stringify(scrolled.details)));
      await tab.close();
    } finally {
      await browser.close();
    }
  }
});

test("painted() waits for a frame started after it was called, never resolving on a stale afterPaint message", async () => {
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
      await page.setContent("<p>ready</p>");
      await page.addScriptTag({ content: feelProbeScript(root) });
      const rafs = await page.evaluate(async () => {
        const first = window.ouroFeel.painted();
        let rafsAfterSecondCall = 0;
        await new Promise((done) => {
          requestAnimationFrame(() => {
            // The probe's rAF callback just posted its afterPaint message; a new painted()
            // call now (like a next story's boot) must wait for the following frame.
            const second = window.ouroFeel.painted();
            requestAnimationFrame(() => {
              rafsAfterSecondCall += 1;
            });
            second.then(done);
          });
        });
        await first;
        return rafsAfterSecondCall;
      });
      assert.ok(rafs >= 1, `${engine.name()}: painted() resolved after ${rafs} rAFs instead of waiting for the next frame`);
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

test("control overlaps under a running transform: a pair whose boxes keep moving between back-to-back reads is not judged, and the same pair at a steady offset is a finding, in Chromium and WebKit", async () => {
  const html = `<style>body { margin:0; font:14px/20px sans-serif } button { height:32px; width:80px; border:1px solid #d4d4d8; background:#fff } @keyframes slide { from { transform:translateX(0) } to { transform:translateX(40px) } } #wrap { display:flex; animation:slide 3s linear 1 forwards }</style><div id="wrap"><button id="a">One</button><button id="b" style="margin-inline-start:-20px">Two</button></div>`;
  const drift = `<script>const a = document.getElementById("a"); const read = a.getBoundingClientRect.bind(a); let n = 0; a.getBoundingClientRect = () => { const r = read(); n += 1; return new DOMRect(r.x + n * 3, r.y, r.width, r.height); };</script>`;
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await browser.newPage({ viewport: { width: 600, height: 400 } });
      const steady = await watchScript(page, html, "await frames(4);");
      assert.ok(steady.measures.controlOverlaps > 0, `${engine.name()} steady ${JSON.stringify([steady.measures, steady.unmeasured, steady.details])}`);
      const moving = await watchScript(page, `${html}${drift}`, "await frames(4);");
      assert.equal(moving.measures.controlOverlaps ?? 0, 0, `${engine.name()} ${JSON.stringify(moving.details.filter((d) => d.measure === "controlOverlaps"))}`);
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

test("overlaps under a running scale transform: moving a sampled box to its re-read rect scales width and height too, so separated siblings are not a finding while overlapping ones still are (#6252, #6245)", async () => {
  // Mirrors WebKit's Lightbox/Popover scale transition: during snapshot(), #a is read at scale 1.0 (wider)
  // while #b and together()'s back-to-back re-reads are at scale 0.92, where both are separated by a gap.
  const controlHtml = (extra = "") =>
    `<style>body { margin:0; font:14px/20px sans-serif } button { height:32px; border:1px solid #d4d4d8; background:#fff; flex:none } @keyframes grow { from { transform:scale(0.92) } to { transform:scale(0.92) } } #wrap { display:flex; gap:8px; transform-origin:0 0; animation:grow 3s linear 1 forwards }</style><div id="wrap"><button id="a" style="width:124px">Original</button><button id="b" style="width:32px;${extra}">Z</button></div>`;
  const textHtml =
    `<style>body { margin:0; font:14px/20px sans-serif } span { display:inline-block; width:124px; line-height:32px; flex:none } button { height:32px; width:32px; border:1px solid #d4d4d8; background:#fff; flex:none } @keyframes grow { from { transform:scale(0.92) } to { transform:scale(0.92) } } #wrap { display:flex; gap:8px; transform-origin:0 0; animation:grow 3s linear 1 forwards }</style><div id="wrap"><span id="a">Original label</span><button id="b">Z</button></div>`;
  // First snapshot read of #a (and any Range inside #a) returns scale 1.0; subsequent reads return the real 0.92 rect.
  const staleFirstScale = `<script>
    const a = document.getElementById("a");
    const readA = a.getBoundingClientRect.bind(a);
    let callsA = 0;
    const unscale = (r) => new DOMRect(r.x, r.y, r.width / 0.92, r.height / 0.92);
    a.getBoundingClientRect = () => {
      const r = readA();
      callsA += 1;
      return callsA === 1 ? unscale(r) : r;
    };
    const origRangeRects = Range.prototype.getClientRects;
    let rangeCalls = 0;
    Range.prototype.getClientRects = function () {
      const list = origRangeRects.call(this);
      if (this.startContainer && a.contains(this.startContainer)) {
        rangeCalls += 1;
        if (rangeCalls === 1) return [...list].map(unscale);
      }
      return list;
    };
  </script>`;
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await browser.newPage({ viewport: { width: 600, height: 400 } });
      const controlsSeparated = await watchScript(page, `${controlHtml()}${staleFirstScale}`, "await frames(3);");
      assert.equal(controlsSeparated.measures.controlOverlaps ?? 0, 0, `${engine.name()} separated controls ${JSON.stringify(controlsSeparated.details.filter((d) => d.measure === "controlOverlaps"))}`);
      const textSeparated = await watchScript(page, `${textHtml}${staleFirstScale}`, "await frames(3);");
      assert.equal(textSeparated.measures.textControlCollisions ?? 0, 0, `${engine.name()} separated text ${JSON.stringify(textSeparated.details.filter((d) => d.measure === "textControlCollisions"))}`);
      const controlsOverlapping = await watchScript(page, controlHtml("margin-inline-start:-20px"), "await frames(3);");
      assert.ok(controlsOverlapping.measures.controlOverlaps > 0, `${engine.name()} real overlap ${JSON.stringify(controlsOverlapping.details)}`);
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

test("text-control overlaps: re-reads the text range and control back to back when range drifted from its parent or a transition just ended (#6604)", async () => {
  const html = (running, extra = "") =>
    `<style>body { margin:0; font:14px/20px sans-serif } .row { display:flex; gap:8px; align-items:center } #label { display:inline-block; line-height:24px } button { height:32px; width:48px; border:1px solid #d4d4d8; background:#fff; flex:none } @keyframes grow { from { transform:scale(0.95) } to { transform:scale(0.95) } } #wrap { transform-origin:0 0; ${running ? "animation:grow 3s linear 1 forwards" : ""} }</style><div id="wrap"><div class="row"><div id="label">Fernwood</div><button id="b" style="${extra}">Z</button></div></div>`;
  // Simulates WebKit advancing a transform between element.getBoundingClientRect() and range.getClientRects(),
  // or across a finishing transition right after document.getAnimations() already cleared sample.transforming.
  const staleRange = `<script>
    const label = document.getElementById("label");
    const origRangeRects = Range.prototype.getClientRects;
    let calls = 0;
    Range.prototype.getClientRects = function () {
      const list = origRangeRects.call(this);
      if (this.startContainer && label.contains(this.startContainer)) {
        calls += 1;
        if (calls === 2) return [...list].map((r) => new DOMRect(r.x + 25, r.y, r.width, r.height));
      }
      return list;
    };
  </script>`;
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const page = await browser.newPage({ viewport: { width: 600, height: 400 } });
      const runningSkew = await watchScript(page, `${html(true)}${staleRange}`, "await frames(3);");
      assert.equal(runningSkew.measures.textControlCollisions ?? 0, 0, `${engine.name()} running range skew ${JSON.stringify(runningSkew.details.filter((d) => d.measure === "textControlCollisions"))}`);
      const endedSkew = await watchScript(page, `${html(false)}${staleRange}`, "await frames(3);");
      assert.equal(endedSkew.measures.textControlCollisions ?? 0, 0, `${engine.name()} transition-end range skew ${JSON.stringify(endedSkew.details.filter((d) => d.measure === "textControlCollisions"))}`);
      const realOverlap = await watchScript(page, html(false, "margin-inline-start:-40px"), "await frames(3);");
      assert.ok(realOverlap.measures.textControlCollisions > 0, `${engine.name()} real overlap ${JSON.stringify(realOverlap.details)}`);
      await page.close();
    } finally {
      await browser.close();
    }
  }
});

const fakePending = `const fake = new Animation(new KeyframeEffect(pop, [{ transform: "scale(0.96)" }, { transform: "none" }], 100000), document.timeline);
  Object.defineProperties(fake, { pending: { get: () => true }, playState: { get: () => "running" } });
  const timing = fake.effect.getComputedTiming.bind(fake.effect);
  fake.effect.getComputedTiming = () => ({ ...timing(), progress: 0, direction: "normal", currentIteration: 0 });
  document.getAnimations = () => [fake];
  pop.style.transform = "scale(0.96)";
  await frames(3);
  document.getAnimations = () => [];
  pop.style.transform = "none";`;
const popHtml = '<div id="pop" style="width:200px;transform-origin:top left"><div id="row" style="height:40px;width:200px">Row</div><p id="tail" style="margin:0;height:40px">Tail</p></div>';
const composerHtml = '<div id="pop" style="width:300px"><div id="above" style="height:40px">Above</div><div id="bar" style="height:40px">Bar</div></div>';
const scaleCases = [
  ["scale pending, then rest, layout unchanged", popHtml, `${fakePending} await frames(3);`, false, 0],
  ["scale pending, then rest, a row's layout moved 30px", popHtml, `${fakePending} pop.style.paddingTop = "30px"; await frames(3);`, true, 29],
  ["scale pending, then rest, layout moved 0.75px", popHtml, `${fakePending} pop.style.paddingTop = "0.75px"; await frames(3);`, true, 0.5],
  ["marker only: data-starting-style on the box, then a 30px move", popHtml, `pop.setAttribute("data-starting-style", ""); await frames(3); pop.removeAttribute("data-starting-style"); pop.style.paddingTop = "30px"; await frames(3);`, true, 29],
  ["unrelated discrete transform on a row beside a pending scale", popHtml, `${fakePending} document.getElementById("row").style.transform = "translateY(10px)"; await frames(3);`, true, 9],
  ["scale pending beside a discrete translate on the same box that appears at rest", popHtml, `${fakePending} pop.style.translate = "0 10px"; await frames(3);`, true, 9],
  ["scale pending beside a discrete translate on the same box that goes at rest", popHtml, `pop.style.translate = "0 10px"; await frames(2); ${fakePending} pop.style.translate = "none"; await frames(3);`, true, 9],
  ["scale pending with a 3-component scale on the same box", popHtml, `${fakePending} pop.style.scale = "1.2 1.2 2"; await frames(3);`, true, 5],
  [
    "composer-shaped: a real translateY animation on the toolbar, paused and reversed, with a 108px layout move",
    composerHtml,
    `const bar = document.getElementById("bar");
    const anim = bar.animate([{ opacity: 0, transform: "translateY(-8px)" }, { opacity: 1, transform: "none" }], { duration: 100000, fill: "both" });
    anim.pause();
    anim.currentTime = 0;
    anim.reverse();
    anim.pause();
    await frames(3);
    pop.style.paddingTop = "108px";
    await frames(3);`,
    true,
    100,
  ],
];

test("a scale-in's first and last steps are not a jump, and a layout box that moves beside a transform is, in Chromium and WebKit", async () => {
  const report = [];
  for (const engine of [chromium, webkit]) {
    const browser = await launchBrowser(engine);
    try {
      const tab = await browser.newPage({ viewport: { width: 600, height: 400 } });
      for (const [label, html, body, expected, least] of scaleCases) {
        try {
          const result = await watchScript(tab, html, `watch.phase("panel-toggle"); const pop = document.getElementById("pop"); ${body}`);
          const found = result.details.filter((d) => d.measure === "panelToggleGeometryJumps");
          const counted = found.length > 0;
          const big = found.some((d) => d.valuePx >= least);
          report.push({ engine: engine.name(), label, expected, counted, ok: counted === expected && (!expected || big), found: found.map((d) => `${d.element} ${d.valuePx}`) });
        } catch (error) {
          report.push({ engine: engine.name(), label, expected, ok: false, error: String(error) });
        }
      }
      await tab.close();
    } finally {
      await browser.close();
    }
  }
  assert.ok(report.every((r) => r.ok), JSON.stringify(report, null, 1));
});
