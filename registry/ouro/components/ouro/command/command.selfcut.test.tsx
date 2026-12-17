import { describe, expect, it } from "vitest";
import { canSkipOverflowFit, shouldSkipSelfCutFit } from "@/registry/ouro/components/ouro/command/command-styles";

const cut = { cut: "120px", winH: 800, boxWidth: 400 };

describe("shouldSkipSelfCutFit", () => {
  it("skips the size report its own cut caused", () => {
    expect(shouldSkipSelfCutFit(true, false, cut, "120px", 800, 400.2)).toBe(true);
    expect(shouldSkipSelfCutFit(true, false, cut, "120px", 800, undefined)).toBe(true);
  });

  it("fits again when the rows, the window or the width changed", () => {
    expect(shouldSkipSelfCutFit(true, true, cut, "120px", 800, 400)).toBe(false);
    expect(shouldSkipSelfCutFit(true, false, null, "120px", 800, 400)).toBe(false);
    expect(shouldSkipSelfCutFit(true, false, cut, "90px", 800, 400)).toBe(false);
    expect(shouldSkipSelfCutFit(true, false, cut, "120px", 700, 400)).toBe(false);
    expect(shouldSkipSelfCutFit(true, false, cut, "120px", 800, 400.5)).toBe(false);
    expect(shouldSkipSelfCutFit(true, false, cut, "120px", 800, 401)).toBe(false);
  });

  it("fits for a window resize, which no observer reported", () => {
    expect(shouldSkipSelfCutFit(false, false, cut, "120px", 800, 400)).toBe(false);
  });
});

describe("canSkipOverflowFit", () => {
  it("skips the overflow reads for a list that fits strictly inside its box and its max-height", () => {
    expect(canSkipOverflowFit(100, "", 300, 400, false)).toBe(true);
  });

  it("measures when the list is cut, shares its box, or reaches a limit", () => {
    expect(canSkipOverflowFit(100, "90px", 300, 400, false)).toBe(false);
    expect(canSkipOverflowFit(100, "", 300, 400, true)).toBe(false);
    expect(canSkipOverflowFit(100, "", 101, 400, false)).toBe(false);
    expect(canSkipOverflowFit(100, "", 300, 101, false)).toBe(false);
    expect(canSkipOverflowFit(undefined, "", 300, 400, false)).toBe(false);
    expect(canSkipOverflowFit(0, "", 300, 400, false)).toBe(false);
    expect(canSkipOverflowFit(100, "", Number.NaN, 400, false)).toBe(false);
  });
});
