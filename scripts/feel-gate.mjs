// CI's Feel gate (.github/workflows/ci.yml, the feel-gate job, part of the ci check): Ouro Feel's layout-stability sweep
// (feel/stability.mts) over the stories, failing only on findings for the measures in `gatedMeasures`.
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
import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const componentsDir = "registry/ouro/components/ouro";

/** The layout-stability measures the gate fails on. A measure joins once a full sweep reads 0 for it in both engines. */
export const gatedMeasures = ["focusRingDrops"];

/** The engines the gate sweeps, each in jobs of its own. */
export const engines = ["chromium", "webkit"];

/** Stories one job sweeps in one engine, about 4 minutes; a full sweep is `fullShards` jobs per engine over about 690 stories. */
export const storiesPerShard = 90;
export const fullShards = 8;

/**
 * Files every story reads, or that decide what the gate checks: a change to one sweeps every story, whatever
 * scripts/test-impact.mjs maps it to (it leaves feel/ to Feel's own workflows).
 */
export const sharedPaths = [
  [/^registry\/ouro\/lib\//, "a shared helper every component imports"],
  [/^registry\/ouro\/theme\//, "the theme every story reads"],
  [/^feel\//, "Ouro Feel, which measures the stories"],
  [/^scripts\/(feel-gate|test-impact|ci-paths)(\.test)?\.mjs$/, "the gate's own selection"],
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
 * What the gate sweeps for `changedFiles`: `full` (every story, in `fullShards` jobs per engine), or the story file stems
 * of the components whose stories can render differently, in as many jobs per engine as they need; `run` is false when
 * no story can render differently. `reasons` says why.
 */
export async function feelGatePlan(changedFiles, root = repoRoot) {
  const full = (reasons) => ({ run: true, full: true, stories: [], shards: fullShards, reasons });
  const shared = changedFiles.flatMap((path) => sharedPaths.filter(([pattern]) => pattern.test(path)).map(([, why]) => `${path}: ${why}, so every story is swept`));
  if (shared.length > 0) return full(shared);
  const { storyFolders, testImpact } = await import("./test-impact.mjs");
  const impact = testImpact(changedFiles, root);
  if (impact.full) return full(impact.reasons);
  const folders = storyFolders(impact.rendered, root).split(",").filter(Boolean);
  const files = folders.flatMap((folder) => storyFiles(root, folder).map((stem) => ({ folder, stem })));
  if (files.length === 0) return { run: false, full: false, stories: [], shards: 0, reasons: [...impact.reasons, "no component's stories can render differently"] };
  const count = files.reduce((sum, { folder, stem }) => sum + storyCount(root, folder, stem), 0);
  return { run: true, full: false, stories: files.map(({ stem }) => stem), shards: shardsFor(count), reasons: [...impact.reasons, `${count} stories in ${files.length} story files`] };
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
  return ["feel/stability.mts", "--engine", engine, "--shard", shard, ...selection, ...gatedMeasures.flatMap((measure) => ["--gate", measure]), "--out", out];
}

function changedBetween(base, head, root) {
  const diff = spawnSync("git", ["diff", "--name-only", base, head], { cwd: root, encoding: "utf8" });
  if (diff.status !== 0) throw new Error(`git diff ${base} ${head} failed: ${diff.stderr}`);
  return diff.stdout.split("\n").filter(Boolean);
}

/* istanbul ignore next @preserve -- the command line, which the workflow runs */
async function main(args) {
  const output = (lines) => appendFileSync(process.env["GITHUB_OUTPUT"] ?? "/dev/null", `${lines.join("\n")}\n`);
  if (args[0] === "plan") {
    const plan = args[1] === "--full"
      ? { run: true, full: true, stories: [], shards: fullShards, reasons: ["every story is swept outside a pull request into main"] }
      : await feelGatePlan(changedBetween(args[1], args[2], repoRoot));
    console.log(plan.run ? `Feel gate (${gatedMeasures.join(", ")}): ${plan.full ? "every story" : plan.stories.join(", ")}, ${plan.shards} jobs per engine.` : "Feel gate: no story can render differently, so it does not run.");
    for (const reason of plan.reasons) console.log(`  ${reason}`);
    output(outputsFor(plan));
    return 0;
  }
  if (args[0] === "run") {
    const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
    const stories = (option("--stories") ?? "").split(",").filter(Boolean);
    const sweep = spawnSync(process.execPath, sweepArgs({ engine: option("--engine"), shard: option("--shard"), stories, out: ".tmp/feel/gate" }), { cwd: repoRoot, stdio: "inherit" });
    return sweep.status ?? 1;
  }
  console.error("Usage: node scripts/feel-gate.mjs plan <base> <head> | plan --full | run --engine <engine> --shard <index>/<count> [--stories <stems>]");
  return 2;
}

/* istanbul ignore next @preserve -- run as a command, not when imported */
if (process.argv[1] === fileURLToPath(import.meta.url)) process.exitCode = await main(process.argv.slice(2));
