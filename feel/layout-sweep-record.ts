/** Count details even if an incomplete measurement is also marked unmeasured. */
export function observedProblems(result: { measures: Record<string, number>; details: { measure: string }[] }): number {
  const counts = measureCounts(result);
  return Object.values(counts).reduce((sum, count) => sum + count.findings, 0);
}

export interface MeasureCount {
  measured: number;
  unmeasured: number;
  notApplicable: number;
  findings: number;
}

export type MeasureCounts = Record<string, MeasureCount>;

/** Counts incomplete measurements separately, without discarding their known findings. */
export function measureCounts(result: {
  measures: Record<string, number>;
  unmeasured?: Record<string, string>;
  details: { measure: string }[];
}, notApplicable: Record<string, string> = {}): MeasureCounts {
  const names = new Set([...Object.keys(result.measures), ...Object.keys(result.unmeasured ?? {}), ...Object.keys(notApplicable), ...result.details.map((detail) => detail.measure)]);
  return Object.fromEntries([...names].map((name) => {
    const details = result.details.filter((detail) => detail.measure === name).length;
    const applicable = !Object.hasOwn(notApplicable, name);
    return [name, {
      measured: Number(applicable && Object.hasOwn(result.measures, name)),
      unmeasured: Number(applicable && (Object.hasOwn(result.unmeasured ?? {}, name) || !Object.hasOwn(result.measures, name))),
      notApplicable: Number(!applicable),
      findings: applicable ? Math.max(result.measures[name] ?? 0, details) : 0,
    }];
  }));
}

export function addMeasureCounts(target: MeasureCounts, source: MeasureCounts): void {
  for (const [name, count] of Object.entries(source)) {
    const total = target[name] ??= { measured: 0, unmeasured: 0, notApplicable: 0, findings: 0 };
    total.measured += count.measured;
    total.unmeasured += count.unmeasured;
    total.notApplicable += count.notApplicable;
    total.findings += count.findings;
  }
}
