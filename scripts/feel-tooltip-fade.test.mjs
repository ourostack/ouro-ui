import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { webkit } from "playwright";
import {
  judgeTooltipAndFade,
  probeTooltipAndFadeOnPage,
} from "../feel/checks/tooltip-fade.ts";

const VIEWPORT = { width: 420, height: 260 };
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

async function runTooltipFadeFixture(name, scale, html, specOverrides = {}) {
  const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: scale });
  try {
    await page.setContent(`<!doctype html><style>*{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;background:#f4f4f6;font:14px/1.4 sans-serif}</style>${html}`);
    const obs = await probeTooltipAndFadeOnPage(page, {
      id: `fixture#${name}`,
      revealTargetSelector: "#row-0",
      fadingSurfaceSelector: "#bar",
      tooltipTriggerSelector: "#btn-like",
      tooltipSelector: "#tooltip",
      siblingControlSelector: "#bar button",
      rowSelector: ".row, .bubble",
      rowContentSelector: ".bubble",
      ...specOverrides,
    });
    const result = judgeTooltipAndFade([obs]);
    if (proofDir) {
      // Re-hover trigger briefly to save a truthful synthetic capture of the tooltip placement state.
      const trig = await page.evaluate(() => {
        const row = globalThis.document.querySelector("#row-0");
        const r = row?.getBoundingClientRect();
        return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
      });
      if (trig) {
        await page.mouse.move(trig.x, trig.y);
        await page.evaluate(
          () => new Promise((done) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(done))),
        );
        const btn = await page.evaluate(() => {
          const b = globalThis.document.querySelector("#btn-like")?.getBoundingClientRect();
          return b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null;
        });
        if (btn) {
          await page.mouse.move(btn.x, btn.y);
          await page.evaluate(
            () => new Promise((done) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(done))),
          );
        }
      }
      writeFileSync(join(proofDir, `tooltip-fade-${name}-${scale}x.png`), await page.screenshot({ animations: "disabled", caret: "hide" }));
    }
    return { obs, result };
  } finally {
    await page.close();
  }
}

describe("Ouro Feel tooltip overlap & fade displacement: missing-data controls", () => {
  test("reports unmeasured instead of clean zero when tooltip never appears, rows are absent, or surface never fades", () => {
    const empty = judgeTooltipAndFade([]);
    assert.deepEqual(empty.measures, {});
    assert.match(empty.unmeasured.tooltipOverlaps, /no tooltip-fade/);
    assert.match(empty.unmeasured.fadeRowShifts, /no tooltip-fade/);

    const noTooltipOrFade = judgeTooltipAndFade([
      {
        id: "none",
        tooltipBox: null,
        tooltipOpacity: 0,
        baselineRows: [{ id: "r0", box: { x: 10, y: 10, width: 200, height: 40 } }],
        frames: [
          { frame: 0, atMs: 0, phase: "reveal", surfaceOpacity: 1, surfaceVisible: true, rows: [{ id: "r0", box: { x: 10, y: 10, width: 200, height: 40 } }] },
          { frame: 1, atMs: 16, phase: "fade", surfaceOpacity: 1, surfaceVisible: true, rows: [{ id: "r0", box: { x: 10, y: 10, width: 200, height: 40 } }] },
        ],
      },
    ]);
    assert.equal(noTooltipOrFade.measures.tooltipOverlaps, undefined);
    assert.match(noTooltipOrFade.unmeasured.tooltipOverlaps, /no visible tooltip/);
    assert.equal(noTooltipOrFade.measures.fadeRowShifts, undefined);
    assert.match(noTooltipOrFade.unmeasured.fadeRowShifts, /never faded or exited/);
  });
});

