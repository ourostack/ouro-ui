// Which stories the Story paint workflow sweeps (.github/workflows/story-paint.yml), and in how many slices a browser: every
// story on a schedule or a dispatch, and on a pull request the stories its change can reach (scripts/test-impact.mjs).
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { conformanceShards, storyFolders, testImpact } from "./test-impact.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The sweep's own files: a change to one is judged on every story, since it changes what the sweep reads. */
const sweep = /^(test\/paint\/|test\/(squircle-fallback|squircle-command|check-known|story-axe)\.ts$|registry\/ouro\/check\/squircle-paint\.ts$|scripts\/story-paint-plan\.mjs$|\.github\/workflows\/story-paint\.yml$)/;

const slices = (count) => JSON.stringify(Array.from({ length: count }, (_, index) => `${index + 1}/${count}`));
const everyStory = (reason) => ({ run: true, shards: slices(8), stories: "", reason });

/** `changed` is the pull request's files, or null when they can't be read, which sweeps every story. */
export function paintPlan(event, changed, at = root) {
  if (event !== "pull_request") return everyStory(`Every story: a ${event} run.`);
  if (!changed) return everyStory("Every story: the change could not be read.");
  const own = changed.find((file) => sweep.test(file));
  if (own) return everyStory(`Every story: ${own} is part of the sweep.`);
  const impact = testImpact(changed, at);
  if (impact.full) return { run: false, shards: "[]", stories: "", reason: "No story here: the change is shared by every component, so the next daily run judges it on every story." };
  const stories = storyFolders(impact.rendered, at);
  if (!stories) return { run: false, shards: "[]", stories, reason: "No story here: the change can alter how no story renders." };
  return { run: true, shards: slices(JSON.parse(conformanceShards(impact.rendered, at)).length), stories, reason: `The stories of ${stories}.` };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const diff = spawnSync("git", ["diff", "--no-renames", "--name-only", "HEAD^1", "HEAD"], { cwd: root, encoding: "utf8" });
  const { run, shards, stories, reason } = paintPlan(process.env["EVENT"], diff.status === 0 ? diff.stdout.split("\n").filter(Boolean) : null);
  console.log(reason);
  if (process.env["GITHUB_OUTPUT"]) appendFileSync(process.env["GITHUB_OUTPUT"], `run=${run}\nshards=${shards}\nstories=${stories}\n`);
}
