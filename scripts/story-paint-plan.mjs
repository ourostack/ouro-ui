// Which stories the Story paint workflow sweeps (.github/workflows/story-paint.yml), and in how many slices a browser: every
// story on a schedule or a dispatch, and on a pull request the stories its change can reach (scripts/test-impact.mjs).
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { conformanceShards, storyFolders, testImpact } from "./test-impact.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** What the sweep runs on: a change to one is judged on every story, since it can change what the sweep reads. */
export const sweep = /^(test\/paint\/|test\/(squircle-fallback|squircle-command|check-known|story-axe|slice|slice-core|stories|story-selection|scroll-rest)\.tsx?$|registry\/ouro\/check\/(squircle-paint|in-page)\.ts$|registry\/ouro\/lib\/ouro\/testing\/popups\.ts$|scripts\/story-paint-plan\.mjs$|\.github\/workflows\/story-paint\.yml$|vitest\.config\.ts$|package\.json$|pnpm-lock\.yaml$)/;

const slices = (count) => JSON.stringify(Array.from({ length: count }, (_, index) => `${index + 1}/${count}`));
const everyStory = (reason) => ({ run: true, shards: slices(8), stories: "", reason });

/** `changed` is the pull request's files, or null when they can't be read, which sweeps every story. */
export function paintPlan(event, changed, at = root) {
  if (event !== "pull_request") return everyStory(`Every story: a ${event} run.`);
  if (!changed) return everyStory("Every story: the change could not be read.");
  const own = changed.find((file) => sweep.test(file));
  if (own) return everyStory(`Every story: ${own} is part of the sweep.`);
  // A file every component shares is left to the daily run, whatever else the change holds, and the rest is judged here.
  const shared = testImpact(changed, at).full ? changed.filter((file) => testImpact([file], at).full) : [];
  const rest = changed.filter((file) => !shared.includes(file));
  const { rendered } = rest.length > 0 ? testImpact(rest, at) : { rendered: [] };
  const stories = storyFolders(rendered, at);
  const later = shared.length > 0 ? ` Every component shares ${shared.join(", ")}, so the next daily run judges that on every story.` : "";
  if (!stories) return { run: false, shards: "[]", stories, reason: later ? `No story here.${later}` : "No story here: the change can alter how no story renders." };
  return { run: true, shards: slices(JSON.parse(conformanceShards(rendered, at)).length), stories, reason: `The stories of ${stories}.${later}` };
}

/** Whether a diff of package.json moves only the release the docs name, which no story reads. */
export const onlyReleasePin = (diff) => {
  const lines = diff.split("\n").filter((line) => /^[-+](?![-+]{2} )/.test(line));
  return lines.length > 0 && lines.every((line) => /^[-+]\s*"latestRelease": "v[\d.]+",?$/.test(line));
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const git = (...args) => spawnSync("git", ["diff", "--no-renames", ...args], { cwd: root, encoding: "utf8" });
  const diff = git("--name-only", "HEAD^1", "HEAD");
  const pinOnly = onlyReleasePin(git("-U0", "HEAD^1", "HEAD", "--", "package.json").stdout ?? "");
  const files = diff.status === 0 ? diff.stdout.split("\n").filter((file) => file && !(pinOnly && file === "package.json")) : null;
  const { run, shards, stories, reason } = paintPlan(process.env["EVENT"], files);
  console.log(reason);
  if (process.env["GITHUB_OUTPUT"]) appendFileSync(process.env["GITHUB_OUTPUT"], `run=${run}\nshards=${shards}\nstories=${stories}\n`);
}
