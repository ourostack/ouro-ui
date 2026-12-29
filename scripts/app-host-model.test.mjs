import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { newAppHostModel, stepAppHostModel } from "../registry/ouro/lib/ouro/app-host-model.ts";
import { scriptTestFiles } from "./script-tests.mjs";
import {
  APP_HOST_VERSION,
  JOB_ERRORS_BY_KIND,
  STORE_JOBS,
  messageProblems,
  parseAppHostJson,
  replyProblems,
  replyTreeProblems,
  stringifyAppHostJson,
} from "../test/fixtures/app-host/core-v1.17.25/src/app-host.mts";
import { screenCatalog, screenEventProblems } from "../test/fixtures/app-host/core-v1.17.25/src/screen.mts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const base = "test/fixtures/app-host";
const casesPath = `${base}/core-v1.17.25.cases.json`;
const pins = {
  [casesPath]: "cffbbfd057e7b88e3195a24da7fa06176ec5a27571461564078a26dc7dc6b5f0",
  [`${base}/core-v1.17.25/src/app-host.mts`]: "a0f6c809bbb3ad259b031247ce9480d1453a7248c83df8fc9efd3e22547eeca5",
  [`${base}/core-v1.17.25/src/composed.mts`]: "0de7ee4ffba7f358056fa07e24b06d000bb26eb8bebb4ce6b022cbacb9795c42",
  [`${base}/core-v1.17.25/src/screen.mts`]: "1319043361d1d82404344f79f741591bd1daec03859b9a08a7cac8ba6802053b",
};
const cases = parseAppHostJson(readFileSync(join(root, casesPath), "utf8"));
const protocol = {
  version: APP_HOST_VERSION,
  storeJobs: STORE_JOBS,
  jobKinds: Object.keys(JOB_ERRORS_BY_KIND),
  makeCatalog: screenCatalog,
  checkMessage: messageProblems,
  checkReplyPart: replyProblems,
  checkReplyTree: replyTreeProblems,
  checkEvent: screenEventProblems,
  stringifyJson: stringifyAppHostJson,
};

function visible(effects) {
  return effects.map((effect) => {
    const visibleEffect = { ...effect };
    delete visibleEffect.generation;
    return effect.type === "report" ? { type: "report" } : visibleEffect;
  });
}

function replayEveryCase() {
  const failures = [];
  for (const example of cases.cases) {
    let host = newAppHostModel(protocol, cases.parts);
    for (const [index, step] of example.steps.entries()) {
      const result = stepAppHostModel(host, step.input, protocol);
      if (result.effects.some((effect) =>
        effect.type === "report" && effect.reason === "invalid input or protocol data")) {
        failures.push(`${example.id}[${index}].internal-exception`);
      }
      const effects = visible(result.effects);
      if (stringifyAppHostJson(effects) !== stringifyAppHostJson(step.expect.effects)) failures.push(`${example.id}[${index}].effects`);
      for (const [key, expected] of Object.entries(step.expect.state ?? {})) {
        if (stringifyAppHostJson(result.host[key]) !== stringifyAppHostJson(expected)) failures.push(`${example.id}[${index}].state.${key}`);
      }
      host = result.host;
    }
  }
  return failures;
}

test("the repository's PR script-test runner selects the replay", () => {
  assert.ok(scriptTestFiles().includes("scripts/app-host-model.test.mjs"));
});

test("app-host model replays every case from core v1.17.25", () => {
  for (const [path, expected] of Object.entries(pins)) {
    const actual = createHash("sha256").update(readFileSync(join(root, path))).digest("hex");
    assert.equal(actual, expected, `${path} must stay byte-for-byte pinned to core v1.17.25`);
  }

  assert.equal(cases.version, "1.0.0");
  assert.equal(cases.cases.length, 116);
  assert.equal(cases.cases.reduce((total, item) => total + item.steps.length, 0), 836);
  assert.equal(new Set(cases.cases.map((item) => item.id)).size, cases.cases.length);

  const failures = replayEveryCase();
  assert.deepEqual(failures, [], failures.length
    ? `Every case ran; mismatches: ${[...new Set(failures.map((failure) => failure.split("[")[0]))].join(", ")}\n${failures.join("\n")}`
    : undefined);
});

