import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { webkit } from "playwright";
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
    assert.ok(finding.pixels > 0 && finding.element && finding.scheme && finding.scale === 1);
    if (finding.crop) assert.ok(existsSync(join(out, finding.crop)), finding.crop);
  }
  assert.equal(status, report.findings.length > 0 ? 1 : 0, output);
});
