import assert from "node:assert/strict";
import { test } from "node:test";
import { diagnosticProblems, expectedReads, incidentProblems, proofProblems, typeErrors } from "./release-proof.mjs";

const PIN = "a".repeat(40);
const CANDIDATE = "c".repeat(40);
const ERROR = "src/components/ouro/model-picker/model-picker.tsx(556,26): error TS2322: Type 'string | null' is not assignable to type 'string | undefined'.";
const incident = { issue: 6855, pin: "v1.0.0", sha: PIN, baseUi: "1.10.0", errors: [ERROR] };
const registry = {
  items: [
    // As a release's: ouro-base only adds CSS, and every file names the target shadcn writes it to.
    { name: "ouro-base", type: "registry:item", css: {} },
    { name: "button", type: "registry:ui", files: [{ path: "registry/ouro/components/ouro/button/button.tsx", target: "@components/ouro/button/button.tsx" }], registryDependencies: ["ourostack/ouro-ui/lib-cn#x", "https://example.com/other.json"] },
    // A registry `~/` target is the app's root, whatever the app's own `~` alias means.
    { name: "lib-cn", type: "registry:lib", files: [{ path: "registry/ouro/lib/ouro/cn.ts", target: "@lib/ouro/cn.ts" }, { path: "registry/ouro/lib/ouro/cn.md", target: "~/docs/ouro/cn.md" }] },
  ],
};
const reads = (sha) => [...expectedReads(registry, ["ouro-base", "button"], sha)].map((url) => `200 ${url}`).join("\n");

/** The app's files after the add, as install-test.sh lists them, and its components.json. */
// As the fixture app has them: shadcn writes components.json's aliases with its tsconfig's `~/*`, which maps to ./src/*.
const INSTALLED = "1200 src/components/ouro/button/button.tsx\n300 src/lib/ouro/cn.ts\n40 docs/ouro/cn.md\n80 src/App.tsx\n";
const COMPONENTS = JSON.stringify({ aliases: { components: "~/components", utils: "~/lib/utils", lib: "~/lib" } });
const PATHS = JSON.stringify({ "~/*": ["./src/*"] });

/** One arm's evidence as install-test.sh leaves it, with `change` applied. */
function arm(sha, { exit, stage, tsc, build, runtime }, change = {}) {
  const files = { refs: `before ${sha}\nafter ${sha}\n`, items: "ouro-base\nbutton\n", fetches: `${reads(sha)}\n`, "base-ui": "1.10.0\n", installed: INSTALLED, "components.json": COMPONENTS, paths: PATHS, exit: `${exit}\n`, outer: `${exit}\n`, stage: `${stage}\n`, add: "added\n", tsc, build, runtime, ...change };
  return (name) => files[name];
}
const pinArm = (change) => arm(PIN, { exit: 2, stage: "tsc", tsc: `${ERROR}\n` }, change);
const candidateArm = (change) => arm(CANDIDATE, { exit: 0, stage: "passed", tsc: "", build: "built\n", runtime: "install check: shadcn app passes (runtime)\nNo test files found\n" }, change);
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

