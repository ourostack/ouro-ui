// Sweep every registry story in normal and reduced motion (a gate sweeps only the preferences its measures are judged in).
// Examples: node feel/motion.mts --engine chromium
//           node feel/motion.mts --engine chromium --story dialog --out .feel-motion-dialog
//           node feel/motion.mts --engine chromium --shard 2/4
// --gate <measure> (repeatable) selects the measures CI's Feel gate judges. Discovery and allowance delivery must succeed.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fork } from "node:child_process";
import { on } from "node:events";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium, webkit, type Page, type Request } from "playwright";
import { launchBrowser } from "../scripts/chromium-launch.mjs";
import { buildAll, work } from "./engines.mts";
import { serveWithProbe, type ProbeService } from "./service.mts";
import { motionWorkers, passSlots } from "./motion-workers.mts";
import { layoutAllowances } from "./layout-allowed.mts";
import { componentModesUnproven, modesUnproven, notApplicable, sweptModes, type MotionMode } from "./motion-modes.mts";
import type { RunResult } from "./probe/probe.ts";

const measures = ["motionProperties", "motionDurations", "motionEasing", "motionKeyboard", "motionFrequent", "motionReduced", "motionGesture", "motionInterruption", "motionSettleJumps", "motionHardCuts"] as const;
type Measure = (typeof measures)[number];
/** What a tooltip says, and the control it is of when the page can tell: its name, what it says, whether it is held off, and whether a fresh page gave it that name. */
type TipOf = { says: string; words: string; trigger?: { name: string; look: string; off: boolean; own: boolean } };
type Target = { target: string; look: string; node: number; undrawn?: boolean; typing: boolean; arrows: boolean; gesture?: "range" | "drag"; menu: boolean; haspopup?: boolean; tooltip?: boolean; tooltipContent?: boolean; tipOf?: TipOf; plain?: boolean; native?: boolean; tabIndex?: number; catalogue?: string; kind?: string; command?: boolean; popup?: number; moved?: string };
/**
 * Whether two looks saw one tooltip: the same words on the same control, in the same state. A control that kept its name
 * from a fresh page is the same one with new words (a reaction whose count changed); any other is only while it says the
 * same. One whose control the page could not tell matches any with its words, so who asks says whether that is enough.
 */
const sameTip = (a: TipOf, b: TipOf): boolean => a.says === b.says && (!a.trigger || !b.trigger ||
  (a.trigger.name === b.trigger.name && a.trigger.off === b.trigger.off && ((a.trigger.own && b.trigger.own) || a.trigger.look === b.trigger.look)));
/** Whether a press or a hover reached its control, and if not, where it went. */
type Landing = { landed: boolean; wentTo?: string; absent?: boolean };
/** Whether a hover reached its control, and if not, where it went and whether the control moved off the point. */
type Hovered = Landing & { moved?: boolean; gone?: boolean };
type Pressed = Landing & { present: boolean; under: boolean; cover?: string; hiddenBy?: string; movedTo?: { x: number; y: number }; expanded: string | null; haspopup?: boolean; selected: string | null; targets: Target[] };
// A typing step names where the text went when the sweep found what it revealed: the field itself, or where it handed focus.
// A step with `presses` is pressed that many times, not the usual three: what it leads to was on the page only between them.
type Step = { target: string; selected?: string | null; key?: string; type?: string; typedInto?: string; presses?: 1 | 2 };
/** A control's structural path without copy suffixes, sibling indices or rows, to match a control shifted by an unplayed sibling on reset. */
const shapeOf = (name: string) => name.replace(/~\d+(?=⇢|$)/g, "").replace(/(?::\d+|@[^>⇢]*)(?=(?:>|⇢|$))/g, "");
/** The rows of long lists a control's name says it is in (`@<key>`), so a control in one row never answers for another's. */
const rowsOf = (name: string) => (name.match(/@[^>⇢]*/g) ?? []).join(">");
type Located = Target & { x: number; y: number; axis: "x" | "y"; reachable: boolean; concealed?: boolean; focused: boolean; focusedOn?: string; blocked?: string; absent?: string; otherLook?: boolean; unjudged?: string };
type Finished = RunResult & { stillMoving?: string[] };
/**
 * A catalogue: more than `CATALOGUE` controls that are one Ouro part in one shape inside one instance of a component
 * (`catalogue` in feel/fixture/motion.tsx), among the controls one step found, as a picker's emoji or a month's days are.
 * The sweep exercises the first `ALIKE` of them in full and presses each of the rest once, without hovering or keys, so a
 * press that jumps is still caught; `skipped` says so for each. A control in no catalogue is always exercised in full.
 */
const CATALOGUE = 12;
const ALIKE = 3;
/**
 * Tooltip's own timing, read from its source so the sweep keeps in step with it: how long a resting pointer waits before
 * one opens (`open`), how long after one closes a neighbour in its group still opens at once (`group`), and how long one
 * stays after the pointer leaves its trigger (`close`).
 */
const restingTiming = (() => {
  const source = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "../registry/ouro/components/ouro/tooltip/tooltip.tsx"), "utf8");
  const read = (name: string) => {
    const found = new RegExp(`^const ${name} = (\\d+);$`, "m").exec(source);
    if (!found) throw new Error(`feel/motion.mts reads Tooltip's ${name} from tooltip.tsx, which no longer declares \`const ${name} = <ms>;\`: update restingTiming.`);
    return Number(found[1]);
  };
  return { open: read("OPEN_DELAY"), group: read("GROUP_TIMEOUT"), close: read("CLOSE_DELAY") };
})();
/** Whether to exercise each of `targets` in full, in order: false for a catalogue's controls past its first `ALIKE`. */
function sample(targets: Target[]): boolean[] {
  const sizes = new Map<string, number>();
  for (const { catalogue } of targets) if (catalogue !== undefined) sizes.set(catalogue, (sizes.get(catalogue) ?? 0) + 1);
  const taken = new Map<string, number>();
  return targets.map(({ catalogue }) => {
    if (catalogue === undefined || sizes.get(catalogue)! <= CATALOGUE) return true;
    taken.set(catalogue, (taken.get(catalogue) ?? 0) + 1);
    return taken.get(catalogue)! <= ALIKE;
  });
}
const catalogueReason = (target: string) => `${target}: one of a catalogue of more than ${CATALOGUE} alike controls, after the first ${ALIKE}: pressed once, not hovered or keyed`;
/** Why a control alike to `ALIKE` that an earlier step exercised in full (a reaction an emoji added) is pressed once. */
const alikeReason = (target: string) => `${target}: alike to the ${ALIKE} of its kind already exercised in full: pressed once, not hovered or keyed`;
/** Why a command in a menu an alike control opens is not pressed, once `ALIKE` of its kind had theirs exercised in full. */
const menuReason = (target: string) => `${target}: in the menu of a control whose kind already opened ${ALIKE} menus, so ${ALIKE} menus of its kind already had their commands exercised in full: listed, not pressed`;
/**
 * Of the controls of one kind still to press once, those pressed: the next, the middle and the last (`ALIKE` of them).
 * Used for a kind whose first `ALIKE` were each gone after their first press, so each press of another costs opening its
 * way again (an emoji its picker closes after).
 */
function spread(names: string[]): Set<string> {
  if (names.length <= ALIKE) return new Set(names);
  return new Set(Array.from({ length: ALIKE }, (_, n) => names[Math.round((n * (names.length - 1)) / (ALIKE - 1))]!));
}
/** Why a control of a kind whose presses each close their way is not pressed, once `ALIKE` more of it were pressed once. */
const goneReason = (target: string) => `${target}: alike to the ${ALIKE} of its kind that were gone after their first press, and ${ALIKE} more of it (the next, the middle and the last) are pressed once: not pressed, since each press closes its way again`;
/** Why a control in a panel hidden until found is not visited. */
const undrawnReason = "in a panel hidden until found, which the page does not draw, so not hovered, pressed or keyed there";
/** Why a control that moved after the sweep found it at rest is not pressed. */
const outOfReach = "it moved after the sweep found it at rest, and nothing reached it where it went within 1.5 s";
/** Why a control a sweep looked for could not be reached. */
const why = (found: Located | undefined) => found?.absent ?? found?.blocked ?? "absent from the page";
interface Attempt {
  engine: string;
  story: string;
  motion: "normal" | "reduced";
  interaction: "exercise" | "frequent" | "gesture";
  target?: string;
  actions: Record<string, number>;
  /** The same actions, by the control they were made on: the controls the attempt visited. */
  controls?: Record<string, Record<string, number>>;
  incomplete: string[];
  skipped?: string[];
  /** What each tooltip the attempt visited says, by the control it is of, since two tooltips of one name add up under it. */
  tips?: Record<string, string[]>;
  /** Failed in-place replay steps before a fresh render, without changing the attempt's verdict. */
  replayFailures?: { target: string; focus: boolean; steps: { opener: string; stage: "opener" | "target"; reason: string }[] }[];
  /** How many waits for a control a hover may show ended without it, each up to 1.5 s. */
  hoverWaits?: number;
  /** How long the attempt took, in milliseconds. */
  ms?: number;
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
    "reuse-build": { type: "boolean", default: false },
    modes: { type: "string" },
    "internal-discover": { type: "boolean", default: false },
    "internal-story": { type: "boolean", default: false },
    "internal-allowances": { type: "boolean", default: false },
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
// A gate sweeps only the motion preferences its measures are judged in (motion-modes.mts); the parent hands its workers the list.
const modes: MotionMode[] = values.modes ? (values.modes.split(",") as MotionMode[]) : sweptModes(gate);
for (const mode of modes) if (mode !== "normal" && mode !== "reduced") throw new Error(`--modes takes normal, reduced or both, not "${mode}".`);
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
let handoffFailed = false;
function report() {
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
      const needed = (["normal", "reduced"] as const).filter((motion) => modes.includes(motion) && !notApplicable({ motion, interaction }, measure));
      const gestureMeasure = measure === "motionGesture" || measure === "motionInterruption";
      if (gestureMeasure ? storyAttempts.some((attempt) => attempt.error) || applicable.some((attempt) => attempt.error || attempt.incomplete.length || !attempt.result?.settled ||
          typeof attempt.result.measures[measure] !== "number" || attempt.result.unmeasured?.[measure]) :
        needed.some((mode) => !storyAttempts.some((attempt) => attempt.interaction === interaction && attempt.motion === mode)) ||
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
  // After discovery and allowance delivery, the gate rejects unknown measures and judges findings for the named measures.
  // A story error leaves it unproven, but a sibling can still prove the component in that motion preference.
  const unknown = gate.filter((m) => !(measures as readonly string[]).includes(m));
  const gatedOf = (a: Attempt) => gate.filter((m) => !unknown.includes(m) && !notApplicable(a, m as Measure) && (a.result?.measures[m as Measure] ?? 0) > 0) as Measure[];
  const gated = attempts.filter((a) => gatedOf(a).length > 0);
  // A gated measure an attempt ran but could not see (an animated custom property, say) is not 0, so it fails the gate.
  const blindOf = (a: Attempt) => a.error || !a.result ? [] : gate.filter((m) => !unknown.includes(m) && !notApplicable(a, m as Measure) &&
    (a.result!.unmeasured?.[m] || typeof a.result!.measures[m as Measure] !== "number")) as Measure[];
  const blind = attempts.filter((a) => blindOf(a).length > 0);
  const errored = attempts.filter((a) => a.error);
  // A story with no measured gated attempt is unproven; one measured in some motion preference it was gated in but not in
  // another is partial, and names that preference. A component is proven only while each preference its stories were gated
  // in is measured by one of them: normal results never stand for reduced motion, or the other way round.
  const proof = new Map<string, { engine: string; component: string; stories: number; unproven: number; partial: { story: string; missing: MotionMode[] }[]; missing: MotionMode[] }>();
  const triesOf = new Map<string, Attempt[][]>();
  for (const { engine, story } of selected) {
    const component = story.split("/")[0]!;
    const key = `${engine}\0${component}`;
    const entry = proof.get(key) ?? { engine, component, stories: 0, unproven: 0, partial: [], missing: [] };
    proof.set(key, entry);
    entry.stories++;
    const tries = attempts.filter((a) => a.engine === engine && a.story === story && gate.some((m) => !unknown.includes(m) && !notApplicable(a, m as Measure)));
    triesOf.set(key, [...triesOf.get(key) ?? [], tries]);
    if (tries.every((a) => a.error || !a.result)) entry.unproven++;
    else {
      const missing = modesUnproven(tries);
      if (missing.length > 0) entry.partial.push({ story, missing });
    }
  }
  for (const [key, entry] of proof) entry.missing = componentModesUnproven(triesOf.get(key)!);
  const unproven = [...proof.values()].filter((entry) => entry.unproven > 0 || entry.partial.length > 0);
  const noneProven = unproven.filter((entry) => entry.unproven === entry.stories || entry.missing.length > 0);
  // Failed discovery still records a zero-story row. Only a successful discovery supplies the engine's version.
  const gatePass = !handoffFailed && versions.length === engines.length && available.length === engines.length && selected.length > 0 && unknown.length === 0 && gated.length === 0 && blind.length === 0 && noneProven.length === 0;
  const explanation = gatePass
    ? `Only findings for ${gate.join(", ")}, or an attempt that could not measure one, fail this run; its other findings are in the JSON report.`
    : "See the failures below. The JSON report includes the results the sweep collected.";
  const prefixOf = (a: Attempt) => `${a.engine} ${a.story} ${a.motion} ${a.interaction}${a.target ? ` on \`${a.target}\`` : ""}`;
  // The controls an exercise listed but could not try, or not with every action, each once with every reason it gave.
  const untried = attempts.filter((a) => a.interaction === "exercise").flatMap((a) => {
    const reasons = new Map<string, string[]>();
    for (const entry of a.incomplete) {
      const split = entry.indexOf(": ");
      const name = entry.slice(0, Math.max(split, 0));
      // An entry about the story (its play function failed) names no control: a control's name has no space.
      if (name && !/\s/.test(name)) reasons.set(name, [...(reasons.get(name) ?? []), entry.slice(split + 2)]);
    }
    return [...reasons].map(([name, why]) => `- ${prefixOf(a)}: \`${name}\`: ${why.join("; ")}`);
  });
  const gateMd = [
    `## Ouro Feel motion gate (${gate.join(", ")}): ${gatePass ? "pass" : "fail"}`, "",
    `${versions.join(", ")}: ${selected.length} engine/story pairs selected, ${attempts.length} attempts, ${gated.length} with gated findings, ${blind.length} that could not measure a gated measure, ${errored.length} errored. ${explanation}`,
    // Attempts that saw the measure, could not see it, or are not judged by it (motionReduced with motion on), its findings,
    // and the stories that left any part of it unproven (an incomplete or unsettled attempt), each counted apart.
    "", "| Measure | Observed | Unmeasured | Not applicable | Findings | Stories not proven |", "| --- | ---: | ---: | ---: | ---: | ---: |",
    ...gate.filter((m) => !unknown.includes(m)).map((m) => {
      const total = totals[m as Measure];
      return `| ${m} | ${total.observed} | ${total.unmeasured} | ${total.notApplicable} | ${total.findings} | ${unmeasuredStories[m as Measure]} |`;
    }), "",
    ...unknown.map((m) => `- ${m} is not a motion measure.`),
    ...available.filter(({ engine }) => !versions.some((v) => v.startsWith(`${engine} `))).map(({ engine }) => `- ${engine}: story discovery failed.`),
    ...(selected.length === 0 ? ["- No story was selected."] : []),
    ...gated.flatMap((a) => gatedOf(a).map((m) => `- ${prefixOf(a)}: ${m} = ${a.result!.measures[m]}; ${JSON.stringify(a.result!.motionDetails?.filter((d) => d.measure === m) ?? [])}`)),
    ...blind.flatMap((a) => blindOf(a).map((m) => `- ${prefixOf(a)}: ${m} unmeasured: ${a.result!.unmeasured?.[m] ?? "probe returned no value"}.`)),
    ...noneProven.map((entry) => entry.unproven === entry.stories
      ? `- ${entry.engine} ${entry.component}: none of its ${entry.stories} stories is proven, so the gate proves nothing for it.`
      : `- ${entry.engine} ${entry.component}: none of its ${entry.stories} stories is proven with ${entry.missing.join(" or ")} motion, so the gate proves nothing for it there.`),
    ...unproven.flatMap((entry) => entry.partial.map(({ story, missing }) => `- ${entry.engine} ${story}: not proven with ${missing.join(" or ")} motion, its pass there unmeasured.`)),
    ...errored.map((a) => `- ${prefixOf(a)}: not proven, the attempt errored: ${a.error}`),
    ...(unproven.length > 0 ? ["", "| Engine | Component | Stories | Not proven |", "| --- | --- | ---: | ---: |", ...unproven.map((entry) => `| ${entry.engine} | ${entry.component} | ${entry.stories} | ${entry.unproven} |`)] : []),
    ...(untried.length > 0 ? ["", "### Controls the sweep listed but could not fully try", "", ...untried] : []),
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
    `${versions.join(", ")}: ${available.map((a) => `${a.engine}: ${a.stories} matching stories before sharding`).join("; ")}; ${selected.length} engine/story pairs selected, ${exercises.length} of ${selected.length * modes.length} ${modes.join("/")} exercises recorded; ${attempts.length} total attempts, ${incomplete.length} incomplete attempts.`,
    "Each exercise runs the story's play function, discovers visible controls, repeats hover and activation, reverses activation without waiting, and tries applicable keyboard input; it renders the story again to reach a control that an earlier one took away or covered. Gesture attempts are recorded separately. Unobserved measures and a play function that failed remain incomplete.", "",
    "| Measure | Observed attempts | Clean | Attempts with findings | Findings | Unmeasured attempts | Not applicable to attempt | Stories not proven |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |", ...rows, "",
    "### Components", "",
    "| Engine | Component | Measure | Findings | Stories not proven | Example story and element |",
    "| --- | --- | --- | ---: | ---: | --- |", ...componentRows, "",
    "### Findings and unmeasured attempts", "", ...details,
  ].join("\n");
  if (!values["internal-discover"] && !values["internal-story"]) {
    writeFileSync(join(out, "motion-report.json"), `${JSON.stringify({ versions, available, selected, gate, modes, gated: gated.length, blind: blind.length, unproven, attempts, totals, unmeasuredStories, components, incomplete: incomplete.length, pass: gate.length > 0 ? gatePass : pass }, null, 2)}\n`);
    writeFileSync(join(out, "motion-report.md"), `${gate.length > 0 ? gateMd : md}\n`);
  }
  return gate.length > 0 ? { pass: gatePass, md: gateMd } : { pass, md };
}

