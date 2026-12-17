import { describe, expect, it } from "vitest";
import { glideTiming, moveFrames, widthFrames } from "@/registry/ouro/lib/ouro/glide-timing";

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

describe("widthFrames", () => {
  it("runs from the old width to the new one, and only when they differ by half a pixel or more", () => {
    expect(widthFrames(33, 44)).toEqual([{ width: "33px" }, { width: "44px" }]);
    expect(widthFrames(44, 33.5)).toEqual([{ width: "44px" }, { width: "33.5px" }]);
    expect(widthFrames(10, 10.5)).toEqual([{ width: "10px" }, { width: "10.5px" }]);
    expect(widthFrames(10, 10.4)).toBeUndefined();
  });
});

describe("moveFrames", () => {
  it("runs from the old place to none, when either axis moved half a pixel or more", () => {
    expect(moveFrames(12, 0)).toEqual([{ translate: "12px 0px" }, { translate: "0 0" }]);
    expect(moveFrames(0, -30)).toEqual([{ translate: "0px -30px" }, { translate: "0 0" }]);
    expect(moveFrames(-0.5, 0.1)).toEqual([{ translate: "-0.5px 0.1px" }, { translate: "0 0" }]);
    expect(moveFrames(0.1, 0.5)).toEqual([{ translate: "0.1px 0.5px" }, { translate: "0 0" }]);
  });

  it("is none for a move under half a pixel on both axes", () => {
    expect(moveFrames(0.4, -0.4)).toBeUndefined();
    expect(moveFrames(0, 0)).toBeUndefined();
  });
});
