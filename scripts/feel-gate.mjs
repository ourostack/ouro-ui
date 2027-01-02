// CI's Feel gate (.github/workflows/ci.yml, the feel-gate job, part of the ci check): Ouro Feel's layout-stability sweep
// (feel/stability.mts) over the stories, failing only on findings for the measures in `gatedMeasures`, and its motion
// sweep (feel/motion.mts) over the stories of the components `gatedMotion` names for each motion measure.
//
//   node scripts/feel-gate.mjs plan <base> <head>   the plan job, on a pull request into main: writes `run`, `stories`,
//                                                    `shards` and `matrix` to $GITHUB_OUTPUT
//   node scripts/feel-gate.mjs plan --full          every other event, and a pull request whose plan failed
//   node scripts/feel-gate.mjs run --engine <engine> --shard <index>/<count> [--stories <stems>]
//                                                    a feel-gate job: its share of those stories in one engine
//
// A pull request sweeps the stories of the components whose stories can render differently (scripts/test-impact.mjs's
// `rendered`); a change to anything shared, the gate's own files included, or a diff that cannot be read sweeps every
// story, and so do the merge queue and main. `plan --full` loads nothing outside Node, so a plan that installed nothing (a
// push whose tree already passed) can still ask it.
import { spawn, spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, readdirSync, renameSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const componentsDir = "registry/ouro/components/ouro";

/**
 * The layout-stability measures the gate fails on. A measure joins once a full sweep reads 0 for it in both engines.
 * restingOffPixelElements joined once #5887 stopped counting an edge an opaque cover hides and #5886 lifted Avatar's agent
 * mark by layout, which left main's sweep at 0 (it counted 17 before them, run 48677284947).
 * capsuleOverflows joined once #5913, #5914 and #5916 cleared its last findings.
 * textControlCollisions, controlOverlaps and containerEdgeEscapes joined once #6114, #6117, #6125 and #6132 cleared their
 * last findings, which left main's sweep at 0 for each in both engines (run 49153976610).
 * textNudges joined once #6215 cleared its last findings.
 * splitContainerMotion and splitContentMotion joined once #6426 cleared the composer resize edge, which left main's sweep at 0 for both in both engines (run 49868324318).
 * textOverSkeleton joined as it landed, reading 0 in both engines on main's sweep (run 49177615173).
 */
export const gatedMeasures = ["focusRingDrops", "restingOffPixelElements", "capsuleOverflows", "radiusSnaps", "scrollAffordanceMissing", "pinnedControlDrift", "subpixelShifts", "postSettleSnaps", "textControlCollisions", "controlOverlaps", "containerEdgeEscapes", "textOverSkeleton", "fadeMaskedJumps", "textNudges", "unframedScrollClips", "splitContainerMotion", "splitContentMotion"];

/**
 * Every component with a story file, which both motion measures below gate. Existing stories read 0 in both engines on
 * a full motion sweep (Feel motion run 50100990676 on main b24eacec); new stories must also pass the gate.
 */
const everyMotionComponent = [
    "a2ui-surface", "accordion", "agent-change", "agent-handoff", "agent-presence", "alert", "app-window", "aspect-ratio",
    "attachment", "attention-card", "auth-layout", "autocomplete", "avatar", "badge", "breadcrumb", "build-chip", "button",
    "button-group", "calendar", "card", "carousel", "celebrate", "chart", "chat-header", "checkbox", "checkbox-group",
    "checklist", "choice-card", "code-block", "collapsible", "color-field", "color-scheme-toggle", "combobox", "command",
    "composed-surface", "composer", "confirm-dialog", "context-meter", "conversation-find", "conversation-list", "copy-button", "cover", "date-picker",
    "description-list", "dialog", "edit-sheet", "emoji", "emoji-picker", "empty", "family-bar", "family-footer", "field", "fieldset",
    "file-field", "fluid-surface", "form", "freshness", "heading", "hero", "hover-card", "image-cropper", "image-field", "inspector", "install-prompt", "item", "item-group", "kbd",
    "level-meter", "lightbox", "link", "live-captions", "local-date", "markdown", "media-tile", "menu", "message",
    "message-list", "message-list-row", "model-picker", "moment", "native-select", "navbar", "navigation-menu", "navigation-rail", "number-field",
    "otp-field", "ouro-mcp-app", "ouro-screen", "page-header", "page-shell", "pagination", "pane-header", "permission-prompt",
    "plan-approval", "popover", "porthole", "preview-bar", "progress", "queue-dock", "radio-group", "reaction", "reaction-bar", "reaction-ring",
    "read-receipt", "relative-time", "reorderable", "resizable", "ring", "ring-card", "route-progress", "row", "scroll-area", "section-header",
    "segmented-control", "select", "separator", "share-button", "sheet", "show-more", "sidebar", "sidebar-layout", "skeleton",
    "skip-link", "slider", "snap-pip", "spinner", "stack", "stacked-layout", "subagent-thread", "swipe-actions", "switch", "sync-status", "tab-bar",
    "table", "tabs", "text", "text-area", "text-field", "theme-picker", "thinking-block", "thread-layout",
    "thread-rail", "thread-summary", "time-grid", "timer", "timer-tray", "toaster", "todo-list", "toggle", "toggle-group",
    "tool-call", "tool-call-group", "toolbar", "tooltip", "tree-row", "typing-indicator", "unread-dot", "update-surface"
  ];

/**
 * The motion measures the gate fails on, each with the components whose stories it gates: those whose stories read 0 for
 * the measure in both engines on a full motion sweep, with a story measured. It is a ratchet: a component joins once it
 * reads 0, and none leaves. motionSettleJumps covers every story file: MessageList joined once #5667 brought it to 0, and
 * ConversationFind once #6115 did. motionReduced (spatial motion under reduced motion, MC-03) covers every story file too:
 * a reduced-motion attempt of every story read 0 for it on that sweep.
 */
export const gatedMotion = {
  motionSettleJumps: everyMotionComponent,
  motionReduced: everyMotionComponent,
};

/**
 * The layout-stability measures the gate fails on for some story files only, each with those files: the ones that read 0 for
 * the measure in both engines on a full sweep, and new stories that must pass the gate. It is a ratchet, as gatedMotion is: a story file joins once it reads 0, and
 * none leaves. bootGeometryJumps covers every story file: the ones that read findings on main's full sweeps (runs
 * 48124540122 and 48127961678) joined as #5695 brought them to 0, ConversationFind once #5788 let its MessageList's scroll
 * thumb wait for its owed scroll (runs 48540160804 and 48540165554), and Markdown once #5793 kept a mark still open while
 * streaming out of the words. bootScrollJumps, which bootGeometryJumps can't see because
 * it skips a frame that scrolled, covers every story file that read 0 on two full sweeps (runs 48498181319 and 48502046087)
 * but ConversationFind, which opens at its end and then jumps to the match (#5797), and MessageList, whose floating composer's
 * height lifts the messages a frame late (#5794). TimeGrid joined once #5791 opened it scrolled in its mounting commit.
 */
export const gatedStability = {
  bootGeometryJumps: [
    "a2ui-surface", "accordion", "agent-change", "agent-handoff", "agent-presence", "alert", "app-window", "aspect-ratio",
    "attachment", "attention-card", "auth-layout", "autocomplete", "avatar", "badge", "breadcrumb", "build-chip",
    "button", "button-group", "calendar", "card", "carousel", "celebrate", "chart", "chat-header", "checkbox",
    "checkbox-group", "checklist", "choice-card", "code-block", "collapsible", "color-field", "color-scheme-toggle",
    "combobox", "command", "composed-surface", "composer", "confirm-dialog", "context-meter", "conversation-find", "conversation-list", "copy-button",
    "cover", "date-picker", "description-list", "dialog", "edit-sheet", "emoji", "emoji-picker", "empty",
    "family-bar", "family-footer", "field", "fieldset", "file-field", "fluid-surface", "form", "freshness", "heading", "hero",
    "hover-card", "image-cropper", "image-field", "inspector", "install-prompt", "item", "item-group", "kbd",
    "level-meter", "lightbox", "link", "live-captions", "local-date", "markdown", "media-tile", "menu", "message", "message-list", "message-list-row",
    "model-picker", "moment", "native-select", "navbar", "navigation-menu", "navigation-rail", "number-field",
    "otp-field", "ouro-mcp-app", "ouro-screen", "page-header", "page-shell", "pagination", "pane-header", "permission-prompt",
    "plan-approval", "popover", "porthole", "preview-bar", "progress", "queue-dock", "radio-group", "reaction", "reaction-bar", "reaction-ring",
    "read-receipt", "relative-time", "reorderable", "resizable", "ring", "ring-card", "route-progress", "row", "scroll-area",
    "section-header", "segmented-control", "select", "separator", "share-button", "sheet", "show-more", "sidebar",
    "sidebar-layout", "skeleton", "skip-link", "slider", "snap-pip", "spinner", "stack", "stacked-layout",
    "subagent-thread", "swipe-actions", "switch", "sync-status", "tab-bar", "table", "tabs", "text", "text-area",
    "text-field", "theme-picker", "thinking-block", "thread-layout", "thread-rail", "thread-summary", "time-grid",
    "timer", "timer-tray", "toaster", "todo-list", "toggle", "toggle-group", "tool-call", "tool-call-group",
    "toolbar", "tooltip", "tree-row", "typing-indicator", "unread-dot", "update-surface"
  ],
  bootScrollJumps: [
    "a2ui-surface", "accordion", "agent-change", "agent-handoff", "agent-presence", "alert", "app-window", "aspect-ratio", "attachment",
    "attention-card", "auth-layout", "autocomplete", "avatar", "badge", "breadcrumb", "build-chip", "button",
    "button-group", "calendar", "card", "carousel", "celebrate", "chart", "chat-header", "checkbox", "checkbox-group",
    "checklist", "choice-card", "code-block", "collapsible", "color-field", "color-scheme-toggle", "combobox", "command",
    "composed-surface", "composer", "confirm-dialog", "context-meter", "conversation-find", "conversation-list", "copy-button",
    "cover", "date-picker", "description-list", "dialog", "edit-sheet", "emoji", "emoji-picker", "empty", "family-bar",
    "family-footer", "field", "fieldset", "file-field", "fluid-surface", "form", "freshness", "heading", "hero", "hover-card",
    "image-cropper", "image-field", "inspector", "install-prompt", "item", "item-group", "kbd", "level-meter", "lightbox",
    "link", "live-captions", "local-date", "markdown", "media-tile", "menu", "message", "message-list", "message-list-row",
    "model-picker", "moment", "native-select", "navbar", "navigation-menu", "navigation-rail", "number-field", "otp-field",
    "ouro-mcp-app", "ouro-screen", "page-header", "page-shell", "pagination", "pane-header", "permission-prompt", "plan-approval", "popover", "porthole",
    "preview-bar", "progress", "queue-dock", "radio-group", "reaction", "reaction-bar", "reaction-ring", "read-receipt", "relative-time", "reorderable",
    "resizable", "ring", "ring-card", "route-progress", "row", "scroll-area", "section-header", "segmented-control", "select",
    "separator", "share-button", "sheet", "show-more", "sidebar", "sidebar-layout", "skeleton", "skip-link", "slider",
    "snap-pip", "spinner", "stack", "stacked-layout", "subagent-thread", "swipe-actions", "switch", "sync-status",
    "tab-bar", "table", "tabs", "text", "text-area", "text-field", "theme-picker", "thinking-block", "thread-layout",
    "thread-rail", "thread-summary", "time-grid", "timer", "timer-tray", "toaster", "todo-list", "toggle", "toggle-group",
    "tool-call", "tool-call-group", "toolbar", "tooltip", "tree-row", "typing-indicator", "unread-dot", "update-surface",
  ],
};

/** The engines the gate sweeps, each in jobs of its own. */
export const engines = ["chromium", "webkit"];

/**
 * Stories one job sweeps for layout stability in one engine; a full sweep is `fullShards` jobs per engine.
 */
export const storiesPerShard = 65;
export const fullShards = 18;

/**
 * Files every story reads, or that decide what the gate checks: a change to one sweeps every story, whatever
 * scripts/test-impact.mjs maps it to (it leaves feel/ to Feel's own workflows).
 */
export const sharedPaths = [
  [/^registry\/ouro\/lib\/(?!ouro\/[^/]+\.tsx?$)/, "the test kit or a shared helper"],
  [/^registry\/ouro\/theme\//, "the theme every story reads"],
  [/^feel\//, "Ouro Feel, which measures the stories"],
  [/^scripts\/(feel-gate|test-impact|ci-paths|motion-actions)(\.test)?\.mjs$/, "the gate's own selection"],
  [/^\.github\/workflows\/ci\.yml$/, "the workflow that runs the gate"],
  [/^app\.css$/, "the stylesheet every story compiles"],
  [/^(package\.json|pnpm-lock\.yaml)$/, "the dependencies"],
];

/** The story file stems in a component folder: the names feel/stability.mts selects stories by. */
function storyFiles(root, folder) {
  const dir = join(root, componentsDir, folder);
  return existsSync(dir) ? readdirSync(dir).filter((file) => file.endsWith(".stories.tsx")).map((file) => file.replace(/\.stories\.tsx$/, "")).sort() : [];
}

/** How many stories a story file exports. */
function storyCount(root, folder, stem) {
  return readFileSync(join(root, componentsDir, folder, `${stem}.stories.tsx`), "utf8").match(/^export const \w+/gm)?.length ?? 0;
}

export const shardsFor = (count) => Math.min(fullShards, Math.max(1, Math.ceil(count / storiesPerShard)));

/**
 * How many jobs per engine a pull request's gate needs for its story count and for the motion sweep of the components it
 * gates: the measured seconds each took a full motion sweep (feel/motion-actions.json's `seconds`, the median for one not
 * measured yet), at no more a job than a full sweep spends in each of its `fullShards` jobs. A few slow components (Composer,
 * Toolbar) take longer than their story count says, and in one job they set the run's critical path.
 */
export function shardsForPlan(count, components, seconds) {
  const known = Object.values(seconds).sort((a, b) => a - b);
  const median = known.length > 0 ? known[Math.floor(known.length / 2)] : 1;
  const time = (component) => seconds[component] ?? median;
  const gated = new Set(Object.values(gatedMotion).flat());
  const perJob = [...gated].reduce((sum, component) => sum + time(component), 0) / fullShards;
  const motion = components.filter((component) => gated.has(component)).reduce((sum, component) => sum + time(component), 0);
  return { shards: Math.min(fullShards, Math.max(shardsFor(count), Math.ceil(motion / perJob))), motion, perJob };
}

/**
 * What the gate sweeps for `changedFiles`: `full` (every story, in `fullShards` jobs per engine), or the story file stems
 * of the components whose stories can render differently, in as many jobs per engine as they need; `run` is false when
 * no story can render differently. `reasons` says why.
 */
export async function feelGatePlan(changedFiles, root = repoRoot) {
  const { hxSpecTests, unreached } = await import("./ci-paths.mjs");
  const noStoryPaths = [
    [/^claims\.config\.json$/, "the claims configuration, which no story reads"],
    [/^registry\/ouro\/lib\/ouro\/claims-check\.mjs$/, "the Node claims checker CLI, which no story reads"],
    [hxSpecTests.pattern, hxSpecTests.reason],
    ...(unreached ? [[unreached.pattern, unreached.reason]] : []),
  ];
  const full = (reasons) => ({ run: true, full: true, stories: [], shards: fullShards, reasons });
  const skippedReasons = [];
  const relevant = [];
  for (const path of changedFiles) {
    const skipped = noStoryPaths.find(([pattern]) => pattern.test(path));
    if (skipped) skippedReasons.push(`${path}: ${skipped[1]}`);
    else relevant.push(path);
  }
  if (changedFiles.length > 0 && relevant.length === 0) {
    return { run: false, full: false, stories: [], shards: 0, reasons: [...skippedReasons, "no component's stories can render differently"] };
  }
  const shared = relevant.flatMap((path) => sharedPaths.filter(([pattern]) => pattern.test(path)).map(([, why]) => `${path}: ${why}, so every story is swept`));
  if (shared.length > 0) return full([...skippedReasons, ...shared]);
  const { storyFolders, testImpact } = await import("./test-impact.mjs");
  const impact = testImpact(relevant, root);
  if (impact.full) return full([...skippedReasons, ...impact.reasons]);
  const folders = storyFolders(impact.rendered, root).split(",").filter(Boolean);
  const files = folders.flatMap((folder) => storyFiles(root, folder).map((stem) => ({ folder, stem })));
  if (files.length === 0) return { run: false, full: false, stories: [], shards: 0, reasons: [...skippedReasons, ...impact.reasons, "no component's stories can render differently"] };
  const count = files.reduce((sum, { folder, stem }) => sum + storyCount(root, folder, stem), 0);
  const seconds = JSON.parse(readFileSync(join(root, "feel/motion-actions.json"), "utf8")).seconds ?? {};
  const { shards, motion, perJob } = shardsForPlan(count, files.map(({ stem }) => stem), seconds);
  return {
    run: true,
    full: false,
    stories: files.map(({ stem }) => stem),
    shards,
    reasons: [...skippedReasons, ...impact.reasons, `${count} stories in ${files.length} story files, and ${Math.round(motion)} s of motion sweep at ${Math.round(perJob)} s a job`],
  };
}

/** The plan job's outputs for the gate. */
export const outputsFor = ({ run, stories, shards }) => [
  `run=${run}`,
  `stories=${stories.join(",")}`,
  `shards=${shards}`,
  `matrix=[${Array.from({ length: Math.max(shards, 1) }, (_, i) => i + 1)}]`,
];

/** feel/stability.mts's arguments for one job: every story when `stories` is empty, else those story files. */
export function sweepArgs({ engine, shard, stories, out }) {
  if (!engines.includes(engine)) throw new Error(`--engine must be ${engines.join(" or ")}, not "${engine}".`);
  if (!/^[1-9]\d*\/[1-9]\d*$/.test(shard ?? "")) throw new Error(`--shard takes <index>/<count>, not "${shard}".`);
  const selection = stories.length > 0 ? stories.flatMap((stem) => ["--story", stem]) : ["--all"];
  return [
    "feel/stability.mts", "--engine", engine, "--shard", shard, ...selection,
    ...gatedMeasures.flatMap((measure) => ["--gate", measure]),
    ...Object.entries(gatedStability).flatMap(([measure, files]) => ["--gate-for", `${measure}=${files.join(",")}`]),
    "--out", out,
  ];
}

/**
 * The components a gated motion measure does not cover yet, each with the issue that will bring it in, which the gate's
 * job summary lists so nobody reads the gate as covering them.
 */
export const motionNotCovered = {
  motionSettleJumps: {},
  motionReduced: {},
};

/** The story files a measure gated per story file does not cover yet, each with the issue that will bring it in. */
export const stabilityNotCovered = {
  bootGeometryJumps: {},
  bootScrollJumps: {},
};

/** The job summary's list of what the gate's per-component measures do not cover. */
export function notCoveredSummary() {
  // A measure that now covers every component has no section.
  return Object.entries({ ...stabilityNotCovered, ...motionNotCovered }).filter(([, components]) => Object.keys(components).length > 0).flatMap(([measure, components]) => [
    `### Not covered by the ${measure} gate`, "",
    "| Component | Issue |", "| --- | --- |",
    ...Object.entries(components).map(([component, issue]) => `| ${component} | ${issue} |`), "",
  ]).join("\n");
}

/**
 * Job `index` of `count`'s share of `components`, each whole: the slowest first, each to the job with the least time so far,
 * by `seconds` (feel/motion-actions.json's `seconds`, how long each took a full motion sweep; one not measured yet counts
 * as the median), ties by name. So a component with many slow stories (EmojiPicker's) gets a job to itself.
 */
export function motionShare(components, count, index, seconds) {
  const known = Object.values(seconds).sort((a, b) => a - b);
  const median = known.length > 0 ? known[Math.floor(known.length / 2)] : 1;
  const time = (component) => seconds[component] ?? median;
  const load = Array.from({ length: count }, () => 0);
  const share = [];
  for (const component of [...components].sort((a, b) => time(b) - time(a) || a.localeCompare(b))) {
    const job = load.indexOf(Math.min(...load));
    load[job] += time(component);
    if (job === index - 1) share.push(component);
  }
  return components.filter((component) => share.includes(component));
}

/**
 * feel/motion.mts's arguments for one job, one sweep per gated motion measure: this job's share (`motionShare`) of the
 * components that measure gates, among the planned story files (every one when `stories` is empty). A component's stories
 * all run in one job, so the gate can tell a component none of whose stories it could prove. None when this job's share
 * is empty. A sweep runs both motion preferences: the reduced-motion attempt of a story is what excuses a normal-motion
 * attempt a moving control left incomplete.
 */
export function motionSweepArgs({ engine, shard, stories, out }, seconds = JSON.parse(readFileSync(join(repoRoot, "feel/motion-actions.json"), "utf8")).seconds ?? {}, gated = gatedMotion) {
  sweepArgs({ engine, shard, stories, out });
  const [index, count] = shard.split("/").map(Number);
  // Measures that gate the same components share one sweep, which runs both preferences for any of them.
  const groups = new Map();
  for (const [measure, components] of Object.entries(gated)) {
    const key = components.join(",");
    groups.set(key, { components, measures: [...(groups.get(key)?.measures ?? []), measure] });
  }
  return [...groups.values()].flatMap(({ components, measures }) => {
    const planned = stories.length > 0 ? stories.filter((stem) => components.includes(stem)) : components;
    const selection = motionShare(planned, count, index, seconds);
    if (selection.length === 0) return [];
    return [["feel/motion.mts", "--engine", engine, "--shard", "1/1", ...selection.flatMap((stem) => ["--story", stem]), ...measures.flatMap((measure) => ["--gate", measure]), "--modes", "normal,reduced", "--out", `${out}/${measures.join("+")}`]];
  });
}

function changedBetween(base, head, root) {
  const diff = spawnSync("git", ["diff", "--no-renames", "--name-only", base, head], { cwd: root, encoding: "utf8" });
  if (diff.status !== 0) throw new Error(`git diff ${base} ${head} failed: ${diff.stderr}`);
  return diff.stdout.split("\n").filter(Boolean);
}

/**
 * Browser slots per gate job. Only lend two to motion when one stability worker should finish first; motion gets that
 * worker's slot too once stability has ended, so a job never runs more than three browsers and leaves none idle.
 */
export const stabilityWorkers = 3;
const motionWorkers = 2;

function overlapSweeps(job, sweeps, seconds, folders) {
  if (sweeps.length !== 1) return false;
  const files = job.stories.length ? job.stories : Object.keys(folders);
  const counts = files.map((stem) => folders[stem] && storyCount(repoRoot, folders[stem], stem));
  if (counts.some((count) => !count)) return false;
  const perShard = Math.ceil(counts.reduce((sum, count) => sum + count, 0) / Number(job.shard.split("/")[1]));
  const [args] = sweeps;
  const motion = args.reduce((sum, stem, i) => (args[i - 1] === "--story" ? sum + (seconds[stem] ?? 0) : sum), 0);
  // The paired runs 50338188903 and 50344659308 measured 3.7–5.6 s per story with one stability worker.
  // Round up and count only measured motion work. This estimate changes scheduling, never selection or a deadline.
  return motion / motionWorkers >= perShard * 6;
}

/** Runs a sweep; `freeSlot`, when given, resolves once another browser slot is free for it, and the sweep is told. */
function runSweep(args, workers, freeSlot) {
  return new Promise((done) => {
    const child = spawn(process.execPath, [...args, "--reuse-build", "--workers", String(workers)], {
      cwd: repoRoot,
      stdio: freeSlot ? ["inherit", "inherit", "inherit", "ipc"] : "inherit",
      env: { ...process.env, GITHUB_STEP_SUMMARY: "" },
    });
    // A sweep that ended first needs no slot.
    void freeSlot?.then(() => { if (child.connected) child.send({ freeSlot: true }, () => {}); });
    child.once("error", (error) => {
      console.error(error);
      done(1);
    });
    child.once("close", (code) => done(code ?? 1));
  });
}

// Publish each sweep on exit: the other sweep could run until the step deadline.
function publishReport(path, from = path) {
  try {
    for (const ext of [".json", ".md"]) {
      if (from !== path && existsSync(from + ext)) renameSync(from + ext, path + ext);
    }
    const summary = readFileSync(`${path}.md`, "utf8");
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary);
    return JSON.parse(readFileSync(`${path}.json`, "utf8"));
  } catch (error) {
    console.error(`Could not publish ${path}.json and ${path}.md:`, error);
    return null;
  }
}

/** Whether the commits are a docs pin (scripts/pin-only.mjs): only the release tag the docs name moved. */
const isDocsPin = (base, head, root) => spawnSync(process.execPath, [join(root, "scripts", "pin-only.mjs"), base, head], { cwd: root, stdio: "ignore" }).status === 0;

/* istanbul ignore next @preserve -- the command line, which the workflow runs */
async function main(args) {
  const output = (lines) => appendFileSync(process.env["GITHUB_OUTPUT"] ?? "/dev/null", `${lines.join("\n")}\n`);
  if (args[0] === "plan") {
    const plan = args[1] === "--full"
      ? { run: true, full: true, stories: [], shards: fullShards, reasons: ["every story is swept outside a pull request into main"] }
      : isDocsPin(args[1], args[2], repoRoot)
        ? { run: false, full: false, stories: [], shards: 0, reasons: ["only the release tag the docs name moved (scripts/pin-only.mjs), which no story reads"] }
        : await feelGatePlan(changedBetween(args[1], args[2], repoRoot));
    console.log(plan.run ? `Feel gate (${[...gatedMeasures, ...Object.keys(gatedStability), ...Object.keys(gatedMotion)].join(", ")}): ${plan.full ? "every story" : plan.stories.join(", ")}, ${plan.shards} jobs per engine.` : "Feel gate: no story can render differently, so it does not run.");
    for (const reason of plan.reasons) console.log(`  ${reason}`);
    output(outputsFor(plan));
    return 0;
  }
  if (args[0] === "run") {
    const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
    const stories = (option("--stories") ?? "").split(",").filter(Boolean);
    const job = { engine: option("--engine"), shard: option("--shard"), stories };
    const { baselinePath, describeDrops, foldersOf, guard, sources } = await import("./motion-actions.mjs");
    const baseline = JSON.parse(readFileSync(baselinePath, "utf8"));
    const folders = foldersOf();
    const out = join(repoRoot, ".tmp/feel/gate");
    const sweeps = motionSweepArgs({ ...job, out: join(out, "motion") }, baseline.seconds ?? {});
    const overlap = overlapSweeps(job, sweeps, baseline.seconds ?? {}, folders);
    // Stability clears its output directory at startup. Keep motion out of it, then restore the artifact paths.
    const stable = join(out, "stability");
    const stabilityArgs = sweepArgs({ ...job, out: stable });
    rmSync(out, { recursive: true, force: true });
    const { buildAll } = await import("../feel/engines.mts");
    await buildAll();
    const slots = overlap ? stabilityWorkers - motionWorkers : stabilityWorkers;
    console.log(`Feel gate: ${slots} stability worker(s), ${sweeps.length} motion sweep(s) ${overlap ? "alongside stability" : "after stability"}.`);
    const stability = runSweep(stabilityArgs, slots).then((status) => {
      const layout = publishReport(join(out, "stability-report"), join(stable, "stability-report"));
      if (layout && !layout.completed) console.error("Incomplete Feel stability report.");
      return status === 0 && layout?.completed && layout.pass;
    });
    if (!overlap) await stability;
    // Even after a finding, finish both sweeps. Distinct groups of motion measures run one after another.
    const motion = [];
    let motionPassed = true;
    for (const sweep of sweeps) {
      const status = await runSweep(sweep, motionWorkers, stability);
      const report = publishReport(join(sweep[sweep.indexOf("--out") + 1], "motion-report"));
      if (report) motion.push(report);
      if (status !== 0 || !report?.pass) motionPassed = false;
    }
    const { drops, stale } = guard(baseline, motion, sources(), folders);
    const dropped = drops.length === 0 ? "" : ["### The motion sweep measured less than its baseline", "", ...describeDrops(drops), "",
      "Each needs a skipped or incomplete entry naming the control, or the baseline lowered with a reason: `node scripts/motion-actions.mjs update <sweep reports> --reason \"<why>\"`.", ""].join("\n");
    const stalely = stale.length === 0 ? "" : `### The motion actions baseline was measured on other sources for\n\n${stale.map((item) => `- ${item}`).join("\n")}\n\nThey are still compared: a drop fails until \`node scripts/motion-actions.mjs update <sweep reports> --reason "<why>"\` records the new counts, from this run's \`feel-gate-*\` artifacts.\n`;
    if (dropped) console.log(dropped);
    if (stalely) console.log(stalely);
    if (process.env["GITHUB_STEP_SUMMARY"]) appendFileSync(process.env["GITHUB_STEP_SUMMARY"], `${notCoveredSummary()}\n${dropped}${stalely}`);
    return (await stability) && motionPassed && drops.length === 0 ? 0 : 1;
  }
  console.error("Usage: node scripts/feel-gate.mjs plan <base> <head> | plan --full | run --engine <engine> --shard <index>/<count> [--stories <stems>]");
  return 2;
}

/* istanbul ignore next @preserve -- run as a command, not when imported */
if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