type Allowances = ReturnType<typeof layoutAllowances>;
function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === "string");
}
function isAllowanceMap(value: unknown): value is Allowances {
  return value !== null && typeof value === "object" && !Array.isArray(value) && Object.values(value).every(isStringList);
}

// A story fork gets one snapshot before it opens any pages. A broken channel must not trigger a fresh scan.
async function receiveAllowances(): Promise<Allowances> {
  if (process.connected) {
    for await (const [allowed] of on(process, "message", { close: ["disconnect"], signal: AbortSignal.timeout(Math.ceil(storyTimeout)) })) {
      if (!isAllowanceMap(allowed)) throw new Error("Invalid motion worker layout allowances.");
      process.send?.({ receivedAllowances: true });
      return allowed;
    }
  }
  throw new Error("Missing motion worker layout allowances.");
}

const internal = values["internal-discover"] || values["internal-story"];
const built = join(work, "probe/ouro-feel-probe.js");
// --reuse-build takes the build a sweep before this one left (the gate's stability sweep), and builds when there is none.
const probe = internal || (values["reuse-build"] && existsSync(built) && existsSync(join(work, "page"))) ? built : await buildAll();
if (!internal) {
  const workerProcesses = motionWorkers();
  type ChildReply = { stories?: unknown; version?: unknown; allowed?: unknown; attempts?: Attempt[]; receivedAllowances?: boolean };
  // With exactly two workers and both motion modes, a story's normal and reduced passes are workers of their own, started in
  // story order as a slot frees, each under the story deadline from its own launch, startup included; each pass keeps what it
  // measured, and a pass the deadline cuts off is unmeasured on its own. The Feel gate sends `freeSlot` when its stability
  // sweep has ended, which adds that sweep's slot. Any other worker count or a single mode runs each story whole in one worker.
  const splitModes = workers === 2 && modes.length === 2 && modes.includes("normal") && modes.includes("reduced");
  const slots = passSlots(workers);
  process.on("message", (message: { freeSlot?: boolean }) => { if (message?.freeSlot === true) slots.grow(); });
  // Listening must not hold the sweep open once its stories are done.
  process.channel?.unref();
  async function isolated(engine: string, pass?: { story: string; allowed: Allowances }, only?: MotionMode): Promise<{ reply?: ChildReply; error?: string }> {
    const args = ["--engine", engine, "--story-timeout", values["story-timeout"], "--width", values.width, "--height", values.height,
      pass ? "--internal-story" : "--internal-discover", "--modes", only ?? modes.join(",")];
    if (values.fixtures) args.push("--fixtures");
    if (pass) args.push("--story", pass.story, "--internal-allowances");
    const child = fork(new URL(import.meta.url), args, { detached: process.platform !== "win32", stdio: ["ignore", "ignore", "pipe", "ipc"] });
    workerProcesses.track(child);
    let reply: ChildReply | undefined;
    let received = false;
    let output = "";
    child.stderr?.on("data", (chunk: Buffer) => { output = (output + chunk.toString()).slice(-4000); });
    child.on("message", (message: ChildReply) => {
      if (message?.receivedAllowances === true) received = true;
      else reply = message;
    });
    return await new Promise((done) => {
      let finished = false;
      const finish = (result: { reply?: ChildReply; error?: string }) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        // A sibling may prove a story's component, but cannot prove that this worker got its settings.
        if (pass && !received) {
          handoffFailed = true;
          done({ error: `layout allowance handoff failed: ${result.error ?? "no receipt from worker"}` });
        } else done(result);
      };
      const timer = setTimeout(() => {
        if (child.pid) {
          workerProcesses.terminate(child);
          if (process.env.FEEL_VERBOSE) console.error(`${engine}: terminated worker group ${child.pid}`);
        }
        finish({ error: `${pass ? "story" : "worker startup or discovery"} timed out after ${values["story-timeout"]} seconds` });
      }, storyTimeout);
      child.once("error", (error) => finish({ error: String(error) }));
      child.once("exit", (code) => finish(reply ? { reply } : { error: `worker exited ${code}: ${output}` }));
      if (pass) child.send(pass.allowed, (error) => {
        if (!error || finished) return;
        workerProcesses.terminate(child);
        finish({ error: `could not send layout allowances: ${error.message}` });
      });
    });
  }
  for (const engine of engines) {
    const discovery = await isolated(engine);
    const { stories, version, allowed } = discovery.reply ?? {};
    const failed = (reason: string) => {
      available.push({ engine, stories: 0 });
      console.error(`${engine}: ${reason}`);
      report();
    };
    if (!isStringList(stories) || stories.some((s) => !s.trim())) {
      failed(discovery.error ?? "discovery returned no valid story list");
      continue;
    }
    if (typeof version !== "string" || !version.trimEnd().startsWith(`${engine} `)) {
      failed("discovery returned no valid version");
      continue;
    }
    if (!isAllowanceMap(allowed)) {
      failed("discovery returned no valid layout allowances");
      continue;
    }
    versions.push(version);
    const matching = stories.filter((s) => values.fixtures
      ? s.startsWith("feel-fixture/") || (fixture(s) && !!values.story?.length)
      : !fixture(s))
      .filter((s) => !values.story?.length || values.story.some((part) => s === part || s.split("/")[0] === part));
    available.push({ engine, stories: matching.length });
    const names = matching.filter((_, i) => i % shardCount === shardIndex - 1);
    selected.push(...names.map((story) => ({ engine, story })));
    report();
    let next = 0, completed = 0;
    const done = () => {
      completed++;
      if (completed % 25 === 0) report();
      if (process.env.FEEL_VERBOSE || completed % 25 === 0) console.log(`${engine}: ${completed}/${names.length} stories`);
    };
    if (splitModes) {
      // Queue every pass, then record in story order, whichever story ends first.
      const passes = names.map((story) => ({ story, results: Promise.all(modes.map((mode) => slots.run(() => isolated(engine, { story, allowed }, mode)))) }));
      for (const { story, results: running } of passes) {
        const results = await running;
        for (const [index, result] of results.entries()) {
          if (result.reply?.attempts?.length) attempts.push(...result.reply.attempts);
          else attempts.push({ engine, story, motion: modes[index]!, interaction: "exercise", actions: {}, incomplete: [],
            error: `${result.error ?? "worker returned no attempts"}; all its ${modes[index]} motion measures are unmeasured` });
        }
        done();
      }
    } else {
      await Promise.all(Array.from({ length: Math.min(workers, names.length) }, async () => {
        while (next < names.length) {
          const story = names[next++]!;
          const result = await isolated(engine, { story, allowed });
          if (result.reply?.attempts?.length) attempts.push(...result.reply.attempts);
          else attempts.push({ engine, story, motion: "normal", interaction: "exercise", actions: {}, incomplete: [],
            error: `${result.error ?? "worker returned no attempts"}; all its measures are unmeasured` });
          done();
        }
      }));
    }
  }
  const { pass, md } = report();
  console.log(md);
  if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`, { flag: "a" });
  process.exitCode = pass ? 0 : 1;
  workerProcesses.close();
} else {
const supplied = values["internal-story"] && values["internal-allowances"] ? await receiveAllowances() : undefined;
const paint = (page: Page) => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => done())));
const settle = async (page: Page, service: ProbeService, story: string) => {
  await page.waitForTimeout(600);
  await call(service, "rest", story);
  await paint(page);
};
for (const engine of engines) {
  const browser = await launchBrowser(engine === "chromium" ? chromium : webkit);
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
        const allowed = supplied ?? layoutAllowances(join(dirname(fileURLToPath(import.meta.url)), ".."));
        await page.addInitScript((allowed) => { window.ouroFeelLayoutAllowed = allowed; }, allowed);
        if (expired) {
          await page.close();
          throw new Error("worker startup timed out");
        }
        await Promise.all([service.hello(), page.goto(`${service.url}motion.html`)]);
        return { service, page, allowed };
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
        process.send?.({ stories, version: `${engine} ${browser.version()}`, allowed: first.allowed });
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
        let currentInteraction: Attempt["interaction"] = "exercise";
        // A story that leaves the page (a submit or a link the fixture's guards never saw, or a script) takes the probe's
        // watch with it, and a call to the page it left is never answered: the story ends at once, saying where it went.
        // Only a new document counts; a history entry the page pushes for itself is not a navigation request.
        let leftFor: string | undefined;
        const leaves = (request: Request) => {
          if (leftFor !== undefined || !request.isNavigationRequest() || request.frame() !== page.mainFrame()) return;
          leftFor = `${request.method()} ${request.url()}`;
          controller.abort();
          service.close();
        };
        page.on("request", leaves);
        const runStory = async () => {
        const attempts = storyAttempts;
        for (const motion of modes) {
          currentMotion = motion;
          currentInteraction = "exercise";
          const attempt: Attempt = { engine, story, motion, interaction: "exercise", actions: {}, incomplete: [] };
          const started = performance.now();
          const gestures = new Map<string, "range" | "drag">();
          const seen = new Set<string>();
          // Every control a step has listed to visit, so one hidden until found that no step listed, and a press shows, is
          // revealed by that press.
          const queued = new Set<string>();
          // Controls only a key revealed, with the steps that reveal them, left until every other path has had its turn.
          const keyedLater: { item: Target; steps: Step[]; opens?: boolean }[] = [];
          // The tooltips a key left showing, each with every way a key showed it, looked at once all else has been visited: a
          // key that moves focus onto a control shows that control's tooltip, which the control's own visit may show too.
          const keyedTips: { item: Target; tipOf: TipOf; ways: Step[][] }[] = [];
          // The tooltips visited, or said not to be, each told from another under the same name (Edit's from Save's in its place).
          const tipsDone: TipOf[] = [];
          // The way to each control a step listed, where its tooltip is looked at.
          const ways = new Map<string, Step[]>();
          // The popups an Escape left open in this exercise.
          const escapeLeftOpen = new Set<string>();
          // Each control's catalogue (if any), so reset() can still match an Ouro part even when only one of its kind
          // exists on the fresh render and `place()` shortens its path with `…`.
          const catalogues = new Map<string, string>();
          const kinds = new Map<string, string>();
          // What each visited control said when it was found, so its first visit can tell it from another.
          const looks = new Map<string, string>();
          // The controls the pointer has located to hover and press: from then on, the page takes only the same one under
          // that name (`claim`).
          const claimed = new Set<string>();
          // The controls a resting pointer showed (a tooltip), each with the control the pointer rested on.
          const restedOn = new Map<string, string>();
          // The controls a hover showed (a message's action bar), each with the control the pointer was on.
          const hoverShownBy = new Map<string, string>();
          // Another control whose hover may have shown one, when the look that found it cannot tell: tried when what it was
          // taken for does not show it again.
          const hoverMayShow = new Map<string, string>();
          // The ones of those first seen after a press or a key, which may have shown them itself (an Undo a press adds to a card).
          const pressMayShow = new Set<string>();
          // The controls first seen after a press or a key in the very control that holds them, or a hover on another control
          // in it, which the hover on the one that holds them may have shown late: the pointer on a card's Undo is in the card too. One that says the same as one an alike control's hover showed is taken as that hover's; any other is in doubt.
          const insideMayShow = new Set<string>();
          // How many controls of one kind (`shapeOf`) hovers on one kind of control have failed to bring back since one last
          // did: a guess is not tried after `ALIKE`. One the story's first look found is counted apart, since no hover had to
          // show it: buttons that each leave for good never stop a late one being hovered for. So notices that each close on
          // their press, in one region or each in a row of its own, cost three waits, not one each, while a bar whose first
          // button leaves for good still has its others brought back.
          // Counted apart on a fresh render, where what left the page for good is back: failing to bring that back in the page
          // never stops it being hovered for there. A hover that shows one, on either, clears both.
          const notShownIn = new Map<string, number>();
          const notShownAfresh = new Map<string, number>();
          const firstLook = new Set<string>();
          const kindIn = (holder: string, name: string) => `${firstLook.has(name) ? "first" : "later"}\n${shapeOf(holder)}\n${shapeOf(name)}`;
          // The controls a hover was seen to show that it did not show again on a fresh render: not waited for there again.
          const notBackAfresh = new Set<string>();
          const mayShow = (holder: string, name: string, tries = notShownIn) => (tries.get(kindIn(holder, name)) ?? 0) < ALIKE;
          const tally = (holder: string, name: string, shown: boolean, tries = notShownIn) => {
            const kind = kindIn(holder, name);
            if (shown) for (const each of [notShownIn, notShownAfresh]) each.delete(kind);
            else tries.set(kind, (tries.get(kind) ?? 0) + 1);
          };
          const waited = (holder: string, name: string, shown: boolean, tries = notShownIn) => {
            tally(holder, name, shown, tries);
            if (!shown) attempt.hoverWaits = (attempt.hoverWaits ?? 0) + 1;
          };
          /** Takes the other control that may have shown `name` for the one that did, and that one for the other. */
          const swapShowers = (name: string) => {
            const [shower, other] = [hoverShownBy.get(name)!, hoverMayShow.get(name)!];
            hoverShownBy.set(name, other);
            hoverMayShow.set(name, shower);
          };
          /** Whether another control may have shown `name`: it is then taken for the one that did. */
          const otherShower = (name: string): boolean => {
            const other = hoverMayShow.get(name);
            if (other === undefined || other === hoverShownBy.get(name) || !mayShow(other, name)) return false;
            swapShowers(name);
            return true;
          };
          // The controls a hover landed on, each with the way to it: what shows inside one is hovered for there.
          const hoveredAt = new Map<string, Step[]>();
          /** The innermost control a hover landed on that holds `target` in the page (never across a popup's portal). */
          const hoveredHolder = (target: string): string | undefined => {
            const portal = target.lastIndexOf("⇢");
            for (let end = target.lastIndexOf(">"); end > portal; end = target.lastIndexOf(">", end - 1)) {
              if (hoveredAt.has(target.slice(0, end))) return target.slice(0, end);
            }
            return undefined;
          };
          // The tooltips keyboard focus showed on their trigger (Send's "Write a message first", as a Tab lands there), each with
          // that trigger and what it says, and the control whose Tab gave it focus, with that control's way: the way back
          // presses that Tab again and holds to the same trigger.
          const focusShownBy = new Map<string, { trigger: string; look: string; from: string; way: Step[] }>();
          // The tooltips a held-off trigger showed that were not taken, none credited to the key that moved focus there: one
          // still arriving at the deadline is a miss, in `incomplete`; one focus left as it came is gone as it would be for a
          // person, in `skipped`, and the last look does not list it again.
          const focusTipsMissed = new Set<string>();
          const focusTipsLeft = new Set<string>();
          // The ones that did not come back within the wait: they are not waited for again, so a bar that cannot be brought back costs 1.5 s once, not once per key.
          const hoverNotShownAgain = new Set<string>();
          // How many of each kind of alike control (`catalogue`) the attempt has exercised in full. Once a kind has `ALIKE`,
          // more of it that a later step shows (each reaction a picker's emoji adds) is pressed once, as a catalogue's are.
          const alikeDone = new Map<string, number>();
          // How many of each kind the attempt exercised in full were gone after their first press (an emoji its picker
          // closes after): once `ALIKE` of a kind were, every other of it costs reopening its way for each key, and is
          // pressed once instead.
          const alikeGone = new Map<string, number>();
          // For each kind of alike control (a list's rows' handles), the ones whose menus' commands the attempt exercised in
          // full: once `ALIKE` have, another's menu holds the same commands, and they are listed rather than pressed.
          const commandMenus = new Map<string, Set<string>>();
          // For each such kind, the `ALIKE` others the attempt presses once (`spread`); the rest are not pressed.
          const goneChosen = new Map<string, Set<string>>();
          const count = (name: string, target?: string) => {
            attempt.actions[name] = (attempt.actions[name] ?? 0) + 1;
            if (target === undefined) return;
            const on = ((attempt.controls ??= {})[target] ??= {});
            on[name] = (on[name] ?? 0) + 1;
          };
          try {
            await page.emulateMedia({ reducedMotion: motion === "reduced" ? "reduce" : "no-preference" });
            await page.mouse.move(0, 0);
            const prepared = await call<{ playError?: string; drew?: boolean; bootOpen?: boolean }>(service, "prepare", story);
            // The popups the story itself opened, as each fresh render leaves them: the only ones Escape may close for the
            // sweep, never one its own presses opened (the fixture forgets a popup once anything closes or moves it).
            await call(service, "markStoryPopups");
            // Every alike control any look found before the first fresh render, whose names are its own until then: one the
            // sweep never queued (a row drawn between two of its looks, gone by its last) is said at the end, not lost.
            const looked = new Map<string, Target>();
            // The catalogues keys showed, each member with every key and control it was pressed on that showed it, for the last
            // look to account for once per catalogue, whichever keys and controls showed which of it.
            const keyShownCatalogues = new Map<string, Map<string, Set<string>>>();
            let rendered = false;
            // Which controls of one kind (`shapeOf`) inside hovered controls were in one look together, each set of names once.
            const lookedTogether = new Map<string, Map<string, string[]>>();
            const look = async () => {
              const found = await call<Target[]>(service, "targets");
              if (!rendered) for (const item of found) if (item.catalogue !== undefined && !item.undrawn) looked.set(item.target, item);
              const together = new Map<string, string[]>();
              for (const { target, undrawn, plain } of found) {
                if (undrawn || plain || firstLook.has(target) || hoveredHolder(target) === undefined) continue;
                const shape = shapeOf(target);
                together.set(shape, [...(together.get(shape) ?? []), target]);
              }
              for (const [shape, names] of together) {
                const sets = lookedTogether.get(shape) ?? new Map<string, string[]>();
                lookedTogether.set(shape, sets.set(names.join("\n"), names));
              }
              return found;
            };
            if (prepared.playError) attempt.incomplete.push(`Storybook play function failed: ${prepared.playError}`);
            if (prepared.bootOpen) attempt.incomplete.push("A list was still holding its rows or owing its opening scroll when the first look had to be taken, so the rows it saw are not the list's own.");
            // In a story whose page drew controls of its own accord after its first paint (a long conversation filling in its
            // rows), what a press draws a frame at a time is all there before the sweep looks at or for a control.
            const drawnOut = async () => {
              if (prepared.drew) await call(service, "still");
            };
            /**
             * Where to hover to show again a control a hover showed: the row its own name says it is in, when it names a
             * long list's row, since one bar that follows the pointer is that row's only while that row is hovered; what
             * showed it otherwise. A named row that is gone, or that two rows claim, shows nothing, so no other row's
             * hover earns the control.
             */
            async function showerPoint(name: string): Promise<{ x: number; y: number } | undefined> {
              type RowPoint = { x: number; y: number } | { missing: string; covered?: string } | null;
              let row = await call<RowPoint>(service, "rowPoint", name);
              // The story's own popup over the row (a menu a fresh render opens again) is closed with Escape first, as a
              // person closes it to hover what lies behind, under the rules `uncover` keeps: up to three, each tried once.
              const coveredBy = (at: RowPoint) => (at && "covered" in at ? at.covered : undefined);
              const tried = new Set<string>();
              for (let layer = coveredBy(row); layer && !escapeLeftOpen.has(layer) && !tried.has(layer) && tried.size < 3; layer = coveredBy(row)) {
                tried.add(layer);
                await page.keyboard.press("Escape");
                count("Escape");
                const closedBy = performance.now() + 1000;
                do {
                  await paint(page);
                  row = await call<RowPoint>(service, "rowPoint", name);
                } while (coveredBy(row) === layer && performance.now() < closedBy);
                if (coveredBy(row) === layer) {
                  escapeLeftOpen.add(layer);
                  break;
                }
              }
              if (row) return "missing" in row ? undefined : row;
              const shower = hoverShownBy.get(name);
              if (shower === undefined) return undefined;
              const way = await call<Located | undefined>(service, "locate", shower, false, false);
              return way?.reachable ? { x: way.x, y: way.y } : undefined;
            }
            /** Whether focus can go to a control at all, natively or by its `tabIndex`. */
            const takesFocus = (item: Target) => !!item.native || (item.tabIndex ?? -1) >= 0;
            /** Looks for a control under its name, and for the same one once the sweep has acted on it. */
            const locateOwn = (target: string, focus: boolean, rest: boolean, opened = false, look: string | null = null) =>
              call<Located | undefined>(service, "locate", target, focus, rest, opened, look, claimed.has(target));
            /**
             * Finds a control and opens the way to it. With `rest`, a control the pointer will hover and press waits until
             * it has come to rest (the fixture's `rests`); a catalogue's control, pressed once at once, does not.
             */
            async function locate(target: string, ancestors: Step[], focus: boolean, rest = !focus): Promise<Located | undefined> {
              const reached = (found: Located | undefined) => !!found && (focus ? found.focused : found.reachable);
              // A tooltip keyboard focus showed on a held-off trigger is its trigger's: it is taken as it shows only while that
              // trigger, the same one, holds keyboard focus and shows it, and is shown again by the Tab that gave that trigger
              // focus, on the page as it stands or else on a fresh render with the way opened again. Otherwise the exercise is
              // incomplete, saying why, and no other tooltip in its place answers for it.
              const focused = focusShownBy.get(target);
              if (focused !== undefined) {
                type Tip = { trigger: string; look: string; tip?: string; why?: string } | undefined;
                // Taken only while it is still its trigger's once located, after the waits locating it takes.
                const still = async () => await call<boolean>(service, "tipStill", focused.trigger, focused.look, target);
                const taken = async (): Promise<Located | undefined> => {
                  const located = await locateOwn(target, focus, rest);
                  return await still() ? located : undefined;
                };
                if (await still()) {
                  const located = await taken();
                  if (located) return located;
                }
                const tab = async (from: Located | undefined): Promise<Tip> => {
                  if (!from?.focused) return undefined;
                  await page.keyboard.press("Tab");
                  await paint(page);
                  return await call<Tip>(service, "focusTip");
                };
                const same = (tip: Tip) => tip?.trigger === focused.trigger && tip.look === focused.look && tip.tip === target;
                let from = await locate(focused.from, focused.way, true);
                let tip = await tab(from);
                if (!same(tip)) {
                  from = await reset(focused.from, focused.way, true, false);
                  tip = await tab(from);
                }
                const located = same(tip) && await still() ? await taken() : undefined;
                if (located) return located;
                const why = !from?.focused ? `${focused.from}, whose Tab gave its trigger ${focused.trigger} focus, ${from?.absent ? "is gone" : "takes focus no more"}`
                  : tip === undefined ? `a Tab on ${focused.from} no longer gives its trigger ${focused.trigger} keyboard focus`
                  : tip.trigger !== focused.trigger ? `a Tab on ${focused.from} lands on ${tip.trigger}, not its trigger ${focused.trigger}`
                  : tip.look !== focused.look ? `its trigger ${focused.trigger} says something else now`
                  : tip.why !== undefined ? `its trigger ${focused.trigger} took keyboard focus, and ${tip.why}`
                  : tip.tip !== target ? `its trigger ${focused.trigger} showed another tooltip, ${tip.tip}`
                  : `its trigger ${focused.trigger} no longer showed it once it was found`;
                const note = `${target}: ${why}`;
                if (!attempt.incomplete.includes(note)) attempt.incomplete.push(note);
                // Nothing a press or a hover could act on, since another trigger's tooltip may show in its place: the reason is
                // already in `incomplete`.
                return undefined;
              }
              let found = await locateOwn(target, focus, rest);
              let stuck = false;
              // A control the pointer reaches that takes no focus, or one only the keyboard reaches, is where it should be.
              if (reached(found) || found?.concealed || (focus && found?.reachable)) return found;
              // A key that opened a modal (a thumbnail's Enter opening its lightbox) hid the control behind it: close the
              // modal as a person would, with Escape, and reach the control again before its next key.
              if (focus && found?.absent && await call<boolean>(service, "hiddenByModal", target)) {
                await page.keyboard.press("Escape");
                await paint(page);
                if (await call<boolean>(service, "unhidden", target)) {
                  found = await locateOwn(target, focus, rest);
                  if (reached(found)) return found;
                } else {
                  stuck = true;
                }
              }
              // Still hidden once its close had ended: if nothing else reaches the control, it was never judged, which is
              // not the same as having no keys.
              const settled = async (result: Located | undefined) => stuck && result?.absent && !reached(result) && await call<boolean>(service, "hiddenByModal", target) ? { ...result, unjudged: "still hidden by a modal after Escape and its close" } : result;
              found = await uncover(target, found, focus, rest);
              if (reached(found)) return found;
              // One a resting pointer showed is shown again the same way, never by a press, which would close it: the way
              // to the control it rests on is opened first, then the pointer rests there.
              const trigger = restedOn.get(target);
              if (trigger !== undefined && trigger !== target) {
                const at = ancestors.findLastIndex((step) => step.target === trigger);
                const way = await locate(trigger, at >= 0 ? ancestors.slice(0, at) : ancestors.slice(0, -1), false);
                if (way?.reachable && await restOn(trigger)) found = await locateOwn(target, focus, rest);
                return settled(found);
              }
              // One a hover showed (a message's action bar, which follows the pointer to another message) is shown again
              // the same way: the pointer leaves and comes back into the control that showed it, as a person's does, and
              // waits there for it, up to 1.5 s. When neither control that may have shown it does, it may have left for good on
              // its press, which says nothing of which one did: the first is tried first again on a fresh render.
              let other = false;
              while (hoverShownBy.has(target) && !hoverNotShownAgain.has(target)) {
                // Away first: leaving can redraw the list (the bar going), so where to come back is read after it.
                await page.mouse.move(0, 0);
                const way = await showerPoint(target);
                if (way) {
                  await page.mouse.move(way.x, way.y);
                  await call(service, "appears", target);
                  found = await locateOwn(target, focus, rest);
                  const shown = found !== undefined && !found.absent;
                  waited(hoverShownBy.get(target)!, target, shown);
                  if (shown && other) hoverMayShow.delete(target);
                  if (reached(found)) return found;
                }
                if (!other && otherShower(target)) {
                  other = true;
                  continue;
                }
                if (other && hoverMayShow.has(target)) swapShowers(target);
                if (way) hoverNotShownAgain.add(target);
                break;
              }
              // A control on the way that a hover showed (a message's action bar, whose menu holds the control) is
              // brought back as a person brings it back, by hovering what showed it, and the way is opened from there,
              // not from the outermost, whose press may take the bar away; from the outermost when that does not work.
              let from = 0;
              let fromAt: Located | undefined;
              for (let index = ancestors.length - 1; index > 0; index--) {
                const step = ancestors[index]!.target;
                const shower = hoverShownBy.get(step);
                if (shower === undefined || hoverNotShownAgain.has(step)) continue;
                fromAt = await call<Located | undefined>(service, "locate", step, false);
                if (!fromAt?.reachable) await page.mouse.move(0, 0);
                let other = false;
                while (!fromAt?.reachable) {
                  const way = await showerPoint(step);
                  if (!way) {
                    if (other || !otherShower(step)) break;
                    other = true;
                    continue;
                  }
                  await page.mouse.move(way.x, way.y);
                  // It may show a moment after the pointer arrives: up to 1.5 s.
                  const shownBy = performance.now() + 1500;
                  while (!(fromAt = await call<Located | undefined>(service, "locate", step, false, true))?.reachable && performance.now() < shownBy) await paint(page);
                  waited(hoverShownBy.get(step)!, step, fromAt !== undefined && !fromAt.absent);
                  if (fromAt?.reachable) {
                    if (other) hoverMayShow.delete(step);
                    break;
                  }
                  if (other || !otherShower(step)) break;
                  other = true;
                }
                if (other && !fromAt?.reachable) swapShowers(step);
                if (fromAt?.reachable) from = index;
                break;
              }
              // Whether a control under this one's name was passed over on the way to its first visit because it says something else.
              let passedOver = false;
              const failures: NonNullable<Attempt["replayFailures"]>[number]["steps"] = [];
              for (const start of from > 0 ? [from, 0] : [0]) {
                for (const [index, ancestor] of ancestors.entries()) {
                  if (index < start) continue;
                  // The control a hover brought back is pressed where it was found, while the hover still holds it.
                  const opener = start > 0 && index === start ? fromAt : await call<Located | undefined>(service, "locate", ancestor.target, false);
                  if (!opener?.reachable) {
                    failures.push({ opener: ancestor.target, stage: "opener", reason: why(opener) });
                    continue;
                  }
                  await page.mouse.click(opener.x, opener.y);
                  await paint(page);
                  await drawnOut();
                  // A popup that holds its own state may show another control under this one's name until the rest of the
                  // way is pressed (#6820), so one that says something else is not taken while steps remain. After the
                  // last step it is: a control's own words can change (a calendar's day, a picker's row after a choice).
                  // Not when one was passed over on the way: that may have been this control with new words, and the presses
                  // after it may have put another in its place, so only one that says what `looks` holds is taken.
                  // This is for its first visit alone: once claimed, the page takes only that control, at every step.
                  const look = target.includes("⇢") && (passedOver || index < ancestors.length - 1) ? looks.get(target) : undefined;
                  found = await locateOwn(target, focus, rest, true, look);
                  if (found?.otherLook) passedOver = true;
                  if (reached(found)) return found;
                  failures.push({ opener: ancestor.target, stage: "target", reason: focus && found && !found.absent
                    ? `did not take keyboard focus${found.focusedOn ? `; focus went to ${found.focusedOn}` : ""}`
                    : why(found) });
                }
              }
              if (failures.length) (attempt.replayFailures ??= []).push({ target, focus, steps: failures });
              // One inside a control the pointer hovered may be that hover's, shown so late that a press or a key was taken
              // for what showed it: the pointer comes into that control again, before the page is given up for a fresh one.
              const holder = found?.absent && !hoverShownBy.has(target) && !hoverNotShownAgain.has(target) ? hoverMayShow.get(target) ?? hoveredHolder(target) : undefined;
              if (holder !== undefined && mayShow(holder, target)) {
                await page.mouse.move(0, 0);
                const at = await call<Located | undefined>(service, "locate", holder, false, false);
                if (at?.reachable) {
                  await page.mouse.move(at.x, at.y);
                  await call(service, "appears", target);
                  found = await locateOwn(target, focus, rest, true, target.includes("⇢") ? looks.get(target) : undefined);
                  const shown = found !== undefined && !found.absent;
                  waited(holder, target, shown);
                  if (shown) hoverShownBy.set(target, holder);
                  if (reached(found)) return found;
                }
                hoverNotShownAgain.add(target);
              }
              // What the sweep did since it found the control took it away or covered it (a choice that closed its popup,
              // a filter, a dismissal, another popup): render the story afresh and open the way to it again.
              // The fresh render shows the story's own popups again, so a control one covers is uncovered there too.
              return settled(await uncover(target, await reset(target, ancestors, focus, rest), focus, rest));
            }
            /**
             * After a press took its control away, the trigger whose tooltip shows for the pointer resting at `at`, over what
             * took the control's place (a composer's Send, off once its message has gone). What glides there (a reaction
             * bar's next button) has arrived first, or nothing would be under the pointer yet. A move to that same point then
             * tells the page what is under it, as Chromium does on its own when the page changes under a still pointer and
             * WebKit only sometimes does; a tooltip that shows there is waited for.
             */
            async function tipUnderPointer(target: string, at: { x: number; y: number }): Promise<string | undefined> {
              await call(service, "arrived");
              await page.mouse.move(at.x, at.y);
              return call<string | undefined>(service, "restingTip", target, at.x, at.y, restingTiming.open);
            }
            /**
             * Presses a control, then twice more at once to reverse it while it is still there: on it, or on what covers
             * it (its own popup's backdrop, which a person presses to close it). A press that took the control away (a
             * choice that closed its list, a chip's remove button) leaves alone whatever moved into its place, and
             * `skipped` says so. One that moved since the sweep found it at rest is pressed where it went, and one nothing
             * reaches there is not pressed, and `incomplete` says so. `pointed` says the pointer already rests at `from`, as
             * the hovers before a press leave it. Each press counts only if it reached the control: it went to the control,
             * its label or what the control's first press brought, or it changed what the control says about itself (the
             * fixture's `received`); `skipped` says where any other went. Returns how many presses it made, how many
             * reached the control, whether one that reached it reversed the one before, and the control's state after them.
             * `times` stops after that many presses. `firstShowed` holds what was on the page after the first of them, by name.
             */
            async function press(target: string, from: { x: number; y: number }, record: Attempt | undefined, pointed = false, times: 1 | 2 | 3 = 3): Promise<{ presses: number; landed: number; reversed: boolean; after: Pressed; between: Target[]; firstShowed: Map<string, Target>; restingTrigger?: string | undefined; absent?: boolean | undefined }> {
              // Judged with the pointer where the press goes, as a person's is, so what it shows there (a stack of toasts
              // fanned out under it) is as the press finds it.
              if (!pointed) await page.mouse.move(from.x, from.y);
              const at = await call<{ x: number; y: number } | null>(service, "aim", target, from.x, from.y);
              if (!at) {
                if (record) record.incomplete.push(`${target}: not reachable by pointer: ${outOfReach}`);
                return { presses: 0, landed: 0, reversed: false, after: await call<Pressed>(service, "pressed", target, from.x, from.y, true), between: [], firstShowed: new Map() };
              }
              const judged = (n: number, read: Pressed) => {
                if (!read.landed && record) (record.skipped ??= []).push(`${target}: its press ${n} went to ${read.wentTo}, not to it, so it is not counted`);
                return read.landed;
              };
              await call(service, "arm", target, true);
              await page.mouse.click(at.x, at.y);
              await paint(page);
              // Read at once, so the reversal follows the press as closely as a person's double press would.
              const first = await call<Pressed>(service, "pressed", target, at.x, at.y, false, true);
              const firstLanded = judged(1, first);
              const firstShowed = new Map(first.targets.map((item) => [item.target, item]));
              if (!first.present) {
                const why = first.hiddenBy ? `hidden from the rest of the page under ${first.hiddenBy} after its first press` : first.absent ? "gone by its first press" : "gone after its first press";
                if (record) (record.skipped ??= []).push(`${target}: ${why}, so it was not pressed again`);
                const restingTrigger = await tipUnderPointer(target, at);
                return { presses: 1, landed: firstLanded ? 1 : 0, reversed: false, after: await call<Pressed>(service, "pressed", target, at.x, at.y, true), between: first.targets, firstShowed, restingTrigger, absent: first.absent };
              }
              if (times === 1) return { presses: 1, landed: firstLanded ? 1 : 0, reversed: false, after: await call<Pressed>(service, "pressed", target, at.x, at.y, true), between: [], firstShowed };
              // Each press follows a control the one before moved from under the pointer.
              // A control still sliding to where it was sent (a toast under a dismissed neighbour) is pressed once it rests.
              const inPopup = target.includes("⇢");
              const second = first.movedTo ? ((await call<{ x: number; y: number } | undefined>(service, "restedPoint", target)) ?? first.movedTo) : at;
              await page.mouse.click(second.x, second.y);
              if (first.movedTo || inPopup) await paint(page);
              const moved = await call<Pressed>(service, "pressed", target, second.x, second.y, false, true);
              const secondLanded = judged(2, moved);
              if (!moved.present && (moved.hiddenBy || inPopup)) {
                const why = moved.hiddenBy ? `hidden from the rest of the page under ${moved.hiddenBy} after its second press` : "gone after its second press";
                if (record) (record.skipped ??= []).push(`${target}: ${why}, so it was not pressed again`);
                const restingTrigger = await tipUnderPointer(target, second);
                return { presses: 2, landed: [firstLanded, secondLanded].filter(Boolean).length, reversed: firstLanded && secondLanded, after: await call<Pressed>(service, "pressed", target, second.x, second.y, true), between: [...first.targets, ...moved.targets], firstShowed, restingTrigger };
              }
              if (times === 2) return { presses: 2, landed: [firstLanded, secondLanded].filter(Boolean).length, reversed: firstLanded && secondLanded, after: await call<Pressed>(service, "pressed", target, second.x, second.y, true), between: first.targets, firstShowed };
              const third = moved.present && moved.movedTo ? ((await call<{ x: number; y: number } | undefined>(service, "restedPoint", target)) ?? moved.movedTo) : second;
              await page.mouse.click(third.x, third.y);
              await paint(page);
              const after = await call<Pressed>(service, "pressed", target, third.x, third.y, true);
              const thirdLanded = judged(3, after);
              return { presses: 3, landed: [firstLanded, secondLanded, thirdLanded].filter(Boolean).length, reversed: (firstLanded && secondLanded) || (secondLanded && thirdLanded), after, between: [...first.targets, ...moved.targets], firstShowed };
            }
            /**
             * Rests the pointer on a control past the open delay of what a resting pointer shows (a tooltip), with focus
             * taken off the control so the pointer alone shows it, after keeping away for longer than a group of tooltips
             * opens the next at once: so it opens as it does for a person who rests the pointer there, delayed, and
             * leaves as theirs does. Nothing when the pointer could not reach the control; otherwise whether the hover reached
             * it (the fixture's `hovered`), and if not, where it went.
             */
            async function restOn(target: string): Promise<Landing | undefined> {
              let at = await call<Located | undefined>(service, "locate", target, false, true);
              if (!at?.reachable) return undefined;
              // A trigger whose own popup is open (a toolbar's More menu, left open by its three presses) keeps its tooltip
              // shut while that popup is open, so close the popup with Escape first before resting the pointer on the trigger.
              if (await call<boolean>(service, "popupOpen", target)) {
                await page.keyboard.press("Escape");
                await paint(page);
                at = await call<Located | undefined>(service, "locate", target, false, true);
                if (!at?.reachable) return undefined;
              }
              await call(service, "blurFocus", target);
              await page.mouse.move(0, 0);
              await call(service, "armHover", target);
              await page.waitForTimeout(restingTiming.close + restingTiming.group);
              await page.mouse.move(at.x, at.y);
              await page.waitForTimeout(restingTiming.open);
              // A slow runner may show the tooltip later than its delay: wait, up to 1.5 s, for its trigger to say it is open.
              await call(service, "tooltipOpen", target);
              await paint(page);
              await paint(page);
              return await call<Landing>(service, "hovered", at.x, at.y);
            }
            /**
             * Moves the pointer onto a control from out of the way, and whether the hover reached it: the pointer's hit was
             * the control, its label or what holds it and no other control (the fixture's `hovered`). One that moved off the
             * point since the sweep found it (a lightbox's buttons, which follow the picture's corner) is hovered again where
             * it went, without scrolling (the fixture's `repoint`). `record`'s `skipped` says where a hover that did not reach
             * it went.
             */
            async function hover(
              target: string,
              at: { x: number; y: number },
              record: Attempt,
              n: number,
              away: { x: number; y: number } = { x: 0, y: 0 },
              ancestors: Step[] = [],
            ): Promise<boolean> {
              // Judged from before the pointer leaves, so it is away no longer than before: what the control's hover shows (a
              // tooltip) has no more time to close. For a control inside a hover-opened popup, `away` stays on its trigger so
              // moving off the control does not close the panel.
              await call(service, "armHover", target);
              await page.mouse.move(away.x, away.y);
              await page.mouse.move(at.x, at.y);
              await paint(page);
              let got = await call<Hovered>(service, "hovered", at.x, at.y);
              if (!got.landed && got.moved) {
                let to = await call<{ x: number; y: number; via?: boolean } | null>(service, "repoint", target);
                // A control the pointer's way out covered again (a toast behind the front one, once the stack folded) is
                // reached as a person reaches it: the pointer comes onto what covers it, which shows it, then onto it.
                if (to?.via) {
                  await page.mouse.move(to.x, to.y);
                  await paint(page);
                  to = await call<{ x: number; y: number; via?: boolean } | null>(service, "repoint", target);
                  if (to?.via) to = null;
                }
                if (to) {
                  await call(service, "armHover", target);
                  await page.mouse.move(to.x, to.y);
                  await paint(page);
                  got = await call<Hovered>(service, "hovered", to.x, to.y);
                }
              } else if (!got.landed && got.gone && (hoverShownBy.has(target) || ancestors.length > 0)) {
                // A control whose hover-held popup closed while the pointer was away: reopen the way to it, then hover it
                // directly from its trigger without moving out of the menu again.
                const reopened = await locate(target, ancestors, false);
                if (reopened?.reachable) {
                  at.x = reopened.x;
                  at.y = reopened.y;
                  const freshAway = await call<{ x: number; y: number }>(service, "hoverAway", target, hoverShownBy.get(target) ?? restedOn.get(target));
                  away.x = freshAway.x;
                  away.y = freshAway.y;
                  await call(service, "armHover", target);
                  await page.mouse.move(reopened.x, reopened.y);
                  await paint(page);
                  got = await call<Hovered>(service, "hovered", reopened.x, reopened.y);
                }
              }
              if (!got.landed) (record.skipped ??= []).push(`${target}: its hover ${n} went to ${got.wentTo}, not to it, so it is not counted`);
              return got.landed;
            }
            /**
             * Rests the pointer on a control something covers, and looks again: a stack of toasts fans out under the
             * pointer, so a person reaches the one behind. A control still covered stays unreached.
             */
            async function uncover(target: string, found: Located | undefined, focus: boolean, rest: boolean, record: Attempt = attempt): Promise<Located | undefined> {
              if (!found || found.absent || found.reachable || found.concealed || !found.blocked?.includes("its middle hits")) return found;
              await page.mouse.move(found.x, found.y);
              await paint(page);
              const rested = await locateOwn(target, focus, rest);
              // An open popup the control is not in, which the story opened itself, covers it (a story that renders with its
              // menu open): a person closes the popup with Escape and reaches the control behind it, closing each popup a closed one uncovers in turn, up to
              // three. A popup Escape leaves open is not tried again in this exercise, so one that ignores the key costs one
              // wait, not one a control; one Escape uncovered is tried in its own right.
              let reached = rested;
              let layer = reached?.reachable ? null : await call<string | null>(service, "coveredByPopup", target);
              const tried = new Set<string>();
              while (layer && !escapeLeftOpen.has(layer) && !tried.has(layer) && tried.size < 3) {
                tried.add(layer);
                await page.keyboard.press("Escape");
                record.actions.Escape = (record.actions.Escape ?? 0) + 1;
                const closedBy = performance.now() + 1000;
                let now: string | null;
                do await paint(page); while ((now = await call<string | null>(service, "coveredByPopup", target)) === layer && performance.now() < closedBy);
                if (now === layer) {
                  escapeLeftOpen.add(layer);
                  break;
                }
                reached = await locateOwn(target, focus, rest);
                layer = reached?.reachable ? null : now;
              }
              return reached;
            }
            async function reset(target: string, ancestors: Step[], focus: boolean, rest: boolean): Promise<Located | undefined> {
              // The way to a control a hover showed late may be the control visited when it was seen, not the one that shows it
              // (the row before's bar): the pointer comes into the one that does, or that may, and waits there, up to 1.5 s.
              const hoverBack = async (name: string, shower: string | undefined): Promise<boolean> => {
                const known = hoverShownBy.get(name) === shower;
                if (shower === undefined || (known ? notBackAfresh.has(name) : !mayShow(shower, name, notShownAfresh))) return false;
                await page.mouse.move(0, 0);
                const guessed = known ? undefined : await call<Located | undefined>(service, "locate", shower, false, false);
                const at = known ? await showerPoint(name) : guessed?.reachable ? guessed : undefined;
                if (!at) return false;
                await page.mouse.move(at.x, at.y);
                await call(service, "appears", name);
                const back = await call<Located | undefined>(service, "locate", name, false, false);
                const shown = back !== undefined && !back.absent;
                waited(shower, name, shown, notShownAfresh);
                if (known && !shown) notBackAfresh.add(name);
                return shown;
              };
              // Out of the way, so the fresh render does not open under the pointer (Chromium hovers what appears under it).
              await page.mouse.move(0, 0);
              rendered = true;
              // A story whose page drew controls of its own accord after its first paint is drawn in full again, as the first
              // look saw it, before any control is named.
              const playError = await call<string | undefined>(service, "reset", story, !!prepared.drew);
              await call(service, "markStoryPopups");
              count("reset");
              // Each control is named where the fresh render leaves it, as the first look named it, before anything is done
              // there: a chip keeps its name when a key removes the one before it, and so does a list's one action bar, which
              // follows the pointer into another item.
              await call(service, "nameAll");
              const failed = `Storybook play function failed on a fresh render: ${playError}`;
              if (playError && !attempt.incomplete.includes(failed)) attempt.incomplete.push(failed);
              // Each control on the way is pressed as the exercise pressed it when it found what it revealed: three times,
              // or as many as the control it leads to was on the page after (`presses`).
              let shut: string | undefined;
              let beforeLast: Target[] = [];
              for (const [index, step] of ancestors.entries()) {
                const last = index === ancestors.length - 1;
                if (last) beforeLast = await look();
                if (step.type) {
                  // A control typing revealed (a field's clear button, a composer's send) is reached by typing the same text.
                  const typed = await call<Located | undefined>(service, "locate", step.target, true);
                  if (!typed || typed.absent) break;
                  // The text goes where it went when the control was found, or the replay types somewhere else and proves nothing.
                  const into = typed.focused ? step.target : typed.focusedOn;
                  if (into !== (step.typedInto ?? step.target)) {
                    const lost = `${step.target}: typing on the way reached ${into ?? "nothing"}, not ${step.typedInto ?? step.target} as when it revealed ${target}`;
                    if (!attempt.incomplete.includes(lost)) attempt.incomplete.push(lost);
                    break;
                  }
                  await page.keyboard.type(step.type);
                  await paint(page);
                  await drawnOut();
                  continue;
                }
                if (step.key) {
                  // A control a key revealed is reached by the same key on its opener, as a person's keyboard reaches it.
                  const keyed = await call<Located | undefined>(service, "locate", step.target, true);
                  if (!keyed || keyed.absent) break;
                  await page.keyboard.press(step.key);
                  await paint(page);
                  await drawnOut();
                  continue;
                }
                let opener = await call<Located | undefined>(service, "locate", step.target, false);
                if (opener?.absent && await hoverBack(step.target, hoverShownBy.get(step.target))) opener = await call<Located | undefined>(service, "locate", step.target, false);
                if (!opener?.reachable) break;
                const { after } = await press(step.target, opener, undefined, false, step.presses);
                // What the press draws a frame at a time (the rows of a list it scrolled) is all there before the next look.
                await drawnOut();
                // A trigger the three presses left shut (as WebKit's menu is when the third press comes while it is still
                // closing), or an option whose fresh-render selection state has the opposite parity from the exercise's, is
                // pressed once more to reach the state that revealed the target.
                if (step.presses === undefined && after.present && (after.expanded === "false" || (step.selected != null && after.selected !== step.selected))) {
                  if (last) beforeLast = await look();
                  const again = await call<Located | undefined>(service, "locate", step.target, false);
                  if (again?.reachable) {
                    await page.mouse.click(again.x, again.y);
                    await paint(page);
                    await drawnOut();
                  }
                  if (after.expanded === "false" && await call<string | null>(service, "expanded", step.target) === "false") shut = step.target;
                }
              }
              const opened = ancestors.length > 0;
              let found = await locateOwn(target, focus, rest, opened);
              // The last control the way pressed, where the pointer still is: a key or text leaves the pointer away.
              const lastStep = ancestors.at(-1);
              const last = lastStep?.key || lastStep?.type ? undefined : lastStep?.target;
              const shower = hoverShownBy.get(target);
              if (found?.absent && shower !== last && await hoverBack(target, shower)) found = await locateOwn(target, focus, rest, opened);
              // A popup the way just opened (a sheet from another side) may mount a moment after its press: a control whose keys
              // are tried, or one in a popup, waits for it, up to a second and a half, rather than reading gone before it is tried.
              if (found?.absent && opened && (focus || target.includes("⇢"))) {
                await call(service, "appears", target);
                found = await locateOwn(target, focus, rest, opened);
              }
              const other = hoverMayShow.get(target) ?? shower;
              const matchOne = async (alike: Target[]) => {
                if (alike.length !== 1) return;
                await call(service, "alias", target, alike[0]!.target);
                found = await locateOwn(target, focus, rest, opened);
              };
              let elsewhere: Target[] = [];
              // A control whose sibling index shifted on the fresh render because an unplayed sibling is absent (a chip
              // added at index 2 in the exercise that lands at index 1 on reset) is uniquely identified by its catalogue or
              // shape among the controls the last ancestor press just added. Never guess across a popup boundary.
              if (found?.absent && ancestors.length > 0 && !target.includes("⇢")) {
                const beforeNames = new Set(beforeLast.map((item) => item.target));
                const added = (await look()).filter((item) => !beforeNames.has(item.target));
                const cat = catalogues.get(target);
                // Nor one outside the control whose hover may show it, when that is there: the row after's bar is another bar.
                const within = other !== undefined && target.startsWith(`${other}>`) && !(await call<Located | undefined>(service, "locate", other, false, false))?.absent ? `${other}>` : "";
                // Never one in another row of a long list: that row's control is another control, however alike.
                const match = added.filter((item) => rowsOf(item.target) === rowsOf(target) && (cat !== undefined ? item.catalogue === cat : shapeOf(item.target) === shapeOf(target)));
                await matchOne(match.filter((item) => item.target.startsWith(within)));
                if (within) elsewhere = match;
              }
              // Only a guess, so last: what its hover shows may be alike to the control looked for above. A hover's bar that
              // came while its row's keys were tried was taken for the key's, so the control that holds it is a guess too.
              const guess = other ?? hoveredHolder(target);
              if (found?.absent && guess !== shower && guess !== last && await hoverBack(target, guess)) found = await locateOwn(target, focus, rest, opened);
              // One no hover is known to show, and that the guess did not, is the press's own, in an item that now has another
              // place (a row added above, without the one added before it).
              if (found?.absent && !hoverShownBy.has(target)) await matchOne(elsewhere);
              return found?.absent && shut !== undefined ? { ...found, absent: `${found.absent}; ${shut} stayed shut after a fourth press` } : found;
            }
            /**
             * What a press revealed: the controls after it, and those it showed for a moment between its presses, that were
             * not there before it. A popup that opened anew (a sheet from another side) holds new controls, even under
             * names seen before. One that was there, hidden until found, and that no step has listed to visit (a tool call's
             * output that mounted closed after the step that showed the call) is revealed by the press that shows it.
             */
            function revealedBy(shown: Target[], after: Target[], between: Target[]): Target[] {
              const before = new Set(shown.map((item) => item.target));
              const hidden = new Set(shown.filter((item) => item.undrawn && !queued.has(item.target)).map((item) => item.target));
              const popupsBefore = new Set(shown.map((item) => item.popup));
              const afterNames = new Set(after.map((item) => item.target));
              const unique = [...after, ...between.filter((item) => !afterNames.has(item.target))]
                .filter((item, index, all) => all.findIndex((other) => other.target === item.target) === index);
              return unique.filter((item) => !before.has(item.target) || (hidden.has(item.target) && !item.undrawn) || (item.popup !== undefined && !popupsBefore.has(item.popup)));
            }
            /**
             * Visits what a press revealed. What only its first press showed, or only its second, is gone after all three (a
             * page a Previous button passed on its way), so that control is reached again with that many. A trigger that
             * says it is expanded, or a choice that says it is selected, goes back to a state, not a page, so `reset`
             * replays its usual three. Another control, saying something else, under the name one had on the page before is not
             * found by that name, so it is said to be missed.
             */
            async function visitRevealed(revealed: Target[], ancestors: Step[], opener: Step, state: Pressed, between: Target[], passed: Set<string>, firstShowed: Map<string, Target>): Promise<void> {
              const pages = state.expanded === null && state.selected === null;
              const byPresses = (presses: 1 | 2) => pages ? revealed.filter((item) => passed.has(item.target) && firstShowed.has(item.target) === (presses === 1)) : [];
              const steps = [byPresses(1), byPresses(2)] as const;
              const another = new Set(between.filter((item) => {
                const before = firstShowed.get(item.target);
                return pages && item.catalogue === undefined && passed.has(item.target) && before && before.node !== item.node && before.look !== item.look;
              }).map((item) => item.target));
              for (const name of another) attempt.incomplete.push(`${name}: what the second press on ${opener.target} showed under this name is another control than its first press showed there, and it was not visited`);
              const stayed = revealed.filter((item) => !steps.some((step) => step.includes(item)));
              if (stayed.length > 0) await visit(stayed, [...ancestors, opener]);
              if (steps[0].length > 0) await visit(steps[0], [...ancestors, { ...opener, presses: 1 }]);
              if (steps[1].length > 0) await visit(steps[1], [...ancestors, { ...opener, presses: 2 }]);
            }
            async function visit(targets: Target[], ancestors: Step[]): Promise<void> {
              for (const item of targets) {
                queued.add(item.target);
                if (!ways.has(item.target)) ways.set(item.target, ancestors);
                if (item.catalogue !== undefined) catalogues.set(item.target, item.catalogue);
                if (item.kind !== undefined) kinds.set(item.target, item.kind);
              }
              const exercised = sample(targets);
              // Alike controls met in an earlier step: the kinds this step's controls already have `ALIKE` of in full.
              const doneBefore = new Map(alikeDone);
              const parent = ancestors.at(-1)?.target;
              // What a press or a key showed inside another control hovered earlier (a row before the one pressed) may be that
              // hover's, late.
              if (parent !== undefined) {
                for (const { target } of targets) {
                  const holder = hoveredHolder(target);
                  if (holder === undefined || hoverShownBy.has(target)) continue;
                  if (holder === parent || parent.startsWith(`${holder}>`)) {
                    insideMayShow.add(target);
                    continue;
                  }
                  hoverMayShow.set(target, holder);
                  pressMayShow.add(target);
                }
              }
              for (const [index, target] of targets.entries()) {
                if (seen.has(target.target)) {
                  // A control another one shows again (a sheet each of four buttons opens from its own side, with one
                  // close button) is the one already visited; `skipped` says so, without excusing a drop in its own counts.
                  const again = `${parent} showed ${target.target} again, the control already visited, so it was not visited again`;
                  if (parent !== undefined && !(attempt.skipped ?? []).includes(again)) (attempt.skipped ??= []).push(again);
                  continue;
                }
                looks.set(target.target, target.look);
                if (target.tipOf) tipsDone.push(target.tipOf);
                // One found in a panel hidden until found, which nothing before it opened, is left out: no one can operate it there.
                if (target.undrawn && await call<boolean>(service, "undrawn", target.target)) {
                  seen.add(target.target);
                  (attempt.skipped ??= []).push(`${target.target}: ${undrawnReason}`);
                  continue;
                }
                // The commands of a menu an alike control opens (a row's handle) are those `ALIKE` of its kind opened before.
                const opener = ancestors.at(-1)?.target;
                const openerKind = target.command && opener !== undefined ? catalogues.get(opener) : undefined;
                if (opener !== undefined && openerKind !== undefined) {
                  const menus = commandMenus.get(openerKind) ?? new Set<string>();
                  commandMenus.set(openerKind, menus);
                  if (!menus.has(opener) && menus.size >= ALIKE) {
                    seen.add(target.target);
                    (attempt.skipped ??= []).push(menuReason(target.target));
                    continue;
                  }
                  menus.add(opener);
                }
                // A menu's items are each a command of their own (move up, move to the end), not alike choices: none is capped.
                const alike = exercised[index] && target.catalogue !== undefined && !target.command &&
                  ((doneBefore.get(target.catalogue) ?? 0) >= ALIKE || (alikeGone.get(target.catalogue) ?? 0) >= ALIKE);
                if (!exercised[index] || alike) {
                  seen.add(target.target);
                  // A kind whose first `ALIKE` each closed their way: `ALIKE` more are pressed once, spread over the rest.
                  const kind = target.catalogue;
                  if (motion === "normal" && kind !== undefined && !target.command && (alikeGone.get(kind) ?? 0) >= ALIKE) {
                    if (!goneChosen.has(kind)) goneChosen.set(kind, spread(targets.slice(index).filter((item) => item.catalogue === kind && !item.command && (item.target === target.target || !seen.has(item.target))).map((item) => item.target)));
                    if (!goneChosen.get(kind)!.has(target.target)) {
                      (attempt.skipped ??= []).push(goneReason(target.target));
                      continue;
                    }
                  }
                  // Under reduced motion no settle is judged, so the press that would catch one is not made.
                  if (motion === "reduced") {
                    (attempt.skipped ??= []).push(alike
                      ? `${target.target}: alike to the ${ALIKE} of its kind already exercised in full: not pressed under reduced motion, where no settle is judged`
                      : `${target.target}: one of a catalogue of more than ${CATALOGUE} alike controls, after the first ${ALIKE}: not pressed under reduced motion, where no settle is judged`);
                    continue;
                  }
                  // An alike control the quick look does not reach (a model picker's option whose list a press closed) is
                  // exercised in full instead, as it is without the cap, rather than counted as out of reach.
                  let unreached = false;
                  try {
                    const position = await locate(target.target, ancestors, false, false);
                    if (!position?.reachable) {
                      if (alike) unreached = true;
                      else attempt.incomplete.push(`${target.target}: not reachable by pointer: ${why(position)}`);
                    } else {
                      const shown = await look();
                      const at = await call<{ x: number; y: number } | null>(service, "aim", target.target, position.x, position.y);
                      if (!at) {
                        if (alike) unreached = true;
                        else attempt.incomplete.push(`${target.target}: not reachable by pointer: ${outOfReach}`);
                      } else {
                        await call(service, "arm", target.target, true);
                        await page.mouse.click(at.x, at.y);
                        let got = await call<Landing>(service, "received");
                        // A press that went elsewhere because the row moved after it was aimed at (a list settling) is aimed
                        // again once, where the row now rests, even when that is the same point (something that covered it for
                        // that press has gone); the miss itself is never counted.
                        if (!got.landed) {
                          const again = await call<{ x: number; y: number; gone?: boolean } | null>(service, "aim", target.target, at.x, at.y);
                          if (again && !again.gone) {
                            await call(service, "arm", target.target, true);
                            await page.mouse.click(again.x, again.y);
                            got = await call<Landing>(service, "received");
                          }
                        }
                        if (got.landed) count("click", target.target);
                        else (attempt.skipped ??= []).push(`${target.target}: its press 1 went to ${got.wentTo}, not to it, so it is not counted`);
                        await paint(page);
                        // When the single press took its control away (a capped reaction removed on click), tell the page
                        // what slid into its place under the resting pointer and wait for any tooltip it opens, as `press()`
                        // does, so a tooltip does not depend on whether an earlier tooltip closed within `GROUP_TIMEOUT`.
                        const restingTrigger = (await call<boolean>(service, "gone", target.target)) ? await tipUnderPointer(target.target, at) : undefined;
                        (attempt.skipped ??= []).push(alike ? alikeReason(target.target) : catalogueReason(target.target));
                        // What the press opened (an event's details) is visited, as it is behind the catalogue's first ones, once
                        // the page has drawn it, so it is named as a press that opens the way to it again finds it.
                        await drawnOut();
                        const revealed = revealedBy(shown, await look(), []);
                        if (restingTrigger !== undefined) {
                          for (const item of revealed) if (item.plain && !seen.has(item.target) && !restedOn.has(item.target)) restedOn.set(item.target, restingTrigger);
                        }
                        await visit(revealed, [...ancestors, { target: target.target }]);
                      }
                    }
                  } catch (error) {
                    if (controller.signal.aborted) throw error;
                    attempt.incomplete.push(`${target.target}: ${String(error)}`);
                  }
                  if (!unreached) continue;
                }
                // The story's first look is a finite set, so each of its controls is visited however many controls the
                // presses before it revealed (the rows a long conversation draws as its rows are pressed, before its Jump to
                // latest): the cap ends only the visit of what one press revealed.
                if (ancestors.length > 0 && (seen.size >= 100 || ancestors.length >= 20)) {
                  attempt.incomplete.push("control discovery limit reached");
                  return;
                }
                seen.add(target.target);
                if (target.catalogue !== undefined) alikeDone.set(target.catalogue, (alikeDone.get(target.catalogue) ?? 0) + 1);
                if (target.gesture) gestures.set(target.target, target.gesture);
                try {
                  let position = await locate(target.target, ancestors, false);
                  // When what the sweep did has put another control under the name of one the story's first look found (a
                  // field's button that clears its choices, once its search was cleared), the pointer goes to a fresh page, as
                  // the keys will, so both try the control that was found. The same control with new words is tried where it is.
                  if (ancestors.length === 0 && position && !position.absent && position.look !== target.look) {
                    let held = await call<"another" | "unlike" | null>(service, "replaced", target.target, target.look);
                    if (held === "another") {
                      position = await uncover(target.target, await reset(target.target, ancestors, false, true), false, true);
                      held = position && !position.absent && position.look !== target.look ? "unlike" : null;
                    }
                    if (held === "unlike") attempt.incomplete.push(`${target.target}: what a fresh page shows under its name says something other than what it said when it was found, so what was tried may be another control`);
                  }
                  if (position?.concealed) (attempt.skipped ??= []).push(`${target.target}: visually hidden, so only the keyboard reaches it`);
                  else if (!position || !position.reachable) {
                    attempt.incomplete.push(`${target.target}: not reachable by pointer: ${why(position)}`);
                    continue;
                  }
                  // What a control says once its way is opened again may not be what it said when it was found (a calendar's
                  // day, first seen while its month slid past). Its actions are counted from here on, so the one located here
                  // is the one they are for.
                  claimed.add(target.target);
                  await call(service, "claim", target.target, position.look);
                  if (target.tipOf) {
                    const now = (await look()).find((item) => item.target === target.target)?.tipOf;
                    if (now && sameTip(now, target.tipOf)) ((attempt.tips ??= {})[now.trigger?.name ?? target.target] ??= []).push(now.words);
                    else attempt.incomplete.push(`${target.target}: this tooltip ${now ? "said something else, or was another control's," : "was gone"} by the time the sweep acted on it, so it was not visited`);
                  }
                  const keyable = takesFocus(position) || takesFocus(target);
                  if (!position.concealed) {
                    // Read before the hovers, so what a hover reveals (a message's action bar) counts as revealed and is visited.
                    // For a control inside a hover-opened panel, stay on its trigger instead of moving to (0, 0) and closing it.
                    const away = await call<{ x: number; y: number }>(service, "hoverAway", target.target, hoverShownBy.get(target.target) ?? restedOn.get(target.target));
                    await page.mouse.move(away.x, away.y);
                    await paint(page);
                    const shown = await look();
                    for (let i = 0; i < 2; i++) if (await hover(target.target, position, attempt, i + 1, away, ancestors)) {
                      count("hover", target.target);
                      hoveredAt.set(target.target, ancestors);
                    }
                    const hovered = await look();
                    const expandedBefore = await call<string | null>(service, "expanded", target.target);
                    const { presses, landed, reversed, after: state, between, firstShowed, restingTrigger, absent } = await press(target.target, position, attempt, true);
                    // What the presses draw a frame at a time (the rows a list draws where they scrolled it) is all there
                    // before the looks that name what they revealed, as it is when a press opens the way to it again.
                    await drawnOut();
                    if (presses === 1 && target.catalogue !== undefined) alikeGone.set(target.catalogue, (alikeGone.get(target.catalogue) ?? 0) + 1);
                    // A popup's trigger whose only press went elsewhere and took it away (a select under a closing sheet)
                    // never opened its popup, so what the popup holds was not visited: said, so its loss is not silent.
                    if (target.haspopup && presses === 1 && landed === 0) attempt.incomplete.push(`${target.target}: ${absent ? "gone by its first press" : "its press went elsewhere and took it away"}, so the popup it opens was not visited`);
                    for (let i = 0; i < landed; i++) count("click", target.target);
                    if (reversed) count("reversal", target.target);
                    // A popup the hovers showed that the presses took away, and that holds no control of an Ouro component (a
                    // tooltip, opened at once beside one that had just shown), is shown again by a resting pointer, delayed
                    // as a person sees it; what it shows is visited first, while the pointer still holds it open.
                    const pressedAwayTargets = await look();
                    const pressedAway = new Set(pressedAwayTargets.map((item) => item.target));
                    const shownNames = new Set(shown.map((item) => item.target));
                    const plain = (item: Target) => !!item.plain;
                    const hoverShown = hovered.some((item) => plain(item) && !shownNames.has(item.target) && !pressedAway.has(item.target));
                    // A tooltip's trigger whose hovers and presses showed nothing is rested on too: on a slow runner the two
                    // hovers end before its open delay, and the tooltip would go unvisited. One whose tooltip the hovers or
                    // presses showed is visited as it stands.
                    const showedNone = ![...hovered, ...pressedAwayTargets].some((item) => plain(item) && !shownNames.has(item.target));
                    const restedNow = (hoverShown || (!!target.tooltip && showedNone)) && await restOn(target.target);
                    if (restedNow && restedNow.landed) count("hover", target.target);
                    else if (restedNow) (attempt.skipped ??= []).push(`${target.target}: its resting hover went to ${restedNow.wentTo}, not to it, so it is not counted`);
                    const after = await look();
                    for (const name of await call<string[]>(service, "closing")) {
                      const note = `${name}: in a popup on its way out, so not visited`;
                      if (!seen.has(name) && !(attempt.skipped ?? []).includes(note)) (attempt.skipped ??= []).push(note);
                    }
                    const rested = new Set(restedNow ? after.filter((item) => plain(item) && !pressedAway.has(item.target)).map((item) => item.target) : []);
                    for (const name of rested) if (!seen.has(name)) restedOn.set(name, target.target);
                    if (restingTrigger !== undefined) {
                      for (const item of after) if (plain(item) && !shownNames.has(item.target) && !seen.has(item.target) && !restedOn.has(item.target)) restedOn.set(item.target, restingTrigger);
                    }
                    const shownBefore = new Set(shown.map((item) => item.target));
                    for (const item of hovered) {
                      if (plain(item) || shownBefore.has(item.target) || seen.has(item.target) || hoverShownBy.has(item.target)) continue;
                      // One inside another control hovered earlier may be that hover's, late: it is taken for it when that one
                      // is alike to this (the row before's bar), and for this one's otherwise (a pane a list's rows fill). The
                      // other is tried when the first does not show it again.
                      const holder = hoveredHolder(item.target);
                      const other = holder !== undefined && holder !== target.target && !target.target.startsWith(`${holder}>`) ? holder : undefined;
                      const late = other !== undefined && shapeOf(other) === shapeOf(target.target);
                      hoverShownBy.set(item.target, late ? other : target.target);
                      if (other !== undefined) hoverMayShow.set(item.target, late ? target.target : other);
                      else if (holder !== undefined && holder !== target.target) insideMayShow.add(item.target);
                    }
                    // What the hovers showed counts as revealed even when a press took it away (a panel a navigation menu
                    // opens under the pointer, which the press then closes), and is reached again through this control; a
                    // plain popup is left to the rest above. What the presses left open (`pressedAwayTargets`) is kept even
                    // if `restOn` closed that popup with Escape so the trigger's tooltip could show.
                    const revealed = revealedBy(shown, after, [...between, ...pressedAwayTargets.filter((item) => !plain(item)), ...hovered.filter((item) => !plain(item))]).sort((a, b) => Number(rested.has(b.target)) - Number(rested.has(a.target)));
                    // A control the press only moved keeps its name and is not visited again; `skipped` says where it went.
                    for (const item of after) {
                      const note = `${item.target}: moved to ${item.moved}, the same control, so not visited again`;
                      if (item.moved && seen.has(item.target) && !(attempt.skipped ?? []).includes(note)) (attempt.skipped ??= []).push(note);
                    }
                    // A menu or list trigger the presses left open must show what it opened.
                    // One that says it has a popup only once open (a calendar event's details) is held to it the same way.
                    if ((target.haspopup || state.haspopup) && expandedBefore !== "true" && state.expanded === "true" && revealed.filter((item) => !rested.has(item.target)).length === 0) {
                      attempt.incomplete.push(`${target.target}: opened its popup, which showed no control`);
                    }
                    const opener: Step = { target: target.target };
                    if (state.selected === null) {
                      const still = new Set([...after, ...pressedAwayTargets, ...hovered].map((item) => item.target));
                      const passed = new Set(between.filter((item) => !still.has(item.target)).map((item) => item.target));
                      await visitRevealed(revealed, ancestors, opener, state, between, passed, firstShowed);
                    } else {
                      const afterNames = new Set(after.map((item) => item.target));
                      const stayRevealed = revealed.filter((item) => afterNames.has(item.target));
                      const briefRevealed = revealed.filter((item) => !afterNames.has(item.target));
                      const flipped = state.selected === "false" ? "true" : "false";
                      if (stayRevealed.length) await visit(stayRevealed, [...ancestors, { ...opener, selected: state.selected }]);
                      if (briefRevealed.length) await visit(briefRevealed, [...ancestors, { ...opener, selected: flipped }]);
                    }
                  }
                  const lookedBeforeKeys = await look();
                  const beforeKeys = new Set(lookedBeforeKeys.map((item) => item.target));
                  const shape = (target: string) => target.replace(/:\d+/g, ":#");
                  const shapesBeforeKeys = new Set(lookedBeforeKeys.map((item) => shape(item.target)));
                  // A control of a catalogue a key shows is the catalogue's sample's to visit, with one exception: a part the
                  // page shows alone and that opens nothing, of which the page showed none before the keys, is the key's (a
                  // list's Jump to latest, which a key that scrolls shows).
                  const kindsBeforeKeys = new Set(lookedBeforeKeys.flatMap((item) => [item.catalogue, item.kind].filter((name) => name !== undefined)));
                  const moreOfAKind = (item: Target, now: Target[]) => item.catalogue !== undefined && (kindsBeforeKeys.has(item.catalogue) ||
                    (item.kind !== undefined && kindsBeforeKeys.has(item.kind)) || item.menu || item.haspopup ||
                    now.some((other) => other !== item && other.catalogue === item.catalogue));
                  const keyRevealed = new Map<string, { item: Target; key: string; opens: boolean; before?: boolean }>();
                  const focusShown: Target[] = [];
                  // A catalogue a key shows that the page showed none of before the keys is left to its sample like any
                  // other, but nothing queues it: the exercise lists it as incomplete unless one of it is visited.
                  const keyCatalogues = new Map<string, Map<string, Set<string>>>();
                  const typeRevealed = new Map<string, Target>();
                  let typedInto: string | undefined;
                  /** Keeps a tooltip a key left showing, with the way to it, for its control's visit or a look of its own. */
                  const keepTip = (item: Target, step: Step) => {
                    if (!item.tipOf || item.undrawn || focusTipsMissed.has(item.target) || focusTipsLeft.has(item.target)) return;
                    // One whose control the page cannot tell may be any control's, so only one the same key showed on the same control is the same one.
                    const known = keyedTips.find((other) => {
                      if (!sameTip(other.tipOf, item.tipOf!)) return false;
                      if (other.tipOf.trigger && item.tipOf!.trigger) return true;
                      const shownBy = other.ways[0]!.at(-1)!;
                      return !other.tipOf.trigger && !item.tipOf!.trigger && shownBy.target === step.target && shownBy.key === step.key && shownBy.type === step.type;
                    });
                    if (!known) keyedTips.push({ item, tipOf: item.tipOf, ways: [[...ancestors, step]] });
                    else known.ways.push([...ancestors, step]);
                  };
                  // Ouro's tooltip content wrapper takes no key: no key reaches it in use, and its trigger's keys are exercised.
                  if (target.tooltipContent) (attempt.skipped ??= []).push(`${target.target}: takes no key: a tooltip's content, which no key reaches`);
                  const keysOf = (item: Target) => item.tooltipContent ? [] : ["Tab", ...(item.arrows ? ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"] : []), "Enter", "Space"];
                  let keys = keysOf(target);
                  // What the keys are for: the control visited, or the one the sweep started over on.
                  let current = target;
                  // Its way opened again, on a fresh render too, may lead to a control that says something this one never said:
                  // another its presses put there, or this one with words that changed while the page did not show it. The
                  // sweep cannot tell which, so it starts over once on what it finds, pointer first, and drops what it counted
                  // before: the pointer's counts and the keys' under a name are for one control.
                  const startOver = async (key: string): Promise<boolean> => {
                    claimed.delete(target.target);
                    const at = await locate(target.target, ancestors, false);
                    claimed.add(target.target);
                    if (!at?.reachable && !at?.concealed) return false;
                    await call(service, "claim", target.target, at.look);
                    const another = (item: string) => !item.startsWith(`${target.target}: `);
                    // What the first one left untried is still said, without excusing the second's drops.
                    const before = attempt.incomplete.filter((item) => !another(item)).map((item) => item.slice(target.target.length + 2));
                    attempt.incomplete = attempt.incomplete.filter(another);
                    attempt.incomplete.push(`${target.target}: what held its name before ${key} said something else, so the sweep started over on that, and the first one's keys are not all tried${before.length > 0 ? ` (and of that one: ${before.join("; ")})` : ""}`);
                    for (const [name, counted] of Object.entries(attempt.controls?.[target.target] ?? {})) attempt.actions[name]! -= counted;
                    delete attempt.controls?.[target.target];
                    attempt.skipped = (attempt.skipped ?? []).filter(another);
                    const shown = await look();
                    const now = shown.find((item) => item.target === target.target) ?? target;
                    keys = keysOf(now);
                    current = now;
                    // A way the first one's key found gives place to one this one's key finds: only that is known to work on it.
                    for (const found of keyRevealed.values()) found.before = true;
                    if (now.tooltipContent) attempt.skipped.push(`${target.target}: takes no key: a tooltip's content, which no key reaches`);
                    if (at.concealed) {
                      attempt.skipped.push(`${target.target}: visually hidden, so only the keyboard reaches it`);
                      return true;
                    }
                    const away = await call<{ x: number; y: number }>(service, "hoverAway", target.target, hoverShownBy.get(target.target) ?? restedOn.get(target.target));
                    await page.mouse.move(away.x, away.y);
                    await paint(page);
                    for (let i = 0; i < 2; i++) if (await hover(target.target, at, attempt, i + 1, away, ancestors)) count("hover", target.target);
                    const { landed, reversed, after: state, between, firstShowed } = await press(target.target, at, attempt, true);
                    await drawnOut();
                    for (let i = 0; i < landed; i++) count("click", target.target);
                    if (reversed) count("reversal", target.target);
                    if (now.tooltip && (await restOn(target.target))?.landed) count("hover", target.target);
                    // What its presses showed is visited through them, not credited to a key.
                    const after = await look();
                    const revealed = revealedBy(shown, after, between).filter((item) => !beforeKeys.has(item.target));
                    for (const item of revealed) beforeKeys.add(item.target);
                    const still = new Set(after.map((item) => item.target));
                    const passed = new Set(between.filter((item) => !still.has(item.target)).map((item) => item.target));
                    await visitRevealed(revealed, ancestors, { target: target.target }, state, between, passed, firstShowed);
                    return true;
                  };
                  // No key is counted for a control that takes no focus (an option its field's input keeps focus for), so it
                  // is not looked for on a fresh page when another like it holds its name: that would lose the page the
                  // controls after it were found on.
                  if (!keyable && keys.length > 0) {
                    const own = looks.get(target.target);
                    looks.set(target.target, position.look);
                    claimed.delete(target.target);
                    const holder = await locate(target.target, ancestors, true);
                    claimed.add(target.target);
                    if (own !== undefined) looks.set(target.target, own);
                    if (holder && !holder.absent && !holder.focused && !takesFocus(holder)) {
                      (attempt.skipped ??= []).push(`${target.target}: takes no focus, so no key reaches it`);
                      keys = [];
                    }
                  }
                  let startedOver = false;
                  for (let turn = 0; turn < keys.length; turn++) {
                    const key = keys[turn]!;
                    let located = await locate(target.target, ancestors, true);
                    if (located?.otherLook && !startedOver) {
                      startedOver = true;
                      if (await startOver(key)) {
                        turn = -1;
                        continue;
                      }
                    }
                    if (located?.unjudged) {
                      attempt.incomplete.push(`${target.target}: unjudged for ${key}, ${located.unjudged}`);
                      break;
                    }
                    if (!located?.focused) {
                      // One that takes no focus at all (an option its listbox's input keeps focus for, a screen reader's
                      // Dismiss) takes none for the next key either.
                      if (located && !located.absent && !takesFocus(located)) {
                        if (takesFocus(current)) attempt.incomplete.push(`${target.target}: took focus when it was found, and what holds its name before ${key} takes none, so ${key} and the keys after it were not tried`);
                        else (attempt.skipped ??= []).push(`${target.target}: takes no focus, so no key reaches it`);
                        break;
                      }
                      await paint(page);
                      located = await locate(target.target, ancestors, true);
                      if (located?.unjudged) {
                        attempt.incomplete.push(`${target.target}: unjudged for ${key}, ${located.unjudged}`);
                        break;
                      }
                    }
                    // One that hands focus on (an OTP field's slot to the first empty one) has the key pressed where focus went.
                    if (!located?.focused && located?.focusedOn) {
                      const handed = `${target.target}: hands focus to ${located.focusedOn}, which takes its keys`;
                      if (!(attempt.skipped ?? []).includes(handed)) (attempt.skipped ??= []).push(handed);
                      await page.keyboard.press(key);
                      count(key, target.target);
                      await paint(page);
                      continue;
                    }
                    if (!located?.focused) {
                      attempt.incomplete.push(`${target.target}: ${located?.absent ? `gone before ${key}${located.otherLook ? `, as ${located.absent}` : ""}` : `takes focus but did not for ${key}`}`);
                      continue;
                    }
                    await page.keyboard.press(key);
                    count(key, target.target);
                    await paint(page);
                    await drawnOut();
                    // A Tab that lands keyboard focus on a tooltip's trigger shows that trigger's tooltip, which may come a
                    // moment later (a page's first tooltip loads its popup first): it is waited for, up to 1.5 s while focus
                    // stays there, and is the trigger's, not this key's.
                    const tip = key === "Tab" ? await call<{ trigger: string; look: string; tip?: string; why?: string; seen?: string; missed?: boolean } | undefined>(service, "focusTip") : undefined;
                    if (tip?.tip !== undefined && !focusShownBy.has(tip.tip) && !seen.has(tip.tip) && !queued.has(tip.tip)) {
                      focusShownBy.set(tip.tip, { trigger: tip.trigger, look: tip.look, from: target.target, way: ancestors });
                      focusTipsLeft.delete(tip.tip);
                    } else if (tip?.why !== undefined) {
                      if (tip.seen !== undefined && !focusShownBy.has(tip.seen)) (tip.missed ? focusTipsMissed : focusTipsLeft).add(tip.seen);
                      const note = `${tip.trigger}: took keyboard focus from a Tab on ${target.target}, and ${tip.why}`;
                      const list = tip.missed ? attempt.incomplete : (attempt.skipped ??= []);
                      if (!list.includes(note)) list.push(note);
                    }
                    const lookedNow = await look();
                    for (const item of lookedNow) {
                      if (item.catalogue !== undefined && !item.undrawn && !beforeKeys.has(item.target) && !kindsBeforeKeys.has(item.catalogue) && moreOfAKind(item, lookedNow)) {
                        const members = keyCatalogues.get(item.catalogue) ?? new Map<string, Set<string>>();
                        members.set(item.target, (members.get(item.target) ?? new Set<string>()).add(key));
                        keyCatalogues.set(item.catalogue, members);
                      }
                      if (item.target === tip?.tip && focusShownBy.get(item.target)?.trigger === tip.trigger && !seen.has(item.target) && !queued.has(item.target) && !focusShown.some((other) => other.target === item.target)) focusShown.push(item);
                      else if (item.tipOf) keepTip(item, { target: target.target, key });
                      else if (!focusTipsMissed.has(item.target) && !focusTipsLeft.has(item.target) && !beforeKeys.has(item.target) && !item.undrawn && !moreOfAKind(item, lookedNow) && !shapesBeforeKeys.has(shape(item.target)) && (!keyRevealed.has(item.target) || keyRevealed.get(item.target)!.before)) keyRevealed.set(item.target, { item, key, opens: !!(current.menu || current.haspopup) });
                    }
                  }
                  if (current.typing) {
                    const located = await locate(target.target, ancestors, true);
                    if (located?.focused || located?.focusedOn) {
                      await page.keyboard.type("a");
                      count("typing", target.target);
                      typedInto = located.focused ? target.target : located.focusedOn;
                      await paint(page);
                      // A control the text revealed is visited through typing on this field, as one a key revealed is.
                      // A control is new to this field's text unless the sweep already visited its kind (a row of a list).
                      const metTyped = new Set(catalogues.values());
                      const typedLook = await look();
                      const typedStep = { target: target.target, type: "a", ...(typedInto && typedInto !== target.target ? { typedInto } : {}) };
                      for (const item of typedLook) if (item.tipOf) keepTip(item, typedStep);
                      else if (!beforeKeys.has(item.target) && !item.undrawn && !(item.catalogue !== undefined && metTyped.has(item.catalogue)) && !shapesBeforeKeys.has(shape(item.target)) && (!keyRevealed.has(item.target) || keyRevealed.get(item.target)!.before)) {
                        keyRevealed.delete(item.target);
                        typeRevealed.set(item.target, item);
                      }
                    } else attempt.incomplete.push(`${target.target}: takes focus but did not for typing`);
                  }
                  // Rows the control's keys drew after its presses' look into a list they also moved (a find field's Enter
                  // showing a status line above a long conversation, then drawing the rows it jumps to) are a catalogue of
                  // their own, under the list's new place: visited now, as one step, so its cap counts them together. More
                  // of a catalogue already queued (the rows a key scrolls to) is left to its sample.
                  const met = new Set(catalogues.values());
                  const metKinds = new Set(kinds.values());
                  await drawnOut();
                  const moved = (await look())
                    .filter((item) => !seen.has(item.target) && !queued.has(item.target) && item.catalogue !== undefined && !met.has(item.catalogue) && item.kind !== undefined && metKinds.has(item.kind));
                  if (moved.length > 0) await visit(moved, [...ancestors, { target: target.target }]);
                  // A control the keys alone revealed (a viewer Enter opens) is visited through that key on this control, as one
                  // a press revealed is, instead of being left for the last look to name as never visited.
                  // A tooltip keyboard focus showed on its trigger is visited now, while this control's page is open.
                  if (focusShown.length > 0) await visit(focusShown, ancestors);
                  for (const entry of keyRevealed.values()) {
                    const later = { item: entry.item, steps: [...ancestors, { target: target.target, key: entry.key }], opens: entry.opens };
                    // A key on a control that opens a popup can leave that popup over what it showed; a key on one that opens
                    // nothing showing the same control is the way back to it instead.
                    const earlier = keyedLater.findIndex((other) => other.item.target === entry.item.target && other.opens);
                    if (earlier >= 0 && !later.opens) keyedLater[earlier] = later;
                    else keyedLater.push(later);
                  }
                  for (const item of typeRevealed.values()) keyedLater.push({ item, steps: [...ancestors, { target: target.target, type: "a", ...(typedInto && typedInto !== target.target ? { typedInto } : {}) }] });
                  for (const [catalogue, members] of keyCatalogues) {
                    const shown = keyShownCatalogues.get(catalogue) ?? new Map<string, Set<string>>();
                    for (const [name, keys] of members) for (const key of keys) shown.set(name, (shown.get(name) ?? new Set<string>()).add(`${key} on ${target.target}`));
                    keyShownCatalogues.set(catalogue, shown);
                  }
                } catch (error) {
                  if (controller.signal.aborted) throw error;
                  attempt.incomplete.push(`${target.target}: ${String(error)}`);
                }
              }
            }
            /**
             * Visits what a hover showed too late for the step that hovered: the controls the page now shows inside one a hover
             * landed on, and what a control alike to one whose hover showed something (a list's next row, with its own
             * action bar) shows once the pointer rests there, waited for once, up to 1.5 s. Once `ALIKE` of them had theirs
             * visited, or `ALIKE` showed fewer than the fullest row, or the attempt has met its limit of controls, the rest are not hovered again.
             * A row is judged by how many controls of the kind its own hover showed, at whatever place in it: one a press or a
             * key may have put there (an Undo) moves the bar beside it and never stands in for it, so that row is hovered too.
             * What a press or a key may have shown is only a guess while no hover is known to show its kind: alike controls are
             * hovered for it until `ALIKE` show none. `skipped` names, from where the sweep ends, each control left out this way,
             * and says a guess once, naming only what was seen. Returns the last look and the names left out.
             * It also goes back to controls it left before something the page had set to happen did, even when another
             * hover showed a bar already, `ALIKE` at most of each family, until `FRUITLESS` rests showed nothing.
             */
            async function visitLate(): Promise<{ last: Target[]; left: Set<string> }> {
              type Kind = { family: string; shape: string; shown: string; like: string; sure: Map<string, Set<string>>; places: string[]; said: Map<string, number> };
              const full = "control discovery limit reached";
              const tried = new Set<string>();
              const leftOut = new Set<string>();
              // The kinds each control's hover here has answered for, each with how many the fullest row then showed: every
              // kind ("*") when it was waited on for the full time.
              const answered = new Map<string, Map<string, number>>();
              const unhoverable = new Map<string, string>();
              // The controls whose hover showed fewer of a kind than it waited for, by `kindOf`, and those hovered in vain for a guess, by family.
              const none = new Map<string, Set<string>>();
              const guessedNone = new Map<string, Set<string>>();
              // The controls hovered though a press or a key may have shown them one, by family.
              const unsure = new Map<string, Set<string>>();
              const setIn = (map: Map<string, Set<string>>, key: string) => {
                const held = map.get(key) ?? new Set<string>();
                map.set(key, held);
                return held;
              };
              const kindOf = ({ family, shape }: Kind) => `${family}\n${shape}`;
              const familyOf = ({ family }: Kind) => [...hoveredAt.keys()].filter((name) => shapeOf(name) === family);
              const met = (name: string) => seen.has(name) || queued.has(name) || firstLook.has(name);
              const restedIn = (holder: string) => answered.get(holder)?.has("*") ?? false;
              const answers = (holder: string, { shape, places }: Kind) => restedIn(holder) || (answered.get(holder)?.get(shape) ?? -1) >= places.length;
              const answer = (holder: string, shape: string, asked: number) => answered.set(holder, (answered.get(holder) ?? new Map<string, number>()).set(shape, asked));
              const left = (name: string, reason: string) => {
                tried.add(name);
                leftOut.add(name);
                (attempt.skipped ??= []).push(`${name}: ${reason}`);
              };
              // More of a catalogue the sweep visited is left to its sample, unless a hover showed one like it: that is
              // another row's bar, not a row a key scrolled to.
              // A plain popup is left to the hover that rests on what shows it, so only a caller that has just rested asks for one.
              const unmetIn = (now: Target[], rested = false) => {
                const metCatalogues = new Set(catalogues.values());
                const bars = new Set([...hoverShownBy.keys()].map(shapeOf));
                return now.filter((item) => !item.undrawn && (rested || !item.plain) && !seen.has(item.target) && !queued.has(item.target) && !tried.has(item.target) &&
                  !focusTipsLeft.has(item.target) && !focusTipsMissed.has(item.target) && !(item.catalogue !== undefined && metCatalogues.has(item.catalogue) && !bars.has(shapeOf(item.target))));
              };
              const visitIn = async (holder: string, items: Target[]) => {
                for (const item of items) {
                  tried.add(item.target);
                  hoverShownBy.set(item.target, holder);
                }
                await visit(items, [...hoveredAt.get(holder)!, { target: holder }]);
                for (const item of items) if (!seen.has(item.target)) left(item.target, `${full}, so not visited`);
              };
              /** The kinds of control hovers showed, or may have, in each family of alike controls, with the places a full row's take, and how many saying each thing one row's hover showed at once. */
              const kindsShown = (): Kind[] => {
                const all = new Map<string, Kind>();
                for (const [name, holder] of [...hoverShownBy, ...hoverMayShow]) {
                  if (!name.startsWith(`${holder}>`)) continue;
                  const kind: Kind = { family: shapeOf(holder), shape: shapeOf(name), shown: name, like: holder, sure: new Map(), places: [], said: new Map() };
                  const known = all.get(kindOf(kind)) ?? kind;
                  all.set(kindOf(kind), known);
                  if (hoverShownBy.get(name) === holder || !pressMayShow.has(name)) setIn(known.sure, holder).add(name);
                }
                for (const kind of all.values()) {
                  const rows = [...kind.sure.keys()].map((holder) => ({ holder, places: atOnce(kind, holder) }));
                  const alike = (row: string[]) => rows.filter(({ places }) => places.join() === row.join()).length;
                  const fullest = rows.sort((a, b) => b.places.length - a.places.length || alike(b.places) - alike(a.places))[0];
                  kind.places = fullest?.places ?? [];
                  for (const row of rows) {
                    const says = row.places.map((place) => looks.get(row.holder + place)).filter((look) => look !== undefined);
                    for (const look of says) kind.said.set(look, Math.max(kind.said.get(look) ?? 0, says.filter((other) => other === look).length));
                  }
                }
                return [...all.values()];
              };
              /** The places of the most controls of a kind `holder`'s hover showed in one look: one that moved is not two. */
              const atOnce = ({ shape, sure }: Kind, holder: string): string[] => {
                const own = sure.get(holder);
                if (!own) return [];
                let most = [...own].slice(0, 1);
                for (const names of lookedTogether.get(shape)?.values() ?? []) {
                  const both = names.filter((name) => own.has(name));
                  if (both.length > most.length) most = both;
                }
                return most.map((name) => name.slice(holder.length)).sort();
              };
              /** The controls of a kind in `holder` a press or a key may have shown. */
              const maybes = (kind: Kind, holder: string) => [...new Set([...pressMayShow, ...insideMayShow])]
                .filter((name) => name.startsWith(`${holder}>`) && shapeOf(name) === kind.shape && !kind.sure.get(holder)?.has(name) && !saidSame(kind, name));
              /** Whether one first seen after its row's own press, or a hover on another control in the row, says the same as one an alike control's hover showed. */
              const saidSame = ({ said }: Kind, name: string) => insideMayShow.has(name) && !pressMayShow.has(name) && said.has(looks.get(name) ?? "");
              /** How many controls of a kind `holder` has yet to show, next to the alike control that showed the most. */
              const lacks = (kind: Kind, holder: string) => {
                const own = kind.sure.get(holder);
                const others = kind.places.filter((place) => met(holder + place) && !own?.has(holder + place) && !insideMayShow.has(holder + place) && !pressMayShow.has(holder + place));
                const held = atOnce(kind, holder);
                // One that says the same is met wherever it is, and each once: one that moved is not two.
                const unsaid = new Map(kind.said);
                const take = (name: string): boolean => {
                  const count = unsaid.get(looks.get(name) ?? "") ?? 0;
                  if (count > 0) unsaid.set(looks.get(name)!, count - 1);
                  return count > 0;
                };
                for (const place of held) take(holder + place);
                let same = 0;
                for (const name of insideMayShow) {
                  if (!name.startsWith(`${holder}>`) || shapeOf(name) !== kind.shape || own?.has(name) || !saidSame(kind, name)) continue;
                  if (take(name)) same++;
                }
                return kind.places.length - held.length - others.length - same;
              };
              const had = (kind: Kind) => [...kind.sure.keys()].filter((holder) => lacks(kind, holder) <= 0).length;
              /** Whether a guess about `holder` is open: nothing of the kind was seen in it. */
              const mayLack = (kind: Kind, holder: string) => kind.places.length === 0 && maybes(kind, holder).length === 0 && !met(holder + kind.shown.slice(kind.like.length));
              const guessesLeft = ({ family }: Kind) => setIn(guessedNone, family).size < ALIKE;
              /** The next control to hover for its own, with the kinds to wait for there and how many of each. */
              const owing = (): { holder: string; wanted: { kind: Kind; count: number }[]; doubt: boolean } | undefined => {
                if (seen.size >= 100) return undefined;
                const kinds = kindsShown();
                const known = kinds.filter((kind) => kind.places.length > 0);
                const find = (among: Kind[], owes: (kind: Kind, holder: string) => boolean) => {
                  for (const kind of among) {
                    const holder = familyOf(kind).find((name) => !answers(name, kind) && owes(kind, name));
                    if (holder !== undefined) return holder;
                  }
                  return undefined;
                };
                const plainly = find(known.filter((kind) => had(kind) < ALIKE && setIn(none, kindOf(kind)).size < ALIKE), (kind, holder) => lacks(kind, holder) > 0 && maybes(kind, holder).length === 0);
                // One whose only doubt is a control first seen after its own press, or a hover inside it, comes last: that may be the one it lacks, in
                // words of its own (Delete Milk).
                const open = known.filter((kind) => setIn(unsure, kind.family).size < ALIKE && setIn(none, kindOf(kind)).size < ALIKE);
                const doubted = plainly ?? find(open, (kind, holder) => lacks(kind, holder) > 0 && maybes(kind, holder).some((name) => pressMayShow.has(name)))
                  ?? find(open, (kind, holder) => lacks(kind, holder) > 0 && maybes(kind, holder).length > 0);
                const holder = doubted ?? find(kinds.filter(guessesLeft), mayLack);
                if (holder === undefined) return undefined;
                const wanted = kinds.filter((kind) => kind.family === shapeOf(holder) && !answers(holder, kind))
                  .map((kind) => ({ kind, count: kind.places.length > 0 ? lacks(kind, holder) : Number(guessesLeft(kind) && mayLack(kind, holder)) }))
                  .filter(({ count }) => count > 0);
                return { holder, wanted, doubt: plainly === undefined && doubted !== undefined };
              };
              /** Waits up to 1.5 s for the page's controls to be as `ready` says; whether they were. */
              const until = async (ready: (now: Target[]) => boolean): Promise<boolean> => {
                const deadline = performance.now() + 1500;
                for (;;) {
                  const last = performance.now() >= deadline;
                  if (ready(await call<Target[]>(service, "targets"))) return true;
                  if (last) return false;
                  await paint(page);
                }
              };
              const cutShort = async () => {
                return (await call<string[]>(service, "hoversCut")).filter((name) => hoveredAt.has(name) && !restedIn(name));
              };
              // A story that ticks by itself has every control noted, so what rests that show nothing cost has a limit of its own.
              const FRUITLESS = 2 * ALIKE;
              let fruitless = 0;
              const restedAlike = (name: string) => [...hoveredAt.keys()].filter((other) => shapeOf(other) === shapeOf(name) && restedIn(other));
              /** Rests on a control for as long as a hover may take, and visits what that shows, wherever it comes. */
              const restOn = async (holder: string) => {
                answer(holder, "*", 0);
                await page.mouse.move(0, 0);
                const at = await locate(holder, hoveredAt.get(holder)!, false);
                if (!at?.reachable) {
                  unhoverable.set(holder, why(at));
                  (attempt.skipped ??= []).push(`${holder}: left before something the page had set to happen did, and could not be hovered again to see it: ${why(at)}`);
                  return;
                }
                const before = new Set((await look()).map((item) => item.target));
                await page.mouse.move(at.x, at.y);
                const settled = await call<boolean>(service, "hoverRest");
                if (!settled) (attempt.skipped ??= []).push(`${holder}: hovered again for 3 s, and something the page had set to happen was still to come`);
                const came = unmetIn(await look(), true).filter((item) => !before.has(item.target));
                if (came.length > 0) return visitIn(holder, came);
                attempt.hoverWaits = (attempt.hoverWaits ?? 0) + 1;
                fruitless++;
              };
              /** Says which controls were left before what the page had set to happen did, and not gone back to. */
              const sayCut = async () => {
                const families = new Map<string, string[]>();
                for (const name of await cutShort()) families.set(shapeOf(name), [...(families.get(shapeOf(name)) ?? []), name]);
                for (const names of families.values()) {
                  const reason = seen.size >= 100 ? full : restedAlike(names[0]!).length >= ALIKE ? `${ALIKE} alike were hovered again, or could not be` : `${FRUITLESS} others hovered again showed nothing`;
                  (attempt.skipped ??= []).push(`${names.join(", ")}: left before something the page had set to happen did, and not hovered again to see it: ${reason}`);
                }
              };
              /** Says what was left out, from what the sweep knows at its end, and never of one the last look still shows. */
              const sayLeft = (now: Target[]) => {
                const present = new Set(now.map((item) => item.target));
                for (const kind of kindsShown()) {
                  if (kind.places.length === 0) {
                    const place = kind.shown.slice(kind.like.length);
                    const vain = [...setIn(guessedNone, kind.family)].filter((holder) => mayLack(kind, holder));
                    const atLimit = seen.size >= 100 && guessesLeft(kind) && familyOf(kind).some((holder) => !answers(holder, kind) && mayLack(kind, holder));
                    const said = [
                      ...(vain.length > 0 ? [`${vain.join(", ")}, alike to that one, showed none within 1.5 s of a hover or could not be hovered`] : []),
                      ...(atLimit ? [full] : []),
                    ];
                    if (said.length > 0) (attempt.skipped ??= []).push(`a press or a key showed ${kind.like + place}, or a hover on ${kind.like} did, late: ${said.join("; ")}${atLimit || !guessesLeft(kind) ? ", so no other was hovered for one" : ""}`);
                    continue;
                  }
                  for (const holder of familyOf(kind)) {
                    const lacking = lacks(kind, holder);
                    if (lacking <= 0) continue;
                    const doubted = maybes(kind, holder);
                    const reason = unhoverable.has(holder) ? `${holder}, whose hover may show it, could not be hovered again: ${unhoverable.get(holder)}`
                      : restedIn(holder) ? `not there within 1.5 s of a hover on ${holder}, though a control alike to that one showed one`
                      : answers(holder, kind) ? `${holder} showed as many more as it lacked when hovered again, though never as many at once as a control alike to it, so it was not waited on further`
                      : seen.size >= 100 ? `${full}, so ${holder} was not hovered again to wait for it`
                      : setIn(none, kindOf(kind)).size >= ALIKE ? `${ALIKE} controls alike to ${holder} showed fewer than another did when hovered again, or could not be, so it was not hovered again to wait for one`
                      : doubted.length > 0 ? `${ALIKE} controls alike to ${holder}, each with one a press or a key may have shown, were hovered again, so it was not hovered again to wait for its own`
                      : `alike to ${ALIKE} a hover showed, each visited, so ${holder} was not hovered again to wait for it`;
                    const open = kind.places.map((place) => holder + place).filter((name) => !met(name) && !kind.sure.get(holder)?.has(name)).slice(0, lacking);
                    for (const name of open) if (!present.has(name) && !leftOut.has(name)) left(name, reason);
                    // Its place is taken by the one a press or a key may have shown, so the control that holds both is named.
                    if (open.length < lacking && doubted.length > 0) (attempt.skipped ??= []).push(`${holder}: may show another control like ${doubted.join(", ")}, which a press or a key may have shown: ${reason}`);
                  }
                }
              };
              for (;;) {
                const now = await look();
                const shown = unmetIn(now).map((item) => ({ item, holder: hoveredHolder(item.target) })).filter(({ holder }) => holder !== undefined);
                // Past the limit, what is in the page is left to the end of the sweep, which says it was never visited. It came
                // after a press or a key, or late from a hover, so the controls alike to the one that holds it may show theirs.
                if (seen.size >= 100) {
                  for (const { item, holder } of shown) {
                    tried.add(item.target);
                    if (hoverShownBy.has(item.target) || hoverMayShow.has(item.target)) continue;
                    hoverMayShow.set(item.target, holder!);
                    pressMayShow.add(item.target);
                  }
                }
                else if (shown.length > 0) {
                  const holder = shown[0]!.holder!;
                  await visitIn(holder, shown.filter((other) => other.holder === holder).map(({ item }) => item));
                  continue;
                }
                const next = owing();
                if (!next) {
                  const cut = seen.size >= 100 || fruitless >= FRUITLESS ? undefined : (await cutShort()).find((name) => restedAlike(name).length < ALIKE);
                  if (cut !== undefined) {
                    await restOn(cut);
                    continue;
                  }
                  sayLeft(now);
                  await sayCut();
                  return { last: now, left: leftOut };
                }
                const { holder, wanted, doubt } = next;
                const family = shapeOf(holder);
                await page.mouse.move(0, 0);
                if (doubt) {
                  setIn(unsure, family).add(holder);
                  // What a hover shows goes when the pointer rests in another row; what a press put there stays. So the
                  // pointer rests in one known to show its own first, and only what comes back with it here is this hover's.
                  const held = new Set(wanted.flatMap(({ kind }) => maybes(kind, holder)));
                  const other = wanted.flatMap(({ kind }) => [...kind.sure.keys()]).find((name) => name !== holder && hoveredAt.has(name));
                  if (other !== undefined && now.some((item) => held.has(item.target))) {
                    const rest = await locate(other, hoveredAt.get(other)!, false);
                    if (rest?.reachable) {
                      await page.mouse.move(rest.x, rest.y);
                      await until((items) => !items.some((item) => held.has(item.target)));
                      await page.mouse.move(0, 0);
                    }
                  }
                }
                const vain = (kinds: Kind[]) => {
                  for (const kind of kinds) setIn(kind.places.length > 0 ? none : guessedNone, kind.places.length > 0 ? kindOf(kind) : family).add(holder);
                };
                const at = await locate(holder, hoveredAt.get(holder)!, false);
                if (!at?.reachable) {
                  answer(holder, "*", 0);
                  unhoverable.set(holder, why(at));
                  vain(wanted.map(({ kind }) => kind));
                  continue;
                }
                const before = new Set((await look()).map((item) => item.target));
                const cameIn = (items: Target[], { shape }: Kind) =>
                  items.filter((item) => !item.undrawn && !item.plain && item.target.startsWith(`${holder}>`) && shapeOf(item.target) === shape && (!before.has(item.target) || !met(item.target)));
                // One already met here, back under its name or moved beside another, never stands in for the one it lacks, unless
                // whether a hover shows it is what is asked: the wait ends for as many others, or for all it showed at once and
                // as many more.
                const metIn = new Map(wanted.map(({ kind }) => {
                  const open = maybes(kind, holder);
                  return [kind, [...(kind.sure.get(holder) ?? []), ...[...looks.keys()].filter((name) => name.startsWith(`${holder}>`) && shapeOf(name) === kind.shape && !open.includes(name))]];
                }));
                const isOwn = (item: Target, own: string[], items: Target[]) => (own.includes(item.target) ||
                  own.some((name) => looks.get(name) === item.look && !items.some((other) => other.target === name && other.look === item.look)));
                const enough = (items: Target[], kind: Kind, count: number) => {
                  const came = cameIn(items, kind);
                  return came.length >= (kind.places.length || count) || came.filter((item) => !isOwn(item, metIn.get(kind)!, items)).length >= count;
                };
                await page.mouse.move(at.x, at.y);
                const inTime = await until((items) => wanted.every(({ kind, count }) => enough(items, kind, count)));
                for (const { kind } of wanted) answer(holder, inTime ? kind.shape : "*", kind.places.length);
                const found = await look();
                const came = new Set(wanted.flatMap(({ kind }) => cameIn(found, kind)));
                for (const { kind, count } of wanted) {
                  tally(holder, holder + (kind.places[0] ?? kind.shown.slice(kind.like.length)), cameIn(found, kind).length > 0);
                  if (!inTime && !enough(found, kind, count)) vain([kind]);
                }
                if (!inTime) attempt.hoverWaits = (attempt.hoverWaits ?? 0) + 1;
                for (const item of came) hoverShownBy.set(item.target, holder);
                const unmet = new Set(unmetIn(found));
                const items = found.filter((item) => !seen.has(item.target) && !queued.has(item.target) && !tried.has(item.target) && (came.has(item) || (unmet.has(item) && hoveredHolder(item.target) === holder)));
                if (items.length > 0) await visitIn(holder, items);
              }
            }
            await call(service, "nameAll");
            const first = await look();
            for (const name of await call<string[]>(service, "closing")) (attempt.skipped ??= []).push(`${name}: in a popup on its way out, so not visited`);
            if (first.length === 0) {
              // A story with something a person could operate, none of which the sweep can, proves nothing.
              const missed = await call<string[]>(service, "unoperated");
              if (missed.length > 0) attempt.incomplete.push(`no control the sweep can operate, though the page has ${missed.length}: ${missed.slice(0, 5).join("; ")}`);
            }
            for (const { target } of first) firstLook.add(target);
            await visit(first, []);
            /**
             * Visits a tooltip a key left showing, once the page shows it again: first with the pointer resting on its control,
             * found by its own way on a fresh render, then found by each way a key showed it; then by the key alone, for a control
             * the pointer cannot rest on. Only that tooltip is taken (`sameTip`), so another in its place, or under its name, never
             * answers for it. One nothing shows again is incomplete.
             */
            async function visitTip({ item, tipOf, ways: keyed }: (typeof keyedTips)[number]): Promise<void> {
              const showing = async () => (await look()).find((shown) => shown.tipOf && sameTip(shown.tipOf, tipOf));
              // What was known under the name was of another tooltip, whose visit is over; the counts of both add up under it.
              const free = (name: string) => {
                for (const names of [seen, queued, claimed, focusShownBy, restedOn, hoverShownBy]) names.delete(name);
              };
              const trigger = tipOf.trigger?.name;
              const own = trigger === undefined ? undefined : ways.get(trigger);
              let threw = "";
              const attempted = async (show: () => Promise<boolean>): Promise<boolean> => {
                try {
                  return await show();
                } catch (error) {
                  if (controller.signal.aborted) throw error;
                  threw = `: ${String(error)}`;
                  return false;
                }
              };
              if (trigger !== undefined) for (const way of [...(own ? [own] : []), ...keyed]) {
                const visited = await attempted(async () => {
                  // The control under this name may say something other than it did when the sweep acted on it.
                  claimed.delete(trigger);
                  const at = await uncover(trigger, await reset(trigger, way, false, true), false, true);
                  if (!at?.reachable || !(await restOn(trigger))?.landed) return false;
                  const tip = await showing();
                  if (!tip) return false;
                  count("hover", trigger);
                  free(tip.target);
                  restedOn.set(tip.target, trigger);
                  await visit([tip], [...way, { target: trigger }]);
                  return true;
                });
                if (visited) return;
              }
              for (const way of keyed) {
                const visited = await attempted(async () => {
                  free(item.target);
                  await reset(item.target, way, false, true);
                  const tip = await showing();
                  if (!tip) return false;
                  free(tip.target);
                  await visit([tip], way);
                  return true;
                });
                if (visited) return;
              }
              tipsDone.push(tipOf);
              const { target, key } = keyed[0]!.at(-1)!;
              attempt.incomplete.push(`${item.target}: ${key ?? "typing"} on ${target} showed this tooltip${trigger === undefined ? "" : ` of ${trigger}`}, and nothing showed it again, so it was not visited${threw}`);
            }
            while (keyedLater.length > 0 || keyedTips.length > 0) {
              const later = keyedLater.shift();
              if (later) {
                if (!seen.has(later.item.target) && !queued.has(later.item.target)) await visit([later.item], later.steps);
                continue;
              }
              // The tooltips come after every other control a key showed, since the visit of one's control may show it.
              const tip = keyedTips.shift()!;
              // One whose control the page could not tell may be another's that says the same, so it is visited in any case.
              if (!tip.tipOf.trigger || !tipsDone.some((done) => done.trigger && sameTip(done, tip.tipOf))) await visitTip(tip);
              seen.add(tip.item.target);
            }
            // A control the sweep never queued showed up after its last look, or between two looks and was gone by its last
            // (an alike one any look before a fresh render found): said, so it is no silent loss.
            const { last, left } = await visitLate();
            const met = new Set(catalogues.values());
            const present = new Set(last.map((item) => item.target));
            for (const item of [...last, ...[...looked.values()].filter((item) => !present.has(item.target))]) {
              if (item.undrawn || seen.has(item.target) || queued.has(item.target) || focusTipsLeft.has(item.target) || left.has(item.target)) continue;
              if (item.catalogue !== undefined && met.has(item.catalogue)) (attempt.skipped ??= []).push(`${item.target}: alike to the controls of its kind the sweep visited, drawn after their look (a row a key scrolled to), so not visited`);
              else if (!present.has(item.target)) attempt.incomplete.push(`${item.target}: drawn between two of the sweep's looks and gone by its last, so never visited`);
              else attempt.incomplete.push(`${item.target}: appeared after the sweep's last step and was never visited`);
            }
            // What a key showed of a catalogue the page showed none of before the keys (a picker's Effort row, or a submenu's
            // options) is left to that catalogue's sample; when none of it was visited or queued, it is listed once, so it is no
            // silent loss. Each key and control that showed some of it is named with how many it showed.
            for (const [catalogue, shown] of keyShownCatalogues) {
              const members = [...shown.keys()];
              if (members.some((name) => seen.has(name) || queued.has(name)) || met.has(catalogue)) continue;
              const first = members.find((name) => !attempt.incomplete.some((entry) => entry.startsWith(`${name}: `)));
              if (first === undefined) continue;
              const routes = [...new Set([...shown.values()].flatMap((ways) => [...ways]))]
                .map((route) => ({ route, count: members.filter((name) => shown.get(name)!.has(route)).length, own: shown.get(first)!.has(route) }))
                .sort((a, b) => Number(b.own) - Number(a.own));
              const said = routes.map(({ route, count, own }, index) => `${route} showed ${own && index === 0 ? (count === 1 ? "it" : `it and ${count - 1} more of its catalogue`) : `${count} of its catalogue`}`);
              const all = said.length === 1 ? said[0] : `${said.slice(0, -1).join(", ")} and ${said.at(-1)}, ${members.length} in all`;
              attempt.incomplete.push(`${first}: ${all}, which the sweep leaves to that catalogue's sample, and none was visited`);
            }
            await settle(page, service, story);
            attempt.result = await call<Finished>(service, "finish");
            attempt.ms = Math.round(performance.now() - started);
            attempts.push(attempt);
            for (const [target, kind] of gestures) {
              const gesture: Attempt = { engine, story, motion, interaction: "gesture", target, actions: {}, incomplete: [] };
              currentInteraction = "gesture";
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
            currentInteraction = "frequent";
            const frequentStarted = performance.now();
            try {
              await page.mouse.move(0, 0);
              const again = await call<{ playError?: string; drew?: boolean }>(service, "prepare", story);
              await call(service, "markStoryPopups");
              if (again.playError) frequent.incomplete.push(`Storybook play function failed: ${again.playError}`);
              await call<Finished>(service, "finish");
              await call(service, "beginFrequent", story);
              const frequentTargets = await call<Target[]>(service, "targets");
              for (const name of await call<string[]>(service, "closing")) (frequent.skipped ??= []).push(`${name}: in a popup on its way out, so not hovered`);
              const exercisedFrequent = sample(frequentTargets);
              const tally = (name: string, target: string) => {
                frequent.actions[name] = (frequent.actions[name] ?? 0) + 1;
                const on = ((frequent.controls ??= {})[target] ??= {});
                on[name] = (on[name] ?? 0) + 1;
              };
              for (const [index, target] of frequentTargets.entries()) {
                if (!exercisedFrequent[index]) {
                  (frequent.skipped ??= []).push(`${target.target}: one of a catalogue of more than ${CATALOGUE} alike controls, after the first ${ALIKE}: not hovered again`);
                  continue;
                }
                if (target.undrawn) {
                  (frequent.skipped ??= []).push(`${target.target}: ${undrawnReason}`);
                  continue;
                }
                let position = await call<Located | undefined>(service, "locate", target.target, false);
                if (position?.concealed) {
                  (frequent.skipped ??= []).push(`${target.target}: visually hidden, so no pointer hovers it`);
                  continue;
                }
                position = await uncover(target.target, position, false, true, frequent);
                if (!position?.reachable) {
                  // An earlier control's popup or dismissal is in the way: render the story afresh, as the exercise does, and
                  // close the story's own popup that render opens again, if it covers the control.
                  await page.mouse.move(0, 0);
                  const playError = await call<string | undefined>(service, "reset", story, !!again.drew);
                  await call(service, "markStoryPopups");
                  frequent.actions.reset = (frequent.actions.reset ?? 0) + 1;
                  const failed = `Storybook play function failed on a fresh render: ${playError}`;
                  if (playError && !frequent.incomplete.includes(failed)) frequent.incomplete.push(failed);
                  position = await uncover(target.target, await call<Located | undefined>(service, "locate", target.target, false), false, true, frequent);
                }
                if (!position?.reachable) {
                  frequent.incomplete.push(`${target.target}: not reachable for repeated hover: ${why(position)}`);
                  continue;
                }
                for (let i = 0; i < 2; i++) if (await hover(target.target, position, frequent, i + 1)) tally("hover", target.target);
                if (target.menu) {
                  for (let i = 0; i < 4; i++) {
                    const trigger = await call<Located | undefined>(service, "locate", target.target, false);
                    // A trigger its own open menu covers (a modal backdrop) is pressed through the cover, as a person closes it.
                    if (!trigger || trigger.absent || (!trigger.reachable && !trigger.blocked?.includes("its middle hits"))) {
                      frequent.incomplete.push(`${target.target}: menu trigger not reachable for repeated open and close: ${why(trigger)}`);
                      break;
                    }
                    const shut = await call<string | null>(service, "expanded", target.target);
                    await call(service, "arm", target.target, i === 0);
                    await page.mouse.click(trigger.x, trigger.y);
                    await paint(page);
                    const got = await call<Landing>(service, "received");
                    if (got.landed) tally("menu", target.target);
                    else (frequent.skipped ??= []).push(`${target.target}: its menu press ${i + 1} went to ${got.wentTo}, not to it, so it is not counted`);
                    // A press that landed on what says whether its menu is open, and left that as it was, opened or closed
                    // nothing: said, so a count of presses is not read as a count of menus opened and closed.
                    const now = got.landed && shut !== null ? await call<string | null>(service, "expanded", target.target) : null;
                    if (now !== null && now === shut) (frequent.skipped ??= []).push(`${target.target}: its menu press ${i + 1} left it ${now === "true" ? "open" : "shut"}, so it opened or closed nothing`);
                  }
                }
              }
              for (const target of seen) {
                if (!frequentTargets.some((item) => item.target === target)) (frequent.skipped ??= []).push(`${target}: absent from the frequent-interaction state`);
              }
              await settle(page, service, story);
              frequent.result = await call<Finished>(service, "finish");
              frequent.ms = Math.round(performance.now() - frequentStarted);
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
          // A story that left the page ends with the calls it was making refused.
          task.then(() => false, (error) => { if (leftFor === undefined) throw error; return false; }),
          new Promise<true>((done) => { timer = setTimeout(() => done(true), storyTimeout); }),
        ]).finally(() => clearTimeout(timer!));
        page.off("request", leaves);
        if (leftFor !== undefined) {
          await page.close().catch(() => {});
          attempts.push({ engine, story, motion: currentMotion, interaction: currentInteraction, actions: {}, incomplete: [], error: `the page left for ${leftFor} during the ${currentMotion} ${currentInteraction}, a navigation nothing cancelled; all its measures are unmeasured` });
          current = undefined;
        } else if (timedOut) {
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
