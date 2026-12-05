// Ouro Feel's judge: a case's measures held to its limits. Pure and Node only, so an app's gate runs it with Node alone. An app
// wraps it with the rules that are its own (which legs it runs, a band against its main, known failures).

/** One measure's limit: at most, at least, or exactly. */
export interface FeelLimit {
  name?: string;
  max?: number;
  min?: number;
  equals?: number | boolean;
  /** A time (ms or frames), so an app can hold it to a band where its engine runs slower than the shipped one. */
  timing?: boolean;
  /** Shown and marked when outside its limit, but not held: the case passes without it. */
  report?: boolean;
  /** Why the case can't produce this measure, so it isn't held: it reads as not applicable, never as a pass or a fail. */
  notApplicable?: string;
  /** Held only on these legs; on any other leg the check is left out, not failed. Without it, held everywhere. */
  legs?: string[];
}

/** What a measure reads when the source could not take it. */
export interface FeelMeasure {
  value?: number | boolean | null;
  /** Why the source was blind to it; a limit on it fails with this reason, never as 0. */
  unmeasured?: string;
}

export interface FeelCheck {
  id: string;
  name: string;
  value: number | boolean | string | null;
  limit: string;
  pass: boolean;
  /** Which way is worse: "up" for a most-allowed limit, "down" for a fewest-allowed one. */
  worse: "up" | "down";
  timing?: boolean;
  reported?: boolean;
  notApplicable?: boolean;
}

const finite = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);

/** Holds one measure to its limit. A missing or unmeasured one fails, with its reason. */
export function hold(id: string, measure: FeelMeasure | number | boolean | null | undefined, limit: FeelLimit): FeelCheck {
  const name = limit.name ?? id;
  const worse = limit.min !== undefined ? "down" : "up";
  const base = { id, name, worse, ...(limit.timing ? { timing: true } : {}), ...(limit.report ? { reported: true } : {}) } as const;
  if (limit.notApplicable !== undefined) return { ...base, value: limit.notApplicable, limit: "not held", pass: true, notApplicable: true };
  const read = typeof measure === "object" && measure !== null ? measure : { value: measure };
  if (read.unmeasured !== undefined) return { ...base, value: `unmeasured: ${read.unmeasured}`, limit: describe(limit), pass: false };
  const value = read.value ?? null;
  if (limit.equals !== undefined) return { ...base, value: typeof value === "boolean" || finite(value) ? value : null, limit: `= ${limit.equals}`, pass: value === limit.equals };
  const n = finite(value) ? value : null;
  if (limit.max !== undefined) return { ...base, value: n, limit: `≤ ${limit.max}`, pass: n !== null && n <= limit.max };
  if (limit.min !== undefined) return { ...base, value: n, limit: `≥ ${limit.min}`, pass: n !== null && n >= limit.min };
  return { ...base, value: n, limit: "a limit with no max, min or equals", pass: false };
}

function describe(limit: FeelLimit): string {
  return limit.equals !== undefined ? `= ${limit.equals}` : limit.max !== undefined ? `≤ ${limit.max}` : limit.min !== undefined ? `≥ ${limit.min}` : "a limit with no max, min or equals";
}

/** Every check of a case: each limit held to the measure of its name, in the limits' order. `leg` leaves out a limit for another leg. */
export function judgeCase(measures: Record<string, FeelMeasure | number | boolean | null | undefined>, limits: Record<string, FeelLimit>, leg?: string): FeelCheck[] {
  const out: FeelCheck[] = [];
  for (const [id, limit] of Object.entries(limits)) {
    if (limit.legs && leg !== undefined && !limit.legs.includes(leg)) continue;
    out.push(hold(id, measures[id], limit));
  }
  return out;
}

/** Whether a case passes: every check holds, or is only reported. A case with nothing to hold fails, never passes by being empty. */
export function casePasses(checks: FeelCheck[]): boolean {
  return checks.length > 0 && checks.every((check) => check.pass || check.reported === true);
}
