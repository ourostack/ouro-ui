// The motion sweep never measures less: for the components the motion gate covers, each story keeps, control by control,
// at least the hovers, presses, reversals and keys a full sweep recorded in feel/motion-actions.json. CI's Feel gate
// (scripts/feel-gate.mjs `run`) compares each motion sweep it runs with that baseline and fails on a drop, unless the
// attempt has a skipped or incomplete entry that names the control, or the story's attempt errored.
//
//   node scripts/motion-actions.mjs update <dir>... [--reason "<why>"]   rewrite the baseline from full sweeps' reports;
//                                                                         lowering any count needs --reason, which the
//                                                                         file's `lowered` log keeps
//   node scripts/motion-actions.mjs check <motion-report.json>           list the drops in one sweep's report
//   node scripts/motion-actions.mjs compare <old baseline> [--allow <story>]...
//                                                                         compare each story attempt's totals with an older
//                                                                         baseline's, shared and each engine's own, and fail
//                                                                         on a fall outside --allow
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
export const baselinePath = join(repoRoot, "feel/motion-actions.json");

/** The actions the baseline counts on each control, in the order each control's counts are stored. */
export const actions = ["hover", "click", "reversal", "Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter", "Space", "typing", "menu"];

const keyActions = ["Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter", "Space"];
const pointerActions = ["hover", "click", "reversal"];

const interactions = ["exercise", "frequent"];

/**
 * The actions a skipped or incomplete entry's reason covers. A reason naming one action ("gone before Tab",
 * "not reachable for repeated hover: ...") covers only that action; one naming a group ("takes no focus, so no key
 * reaches it", "takes no key: a tooltip's content, ...", "its press 1 went to ...") covers those actions; one naming no specific action covers them all.
 */
export function actionsFor(reason) {
  const single = /^(?:gone before|takes focus but did not for) ([A-Za-z]+)\b/.exec(reason);
  if (single && actions.includes(single[1])) return [single[1]];
  const unjudged = /^unjudged for ([A-Za-z]+)\b/.exec(reason);
  if (unjudged && keyActions.includes(unjudged[1])) return keyActions.slice(keyActions.indexOf(unjudged[1]));
  // The sweep started over on another control under this name, and its counts are that one's whole exercise: no drop is excused.
  if (/^what held its name before [A-Za-z]+ said something else\b/.test(reason)) return [];
  // Another control may have been tried in place of the one found, or its keys were lost part of the way: no drop is excused.
  if (/^(?:what a fresh page shows under its name says something other|took focus when it was found)\b/.test(reason)) return [];
  if (/^takes no (?:focus|key)\b/.test(reason)) return keyActions;
  if (/^(?:not reachable for repeated hover\b|its (?:resting )?hover\b)|\b(?:no pointer hovers it|not hovered(?: again)?)$/.test(reason)) return ["hover"];
  if (/^its press \d+\b|\bnot pressed again$/.test(reason)) return ["click", "reversal"];
  if (/^(?:menu trigger not reachable\b|its menu press \d+\b)/.test(reason)) return ["menu"];
  if (/^visually hidden, so only the keyboard reaches it$/.test(reason)) return pointerActions;
  return actions;
}

/** Per-control set of actions covered by `entries` ("<control>: <reason>"), keyed by `keyFn`. */
function markedActions(entries, keyFn = (name) => name) {
  const byControl = new Map();
  for (const entry of entries ?? []) {
    const at = entry.indexOf(": ");
    const name = at < 0 ? entry : entry.slice(0, at);
    const reason = at < 0 ? "" : entry.slice(at + 2);
    const key = keyFn(name);
    let set = byControl.get(key);
    if (!set) byControl.set(key, set = new Set());
    for (const action of actionsFor(reason)) set.add(action);
  }
  return byControl;
}
const marks = (byControl, control, action) => byControl.get(control)?.has(action) === true;
const marksAny = (byControl, control) => (byControl.get(control)?.size ?? 0) > 0;

/**
 * A control's key in the baseline: the last step of its name, which says what it is, and a hash of the whole name, which
 * tells it from its neighbours, so the file stays small.
 */
