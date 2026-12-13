import { describe, expect, it } from "vitest";
import { isTailAppend, pastEnd, readTop, writeTop } from "@/registry/ouro/components/ouro/message/message-list-styles";

describe("isTailAppend", () => {
  const base = { windowed: false, keys: ["a", "b"], reach: null };

  it("identifies pure tail appends in both whole and windowed modes and rejects every other change", () => {
    expect(isTailAppend(base, { windowed: false, keys: ["a", "b", "c"], reach: null })).toBe(true);
    expect(isTailAppend({ windowed: true, keys: ["a", "b"], reach: null }, { windowed: true, keys: ["a", "b", "c", "d"], reach: null })).toBe(true);
    expect(isTailAppend(null, { windowed: false, keys: ["a"], reach: null })).toBe(false);
    expect(isTailAppend(base, { windowed: true, keys: ["a", "b", "c"], reach: null })).toBe(false);
    expect(isTailAppend({ ...base, reach: { key: "a" } }, { windowed: false, keys: ["a", "b", "c"], reach: null })).toBe(false);
    expect(isTailAppend(base, { windowed: false, keys: ["a", "b", "c"], reach: { key: "c" } })).toBe(false);
    expect(isTailAppend({ windowed: false, keys: [], reach: null }, { windowed: false, keys: ["a"], reach: null })).toBe(false);
    expect(isTailAppend(base, { windowed: false, keys: ["a", "b"], reach: null })).toBe(false);
    expect(isTailAppend(base, { windowed: false, keys: ["a"], reach: null })).toBe(false);
    expect(isTailAppend(base, { windowed: false, keys: ["x", "a", "b"], reach: null })).toBe(false);
    expect(isTailAppend(base, { windowed: false, keys: ["a", "x", "c"], reach: null })).toBe(false);
  });
});

describe("scroll position seam", () => {
  it("reads and writes the scroller's own scrollTop, and pastEnd is the scroll range", () => {
    const scroller = document.createElement("div");
    scroller.style.cssText = "width: 200px; height: 100px; overflow: auto; position: fixed; top: 0; left: 0; box-sizing: border-box; padding: 0; border: 0";
    const content = document.createElement("div");
    content.style.height = "350px";
    scroller.append(content);
    document.body.append(scroller);
    try {
      expect(pastEnd(scroller)).toBe(250);
      writeTop(scroller, 120);
      expect(scroller.scrollTop).toBe(120);
      expect(readTop(scroller)).toBe(120);
      writeTop(scroller, 9999);
      expect(readTop(scroller)).toBe(pastEnd(scroller));
    } finally {
      scroller.remove();
    }
  });
});
