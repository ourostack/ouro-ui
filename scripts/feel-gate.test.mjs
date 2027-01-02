import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { scratchDir } from "./scratch.mjs";
import { engines, feelGatePlan, fullShards, shardsForPlan, gatedMeasures, gatedMotion, gatedStability, motionNotCovered, motionShare, motionSweepArgs, notCoveredSummary, outputsFor, shardsFor, stabilityNotCovered, stabilityWorkers, storiesPerShard, sweepArgs } from "./feel-gate.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("the Feel gate overlaps a long motion sweep after one build, keeps both reports and fails on either sweep or a drop", () => {
  const dir = scratchDir("feel-overlap-");
  for (const folder of ["scripts", "feel", "registry/ouro/components/ouro/button"]) mkdirSync(join(dir, folder), { recursive: true });
  copyFileSync(join(root, "scripts/feel-gate.mjs"), join(dir, "scripts/feel-gate.mjs"));
  writeFileSync(join(dir, "registry/ouro/components/ouro/button/button.stories.tsx"), "export const First = {};\nexport const Second = {};\n");
  writeFileSync(join(dir, "scripts/motion-actions.mjs"), `
    export const baselinePath = "feel/motion-actions.json", foldersOf = () => ({ button: "button" }), sources = () => ({});
    export const guard = (_, reports) => ({ drops: ["guard", "corrupt-stability"].includes(process.env.FAIL) && reports[0]?.checked ? ["drop"] : [], stale: [] });
    export const describeDrops = drops => drops;
  `);
  writeFileSync(join(dir, "feel/engines.mts"), `
    import { appendFileSync } from "node:fs";
    export function buildAll() { appendFileSync("builds", "built\\n"); }
  `);
  for (const kind of ["stability", "motion"]) writeFileSync(join(dir, `feel/${kind}.mts`), `
    import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync, watch } from "node:fs";
    import { buildAll } from "./engines.mts";
    const args = process.argv, out = args[args.indexOf("--out") + 1];
    if (process.env.OVERLAP && !args.includes("--reuse-build")) throw new Error("both sweeps must reuse the shared build");
    if (!args.includes("--reuse-build")) buildAll();
    if (readFileSync("builds", "utf8") !== "built\\n") throw new Error("expected one build before either sweep");
    if ("${kind}" === "stability") rmSync(out, { recursive: true, force: true });
    mkdirSync(out, { recursive: true });
    writeFileSync("${kind}.started", args[args.indexOf("--workers") + 1]);
    if (process.env.OVERLAP) {
      const peer = "${kind === "motion" ? "stability" : "motion"}.started";
      const waitFor = ready => new Promise(resolve => {
        const events = watch(".", { signal: AbortSignal.timeout(5000) }, check);
        function check() { if (ready()) { events.close(); resolve(); } }
        check();
      });
      await waitFor(() => existsSync(peer));
      if (process.env.WAIT === "${kind}") {
        await waitFor(() => existsSync("summary") && readFileSync("summary", "utf8").includes(peer.split(".")[0]));
        if ("${kind}" === "motion" && !existsSync(".tmp/feel/gate/stability-report.json")) throw new Error("stability report still missing");
        if ("${kind}" === "motion") {
          const { freeSlot } = await new Promise(resolve => process.once("message", resolve));
          if (!freeSlot || !existsSync("stability.done")) throw new Error("expected stability's slot once it ended");
        }
      }
    } else if ("${kind}" === "motion" && !existsSync("stability.done")) throw new Error("expected serial sweeps");
    if ("${kind}" !== "motion" || process.env.FAIL !== "missing") {
      writeFileSync(out + "/${kind}-report.json", process.env.FAIL === "corrupt-${kind}" ? "{" : JSON.stringify({ checked: true, completed: process.env.FAIL !== "incomplete", pass: true }));
      writeFileSync(out + "/${kind}-report.md", "${kind}\\n");
    }
    writeFileSync("${kind}.done", "");
    if (process.env.FAIL === "${kind}") process.exitCode = 1;
  `);
  const cases = ["", "motion", "stability", "guard", "missing", "incomplete", "corrupt-stability", "corrupt-motion"].map((fail) => [fail, 100, "1/1"]);
  for (const [fail, seconds, shard, wait = ""] of [...cases, ["", 100, "1/1", "motion"], ["", 100, "1/1", "stability"], ["", 1, "1/1"], ["stability", 1, "1/1"], ["", 100, "2/2"]]) {
    for (const file of ["builds", "stability.started", "motion.started", "stability.done", "motion.done", "summary"]) rmSync(join(dir, file), { force: true });
    writeFileSync(join(dir, "feel/motion-actions.json"), JSON.stringify({ seconds: { button: seconds } }));
    const overlap = seconds === 100 && shard === "1/1";
    const run = spawnSync(process.execPath, ["scripts/feel-gate.mjs", "run", "--engine", "webkit", "--shard", shard, "--stories", "button"], {
      cwd: dir, encoding: "utf8", timeout: 15_000, env: { ...process.env, OVERLAP: overlap ? "1" : "", FAIL: fail, WAIT: wait, GITHUB_STEP_SUMMARY: join(dir, "summary") },
    });
    assert.equal(run.status, fail ? 1 : 0, `${fail || "clean"} ${seconds} ${shard}: ${run.error ?? run.stderr + run.stdout}`);
    assert.equal(readFileSync(join(dir, "builds"), "utf8"), "built\n");
    assert.equal(readFileSync(join(dir, "stability.started"), "utf8"), overlap ? "1" : "3");
    const gate = join(dir, ".tmp/feel/gate");
    assert.equal(readFileSync(join(gate, "stability-report.md"), "utf8"), "stability\n");
    const motion = join(gate, "motion/motionSettleJumps+motionReduced/motion-report.md");
    assert.equal(existsSync(motion), shard === "1/1" && fail !== "missing");
    const summary = readFileSync(join(dir, "summary"), "utf8");
    assert.match(summary, /^stability$/m);
    if (existsSync(motion)) assert.match(summary, /^motion$/m);
    if (fail === "corrupt-stability") assert.match(summary, /^drop$/m);
    if (fail.startsWith("corrupt-")) assert.match(run.stderr, /report\.json/);
    if (shard === "1/1") assert.equal(readFileSync(join(dir, "motion.started"), "utf8"), "2");
    else assert.equal(existsSync(join(dir, "motion.started")), false);
  }
});