export function controlKey(name) {
  let hash = 2166136261;
  for (const char of name) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
  return `${name.split(">").pop().slice(0, 40)}#${hash.toString(36)}`;
}
/** A control's counts as the file stores them: in `actions` order, with dots, trailing zeros left off. */
const pack = (counts) => {
  const list = [...counts];
  while (list.length > 0 && list[list.length - 1] === 0) list.pop();
  return list.join(".");
};
const unpack = (text) => actions.map((_, index) => Number(text.split(".")[index] ?? 0) || 0);
const keyOf = (attempt) => `${attempt.story} ${attempt.motion} ${attempt.interaction}`;
const componentOf = (story) => story.split("/")[0];

/**
 * How long each of `components` takes the motion sweep in the slower engine, in whole seconds: the time its attempts took
 * in `reports`, the shards of `runs` full sweeps, averaged over the runs. The Feel gate shares the components out among its
 * jobs by it.
 */
export function secondsFrom(reports, components, runs) {
  const totals = {};
  for (const report of reports) {
    for (const attempt of report.attempts ?? []) {
      const component = componentOf(attempt.story);
      if (!components.includes(component)) continue;
      const engines = (totals[component] ??= {});
      engines[attempt.engine] = (engines[attempt.engine] ?? 0) + (attempt.ms ?? 0);
    }
  }
  return Object.fromEntries(Object.keys(totals).sort().map((component) => [component, Math.round(Math.max(...Object.values(totals[component])) / runs / 1000)]));
}

/**
 * The baseline from full sweeps' reports, for `components`: each story's attempt, control by control, with each action's
 * count the least any engine in any report made. A control one engine or report never visited is left out, so a control
 * only one of them reaches never fails a run. A run whose incomplete entries cover an action of a control (a bar gone
 * before Tab) did not count that action fully, so it cannot lower that action's count when a run of the same engine
 * counted it fully: the least is taken over the other runs. An engine that marks that action in every run does so
 * steadily, so its runs count. When every run marks that action, its count in `previous` (the committed baseline's
 * stories) stays, while actions the entries do not cover still take the least over the runs. A run that swept a story and
 * recorded no attempt for it (the story timed out) counted none of it: it lowers nothing, and when every run of an engine
 * that swept the story recorded none, the story's committed counts stay.
 */
export function baselineFrom(reports, components, previous = {}) {
  const groups = new Map();
  reports.forEach((report, index) => {
    for (const attempt of report.attempts ?? []) {
      if (!interactions.includes(attempt.interaction) || !components.includes(componentOf(attempt.story)) || attempt.error) continue;
      const key = keyOf(attempt);
      if (!groups.has(key)) groups.set(key, new Map());
      const marked = markedActions(attempt.incomplete);
      groups.get(key).set(`${index} ${attempt.engine}`, { engine: attempt.engine, counts: attempt.controls ?? {}, marked });
    }
  });
  const stories = {};
  const sweptBy = (story) => new Set(reports.flatMap((report) => (report.selected ?? []).filter((item) => item.story === story).map(({ engine }) => engine)));
  // A story attempt that no run recorded (each timed out) keeps its committed counts.
  for (const key of Object.keys(previous)) {
    if (!groups.has(key) && components.includes(componentOf(key.split(" ")[0])) && sweptBy(key.split(" ")[0]).size > 0) stories[key] = previous[key];
  }
  for (const [key, byRun] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    const story = key.split(" ")[0];
    const all = [...byRun.values()];
    // An engine that swept the story but recorded the attempt in none of its runs measured nothing of it: the committed
    // counts stay, rather than the other engine's.
    const recorded = new Set(all.map((run) => run.engine));
    if ([...sweptBy(story)].some((engine) => !recorded.has(engine)) && previous[key]) {
      stories[key] = previous[key];
      continue;
    }
    const controls = {};
    for (const control of [...new Set(all.flatMap((run) => [...Object.keys(run.counts), ...run.marked.keys()]))].sort()) {
      // A run that omitted the control altogether while marking it incomplete is excluded when another run of its own
      // engine did visit the control.
      const seenIn = new Set(all.filter((run) => Boolean(run.counts[control])).map((run) => run.engine));
      const eligible = all.filter((run) => Boolean(run.counts[control]) || !marksAny(run.marked, control) || !seenIn.has(run.engine));
      if (eligible.some((run) => !run.counts[control] && !marksAny(run.marked, control))) continue;
      const kept = previous[key]?.[controlKey(control)];
      const keptCounts = kept === undefined ? undefined : unpack(kept);
      const least = actions.map((action, index) => {
        // A run that marks this action is left out only when a run of its own engine counted it without marking it: an
        // engine that marks it in every run does so steadily, and its count is what that engine does.
        const fullIn = new Set(eligible.filter((run) => !marks(run.marked, control, action)).map((run) => run.engine));
        if (fullIn.size === 0 && keptCounts !== undefined) return keptCounts[index];
        const full = eligible.filter((run) => !marks(run.marked, control, action) || !fullIn.has(run.engine));
        const runs = full.length > 0 ? full : eligible;
        return Math.min(...runs.map((run) => run.counts[control]?.[action] ?? 0));
      });
      if (least.some((count) => count > 0)) controls[controlKey(control)] = pack(least);
    }
    if (Object.keys(controls).length > 0) stories[key] = controls;
  }
  return Object.fromEntries(Object.keys(stories).sort().map((key) => [key, stories[key]]));
}

