// The Vitest reporter that lists, at the end of a conformance run, the controls each story's run did not
// use: one its actions ran out for, one behind a popup that never closed, one something covered. The
// check judges only what it used, so a reader needs the rest. test/conformance/interactions.test.tsx
// leaves them in the test's meta, and vitest.config.ts adds this beside the default reporters.
import type { Reporter, TestModule, Vitest } from "vitest/node";

/** One test and the controls its run did not use. */
export interface UnusedCase {
  name: string;
  controls: string[];
}

/** The lines to print, each control once with how many like it were left. None when every story was used in full. */
export function unusedLines(cases: UnusedCase[]): string[] {
  const left = cases.filter(({ controls }) => controls.length > 0);
  if (left.length === 0) return [];
  const listed = left.map(({ name, controls }) => {
    const times = new Map<string, number>();
    for (const control of controls) times.set(control, (times.get(control) ?? 0) + 1);
    return `  ${name}: ${[...times].map(([control, count]) => (count > 1 ? `${control} (${count} times)` : control)).join(", ")}`;
  });
  return [`Controls the actions check did not use, in ${left.length} ${left.length === 1 ? "story run" : "story runs"} (nothing is known about them):`, ...listed];
}

export class UnusedControlsReporter implements Reporter {
  #vitest: Vitest | undefined;

  onInit(vitest: Vitest): void {
    this.#vitest = vitest;
  }

  onTestRunEnd(testModules: ReadonlyArray<TestModule>): void {
    const cases = testModules.flatMap((module) => [...module.children.allTests()].map((test) => ({ name: test.fullName, controls: (test.meta() as { unusedControls?: string[] }).unusedControls ?? [] })));
    for (const line of unusedLines(cases)) this.#vitest?.logger.log(line);
  }
}
