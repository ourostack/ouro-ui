import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { webkit } from "playwright";
import {
  gapBetweenBoxes,
  judgeHoverBridge,
  probeHoverBridgeOnPage,
} from "../feel/checks/hover-bridge.ts";

const VIEWPORT = { width: 360, height: 220 };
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

async function runHoverBridgeFixture(name, scale, html, specOverrides = {}) {
  const page = await browser.newPage({ viewport: VIEWPORT, deviceScaleFactor: scale });
  try {
    await page.setContent(`<!doctype html><style>*{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;background:#f4f4f6;font:14px/1.4 sans-serif}</style>${html}`);
    const obs = await probeHoverBridgeOnPage(
      page,
      {
        id: `fixture#${name}`,
        targetSelector: "#target",
        triggerSelector: "#trigger",
        ...specOverrides,
      },
      { webkitOnMac: process.platform === "darwin" },
    );
    const result = judgeHoverBridge([obs]);
    if (proofDir) {
      // Capture at hovered-target state so visual proof shows target, gap/bridge, and trigger.
      if (obs.targetBox) {
        await page.mouse.move(obs.targetBox.x + obs.targetBox.width / 2, obs.targetBox.y + obs.targetBox.height / 2);
        await page.evaluate(
          () => new Promise((done) => globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(done))),
        );
      }
      writeFileSync(join(proofDir, `hover-bridge-${name}-${scale}x.png`), await page.screenshot({ animations: "disabled", caret: "hide" }));
    }
    return { obs, result };
  } finally {
    await page.close();
  }
}

describe("Ouro Feel hover bridge: geometry and missing-data controls", () => {
  test("computes inside vs outside gap geometry and reports unmeasured for missing, unrevealed, or incomplete data", () => {
    const inside = gapBetweenBoxes({ x: 20, y: 20, width: 160, height: 48 }, { x: 140, y: 30, width: 28, height: 28 });
    assert.equal(inside.placement, "inside");
    assert.equal(inside.gapPx, 0);

    const outside = gapBetweenBoxes({ x: 20, y: 20, width: 160, height: 48 }, { x: 196, y: 30, width: 28, height: 28 });
    assert.equal(outside.placement, "outside");
    assert.equal(outside.gapPx, 16);

    const empty = judgeHoverBridge([]);
    assert.deepEqual(empty.measures, {});
    assert.match(empty.unmeasured.hoverBridgeGaps, /no hover-bridge/);
    assert.match(empty.unmeasured.unreachableTriggers, /no hover-bridge/);

    const missingTarget = judgeHoverBridge([
      { id: "m", targetBox: null, triggerBox: null, revealedOnTargetHover: false, corridorSamples: [] },
    ]);
    assert.deepEqual(missingTarget.measures, {});
    assert.match(missingTarget.unmeasured.hoverBridgeGaps, /missing or not visible/);

    const neverRevealed = judgeHoverBridge([
      {
        id: "nr",
        targetBox: { x: 20, y: 20, width: 140, height: 44 },
        triggerBox: null,
        revealedOnTargetHover: false,
        corridorSamples: [],
      },
    ]);
    assert.equal(neverRevealed.measures.hoverBridgeGaps, undefined);
    assert.match(neverRevealed.unmeasured.hoverBridgeGaps, /did not become visibly painted/);
    assert.match(neverRevealed.unmeasured.unreachableTriggers, /not exercised/);
  });
});

