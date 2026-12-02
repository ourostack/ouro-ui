import { createHash } from "node:crypto";
import { createRequire } from "node:module";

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
        const instrumented = instrumenter.instrumentSync(code, filename, inputSourceMap);
        result = { code: instrumented, map: instrumenter.lastSourceMap(), coverage: instrumenter.lastFileCoverage() };
        results.set(key, result);
      }
      last = result;
      return result.code;
    },
    lastSourceMap: () => last?.map,
    lastFileCoverage: () => last?.coverage,
  };
}