/**
 * `stories` lowered until none of `reports` drops against them: where a run made less of an action on a control and no
 * entry excuses it, the count is what that run made, and a control left with no count goes. The rules above keep a count
 * a run left incomplete when another run counted it fully, but the guard fails that run unless another attempt of the
 * same run counted it, so a control that is reached in only some runs keeps the lower count rather than failing them.
 */
export function passed(stories, reports) {
  const next = Object.fromEntries(Object.entries(stories).map(([key, controls]) => [key, { ...controls }]));
  for (let drops = reports.flatMap((report) => dropsAgainst(next, report)); drops.length > 0; drops = reports.flatMap((report) => dropsAgainst(next, report))) {
    for (const { story, motion, interaction, control, action, now } of drops) {
      const controls = next[`${story} ${motion} ${interaction}`];
      const id = controls[control] === undefined ? controlKey(control) : control;
      // Another report's drop of the same control already took it out.
      if (controls[id] === undefined) continue;
      const counts = unpack(controls[id]);
      counts[actions.indexOf(action)] = Math.min(counts[actions.indexOf(action)], now);
      if (counts.some((count) => count > 0)) controls[id] = pack(counts);
      else delete controls[id];
    }
  }
  return Object.fromEntries(Object.entries(next).filter(([, controls]) => Object.keys(controls).length > 0));
}

/** `stories` with an engine's own counts in place of the shared ones, for each story attempt it overrides. */
export const withOverrides = (stories, overrides, engine) => ({ ...stories, ...overrides[engine] });

const onlyEngine = (report, engine) => ({ ...report, selected: (report.selected ?? []).filter((item) => item.engine === engine), attempts: (report.attempts ?? []).filter((item) => item.engine === engine) });

/**
 * `own` counts with `shared` as their floor, control by control and action by action: an engine keeps a control the shared
 * counts hold, and never less of an action than they do.
 */
const floored = (own, shared = {}) => Object.fromEntries([...new Set([...Object.keys(own), ...Object.keys(shared)])].map((control) => {
  const mine = unpack(own[control] ?? "");
  return [control, pack(unpack(shared[control] ?? "").map((count, index) => Math.max(count, mine[index])))];
}));

/** Whether two story attempts hold the same counts for the same controls, in any order. */
const sameCounts = (a = {}, b = {}) => Object.keys(a).length === Object.keys(b).length && Object.entries(a).every(([control, counts]) => b[control] === counts);

/**
 * Each engine's counts where they exceed the shared baseline's `stories` (the least over both engines), so one engine's
 * gap never sets the other's bar. An engine's counts never fall below the shared ones: a count it keeps from before,
 * because every one of its runs left that action incomplete, rises to the shared count, which its runs made too. Only
 * story attempts that differ are kept. The overrides in `previous` for components not in `components` stay; with fewer
 * than two engines in the reports nothing can be told apart, so all of them stay.
 */
export function overridesFrom(stories, reports, components, previous = {}) {
  const names = [...new Set(reports.flatMap((report) => (report.selected ?? []).map(({ engine }) => engine)))].sort();
  if (names.length < 2) return previous;
  const overrides = {};
  for (const engine of new Set([...names, ...Object.keys(previous)])) {
    const kept = Object.fromEntries(Object.entries(previous[engine] ?? {}).filter(([key]) => !components.includes(componentOf(key.split(" ")[0]))));
    const mine = reports.map((report) => onlyEngine(report, engine));
    const own = names.includes(engine) ? passed(baselineFrom(mine, components, withOverrides(stories, previous, engine)), mine) : {};
    const differs = Object.fromEntries(Object.entries(own).map(([key, controls]) => [key, floored(controls, stories[key])])
      .filter(([key, controls]) => !sameCounts(controls, stories[key])));
    const all = Object.fromEntries(Object.entries({ ...kept, ...differs }).sort(([a], [b]) => a.localeCompare(b)));
    if (Object.keys(all).length > 0) overrides[engine] = all;
  }
  return overrides;
}