test("the Feel gate sweeps every story when a change reaches anything shared, its own files included", async () => {
  for (const path of [
    "registry/ouro/lib/ouro/touch-target.tsx",
    "registry/ouro/theme/ouro-base.css",
    "feel/layout-stability.ts",
    "feel/stability.mts",
    "scripts/feel-gate.mjs",
    "scripts/test-impact.mjs",
    ".github/workflows/ci.yml",
    "app.css",
    "pnpm-lock.yaml",
  ]) {
    const plan = await feelGatePlan(["registry/ouro/components/ouro/resizable/resizable.tsx", path]);
    assert.deepEqual([plan.run, plan.full, plan.stories, plan.shards], [true, true, [], fullShards], path);
    assert.ok(plan.reasons.some((reason) => reason.startsWith(path)), path);
  }
  // Whatever scripts/test-impact.mjs cannot map sweeps everything too, and so does an empty diff.
  assert.equal((await feelGatePlan(["scripts/some-other-check.mjs"])).full, true);
  assert.equal((await feelGatePlan([])).full, true);
});

test("the Feel gate sweeps a changed component's stories and those of every component that renders it, in the jobs they need", async () => {
  const plan = await feelGatePlan(["registry/ouro/components/ouro/resizable/resizable-styles.ts"]);
  assert.equal(plan.full, false);
  assert.ok(plan.stories.includes("resizable"));
  assert.ok(plan.stories.includes("time-grid"), "time-grid renders Resizable");
  assert.ok(!plan.stories.includes("button"));
  assert.equal(plan.shards, 1);
  const wide = await feelGatePlan(["registry/ouro/components/ouro/button/button.tsx"]);
  assert.equal(wide.full, false);
  assert.ok(wide.shards > 1 && wide.shards <= fullShards, String(wide.shards));
});

