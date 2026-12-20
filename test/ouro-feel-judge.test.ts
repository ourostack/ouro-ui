import { describe, expect, it } from "vitest";
import { casePasses, hold, judgeCase } from "../registry/ouro/feel/ouro-feel-judge";
import limits from "../registry/ouro/feel/ouro-feel-limits.json";

describe("the Ouro Feel judge", () => {
  it("fails a measure over its limit, passes one at it, and reads a time or count the same", () => {
    expect(hold("jumpsStrict", 0, limits.meter.jumpsStrict).pass).toBe(true);
    expect(hold("jumpsStrict", 1, limits.meter.jumpsStrict).pass).toBe(false);
    expect(hold("inputToMotionP95Ms", 16.7, limits.meter.inputToMotionP95Ms).pass).toBe(true);
    expect(hold("x", 5, { min: 100 }).worse).toBe("down");
    expect(hold("x", 100, { min: 100 }).pass).toBe(true);
    expect(hold("x", true, { equals: true }).pass).toBe(true);
    expect(hold("x", 3, { equals: 3, timing: true, report: true, name: "Three" })).toMatchObject({ pass: true, timing: true, reported: true, name: "Three" });
    expect(hold("x", "slow" as never, { max: 1 }).pass).toBe(false);
    expect(hold("x", 1, {}).pass).toBe(false);
  });

  it("fails a missing or unmeasured measure with its reason, and not as 0", () => {
    expect(hold("deadInput", undefined, limits.meter.deadInput).pass).toBe(false);
    expect(hold("deadInput", null, limits.meter.deadInput).pass).toBe(false);
    const blind = hold("deadInput", { unmeasured: "no wheel input" }, limits.meter.deadInput);
    expect(blind.pass).toBe(false);
    expect(String(blind.value)).toMatch(/no wheel input/);
    expect(hold("x", { value: 0 }, { max: 0 }).pass).toBe(true);
  });

  it("names the limit of an unmeasured measure whichever kind it is", () => {
    const blind = { unmeasured: "no probe" };
    expect(hold("x", blind, { equals: 2 }).limit).toBe("= 2");
    expect(hold("x", blind, { max: 2 }).limit).toBe("≤ 2");
    expect(hold("x", blind, { min: 2 }).limit).toBe("≥ 2");
    expect(hold("x", blind, {}).limit).toBe("a limit with no max, min or equals");
    expect(hold("x", "2" as never, { equals: 2 }).value).toBeNull();
    expect(hold("x", Number.NaN, { min: 1 }).pass).toBe(false);
  });

  it("does not hold a not-applicable limit, only reports a report-only one, and leaves out a limit for another leg", () => {
    expect(hold("deadInput", null, { max: 0, notApplicable: "no input in this case" }).pass).toBe(true);
    const checks = judgeCase({ a: 9, b: 0 }, { a: { max: 1, report: true }, b: { max: 0 }, c: { max: 0, legs: ["windows"] } }, "macos");
    expect(checks.map((check) => check.id)).toEqual(["a", "b"]);
    expect(casePasses(checks)).toBe(true);
    expect(judgeCase({}, { c: { max: 0, legs: ["windows"] } }).map((check) => check.id)).toEqual(["c"]);
    expect(casePasses([])).toBe(false);
  });

  it("carries the meter, the cases that hold it and the three component budgets", () => {
    expect(Object.keys(limits.meter)).toEqual(["blankFramesInset", "jumpsStrict", "deadInput", "lateFrames", "inputToMotionP95Ms", "inputToMotionMaxFrames"]);
    for (const names of Object.values(limits.feelCases)) for (const name of names) expect(limits.meter).toHaveProperty(name);
    expect(Object.keys(limits.components)).toEqual(["MessageList", "Composer", "Picture"]);
    const scrolling = judgeCase({ blankFramesInset: 0, jumpsStrict: 0, deadInput: 0, lateFrames: 0, inputToMotionP95Ms: 16.7, inputToMotionMaxFrames: 2 }, limits.meter);
    expect(casePasses(scrolling)).toBe(true);
  });
});