test("a proof fails when the pin fails otherwise: it passes, stops elsewhere or from outside, leaves no status or output, or shows other, more or fewer type errors", () => {
  const cases = [
    [{ exit: "0\n", outer: "0\n" }, /its install passed/],
    [{ stage: "build\n" }, /ended 2 at 'build', not with TypeScript's diagnostics at its type check/],
    [{ stage: "add\n" }, /at 'add'/],
    [{ exit: "127\n", outer: "127\n" }, /ended 127 at 'tsc'/],
    [{ exit: undefined }, /no exit status was recorded \(exit missing, outer 2\)/],
    [{ exit: "two\n" }, /no exit status was recorded/],
    [{ outer: "124\n" }, /stopped from outside \(status 124\)/],
    [{ exit: undefined, outer: "143\n" }, /no exit status was recorded/],
    [{ outer: "1\n" }, /recorded exit 2, but the command ended 1/],
    [{ add: undefined }, /its add left no output/],
    [{ tsc: undefined }, /its type check left no output/],
    [{ tsc: `${ERROR}\nerror TS6053: File 'x.ts' not found.\n` }, /its type errors were/],
    [{ tsc: `${ERROR}\nsrc/x.tsx(1,1): error TS2304: Cannot find name 'y'.\n` }, /its type errors were/],
    [{ tsc: "src/x.tsx(1,1): error TS2304: Cannot find name 'y'.\n" }, /its type errors were/],
    [{ tsc: "sh: tsc: command not found\n" }, /its type errors were \[\]/],
  ];
  for (const [pin, problem] of cases) assert.match(proof({ pin }).join("\n"), problem, JSON.stringify(pin));
});

test("a proof fails when the candidate fails, is stopped, shows a type error, misses a stage's output or either runtime line", () => {
  const cases = [
    [{ exit: "1\n", outer: "1\n", stage: "runtime\n" }, /the candidate: it ended 1 at 'runtime', not passed/],
    [{ outer: "137\n" }, /the candidate: the install was stopped from outside \(status 137\)/],
    [{ tsc: `${ERROR}\n` }, /the candidate: its type check showed errors/],
    [{ tsc: "error TS5083: Cannot read file 'tsconfig.json'.\n" }, /the candidate: its type check showed errors/],
    [{ runtime: "No test files found\n" }, /never said "install check: shadcn app passes \(runtime\)"/],
    [{ runtime: "install check: shadcn app passes (runtime)\n" }, /never said "No test files found"/],
    [{ build: undefined }, /the candidate: its build left no output/],
    [{ tsc: undefined }, /the candidate: its tsc left no output/],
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

/** main's install-github log as GitHub serves it (job 155881978220): a timestamp on each line, the error after ##[error]. */
const mainLog = ({ errors = [ERROR], exit = 1, pin = "v1.3.1191", stop } = {}) => {
  const at = (n) => `2026-12-19T17:5${n}:28.4632897Z `;
  const lines = [
    "##[group]Run actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1",
    "##[endgroup]",
    '##[group]Run scripts/install-test.sh github "$RUNNER_TEMP/app"',
    'scripts/install-test.sh github "$RUNNER_TEMP/app"',
    "##[endgroup]",
    `##[group]${pin}'s dependencies, from its lockfile`,
    "##[endgroup]",
    ...(stop === "dependencies" ? [] : [`##[group]Fixture app, as ${pin} has it`, "##[endgroup]", `##[group]Every component in ${pin} from GitHub at that tag`]),
    ...(stop === "dependencies" || stop === "add" ? [] : ["✔ Created 583 files.", "##[endgroup]", ...(stop === "between" ? ["##[group]Something else", "##[endgroup]"] : []), `##[group]Type check, build and ${pin}'s runtime checks`]),
    ...(stop === "dependencies" || stop === "add" ? [] : errors.map((line) => `##[error]${line}`)),
    ...(stop === "dependencies" || stop === "add" ? [] : ["  Type 'null' is not assignable to type 'string | undefined'."]),
    ...(stop === "build" ? ["##[group]Later checks"] : []),
    ...(stop === "unended" ? [] : [`##[error]Process completed with exit code ${exit}.`]),
    "Post job cleanup.",
    "[command]/usr/bin/git version",
    "Cleaning up orphan processes",
  ];
  return lines.map((line, index) => `${at(index % 10)}${line}`).join("\n");
};

test("main's failed install-github counts only when its log shows the pin's type check failing with exactly the recorded errors", () => {
  const record = { ...incident, pin: "v1.3.1191" };
  assert.deepEqual(diagnosticProblems(mainLog(), record, "v1.3.1191"), []);
  assert.deepEqual(diagnosticProblems(mainLog({ exit: 2 }), record, "v1.3.1191"), [], "tsc -b exits 2 when it emits nothing");
  const cases = [
    [{ stop: "dependencies", exit: 1 }, /never added v1\.3\.1191's components/],
    [{ stop: "add" }, /never reached v1\.3\.1191's type check/],
    [{ stop: "between" }, /ran ##\[group\]Something else between v1\.3\.1191's add and its type check/],
    [{ stop: "build" }, /went past v1\.3\.1191's type check/],
    [{ stop: "unended" }, /never says how its install step ended/],
    [{ exit: 3 }, /ended 3, not with TypeScript's diagnostics/],
    [{ errors: [] }, /showed the type errors \[\], not exactly/],
    [{ errors: [ERROR, "src/x.tsx(1,1): error TS2304: Cannot find name 'y'."] }, /showed the type errors/],
    [{ errors: ["src/x.tsx(1,1): error TS2304: Cannot find name 'y'."] }, /showed the type errors/],
    [{ pin: "v1.3.1190" }, /never added v1\.3\.1191's components/],
  ];
  for (const [change, problem] of cases) {
    const problems = diagnosticProblems(mainLog(change), record, "v1.3.1191");
    assert.ok(problems.some((line) => problem.test(line)), `${JSON.stringify(change)}: ${problems.join("; ")}`);
  }
  // A log with no install step at all, as when the runner's setup failed before it.
  assert.match(diagnosticProblems("2026-12-19T17:50:28.4632897Z ##[group]Run actions/checkout@x\n2026-12-19T17:50:28.4632897Z ##[error]Process completed with exit code 1.", record, "v1.3.1191")[0], /shows its install step 0 times/);
});

test("a proof fails on either arm when a file the registry installs is not in the app, though every download succeeded", () => {
  for (const [arm, label] of [["candidate", "the candidate"], ["pin", "v1.0.0"]]) {
    const cases = [
      [{ installed: "300 src/lib/ouro/cn.ts\n40 docs/ouro/cn.md\n" }, `${label}: button's registry/ouro/components/ouro/button/button.tsx is not installed at src/components/ouro/button/button.tsx`],
      [{ installed: "1200 src/components/ouro/button/button.tsx\n0 src/lib/ouro/cn.ts\n40 docs/ouro/cn.md\n" }, `${label}: lib-cn's registry/ouro/lib/ouro/cn.ts is not installed at src/lib/ouro/cn.ts`],
      [{ installed: "1200 src/components/ouro/button/button.tsx\n300 src/lib/ouro/cn.ts\n40 src/docs/ouro/cn.md\n" }, `${label}: lib-cn's registry/ouro/lib/ouro/cn.md is not installed at docs/ouro/cn.md`],
      [{ installed: undefined }, `${label}: no list of the app's files after the add was recorded`],
      [{ "components.json": undefined }, `${label}: the app's components.json was not recorded`],
      [{ paths: undefined }, `${label}: the app's tsconfig paths were not recorded`],
      [{ paths: "unreadable\n" }, `${label}: the app's tsconfig paths were not recorded`],
      // An alias no tsconfig path maps: @/components in an app that maps only ~/*.
      [{ "components.json": JSON.stringify({ aliases: { components: "@/components", lib: "~/lib" } }) }, `${label}: button's registry/ouro/components/ouro/button/button.tsx has a target, "@components/ouro/button/button.tsx", this app cannot place`],
      [{ "components.json": JSON.stringify({ aliases: { components: "~/components", lib: "@/lib" } }) }, `${label}: lib-cn's registry/ouro/lib/ouro/cn.ts has a target, "@lib/ouro/cn.ts", this app cannot place`],
    ];
    for (const [change, problem] of cases) assert.ok(proof({ [arm]: change }).includes(problem), `${arm} ${JSON.stringify(change)}: ${proof({ [arm]: change }).join("; ")}`);
  }
  // The control: the same downloads, every one 200, and the component's file never written.
  const missing = proof({ candidate: { installed: "300 src/lib/ouro/cn.ts\n40 docs/ouro/cn.md\n" } });
  assert.ok(!missing.some((problem) => /was never read|ended \d/.test(problem)), "every download succeeded");
  assert.ok(missing.some((problem) => /not installed at src\/components\/ouro\/button\/button\.tsx/.test(problem)));
});
