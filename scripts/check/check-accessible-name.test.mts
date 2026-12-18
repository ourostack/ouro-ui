import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { chromium } from "playwright";
import { nameFault, nameProblems, type NameProblem } from "../../registry/ouro/check/ouro-accessible-name.mts";
import { check } from "../../registry/ouro/check/run.ts";
import { dir, fixtures, page, quiet, root, site } from "./kit.mts";

// Part of Ouro check's Node side tests; scripts/check.test.mjs runs every file here under Node's coverage.

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

interface CorePin {
  repository: string;
  coreTag: string;
  files: Record<string, { from: string; sha256: string }>;
}

interface NameCase {
  why: string;
  name: string;
  visible?: string;
  problems: NameProblem[];
}

describe("accessible-name vendored from core", () => {
  test("matches core.json's SHA-256 pins byte for byte and passes every core conformance case", () => {
    const core = JSON.parse(readFileSync(join(root, "test/fixtures/accessible-name/core.json"), "utf8")) as CorePin;
    for (const [path, pin] of Object.entries(core.files)) {
      const content = readFileSync(join(root, path), "utf8");
      assert.equal(sha256(content), pin.sha256, `${path} differs from ${core.repository} ${core.coreTag} (${pin.from})`);
    }
    const vector = JSON.parse(readFileSync(join(root, "test/fixtures/accessible-name/accessible-names.cases.json"), "utf8")) as { version: string; cases: NameCase[] };
    assert.ok(vector.cases.length > 0);
    for (const entry of vector.cases) {
      assert.deepEqual(nameProblems(entry.name, entry.visible), entry.problems, `${entry.why} (${JSON.stringify(entry.name)})`);
      const fault = nameFault(entry.name, entry.visible);
      if (entry.problems.length === 0) assert.equal(fault, undefined, entry.why);
      else assert.equal(typeof fault, "string", entry.why);
    }
  });
});

describe("Ouro check: accessible-name", () => {
  test("reports empty, multi-line, symbol-only, machine-id and mismatched names on controls and pictures, and passes valid ones", async () => {
    const folder = site("accessible-name", {
      "fail.html": readFileSync(join(fixtures, "accessible-name-fail.html"), "utf8"),
      "pass.html": readFileSync(join(fixtures, "accessible-name-pass.html"), "utf8"),
      "all-kinds.html": page(
        `<button id="empty"><svg aria-hidden="true" width="16" height="16"></svg></button>` +
        `<button id="multiline" aria-label="Save&#10;changes">Save changes</button>` +
        `<button id="symbol" aria-label="👍">👍</button>` +
        `<button id="guid" aria-label="Run 9fceb02">Run</button>` +
        `<button id="mismatch" aria-label="Remove">Delete</button>` +
        `<img id="no-alt" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="40" height="40">` +
        `<button id="allowed" data-ouro-allow="accessible-name" data-ouro-allow-why="example of raw symbol" aria-label="×">×</button>`,
      ),
    });
    const result = await check({
      targets: [folder],
      out: dir("accessible-name"),
      sizes: [[390, 844]],
      themes: ["light"],
      axe: false,
      measured: false,
      chromium,
      log: quiet,
    });
    const byPage = (p: string) => result.findings.filter((f) => f.page === p && f.rule === "accessible-name");
    assert.equal(byPage("/pass.html").length, 0);
    assert.equal(byPage("/fail.html").length, 3);
    const kinds = byPage("/all-kinds.html");
    assert.deepEqual(
      kinds.map((f) => f.element.split(" ")[0]),
      ["button#empty", "button#multiline", "button#symbol", "button#guid", "button#mismatch", "img#no-alt"],
    );
    assert.match(kinds[0]!.detail, /is empty/);
    assert.match(kinds[1]!.detail, /breaks the line/);
    assert.match(kinds[2]!.detail, /holds no letter or number/);
    assert.match(kinds[3]!.detail, /holds a hex id/);
    assert.match(kinds[4]!.detail, /leaves out "Delete"/);
    assert.match(kinds[5]!.detail, /picture's accessible name is empty/);
  });

  test("judges controls inside a popup the walk opens", async () => {
    const folder = site("accessible-name-popup", {
      "index.html": page(
        `<button id="open" aria-haspopup="menu" aria-expanded="false" onclick="const m=document.getElementById('m');const open=m.hidden;m.hidden=!open;this.setAttribute('aria-expanded',String(open));">Actions</button>` +
        `<div id="m" role="menu" hidden><button id="bad" role="menuitem" aria-label="×">×</button></div>`,
        `<style>button{padding:8px 16px;border:1px solid #767676;border-radius:8px;background:#fff;color:#111}button:focus-visible{outline:2px solid #2459d6;outline-offset:2px}</style>`,
      ),
    });
    const result = await check({
      targets: [folder],
      out: dir("accessible-name-popup"),
      sizes: [[1440, 900]],
      themes: ["light"],
      axe: false,
      measured: true,
      chromium,
      log: quiet,
    });
    const found = result.findings.filter((f) => f.rule === "accessible-name");
    assert.equal(found.length, 1);
    assert.match(found[0]!.element, /^opening button#open "Actions": button#bad\b/);
    assert.match(found[0]!.detail, /holds no letter or number/);
  });
});