for (const scale of SCALES) {
  describe(`Ouro Feel tooltip overlap & fade displacement in WebKit at ${scale}x`, () => {
    test(`clear tooltip placement and opacity-only fade in a reserved room wrapper pass both measures at ${scale}x`, async () => {
      const { result } = await runTooltipFadeFixture(
        "good-clear-steady",
        scale,
        `<style>
          .list { padding: 56px 24px 24px; display: flex; flex-direction: column; gap: 14px; }
          .row { display: flex; align-items: center; gap: 10px; }
          .bubble { width: 200px; padding: 10px 14px; border-radius: 14px; background: #fff; border: 1px solid #d4d4d8; }
          .bar-slot { width: 72px; height: 32px; position: relative; flex: none; }
          #bar { position: absolute; inset: 0; display: flex; gap: 4px; align-items: center; opacity: 0; pointer-events: none; transition: opacity 100ms ease-out; }
          #row-0:hover #bar { opacity: 1; pointer-events: auto; }
          #bar button { width: 32px; height: 32px; border-radius: 8px; border: 1px solid #cbd5e1; background: #fff; }
          #tooltip { position: absolute; left: 0; top: -34px; padding: 4px 8px; border-radius: 6px; background: #18181b; color: #fff; font-size: 12px; white-space: nowrap; opacity: 0; pointer-events: none; }
          #btn-like:hover ~ #tooltip { opacity: 1; }
        </style>
        <div class="list">
          <div class="row" id="row-0">
            <div class="bubble" id="bubble-0">First message bubble</div>
            <div class="bar-slot">
              <div id="bar">
                <button id="btn-like" type="button">👍</button>
                <button id="btn-reply" type="button">↩</button>
                <div id="tooltip" role="tooltip">React</div>
              </div>
            </div>
          </div>
          <div class="row" id="row-1">
            <div class="bubble" id="bubble-1">Second message bubble</div>
          </div>
        </div>`,
      );
      assert.equal(result.measures.tooltipOverlaps, 0, JSON.stringify(result.findings));
      assert.equal(result.measures.fadeRowShifts, 0, JSON.stringify(result.findings));
    });

    test(`tooltip colliding with its trigger, sibling control, and adjacent row content flags tooltipOverlaps while fade stays steady at ${scale}x`, async () => {
      const { result } = await runTooltipFadeFixture(
        "bad-tooltip-overlap",
        scale,
        `<style>
          .list { padding: 32px 24px; display: flex; flex-direction: column; gap: 12px; }
          .row { display: flex; align-items: center; gap: 10px; }
          .bubble { width: 200px; padding: 10px 14px; border-radius: 14px; background: #fff; border: 1px solid #d4d4d8; }
          .bar-slot { width: 72px; height: 32px; position: relative; flex: none; }
          #bar { position: absolute; inset: 0; display: flex; gap: 4px; align-items: center; opacity: 0; pointer-events: none; transition: opacity 90ms ease-out; }
          #row-0:hover #bar { opacity: 1; pointer-events: auto; }
          #bar button { width: 32px; height: 32px; border-radius: 8px; border: 1px solid #cbd5e1; background: #fff; }
          /* Misplaced tooltip covers trigger, sibling button, and leaks across bubble-0 */
          #tooltip { position: absolute; left: -30px; top: 4px; width: 96px; height: 26px; padding: 4px 8px; border-radius: 6px; background: #18181b; color: #fff; font-size: 12px; opacity: 0; pointer-events: none; }
          #btn-like:hover ~ #tooltip { opacity: 1; }
        </style>
        <div class="list">
          <div class="row" id="row-0">
            <div class="bubble" id="bubble-0">First message bubble</div>
            <div class="bar-slot">
              <div id="bar">
                <button id="btn-like" type="button">👍</button>
                <button id="btn-reply" type="button">↩</button>
                <div id="tooltip" role="tooltip">React to msg</div>
              </div>
            </div>
          </div>
          <div class="row" id="row-1">
            <div class="bubble" id="bubble-1">Second message bubble</div>
          </div>
        </div>`,
      );
      assert.ok((result.measures.tooltipOverlaps ?? 0) >= 3, JSON.stringify(result.findings));
      const relations = new Set(result.findings.filter((f) => f.measure === "tooltipOverlaps").map((f) => f.relation));
      assert.ok(relations.has("trigger"));
      assert.ok(relations.has("sibling-control"));
      assert.ok(relations.has("row-content"));
      assert.equal(result.measures.fadeRowShifts, 0, JSON.stringify(result.findings));
    });

    test(`inline beside bar that collapses its layout width on fade exit flags horizontal fadeRowShifts at ${scale}x`, async () => {
      const { result } = await runTooltipFadeFixture(
        "bad-horizontal-displacement",
        scale,
        `<style>
          .list { padding: 56px 24px 24px; display: flex; flex-direction: column; gap: 14px; }
          .row { display: flex; align-items: center; justify-content: flex-start; gap: 10px; width: 320px; }
          .bubble { width: 180px; padding: 10px 14px; border-radius: 14px; background: #fff; border: 1px solid #d4d4d8; }
          #bar { position: relative; display: none; gap: 4px; align-items: center; opacity: 0; transition: opacity 80ms ease-out; }
          #bar.shown { display: flex; opacity: 1; }
          #bar.fading { display: flex; opacity: 0; }
          #bar button { width: 32px; height: 32px; border-radius: 8px; border: 1px solid #cbd5e1; background: #fff; }
          #tooltip { position: absolute; left: 0; top: -34px; padding: 4px 8px; border-radius: 6px; background: #18181b; color: #fff; font-size: 12px; opacity: 0; pointer-events: none; }
          #btn-like:hover ~ #tooltip { opacity: 1; }
        </style>
        <div class="list">
          <div class="row" id="row-0">
            <div id="bar">
              <button id="btn-like" type="button">👍</button>
              <button id="btn-reply" type="button">↩</button>
              <div id="tooltip" role="tooltip">React</div>
            </div>
            <div class="bubble" id="bubble-0">Outgoing message bubble</div>
          </div>
          <div class="row" id="row-1">
            <div class="bubble" id="bubble-1">Sibling message bubble</div>
          </div>
        </div>
        <script>
          const row = document.getElementById("row-0");
          const bar = document.getElementById("bar");
          row.addEventListener("pointerenter", () => { bar.classList.remove("fading"); bar.classList.add("shown"); });
          row.addEventListener("pointerleave", () => {
            bar.classList.remove("shown");
            bar.classList.add("fading");
            bar.addEventListener("transitionend", () => bar.classList.remove("fading"), { once: true });
          });
        </script>`,
      );
      assert.equal(result.measures.tooltipOverlaps, 0, JSON.stringify(result.findings));
      assert.ok((result.measures.fadeRowShifts ?? 0) >= 1, JSON.stringify(result));
      const shifts = result.findings.filter((f) => f.measure === "fadeRowShifts");
      assert.ok(shifts.some((f) => f.element === "div#bubble-0" && Math.abs(f.measurements.dx) >= 30), JSON.stringify(shifts));
    });

    test(`bar fading out and collapsing vertical height flags sibling row vertical displacement at ${scale}x`, async () => {
      const { result } = await runTooltipFadeFixture(
        "bad-vertical-displacement",
        scale,
        `<style>
          .list { padding: 56px 24px 24px; display: flex; flex-direction: column; gap: 12px; }
          .row { display: flex; flex-direction: column; gap: 4px; width: 220px; }
          .bubble { padding: 10px 14px; border-radius: 14px; background: #fff; border: 1px solid #d4d4d8; }
          #bar { position: relative; display: none; gap: 4px; height: 28px; opacity: 0; transition: opacity 80ms ease-out; }
          #bar.shown { display: flex; opacity: 1; }
          #bar.fading { display: flex; opacity: 0; }
          #bar button { width: 28px; height: 28px; border-radius: 6px; border: 1px solid #cbd5e1; background: #fff; }
          #tooltip { position: absolute; left: 72px; top: 0; padding: 4px 8px; border-radius: 6px; background: #18181b; color: #fff; font-size: 12px; opacity: 0; pointer-events: none; }
          #btn-like:hover ~ #tooltip { opacity: 1; }
        </style>
        <div class="list">
          <div class="row" id="row-0">
            <div class="bubble" id="bubble-0">First message bubble</div>
            <div id="bar">
              <button id="btn-like" type="button">👍</button>
              <button id="btn-reply" type="button">↩</button>
              <div id="tooltip" role="tooltip">React</div>
            </div>
          </div>
          <div class="row" id="row-1">
            <div class="bubble" id="bubble-1">Second message bubble</div>
          </div>
        </div>
        <script>
          const row = document.getElementById("row-0");
          const bar = document.getElementById("bar");
          row.addEventListener("pointerenter", () => { bar.classList.remove("fading"); bar.classList.add("shown"); });
          row.addEventListener("pointerleave", () => {
            bar.classList.remove("shown");
            bar.classList.add("fading");
            bar.addEventListener("transitionend", () => bar.classList.remove("fading"), { once: true });
          });
        </script>`,
      );
      assert.equal(result.measures.tooltipOverlaps, 0, JSON.stringify(result.findings));
      const shifts = result.findings.filter((f) => f.measure === "fadeRowShifts");
      assert.ok(shifts.some((f) => f.element === "div#row-1" && Math.abs(f.measurements.dy) >= 24), JSON.stringify(shifts));
    });
  });
}