test("the Feel gate gives a pull request's slow components the jobs their measured motion sweep needs, not only their story count", async () => {
  // Each component once: measures gating the same components share one sweep.
  const gated = [...new Set(Object.values(gatedMotion).flat())];
  const seconds = Object.fromEntries(gated.map((component) => [component, 10]));
  const perJob = (gated.length * 10) / fullShards;
  // A few stories, but a motion sweep that takes three jobs' time.
  seconds.composer = Math.round(perJob * 2.5);
  assert.deepEqual(shardsForPlan(3, ["composer"], seconds).shards, 3);
  // A story file the motion sweep does not gate costs only its stories.
  assert.deepEqual(shardsForPlan(3, ["not-gated"], { ...seconds, "not-gated": perJob * 9 }).shards, 1);
  // Many fast stories still take the jobs their count needs.
  assert.deepEqual(shardsForPlan(storiesPerShard * 2 + 1, ["composer"], { ...seconds, composer: 1 }).shards, 3);
  // Never more jobs than a full sweep's.
  assert.deepEqual(shardsForPlan(1, ["composer"], { ...seconds, composer: perJob * 1000 }).shards, fullShards);
  // A component not measured yet costs the median.
  assert.deepEqual(shardsForPlan(1, ["composer"], Object.fromEntries(gated.filter((component) => component !== "composer").map((component) => [component, 10]))).shards, 1);
  // Popover renders across overlays and pickers: their motion sweep takes more jobs than their story count alone.
  const popover = await feelGatePlan(["registry/ouro/components/ouro/popover/popover.tsx"]);
  assert.ok(popover.shards > 1, String(popover.shards));
  assert.ok(popover.reasons.some((reason) => / s of motion sweep at \d+ s a job$/.test(reason)), popover.reasons.join("; "));
});

test("the Feel gate does not run for a change no story renders", async () => {
  for (const path of ["changes/resizable-ring-inside.md", "registry/ouro/components/ouro/resizable/resizable.test.tsx", "docs/guides/claims.md"]) {
    const plan = await feelGatePlan([path]);
    assert.deepEqual([plan.run, plan.shards], [false, 0], path);
  }
});

test("the Feel gate's jobs pass every gated measure to the sweep, and every story or the planned story files", () => {
  assert.deepEqual(gatedMeasures, ["focusRingDrops", "restingOffPixelElements", "capsuleOverflows", "radiusSnaps", "scrollAffordanceMissing", "pinnedControlDrift", "subpixelShifts", "postSettleSnaps", "textControlCollisions", "controlOverlaps", "containerEdgeEscapes", "textOverSkeleton", "fadeMaskedJumps", "textNudges", "unframedScrollClips", "splitContainerMotion", "splitContentMotion"]);
  assert.deepEqual(engines, ["chromium", "webkit"]);
  assert.equal(stabilityWorkers, 3);
  assert.equal(fullShards, 18);
  assert.equal(storiesPerShard, 65);
  assert.deepEqual(sweepArgs({ engine: "webkit", shard: "2/3", stories: [], out: "o" }), [
    "feel/stability.mts", "--engine", "webkit", "--shard", "2/3", "--all", "--gate", "focusRingDrops", "--gate", "restingOffPixelElements", "--gate", "capsuleOverflows", "--gate", "radiusSnaps", "--gate", "scrollAffordanceMissing", "--gate", "pinnedControlDrift", "--gate", "subpixelShifts", "--gate", "postSettleSnaps", "--gate", "textControlCollisions", "--gate", "controlOverlaps", "--gate", "containerEdgeEscapes", "--gate", "textOverSkeleton", "--gate", "fadeMaskedJumps", "--gate", "textNudges", "--gate", "unframedScrollClips", "--gate", "splitContainerMotion", "--gate", "splitContentMotion",
    "--gate-for", `bootGeometryJumps=${gatedStability.bootGeometryJumps.join(",")}`,
    "--gate-for", `bootScrollJumps=${gatedStability.bootScrollJumps.join(",")}`, "--out", "o",
  ]);
  assert.deepEqual(sweepArgs({ engine: "chromium", shard: "1/1", stories: ["resizable", "time-grid"], out: "o" }).slice(5, 9), ["--story", "resizable", "--story", "time-grid"]);
  assert.throws(() => sweepArgs({ engine: "firefox", shard: "1/1", stories: [], out: "o" }), /--engine must be chromium or webkit/);
  assert.throws(() => sweepArgs({ engine: "webkit", shard: "1/0x", stories: [], out: "o" }), /--shard takes/);
  assert.deepEqual(outputsFor({ run: true, stories: ["resizable", "time-grid"], shards: 2 }), ["run=true", "stories=resizable,time-grid", "shards=2", "matrix=[1,2]"]);
  assert.deepEqual(outputsFor({ run: false, stories: [], shards: 0 }), ["run=false", "stories=", "shards=0", "matrix=[1]"]);
  assert.deepEqual([shardsFor(1), shardsFor(storiesPerShard), shardsFor(storiesPerShard + 1), shardsFor(10_000)], [1, 1, 2, fullShards]);
});

