// The failures a browser shard's Vitest run ends with (.tmp/quarantine/report.json), which `node scripts/quarantine.mjs shard`
// judges against .github/quarantine.json when the run fails: each failed test by its project, its file and its full name, as an
// entry names it, read from Vitest's own results rather than its log, and whatever failed without naming a test (a file that did
// not load, a hook, an unhandled error, a reporter before it that fails the run, as the headroom reporter does), which nothing
// forgives. Vitest sets its own exit code before its reporters end, so a reporter that fails the run is handed over here. A run that ends
// before Vitest reports (a hang the stall reporter ends) writes no report, and the judge forgives nothing without one.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, relative, sep } from "node:path";
import type { Reporter, SerializedError, TestModule, TestRunEndReason, Vitest } from "vitest/node";

export const quarantineReport = ".tmp/quarantine/report.json";

export class QuarantineReporter implements Reporter {
  #root = process.cwd();
  readonly #gates: readonly { failures: readonly string[] }[];

  /** `gates`: the reporters before this one that fail the run, each with what it failed for. */
  constructor(gates: readonly { failures: readonly string[] }[] = []) {
    this.#gates = gates;
  }

  onInit(vitest: Vitest): void {
    this.#root = vitest.config.root;
  }

  onTestRunEnd(testModules: ReadonlyArray<TestModule>, unhandledErrors: ReadonlyArray<SerializedError>, reason: TestRunEndReason): void {
    const failed: { project: string; file: string; title: string }[] = [];
    const unexplained = this.#gates.flatMap((gate) => gate.failures);
    for (const error of unhandledErrors) unexplained.push(`an unhandled error: ${error.message}`);
    for (const module of testModules) {
      const file = relative(this.#root, module.moduleId).split(sep).join("/");
      // A browser project's name carries its browser, "ouro-chromium (chromium)"; an entry names the project alone.
      const project = module.project.name.replace(/ \(\w+\)$/, "");
      const where = `${project} ${file}`;
      // A suite's or file's own errors: collection (a file that did not load) and its hooks (beforeAll, afterAll).
      for (const suite of [module, ...module.children.allSuites()]) {
        // A hook's error is on the suite's own task, which Vitest's reported entities carry but do not type.
        const hooks = (suite as unknown as { task?: { result?: { errors?: { message: string }[] } } }).task?.result?.errors ?? [];
        const messages = new Set([...suite.errors(), ...hooks].map((error) => error.message));
        for (const message of messages) unexplained.push(`${where}${suite.type === "suite" ? ` > ${suite.fullName}` : ""}: ${message}`);
      }
      for (const test of module.children.allTests("failed")) failed.push({ project, file, title: test.fullName });
    }
    mkdirSync(dirname(quarantineReport), { recursive: true });
    writeFileSync(quarantineReport, `${JSON.stringify({ reason, failed, unexplained }, null, 2)}\n`);
  }
}

// Vitest builds a reporter it loads by path with its options as the first argument, which is no list of gates.
export default class extends QuarantineReporter {
  constructor() {
    super([]);
  }
}