/**
 * The baseline from full sweeps' reports: the shared counts (`baselineFrom`, then `passed`) and each engine's own
 * (`overridesFrom`), so the new baseline passes the check of every report it was built from.
 */
export function baselineAndEngines(reports, components, previous = {}) {
  const stories = passed(baselineFrom(reports, components, previous.stories), reports);
  return { stories, engines: overridesFrom(stories, reports, components, previous.engines) };
}

/**
 * The drops in one sweep's report against `stories`: each control of a baseline story the report selected whose count of
 * an action fell, unless the attempt's skipped or incomplete entries cover that action on the control, or the story's
 * attempt in that motion preference errored (any attempt, when every one errored and the story was never measured). A control whose count fell while the attempt made at least the baseline's whole count of that action
 * across its controls is no drop: a toast that came a moment later took another's name, and the work is all there. A
 * skipped or incomplete entry excuses a drop only for the actions it covers (one naming no specific action covers them
 * all), and only when another attempt of the story's same interaction in the same engine counted that action fully, up to
 * that engine's own count, with no incomplete entry covering it: an action incomplete in every attempt is what a control
 * that stopped working looks like, so it fails.
 */
export function dropsAgainst(stories, report, overrides = {}) {
  const drops = [];
  const selected = new Set((report.selected ?? []).map(({ engine, story }) => `${engine} ${story}`));
  const engines = [...new Set((report.selected ?? []).map(({ engine }) => engine))];
  for (const engine of engines) {
    const bars = withOverrides(stories, overrides, engine);
    for (const [key, controls] of Object.entries(bars)) {
      const [story, motion, interaction] = key.split(" ");
      if (!selected.has(`${engine} ${story}`)) continue;
      // A sweep that ran only some motion preferences (a gate, motion-modes.mts) owes nothing in the others.
      if (report.modes && !report.modes.includes(motion)) continue;
      const tries = (report.attempts ?? []).filter((attempt) => attempt.engine === engine && attempt.story === story);
      // A story whose every attempt errored was never measured. Otherwise an errored attempt excuses only its own motion
      // preference: a reduced pass a deadline cut off leaves the normal pass's drops to count.
      if (tries.length > 0 && tries.every((attempt) => attempt.error)) continue;
      if (tries.some((attempt) => attempt.error && attempt.motion === motion)) continue;
      const attempt = tries.find((item) => item.motion === motion && item.interaction === interaction);
      const counted = new Map(Object.entries(attempt?.controls ?? {}).map(([name, counts]) => [controlKey(name), { name, counts }]));
      const skipped = markedActions(attempt?.skipped, controlKey);
      const incomplete = markedActions(attempt?.incomplete, controlKey);
      const others = (report.attempts ?? []).filter((other) => other !== attempt && other.engine === engine && other.story === story && other.interaction === interaction && !other.error)
        .map((other) => ({ other, incomplete: markedActions(other.incomplete, controlKey) }));
      const fullElsewhere = (control, packed, index) => others.some(({ other, incomplete: otherIncomplete }) => {
        const action = actions[index];
        if (marks(otherIncomplete, control, action)) return false;
        const entry = Object.entries(other.controls ?? {}).find(([name]) => controlKey(name) === control);
        const bar = unpack(bars[`${story} ${other.motion} ${interaction}`]?.[control] ?? packed);
        return !!entry && (entry[1][action] ?? 0) >= bar[index];
      });
      const made = actions.map((action) => Object.values(attempt?.controls ?? {}).reduce((sum, counts) => sum + (counts[action] ?? 0), 0));
      const owed = actions.map((_, index) => Object.values(controls).reduce((sum, packed) => sum + unpack(packed)[index], 0));
      for (const [control, packed] of Object.entries(controls)) {
        const now = counted.get(control);
        unpack(packed).forEach((had, index) => {
          const action = actions[index];
          const excused = marks(skipped, control, action) || marks(incomplete, control, action);
          if (excused && fullElsewhere(control, packed, index)) return;
          const count = now?.counts[action] ?? 0;
          if (count < had && made[index] < owed[index]) drops.push({ engine, story, motion, interaction, control: now?.name ?? control, action, was: had, now: count, ...(excused ? { named: true } : {}), ...(!excused && attempt?.incomplete?.length ? { incomplete: attempt.incomplete } : {}) });
        });
      }
    }
  }
  return drops;
}

