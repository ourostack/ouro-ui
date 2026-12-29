import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { webkit } from "playwright";
import {
  judgeSlidingIndicator,
  probeSlidingIndicatorOnPage,
} from "../feel/checks/sliding-indicator.ts";

const VIEWPORT = { width: 420, height: 180 };
const SCALES = [1, 2];
const proofDir = process.env.OURO_MICRO_PROOF_DIR || null;

let browser;

before(async () => {
  assert.ok(existsSync(webkit.executablePath()), `Playwright WebKit is not installed at ${webkit.executablePath()}`);
  browser = await webkit.launch();
  if (proofDir) mkdirSync(proofDir, { recursive: true });
});

after(async () => {
  await browser?.close();
});

function tabsShell({ transitionCss, onClickJs, initialIndex = 0 }) {
  return `
    <style>
      .track { position: relative; display: inline-flex; gap: 6px; padding: 4px; border-radius: 12px; background: #e4e4e7; margin: 64px 28px; }
      .tab { position: relative; z-index: 1; padding: 6px 14px; border: 0; background: transparent; font: 500 14px/20px sans-serif; color: #18181b; cursor: pointer; }
      #indicator {
        position: absolute; top: 4px; left: 0; height: 32px; border-radius: 8px; background: #ffffff;
        box-shadow: 0 1px 4px rgba(0,0,0,0.12);
        ${transitionCss}
      }
    </style>
    <div class="track" role="tablist">
      <div id="indicator"></div>
      <button class="tab" id="tab-0" role="tab" type="button">All</button>
      <button class="tab" id="tab-1" role="tab" type="button">Mentions</button>
      <button class="tab" id="tab-2" role="tab" type="button">Notifications</button>
    </div>
    <script>
      const ind = document.getElementById("indicator");
      const tabs = [...document.querySelectorAll(".tab")];
      function place(tab, animate) {
        const prev = ind.style.transition;
        if (!animate) ind.style.transition = "none";
        ind.style.transform = "translateX(" + tab.offsetLeft + "px)";
        ind.style.width = tab.offsetWidth + "px";
        if (!animate) { ind.getBoundingClientRect(); ind.style.transition = prev; }
      }
      place(tabs[${initialIndex}], false);
      tabs.forEach((tab) => tab.addEventListener("click", () => { ${onClickJs} }));
    </script>`;
}

async function runIndicatorFixture(name, scale, html, { from = "#tab-0", to = "#tab-2", retargetWith, reducedMotion = false, clickDelayMs = 0, preClickShift = false, click = "real", countFrames = false } = {}) {
  const page = await browser.newPage({
    viewport: VIEWPORT,
    deviceScaleFactor: scale,
    reducedMotion: reducedMotion ? "reduce" : "no-preference",
  });
  try {
    await page.setContent(`<!doctype html><style>*{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;background:#f4f4f6}</style>${html}`);
    await page.evaluate(
      () => new Promise((done) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(done))),
    );
    const slowClick = {
      evaluate: (...args) => page.evaluate(...args),
      click: async (selector) => {
        if (preClickShift) {
          await page.evaluate(() => { globalThis.document.querySelector("#indicator").style.marginLeft = "6px"; });
          await sleep(250);
          await page.evaluate(() => { globalThis.document.querySelector("#indicator").style.marginLeft = ""; });
        }
        await sleep(clickDelayMs);
        if (click === "skip") return undefined;
        if (click === "reject") throw new Error("click failed");
        return page.click(selector);
      },
    };
    if (countFrames) {
      await page.evaluate(() => {
        const raf = globalThis.requestAnimationFrame.bind(globalThis);
        globalThis.__rafCalls = 0;
        globalThis.requestAnimationFrame = (cb) => { globalThis.__rafCalls++; return raf(cb); };
      });
    }
    let obs;
    try {
      obs = await probeSlidingIndicatorOnPage(slowClick, {
        id: `fixture#${name}`,
        fromItemSelector: from,
        toItemSelector: to,
        ...(retargetWith ? { retargetWithSelector: retargetWith } : {}),
        indicatorSelector: "#indicator",
      });
    } catch (error) {
      if (countFrames) {
        await page.evaluate(() => { globalThis.__rafCalls = 0; });
        await sleep(150);
        error.framesAfter = await page.evaluate(() => globalThis.__rafCalls);
      }
      throw error;
    }
    const result = judgeSlidingIndicator([obs]);
    if (proofDir) {
      writeFileSync(join(proofDir, `sliding-indicator-${name}-${scale}x.png`), await page.screenshot({ animations: "disabled", caret: "hide" }));
    }
    let framesAfter = 0;
    if (countFrames) {
      await page.evaluate(() => { globalThis.__rafCalls = 0; });
      await sleep(150);
      framesAfter = await page.evaluate(() => globalThis.__rafCalls);
    }
    const sampledInBetween = await page.evaluate(() => globalThis.__sampledInBetween === true);
    return { obs, result, framesAfter, sampledInBetween };
  } finally {
    await page.close();
  }
}

