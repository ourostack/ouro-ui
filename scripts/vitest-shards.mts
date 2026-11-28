// How CI shards the browser tests (`vitest run --shard=<index>/<count>`, .github/workflows/ci.yml).
// Each test file runs in one shard, chosen by its measured time (scripts/shard.mjs) so the shards
// take about as long as each other, each Vitest project spread evenly across them, except the
// sliced suites: each runs in every shard, over that shard's slice of the stories or pages it
// iterates (test/slice.ts). Vitest's own split counts files, and one of these files alone took
// longer than a whole shard should.
import { mkdirSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { BaseSequencer, type Reporter, type TestModule, type TestSpecification, type Vitest } from "vitest/node";
import { browserBalance, readTimings, slicedSuites } from "./shard.mjs";

export { slicedSuites };

/** The `<index>/<count>` of a `--shard` argument in a command line, or null. */
export function shardArgument(argv: readonly string[]): string | null {
  for (const [position, arg] of argv.entries()) {
    if (arg.startsWith("--shard=")) return arg.slice("--shard=".length);
    if (arg === "--shard") return argv[position + 1] ?? null;
  }
  return null;
}

const posix = (path: string) => path.split(sep).join("/");

/** A test file's key in scripts/shard-timings.json: `<project> <path>`, the project as Vitest names it (`ouro-chromium (chromium)`). */
export const timingKey = (project: string, root: string, moduleId: string) => `${project} ${posix(relative(root, moduleId))}`;

/** Picks each shard's files by measured time, and gives every shard the sliced suites. */
export class TimedSequencer extends BaseSequencer {
  override async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { config } = this.ctx;
    const { index, count } = config.shard!;
    const path = (spec: TestSpecification) => posix(relative(config.root, spec.moduleId));
    const key = (spec: TestSpecification) => timingKey(spec.project.name, config.root, spec.moduleId);
    const sliced = files.filter((spec) => slicedSuites.includes(path(spec)));
    const rest = files.filter((spec) => !slicedSuites.includes(path(spec)));
    // With the installed-subset checks in the same split (scripts/subset-coverage.mjs), each project spread across the shards: Vitest runs the projects side by side.
    const recorded = readTimings("vitest");
    const mine = new Set(browserBalance(count, [])[index - 1]!.keys);
    // A file with no recorded time takes its turn by name, so a run of only such files (the themes project's) spreads over the shards instead of piling onto the one a recorded weight leaves lightest.
    rest
      .map(key)
      .filter((name) => !(name in recorded))
      .sort()
      .forEach((name, position) => position % count === index - 1 && mine.add(name));
    return [...sliced, ...rest.filter((spec) => mine.has(key(spec)))];
  }
}

/**
 * Writes how long each test file took, `<project> <path>` to milliseconds, to
 * .tmp/timings/vitest-<index>of<count>.json, which `node scripts/shard.mjs refresh` reads.
 */
export class TimingsReporter implements Reporter {
  #vitest: Vitest | undefined;

  onInit(vitest: Vitest): void {
    this.#vitest = vitest;
  }

  onTestRunEnd(testModules: ReadonlyArray<TestModule>): void {
    const vitest = this.#vitest;
    if (!vitest || testModules.length === 0) return;
    const { root } = vitest.config;
    const shard = vitest.config.shard ?? { index: 1, count: 1 };
    const times = Object.fromEntries(testModules.map((module) => [timingKey(module.project.name, root, module.moduleId), Math.round(module.diagnostic().duration)]));
    const dir = join(root, ".tmp/timings");
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, `vitest-${shard.index}of${shard.count}.json`), `${JSON.stringify(times, null, 2)}\n`);
    // Each test of a sliced suite (one per story and check), so a split can weigh stories by cost.
    const tests: Record<string, number> = {};
    for (const module of testModules) {
      if (!slicedSuites.includes(posix(relative(root, module.moduleId)))) continue;
      for (const test of module.children.allTests()) {
        const duration = test.result().state === "skipped" ? undefined : test.diagnostic()?.duration;
        if (duration !== undefined) tests[`${module.project.name} ${test.fullName}`] = Math.round(duration);
      }
    }
    // The slowest tests of a file that runs whole, in the job's log, so its cost can be read from CI without a new artifact.
    const watched = testModules.filter((module) => posix(relative(root, module.moduleId)).endsWith("message-list.windowing.test.tsx"));
    for (const module of watched) {
      const slowest = [...module.children.allTests()]
        .map((test) => ({ name: test.fullName, ms: Math.round(test.diagnostic()?.duration ?? 0) }))
        .sort((a, b) => b.ms - a.ms)
        .slice(0, 10);
      console.log(`[slowest tests] ${module.project.name} ${posix(relative(root, module.moduleId))}\n${slowest.map((test) => `  ${test.ms} ms  ${test.name}`).join("\n")}`);
    }
    writeFileSync(join(dir, `stories-${shard.index}of${shard.count}.json`), `${JSON.stringify(tests, null, 2)}\n`);
  }
}