/**
 * What the baseline was measured on: for each component folder, a hash of the runtime files and stories it renders, with
 * every registry file they import in turn and the versions of the packages they import. A story whose sources changed
 * since is still compared, since a change to a component is when its sweep is likeliest to measure less: a drop there
 * fails until `update` records the new counts, with a reason, from sweeps of the changed code. The summary names the
 * components whose baseline was measured on other sources.
 */
export function sources(root = repoRoot) {
  const base = "registry/ouro/components/ouro";
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
  const versions = { ...pkg.devDependencies, ...pkg.dependencies };
  const rendered = (path) => /\.(tsx?|css)$/.test(path) && !/\.(test|test-d|spec)\.tsx?$|\.d\.ts$/.test(path);
  const resolve = (spec) => [spec, `${spec}.tsx`, `${spec}.ts`, `${spec}/index.ts`].find((path) => existsSync(join(root, path)) && statSync(join(root, path)).isFile());
  const closure = (start) => {
    const seen = new Set();
    const packages = new Set();
    const queue = [...start];
    while (queue.length > 0) {
      const path = queue.pop();
      if (seen.has(path)) continue;
      seen.add(path);
      for (const [, spec] of readFileSync(join(root, path), "utf8").matchAll(/(?:from|import)\s*\(?\s*"([^"]+)"/g)) {
        if (spec.startsWith("@/")) {
          const file = resolve(spec.slice(2));
          if (file) queue.push(file);
        } else if (!spec.startsWith(".")) packages.add(spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0]);
        else {
          const file = resolve(join(dirname(path), spec));
          if (file) queue.push(file);
        }
      }
    }
    const digest = createHash("sha1");
    for (const path of [...seen].sort()) digest.update(`${path}\0`).update(readFileSync(join(root, path)));
    for (const name of [...packages].sort()) digest.update(`${name}@${versions[name] ?? ""}\0`);
    return digest.digest("hex").slice(0, 16);
  };
  const folders = readdirSync(join(root, base)).filter((folder) => statSync(join(root, base, folder)).isDirectory()).sort();
  return Object.fromEntries(folders.map((folder) => [folder, closure(readdirSync(join(root, base, folder)).map((file) => `${base}/${folder}/${file}`).filter(rendered))]));
}

/** The folder each story file stem lives in. */
export function foldersOf(root = repoRoot) {
  const dir = join(root, "registry/ouro/components/ouro");
  return Object.fromEntries(readdirSync(dir).flatMap((folder) => statSync(join(dir, folder)).isDirectory()
    ? readdirSync(join(dir, folder)).filter((file) => file.endsWith(".stories.tsx")).map((file) => [file.replace(/\.stories\.tsx$/, ""), folder]) : []));
}

/** The components whose stories the baseline measured on other sources than `now`'s, or on sources it didn't record. */
export function stale(baseline, now, folders) {
  const changed = new Set();
  for (const key of Object.keys(baseline.stories)) {
    const folder = folders[componentOf(key)];
    if (!folder || baseline.sources?.[folder] === undefined || baseline.sources[folder] !== now[folder]) changed.add(componentOf(key));
  }
  return [...changed].sort();
}

/**
 * The guard over sweeps' reports: every story in the baseline is compared, its sources changed or not, so a change to a
 * component that makes its sweep measure less fails until the baseline is updated with a reason. `stale` names the
 * components whose baseline was measured on other sources, for the summary.
 */
export function guard(baseline, sweeps, now, folders) {
  return { drops: sweeps.flatMap((report) => dropsAgainst(baseline.stories, report, baseline.engines)), stale: stale(baseline, now, folders) };
}

/**
 * The lines that describe `drops`, for a job's log and summary. A drop no entry names says what the attempt left
 * incomplete (a popup's trigger whose press went elsewhere), which is where a control that never showed went.
 */
