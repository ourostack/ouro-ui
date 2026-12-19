import assert from "node:assert/strict";
import { test } from "node:test";
import { expectedReads, incidentProblems, proofProblems, typeErrors } from "./release-proof.mjs";

const PIN = "a".repeat(40);
const CANDIDATE = "c".repeat(40);
const ERROR = "src/components/ouro/model-picker/model-picker.tsx(556,26): error TS2322: Type 'string | null' is not assignable to type 'string | undefined'.";
const incident = { issue: 6855, pin: "v1.0.0", sha: PIN, baseUi: "1.10.0", errors: [ERROR] };
const registry = {
  items: [
    { name: "ouro-base", type: "registry:item", files: [{ path: "registry/ouro/theme/ouro-base.css" }] },
    { name: "button", type: "registry:ui", files: [{ path: "registry/ouro/components/ouro/button/button.tsx" }], registryDependencies: ["ourostack/ouro-ui/lib-cn#x", "https://example.com/other.json"] },
    { name: "lib-cn", type: "registry:lib", files: [{ path: "registry/ouro/lib/ouro/cn.ts" }] },
  ],
};
const reads = (sha) => [...expectedReads(registry, ["ouro-base", "button"], sha)].map((url) => `200 ${url}`).join("\n");

/** One arm's evidence as install-test.sh leaves it, with `change` applied. */
function arm(sha, { exit, stage, tsc, runtime }, change = {}) {
  const files = { refs: `before ${sha}\nafter ${sha}\n`, items: "ouro-base\nbutton\n", fetches: `${reads(sha)}\n`, "base-ui": "1.10.0\n", exit: `${exit}\n`, stage: `${stage}\n`, tsc, runtime, ...change };
  return (name) => files[name];
}
const pinArm = (change) => arm(PIN, { exit: 2, stage: "tsc", tsc: `${ERROR}\n`, runtime: undefined }, change);
const candidateArm = (change) => arm(CANDIDATE, { exit: 0, stage: "passed", tsc: "", runtime: "install check: shadcn app passes (runtime)\nNo test files found\n" }, change);
const proof = ({ pin = {}, candidate = {}, record = incident } = {}) =>
  proofProblems({ incident: record, pin: "v1.0.0", pinSha: PIN, candidateSha: CANDIDATE, readPin: pinArm(pin), readCandidate: candidateArm(candidate), pinRegistry: registry, candidateRegistry: registry });

test("an incident record applies only to its own pin, at the commit the pin names, with a version and type errors", () => {
  assert.deepEqual(incidentProblems(incident, "v1.0.0", PIN), []);
  assert.match(incidentProblems(incident, "v1.0.1", PIN).join("\n"), /is for v1\.0\.0, not the pin v1\.0\.1/);
  assert.match(incidentProblems(incident, "v1.0.0", "b".repeat(40)).join("\n"), /is not v1\.0\.0's b{40}/);
  assert.match(incidentProblems({ ...incident, issue: 0 }, "v1.0.0", PIN).join("\n"), /names no issue/);
  assert.match(incidentProblems({ ...incident, baseUi: "^1.10.0" }, "v1.0.0", PIN).join("\n"), /no exact @base-ui\/react version/);
  for (const errors of [[], ["build failed"]]) assert.match(incidentProblems({ ...incident, errors }, "v1.0.0", PIN).join("\n"), /no type errors/);
  assert.match(incidentProblems(undefined, "v1.0.0", PIN).join("\n"), /names no issue/);
});

test("a proof passes when the pin fails with exactly the recorded errors and the candidate passes cleanly, each read whole at its own commit", () => {
  assert.deepEqual(proof(), []);
  assert.deepEqual(typeErrors(`x\n  ${ERROR}\n${ERROR}\n`), [ERROR]);
});

test("a proof fails when the pin fails otherwise: it passes, stops elsewhere, or shows other, more or fewer type errors", () => {
  const cases = [
    [{ exit: "0\n" }, /its install passed/],
    [{ stage: "build\n" }, /stopped at 'build', not its type check/],
    [{ stage: "add\n" }, /stopped at 'add'/],
    [{ tsc: `${ERROR}\nsrc/x.tsx(1,1): error TS2304: Cannot find name 'y'.\n` }, /its type errors were/],
    [{ tsc: "src/x.tsx(1,1): error TS2304: Cannot find name 'y'.\n" }, /its type errors were/],
    [{ tsc: "sh: tsc: command not found\n" }, /its type errors were \[\]/],
  ];
  for (const [pin, problem] of cases) assert.match(proof({ pin }).join("\n"), problem, JSON.stringify(pin));
});

test("a proof fails when the candidate fails, shows a type error or never says its runtime checks passed", () => {
  const cases = [
    [{ exit: "1\n", stage: "runtime\n" }, /the candidate: it ended 1 at 'runtime', not passed/],
    [{ tsc: `${ERROR}\n` }, /the candidate: its type check showed errors/],
    [{ runtime: "No test files found\n" }, /runtime checks did not say they passed/],
  ];
  for (const [candidate, problem] of cases) assert.match(proof({ candidate }).join("\n"), problem, JSON.stringify(candidate));
});

test("a proof fails on either arm when its ref moved, it read another commit, a read failed or never happened, or its items or @base-ui/react differ", () => {
  const button = `https://raw.githubusercontent.com/ourostack/ouro-ui/${CANDIDATE}/registry/ouro/components/ouro/button/button.tsx`;
  const cases = [
    [{ refs: `before ${CANDIDATE}\nafter ${"d".repeat(40)}\n` }, /ref named d{40} after the install/],
    [{ refs: undefined }, /no record of what its ref named/],
    [{ fetches: `${reads(CANDIDATE)}\n200 https://raw.githubusercontent.com/ourostack/ouro-ui/main/registry.json\n` }, /read https:\/\/raw\.githubusercontent\.com\/ourostack\/ouro-ui\/main\/registry\.json, not at c{40}/],
    [{ fetches: `${reads(CANDIDATE)}\n404 ${button}\n` }, /button\.tsx ended 404/],
    [{ fetches: reads(CANDIDATE).split("\n").filter((line) => !line.endsWith("cn.ts")).join("\n") }, /lib\/ouro\/cn\.ts was never read/],
    [{ fetches: "" }, /no raw read was recorded/],
    [{ items: "ouro-base\n" }, /added 1 items, not ouro-base and the 1 components/],
    [{ "base-ui": "1.9.0\n" }, /@base-ui\/react 1\.9\.0, not 1\.10\.0/],
  ];
  for (const [candidate, problem] of cases) assert.match(proof({ candidate }).join("\n"), problem, JSON.stringify(Object.keys(candidate)));
  // A read that failed once and then answered is the read the install used.
  assert.deepEqual(proof({ candidate: { fetches: `error ${button}\n${reads(CANDIDATE)}\n` } }), []);
  assert.match(proof({ pin: { "base-ui": "1.9.0\n" } }).join("\n"), /v1\.0\.0: the app had @base-ui\/react 1\.9\.0/);
});
