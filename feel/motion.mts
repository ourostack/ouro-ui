// Sweep every registry story in normal and reduced motion.
// Examples: node feel/motion.mts --engine chromium
//           node feel/motion.mts --engine chromium --story dialog --out .feel-motion-dialog
//           node feel/motion.mts --engine chromium --shard 2/4
// With --gate <measure> (repeatable), the run fails only on findings for those measures: CI's Feel gate (scripts/feel-gate.mjs).
import { mkdirSync, writeFileSync } from "node:fs";
import { fork } from "node:child_process";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { chromium, webkit, type Page } from "playwright";
import { buildAll, work } from "./engines.mts";
import { serveWithProbe, type ProbeService } from "./service.mts";
import { motionWorkers } from "./motion-workers.mts";
import type { RunResult } from "./probe/probe.ts";

const measures = ["motionProperties", "motionDurations", "motionEasing", "motionKeyboard", "motionFrequent", "motionReduced", "motionGesture", "motionInterruption", "motionSettleJumps"] as const;
type Measure = (typeof measures)[number];
type Target = { target: string; typing: boolean; arrows: boolean; gesture?: "range" | "drag"; menu: boolean };
type Located = Target & { x: number; y: number; axis: "x" | "y"; reachable: boolean; concealed?: boolean; focused: boolean; blocked?: string; absent?: string };
type Finished = RunResult & { stillMoving?: string[] };
/** Why a control a sweep looked for could not be reached. */
const why = (found: Located | undefined) => found?.absent ?? found?.blocked ?? "absent from the page";
interface Attempt {
  engine: string;
  story: string;
  motion: "normal" | "reduced";
  interaction: "exercise" | "frequent" | "gesture";
  target?: string;
  actions: Record<string, number>;
  incomplete: string[];
  skipped?: string[];
  result?: Finished;
  error?: string;
}

const { values } = parseArgs({
  options: {
    engine: { type: "string", multiple: true },
    story: { type: "string", multiple: true },
    fixtures: { type: "boolean", default: false },
    shard: { type: "string", default: "1/1" },
    gate: { type: "string", multiple: true },
    workers: { type: "string", default: "1" },
    "story-timeout": { type: "string", default: "120" },
    out: { type: "string", default: join(work, "motion") },
    width: { type: "string", default: "900" },
    height: { type: "string", default: "700" },
    "internal-discover": { type: "boolean", default: false },
    "internal-story": { type: "boolean", default: false },
  },
});
const engines = values.engine ?? ["webkit", "chromium"];
for (const name of engines) if (name !== "webkit" && name !== "chromium") throw new Error(`--engine must be webkit or chromium, not "${name}".`);
const workers = Number(values.workers);
if (!Number.isInteger(workers) || workers < 1 || workers > 8) throw new Error("--workers must be an integer from 1 to 8.");
const storyTimeout = Number(values["story-timeout"]) * 1000;
if (!Number.isFinite(storyTimeout) || storyTimeout <= 0 || storyTimeout > 2_147_483_647) throw new Error("--story-timeout must be a positive number of seconds.");
const match = /^([1-9]\d*)\/([1-9]\d*)$/.exec(values.shard);
if (!match || Number(match[1]) > Number(match[2])) throw new Error(`--shard takes <index>/<count>, such as 2/3, not "${values.shard}".`);
const shardIndex = Number(match[1]), shardCount = Number(match[2]);
const out = resolve(values.out);
mkdirSync(out, { recursive: true });
const gate = values.gate ?? [];
// The harness's own stories: `feel-fixture/` with --fixtures, and the others (`feel-timeout-fixture/`, `feel-reach-fixture/`) only when --story names them.
const fixture = (story: string) => /^feel(-[a-z]+)?-fixture\//.test(story);

async function call<T>(service: ProbeService, name: string, ...args: unknown[]): Promise<T> {
  const reply = await service.send({ type: "call", name, args });
  if (!reply.ok) throw new Error(`motion.${name} failed in the page: ${reply.error}`);
  return reply.value as T;
}