describe("Ouro Feel sliding indicator: missing-data controls", () => {
  test("reports unmeasured instead of clean zero for empty, missing elements, zero travel, and insufficient frames", () => {
    const empty = judgeSlidingIndicator([]);
    assert.deepEqual(empty.measures, {});
    assert.match(empty.unmeasured.slidingIndicatorJumps, /no sliding-indicator/);

    const missingBaseline = judgeSlidingIndicator([
      {
        id: "no-base",
        fromItemBox: { x: 0, y: 0, width: 50, height: 32 },
        toItemBox: { x: 100, y: 0, width: 80, height: 32 },
        baselineIndicatorBox: null,
        frames: [],
      },
    ]);
    assert.deepEqual(missingBaseline.measures, {});
    assert.match(missingBaseline.unmeasured.slidingIndicatorJumps, /baseline indicator is missing/);

    const sameSpot = judgeSlidingIndicator([
      {
        id: "same",
        fromItemBox: { x: 10, y: 10, width: 60, height: 32 },
        toItemBox: { x: 10, y: 10, width: 60, height: 32 },
        baselineIndicatorBox: { x: 10, y: 10, width: 60, height: 32 },
        frames: [
          { frame: 0, atMs: 0, box: { x: 10, y: 10, width: 60, height: 32 }, opacity: 1, visible: true },
          { frame: 1, atMs: 16, box: { x: 10, y: 10, width: 60, height: 32 }, opacity: 1, visible: true },
        ],
      },
    ]);
    assert.deepEqual(sameSpot.measures, {});
    assert.match(sameSpot.unmeasured.slidingIndicatorJumps, /below minimum/);
  });

  const slideFrames = (xs, running) =>
    xs.map((x, frame) => ({
      frame,
      atMs: frame * 16,
      box: { x, y: 4, width: 60, height: 32 },
      opacity: 1,
      visible: true,
      ...(running === undefined ? {} : { running: frame === xs.length - 1 ? running : true }),
    }));
  const slideObs = (xs, running) => ({
    id: "pure",
    fromItemBox: { x: 10, y: 4, width: 60, height: 32 },
    toItemBox: { x: 110, y: 4, width: 60, height: 32 },
    baselineIndicatorBox: { x: 10, y: 4, width: 60, height: 32 },
    frames: slideFrames(xs, running),
  });

  test("keeps a measured retarget result when the slide is below the travel threshold", () => {
    const result = judgeSlidingIndicator([
      {
        id: "short-retarget",
        fromItemBox: { x: 0, y: 4, width: 60, height: 32 },
        toItemBox: { x: 4, y: 4, width: 60, height: 32 },
        baselineIndicatorBox: { x: 0, y: 4, width: 60, height: 32 },
        frames: slideFrames([0, 1, 2], false),
        retargetFrameIndex: 2,
      },
    ]);
    assert.equal(result.measures.slidingIndicatorKeepsMoving, 0);
    assert.equal(result.measuredTransitions, 0);
    assert.match(result.unmeasured.slidingIndicatorJumps, /below minimum/);
  });

  const retargetObs = (xs, extra) => ({ ...slideObs(xs, false), retargetFrameIndex: 3, ...extra });

  test("a stop that shows a frame after the click fails slidingIndicatorKeepsMoving, and a slide that speeds on passes", () => {
    const stopped = judgeSlidingIndicator([retargetObs([10, 20, 30, 40, 41, 50, 80, 110])]);
    assert.equal(stopped.measures.slidingIndicatorKeepsMoving, 1, JSON.stringify(stopped));
    const finding = stopped.findings.find((f) => f.measure === "slidingIndicatorKeepsMoving");
    assert.equal(finding.kind, "velocity-drop");
    assert.equal(finding.measurements.frame, 4);
    const carried = judgeSlidingIndicator([retargetObs([10, 20, 30, 40, 52, 66, 90, 110])]);
    assert.equal(carried.measures.slidingIndicatorKeepsMoving, 0, JSON.stringify(carried));
  });

  test("a frame between the press and the click does not hide the stop", () => {
    const result = judgeSlidingIndicator([
      retargetObs([10, 20, 30, 40, 41, 50, 80, 110], { retargetPressFrameIndex: 2 }),
    ]);
    assert.equal(result.measures.slidingIndicatorKeepsMoving, 1, JSON.stringify(result));
  });

  test("a slide sent back leaves slidingIndicatorKeepsMoving unmeasured, because it has to slow", () => {
    const back = { ...retargetObs([10, 40, 80, 120, 124, 110, 80, 60]), toItemBox: { x: 60, y: 4, width: 60, height: 32 } };
    const result = judgeSlidingIndicator([back]);
    assert.equal(result.measures.slidingIndicatorKeepsMoving, undefined, JSON.stringify(result));
    assert.match(result.unmeasured.slidingIndicatorKeepsMoving, /sent the indicator back/);
  });

  test("frames too far apart to show a stop leave slidingIndicatorKeepsMoving unmeasured", () => {
    const obs = retargetObs([10, 20, 30, 40, 52, 66, 90, 110]);
    obs.frames.forEach((frame, i) => { if (i >= 3) frame.atMs += 40; });
    const result = judgeSlidingIndicator([obs]);
    assert.equal(result.measures.slidingIndicatorKeepsMoving, undefined, JSON.stringify(result));
    assert.match(result.unmeasured.slidingIndicatorKeepsMoving, /too far apart/);
  });

  test("a late frame that repeats the last box does not hide motion that is still running", () => {
    const result = judgeSlidingIndicator([slideObs([10, 22, 36, 52, 52], true)]);
    assert.equal(result.findings[0]?.kind, "unsettled", JSON.stringify(result));
  });

  test("a slide that finished short of the target is misaligned, whatever the last two frames are", () => {
    for (const running of [false, undefined]) {
      const result = judgeSlidingIndicator([slideObs([10, 22, 36, 52, 52], running)]);
      assert.equal(result.findings[0]?.kind, "misaligned", JSON.stringify(result));
    }
  });
});

