import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import type { Reporter, Vitest } from "vitest/node";

type Instrumenter = {
  instrumentSync: (code: string, filename: string, inputSourceMap?: unknown) => string;
  lastSourceMap: () => unknown;
  lastFileCoverage: () => unknown;
};

type Result = { code: string; map: unknown; coverage: unknown };

// A browser shard runs four Vitest projects side by side, each with its own Vite server and its own
// instrumenter, over the same registry files. The first test file of every project waited for this process
// to instrument the same modules once per project; a module the projects share gives the same output, so
// one result serves every project's server.
const results = new Map<string, Result>();

/** What istanbul knows of a file before it runs: where its statements, functions and branches are, and its source map. */
const staticKeys = ["statementMap", "fnMap", "branchMap", "inputSourceMap"] as const;
type FileCoverage = { path: string; hash?: string } & Partial<Record<(typeof staticKeys)[number], unknown>>;

/** The static maps of every file instrumented without them, by the hash istanbul gives the file's coverage. */
const staticMaps = new Map<string, Partial<FileCoverage>>();
let restoring = false;

// The one line of istanbul's header that stores a file's coverage in the page.
const storeAll = "coverage[path] = coverageData;";
const storeCounts = `const { ${staticKeys.join(", ")}, ...counts } = coverageData; coverage[path] = counts;`;

/** The instrumented code, storing only the counts in the page. A header this does not recognise stays whole. */
function countsOnly(code: string, coverage: unknown): string {
  const hash = /^\s*var hash = "([0-9a-f]+)";$/m.exec(code)?.[1];
  if (!hash || code.split(storeAll).length !== 2) return code;
  const { statementMap, fnMap, branchMap, inputSourceMap } = coverage as FileCoverage;
  staticMaps.set(hash, { statementMap, fnMap, branchMap, inputSourceMap });
  return code.replace(storeAll, () => storeCounts);
}

/** The page's coverage with each file's static maps put back. */
function withStaticMaps(coverage: Record<string, FileCoverage>): Record<string, FileCoverage> {
  return Object.fromEntries(
    Object.entries(coverage).map(([path, file]) => {
      if (file.statementMap) return [path, file];
      const maps = staticMaps.get(file.hash ?? "");
      if (!maps) throw new Error(`[ouro-ui] coverage: ${path} came back with no statement map, and this process never instrumented it.`);
      return [path, { ...file, ...maps }];
    }),
  );
}

type Provider = { readCoverageFiles?: (options: { onFileRead: (coverage: Record<string, FileCoverage>) => void }) => Promise<void> };

/**
 * Keeps the static maps in this process. Every test file ends by sending its page's coverage here in one message, and
 * the maps, the same every time, made it so large that reading it held every browser command for about a second
 * (issue #237). With this reporter on, the page sends counts, and the maps go back in when Vitest reads them. A run whose
 * `--reporter` replaces the configuration's reporters sends the maps, as istanbul does on its own.
 */
export class CoverageMaps implements Reporter {
  onInit(vitest: Vitest): void {
    const provider = (vitest as unknown as { coverageProvider?: Provider | null }).coverageProvider;
    const read = provider?.readCoverageFiles?.bind(provider);
    if (!provider || !read) return;
    provider.readCoverageFiles = (options) => read({ ...options, onFileRead: (coverage) => options.onFileRead(withStaticMaps(coverage)) });
    restoring = true;
  }
}

/** Istanbul's instrumenter, remembering each result by the file's name, source and input map. */
export function sharedInstrumenter(options: object): Instrumenter {
  const require = createRequire(import.meta.resolve("@vitest/coverage-istanbul"));
  const { createInstrumenter } = require("@vitest/istanbul-lib-instrument") as { createInstrumenter: (options: object) => Instrumenter };
  const instrumenter = createInstrumenter({ produceSourceMap: true, autoWrap: false, esModules: true, compact: false, ignoreLines: true, ...options });
  let last: Result | undefined;
  return {
    instrumentSync(code, filename, inputSourceMap) {
      const key = createHash("sha1").update(filename).update("\0").update(code).update("\0").update(JSON.stringify(inputSourceMap ?? null)).digest("hex");
      let result = results.get(key);
      if (!result) {
        const t0 = performance.now();
        const instrumented = instrumenter.instrumentSync(code, filename, inputSourceMap);
        const took = Math.round(performance.now() - t0);
        if (took >= 100) console.info(`[probe] instrument ${took} ms ${filename}`);
        const coverage = instrumenter.lastFileCoverage();
        result = { code: restoring ? countsOnly(instrumented, coverage) : instrumented, map: instrumenter.lastSourceMap(), coverage };
        results.set(key, result);
      }
      last = result;
      return result.code;
    },
    lastSourceMap: () => last?.map,
    lastFileCoverage: () => last?.coverage,
  };
}
