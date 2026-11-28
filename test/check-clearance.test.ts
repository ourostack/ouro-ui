import { afterEach, describe, expect, it } from "vitest";
import { findLayoutIssues } from "@/registry/ouro/check/layout-check";
import { findOverlaps } from "@/registry/ouro/check/overlap-check";
import { focusState, markStateTargets, rememberState, restoreState, stateChanges, statePoint } from "@/registry/ouro/check/state-check";
import { findThemeIssues } from "@/registry/ouro/check/theme-check";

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

  it("finds a child painting across the focus ring on its surrounding row", () => {
    const page = render(`
      <div id="ring" style="position:relative;width:100px;height:40px;margin-left:20px;outline:2px solid blue;outline-offset:2px">
        <button id="focus">Focus</button>
        <span id="spill" style="position:absolute;left:-6px;top:8px;font:12px monospace">W</span>
      </div>`);
    page.querySelector("button")!.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    expect(clearance()).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/spill.*ring/), detail: expect.stringMatching(/focus ring/) }),
    ]));
  });

  it("finds paint across a focus ring drawn on a sibling overlay", () => {
    const page = render(`
      <style>#control:focus-visible + #ring-overlay { outline:2px solid blue; outline-offset:2px }</style>
      <div style="display:flex;align-items:center">
        <div style="position:relative;width:100px;height:40px">
          <input id="control" style="box-sizing:border-box;width:100%;height:100%;outline:none">
          <span id="ring-overlay" style="position:absolute;inset:0;pointer-events:none"></span>
        </div>
        <span id="neighbor" style="font:12px monospace">Time</span>
      </div>`);
    page.querySelector("input")!.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    expect(clearance()).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/neighbor.*ring-overlay/), detail: expect.stringMatching(/focus ring/) }),
    ]));
  });

  it("finds text clipped by an ancestor while leaving deliberate truncation and scrollable text alone", () => {
    render(`
      <div style="width:32px;overflow:hidden"><span id="cut" style="display:block;width:100px;white-space:nowrap">10:45 am</span></div>
      <p id="ellipsis" style="width:32px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">10:45 am</p>
      <div style="width:32px;overflow:auto"><span id="scroll" style="display:block;width:100px;white-space:nowrap">10:45 am</span></div>`);
    const issues = clearance();
    expect(issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/cut/), detail: expect.stringMatching(/clipped/) }),
    ]));
    expect(issues.filter((issue) => /ellipsis|scroll/.test(issue.element))).toEqual([]);
  });

  it("finds text that is entirely clipped by its container", () => {
    render('<div style="width:32px;height:24px;overflow:hidden"><span id="lost" style="display:block;width:100px;white-space:nowrap;transform:translateX(40px)">10:45 am</span></div>');
    expect(clearance()).toEqual(expect.arrayContaining([
      expect.objectContaining({ element: expect.stringMatching(/lost/), detail: expect.stringMatching(/clipped/) }),
    ]));
  });

  it("measures text ink without counting trailing whitespace as paint", () => {
    document.documentElement.style.setProperty("--spacing", "8px");
    const page = render('<div style="position:relative;height:40px"><span id="first" style="display:inline-block;white-space:pre;font:12px monospace">A     </span><span id="second" style="position:absolute;top:0;font:12px monospace">B</span></div>');
    const first = page.querySelector<HTMLElement>("#first")!;
    const second = page.querySelector<HTMLElement>("#second")!;
    const letter = document.createRange();
    letter.setStart(first.firstChild!, 0);
    letter.setEnd(first.firstChild!, 1);
    second.style.left = `${letter.getBoundingClientRect().right - first.parentElement!.getBoundingClientRect().left + 4}px`;
    expect(clearance().filter((issue) => /first/.test(issue.element) && /second/.test(issue.element))).toEqual([]);
  });

  it.each([
    ["shadow", "box-shadow:0 0 0 4px blue", ""],
    ["pseudo-element", "", '<style>.pseudo-ring:focus-visible::after{content:"";position:absolute;inset:-4px;border:2px solid blue;pointer-events:none}</style>'],
  ])("finds text crossing a focus ring drawn with a %s", (_kind, ring, css) => {
    const page = render(`
      ${css}
      <div style="display:flex;align-items:center">
        <span id="time" style="display:block;width:32px;white-space:nowrap;font:12px/20px monospace">10:45 am</span>
        <button id="bubble" class="pseudo-ring" style="position:relative;width:100px;height:40px;margin-left:4px;outline:none;${ring}">Message</button>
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

  it("restores keyboard focus, modality and a scroller after judging another control", () => {
    const root = document.documentElement;
    const modality = root.getAttribute("data-ouro-modality");
    const page = render(`
      <div id="scroller" style="height:60px;overflow:auto">
        <button id="first">First</button><div style="height:400px"></div><button id="last">Last</button>
      </div>`);
    const scroller = page.querySelector<HTMLElement>("#scroller")!;
    const first = page.querySelector<HTMLElement>("#first")!;
    const last = page.querySelector<HTMLElement>("#last")!;
    root.setAttribute("data-ouro-modality", "pointer");
    first.focus({ preventScroll: true });
    first.setAttribute("data-ouro-pressed-focus", "");
    scroller.setAttribute("data-ouro-pressed-within", "");
    scroller.scrollTop = 10;
    const target = markStateTargets().find(({ element }) => element.includes("#last"))!;
    expect(markStateTargets().find(({ element }) => element.includes("#last"))?.ref).toBe(target.ref);
    try {
      rememberState();
      statePoint(target.ref);
      stateChanges(true);
      expect(focusState(target.ref)).toBe(true);
      expect(document.activeElement).toBe(last);
      expect(scroller.scrollTop).toBeGreaterThan(10);
      expect(stateChanges(false).ring).toBe(true);
      const lastScroll = scroller.scrollTop;
      rememberState();
      first.focus({ preventScroll: true });
      scroller.scrollTop = 0;
      restoreState();
      expect(document.activeElement).toBe(last);
      expect(scroller.scrollTop).toBe(lastScroll);
      restoreState();
      expect(document.activeElement).toBe(first);
      expect(scroller.scrollTop).toBe(10);
      expect(root.getAttribute("data-ouro-modality")).toBe("pointer");
      expect(first.hasAttribute("data-ouro-pressed-focus")).toBe(true);
      expect(scroller.hasAttribute("data-ouro-pressed-within")).toBe(true);
    } finally {
      restoreState();
      if (modality === null) root.removeAttribute("data-ouro-modality");
      else root.setAttribute("data-ouro-modality", modality);
    }
  });

  it("compares an already focused control against its unfocused appearance without losing focus", () => {
    const page = render('<style>#focused:focus-visible{outline:2px solid blue;outline-offset:2px}</style><button id="focused">Action</button>');
    const button = page.querySelector<HTMLButtonElement>("#focused")!;
    const target = markStateTargets().find(({ element }) => element.includes("#focused"))!;
    button.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    findThemeIssues({ focusRef: target.ref, captureFocus: true });
    expect(document.activeElement).toBe(button);
    expect(findThemeIssues({ focusRef: target.ref })).toEqual([]);
    expect(document.activeElement).toBe(button);
  });

  it("does not require a keyboard indicator on a programmatic-only focus target", () => {
    const page = render('<div id="programmatic" tabindex="-1" style="width:80px;height:40px;outline:none">Region</div>');
    const target = markStateTargets().find(({ element }) => element.includes("#programmatic"))!;
    findThemeIssues({ focusRef: target.ref, captureFocus: true });
    page.querySelector<HTMLElement>("#programmatic")!.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
    expect(findThemeIssues({ focusRef: target.ref })).toEqual([]);
  });
});