const attempts: Attempt[] = [];
const versions: string[] = [];
const selected: { engine: string; story: string }[] = [];
const available: { engine: string; stories: number }[] = [];
function report() {
  const notApplicable = (a: Attempt, measure: Measure) =>
    (measure === "motionReduced" && a.motion === "normal") ||
    (measure === "motionSettleJumps" && a.motion === "reduced") ||
    (measure === "motionKeyboard" && a.interaction !== "exercise") ||
    (measure === "motionFrequent" && a.interaction !== "frequent") ||
    ((measure === "motionGesture" || measure === "motionInterruption") && a.interaction !== "gesture");
  const totals = Object.fromEntries(measures.map((measure) => {
    const applicable = attempts.filter((a) => !notApplicable(a, measure));
    const observed = applicable.filter((a) => typeof a.result?.measures[measure] === "number" && !a.result?.unmeasured?.[measure]);
    const failed = applicable.filter((a) => (a.result?.measures[measure] ?? 0) > 0);
    return [measure, {
      observed: observed.length,
      clean: observed.filter((a) => a.result!.settled && a.result!.measures[measure] === 0).length,
      failed: failed.length,
      findings: failed.reduce((sum, a) => sum + a.result!.measures[measure]!, 0),
      unmeasured: applicable.length - observed.length,
      notApplicable: attempts.length - applicable.length,
    }];
  })) as Record<Measure, { observed: number; clean: number; failed: number; findings: number; unmeasured: number; notApplicable: number }>;
  const incomplete = attempts.filter((a) => a.error || a.incomplete.length || !a.result || !a.result.settled || Object.keys(a.result.unmeasured ?? {}).length > 0 || measures.some((m) => typeof a.result!.measures[m] !== "number"));
  const exercises = attempts.filter((a) => a.interaction === "exercise");
  const byStory = new Map<string, Attempt[]>();
  for (const attempt of attempts) {
    const key = `${attempt.engine}\0${attempt.story}`;
    const group = byStory.get(key) ?? [];
    group.push(attempt);
    byStory.set(key, group);
  }
  const components: Record<string, Record<string, Record<Measure, {
    findings: number;
    unmeasuredStories: number;
    example?: { story: string; element: string; detail: string };
  }>>> = {};
  for (const { engine, story } of selected) {
    const component = story.split("/")[0]!;
    const group = ((components[engine] ??= {})[component] ??= Object.fromEntries(
      measures.map((measure) => [measure, { findings: 0, unmeasuredStories: 0 }]),
    ) as Record<Measure, { findings: number; unmeasuredStories: number; example?: { story: string; element: string; detail: string } }>);
    const storyAttempts = byStory.get(`${engine}\0${story}`) ?? [];
    for (const measure of measures) {
      const applicable = storyAttempts.filter((attempt) => !notApplicable(attempt, measure));
      const entry = group[measure];
      const interaction = measure === "motionFrequent" ? "frequent" :
        measure === "motionGesture" || measure === "motionInterruption" ? "gesture" : "exercise";
      const modes = measure === "motionReduced" ? ["reduced"] : measure === "motionSettleJumps" ? ["normal"] : ["normal", "reduced"];
      const gestureMeasure = measure === "motionGesture" || measure === "motionInterruption";
      if (gestureMeasure ? storyAttempts.some((attempt) => attempt.error) || applicable.some((attempt) => attempt.error || attempt.incomplete.length || !attempt.result?.settled ||
          typeof attempt.result.measures[measure] !== "number" || attempt.result.unmeasured?.[measure]) :
        modes.some((mode) => !storyAttempts.some((attempt) => attempt.interaction === interaction && attempt.motion === mode)) ||
        !applicable.length || applicable.some((attempt) => attempt.error || attempt.incomplete.length || !attempt.result?.settled ||
          typeof attempt.result.measures[measure] !== "number" || attempt.result.unmeasured?.[measure])) entry.unmeasuredStories++;
      for (const attempt of applicable) {
        entry.findings += attempt.result?.measures[measure] ?? 0;
        const detail = attempt.result?.motionDetails?.find((item) => item.measure === measure);
        if (detail && !entry.example) entry.example = { story, element: detail.element, detail: detail.detail };
      }
    }
  }
  const componentRows = Object.entries(components).flatMap(([engine, groups]) =>
    Object.entries(groups).flatMap(([component, entries]) => measures.map((measure) => {
      const entry = entries[measure];
      const example = entry.example ? `${entry.example.story}: \`${entry.example.element.replaceAll("|", "\\|")}\`` : "—";
      return `| ${engine} | ${component} | ${measure} | ${entry.findings} | ${entry.unmeasuredStories} | ${example} |`;
    })),
  );
  const unmeasuredStories = Object.fromEntries(measures.map((measure) => [measure,
    Object.values(components).flatMap((groups) => Object.values(groups))
      .reduce((sum, group) => sum + group[measure].unmeasuredStories, 0),
  ])) as Record<Measure, number>;
  const storySets = engines.map((engine) => selected.filter((item) => item.engine === engine).map((item) => item.story).sort().join("\0"));
  const pass = available.length === engines.length && available.every((entry) => entry.stories > 0) &&
    selected.length > 0 && storySets.every((stories) => stories === storySets[0]) &&
    exercises.length === selected.length * 2 && incomplete.length === 0 &&
    measures.every((measure) => totals[measure].findings === 0 && unmeasuredStories[measure] === 0);
  // With --gate, only findings for the gated measures fail the run, and so does a gated name that is no motion measure. A
  // story whose gated attempts all errored is not proven: listed, not failed, because the sweep's own harness can err on a
  // story with no finding to show. A component none of whose stories is proven fails, since the gate would prove nothing.
  const unknown = gate.filter((m) => !(measures as readonly string[]).includes(m));
  const gatedOf = (a: Attempt) => gate.filter((m) => !unknown.includes(m) && !notApplicable(a, m as Measure) && (a.result?.measures[m as Measure] ?? 0) > 0) as Measure[];
  const gated = attempts.filter((a) => gatedOf(a).length > 0);
  const errored = attempts.filter((a) => a.error);
  const proof = new Map<string, { engine: string; component: string; stories: number; unproven: number }>();
  for (const { engine, story } of selected) {
    const component = story.split("/")[0]!;
    const entry = proof.get(`${engine}\0${component}`) ?? { engine, component, stories: 0, unproven: 0 };
    proof.set(`${engine}\0${component}`, entry);
    entry.stories++;
    const tries = attempts.filter((a) => a.engine === engine && a.story === story && gate.some((m) => !unknown.includes(m) && !notApplicable(a, m as Measure)));
    if (tries.every((a) => a.error || !a.result)) entry.unproven++;
  }
  const unproven = [...proof.values()].filter((entry) => entry.unproven > 0);
  const noneProven = unproven.filter((entry) => entry.unproven === entry.stories);
  const gatePass = available.length === engines.length && selected.length > 0 && unknown.length === 0 && gated.length === 0 && noneProven.length === 0;
  const prefixOf = (a: Attempt) => `${a.engine} ${a.story} ${a.motion} ${a.interaction}${a.target ? ` on \`${a.target}\`` : ""}`;
  const gateMd = [
    `## Ouro Feel motion gate (${gate.join(", ")}): ${gatePass ? "pass" : "fail"}`, "",
    `${versions.join(", ")}: ${selected.length} engine/story pairs selected, ${attempts.length} attempts, ${gated.length} with gated findings, ${errored.length} errored. Only findings for ${gate.join(", ")} fail this run; its other findings are in the JSON report.`,
    ...unknown.map((m) => `- ${m} is not a motion measure.`),
    ...(selected.length === 0 ? ["- No story was selected."] : []),
    ...gated.flatMap((a) => gatedOf(a).map((m) => `- ${prefixOf(a)}: ${m} = ${a.result!.measures[m]}; ${JSON.stringify(a.result!.motionDetails?.filter((d) => d.measure === m) ?? [])}`)),
    ...noneProven.map((entry) => `- ${entry.engine} ${entry.component}: none of its ${entry.stories} stories is proven, so the gate proves nothing for it.`),
    ...errored.map((a) => `- ${prefixOf(a)}: not proven, the attempt errored: ${a.error}`),
    ...(unproven.length > 0 ? ["", "| Engine | Component | Stories | Not proven |", "| --- | --- | ---: | ---: |", ...unproven.map((entry) => `| ${entry.engine} | ${entry.component} | ${entry.stories} | ${entry.unproven} |`)] : []),
  ].join("\n");
  const rows = measures.map((m) => `| ${m} | ${totals[m].observed} | ${totals[m].clean} | ${totals[m].failed} | ${totals[m].findings} | ${totals[m].unmeasured} | ${totals[m].notApplicable} | ${unmeasuredStories[m]} |`);
  const details = attempts.flatMap((a) => {
    const prefix = `${a.engine} ${a.story} ${a.motion} ${a.interaction}${a.target ? ` on \`${a.target}\`` : ""}`;
    const lines = a.incomplete.map((reason) => `- ${prefix}: incomplete: ${reason}`);
    if (a.error) lines.push(`- ${prefix}: error: ${a.error}`);
    if (!a.result) return [...lines, `- ${prefix}: no result.`];
    for (const m of measures) {
      const reason = a.result.unmeasured?.[m];
      if (!notApplicable(a, m) && (reason || typeof a.result.measures[m] !== "number")) lines.push(`- ${prefix}: ${m} unmeasured: ${reason ?? "probe returned no value"}.`);
      if ((a.result.measures[m] ?? 0) > 0) lines.push(`- ${prefix}: ${m} = ${a.result.measures[m]}; ${JSON.stringify(a.result.motionDetails?.filter((d) => d.measure === m) ?? [])}`);
    }
    for (const [key, reason] of Object.entries(a.result.unmeasured ?? {})) {
      if (!measures.includes(key as Measure)) lines.push(`- ${prefix}: ${key} unmeasured: ${reason}.`);
    }
    if (!a.result.settled) lines.push(`- ${prefix}: still animating at the end of observation${a.result.stillMoving?.length ? `: ${a.result.stillMoving.join("; ")}` : ""}.`);
    return lines;
  });
  const md = [
    `## Ouro Feel motion: ${pass ? "pass" : "incomplete or failed"}`, "",
    `${versions.join(", ")}: ${available.map((a) => `${a.engine}: ${a.stories} matching stories before sharding`).join("; ")}; ${selected.length} engine/story pairs selected, ${exercises.length} of ${selected.length * 2} normal/reduced exercises recorded; ${attempts.length} total attempts, ${incomplete.length} incomplete attempts.`,
    "Each exercise runs the story's play function, discovers visible controls, repeats hover and activation, reverses activation without waiting, and tries applicable keyboard input; it renders the story again to reach a control that an earlier one took away or covered. Gesture attempts are recorded separately. Unobserved measures and a play function that failed remain incomplete.", "",
    "| Measure | Observed attempts | Clean | Attempts with findings | Findings | Unmeasured attempts | Not applicable to attempt | Stories not proven |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |", ...rows, "",
    "### Components", "",
    "| Engine | Component | Measure | Findings | Stories not proven | Example story and element |",
    "| --- | --- | --- | ---: | ---: | --- |", ...componentRows, "",
    "### Findings and unmeasured attempts", "", ...details,
  ].join("\n");
  if (!values["internal-discover"] && !values["internal-story"]) {
    writeFileSync(join(out, "motion-report.json"), `${JSON.stringify({ versions, available, selected, gate, gated: gated.length, unproven, attempts, totals, unmeasuredStories, components, incomplete: incomplete.length, pass: gate.length > 0 ? gatePass : pass }, null, 2)}\n`);
    writeFileSync(join(out, "motion-report.md"), `${gate.length > 0 ? gateMd : md}\n`);
  }
  return gate.length > 0 ? { pass: gatePass, md: gateMd } : { pass, md };
}