describe("Ouro Feel sliding indicator late movement", () => {
  const lateObs = (lateMovePx) => {
    const obs = slideObsFrames([10, 40, 80, 108.4, 108.4]);
    const last = obs.frames[obs.frames.length - 1];
    last.cutoffBox = { x: 108.4, y: 4, width: 60, height: 32 };
    if (lateMovePx !== undefined) last.lateMovePx = lateMovePx;
    return obs;
  };
  const slideObsFrames = (xs) => ({
    id: "pure",
    fromItemBox: { x: 10, y: 4, width: 60, height: 32 },
    toItemBox: { x: 110, y: 4, width: 60, height: 32 },
    baselineIndicatorBox: { x: 10, y: 4, width: 60, height: 32 },
    frames: xs.map((x, frame) => ({ frame, atMs: frame * 16, box: { x, y: 4, width: 60, height: 32 }, opacity: 1, visible: true })),
  });

  test("movement of 0.3 px after the cutoff reads unsettled even inside the settle tolerance, with no animation evidence", () => {
    const result = judgeSlidingIndicator([lateObs(0.3)]);
    const settle = result.findings.find((f) => f.phase === "settle");
    assert.equal(settle?.kind, "unsettled", JSON.stringify(result));
    assert.equal(settle.measurements.animationRunningAtEnd, 0);
  });

  test("movement of 0.2 px after the cutoff, inside the tolerance, is not a finding", () => {
    const result = judgeSlidingIndicator([lateObs(0.2)]);
    assert.equal(result.findings.find((f) => f.phase === "settle"), undefined, JSON.stringify(result));
  });
});

