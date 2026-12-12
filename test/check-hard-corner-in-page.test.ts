import { afterEach, describe, expect, it } from "vitest";
import { findHardCornerIssues } from "@/registry/ouro/check/rounded-check";

// Ouro check's hard-corner rule, which runs only where an app declares a rounded corner family, in a real browser: the
// theme's --radius, then each control, popup and raised surface, with the corners that belong to an edge and the opt-outs.
// scripts/check/check-corners.test.mts runs the whole check with and without the declaration.

const state = window as unknown as { __ouroCheckRef?: number };
let host: HTMLDivElement;

afterEach(() => {
  host?.remove();
  document.documentElement.style.removeProperty("--radius");
  delete state.__ouroCheckRef;
});

// Away from the screen's edges, on a grey of its own, so nothing in it sits on the screen's edge or its page's fill.
function render(html: string): HTMLDivElement {
  host = document.createElement("div");
  host.style.cssText = "position:fixed;left:40px;top:40px;width:600px;padding:20px;background:rgb(230,232,236)";
  host.innerHTML = html;
  document.body.append(host);
  return host;
}

const found = () => findHardCornerIssues().map(({ rule, element, detail }) => [rule, element, detail]);
const fix = ": round it on the theme's radius steps (rounded-ouro-*)";
const fill = "background:white;border:0;padding:0;margin:0;display:block";

describe("findHardCornerIssues: the theme", () => {
  it("names a --radius whose md step draws under 6px, and passes Ouro's own and a page with no --radius", () => {
    render("");
    expect(found()).toEqual([]);
    document.documentElement.style.setProperty("--radius", "6px");
    expect(found()).toEqual([["hard-corner", ":root --radius", "6px, so the md step Ouro's fields and listboxes round with draws 4.8px, under 6px: give the theme a --radius of 7.5px or more"]]);
    document.documentElement.style.setProperty("--radius", "7.5px");
    expect(found()).toEqual([]);
    document.documentElement.style.removeProperty("--radius");
    // With no theme at all there is no --radius to judge, and a fill sits on the canvas's white.
    const sheets = [...document.styleSheets];
    for (const sheet of sheets) sheet.disabled = true;
    const button = document.createElement("button");
    button.style.cssText = `${fill};position:fixed;left:40px;top:40px;background:rgb(40,40,40);width:120px;height:32px;border-radius:2px`;
    button.textContent = "Save";
    host.append(button);
    host.style.cssText = "";
    try {
      expect(getComputedStyle(document.documentElement).getPropertyValue("--radius")).toBe("");
      expect(found()).toEqual([["hard-corner", 'button "Save"', `its corners 2px on a 120×32 control, under the 6px a rounded theme draws${fix}`]]);
    } finally {
      for (const sheet of sheets) sheet.disabled = false;
    }
  });
});

