import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { findClearanceIssues } from "@/registry/ouro/check/clearance-check";

// Ouro check's clearance rule in a real browser: the pages that fail it, and the near ones that pass.
// scripts/check/check.test.mts runs the whole check on its fixture pages, where the words show only on hover.

let host: HTMLDivElement;

afterEach(() => {
  host?.remove();
  delete (window as unknown as { __ouroCheckRef?: number }).__ouroCheckRef;
});

function render(html: string): HTMLDivElement {
  host?.remove();
  host = document.createElement("div");
  host.style.cssText = "position:relative;width:360px;padding:40px;font:16px/24px monospace;background:#fff;color:#111";
  host.innerHTML = html;
  document.body.append(host);
  return host;
}

async function pixelAt(element: HTMLElement, x: number, y: number): Promise<number[]> {
  const image = new Image();
  image.src = `data:image/png;base64,${await page.screenshot({ save: false, element, animations: "disabled", caret: "hide" })}`;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  context.drawImage(image, 0, 0);
  const bounds = element.getBoundingClientRect();
  const scaleX = image.naturalWidth / bounds.width;
  const scaleY = image.naturalHeight / bounds.height;
  const pixel = context.getImageData(Math.floor((x - bounds.left) * scaleX), Math.floor((y - bounds.top) * scaleY), 1, 1).data;
  return [...pixel];
}

const said = (state?: string) => findClearanceIssues(state ? { state } : undefined).map(({ element, detail }) => [element, detail.replace(/\d+px/, "Npx")]);
const bubble = (words: string, style = "") => `<p id="bubble" style="margin:0;padding:12px;background:#ddd;${style}">${words}</p>`;
const row = (time: string, after: string) => `<div style="display:flex;align-items:center"><div style="flex:none;width:32px;white-space:nowrap">${time}</div>${after}</div>`;

