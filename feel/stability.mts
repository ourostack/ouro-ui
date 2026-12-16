// Measures a story's first painted layout and each available panel control with the Feel probe.
// node feel/stability.mts --all --shard 1/4 --workers 2 --out .tmp/feel/stability-1
// With --gate <measure> (repeatable), the run fails only on findings for those measures: CI's Feel gate (scripts/feel-gate.mjs).
// With --gate-for <measure>=<story file>,... (repeatable), it also fails on that measure's findings in those story files only:
// a measure the gate holds for the components that read 0, as they come to.
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { launchBrowser } from "../scripts/chromium-launch.mjs";
import { buildAll, engineNames, open, work, type EngineName } from "./engines.mts";
import { serveWithProbe, type ProbeService } from "./service.mts";
import type { StabilityRun } from "./fixture/stability.tsx";

const { values } = parseArgs({
  options: {
    engine: { type: "string", multiple: true },
    story: { type: "string", multiple: true },
    all: { type: "boolean", default: false },
    shard: { type: "string", default: "1/1" },
    workers: { type: "string", default: "1" },
    fixtures: { type: "boolean", default: false },
    gate: { type: "string", multiple: true },
    "gate-for": { type: "string", multiple: true },
    "reuse-build": { type: "boolean", default: false },
    out: { type: "string", default: join(work, "stability") },
    width: { type: "string", default: "900" },
    height: { type: "string", default: "700" },
  },
});
const engines = (values.engine ?? ["webkit", "chromium"]) as EngineName[];
for (const name of engines) if (!engineNames.includes(name)) throw new Error(`--engine must be ${engineNames.join(", ")}, not "${name}".`);
const match = /^([1-9]\d*)\/([1-9]\d*)$/.exec(values.shard);
if (!match || Number(match[1]) > Number(match[2])) throw new Error(`--shard takes <index>/<count>, such as 2/3, not "${values.shard}".`);
const [, index, count] = match.map(Number);
const workers = Number(values.workers);
if (!Number.isInteger(workers) || workers < 1 || workers > 8) throw new Error("--workers must be an integer from 1 to 8.");
const width = Number(values.width);
const height = Number(values.height);
if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) throw new Error("--width and --height must be positive integers.");
const gate = values.gate ?? [];
// Each measure gated for some story files only, by the story file a story id starts with ("composer/RichPictures").
const gateFor = new Map((values["gate-for"] ?? []).map((spec) => {
  const [measure, files] = spec.split("=");
  if (!measure || !files) throw new Error(`--gate-for takes <measure>=<story file>,..., not "${spec}".`);
  return [measure, new Set(files.split(","))];
}));
const gating = [...gate, ...gateFor.keys()];
const out = resolve(values.out);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

async function call<T>(service: ProbeService, name: string, ...args: unknown[]): Promise<T> {
  const reply = await service.send({ type: "call", name, args });
  if (!reply.ok) throw new Error(`${name}: ${reply.error}`);
  return reply.value as T;
}

const probe = values["reuse-build"] ? join(work, "probe/ouro-feel-probe.js") : await buildAll();
if (!existsSync(probe) || !existsSync(join(work, "page/stability.html"))) throw new Error("No Feel build to reuse. Run the sweep once without --reuse-build first.");
type RunEntry = { engine: string } & StabilityRun;
type ErrorEntry = { engine: string; story: string; phase: string; error: string };
type StorySlot = { runs: RunEntry[]; errors: ErrorEntry[] };
const slots: StorySlot[] = [];
const versions: string[] = [];
let selected = 0;
let completed = false;