export const describeDrops = (drops) => drops.map(({ engine, story, motion, interaction, control, action, was, now, named, incomplete }) =>
  `- ${engine} ${story} ${motion} ${interaction}: \`${control}\` had ${was} ${action}, now ${now}, ${named ? "and no other attempt of the story in this run counted it fully, so its skipped or incomplete entry does not excuse it" : `with no skipped or incomplete entry naming it${incomplete ? `; the attempt left incomplete: ${incomplete.join("; ")}` : ""}`}`);

/** What `next` lowers against `previous`: each control it drops or counts less of, by story. */
export function lowered(previous, next) {
  const changes = [];
  for (const [key, controls] of Object.entries(previous)) {
    for (const [control, counts] of Object.entries(controls)) {
      const now = next[key]?.[control];
      if (now === undefined) changes.push(`${key}: ${control} is no longer counted`);
      else if (unpack(counts).some((count, index) => unpack(now)[index] < count)) changes.push(`${key}: ${control} goes from ${counts} to ${now}`);
    }
  }
  return changes;
}

/**
 * Each story attempt's total of each action, summed over its controls, where `next` differs from `previous`: a control
 * renamed between them moves its counts and leaves the total as it was, so a total that falls is work no longer done.
 */
export function totalsChanged(previous, next) {
  const totals = (controls) => actions.map((_, index) => Object.values(controls ?? {}).reduce((sum, packed) => sum + unpack(packed)[index], 0));
  const changes = [];
  for (const key of [...new Set([...Object.keys(previous), ...Object.keys(next)])].sort()) {
    const before = totals(previous[key]);
    const after = totals(next[key]);
    actions.forEach((action, index) => {
      if (before[index] !== after[index]) changes.push({ key, action, before: before[index], after: after[index] });
    });
  }
  return changes;
}

/** The comparison's table for a pull request, and the falls outside the stories `allowed` to fall. */
export function describeTotals(previous, next, allowed = []) {
  const changes = totalsChanged(previous, next);
  const changed = new Set(changes.map(({ key }) => key));
  const equal = [...new Set([...Object.keys(previous), ...Object.keys(next)])].filter((key) => !changed.has(key)).length;
  const falls = changes.filter(({ key, before, after }) => after < before && !allowed.includes(key.split(" ")[0]));
  const lines = changes.length === 0 ? [] : ["| Story attempt | Action | Before | After |", "| --- | --- | ---: | ---: |", ...changes.map(({ key, action, before, after }) => `| ${key} | ${action} | ${before} | ${after} |`), ""];
  return { falls, text: [...lines, `All other ${equal} story attempts have the same total of every action.`].join("\n") };
}

/**
 * The comparison of two baseline files: the shared counts, then each engine's own (the shared counts with its overrides in
 * place), so an engine's own count that falls back to the shared one is a fall. Each fall names its engine, or `shared`.
 */
export function compareBaselines(previous, next, allowed = []) {
  const names = [...new Set([...Object.keys(previous.engines ?? {}), ...Object.keys(next.engines ?? {})])].sort();
  const sections = [["shared", "Shared", previous.stories, next.stories],
    ...names.map((engine) => [engine, engine, withOverrides(previous.stories, previous.engines ?? {}, engine), withOverrides(next.stories, next.engines ?? {}, engine)])];
  const compared = sections.map(([engine, title, before, after]) => ({ engine, title, ...describeTotals(before, after, allowed) }));
  return {
    falls: compared.flatMap(({ engine, falls }) => falls.map((fall) => ({ engine, ...fall }))),
    text: compared.map(({ title, text }) => `#### ${title}\n\n${text}`).join("\n\n"),
  };
}

/** The baseline file `previous` becomes with `stories`: refused when it lowers a count without a reason, which it logs. */
export function updated(previous, stories, reason, date, measuredOn = previous?.sources, seconds = previous?.seconds, engines = previous?.engines ?? {}) {
  const changes = [
    ...lowered(previous?.stories ?? {}, stories),
    ...Object.keys({ ...previous?.engines, ...engines }).flatMap((engine) => lowered(withOverrides(previous?.stories ?? {}, previous?.engines ?? {}, engine), withOverrides(stories, engines, engine)).map((change) => `${engine} ${change}`)),
  ];
  if (changes.length > 0 && !(reason && reason.trim().length >= 10)) {
    throw new Error(`The new baseline lowers ${changes.length} counts:\n${changes.slice(0, 20).join("\n")}\nSay why with --reason "<why>", naming the pull request and the run that measured it.`);
  }
  const log = [...(previous?.lowered ?? []), ...(changes.length > 0 ? [{ date, reason: reason.trim(), changes: changes.length }] : [])];
  return { actions, lowered: log, ...(measuredOn ? { sources: measuredOn } : {}), ...(seconds ? { seconds } : {}), ...(Object.keys(engines).length > 0 ? { engines } : {}), stories };
}