const internal = values["internal-discover"] || values["internal-story"];
const probe = internal ? join(work, "probe/ouro-feel-probe.js") : await buildAll();
if (!internal) {
  const workerProcesses = motionWorkers();
  type ChildReply = { stories?: string[]; version?: string; attempts?: Attempt[] };
  async function isolated(engine: string, story?: string): Promise<{ reply?: ChildReply; error?: string }> {
    const args = ["--engine", engine, "--story-timeout", values["story-timeout"], "--width", values.width, "--height", values.height,
      story === undefined ? "--internal-discover" : "--internal-story"];
    if (values.fixtures) args.push("--fixtures");
    if (story !== undefined) args.push("--story", story);
    const child = fork(new URL(import.meta.url), args, { detached: process.platform !== "win32", stdio: ["ignore", "ignore", "pipe", "ipc"] });
    workerProcesses.track(child);
    let reply: ChildReply | undefined;
    let output = "";
    child.stderr?.on("data", (chunk: Buffer) => { output = (output + chunk.toString()).slice(-4000); });
    child.on("message", (message: ChildReply) => { reply = message; });
    return await new Promise((done) => {
      let finished = false;
      const finish = (result: { reply?: ChildReply; error?: string }) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        done(result);
      };
      const timer = setTimeout(() => {
        if (child.pid) {
          workerProcesses.terminate(child);
          if (process.env.FEEL_VERBOSE) console.error(`${engine}: terminated worker group ${child.pid}`);
        }
        finish({ error: `${story === undefined ? "worker startup or discovery" : "story"} timed out after ${values["story-timeout"]} seconds` });
      }, storyTimeout);
      child.once("error", (error) => finish({ error: String(error) }));
      child.once("exit", (code) => finish(reply ? { reply } : { error: `worker exited ${code}: ${output}` }));
    });
  }
  for (const engine of engines) {
    const discovery = await isolated(engine);
    if (!discovery.reply?.stories) {
      available.push({ engine, stories: 0 });
      console.error(`${engine}: ${discovery.error ?? "worker returned no story list"}`);
      report();
      continue;
    }
    if (discovery.reply.version) versions.push(discovery.reply.version);
    const matching = discovery.reply.stories.filter((s) => values.fixtures
      ? s.startsWith("feel-fixture/") || (fixture(s) && !!values.story?.length)
      : !fixture(s))
      .filter((s) => !values.story?.length || values.story.some((part) => s === part || s.split("/")[0] === part));
    available.push({ engine, stories: matching.length });
    const names = matching.filter((_, i) => i % shardCount === shardIndex - 1);
    selected.push(...names.map((story) => ({ engine, story })));
    report();
    let next = 0, completed = 0;
    await Promise.all(Array.from({ length: Math.min(workers, names.length) }, async () => {
      while (next < names.length) {
        const story = names[next++]!;
        const result = await isolated(engine, story);
        if (result.reply?.attempts?.length) attempts.push(...result.reply.attempts);
        else attempts.push({ engine, story, motion: "normal", interaction: "exercise", actions: {}, incomplete: [],
          error: `${result.error ?? "worker returned no attempts"}; all its measures are unmeasured` });
        completed++;
        if (completed % 25 === 0) report();
        if (process.env.FEEL_VERBOSE || completed % 25 === 0) console.log(`${engine}: ${completed}/${names.length} stories`);
      }
    }));
  }
  const { pass, md } = report();
  console.log(md);
  if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`, { flag: "a" });
  process.exitCode = pass ? 0 : 1;
  workerProcesses.close();
} else {
const paint = (page: Page) => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => done())));
const settle = async (page: Page, service: ProbeService, story: string) => {
  await page.waitForTimeout(600);
  await call(service, "rest", story);
  await paint(page);
};
for (const engine of engines) {
  const browser = await (engine === "chromium" ? chromium : webkit).launch();
  versions.push(`${engine} ${browser.version()}`);
  const services: ProbeService[] = [];
  try {
    async function worker() {
      const service = await serveWithProbe(join(work, "page"), probe);
      services.push(service);
      let page: Page | undefined;
      let expired = false;
      let timer: ReturnType<typeof setTimeout>;
      const startup = (async () => {
        page = await browser.newPage({ viewport: { width: Number(values.width), height: Number(values.height) } });
        if (expired) {
          await page.close();
          throw new Error("worker startup timed out");
        }
        await Promise.all([service.hello(), page.goto(`${service.url}motion.html`)]);
        return { service, page };
      })();
      try {
        return await Promise.race([startup, new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error(`worker startup timed out after ${values["story-timeout"]} seconds`)), storyTimeout);
        })]);
      } catch (error) {
        expired = true;
        service.close();
        await page?.close().catch(() => {});
        throw error;
      } finally {
        clearTimeout(timer!);
      }
    }
    let first: Awaited<ReturnType<typeof worker>> | undefined;
    let stories: string[];
    try {
      first = await worker();
      let timer: ReturnType<typeof setTimeout>;
      try {
        ({ stories } = await Promise.race([call<{ stories: string[] }>(first.service, "info"), new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("story discovery timed out")), storyTimeout);
        })]));
      } finally {
        clearTimeout(timer!);
      }
      if (values["internal-discover"]) {
        process.send?.({ stories, version: `${engine} ${browser.version()}` });
        continue;
      }
    } catch (error) {
      first?.service.close();
      await first?.page.close().catch(() => {});
      available.push({ engine, stories: 0 });
      console.error(`${engine}: ${String(error)}`);
      report();
      continue;
    }
    const matching = stories.filter((s) => values.fixtures
      ? s.startsWith("feel-fixture/") || (fixture(s) && !!values.story?.length)
      : !fixture(s))
      .filter((s) => !values.story?.length || values.story.some((part) => s === part || s.split("/")[0] === part));
    available.push({ engine, stories: matching.length });
    const names = matching.filter((_, i) => i % shardCount === shardIndex - 1);
    selected.push(...names.map((story) => ({ engine, story })));
    report();
    const pool = [first, ...Array.from({ length: Math.max(0, Math.min(workers, names.length) - 1) }, () => undefined)];
    let next = 0, completed = 0;
    await Promise.all(pool.map(async (initial) => {
      let current = initial;
      while (next < names.length) {
        const story = names[next++]!;
        if (!current) {
          try {
            current = await worker();
          } catch (error) {
            attempts.push({ engine, story, motion: "normal", interaction: "exercise", actions: {}, incomplete: [], error: String(error) });
            completed++;
            report();
            continue;
          }
        }
        const { service, page } = current;
        const controller = new AbortController();
        const storyAttempts: Attempt[] = [];
        let currentMotion: "normal" | "reduced" = "normal";
        const runStory = async () => {
        const attempts = storyAttempts;
        for (const motion of ["normal", "reduced"] as const) {
          currentMotion = motion;
          const attempt: Attempt = { engine, story, motion, interaction: "exercise", actions: {}, incomplete: [] };
          const gestures = new Map<string, "range" | "drag">();
          const seen = new Set<string>();
          const count = (name: string) => { attempt.actions[name] = (attempt.actions[name] ?? 0) + 1; };
          try {
            await page.emulateMedia({ reducedMotion: motion === "reduced" ? "reduce" : "no-preference" });
            const prepared = await call<{ playError?: string }>(service, "prepare", story);
            if (prepared.playError) attempt.incomplete.push(`Storybook play function failed: ${prepared.playError}`);
            async function locate(target: string, ancestors: string[], focus: boolean): Promise<Located | undefined> {
              const reached = (found: Located | undefined) => !!found && (focus ? found.focused : found.reachable);
              let found = await call<Located | undefined>(service, "locate", target, focus);
              // A control the pointer reaches that takes no focus, or one only the keyboard reaches, is where it should be.
              if (reached(found) || found?.concealed || (focus && found?.reachable)) return found;
              for (const ancestor of ancestors) {
                const opener = await call<Located | undefined>(service, "locate", ancestor, false);
                if (!opener?.reachable) continue;
                await page.mouse.click(opener.x, opener.y);
                await paint(page);
                found = await call<Located | undefined>(service, "locate", target, focus);
                if (reached(found)) return found;
              }
              // What the sweep did since it found the control took it away or covered it (a choice that closed its popup,
              // a filter, a dismissal, another popup): render the story afresh and open the way to it again.
              return await reset(target, ancestors, focus);
            }
            async function reset(target: string, ancestors: string[], focus: boolean): Promise<Located | undefined> {
              await call(service, "reset", story);
              count("reset");
              for (const ancestor of ancestors) {
                const opener = await call<Located | undefined>(service, "locate", ancestor, false);
                if (!opener?.reachable) break;
                await page.mouse.click(opener.x, opener.y);
                await paint(page);
              }
              return await call<Located | undefined>(service, "locate", target, focus);
            }
            async function visit(targets: Target[], ancestors: string[]): Promise<void> {
              for (const target of targets) {
                if (seen.has(target.target)) continue;
                if (seen.size >= 100 || ancestors.length >= 20) {
                  attempt.incomplete.push("control discovery limit reached");
                  return;
                }
                seen.add(target.target);
                if (target.gesture) gestures.set(target.target, target.gesture);
                try {
                  const position = await locate(target.target, ancestors, false);
                  if (position?.concealed) (attempt.skipped ??= []).push(`${target.target}: visually hidden, so only the keyboard reaches it`);
                  else if (!position || !position.reachable) {
                    attempt.incomplete.push(`${target.target}: not reachable by pointer: ${why(position)}`);
                    continue;
                  }
                  if (!position.concealed) {
                    for (let i = 0; i < 2; i++) {
                      await page.mouse.move(0, 0);
                      await page.mouse.move(position.x, position.y);
                      await paint(page);
                      count("hover");
                    }
                    const before = new Set((await call<Target[]>(service, "targets")).map((item) => item.target));
                    await page.mouse.click(position.x, position.y);
                    await paint(page);
                    await page.mouse.click(position.x, position.y);
                    count("reversal");
                    count("click"); count("click");
                    await page.mouse.click(position.x, position.y);
                    count("click");
                    await paint(page);
                    const revealed = (await call<Target[]>(service, "targets")).filter((item) => !before.has(item.target));
                    await visit(revealed, [...ancestors, target.target]);
                  }
                  const keys = ["Tab", ...(target.arrows ? ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"] : []), "Enter", "Space"];
                  for (const key of keys) {
                    const located = await locate(target.target, ancestors, true);
                    if (!located?.focused) {
                      (attempt.skipped ??= []).push(`${target.target}: not focusable, so ${key} cannot reach it`);
                      continue;
                    }
                    await page.keyboard.press(key);
                    count(key);
                    await paint(page);
                  }
                  if (target.typing) {
                    const located = await locate(target.target, ancestors, true);
                    if (located?.focused) {
                      await page.keyboard.type("a");
                      count("typing");
                    } else (attempt.skipped ??= []).push(`${target.target}: not focusable, so typing cannot reach it`);
                  }
                } catch (error) {
                  if (controller.signal.aborted) throw error;
                  attempt.incomplete.push(`${target.target}: ${String(error)}`);
                }
              }
            }
            await visit(await call<Target[]>(service, "targets"), []);
            await settle(page, service, story);
            attempt.result = await call<Finished>(service, "finish");
            attempts.push(attempt);
            for (const [target, kind] of gestures) {
              const gesture: Attempt = { engine, story, motion, interaction: "gesture", target, actions: {}, incomplete: [] };
              if (kind === "range") {
                continue;
              }
              try {
                const started = await call<boolean>(service, "beginGesture", story, target);
                const position = started ? await call<Located | undefined>(service, "locate", target, false) : undefined;
                if (!position?.reachable) {
                  gesture.incomplete.push("gesture target is no longer reachable");
                } else {
                  const dragFrom = async (from: Located) => {
                    await page.mouse.move(from.x, from.y);
                    await page.mouse.down();
                    for (const distance of [10, 20, 30]) {
                      await page.mouse.move(from.x + (from.axis === "x" ? distance : 0), from.y + (from.axis === "y" ? distance : 0));
                      await paint(page);
                      await paint(page);
                    }
                    await page.mouse.up();
                  };
                  // The first release settles untouched, so the settle can be watched to rest.
                  await dragFrom(position);
                  await settle(page, service, story);
                  const again = await call<Located | undefined>(service, "locate", target, false);
                  if (!again?.reachable) gesture.incomplete.push("gesture target is not reachable after its first release");
                  else {
                    // The second is pressed again at once, to interrupt whatever the release started.
                    await dragFrom(again);
                    await paint(page);
                    await page.mouse.down();
                    await paint(page);
                    await page.mouse.up();
                    gesture.actions.interrupt = 1;
                  }
                  gesture.actions.drag = again?.reachable ? 2 : 1;
                }
                if (started) {
                  await settle(page, service, story);
                  gesture.result = await call<Finished>(service, "finish");
                }
              } catch (error) {
                if (controller.signal.aborted) throw error;
                gesture.error = String(error);
                await page.mouse.up().catch(() => {});
              }
              attempts.push(gesture);
            }
            const frequent: Attempt = { engine, story, motion, interaction: "frequent", actions: {}, incomplete: [] };
            try {
              await call(service, "prepare", story);
              await call<Finished>(service, "finish");
              await call(service, "beginFrequent", story);
              const frequentTargets = await call<Target[]>(service, "targets");
              for (const target of frequentTargets) {
                let position = await call<Located | undefined>(service, "locate", target.target, false);
                if (position?.concealed) {
                  (frequent.skipped ??= []).push(`${target.target}: visually hidden, so no pointer hovers it`);
                  continue;
                }
                if (!position?.reachable) {
                  // An earlier control's popup or dismissal is in the way: render the story afresh, as the exercise does.
                  await call(service, "reset", story);
                  frequent.actions.reset = (frequent.actions.reset ?? 0) + 1;
                  position = await call<Located | undefined>(service, "locate", target.target, false);
                }
                if (!position?.reachable) {
                  frequent.incomplete.push(`${target.target}: not reachable for repeated hover: ${why(position)}`);
                  continue;
                }
                for (let i = 0; i < 2; i++) {
                  await page.mouse.move(0, 0);
                  await page.mouse.move(position.x, position.y);
                  await paint(page);
                  frequent.actions.hover = (frequent.actions.hover ?? 0) + 1;
                }
                if (target.menu) {
                  for (let i = 0; i < 4; i++) {
                    const trigger = await call<Located | undefined>(service, "locate", target.target, false);
                    if (!trigger?.reachable) {
                      frequent.incomplete.push(`${target.target}: menu trigger not reachable for repeated open and close: ${why(trigger)}`);
                      break;
                    }
                    await page.mouse.click(trigger.x, trigger.y);
                    await paint(page);
                    frequent.actions.menu = (frequent.actions.menu ?? 0) + 1;
                  }
                }
              }
              for (const target of seen) {
                if (!frequentTargets.some((item) => item.target === target)) (frequent.skipped ??= []).push(`${target}: absent from the frequent-interaction state`);
              }
              await settle(page, service, story);
              frequent.result = await call<Finished>(service, "finish");
            } catch (error) {
              if (controller.signal.aborted) throw error;
              frequent.error = String(error);
            }
            attempts.push(frequent);
          } catch (error) {
            if (controller.signal.aborted) throw error;
            attempt.error = String(error);
            if (!attempts.includes(attempt)) attempts.push(attempt);
          }
        }
        };
        let timer: ReturnType<typeof setTimeout>;
        const task = runStory();
        const timedOut = await Promise.race([
          task.then(() => false),
          new Promise<true>((done) => { timer = setTimeout(() => done(true), storyTimeout); }),
        ]).finally(() => clearTimeout(timer!));
        if (timedOut) {
          controller.abort();
          service.close();
          await page.close().catch(() => {});
          await task.catch(() => {});
          attempts.push({ engine, story, motion: currentMotion, interaction: "exercise", actions: {}, incomplete: [], error: `story timed out after ${values["story-timeout"]} seconds; all its measures are unmeasured` });
          current = undefined;
        } else {
          attempts.push(...storyAttempts);
        }
        completed++;
        if (completed % 25 === 0) report();
        if (process.env.FEEL_VERBOSE || completed % 25 === 0) console.log(`${engine}: ${completed}/${names.length} stories`);
      }
    }));
  } finally {
    for (const service of services) service.close();
    await browser.close();
  }
}
const { pass } = report();
if (values["internal-story"]) process.send?.({ attempts });
process.exitCode = pass ? 0 : 1;
}
