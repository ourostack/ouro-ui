import { afterEach, describe, expect, it } from "vitest";
import { findLayoutIssues } from "@/registry/ouro/check/layout-check";
import { findOverlaps } from "@/registry/ouro/check/overlap-check";

let host: HTMLDivElement | undefined;
const spacing = document.documentElement.style.getPropertyValue("--spacing");

function render(html: string): HTMLDivElement {
  host = document.createElement("div");
  host.innerHTML = html;
  document.body.append(host);
  return host;
}

afterEach(() => {
  host?.remove();
  host = undefined;
  if (spacing) document.documentElement.style.setProperty("--spacing", spacing);
  else document.documentElement.style.removeProperty("--spacing");
  (document.activeElement as HTMLElement | null)?.blur();
  window.scrollTo(0, 0);
});

const clearance = () => findOverlaps({ clearance: true, currentOnly: true }).filter((issue) => issue.rule === "clearance");

describe("Ouro check clearance", () => {
  it("finds text that paints beyond its own 32px gutter and into a neighboring surface", () => {
    render(`
      <div style="display:flex;align-items:center">
        <span id="time" style="display:block;width:32px;white-space:nowrap;font:12px/20px monospace">10:45 am</span>
        <div id="bubble" style="width:100px;height:40px;margin-left:4px;background:#ddd"></div>
      </div>`);
    const issues = clearance();
    expect(issues.some((issue) => /time/.test(issue.element) && /outside|overflow|spill/.test(issue.detail))).toBe(true);
    expect(issues.some((issue) => /time/.test(issue.element) && /bubble/.test(issue.element))).toBe(true);
  });

  it("finds text across the focused control's outline, including its offset", () => {
    const page = render(`
      <div style="display:flex;align-items:center">
        <span id="time" style="display:block;width:32px;white-space:nowrap;font:12px/20px monospace">10:45 am</span>
        <button id="bubble" style="width:100px;height:40px;margin-left:4px;outline:2px solid blue;outline-offset:2px">Message</button>
      </div>`);
    page.querySelector("button")!.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    expect(clearance()).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/time/), detail: expect.stringMatching(/focus ring/) }),
    ]));
  });

  it("uses the theme's smallest spacing step for separate surfaces", () => {
    document.documentElement.style.setProperty("--spacing", "8px");
    render('<div style="display:flex;gap:1px"><div id="first" style="width:40px;height:24px;background:#ddd"></div><div id="second" style="width:40px;height:24px;background:#ddd"></div></div>');
    const issues = findLayoutIssues({ clearance: true }).filter((issue) => issue.rule === "clearance");
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/first.*second/), detail: expect.stringMatching(/1px.*4px/) }),
    ]));
  });

  it("leaves a badge on an icon, a backed chip on a picture and an opaque popup over the page alone", () => {
    render(`
      <div style="position:relative;width:24px;height:24px">
        <svg width="24" height="24"><circle cx="12" cy="12" r="10" fill="gray"></circle></svg>
        <span style="position:absolute;top:-5px;right:-5px;background:#b11;color:white;border-radius:20px;padding:1px 4px">3</span>
      </div>
      <div style="position:relative;width:120px;height:80px;margin-top:24px">
        <svg width="120" height="80"><rect width="120" height="80" fill="gray"></rect></svg>
        <span style="position:absolute;left:8px;top:8px;background:white;padding:4px">Label</span>
      </div>
      <section style="position:relative;margin-top:24px;height:80px">
        <p style="margin:0">Words behind a popup</p>
        <div role="dialog" style="position:absolute;top:0;left:0;width:160px;height:60px;background:white">Popup words</div>
      </section>`);
    expect(clearance()).toEqual([]);
  });
});