for (const scale of SCALES) {
  describe(`Ouro Feel sliding indicator in WebKit at ${scale}x`, () => {
    test(`smooth slide across different-width tabs passes start, non-collapse, and settle at ${scale}x`, async () => {
      const { result } = await runIndicatorFixture(
        "good-smooth",
        scale,
        tabsShell({
          transitionCss: "transition: transform 220ms cubic-bezier(0.2,0,0,1), width 220ms cubic-bezier(0.2,0,0,1);",
          onClickJs: "place(tab, true);",
        }),
      );
      assert.equal(result.measures.slidingIndicatorJumps, 0, JSON.stringify(result.findings));
      assert.equal(result.measuredTransitions, 1);
    });

    test(`retargeting an eased slide that drops its speed fails slidingIndicatorKeepsMoving at ${scale}x`, async () => {
      let result;
      // A busy machine can draw too few frames to judge. Look again then, and only then.
      for (let look = 0; look < 8 && result?.measures.slidingIndicatorKeepsMoving === undefined; look++) {
        ({ result } = await runIndicatorFixture(
          "bad-retarget-speed-drop",
          scale,
          tabsShell({
            transitionCss: "transition: transform 600ms cubic-bezier(0.77,0,0.175,1), width 600ms cubic-bezier(0.77,0,0.175,1);",
            onClickJs: "place(tab, true);",
          }),
          { to: "#tab-1", retargetWith: "#tab-2" },
        ));
      }
      assert.equal(result.measures.slidingIndicatorKeepsMoving, 1, JSON.stringify(result));
      assert.equal(result.findings.find((finding) => finding.measure === "slidingIndicatorKeepsMoving")?.kind, "velocity-drop");
    });

    test(`a slide that ends just after it starts is reported, never waited for, at ${scale}x`, async () => {
      const { result } = await runIndicatorFixture(
        "bad-stuck-before-retarget",
        scale,
        tabsShell({ transitionCss: "", onClickJs: 'ind.style.transform = "translateX(9px)";' }),
        { to: "#tab-1", retargetWith: "#tab-2" },
      );
      assert.equal(result.measures.slidingIndicatorKeepsMoving, undefined, JSON.stringify(result));
      assert.ok(result.unmeasured.slidingIndicatorKeepsMoving);
    });

    test(`reduced-motion immediate landing passes start, non-collapse, and settle without teleport fault at ${scale}x`, async () => {
      const { result } = await runIndicatorFixture(
        "good-reduced-motion",
        scale,
        tabsShell({
          transitionCss: "@media (prefers-reduced-motion: no-preference) { #indicator { transition: transform 220ms ease-out, width 220ms ease-out; } }",
          onClickJs: "place(tab, true);",
        }),
        { reducedMotion: true },
      );
      assert.equal(result.measures.slidingIndicatorJumps, 0, JSON.stringify(result.findings));
    });

    test(`indicator that resets to origin before sliding from tab 1 to tab 2 flags slidingIndicatorJumps start wrong-origin at ${scale}x`, async () => {
      const { result } = await runIndicatorFixture(
        "bad-wrong-origin",
        scale,
        tabsShell({
          initialIndex: 1,
          transitionCss: "transition: transform 200ms ease-out, width 200ms ease-out;",
          onClickJs: `
            ind.style.transition = "none";
            ind.style.transform = "translateX(0px)";
            ind.getBoundingClientRect();
            requestAnimationFrame(() => {
              ind.style.transition = "transform 200ms ease-out, width 200ms ease-out";
              place(tab, true);
            });`,
        }),
        { from: "#tab-1", to: "#tab-2" },
      );
      assert.equal(result.measures.slidingIndicatorJumps, 1, JSON.stringify(result));
      assert.equal(result.findings[0].phase, "start");
      assert.equal(result.findings[0].kind, "wrong-origin");
    });

    test(`indicator with no transition under normal motion flags slidingIndicatorJumps start teleport at ${scale}x`, async () => {
      const { result } = await runIndicatorFixture(
        "bad-teleport",
        scale,
        tabsShell({
          transitionCss: "transition: none;",
          onClickJs: "place(tab, false);",
        }),
      );
      assert.equal(result.measures.slidingIndicatorJumps, 1, JSON.stringify(result));
      assert.equal(result.findings[0].phase, "start");
      assert.equal(result.findings[0].kind, "teleport");
    });

    test(`indicator that collapses width to zero mid-transition flags slidingIndicatorJumps collapse at ${scale}x`, async () => {
      const { result } = await runIndicatorFixture(
        "bad-width-collapse",
        scale,
        tabsShell({
          transitionCss: "transition: transform 180ms ease-out, width 180ms ease-out;",
          onClickJs: `
            ind.style.transition = "none";
            ind.style.width = "0px";
            ind.getBoundingClientRect();
            requestAnimationFrame(() => requestAnimationFrame(() => {
              ind.style.transition = "transform 180ms ease-out, width 180ms ease-out";
              place(tab, true);
            }));`,
        }),
      );
      assert.ok((result.measures.slidingIndicatorJumps ?? 0) >= 1, JSON.stringify(result));
      assert.ok(result.findings.some((f) => f.phase === "collapse" && f.kind === "width-collapse"), JSON.stringify(result.findings));
    });

    test(`indicator that slides smoothly but settles misaligned short of target flags slidingIndicatorJumps settle at ${scale}x`, async () => {
      const { result } = await runIndicatorFixture(
        "bad-settle-misaligned",
        scale,
        tabsShell({
          transitionCss: "transition: transform 180ms ease-out, width 180ms ease-out;",
          onClickJs: `
            ind.style.transform = "translateX(" + (tab.offsetLeft - 18) + "px)";
            ind.style.width = (tab.offsetWidth - 14) + "px";`,
        }),
      );
      assert.equal(result.measures.slidingIndicatorJumps, 1, JSON.stringify(result));
      assert.equal(result.findings[0].phase, "settle");
      assert.equal(result.findings[0].kind, "misaligned");
    });
    test(`a main thread stalled past the observation limit shows the arrival in a late frame, which still reads clean at ${scale}x`, async () => {
      const { result, sampledInBetween } = await runIndicatorFixture(
        "good-late-arrival",
        scale,
        tabsShell({
          transitionCss: "transition: transform 120ms ease-out, width 120ms ease-out;",
          onClickJs: `
            const from = ind.getBoundingClientRect().x;
            place(tab, true);
            // Held a quarter of the way through until the recorder has sampled it, so a slow runner can't skip the in-between frames.
            const slide = ind.getAnimations();
            for (const part of slide) { part.pause(); part.currentTime = 30; }
            requestAnimationFrame(() => requestAnimationFrame(() => {
              const x = ind.getBoundingClientRect().x;
              globalThis.__sampledInBetween = Math.abs(x - from) >= 20 && Math.abs(x - tab.getBoundingClientRect().x) > 4;
              // A start time takes effect at once, where play() would wait for the frame after the stall.
              for (const part of slide) part.startTime = document.timeline.currentTime - 30;
              const end = performance.now() + 900;
              while (performance.now() < end);
            }));`,
        }),
      );
      assert.deepEqual(result.findings, [], JSON.stringify(result));
      assert.equal(sampledInBetween, true, "the slide was never seen in between before the stall");
    });

    const crossingAfterStall = (name, missingEvidence) => async () => {
      const { result } = await runIndicatorFixture(
        name,
        scale,
        tabsShell({
          transitionCss: "transition: none;",
          onClickJs: `
            ${missingEvidence ? "Element.prototype.getAnimations = undefined;" : ""}
            requestAnimationFrame(() => {
              const end = performance.now() + 900;
              while (performance.now() < end);
              const from = tab.offsetLeft - 120;
              const startAt = performance.now();
              const move = () => {
                const t = (performance.now() - startAt) / 400;
                ind.style.transform = "translateX(" + (from + 240 * Math.min(t, 2)) + "px)";
                ind.style.width = tab.offsetWidth + "px";
                if (t < 2) requestAnimationFrame(move);
              };
              move();
            });`,
        }),
      );
      assert.equal(result.findings[0]?.kind, "unsettled", JSON.stringify(result));
    };
    test(`a slide that crosses its target while the thread stalls past the limit still reads unsettled at ${scale}x`, crossingAfterStall("bad-crossing-after-stall", false));
    test(`a crossing slide with no animation evidence at all still reads unsettled at ${scale}x`, crossingAfterStall("bad-crossing-no-evidence", true));

    const lateSettle = (name, stallMs, durationMs) => async () => {
      const { result } = await runIndicatorFixture(
        name,
        scale,
        tabsShell({
          transitionCss: "transition: none;",
          onClickJs: `
            requestAnimationFrame(() => {
              const end = performance.now() + ${stallMs};
              while (performance.now() < end);
              const from = tab.offsetLeft - 120;
              const startAt = performance.now();
              const move = () => {
                const t = Math.min((performance.now() - startAt) / ${durationMs}, 1);
                ind.style.transform = "translateX(" + (from + 120 * t) + "px)";
                ind.style.width = tab.offsetWidth + "px";
                if (t < 1) requestAnimationFrame(move);
              };
              move();
            });`,
        }),
      );
      assert.equal(result.findings[0]?.kind, "unsettled", JSON.stringify(result));
    };
    test(`a script-driven slide that moves into place only after the limit reads unsettled at ${scale}x`, lateSettle("bad-script-settles-after-limit", 0, 1400));
    test(`a stalled thread whose slide moves into place only after the limit reads unsettled at ${scale}x`, lateSettle("bad-stall-then-settles", 900, 400));

    test(`a box short of its target at the cutoff stays unsettled when it then moves a little closer at ${scale}x`, async () => {
      const { result } = await runIndicatorFixture(
        "bad-short-then-nudged",
        scale,
        tabsShell({
          transitionCss: "transition: none;",
          onClickJs: `
            const frac = tab.getBoundingClientRect().left - ind.offsetParent.getBoundingClientRect().left;
            requestAnimationFrame(() => {
              const end = performance.now() + 900;
              while (performance.now() < end);
              ind.style.transform = "translateX(" + (frac - 2.2) + "px)";
              ind.style.width = tab.offsetWidth + "px";
              requestAnimationFrame(() => requestAnimationFrame(() => {
                ind.style.transform = "translateX(" + (frac - 1.9) + "px)";
              }));
            });`,
        }),
      );
      const settle = result.findings.find((f) => f.phase === "settle");
      assert.equal(settle?.kind, "unsettled", JSON.stringify(result));
      assert.equal(settle.measurements.animationRunningAtEnd, 0, JSON.stringify(result));
    });

    test(`a box 2.1 px short at the cutoff stays misaligned when it then creeps to 1.9 px at ${scale}x`, async () => {
      const { result } = await runIndicatorFixture(
        "bad-short-then-creeps",
        scale,
        tabsShell({
          transitionCss: "transition: none;",
          onClickJs: `
            const frac = tab.getBoundingClientRect().left - ind.offsetParent.getBoundingClientRect().left;
            requestAnimationFrame(() => {
              const end = performance.now() + 900;
              while (performance.now() < end);
              ind.style.width = tab.offsetWidth + "px";
              const at = (d) => { ind.style.transform = "translateX(" + (frac - d) + "px)"; };
              at(2.1);
              let n = 0;
              const creep = () => { n += 1; at(n === 1 ? 2.1 : 1.9); if (n < 4) requestAnimationFrame(creep); };
              requestAnimationFrame(creep);
            });`,
        }),
      );
      const settle = result.findings.find((f) => f.phase === "settle");
      assert.equal(settle?.kind, "misaligned", JSON.stringify(result));
    });

    test(`a slide still running at the limit reads unsettled, though it would end on target just after at ${scale}x`, async () => {
      const { result } = await runIndicatorFixture(
        "bad-ends-after-limit",
        scale,
        tabsShell({
          transitionCss: "transition: transform 5000ms linear, width 5000ms linear;",
          onClickJs: "place(tab, true);",
        }),
      );
      assert.equal(result.findings[0]?.kind, "unsettled", JSON.stringify(result));
    });

    test(`a slow click does not use up the observation window: a clean slide still reads clean at ${scale}x`, async () => {
      const { result } = await runIndicatorFixture(
        "good-slow-click",
        scale,
        tabsShell({
          transitionCss: "transition: transform 200ms ease-out, width 200ms ease-out;",
          onClickJs: "place(tab, true);",
        }),
        { clickDelayMs: 650 },
      );
      assert.deepEqual(result.findings, [], JSON.stringify(result));
    });

    test(`a slow click still reports a misaligned settle at ${scale}x`, async () => {
      const { result } = await runIndicatorFixture(
        "bad-slow-click-misaligned",
        scale,
        tabsShell({
          transitionCss: "transition: transform 200ms ease-out, width 200ms ease-out;",
          onClickJs: `
            ind.style.transform = "translateX(" + (tab.offsetLeft - 18) + "px)";
            ind.style.width = (tab.offsetWidth - 14) + "px";`,
        }),
        { clickDelayMs: 650 },
      );
      assert.equal(result.findings[0]?.kind, "misaligned", JSON.stringify(result));
    });

    test(`motion still running when the window after the input ends reads unsettled at ${scale}x`, async () => {
      const { result } = await runIndicatorFixture(
        "bad-never-settles",
        scale,
        tabsShell({
          transitionCss: "transition: transform 4000ms linear, width 4000ms linear;",
          onClickJs: "place(tab, true);",
        }),
        { clickDelayMs: 650 },
      );
      assert.equal(result.findings[0]?.kind, "unsettled", JSON.stringify(result));
    });
    test(`a slide that finished on target is not unsettled because a colour animation outlasts it at ${scale}x`, async () => {
      const { result } = await runIndicatorFixture(
        "clean-colour-outlasts-slide",
        scale,
        tabsShell({
          transitionCss: "transition: transform 200ms ease-out, width 200ms ease-out, background-color 4000ms linear;",
          onClickJs: "place(tab, true); ind.style.backgroundColor = '#dbeafe';",
        }),
        { clickDelayMs: 100 },
      );
      assert.equal(result.findings.length, 0, JSON.stringify(result));
    });
    test(`layout movement before the click does not end the observation early at ${scale}x`, async () => {
      const { result } = await runIndicatorFixture(
        "bad-pre-click-shift",
        scale,
        tabsShell({
          transitionCss: "transition: transform 200ms ease-out, width 200ms ease-out;",
          onClickJs: `
            ind.style.transform = "translateX(" + (tab.offsetLeft - 18) + "px)";
            ind.style.width = (tab.offsetWidth - 14) + "px";`,
        }),
        { preClickShift: true, clickDelayMs: 100 },
      );
      assert.equal(result.findings[0]?.kind, "misaligned", JSON.stringify(result));
    });

    test(`input that never reaches the page is unmeasured, and the recorder is gone at ${scale}x`, async () => {
      const { obs, result, framesAfter } = await runIndicatorFixture(
        "no-input",
        scale,
        tabsShell({ transitionCss: "transition: transform 200ms ease-out;", onClickJs: "place(tab, true);" }),
        { click: "skip", countFrames: true },
      );
      assert.equal(framesAfter, 0, "the recorder kept asking for frames after it was stopped");
      assert.deepEqual(obs.frames, []);
      assert.deepEqual(result.measures, {});
      assert.match(result.unmeasured.slidingIndicatorJumps, /./);
    });

    test(`a rejected click fails explicitly and stops the recorder at ${scale}x`, async () => {
      await assert.rejects(
        runIndicatorFixture(
          "click-rejects",
          scale,
          tabsShell({ transitionCss: "transition: transform 200ms ease-out;", onClickJs: "place(tab, true);" }),
          { click: "reject", countFrames: true },
        ),
        (error) => {
          assert.match(error.message, /click failed/);
          assert.equal(error.framesAfter, 0, "the recorder kept asking for frames after the click failed");
          return true;
        },
      );
    });
  });
}
