import { describe, expect, it } from "vitest";
import { glideTiming } from "@/registry/ouro/lib/ouro/glide-timing";

function read(duration: string, easing: string) {
  const tokens: Record<string, string> = { "--ouro-duration-base": duration, "--ouro-ease-out": easing };
  return glideTiming({ getPropertyValue: (name: string) => tokens[name] ?? "" } as CSSStyleDeclaration);
}

describe("glideTiming", () => {
  it("reads a length in milliseconds or seconds, with the easing token", () => {
    expect(read(" 250ms ", " linear ")).toEqual({ duration: 250, easing: "linear" });
    expect(read("1.5s", "cubic-bezier(0.2, 0, 0, 1)")).toEqual({ duration: 1500, easing: "cubic-bezier(0.2, 0, 0, 1)" });
  });

  it("reads 0 for a length that is zero, negative, unitless or not a time", () => {
    for (const bad of ["0ms", "0s", "-5ms", "-1s", "300", "soon", ""]) expect(read(bad, "linear").duration, bad).toBe(0);
  });

  it("falls back to ease-out when the easing token is blank", () => {
    expect(read("100ms", "").easing).toBe("ease-out");
  });
});
