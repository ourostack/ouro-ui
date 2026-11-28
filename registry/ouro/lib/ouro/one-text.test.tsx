import { describe, expect, it } from "vitest";
import { oneText } from "@/registry/ouro/lib/ouro/one-text";

describe("oneText", () => {
  it("joins the words and numbers of a label into one string", () => {
    expect(oneText(["Back to ", "x", 2])).toBe("Back to x2");
    expect(oneText(["a", "b"])).toBe("ab");
  });

  it("hands back the very same array when a child is an element or null", () => {
    const withElement = ["a", <b key="b">!</b>, "c"];
    expect(oneText(withElement)).toBe(withElement);
    const withNull = ["a", null, "c"];
    expect(oneText(withNull)).toBe(withNull);
    const withFalse = ["Notes", false];
    expect(oneText(withFalse)).toBe(withFalse);
    const withUndefined = ["Notes", undefined];
    expect(oneText(withUndefined)).toBe(withUndefined);
  });

  it("hands back a single string or element as it is", () => {
    const element = <i>x</i>;
    expect(oneText("one")).toBe("one");
    expect(oneText(element)).toBe(element);
  });
});
