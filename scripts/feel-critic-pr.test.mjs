import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { URL } from "node:url";
import { parse } from "yaml";
import { changedFiles, changedPages, prepareFrames } from "../feel/critic/pr-frames.mjs";
import { scratchDir } from "./scratch.mjs";

test("critic capture selects changed component pages once and ignores unrelated files", () => {
  assert.deepEqual(changedPages([
    "registry/ouro/components/ouro/button/button.tsx",
    "registry/ouro/components/ouro/button/button.test.tsx",
    "registry/ouro/components/ouro/toast/toast.tsx",
    "registry/ouro/components/ouro/checkbox/checkbox.tsx",
    "site/src/docs/demos/dialog.demo.tsx",
    "scripts/workflows.test.mjs",
  ], (folder) => ({ button: ["button"], toast: ["toaster"], checkbox: ["checkbox", "checkbox-group"] })[folder]),
  ["button", "checkbox", "checkbox-group", "dialog", "toaster"]);
});

test("critic capture launches Chromium through the unattended browser helper", () => {
  const source = readFileSync(new URL("../feel/critic/pr-frames.mjs", import.meta.url), "utf8");
  assert.match(source, /import \{ launchBrowser \} from "\.\.\/\.\.\/scripts\/chromium-launch\.mjs"/);
  assert.match(source, /await launchBrowser\(chromium\)/);
});

test("critic capture compares the pull request with its merge base", () => {
  const root = scratchDir("critic-pr-diff");
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: "pipe" }).trim();
  git("init");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.invalid");
  writeFileSync(join(root, "initial"), "initial");
  git("add", ".");
  git("commit", "-m", "initial");
  git("branch", "feature");
  writeFileSync(join(root, "base-only"), "base");
  git("add", ".");
  git("commit", "-m", "base");
  const base = git("rev-parse", "HEAD");
  git("checkout", "feature");
  writeFileSync(join(root, "feature-only"), "feature");
  git("add", ".");
  git("commit", "-m", "feature");
  assert.deepEqual(changedFiles(base, "HEAD", root).filter(Boolean), ["feature-only"]);
});

test("critic accepts only bounded regular PNG frames from the capture artifact", () => {
  const root = scratchDir("critic-pr");
  const source = join(root, "source");
  const out = join(root, "out");
  mkdirSync(source);
  writeFileSync(join(source, "button.png"), Buffer.from("89504e470d0a1a0a", "hex"));
  writeFileSync(join(source, "fake.png"), "not a PNG");
  writeFileSync(join(source, "bad name.png"), Buffer.from("89504e470d0a1a0a", "hex"));
  symlinkSync(join(source, "button.png"), join(source, "link.png"));
  assert.equal(prepareFrames(source, out), 1);
  assert.deepEqual(readFileSync(join(out, "button", "1.png")), Buffer.from("89504e470d0a1a0a", "hex"));
});

test("the PR critic captures without secrets and reviews on the default branch without gating", () => {
  const capture = parse(readFileSync(new URL("../.github/workflows/feel-critic-capture.yml", import.meta.url), "utf8"));
  const critic = parse(readFileSync(new URL("../.github/workflows/feel-critic.yml", import.meta.url), "utf8"));
  const required = JSON.parse(readFileSync(new URL("../.github/required-checks.json", import.meta.url), "utf8"));
  assert.ok(Object.hasOwn(capture.on, "pull_request"));
  assert.deepEqual(critic.on.workflow_run, { workflows: ["Feel critic capture"], types: ["completed"] });
  assert.equal(capture.jobs.capture["continue-on-error"], true);
  assert.equal(critic.jobs.critic["continue-on-error"], true);
  assert.match(critic.jobs.critic.if, /head_repository\.full_name == github\.repository/);
  assert.equal(capture.permissions.contents, "read");
  assert.equal(critic.permissions.contents, "read");
  assert.doesNotMatch(JSON.stringify(capture), /secrets\.|pull_request_target/);
  assert.doesNotMatch(JSON.stringify(critic), /pull_request_target/);
  assert.ok(!required.includes("Feel critic") && !required.includes("capture") && !required.includes("critic"));
  const steps = critic.jobs.critic.steps;
  const checkout = steps.find((step) => step.uses?.startsWith("actions/checkout@"));
  assert.equal(checkout.with.ref, undefined);
  assert.equal(checkout.with.repository, undefined);
  assert.match(capture.jobs.capture.steps.find((step) => step.name === "Capture changed component pages").run, /set -euo pipefail/);
  assert.ok(steps.some((step) => step.run?.includes("pr-frames.mjs prepare")));
  assert.ok(steps.some((step) => step.run?.includes("critic.mts") && step.env?.COPILOT_GITHUB_TOKEN));
  assert.ok(steps.some((step) => step.uses?.startsWith("actions/upload-artifact@") && step.with.path.includes("feel-critic-report")));
});