function report(): { pass: boolean; md: string } {
  const runs = slots.flatMap((slot) => slot.runs);
  const errors = slots.flatMap((slot) => slot.errors);
  const findings = runs.flatMap((run) => run.result.details.map((detail) => ({ engine: run.engine, story: run.story, target: run.target, ...detail })));
  const unmeasured = runs.flatMap((run) => Object.entries(run.result.unmeasured ?? {}).map(([measure, reason]) => ({ engine: run.engine, story: run.story, phase: run.phase, target: run.target, measure, reason })));
  const required: Record<StabilityRun["phase"], string[]> = {
    boot: ["bootGeometryJumps", "bootScrollJumps", "restingOffPixelElements", "subpixelShifts"],
    "panel-toggle": ["panelToggleGeometryJumps", "restingOffPixelElements", "subpixelShifts"],
    split: ["splitContainerMotion", "splitContentMotion", "restingOffPixelElements", "subpixelShifts"],
  };
  const unmeasuredRequired = runs.flatMap((run) => required[run.phase]
    .filter((measure) => run.result.measures[measure] === undefined || run.result.unmeasured?.[measure] !== undefined)
    .map((measure) => ({ engine: run.engine, story: run.story, phase: run.phase, target: run.target, measure, reason: run.result.unmeasured?.[measure] ?? "The probe returned no value for this measure." })));
  const unsettled = runs.filter((run) => run.settled === false).map(({ engine, story, phase, target }) => ({ engine, story, phase, target }));
  // The gate fails closed: on a gated measure no run reports, measured or unmeasured (a name the probe does not know), and on
  // an error, which leaves a story unmeasured.
  const reported = new Set(runs.flatMap((run) => [...Object.keys(run.result.measures), ...Object.keys(run.result.unmeasured ?? {})]));
  const unknown = gating.filter((measure) => !reported.has(measure));
  const gated = findings.filter((f) => gate.includes(f.measure) || gateFor.get(f.measure)?.has(f.story.split("/")[0] ?? ""));
  const pass = gating.length > 0
    ? completed && selected > 0 && unknown.length === 0 && errors.length === 0 && gated.length === 0
    : completed && selected > 0 && findings.length === 0 && errors.length === 0 && unsettled.length === 0 && unmeasuredRequired.length === 0;
  const line = (f: (typeof findings)[number]) => `- ${f.engine} ${f.story} ${f.phase}${f.target ? ` on \`${f.target}\`` : ""}: \`${f.element}\` ${f.measure}, ${f.measurement}, ${f.valuePx}px (frame ${f.frame}, ${f.atMs}ms)`;
  const md = [
    `## Ouro Feel ${gating.length > 0 ? `gate (${gating.join(", ")})` : "layout stability"}: ${!completed ? "incomplete" : pass ? "pass" : "fail"}`,
    "",
    ...(gating.length > 0
      ? [
          `${versions.join(", ")}: ${selected} story-engine selections, ${runs.length} observations, ${gated.length} gated findings, ${errors.length} errors. Only findings for ${[...gate, ...[...gateFor].map(([measure, files]) => `${measure} in ${files.size} story files`)].join(", ")} and errors fail this run; its other ${findings.length - gated.length} findings and ${unsettled.length} unsettled interactions are in the JSON report.`,
          ...unknown.map((measure) => `- No run reported ${measure}, measured or unmeasured: it is not a layout-stability measure.`),
          ...(selected === 0 ? ["- No story was selected."] : []),
          ...gated.map(line),
          ...errors.map((e) => `- ${e.engine} ${e.story} ${e.phase}: ${e.error}`),
        ]
      : [
          `${versions.join(", ")}: ${selected} story-engine selections, ${runs.length} observations, ${findings.length} findings, ${errors.length} errors, ${unsettled.length} unsettled interactions, ${unmeasuredRequired.length} required measurements unavailable. All unmeasured results are recorded in the JSON report.`,
          ...findings.map(line),
          ...errors.map((e) => `- ${e.engine} ${e.story} ${e.phase}: ${e.error}`),
          ...unsettled.map((u) => `- ${u.engine} ${u.story} ${u.phase}: did not settle before input (${u.target}).`),
        ]),
  ].join("\n");
  writeFileSync(join(out, "stability-report.json"), `${JSON.stringify({ versions, selected, gate, gateFor: Object.fromEntries([...gateFor].map(([measure, files]) => [measure, [...files]])), gated, runs, findings, unmeasured, unmeasuredRequired, errors, unsettled, completed, pass }, null, 2)}\n`);
  writeFileSync(join(out, "stability-report.md"), `${md}\n`);
  return { pass, md };
}