test("the Feel gate plans a full run with nothing installed, as on a push whose tree already passed", () => {
  const scratch = scratchDir("ouro-feel-gate-");
  try {
    // The script alone, with no node_modules beside it: only a pull request's plan loads scripts/test-impact.mjs.
    mkdirSync(join(scratch, "scripts"));
    copyFileSync(join(root, "scripts/feel-gate.mjs"), join(scratch, "scripts/feel-gate.mjs"));
    const output = join(scratch, "output.txt");
    const run = spawnSync(process.execPath, ["scripts/feel-gate.mjs", "plan", "--full"], { cwd: scratch, encoding: "utf8", env: { ...process.env, GITHUB_OUTPUT: output } });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(readFileSync(output, "utf8"), `run=true\nstories=\nshards=${fullShards}\nmatrix=[${Array.from({ length: fullShards }, (_, i) => i + 1)}]\n`);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
});

test("the Feel gate's motion sweep gates each motion measure on its components among the planned story files", () => {
  assert.deepEqual(Object.keys(gatedMotion), ["motionSettleJumps", "motionReduced"]);
  // Measures that gate the same components share one sweep, which runs both motion preferences either way.
  const [args, ...more] = motionSweepArgs({ engine: "webkit", shard: "1/1", stories: ["composer", "not-a-story", "time-grid"], out: "o" });
  assert.deepEqual(more, []);
  assert.deepEqual(args, ["feel/motion.mts", "--engine", "webkit", "--shard", "1/1", "--story", "composer", "--story", "time-grid", "--gate", "motionSettleJumps", "--gate", "motionReduced", "--modes", "normal,reduced", "--out", "o/motionSettleJumps+motionReduced"]);
  // A planned story file no motion measure gates starts no motion sweep.
  assert.deepEqual(motionSweepArgs({ engine: "chromium", shard: "1/1", stories: ["not-a-story"], out: "o" }), []);
  // The jobs share the components out whole, each once: a component's stories all run in one job.
  const stems = (job) => job.flatMap((sweep) => sweep.filter((_, index) => sweep[index - 1] === "--story"));
  const jobs = Array.from({ length: 3 }, (_, index) => motionSweepArgs({ engine: "chromium", shard: `${index + 1}/3`, stories: [], out: "o" }));
  assert.deepEqual(jobs.flatMap(stems).sort(), [...gatedMotion.motionSettleJumps].sort());
  // A measure gating other components gets a sweep of its own, over those.
  const split = motionSweepArgs({ engine: "chromium", shard: "1/1", stories: [], out: "o" }, {}, { motionSettleJumps: ["button", "composer"], motionReduced: ["button"] });
  assert.deepEqual(split.map((sweep) => [stems([sweep]), sweep.filter((_, index) => sweep[index - 1] === "--gate"), sweep.at(-1)]), [
    [["button", "composer"], ["motionSettleJumps"], "o/motionSettleJumps"],
    [["button"], ["motionReduced"], "o/motionReduced"],
  ]);
  assert.ok(jobs.every((job) => job.every((sweep) => sweep.includes("1/1"))));
  assert.deepEqual(motionSweepArgs({ engine: "chromium", shard: "2/2", stories: ["composer"], out: "o" }), []);
  assert.throws(() => motionSweepArgs({ engine: "firefox", shard: "1/1", stories: [], out: "o" }), /--engine must be chromium or webkit/);
});

test("the Feel gate gives each job about the same motion sweep time, a slow component a job to itself, by the baseline's seconds", () => {
  const seconds = { "emoji-picker": 500, lightbox: 250, form: 200, composer: 190, button: 20, chip: 20, tabs: 20 };
  const components = ["button", "chip", "composer", "emoji-picker", "form", "lightbox", "tabs", "unmeasured"];
  const shares = [1, 2, 3, 4].map((index) => motionShare(components, 4, index, seconds));
  assert.deepEqual(shares, [["emoji-picker"], ["lightbox"], ["button", "chip", "form", "tabs"], ["composer", "unmeasured"]]);
  // Shared out in the order the components are given, without one lost or doubled.
  assert.deepEqual(shares.flat().sort(), components.sort());
  // A component not timed yet counts as the median; the slowest job is EmojiPicker's alone.
  const time = (share) => share.reduce((sum, component) => sum + (seconds[component] ?? 190), 0);
  assert.equal(Math.max(...shares.map(time)), 500);
  // The committed baseline times every gated component.
  const baseline = JSON.parse(readFileSync(join(root, "feel/motion-actions.json"), "utf8"));
  assert.deepEqual(gatedMotion.motionSettleJumps.filter((component) => !(baseline.seconds[component] >= 0)), []);
});

test("the Feel gate's job summary lists the components a motion measure does not cover, each with its issue, none of them gated", () => {
  for (const [measure, components] of Object.entries(motionNotCovered)) {
    assert.deepEqual(Object.keys(components).filter((component) => gatedMotion[measure].includes(component)), [], measure);
    for (const issue of Object.values(components)) assert.match(issue, /^#\d+$/, measure);
  }
  // A measure that covers every component has no section.
  assert.deepEqual(motionNotCovered, { motionSettleJumps: {}, motionReduced: {} });
  assert.doesNotMatch(notCoveredSummary(), /^### Not covered by the motion(SettleJumps|Reduced) gate$/m);
});

test("each layout-stability measure gates every story file it does not list as waiting, each named once and in order, and the job summary lists the waiting ones under their issues", () => {
  const dir = join(root, "registry/ouro/components/ouro");
  const stems = readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory())
    .flatMap((entry) => readdirSync(join(dir, entry.name)).filter((file) => file.endsWith(".stories.tsx")).map((file) => file.replace(/\.stories\.tsx$/, "")));
  assert.deepEqual(Object.keys(gatedStability), ["bootGeometryJumps", "bootScrollJumps"]);
  const waitingFor = { bootGeometryJumps: {}, bootScrollJumps: {} };
  for (const [measure, files] of Object.entries(gatedStability)) {
    assert.deepEqual(files, [...new Set(files)].sort(), measure);
    assert.deepEqual(files.filter((file) => !stems.includes(file)), [], measure);
    assert.deepEqual(stabilityNotCovered[measure], waitingFor[measure], measure);
    const waiting = Object.keys(stabilityNotCovered[measure]);
    assert.deepEqual(waiting.filter((file) => files.includes(file)), [], measure);
    // Every story file is gated or waits for its issue: none is left out unnamed.
    assert.deepEqual(stems.filter((stem) => !files.includes(stem) && !waiting.includes(stem)), [], measure);
    // A measure that covers every story file has no section.
    assert.equal(new RegExp(`^### Not covered by the ${measure} gate$`, "m").test(notCoveredSummary()), waiting.length > 0, measure);
    for (const [file, issue] of Object.entries(waitingFor[measure])) assert.match(notCoveredSummary(), new RegExp(`^\\| ${file} \\| ${issue} \\|$`, "m"));
  }
});

test("each gated motion component is a story file, named once and in order, and every story file is gated", () => {
  const dir = join(root, "registry/ouro/components/ouro");
  const stems = new Set(readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory())
    .flatMap((entry) => readdirSync(join(dir, entry.name)).filter((file) => file.endsWith(".stories.tsx")).map((file) => file.replace(/\.stories\.tsx$/, ""))));
  for (const [measure, components] of Object.entries(gatedMotion)) {
    assert.deepEqual(components, [...new Set(components)].sort(), measure);
    assert.deepEqual(components.filter((component) => !stems.has(component)), [], measure);
  }
  for (const measure of Object.keys(gatedMotion)) assert.deepEqual([...stems].filter((stem) => !gatedMotion[measure].includes(stem)), [], measure);
});

test("the Feel gate scopes a narrow lib/ouro/ helper to its importing components and skips its unit test", async () => {
  const plan = await feelGatePlan(["registry/ouro/lib/ouro/row-hover.ts"]);
  assert.equal(plan.run, true);
  assert.equal(plan.full, false);
  assert.ok(plan.stories.includes("message"));
  assert.ok(!plan.stories.includes("slider"));
  assert.ok(plan.shards < fullShards, String(plan.shards));

  const unit = await feelGatePlan(["registry/ouro/lib/ouro/row-hover.test.tsx"]);
  assert.deepEqual([unit.run, unit.shards], [false, 0]);

  for (const shared of ["registry/ouro/lib/ouro/cn.ts", "registry/ouro/lib/ouro/testing/act.ts", "registry/ouro/lib/ouro/env.d.ts"]) {
    const full = await feelGatePlan([shared]);
    assert.deepEqual([full.run, full.full, full.shards], [true, true, fullShards], shared);
  }
});

test("the Feel gate skips claims-only files and still sweeps stories when paired with a component change", async () => {
  for (const files of [
    ["claims.config.json"],
    ["registry/ouro/lib/ouro/claims-check.mjs"],
    ["claims.config.json", "registry/ouro/lib/ouro/claims-check.mjs"],
    ["claims.config.json", "registry/ouro/lib/ouro/claims-check.mjs", "changes/x.md", "scripts/claims.test.mjs"],
  ]) {
    const plan = await feelGatePlan(files);
    assert.deepEqual([plan.run, plan.full, plan.stories, plan.shards], [false, false, [], 0], files.join(", "));
  }
  const mixed = await feelGatePlan(["claims.config.json", "registry/ouro/lib/ouro/claims-check.mjs", "registry/ouro/components/ouro/slider/slider.tsx"]);
  assert.equal(mixed.run, true);
  assert.equal(mixed.full, false);
  assert.ok(mixed.stories.includes("slider"));
});

test("the Feel gate CLI skips a docs pin and sweeps when anything outside the version literal changes", () => {
  const dir = realpathSync(scratchDir("feel-pin-"));
  mkdirSync(join(dir, "scripts"), { recursive: true });
  for (const file of ["feel-gate.mjs", "ci-paths.mjs", "pin-only.mjs", "latest-release.mjs"]) copyFileSync(join(root, "scripts", file), join(dir, "scripts", file));
  const git = (...args) => spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: dir, encoding: "utf8" });
  git("init", "-q");
  writeFileSync(join(dir, "package.json"), JSON.stringify({ description: "x v1.0.0", ouro: { latestRelease: "v1.0.0" } }));
  writeFileSync(join(dir, "app.css"), ".shared { display: block; }\n");
  writeFileSync(join(dir, "README.md"), "npm i ouro#v1.0.0\n");
  git("add", ".");
  git("commit", "-q", "-m", "base");
  const plan = (base, head) => {
    const output = join(dir, "out");
    rmSync(output, { force: true });
    const res = spawnSync(process.execPath, [join(dir, "scripts/feel-gate.mjs"), "plan", base, head], { cwd: dir, encoding: "utf8", env: { ...process.env, GITHUB_OUTPUT: output } });
    return { status: res.status, output: existsSync(output) ? readFileSync(output, "utf8") : res.stderr + res.stdout };
  };
  writeFileSync(join(dir, "package.json"), JSON.stringify({ description: "x v1.1.0", ouro: { latestRelease: "v1.1.0" } }));
  writeFileSync(join(dir, "README.md"), "npm i ouro#v1.1.0\n");
  git("commit", "-q", "-am", "pin");
  const pinRes = plan("HEAD~1", "HEAD");
  assert.equal(pinRes.status, 0, pinRes.output);
  assert.match(pinRes.output, /^run=false\n/m, pinRes.output);
  assert.match(pinRes.output, /^shards=0\n/m, pinRes.output);

  writeFileSync(join(dir, "package.json"), JSON.stringify({ description: "x v1.2.0", ouro: { latestRelease: "v1.2.0" }, scripts: { a: "b" } }));
  git("commit", "-q", "-am", "pin plus script");
  const nonPin = plan("HEAD~1", "HEAD");
  assert.equal(nonPin.status, 0, nonPin.output);
  assert.match(nonPin.output, /^run=true\n/m, nonPin.output);
  assert.match(nonPin.output, new RegExp(`^shards=${fullShards}\n`, "m"), nonPin.output);

  mkdirSync(join(dir, "test"));
  git("mv", "app.css", "test/hx-overlays.test.tsx");
  git("commit", "-q", "-m", "move shared input to a test path");
  const moved = plan("HEAD~1", "HEAD");
  assert.equal(moved.status, 0, moved.output);
  assert.match(moved.output, /^run=true\n/m, moved.output);
});