describe("findClearanceIssues: clearance", () => {
  it("finds a time that runs out of its narrow gutter onto the bubble beside it, once, naming both and the state", () => {
    render(row(`<span id="time">10:42 today</span>`, bubble("Ready")));
    const issues = findClearanceIssues({ state: "with the pointer over the row" });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ rule: "clearance", element: 'span#time "10:42 today"' });
    expect(issues[0]!.detail).toMatch(/^with the pointer over the row, its words run \d+px over the edge of p#bubble "Ready"$/);
    for (const id of ["time", "bubble"]) expect(document.getElementById(id)!.getAttribute("data-ouro-check-ref")).toBe(issues[0]!.ref);
  });

  it("finds words that leave their own box for another surface, across or down, whether a fill, a frame or a picture draws it", () => {
    render(`<div style="display:flex"><button id="own" style="flex:none;width:60px;padding:0;border:0;white-space:nowrap;font:inherit;text-align:left;background:#bbb">Save the draft</button><div id="frame" style="flex:none;width:200px;height:48px;border:1px solid #333"></div></div>`);
    expect(said()).toEqual([['button#own "Save the draft"', "its words run Npx over the edge of div#frame"]]);
    render(`<p id="above" style="margin:0 0 -12px">A line that sits too low</p><canvas id="art" width="200" height="60" style="display:block"></canvas>`);
    expect(said()).toEqual([['p#above "A line that sits too low"', "its words run Npx over the edge of canvas#art"]]);
    render(row("10:42 today", `<div id="wash" style="width:100px;height:40px;background:linear-gradient(#ddd,#ccc)"></div>`));
    expect(said()).toEqual([['div "10:42 today"', "its words run Npx over the edge of div#wash"]]);
  });

  it("finds words over a fill on a page that paints nothing behind it, and shortens long words", () => {
    render(row("10:42 today, and edited at a quarter past eleven", bubble("Ready")));
    const painted = [host, document.body, document.documentElement];
    const before = painted.map((el) => el.style.background);
    for (const el of painted) el.style.background = "transparent";
    try {
      expect(said()).toEqual([['div "10:42 today, and edited at a quarter pas…"', 'its words run Npx over the edge of p#bubble "Ready"']]);
    } finally {
      painted.forEach((el, i) => { el.style.background = before[i]!; });
    }
  });

  it("finds words across the ring of the element with keyboard focus, and nothing once it lets go", () => {
    render(`<div id="message" tabindex="0" style="width:120px;outline:2px solid #2459d6;outline-offset:2px;white-space:nowrap"><span id="late">Sent at 10:42 today</span></div>`);
    expect(said()).toEqual([]);
    const message = document.getElementById("message")!;
    message.focus({ focusVisible: true } as FocusOptions);
    expect(said("with keyboard focus in it")).toEqual([['span#late "Sent at 10:42 today"', 'with keyboard focus in it, its words cross the focus ring of div#message "Sent at 10:42 today"']]);
    message.style.outlineColor = "transparent";
    expect(said()).toEqual([]);
    message.style.outline = "2px solid #2459d6";
    message.style.width = "300px";
    expect(said()).toEqual([]);
    message.blur();
    expect(said()).toEqual([]);
  });

  it("finds words across the ring a linked card draws around the link that has focus", () => {
    render(`<div id="card" style="width:120px;outline:2px solid #2459d6;outline-offset:2px;white-space:nowrap"><a id="link" href="#open" style="outline:none">Open</a> <span id="late">Sent at 10:42 today</span></div>`);
    document.getElementById("link")!.focus({ focusVisible: true } as FocusOptions);
    expect(said()).toEqual([['span#late "Sent at 10:42 today"', 'its words cross the focus ring of div#card "Open Sent at 10:42 today"']]);
  });

  it("leaves page paint below a solid focus surface alone and still finds paint in front of it", async () => {
    render(`<div id="page" style="position:absolute;inset:0;background:#e22"></div><div role="alertdialog" aria-modal="true" style="position:relative;z-index:1;padding:20px;background:#fff"><button id="focused" style="width:120px;height:40px;outline:2px solid #2459d6;outline-offset:2px">Cancel</button></div>`);
    const focused = document.getElementById("focused")!;
    focused.focus({ focusVisible: true } as FocusOptions);
    const ring = focused.getBoundingClientRect();
    const x = ring.right + 2.5;
    const y = ring.top + ring.height / 2;
    expect(await pixelAt(host, x, y)).toEqual([36, 89, 214, 255]);
    expect(findClearanceIssues()).toEqual([]);
    document.getElementById("page")!.style.zIndex = "2";
    expect(await pixelAt(host, x, y)).toEqual([238, 34, 34, 255]);
    expect(said()).toEqual([["div#page", 'its painted box crosses the focus ring of button#focused "Cancel"']]);
  });

  it.each([
    ["a filled box", "left:116px;background:#e22"],
    ["a border strip", "left:119px;border-left:4px solid #e22"],
  ])("finds %s across the ring of the element with keyboard focus", async (_, paintStyle) => {
    render(`<div style="position:relative;width:240px;height:80px"><div id="focused" tabindex="0" style="position:absolute;left:0;top:0;width:120px;height:40px;outline:2px solid #2459d6;outline-offset:2px"></div><div id="paint" style="position:absolute;${paintStyle};top:8px;width:20px;height:24px"></div></div>`);
    const focused = document.getElementById("focused")!;
    focused.focus({ focusVisible: true } as FocusOptions);
    const issues = findClearanceIssues({ state: "with keyboard focus in it" });
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ rule: "clearance", element: "div#paint" });
    expect(issues[0]!.detail).toMatch(/^with keyboard focus in it, its painted box crosses the focus ring of div#focused$/);
    for (const id of ["paint", "focused"]) expect(document.getElementById(id)!.getAttribute("data-ouro-check-ref")).toBe(issues[0]!.ref);
    const ring = focused.getBoundingClientRect();
    const style = getComputedStyle(focused);
    const x = ring.right + parseFloat(style.outlineOffset) + 0.5;
    expect(await pixelAt(host, x, ring.top + ring.height / 2)).toEqual([238, 34, 34, 255]);
    const paint = document.getElementById("paint")!;
    paint.style.left = "128px";
    expect(findClearanceIssues()).toEqual([]);
    paint.style.left = "116px";
    document.getElementById("focused")!.blur();
    expect(findClearanceIssues()).toEqual([]);
  });

  it("finds a picture across the ring of the element with keyboard focus", () => {
    render(`<div style="position:relative;width:240px;height:80px"><div id="focused" tabindex="0" style="position:absolute;left:0;top:0;width:120px;height:40px;outline:2px solid #2459d6;outline-offset:2px"></div><canvas id="paint" width="20" height="24" style="position:absolute;left:116px;top:8px"></canvas></div>`);
    const canvas = document.getElementById("paint") as HTMLCanvasElement;
    const context = canvas.getContext("2d")!;
    context.fillStyle = "#e22";
    context.fillRect(0, 0, 20, 24);
    document.getElementById("focused")!.focus({ focusVisible: true } as FocusOptions);
    expect(said()).toEqual([["canvas#paint", "its painted box crosses the focus ring of div#focused"]]);
    canvas.style.left = "128px";
    expect(said()).toEqual([]);
  });

  it("passes a bordered box whose border does not cross the focus ring", async () => {
    render(`<div style="position:relative;width:240px;height:80px"><div id="focused" tabindex="0" style="position:absolute;left:0;top:0;width:120px;height:40px;outline:2px solid #2459d6;outline-offset:2px"></div><div style="position:absolute;left:116px;top:8px;width:20px;height:24px;border-left:2px solid #e22;border-right:2px solid #e22"></div></div>`);
    const focused = document.getElementById("focused")!;
    focused.focus({ focusVisible: true } as FocusOptions);
    const ring = focused.getBoundingClientRect();
    const style = getComputedStyle(focused);
    const x = ring.right + parseFloat(style.outlineOffset) + 0.5;
    expect(await pixelAt(host, x, ring.top + ring.height / 2)).toEqual([36, 89, 214, 255]);
    expect(findClearanceIssues()).toEqual([]);
  });

  it("passes the words after a link that wraps, whose ring goes round each line's piece", () => {
    render(`<p style="margin:0;width:200px">Read the <a id="link" href="#guide" style="outline:2px solid #2459d6;outline-offset:2px">guide to proofing bread</a> before you start.</p>`);
    const link = document.getElementById("link")!;
    link.focus({ focusVisible: true } as FocusOptions);
    expect(link.getClientRects().length).toBeGreaterThan(1);
    expect(said()).toEqual([]);
  });

  it("finds an own painted surface that crosses a focus ring even when its words fit on it", async () => {
    render(`<div id="message" tabindex="0" style="position:relative;width:120px;height:40px;outline:2px solid #2459d6;outline-offset:2px"><span style="position:absolute;left:90px;top:0;padding:4px;white-space:nowrap;background:#222;color:#fff">10:42 today</span></div>`);
    const message = document.getElementById("message")!;
    message.focus({ focusVisible: true } as FocusOptions);
    const ring = message.getBoundingClientRect();
    const style = getComputedStyle(message);
    const x = ring.right + parseFloat(style.outlineOffset) + 0.5;
    const paint = message.querySelector("span")!;
    const y = paint.getBoundingClientRect().top + 2;
    const text = document.createRange();
    text.selectNodeContents(paint);
    expect(y).toBeLessThan(text.getBoundingClientRect().top);
    expect(await pixelAt(host, x, y)).toEqual([34, 34, 34, 255]);
    expect(said()).toEqual([['span "10:42 today"', 'its painted box crosses the focus ring of div#message "10:42 today"']]);
  });

  it("passes paint under a matching focus overlay, but finds paint above it", async () => {
    render(`<style>.ring-overlay::after { content:""; position:absolute; inset:0; z-index:20; outline:inherit; outline-offset:inherit; pointer-events:none }</style><div id="focused" class="ring-overlay" tabindex="0" style="position:relative;width:120px;height:40px;outline:2px solid #2459d6;outline-offset:2px"><div id="paint" style="position:absolute;left:116px;top:8px;width:20px;height:24px;background:#e22"></div></div>`);
    const focused = document.getElementById("focused")!;
    const paint = document.getElementById("paint")!;
    focused.focus({ focusVisible: true } as FocusOptions);
    const ring = focused.getBoundingClientRect();
    const x = ring.right + parseFloat(getComputedStyle(focused).outlineOffset) + 0.5;
    const y = ring.top + ring.height / 2;
    expect(await pixelAt(host, x, y)).toEqual([36, 89, 214, 255]);
    expect(findClearanceIssues()).toEqual([]);
    paint.style.zIndex = "30";
    expect(await pixelAt(host, x, y)).toEqual([238, 34, 34, 255]);
    expect(findClearanceIssues()).toHaveLength(1);
    paint.style.zIndex = "0";
    const rule = (host.querySelector("style")!.sheet!.cssRules[0] as CSSStyleRule).style;
    rule.opacity = "0";
    expect(findClearanceIssues()).toHaveLength(1);
    rule.opacity = "1";
    rule.top = "3px";
    expect(findClearanceIssues()).toHaveLength(1);
    rule.top = "0";
    rule.zIndex = "-1";
    expect(findClearanceIssues()).toHaveLength(1);
    rule.zIndex = "20";
    focused.style.outlineStyle = "dashed";
    expect(findClearanceIssues()).toHaveLength(1);
    focused.style.outlineStyle = "solid";
    focused.style.outlineColor = "rgba(36, 89, 214, 0.5)";
    expect(findClearanceIssues()).toHaveLength(1);
    focused.style.outlineColor = "#2459d6";
    focused.style.border = "4px solid transparent";
    expect(findClearanceIssues()).toHaveLength(1);
    rule.inset = "-4px";
    const bordered = focused.getBoundingClientRect();
    expect(await pixelAt(host, bordered.right + 2.5, bordered.top + bordered.height / 2)).toEqual([36, 89, 214, 255]);
    expect(findClearanceIssues()).toEqual([]);
  });

  it("finds paint when a bordered focus overlay is offset from the real ring", async () => {
    render(`<style>.ring-overlay::after { content:""; position:absolute; inset:0; z-index:20; outline:inherit; outline-offset:inherit; pointer-events:none }</style><div id="focused" class="ring-overlay" tabindex="0" style="position:relative;overflow:hidden;width:120px;height:60px;border:4px solid transparent;outline:2px solid #2459d6;outline-offset:-6px;background:#fff"><div style="position:absolute;left:0;top:0;width:120px;height:2px;background:#e22"></div></div>`);
    const focused = document.getElementById("focused")!;
    focused.focus({ focusVisible: true } as FocusOptions);
    const ring = focused.getBoundingClientRect();
    expect(await pixelAt(host, ring.left + 30, ring.top + 5)).toEqual([238, 34, 34, 255]);
    expect(findClearanceIssues()).toHaveLength(1);
  });

  it.each([
    ["words that fit their gutter", row("9:4", bubble("Ready"))],
    ["a caption wholly on a picture", `<div style="position:relative;width:240px"><canvas width="240" height="80" style="display:block"></canvas><span style="position:absolute;left:12px;top:12px">Bread</span></div>`],
    ["a badge on a surface of its own", `<div style="position:relative">${bubble("Inbox", "width:100px")}<span style="position:absolute;left:90px;top:10px;padding:4px;background:#222;color:#fff">12 new</span></div>`],
    ["a field's label whose fill hides the border under it", `<div style="position:relative;width:240px;height:48px"><div style="box-sizing:border-box;height:48px;border:1px solid #333"></div><label style="position:absolute;top:-12px;left:12px;background:#fff">Email</label></div>`],
    ["words in a closed disclosure", `<details><summary>More</summary><p style="margin:0">One line<br>Two lines<br>Three lines</p></details><div style="height:60px;background:#ddd"></div>`],
    ["words their gutter clips", row(`<div style="overflow:hidden">10:42 today</div>`, bubble("Ready"))],
    ["a popover that floats over the words", `<p style="margin:0">A long line of words on the page</p><div style="position:absolute;left:100px;top:30px;width:120px;height:60px;border:1px solid #333;background:#eee"></div>`],
    ["a surface that scrolling put there", `<div style="position:relative;height:60px"><div style="height:60px;overflow:auto"><div style="width:80px;height:200px;background:#ddd"></div></div><span style="position:absolute;left:60px;top:10px">Jump to latest</span></div>`],
    ["words pinned over the page", `<span style="position:sticky;top:0;display:block;width:32px;white-space:nowrap;float:left">10:42 today</span>${bubble("Ready", "margin-left:32px")}`],
    ["a box filled as what is behind it is", row("10:42 today", `<div style="width:100px;height:40px;background:#fff"></div>`)],
    ["words the page hides", row(`<span style="opacity:0">10:42 today</span><span hidden>10:43 today</span><span style="visibility:hidden">10:44 today</span>`, bubble("Ready"))],
    ["words on their way", row(`<span id="moving" style="display:inline-block">10:42 today</span>`, bubble("Ready"))],
    ["words allowed with a reason", `<div data-ouro-allow="clearance" data-ouro-allow-why="A stamp drawn across the card on purpose">${row("10:42 today", bubble("Ready"))}</div>`],
  ])("passes %s", (_, html) => {
    render(html);
    document.getElementById("moving")?.animate([{ transform: "none" }, { transform: "translateX(4px)" }], 60_000);
    expect(said()).toEqual([]);
  });

  it("still finds words whose allowance gives no reason", () => {
    render(`<div data-ouro-allow="clearance">${row("10:42 today", bubble("Ready"))}</div>`);
    expect(said()).toHaveLength(1);
  });
});
