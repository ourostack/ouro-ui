import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { URL } from "node:url";
import { compareScreens, journeyProblems } from "../test/fixtures/same-screen/ouro-same-screen.mts";

// Core's same-screen comparison, its cases and the list journey, vendored from core by hash (test/fixtures/same-screen/core.json).
// Web's live reading of the journey is compared with its recorded one by test/same-screen.test.tsx.
const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root));
const core = JSON.parse(read("test/fixtures/same-screen/core.json"));

test("the same-screen files are byte for byte the ones core.json pins from core's release", () => {
  for (const [path, pin] of Object.entries(core.files)) {
    const sha = createHash("sha256").update(read(path)).digest("hex");
    assert.equal(sha, pin.sha256, `${path} differs from ${core.coreTag}'s ${pin.from}. Fix: copy it from that release again, never edit it.`);
  }
});

test("core's comparison gives every same-screen case its differences and its unused allowances", () => {
  const { tolerance, cases } = JSON.parse(read("test/fixtures/same-screen/same-screen.cases.json"));
  assert.equal(tolerance, 2);
  assert.ok(cases.length > 0);
  for (const testCase of cases) {
    const verdict = compareScreens(testCase.web, testCase.native, testCase.allow, testCase.today);
    assert.deepEqual(verdict, { differences: testCase.differences, unused: testCase.unused ?? [] }, testCase.why);
  }
});

test("the list journey is one core's comparison can run", () => {
  assert.deepEqual(journeyProblems(JSON.parse(read("test/fixtures/same-screen/list.journey.json"))), []);
});
