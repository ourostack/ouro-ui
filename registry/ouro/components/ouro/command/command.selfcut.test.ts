import { describe, expect, it } from "vitest";
import { shouldSkipSelfCutFit } from "@/registry/ouro/components/ouro/command/command-styles";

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
    expect(shouldSkipSelfCutFit(true, false, cut, "120px", 800, 401)).toBe(false);
  });

  it("fits for a window resize, which no observer reported", () => {
    expect(shouldSkipSelfCutFit(false, false, cut, "120px", 800, 400)).toBe(false);
  });
});