test("generic messages reject protocol messages that need dedicated host inputs", () => {
  const host = newAppHostModel(protocol, cases.parts);
  for (const type of ["event", "answer", "start", "errand"]) {
    const result = stepAppHostModel(host, { type: "message", message: { v: 1, now: 1, type } }, protocol);
    assert.equal(result.effects[0]?.type, "report", `generic ${type} must be rejected`);
    assert.deepEqual(result.host, host, `generic ${type} must not change host state`);
  }

  const nullMessage = stepAppHostModel(host, { type: "message", message: null }, protocol);
  assert.equal(nullMessage.effects[0]?.type, "report", "a null generic message must be reported");
  assert.deepEqual(nullMessage.host, host);
});

test("invalid timestamps and clock durations are reported before transition work", () => {
  const host = newAppHostModel(protocol, cases.parts);
  const invalidInputs = [
    { type: "lock-busy", now: Number.NaN },
    { type: "message", message: { v: 1, now: Number.MAX_SAFE_INTEGER + 1, type: "life", state: "background" } },
    { type: "clock", now: 1n << 63n, ran: 1, start: {} },
    { type: "clock", now: 1, ran: -1, start: {} },
    { type: "clock", now: 1, ran: 0.5, start: {} },
    { type: "clock", now: 1, ran: Number.MAX_SAFE_INTEGER + 1, start: {} },
  ];
  for (const input of invalidInputs) {
    const result = stepAppHostModel(host, input, protocol);
    assert.equal(result.effects[0]?.type, "report", `${input.type} must reject unsafe time values`);
    assert.deepEqual(result.host, host, `${input.type} must not change host state`);
  }
});

test("malformed inbox and store entries are reported without throwing", () => {
  const host = newAppHostModel(protocol, cases.parts);
  const opening = cases.cases.flatMap((example) => example.steps)
    .map((step) => step.input)
    .find((input) => input.type === "open" && input.lock === "acquired");
  assert.ok(opening);

  const cyclic = {};
  cyclic.self = cyclic;
  const invalidInputs = [
    { type: "inbox-arrived", now: 1, entry: { id: "", value: null } },
    { type: "inbox-arrived", now: 1, entry: { id: "cycle", value: cyclic } },
    { ...opening, store: { ...opening.store, inbox: [null] } },
    { ...opening, store: { ...opening.store, revision: -1 } },
    { ...opening, start: { ...opening.start, link: "app:recipe" }, keepAs: 7 },
    { ...opening, start: { ...opening.start, link: "app:recipe" }, keepAs: "   " },
    { ...opening, store: { ...opening.store, inbox: [{ id: "duplicate", value: null }, { id: "duplicate", value: false }] } },
  ];
  for (const input of invalidInputs) {
    let result;
    assert.doesNotThrow(() => {
      result = stepAppHostModel(host, input, protocol);
    });
    assert.equal(result.effects[0]?.type, "report", "malformed persisted values must be reported");
    assert.deepEqual(result.host, host, "malformed persisted values must not change host state");
  }
});

test("link and push messages require a non-empty string keepAs id", () => {
  const host = newAppHostModel(protocol, cases.parts);
  for (const change of ["link", "push"]) {
    for (const keepAs of [7, "   "]) {
      const result = stepAppHostModel(host, {
        type: "message",
        message: { v: 1, now: 1, type: "device", change, value: change === "link" ? "app:recipe" : {} },
        keepAs,
      }, protocol);
      assert.equal(result.effects[0]?.type, "report", `${change} must reject ${JSON.stringify(keepAs)}`);
      assert.deepEqual(result.host, host);
    }
  }
});
