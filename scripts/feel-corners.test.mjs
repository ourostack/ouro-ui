import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { webkit } from "playwright";
import { gaps } from "../feel/gaps.mts";
import { stateCss } from "../feel/fixture/states.ts";
import { fallbackCss } from "../test/squircle-fallback.ts";
import { scratchDir } from "./scratch.mjs";

const corners = (...args) => {
  // The measure opens Playwright's WebKit; importing it here also runs this file where CI has browsers (scripts/shard.mjs).
  assert.ok(existsSync(webkit.executablePath()), `Playwright's WebKit is not installed at ${webkit.executablePath()}: run pnpm exec playwright install webkit.`);
  const out = scratchDir("feel-corners-");
  const run = spawnSync(process.execPath, ["feel/corners.mts", "--story", "button/Playground", "--scale", "1", "--out", out, ...args], { encoding: "utf8" });
  return { status: run.status, output: run.stdout + run.stderr, out, report: existsSync(join(out, "corners-report.json")) ? JSON.parse(readFileSync(join(out, "corners-report.json"), "utf8")) : undefined };
};

test("Ouro Feel's corner page draws hover, focus and active as classes, so a host with no pointer pictures them", () => {
  const css = ".b:hover{color:red}.b:focus-visible{outline:1px}.b:focus{outline:2px}.b:focus-within{outline:3px}.b:active{scale:.9}";
  assert.equal(stateCss(css, "hover"), ".b.ouro-feel-hover{color:red}.b:focus-visible{outline:1px}.b:focus{outline:2px}.b:focus-within{outline:3px}.b:active{scale:.9}");
  assert.equal(stateCss(css, "focus"), ".b:hover{color:red}.b.ouro-feel-focus{outline:1px}.b.ouro-feel-focus{outline:2px}.b:focus-within{outline:3px}.b:active{scale:.9}");
  assert.equal(stateCss(css, "active"), ".b.ouro-feel-hover{color:red}.b:focus-visible{outline:1px}.b:focus{outline:2px}.b:focus-within{outline:3px}.b.ouro-feel-active{scale:.9}");
  assert.equal(stateCss(css, "rest"), css);
  assert.equal(stateCss(css, "disabled"), css);
});

test("Ouro Feel's corner page forces the squircle fallback as an engine without corner-shape reads the stylesheet", () => {
  const css = fallbackCss("@supports (corner-shape: squircle){.a{x:1}}@supports not (corner-shape:squircle){.a{y:1}}");
  assert.match(css, /@supports \(ouro-native-corner-shape: squircle\)\{\.a\{x:1\}\}@supports not \(ouro-native-corner-shape: squircle\)/);
  assert.match(css, /corner-shape: round !important/);
});

test("Ouro Feel's corner measure sees no difference between two pictures of the same corners, so every difference it reports is paint", { timeout: 300_000 }, () => {
  const { status, output, report } = corners("--noise-check");
  assert.ok(report, output);
  assert.ok(report.measured > 0, "it measured squircle corners");
  assert.deepEqual(report.findings, []);
  assert.equal(status, 0, output);
});

test("Ouro Feel's corner measure names each differing corner's story, element, state, scheme and scale, with its crop, and fails on any", { timeout: 300_000 }, () => {
  const { status, output, out, report } = corners();
  assert.ok(report, output);
  assert.ok(report.measured > 0, "it measured squircle corners");
  for (const finding of report.findings) {
    assert.equal(finding.story, "button/Playground");
    assert.ok(["tl", "tr", "br", "bl"].includes(finding.corner));
    assert.ok(["rest", "hover", "focus", "active", "disabled"].includes(finding.state));
    assert.ok(finding.gaps > 0 && finding.pixels >= finding.gaps / 2 && finding.element && finding.scheme && finding.scale === 1);
    if (finding.crop) assert.ok(existsSync(join(out, finding.crop)), finding.crop);
  }
  assert.equal(status, report.findings.length > 0 ? 1 : 0, output);
});

test("Ouro Feel's gap count ignores an edge one pixel off and the antialiasing along a curve, and counts a line a pixel wide, background inside the edge and an edge two pixels off", () => {
  const size = 12;
  // A blue fill whose right edge sits at `edge`, with `ramp` a half-blue column at the edge, like an antialiased curve.
  const picture = ({ edge, ramp = false, seam = -1, hole = false }) => {
    const data = new Uint8Array(size * size * 4).fill(255);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const o = (y * size + x) * 4;
        const blue = x < edge && x !== seam && !(hole && x > 3 && x < 7 && y > 3 && y < 7);
        const half = ramp && x === edge;
        if (blue || half) data.set(half ? [128, 128, 255] : [0, 0, 255], o);
      }
    }
    return { data, width: size, height: size };
  };
  const box = { x: 0, y: 0, width: size, height: size };
  const count = (a, b) => gaps(a, b, box, box, 8);
  assert.equal(count(picture({ edge: 8 }), picture({ edge: 8 })), 0, "the same picture");
  assert.equal(count(picture({ edge: 8 }), picture({ edge: 9 })), 0, "an edge one pixel off");
  assert.equal(count(picture({ edge: 8 }), picture({ edge: 8, ramp: true })), 0, "antialiasing at the edge");
  assert.ok(count(picture({ edge: 8 }), picture({ edge: 8, seam: 4 })) > 0, "a line one pixel wide across the fill");
  assert.ok(count(picture({ edge: 8 }), picture({ edge: 8, hole: true })) > 0, "background inside the edge");
  assert.ok(count(picture({ edge: 8 }), picture({ edge: 10 })) > 0, "an edge two pixels off");
});
