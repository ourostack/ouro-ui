import { describe, expect, it } from "vitest";
import { isTailAppend, pastEnd, plainTextWithoutLayout, readTop, writeTop } from "@/registry/ouro/components/ouro/message/message-list-styles";

describe("plainTextWithoutLayout", () => {
  const box = (html: string) => {
    const el = document.createElement("div");
    el.innerHTML = html;
    return el;
  };

  it("returns trimmed text for simple single-block plain subtrees without reading innerText", () => {
    expect(plainTextWithoutLayout(box("  Hello world  "))).toBe("Hello world");
    expect(plainTextWithoutLayout(box("<span>Hello <strong>world</strong></span><!-- note -->"))).toBe("Hello world");
    expect(plainTextWithoutLayout(box("   <span>   </span><p>Single paragraph</p>"))).toBe("Single paragraph");
    expect(plainTextWithoutLayout(box("<p><span>Nested inline</span></p>"))).toBe("Nested inline");
    expect(plainTextWithoutLayout(box('<span class="my-hidden-box uppercase-ish">Safe</span>'))).toBe("Safe");
    expect(plainTextWithoutLayout(box('<span aria-hidden="false">Visible</span>'))).toBe("Visible");
    expect(plainTextWithoutLayout(box("Lead<h0>Zero</h0><h7>Seven</h7>"))).toBe("LeadZeroSeven");
    expect(plainTextWithoutLayout(box(""))).toBe("");
  });

  it("falls back to null for own innerText, multi-whitespace, complex tags, hidden/styled/transformed nodes, or mixed/multiple blocks", () => {
    const own = box("Plain");
    Object.defineProperty(own, "innerText", { value: "Custom" });
    expect(plainTextWithoutLayout(own)).toBeNull();
    expect(plainTextWithoutLayout(box("Line 1\nLine 2"))).toBeNull();
    expect(plainTextWithoutLayout(box("Line 1\rLine 2"))).toBeNull();
    expect(plainTextWithoutLayout(box("Col 1\tCol 2"))).toBeNull();
    expect(plainTextWithoutLayout(box("Two  spaces"))).toBeNull();
    for (const tag of ["br", "hr", "table", "tr", "td", "th", "li", "ul", "ol", "pre", "blockquote", "script", "style", "template", "select", "textarea", "option", "noscript"]) {
      const host = document.createElement("div");
      host.append("Text", document.createElement(tag));
      expect(plainTextWithoutLayout(host)).toBeNull();
    }
    expect(plainTextWithoutLayout(box("<svg><title>Icon</title></svg>"))).toBeNull();
    expect(plainTextWithoutLayout(box('<span hidden>Secret</span>Visible'))).toBeNull();
    expect(plainTextWithoutLayout(box('<p><span hidden>Secret</span>Visible</p>'))).toBeNull();
    expect(plainTextWithoutLayout(box('<span aria-hidden="true">Icon</span>Text'))).toBeNull();
    expect(plainTextWithoutLayout(box('<span style="display:none">Gone</span>Text'))).toBeNull();
    for (const cls of ["hidden", "sr-only", "invisible", "uppercase", "lowercase", "capitalize"]) {
      expect(plainTextWithoutLayout(box(`<span class="${cls}">Text</span>`))).toBeNull();
      expect(plainTextWithoutLayout(box(`<span class="${cls} bar">Text</span>`))).toBeNull();
      expect(plainTextWithoutLayout(box(`<span class="foo ${cls}">Text</span>`))).toBeNull();
      expect(plainTextWithoutLayout(box(`<span class="foo ${cls} bar">Text</span>`))).toBeNull();
    }
    for (const tag of ["p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "section", "article", "header", "footer", "aside", "main", "nav", "figure", "figcaption"]) {
      const host = document.createElement("div");
      host.append("Lead", document.createElement(tag));
      expect(plainTextWithoutLayout(host)).toBeNull();
    }
    expect(plainTextWithoutLayout(box("<p>First</p><p>Second</p>"))).toBeNull();
    expect(plainTextWithoutLayout(box("<span>Lead</span><p>Block</p>"))).toBeNull();
  });
});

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
