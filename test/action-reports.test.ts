import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands } from "vitest/browser";
import { actionReportsCaseDifferences, type ActionReportsCase, type ActionReportsCases, type ReportEnding, type ReportObservation, type ReportStep } from "./fixtures/action-reports/ouro-action-reports.mts";
import { OUTCOME_STATES, outcome } from "@/registry/ouro/ax/outcome";
import { onActionReport, reportAction, startActionReport, type ActionReport } from "@/registry/ouro/lib/ouro/action-reports";
import core from "./fixtures/action-reports/core.json";
import cases from "./fixtures/action-reports/action-reports.cases.json";

const raw: Record<string, string> = import.meta.glob("/test/fixtures/action-reports/*", { query: "?raw", import: "default", eager: true });

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

// The cases' names are plain strings, which the kit's types refuse so that nobody passes typed text.
const named = (name: string) => name as "a-name";
const inState = (state: string) => ({ ...outcome({ action: "save", state: "done", summary: "Saved." }), state });

const errors: Partial<Record<Extract<ReportEnding, string>, () => Error>> = {
  throws: () => new Error("no"),
  "times-out": () => new DOMException("too slow", "TimeoutError"),
  stopped: () => new DOMException("stopped", "AbortError"),
};

/** Runs steps on the kit's own wrapper, whose wrapped functions return a promise when `later` is true. */
async function replay(steps: readonly ReportStep[], later: boolean): Promise<ReportObservation> {
  let now = 1000;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  const heard: ReportObservation["heard"] = {};
  const gaveBack: ReportObservation["gaveBack"] = [];
  const unplug = new Map<string, () => void>();
  const finish = new Map<string, ReturnType<typeof startActionReport>>();
  try {
    for (const step of steps) {
      switch (step.do) {
        case "plug": {
          const reports: ActionReport[] = [];
          if (!step.fails) heard[step.as] = reports;
          unplug.set(step.as, onActionReport((report) => {
            if (step.fails) throw new Error("down");
            reports.push(report);
          }));
          break;
        }
        case "unplug":
          unplug.get(step.as)!();
          break;
        case "wait":
          now += step.ms;
          break;
        case "start":
          finish.set(step.as, startActionReport(named(step.name), step.tried));
          break;
        case "finish":
          finish.get(step.as)!(step.outcome);
          break;
        case "run": {
          const error = typeof step.ends === "string" ? errors[step.ends]?.() : undefined;
          const result = typeof step.ends === "object" ? inState(step.ends.state) : step.ends === "says-no" ? false : { saved: true };
          const work = () => {
            now += step.takes;
            if (error) throw error;
            return result;
          };
          try {
            const back = later ? await reportAction(named(step.name), async () => work(), step.tried) : reportAction(named(step.name), work, step.tried);
            gaveBack.push(!error && back === result ? "result" : "changed");
          } catch (thrown) {
            gaveBack.push(error && thrown === error ? "error" : "changed");
          }
          break;
        }
      }
    }
  } finally {
    for (const stop of unplug.values()) stop();
  }
  return { heard, gaveBack };
}

async function observe(c: ActionReportsCase, later: boolean): Promise<unknown> {
  if (c.do === "replay") return replay(c.with.steps, later);
  const reports: ActionReport[] = [];
  const stop = onActionReport((report) => reports.push(report));
  try {
    if (c.do === "state") {
      const result = inState(c.with.state);
      await (later ? reportAction("recipe-save", async () => result) : reportAction("recipe-save", () => result));
      return reports.length ? reports.map((report) => report.outcome).join() : null;
    }
    // An action, an experiment and a version follow one rule, so a name has to come out of all three alike.
    const name = named(c.with.name);
    startActionReport(name, { experiment: name, version: name })("worked");
    return [...new Set(reports.flatMap(({ action, experiment, version }) => [action, experiment, version]))].join(" and ");
  } finally {
    stop();
  }
}

/** The states a case needs that web's own outcome type doesn't have. */
function statesMissing(c: ActionReportsCase): string[] {
  const states = c.do === "state" ? [c.with.state] : c.do === "replay" ? c.with.steps.flatMap((step) => (step.do === "run" && typeof step.ends === "object" ? [step.ends.state] : [])) : [];
  return states.filter((state) => !(OUTCOME_STATES as readonly string[]).includes(state));
}

describe("Action report files vendored from core", () => {
  beforeEach(() => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("are byte for byte the action report files core.json pins", async () => {
    for (const [path, pin] of Object.entries(core.files)) {
      expect(await sha256(raw[`/${path}`]!), `${path} differs from ${core.coreTag}'s ${pin.from}. Fix: take the release's file, never edit it, and update core.json.`).toBe(pin.sha256);
    }
  });

  it.each((cases as ActionReportsCases).cases.map((c) => [c.id, c] as const))("piece action-reports/%s", async (id, c) => {
    const differences = [...actionReportsCaseDifferences(c, await observe(c, false)), ...actionReportsCaseDifferences(c, await observe(c, true))];
    // A state web's type lacks can still arrive from another kit, so its case runs too, but it never counts as a pass.
    await commands.behaviourLine(`piece action-reports/${id}: ${differences.length ? "FAIL" : statesMissing(c).length ? "missing" : "pass"}`);
    expect(differences, c.why).toEqual([]);
  });
});