async function measureStory(engine: EngineName, service: ProbeService, story: string, slot: StorySlot): Promise<void> {
  if (process.env.FEEL_VERBOSE) console.log(`${engine} ${story}`);
  try {
    slot.runs.push({ engine, ...await call<StabilityRun>(service, "boot", story) });
  } catch (error) {
    slot.errors.push({ engine, story, phase: "boot", error: String(error) });
  }
  let targets: string[];
  try {
    const discovery = await call<{ targets: string[]; settled: boolean }>(service, "targets", story);
    targets = discovery.targets;
    if (!discovery.settled) slot.errors.push({ engine, story, phase: "targets", error: "The story did not settle before control discovery." });
  } catch (error) {
    slot.errors.push({ engine, story, phase: "targets", error: String(error) });
    return;
  }
  for (const [i, target] of targets.entries()) {
    try {
      const run = await call<StabilityRun | null>(service, "panel", story, i);
      if (!run || run.target !== target) throw new Error(`Target ${target} was not available at index ${i} after rendering again.`);
      slot.runs.push({ engine, ...run });
    } catch (error) {
      slot.errors.push({ engine, story, phase: `panel ${target}`, error: String(error) });
    }
  }
}

const selectStories = (stories: string[]) =>
  stories.filter((story) =>
    (values.fixtures ? story.startsWith("feel-fixture/") : !story.startsWith("feel-fixture/")) &&
    (!values.story?.length || values.story.some((part) => story === part || story.split("/")[0] === part)),
  ).filter((_, i) => i % count! === index! - 1);

try {
  for (const engine of engines) {
    if (engine === "wkwebview") {
      const service = await serveWithProbe(join(work, "page"), probe);
      const hello = service.hello();
      const opened = await open({ engine, url: `${service.url}stability.html`, service, size: { width, height } });
      versions.push(`${engine} ${opened.engineVersion}`);
      try {
        await hello;
        const { stories } = await call<{ stories: string[] }>(service, "info");
        const named = selectStories(stories);
        selected += named.length;
        const offset = slots.length;
        for (let i = 0; i < named.length; i++) slots.push({ runs: [], errors: [] });
        for (const [i, story] of named.entries()) {
          await measureStory(engine, service, story, slots[offset + i]!);
          if ((i + 1) % 10 === 0) report();
        }
        console.log(`${engine}: ${named.length} stories selected`);
      } finally {
        await opened.close();
        service.close();
      }
      continue;
    }

    const playwright = await import("playwright");
    const browsers: Awaited<ReturnType<typeof launchBrowser>>[] = [];
    const services: ProbeService[] = [];
    // Each worker gets its own browser process so WebKit workers never share a compositor or vsync clock.
    const openWorker = async () => {
      const browser = await launchBrowser(playwright[engine]);
      browsers.push(browser);
      const service = await serveWithProbe(join(work, "page"), probe);
      services.push(service);
      const page = await browser.newPage({ viewport: { width, height } });
      await Promise.all([service.hello(), page.goto(`${service.url}stability.html`)]);
      return { browser, service };
    };
    try {
      const first = await openWorker();
      versions.push(`${engine} ${first.browser.version()}`);
      const { stories } = await call<{ stories: string[] }>(first.service, "info");
      const named = selectStories(stories);
      selected += named.length;
      const offset = slots.length;
      for (let i = 0; i < named.length; i++) slots.push({ runs: [], errors: [] });
      const poolCount = Math.min(workers, Math.max(1, named.length));
      const pool = [first, ...await Promise.all(Array.from({ length: poolCount - 1 }, openWorker))];
      let next = 0;
      let done = 0;
      await Promise.all(pool.map(async (worker) => {
        while (next < named.length) {
          const i = next++;
          await measureStory(engine, worker.service, named[i]!, slots[offset + i]!);
          done += 1;
          if (done % 10 === 0) report();
        }
      }));
      console.log(`${engine}: ${named.length} stories selected`);
    } finally {
      for (const service of services) service.close();
      await Promise.all(browsers.map((browser) => browser.close()));
    }
  }
  completed = true;
} finally {
  report();
}

const { pass, md } = report();
if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`, { flag: "a" });
console.log(md);
process.exitCode = pass ? 0 : 1;