/**
 * One value per component, each after its name and before a blank line. Git conflicts when two branches change lines that
 * touch, so this keeps a new component apart from the new timings of the ones beside it. The comma has its own line, or
 * adding the last component would change the line of the value before it.
 */
const perComponent = (values) => `{\n${Object.entries(values).map(([name, value]) => `    ${JSON.stringify(name)}:\n      ${JSON.stringify(value)}\n\n`).join("    ,\n")}  }`;

/** The baseline file's text: one line per story attempt, so a change shows as the attempts it changes. */
export const format = ({ actions: names, lowered: log, sources: measuredOn, seconds, engines, stories }) => [
  "{",
  `  "actions": ${JSON.stringify(names)},`,
  `  "lowered": ${JSON.stringify(log)},`,
  ...(measuredOn ? [`  "sources": ${perComponent(measuredOn)},`] : []),
  ...(seconds ? [`  "seconds": ${perComponent(seconds)},`] : []),
  ...(engines ? [`  "engines": {`, Object.entries(engines).map(([engine, own]) => `    ${JSON.stringify(engine)}: {\n${Object.entries(own).map(([key, controls]) => `      ${JSON.stringify(key)}: ${JSON.stringify(controls)}`).join(",\n")}\n    }`).join(",\n"), "  },"] : []),
  `  "stories": {`,
  Object.entries(stories).map(([key, controls]) => `    ${JSON.stringify(key)}: ${JSON.stringify(controls)}`).join(",\n"),
  "  }",
  "}",
  "",
].join("\n");

function reports(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? reports(path) : name === "motion-report.json" ? [JSON.parse(readFileSync(path, "utf8"))] : [];
  });
}

/* istanbul ignore next @preserve -- the command line */
async function main(args) {
  if (args[0] === "update") {
    const reasonAt = args.indexOf("--reason");
    const reason = reasonAt >= 0 ? args[reasonAt + 1] : undefined;
    const dirs = args.slice(1).filter((_, index) => index + 1 !== reasonAt && index + 1 !== reasonAt + 1);
    const { gatedMotion } = await import("./feel-gate.mjs");
    const swept = dirs.flatMap(reports);
    const previous = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, "utf8")) : undefined;
    // Measured on the sources the sweeps ran: update from reports of this checkout's code.
    const { stories, engines } = baselineAndEngines(swept, gatedMotion.motionSettleJumps, previous);
    writeFileSync(baselinePath, format(updated(previous, stories, reason, new Date().toISOString().slice(0, 10), sources(), secondsFrom(swept, gatedMotion.motionSettleJumps, dirs.length), engines)));
    console.log(`Wrote ${Object.keys(stories).length} story attempts to ${baselinePath}.`);
    return 0;
  }
  if (args[0] === "check") {
    const { drops } = guard(JSON.parse(readFileSync(baselinePath, "utf8")), [JSON.parse(readFileSync(args[1], "utf8"))], sources(), foldersOf());
    console.log(drops.length === 0 ? "No control lost an action." : describeDrops(drops).join("\n"));
    return drops.length === 0 ? 0 : 1;
  }
  if (args[0] === "compare") {
    const allowed = args.flatMap((arg, index) => (args[index - 1] === "--allow" ? [arg] : []));
    const { falls, text } = compareBaselines(JSON.parse(readFileSync(args[1], "utf8")), JSON.parse(readFileSync(baselinePath, "utf8")), allowed);
    console.log(text);
    if (falls.length > 0) console.error(`${falls.length} totals fell outside ${allowed.join(", ") || "no allowed story"}:\n${falls.map(({ engine, key, action, before, after }) => `${engine} ${key}: ${action} ${before} -> ${after}`).join("\n")}`);
    return falls.length === 0 ? 0 : 1;
  }
  console.error("Usage: node scripts/motion-actions.mjs update <dir>... [--reason \"<why>\"] | check <motion-report.json> | compare <old baseline> [--allow <story>]...");
  return 2;
}

/* istanbul ignore next @preserve -- run as a command, not when imported */
if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
