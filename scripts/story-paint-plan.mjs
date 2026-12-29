// Which stories the Story paint workflow sweeps (.github/workflows/story-paint.yml), and in how many slices a browser: every
// story on a schedule or a dispatch, and on a pull request the stories its change can reach (scripts/test-impact.mjs).
import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { conformanceShards, storyFolders, testImpact } from "./test-impact.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * What decides which stories are swept, how they are opened and how their pixels are read, so a change to one is judged on every
 * story. The components and what they share (the theme, the squircle fallback) aren't here: they are what is swept.
 */
export const sweep = /^(test\/paint\/|test\/(squircle-fallback|squircle-command|check-known|story-axe|slice|slice-core|stories|story-selection|scroll-rest)\.tsx?$|registry\/ouro\/check\/(squircle-paint|in-page)\.ts$|registry\/ouro\/lib\/ouro\/testing\/[\w-]+\.ts$|scripts\/(story-paint-plan|test-impact|tree|offline-browser|chromium-launch)\.mjs$|scripts\/ts71\.mts$|\.github\/workflows\/story-paint\.yml$|vitest\.config\.ts$|package\.json$|pnpm-lock\.yaml$)/;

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

/** Whether two texts of package.json differ only in the release the docs name (its field, and the tag in the description), which no story reads. */
export function onlyReleasePin(before, after) {
  if (!before || !after) return false;
  const rest = (text) => {
    const { description, ouro, ...others } = JSON.parse(text);
    return { ...others, description: description?.replace(/#v\d+\.\d+\.\d+\b/g, "#"), ouro: { ...ouro, latestRelease: null } };
  };
  return isDeepStrictEqual(rest(before), rest(after));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const git = (...args) => spawnSync("git", args, { cwd: root, encoding: "utf8" });
  const diff = git("diff", "--no-renames", "--name-only", "HEAD^1", "HEAD");
  const pinOnly = onlyReleasePin(git("show", "HEAD^1:package.json").stdout, git("show", "HEAD:package.json").stdout);
  const files = diff.status === 0 ? diff.stdout.split("\n").filter((file) => file && !(pinOnly && file === "package.json")) : null;
  const { run, shards, stories, reason } = paintPlan(process.env["EVENT"], files);
  console.log(reason);
  if (process.env["GITHUB_OUTPUT"]) appendFileSync(process.env["GITHUB_OUTPUT"], `run=${run}\nshards=${shards}\nstories=${stories}\n`);
}