describe("findHardCornerIssues: surfaces", () => {
  it("finds a popup, a control and a raised surface drawn with hard corners, once for each kind", () => {
    render(`
      <div role="menu" aria-label="Models" style="${fill};width:200px;height:120px;border-radius:4px"></div>
      <button id="save" style="${fill};width:120px;height:32px;margin-top:12px;border-radius:2px">Save</button>
      <button style="${fill};width:120px;height:32px;margin-top:12px;border-radius:2px">Cancel</button>
      <div class="card" style="margin-top:12px;width:200px;height:80px;border-radius:0;box-shadow:0 4px 8px rgb(0 0 0 / 0.2)"></div>`);
    expect(found()).toEqual([
      ["hard-corner", 'div[role=menu] "Models"', `its corners 4px on a 200×120 popup, under the 6px a rounded theme draws${fix}`],
      ["hard-corner", 'button#save "Save"', `its corners 2px on a 120×32 control, under the 6px a rounded theme draws, and 1 more like it${fix}`],
      ["hard-corner", "div.card", `its corners 0px on a 200×80 raised surface, under the 6px a rounded theme draws${fix}`],
    ]);
    // Each finding marks its element, again on a second run.
    findHardCornerIssues();
    expect(host.querySelector("#save")!.getAttribute("data-ouro-check-ref")).toMatch(/^h\d+ h\d+$/);
  });

  it("judges a border, an inset ring and a gradient as edges, and leaves a control that draws none, a ring-only box and what isn't drawn", () => {
    render(`
      <input aria-label="Search" style="display:block;width:200px;height:32px;border:1px solid rgb(120,120,120);background:transparent;border-radius:3px">
      <button style="display:block;margin-top:12px;width:120px;height:32px;border:0;background:transparent;box-shadow:inset 0 0 0 1px rgb(120,120,120);border-radius:2px">Ring</button>
      <button style="display:block;margin-top:12px;width:120px;height:32px;border:0;background:linear-gradient(white,rgb(200,200,200));border-radius:1px">Gradient</button>
      <button style="display:block;margin-top:12px;width:120px;height:32px;border:0;background:transparent;border-radius:0">Ghost</button>
      <button style="display:block;margin-top:12px;width:120px;height:32px;border:0;background:rgb(230,232,236);border-radius:0">Same as behind</button>
      <div style="margin-top:12px;width:200px;height:40px;box-shadow:0 0 0 1px rgb(120,120,120)"></div>
      <input type="checkbox" aria-label="Check" style="width:20px;height:20px;border-radius:0">
      <button style="${fill};width:120px;height:32px;opacity:0">Faded</button>
      <button hidden style="${fill};width:120px;height:32px">Hidden</button>
      <svg width="40" height="40" role="button" aria-label="Drawn"><rect width="40" height="40" fill="white"></rect></svg>`);
    expect(found().map(([, element]) => element)).toEqual(['input "Search"', 'button "Ring"', 'button "Gradient"']);
  });

  it("passes a small chip with a small radius, a percentage, and Ouro's rounded corners", () => {
    render(`
      <button style="${fill};width:60px;height:16px;border-radius:4px">Chip</button>
      <button style="${fill};margin-top:12px;width:120px;height:32px;border-radius:50%">Oval</button>
      <div role="dialog" aria-label="Rounded" style="${fill};margin-top:12px;width:200px;height:120px;border-radius:15px"></div>
      <button style="${fill};margin-top:12px;width:120px;height:16px;border-radius:2px">Small but hard</button>`);
    expect(found().map(([, element, detail]) => [element, detail])).toEqual([['button "Small but hard"', `its corners 2px on a 120×16 control, under the 4px a rounded theme draws${fix}`]]);
  });
});

describe("findHardCornerIssues: corners that belong to an edge", () => {
  it("leaves the inner corners of joined groups side by side and stacked, and a band along a clipped popup's edge, and finds a band's corners a popup doesn't clip", () => {
    const popup = (clip: boolean) =>
      `<div role="dialog" aria-label="${clip ? "Clipped" : "Unclipped"}" style="${fill};position:relative;margin-top:12px;width:200px;height:120px;border-radius:12px${clip ? ";overflow:hidden" : ""}">` +
      `<button style="${fill};position:absolute;left:0;right:0;bottom:0;height:32px;background:rgb(60,60,60);border-radius:0">${clip ? "Inside" : "Outside"}</button></div>`;
    render(`
      <div style="display:flex">
        <button style="${fill};width:80px;height:32px;border-radius:8px 0 0 8px">One</button>
        <button style="${fill};width:80px;height:32px;border-radius:0;border-left:1px solid rgb(120,120,120)">Two</button>
        <button style="${fill};width:80px;height:32px;border-radius:0 8px 8px 0;border-left:1px solid rgb(120,120,120)">Three</button>
      </div>
      <div style="margin-top:12px;width:120px">
        <button style="${fill};width:120px;height:32px;border-radius:8px 8px 0 0">Up</button>
        <button style="${fill};width:120px;height:32px;border-radius:0 0 8px 8px;border-top:1px solid rgb(120,120,120)">Down</button>
      </div>
      ${popup(true)}${popup(false)}`);
    expect(found().map(([, element, detail]) => [element, detail])).toEqual([
      ['button "Outside"', `bottom right, bottom left 0px on a 200×32 control, under the 6px a rounded theme draws${fix}`],
    ]);
  });

  it("leaves a bar that runs along the screen's edges and into its corners", () => {
    render("");
    const bar = document.createElement("div");
    bar.style.cssText = "position:fixed;left:0;right:0;top:0;height:48px;background:white;box-shadow:0 2px 4px rgb(0 0 0 / 0.2)";
    host.append(bar);
    expect(found()).toEqual([]);
  });

  it("leaves an element allowed with a reason, and judges one allowed without", () => {
    render(`
      <div data-ouro-allow="hard-corner" data-ouro-allow-why="a terminal's square look"><button style="${fill};width:120px;height:32px;border-radius:0">Terminal</button></div>
      <div data-ouro-allow="all" data-ouro-allow-why="  "><button style="${fill};margin-top:12px;width:120px;height:32px;border-radius:0">No reason</button></div>`);
    expect(found().map(([, element]) => element)).toEqual(['button "No reason"']);
  });
});
