import { existsSync, globSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import type { Reporter, TestProject } from "vitest/node";

/**
 * Warms each browser project's Vite server with the story graph before its browser starts: every story file in the
 * registry, the Ouro check rules test/stories.test.tsx runs over each story, and the registry modules both import,
 * transformed and, with coverage on, instrumented. The first test file in a shard to import that graph had Vite do it
 * then, synchronously in Vitest's Node process, which held every browser command for 7 to 23 s and timed out whatever
 * test was making them (#1481, #1506). No story imports the rules, so test/stories.test.tsx, which every shard runs,
 * still held them for 1 to 2 s as it loaded (#237). Vitest awaits `onBrowserInit` once the project's server listens and
 * before it launches the browser, so no session is open and no test can wait on this.
 * (Transformed earlier, in global setup, before the server listens, the test frames never started.) test/stories.tsx is
 * left to Vitest: it imports vitest, which Vitest serves to each test frame itself. Only for a browser shard
 * (vitest.config.ts): a local run of a few files would pay for a graph it may not load.
 */
export class WarmStories implements Reporter {
  async onBrowserInit(project: TestProject): Promise<void> {
    // The component projects (ouroTestProjects) import the stories; the site's and the others' tests do not.
    if (!project.browser || !project.name.startsWith("ouro-")) return;
    const start = performance.now();
    const stories = globSync("registry/**/*.stories.tsx", { cwd: project.config.root }).map((file) => `/${file}`);
    const modules = await warm(project.browser.vite, [...stories, ...storyRules(project.config.root)]);
    console.info(`warm-stories: ${project.name}, ${modules} modules in ${Math.round(performance.now() - start)} ms`);
  }
}

/** The path of each static import or re-export that isn't type-only, or of each `import()`. */
const importPaths = /^(?:import|export)\b(?! type\b)(?:[^"';]*\bfrom)?\s*["']([^"']+)["']|\bimport\(\s*["']([^"']+)["']/gm;

/**
 * The Ouro check modules test/stories.test.tsx loads, through any helper in test/, by static import or
 * by `import()` of a literal path. Read from source, because those test files import vitest and so cannot be warmed themselves.
 */
function storyRules(root: string): string[] {
  const rules = new Set<string>();
  const files = new Set(["test/stories.test.tsx"]);
  // A Set's loop also visits what is added during it.
  for (const file of files) {
    for (const [, fixed, dynamic] of readFileSync(join(root, file), "utf8").matchAll(importPaths)) {
      const specifier = (fixed ?? dynamic)!.replace(/\?.*$/, "");
      const path = specifier.startsWith("@/") ? specifier.slice(2) : specifier.startsWith(".") ? posix.join(posix.dirname(file), specifier) : "";
      const isRule = path.startsWith("registry/ouro/check/");
      if (!isRule && !path.startsWith("test/")) continue;
      const found = ["", ".ts", ".tsx", ".mts"].map((extension) => path + extension).find((candidate) => existsSync(join(root, candidate)));
      if (!found) throw new Error(`warm-stories: ${file} imports ${specifier}, which names no file`);
      if (isRule) rules.add(`/${found}`);
      else if (/\.m?tsx?$/.test(found)) files.add(found);
    }
  }
  return [...rules];
}

type Server = NonNullable<TestProject["browser"]>["vite"];

/** Transforms `entries` and what they import from the registry, breadth first; returns how many modules it did. */
async function warm(server: Server, entries: string[]): Promise<number> {
  const client = server.environments.client;
  const seen = new Set<string>();
  let wave = entries;
  while (wave.length > 0) {
    const next: string[] = [];
    await Promise.all(
      wave.map(async (url) => {
        if (seen.has(url)) return;
        seen.add(url);
        await client.warmupRequest(url);
        const module = await client.moduleGraph.getModuleByUrl(url);
        // The registry's own modules: dependencies are prebundled, and test/ is Vitest's to serve.
        for (const imported of module?.importedModules ?? []) if (imported.url?.startsWith("/registry/") && !seen.has(imported.url)) next.push(imported.url);
      }),
    );
    wave = next;
  }
  return seen.size;
}

export default WarmStories;
