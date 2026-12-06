import assert from "node:assert/strict";
import { test } from "node:test";
import { familyDriftAction } from "./family-drift.mjs";

test("upstream drift warns on a pull request that does not change the family copy or sync", () => {
  assert.equal(familyDriftAction({ event: "pull_request", changedFiles: ["README.md"] }), "warn");
});

test("upstream drift fails on a pull request that changes the family copy or sync", () => {
  for (const file of [
    ".github/workflows/sync-brand.yml",
    ".github/workflows/sync-brand-on-drift.yml",
    "site/scripts/brand.test.mjs",
    "site/scripts/family-drift.mjs",
    "site/scripts/family-drift.test.mjs",
    "site/scripts/sync-family.mjs",
    "site/src/family.json",
  ]) {
    assert.equal(familyDriftAction({ event: "pull_request", changedFiles: [file] }), "fail", file);
  }
});

test("upstream drift fails on main and in Release", () => {
  assert.equal(familyDriftAction({ event: "push", changedFiles: [] }), "fail");
  assert.equal(familyDriftAction({ event: "workflow_dispatch", changedFiles: [], strict: true }), "fail");
});

test("upstream drift fails closed when the pull request diff cannot be read", () => {
  assert.equal(familyDriftAction({ event: "pull_request", changedFiles: null }), "fail");
});