for (const scale of SCALES) {
  describe(`Ouro Feel hover bridge in WebKit at ${scale}x`, () => {
    test(`trigger inside painted target passes both pointer corridor and keyboard reachability at ${scale}x`, async () => {
      const { result } = await runHoverBridgeFixture(
        "good-inside",
        scale,
        `<style>
          #target { position:relative; margin:72px 40px; width:190px; height:52px; border-radius:14px; background:#fff; padding:14px; }
          #trigger { position:absolute; right:10px; top:12px; width:28px; height:28px; opacity:0; pointer-events:none; border-radius:6px; border:1px solid #cbd5e1; background:#f8fafc; }
          #target:hover #trigger, #target:focus-within #trigger { opacity:1; pointer-events:auto; }
        </style>
        <div id="target" tabindex="0">Message bubble<button id="trigger" type="button">⋮</button></div>`,
      );
      assert.equal(result.measures.hoverBridgeGaps, 0, JSON.stringify(result.findings));
      assert.equal(result.measures.unreachableTriggers, 0, JSON.stringify(result.findings));
      assert.equal(result.summaries[0].placement, "inside");
      assert.equal(result.summaries[0].gapPx, 0);
    });

    test(`trigger outside painted target with a working hover bridge and keyboard reveal passes at ${scale}x`, async () => {
      const { result } = await runHoverBridgeFixture(
        "good-outside-bridged",
        scale,
        `<style>
          .row { position:relative; display:inline-flex; align-items:center; margin:72px 40px; }
          #target { width:168px; height:48px; border-radius:14px; background:#fff; padding:12px; border:1px solid #d4d4d8; }
          #trigger { position:relative; margin-left:16px; width:30px; height:30px; border-radius:8px; border:1px solid #cbd5e1; background:#fff; opacity:0; pointer-events:none; }
          /* Transparent hover bridge spans the 16px gap between painted target and trigger */
          #trigger::before { content:""; position:absolute; left:-20px; top:-6px; bottom:-6px; width:20px; }
          .row:hover #trigger, .row:focus-within #trigger { opacity:1; pointer-events:auto; }
        </style>
        <div class="row" id="host" tabindex="0">
          <div id="target">Painted bubble</div>
          <button id="trigger" type="button">⋮</button>
        </div>`,
        { focusHostSelector: "#host" },
      );
      assert.equal(result.measures.hoverBridgeGaps, 0, JSON.stringify(result.findings));
      assert.equal(result.measures.unreachableTriggers, 0, JSON.stringify(result.findings));
      assert.equal(result.summaries[0].placement, "outside");
      assert.ok(result.summaries[0].gapPx >= 15, JSON.stringify(result.summaries[0]));
      assert.equal(result.summaries[0].corridorSurvived, true);
      assert.equal(result.summaries[0].arrivalHit, true);
      assert.equal(result.summaries[0].keyboardReached, true);
    });

    test(`trigger outside painted target with a dead gap and no hover bridge fails hoverBridgeGaps at ${scale}x`, async () => {
      const { result } = await runHoverBridgeFixture(
        "bad-dead-gap",
        scale,
        `<style>
          .wrap { position:relative; margin:72px 40px; width:240px; height:52px; }
          #target { position:absolute; left:0; top:0; width:168px; height:48px; border-radius:14px; background:#fff; padding:12px; border:1px solid #d4d4d8; }
          #trigger { position:absolute; left:184px; top:9px; width:30px; height:30px; border-radius:8px; border:1px solid #cbd5e1; background:#fff; opacity:0; pointer-events:none; }
          #target:hover + #trigger, #trigger:hover, .wrap:focus-within #trigger { opacity:1; pointer-events:auto; }
        </style>
        <div class="wrap" id="host" tabindex="0">
          <div id="target">Painted bubble</div>
          <button id="trigger" type="button">⋮</button>
        </div>`,
        { focusHostSelector: "#host" },
      );
      assert.equal(result.measures.hoverBridgeGaps, 1, JSON.stringify(result));
      assert.equal(result.findings[0].kind, "corridor-dismissed");
      assert.equal(result.findings[0].placement, "outside");
      assert.ok(result.findings[0].measurements.gapPx >= 15);
      // Keyboard still works via .wrap:focus-within, demonstrating separation between hover bridge and keyboard checks.
      assert.equal(result.measures.unreachableTriggers, 0, JSON.stringify(result.findings));
    });

    test(`trigger outside painted target with hover bridge but hover-only visibility fails unreachableTriggers at ${scale}x`, async () => {
      const { result } = await runHoverBridgeFixture(
        "bad-keyboard-only-hover",
        scale,
        `<style>
          .row { position:relative; display:inline-flex; align-items:center; margin:72px 40px; }
          #target { width:168px; height:48px; border-radius:14px; background:#fff; padding:12px; border:1px solid #d4d4d8; }
          #trigger { position:relative; margin-left:14px; width:30px; height:30px; border-radius:8px; border:1px solid #cbd5e1; background:#fff; display:none; }
          #trigger::before { content:""; position:absolute; left:-18px; top:-6px; bottom:-6px; width:18px; }
          .row:hover #trigger { display:inline-flex; align-items:center; justify-content:center; }
        </style>
        <div class="row" id="host" tabindex="0">
          <div id="target">Painted bubble</div>
          <button id="trigger" type="button">⋮</button>
        </div>`,
        { focusHostSelector: "#host" },
      );
      assert.equal(result.measures.hoverBridgeGaps, 0, JSON.stringify(result.findings));
      assert.equal(result.measures.unreachableTriggers, 1, JSON.stringify(result.findings));
      assert.equal(result.findings[0].kind, "keyboard-not-revealed");
    });

    test(`trigger that remains visible across corridor but blocks pointer hits on arrival fails arrival-not-hittable at ${scale}x`, async () => {
      const { result } = await runHoverBridgeFixture(
        "bad-not-hittable",
        scale,
        `<style>
          .row { position:relative; display:inline-flex; align-items:center; margin:72px 40px; }
          #target { width:168px; height:48px; border-radius:14px; background:#fff; padding:12px; border:1px solid #d4d4d8; }
          #trigger { margin-left:14px; width:30px; height:30px; border-radius:8px; border:1px solid #cbd5e1; background:#fff; opacity:0; pointer-events:none; }
          .row:hover #trigger, .row:focus-within #trigger { opacity:1; }
        </style>
        <div class="row" id="host" tabindex="0">
          <div id="target">Painted bubble</div>
          <button id="trigger" type="button">⋮</button>
        </div>`,
        { focusHostSelector: "#host" },
      );
      assert.equal(result.measures.hoverBridgeGaps, 1, JSON.stringify(result));
      assert.equal(result.findings[0].kind, "arrival-not-hittable");
    });
  });
}
