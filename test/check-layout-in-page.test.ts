import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { findLayoutIssues } from "@/registry/ouro/check/layout-check";

// Ouro check's layout rules, off-screen, edge-gutter, duplicate-control, stray-scrollbar and near-miss, in a real browser: for each a page that
// fails it and the near misses that pass, and the opt-outs. scripts/check/check.test.mts runs the whole check on their
// fixture pages.

const state = window as unknown as { __ouroCheckRef?: number };
let host: HTMLDivElement;

afterEach(() => {
  host?.remove();
  delete state.__ouroCheckRef;
  window.scrollTo(0, 0);
});

function render(html: string): HTMLDivElement {
  host = document.createElement("div");
  host.innerHTML = html;
  document.body.append(host);
  return host;
}

const of = (rule: string, options?: Parameters<typeof findLayoutIssues>[0]) => findLayoutIssues(options).filter((issue) => issue.rule === rule);

describe("findLayoutIssues: off-screen", () => {
  it("finds a control or text the screen cuts off at either edge, once for a nest, named by its words", () => {
    render(`
      <button id="save" style="position:fixed;top:0;right:-60px;width:140px">Save the draft</button>
      <p style="position:fixed;top:40px;left:-30px;width:200px;margin:0">Words cut at the left</p>
      <a href="#x" style="position:fixed;top:80px;right:-40px;width:120px;display:block"><span>A link with words in it</span></a>`);
    const issues = of("off-screen");
    expect(issues.map(({ element, detail }) => [element, detail.replace(/\d+px screen/, "screen")])).toEqual([
      ['button#save "Save the draft"', "60px past the right edge of a screen, where nothing scrolls to it"],
      ['a "A link with words in it"', "40px past the right edge of a screen, where nothing scrolls to it"],
      ['p "Words cut at the left"', "30px past the left edge of a screen, where nothing scrolls to it"],
    ]);
    expect(host.querySelector("#save")!.getAttribute("data-ouro-check-ref")).toBe(issues[0]!.ref);
    host.innerHTML = `<button class="a b c d" style="position:fixed;top:0;right:-60px;width:140px">A button whose words run on well past forty letters</button><button data-ouro-allow="off-screen" style="position:fixed;top:40px;right:-60px;width:140px">Allowed without a reason</button>`;
    expect(of("off-screen").map((issue) => issue.element)).toEqual(['button.a.b.c "A button whose words run on well past fo…"', 'button "Allowed without a reason"']);
  });

  it("passes what fits, a row that scrolls, a box wholly off the screen, hidden text, a clipped ellipsis, and allowed elements", () => {
    render(`
      <button style="position:fixed;top:0;right:0">Fits</button>
      <button style="position:fixed;top:0;right:-2px">Two pixels over</button>
      <div style="overflow-x:auto;width:200px;white-space:nowrap"><span style="display:inline-block;width:2000px">A row that scrolls sideways</span></div>
      <nav style="position:fixed;top:0;left:-400px;width:300px"><a href="#d">A closed drawer</a></nav>
      <span style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)">Visually hidden</span>
      <span style="position:fixed;top:0;right:-40px;width:120px;clip-path:inset(50%)">Hidden by a clip path</span>
      <p style="width:200px;overflow:hidden;white-space:nowrap"><span style="display:inline-block;width:3000px">Clipped inside the screen by its box</span></p>
      <button hidden style="position:fixed;right:-60px">Hidden</button>
      <button style="position:fixed;right:-60px;opacity:0">Faded out</button>
      <button aria-hidden="true" tabindex="-1" style="position:fixed;right:-60px">Hidden from the tree</button>
      <button data-ouro-allow="off-screen" data-ouro-allow-why="a peek of the next card" style="position:fixed;top:0;right:-60px;width:140px">Peeking</button>
      <svg style="position:fixed;right:-60px" width="100" height="20"><text y="10">svg text</text></svg>`);
    expect(of("off-screen")).toEqual([]);
    expect(of("off-screen", { cutPx: 1 }).map((issue) => issue.element)).toEqual(['button "Two pixels over"']);
  });

  it("passes a page that scrolls sideways to it, which sideways-scroll judges", () => {
    render(`<div style="position:absolute;left:0;top:0;width:${innerWidth + 200}px"><button style="margin-left:${innerWidth - 40}px;width:120px">Reached by scrolling</button></div>`);
    expect(of("off-screen")).toEqual([]);
  });
});

describe("findLayoutIssues: edge-gutter", () => {
  const size = { width: window.innerWidth, height: window.innerHeight };
  beforeEach(async () => {
    await page.viewport(390, 844);
    document.body.style.margin = "0";
  });
  afterEach(async () => {
    document.body.style.margin = "";
    await page.viewport(size.width, size.height);
  });
  const found = (options?: Parameters<typeof findLayoutIssues>[0]) => of("edge-gutter", options).map(({ element, detail }) => [element, detail]);

  it("finds poopalz.org/45 as it shipped: one finding for the page, naming the box whose side padding is gone", () => {
    render(`
      <header style="padding:0 20px"><p>The header keeps its margins</p></header>
      <main><div class="wrap page" style="padding:20px 0"><div><h1 style="margin:0">The 45 Club</h1><p>Words</p><p style="text-align:right;margin:0">To the right</p></div></div></main>`);
    expect(found()).toEqual([
      ['div.wrap.page "The 45 Club Words To the right"', 'h1 "The 45 Club", and 2 more in it: 0px from the left edge and 0px from the right edge of a 390px screen, under the 16px margin'],
    ]);
    expect(host.querySelector(".wrap")!.getAttribute("data-ouro-check-ref")).toMatch(/^l\d+$/);
  });

  it("finds words close to the right side alone", () => {
    render('<p style="margin:0;padding-left:40px;text-align:right">Only the right</p>');
    expect(found()).toEqual([['p "Only the right"', 'p "Only the right": 0px from the right edge of a 390px screen, under the 16px margin']]);
  });

  it("finds one line, a filled button, a field and an icon too close to a side, and allows only with a reason", () => {
    render(`
      <p style="margin:0 0 0 15px">Fifteen</p>
      <aside><button style="margin-left:4px;border:0;border-radius:8px;background:#234;color:#fff;padding:8px 24px">Save</button></aside>
      <footer><input aria-label="Email" style="width:200px;border-radius:0;margin:0"></footer>
      <nav><a href="#x" aria-label="Menu" style="display:block;width:44px;height:44px"><svg width="24" height="24" style="margin-left:2px"></svg></a></nav>
      <section data-ouro-allow="edge-gutter"><p style="margin:0">No reason</p></section>
      <section data-ouro-allow="edge-gutter" data-ouro-allow-why="a ticker that runs off the screen"><p style="margin:0">A reason</p></section>`);
    expect(found().sort()).toEqual([
      ['input "Email"', 'input "Email": 0px from the left edge of a 390px screen, under the 8px margin'],
      ['a "Menu"', 'a "Menu": 2px from the left edge of a 390px screen, under the 8px margin'],
      ['button "Save"', 'button "Save": 4px from the left edge of a 390px screen, under the 8px margin'],
      ['div "Fifteen Save No reason A reason"', 'p "Fifteen", and 1 more in it: 0px from the left edge of a 390px screen, under the 16px margin'],
    ].sort());
  });

  it("asks for more where the safe area is wider than the margin", () => {
    render(`<p style="margin:0 0 0 20px">Beside a notch</p>`);
    expect(found()).toEqual([]);
    expect(found({ textGutter: 47 })[0]![1]).toBe('p "Beside a notch": 20px from the left edge of a 390px screen, under the 47px margin');
  });

  it("passes a margin, a bar's cells, a full-width control, a row that scrolls off, cut, hanging and hidden lines, and a laptop", async () => {
    render(`
      <main style="padding:0 16px"><p>Words with a margin</p></main>
      <nav style="display:flex"><a href="#1" style="flex:1;background:#ddd;padding:12px 16px">One</a><a href="#2" style="flex:1;background:#eee;padding:12px 16px">Two</a></nav>
      <button style="display:block;width:100%;border-radius:8px;margin:0">Full width</button>
      <div style="overflow-x:auto;white-space:nowrap;padding-left:16px"><span style="display:inline-block;width:374px;text-align:right">Off to the right</span><span style="display:inline-block;width:400px">More</span></div>
      <main style="padding:0 16px"><p style="overflow:hidden;white-space:nowrap;text-overflow:ellipsis;width:356px">Forty-nine letters, which run just past what cuts them</p></main>
      <main style="padding:0 16px"><button style="margin-left:-12px;border:1px solid transparent;background:color-mix(in oklab, red, transparent 100%);padding:0 11px">Set flush with the words</button></main>
      <div style="overflow:hidden;white-space:nowrap;padding-left:16px"><span>${"A line cut by its box, not by its margin. ".repeat(4)}</span></div>
      <pre style="margin:0 16px;white-space:pre-wrap;font:16px monospace"><span>${"Spaces at a wrapped line's end hang past it ".repeat(4)}</span></pre>
      <p hidden>Hidden</p>
      <p style="position:absolute;left:-400px;width:300px">A closed drawer</p>`);
    expect(found()).toEqual([]);
    await page.viewport(1440, 900);
    host.innerHTML = `<p style="margin:0">On a laptop</p>`;
    expect(found()).toEqual([]);
    expect(found({ gutterMaxWidth: 1440 })).toHaveLength(1);
  });
});

describe("findLayoutIssues: duplicate-control", () => {
  it("finds two controls in view with the same role and name, once a pair, marking both", () => {
    render(`
      <section><button id="one">Close</button><p>Words</p><button id="two"> close </button><button>Close</button></section>
      <a href="#a">Chat</a> <a href="#b" aria-label="Chat">💬</a>
      <span id="label">Settings</span><button aria-labelledby="label">⚙</button><button aria-labelledby="nowhere none">x</button><div role="button" tabindex="0">Settings</div>`);
    const issues = of("duplicate-control");
    expect(issues.map(({ element, detail }) => [element, detail])).toEqual([
      ['button "close"', 'drawn twice in view: button#one "Close" and button#two "close"'],
      ['link "Chat"', 'drawn twice in view: a "Chat" and a "Chat"'],
      ['button "Settings"', 'drawn twice in view: button "Settings" and div "Settings"'],
    ]);
    expect(host.querySelector("#one")!.getAttribute("data-ouro-check-ref")).toBe(issues[0]!.ref);
    expect(host.querySelector("#two")!.getAttribute("data-ouro-check-ref")).toBe(issues[0]!.ref);
    host.innerHTML = `<button title="Help" style="width:40px;height:20px"></button><button title="Help" style="width:40px;height:20px"></button><button style="width:40px;height:20px"></button><button style="width:40px;height:20px"></button><input type="search" aria-label="Find"><input type="search" aria-label="Find">`;
    expect(of("duplicate-control").map((issue) => issue.element)).toEqual(['button "Help"', 'search field "Find"']);
  });

  it("passes rows' own controls, different roles or names or places, one link twice, own toggles, one out of view, nameless and nested controls, and allowed ones", () => {
    render(`
      <ul><li>One <button>Delete</button></li><li>Two <button>Delete</button></li></ul>
      <table><tbody><tr><td><a href="#1">Open</a></td></tr><tr><td><a href="#2">Open</a></td></tr></tbody></table>
      <button>Save the draft</button><button>Save and send</button>
      <a href="#s">Search</a><button>Search</button>
      <nav aria-label="Main"><button>Menu</button></nav><aside><button>Menu</button></aside>
      <p>See <a href="#source">Source</a> and again <a href="#source">Source</a></p>
      <button aria-controls="first">Show more</button><div id="first"></div><button aria-controls="second">Show more</button><div id="second"></div>
      <input type="text" aria-label="Name"><input type="email" aria-label="Name">
      <button></button><button></button>
      <div role="button" tabindex="0">Outer <span role="button" tabindex="0">Outer</span></div>
      <button data-ouro-allow="duplicate-control" data-ouro-allow-why="a bar that repeats at the foot on purpose">Back to top</button><button>Back to top</button>
      <button hidden>Hidden</button><button>Hidden</button>
      <div style="height:${innerHeight * 2}px"></div><button>Save the draft</button>
      <button style="position:fixed;top:0;left:-400px">Save and send</button>`);
    expect(of("duplicate-control")).toEqual([]);
  });
});

describe("findLayoutIssues: stray-scrollbar", () => {
  it("finds a region that scrolls by a few pixels, either way, and a page a few pixels taller than the screen", () => {
    render(`
      <div id="list" style="height:120px;overflow:auto"><div style="height:123px">The content</div></div>
      <main style="height:120px;overflow:auto"><h2 style="margin:0">A heading</h2><ul style="margin:0"><li style="height:98px">A row</li></ul></main>
      <div style="width:200px;overflow-x:scroll;overflow-y:hidden"><div style="width:205px;height:20px">Across</div></div>
      <div style="width:200px;height:100px;overflow:auto"><div style="width:202px;height:104px">Both ways</div></div>
      <div style="height:40px;overflow:auto"><div style="height:42px"></div></div>`);
    expect(of("stray-scrollbar").map(({ element, detail }) => [element, detail])).toEqual([
      ['div#list "The content"', "scrolls by 3px down"],
      ['main "A heading A row"', "scrolls by 2px down"],
      ['div "Across"', "scrolls by 5px across"],
      ['div "Both ways"', "scrolls by 4px down and 2px across"],
      ["div", "scrolls by 2px down"],
    ]);
    host.innerHTML = `<div style="height:${innerHeight - document.body.getBoundingClientRect().top + 4}px"></div>`;
    document.body.style.margin = "0";
    try {
      expect(of("stray-scrollbar").map(({ element, detail }) => [element, detail])).toEqual([["the page", expect.stringMatching(/^scrolls by [1-8]px down$/)]]);
      expect(document.body.getAttribute("data-ouro-check-ref")).toMatch(/^l\d+$/);
    } finally {
      document.body.style.margin = "";
      document.body.removeAttribute("data-ouro-check-ref");
    }
  });

  it("passes a region that fits or scrolls by a real amount, one that hides its overflow, a hidden one, a pixel across, unwrapped text, a list's region and allowed ones", () => {
    render(`
      <div style="height:120px;overflow:auto"><div style="height:120px">Fits</div></div>
      <div style="height:120px;overflow:auto"><div style="height:400px">A real scroll</div></div>
      <div style="height:120px;overflow:hidden"><div style="height:123px">Hidden overflow</div></div>
      <div hidden style="height:120px;overflow:auto"><div style="height:123px">Hidden region</div></div>
      <div data-ouro-allow="stray-scrollbar" data-ouro-allow-why="a vendor's widget" style="height:120px;overflow:auto"><div style="height:123px">Allowed</div></div>
      <div style="width:200px;overflow-x:auto"><div style="width:201px;height:10px"></div></div>
      <pre style="width:200px;overflow-x:auto;margin:0">x<span style="display:inline-block;width:203px"></span></pre>
      <div style="width:200px;overflow-x:auto;white-space:nowrap"><span style="display:inline-block;width:203px">A row</span></div>
      <div style="width:200px;overflow-x:auto"><code style="display:block;width:203px">code</code></div>
      <div style="height:120px;overflow:auto"><ul style="margin:0"><li style="height:123px">A row</li></ul></div>
      <ol style="height:120px;overflow:auto;margin:0"><li style="height:123px">An item</li></ol>
      <div style="height:120px;overflow:auto"><div data-ouro="message" style="height:123px">A message</div></div>
      <div style="height:120px;overflow:auto"><article data-ouro-message-list-item style="height:123px">A row from MessageListRow or an app's own message</article></div>`);
    expect(of("stray-scrollbar")).toEqual([]);
    expect(of("stray-scrollbar", { maxScroll: 300 }).map((issue) => issue.element).filter((element) => element !== "the page")).toEqual(['div "A real scroll"']);
  });
});

describe("findLayoutIssues: near-miss", () => {
  const box = (id: string, left: number, top: number, width: number, height: number, style = "background:#cde") =>
    `<div id="${id}" style="position:fixed;left:${left}px;top:${top}px;width:${width}px;height:${height}px;box-sizing:border-box;${style}"></div>`;
  const found = () => of("near-miss").map(({ element, detail }) => [element, detail.replace(/ apart.*$/, "")]);

  it("leaves a surface part way through its open transition to the settled frame, and still fails a real near miss once it ends", async () => {
    render(`
      ${box("trigger", 20, 20, 60, 30)}
      <div id="menu" style="position:fixed;left:20px;top:55px;width:120px;height:80px;box-sizing:border-box;background:#cde"></div>`);
    const menu = host.querySelector<HTMLElement>("#menu")!;
    const slide = menu.animate([{ top: "56px" }, { top: "56px" }], { duration: 600, fill: "none" });
    expect(found()).toEqual([]);
    slide.finish();
    await slide.finished;
    expect(found()).toEqual([["div#trigger and div#menu", "5px"]]);
  });

  it("does not mistake a transparent colored container for a painted surface", () => {
    render(`
      <div id="transparent" style="position:fixed;left:10px;top:10px;width:200px;height:60px;background:rgba(255,255,255,0)">
        <div id="content" style="margin-left:2px;width:80px;height:40px;background:#cde"></div>
      </div>`);
    expect(found()).toEqual([]);
    host.querySelector<HTMLElement>("#transparent")!.style.background = "rgba(255,255,255,0.5)";
    expect(found()).toEqual([["div#transparent and div#content", "2px"]]);
  });

  it.each(["x", "y"])("compares a partially clipped surface's painted %s edge outside its pane, retaining a genuinely small gap", (axis) => {
    for (const overflow of ["auto", "hidden", "clip"]) {
      render(`
        <div style="position:fixed;left:20px;top:20px;${axis === "x" ? "display:flex" : ""}">
          <div id="outside" style="width:60px;height:40px;flex-shrink:0;background:#cde"></div>
          <div id="pane" style="width:120px;height:100px;overflow:${overflow};${axis === "x" ? "margin-left" : "margin-top"}:8px">
            <div id="clipped" style="position:relative;${axis === "x" ? "left" : "top"}:-0.953125px;width:60px;height:40px;background:#cde"></div>
            <div style="width:240px;height:200px"></div>
          </div>
        </div>`);
      expect(found()).toEqual([]);
      host.querySelector<HTMLElement>("#pane")!.style[axis === "x" ? "marginLeft" : "marginTop"] = "7px";
      expect(found()).toEqual([["div#outside and div#clipped", "7px"]]);
      host.remove();
    }
  });

  it("keeps the design gap between partially clipped children sharing a pane, including nested clips", () => {
    render(`
      <div style="position:fixed;left:20px;top:20px;width:120px;height:100px;overflow:hidden">
        <div style="overflow:clip">
          <div style="display:flex;position:relative;left:-1px;gap:7px">
            <div id="first" style="width:40px;height:40px;flex-shrink:0;background:#cde"></div>
            <div id="second" style="width:40px;height:40px;flex-shrink:0;background:#cde"></div>
          </div>
        </div>
      </div>`);
    expect(found()).toEqual([["div#first and div#second", "7px"]]);
  });

  it.each(["x", "y"])("retains a small gap on an unclipped %s axis", (axis) => {
    render(`
      <div style="position:fixed;left:20px;top:20px;${axis === "x" ? "display:flex" : ""}">
        <div id="outside" style="width:60px;height:40px;flex-shrink:0;background:#cde"></div>
        <div style="width:120px;height:100px;${axis === "x" ? "margin-left:8px;overflow-x:visible;overflow-y:clip" : "margin-top:8px;overflow-x:clip;overflow-y:visible"}">
          <div id="clipped" style="position:relative;${axis === "x" ? "left" : "top"}:-0.953125px;width:60px;height:40px;background:#cde"></div>
        </div>
      </div>`);
    expect(found()).toEqual([["div#outside and div#clipped", "7px"]]);
  });

  it("ignores an empty intersection of nested clipping panes, retaining a gap when the inner pane stops clipping", () => {
    render(`
      ${box("outside", 67, 20, 40, 40)}
      <div style="position:fixed;left:20px;top:20px;width:40px;height:100px;overflow:hidden">
        <div id="inner" style="position:relative;left:60px;width:40px;height:100px;overflow:hidden">
          <div id="clipped" style="position:relative;left:-60px;width:100px;height:40px;background:#cde"></div>
        </div>
      </div>`);
    expect(found()).toEqual([]);
    host.querySelector<HTMLElement>("#inner")!.style.overflow = "visible";
    expect(found()).toEqual([["div#outside and div#clipped", "7px"]]);
  });

  it("clips to a bordered pane's padding edge rather than its border edge", () => {
    render(`
      <div style="position:fixed;left:20px;top:20px">
        <div id="outside" style="width:60px;height:40px;background:#cde"></div>
        <div id="pane" style="width:120px;height:100px;margin-top:6px;border:2px solid transparent;box-sizing:border-box;overflow:hidden">
          <div id="clipped" style="position:relative;top:-0.953125px;width:60px;height:40px;background:#cde"></div>
        </div>
      </div>`);
    expect(found()).toEqual([]);
    host.querySelector<HTMLElement>("#pane")!.style.marginTop = "5px";
    expect(found()).toEqual([["div#outside and div#clipped", "7px"]]);
  });

  it("clips a fixed child's painted edge when a transformed pane is its containing block", () => {
    render(`
      <div style="position:fixed;left:20px;top:20px">
        <div id="outside" style="width:60px;height:40px;background:#cde"></div>
        <div style="width:120px;height:100px;margin-top:8px;overflow:hidden;transform:translateZ(0)">
          <div id="fixed" style="position:fixed;left:0;top:-0.953125px;width:60px;height:40px;background:#cde"></div>
        </div>
      </div>`);
    expect(found()).toEqual([]);
  });

  it("skips a surface another element covers at its centre, and still judges one that is only partly covered", () => {
    render(`${box("a", 10, 10, 60, 30)}${box("b", 74, 10, 60, 30)}${box("sheet", 0, 0, 140, 60, "background:#fff;z-index:2")}`);
    expect(found()).toEqual([]);
    host.innerHTML = `${box("a", 10, 10, 60, 30)}${box("b", 74, 10, 60, 30)}${box("sheet", 120, 0, 140, 60, "background:#fff;z-index:2")}`;
    expect(found()).toEqual([["div#a and div#b", "4px"]]);
  });

  it("finds two surfaces a few pixels apart, across and down, and a surface a few pixels inside the one around it", () => {
    render(`${box("a", 10, 10, 60, 30)}${box("b", 74, 10, 60, 30)}${box("c", 10, 100, 60, 30)}${box("d", 10, 133, 60, 30)}`);
    const issues = of("near-miss");
    expect(issues.map(({ element, detail }) => [element, detail.replace(/ apart.*$/, "")])).toEqual([
      ["div#a and div#b", "4px"],
      ["div#c and div#d", "3px"],
    ]);
    expect(host.querySelector("#a")!.getAttribute("data-ouro-check-ref")).toBe(issues[0]!.ref);
    expect(host.querySelector("#b")!.getAttribute("data-ouro-check-ref")).toBe(issues[0]!.ref);
    expect(issues[0]!.detail).toBe("4px apart: more than 0 and under the 8px minimum gap, so neither touching nor clearly apart");
    host.innerHTML = `<div id="card" style="position:fixed;left:10px;top:10px;width:200px;height:100px;box-sizing:border-box;border:2px solid #888;padding:3px 40px 40px 40px">${box("in", 0, 0, 60, 30).replace("position:fixed", "position:relative")}</div>`;
    expect(found()).toEqual([["div#card and div#in", "3px"]]);
    host.innerHTML = `<div id="card" style="position:fixed;left:10px;top:10px;width:200px;height:100px;box-sizing:border-box;background:#eee;padding:40px 40px 40px 5px"><div id="in" style="width:60px;height:30px;background:#cde"></div></div>`;
    expect(found()).toEqual([["div#card and div#in", "5px"]]);
    host.innerHTML = `<div id="card" style="position:fixed;left:10px;top:10px;width:200px;height:100px;box-sizing:border-box;background:#eee;padding:40px 5px 40px 40px"><div id="in" style="width:155px;height:30px;background:#cde"></div></div><div id="card2" style="position:fixed;left:10px;top:200px;width:200px;height:100px;box-sizing:border-box;background:#eee;padding:40px 40px 6px"><div id="in2" style="width:60px;height:54px;background:#cde"></div></div>`;
    expect(found()).toEqual([
      ["div#card and div#in", "5px"],
      ["div#card2 and div#in2", "6px"],
    ]);
  });

  it("separates a modal plane from its background without hiding gaps within either plane", () => {
    render(`
      ${box("behind", 10, 20, 60, 30)}
      ${box("back-a", 10, 160, 60, 30)}${box("back-b", 74, 160, 60, 30)}
      <div role="dialog" aria-modal="true" style="position:fixed;left:42px;top:0;width:240px;height:120px;background:white;z-index:2">
        ${box("front-a", 74, 20, 60, 30)}${box("front-b", 138, 20, 60, 30)}
      </div>`);
    expect(found()).toEqual([["div#back-a and div#back-b", "4px"], ["div#front-a and div#front-b", "4px"]]);
    host.querySelector('[role="dialog"]')!.setAttribute("role", "group");
    expect(found()).toContainEqual(["div#behind and div#front-a", "4px"]);
  });

  it("judges a floating non-modal sheet apart from the sticky header behind it, and still fails a near miss within one plane", () => {
    render(`
      <header id="header" style="position:fixed;left:0;width:600px;top:0;height:60px;background:#eee"></header>
      <div role="dialog" data-ouro="sheet" style="position:fixed;left:0;top:20px;width:240px;height:200px;background:white;z-index:2">
        ${box("text", 10, 63, 60, 30)}${box("other", 74, 63, 60, 30)}
      </div>`);
    expect(found()).toEqual([["div#text and div#other", "4px"]]);
  });

  it("keeps a modal's inner spacing separate from a surface outside its unfilled frame", () => {
    render(`
      <div id="background" style="position:fixed;left:10px;top:10px;width:200px;height:100px;background:#eee">
        <div role="alertdialog" aria-modal="true">
          ${box("inside", 14, 30, 60, 30)}
        </div>
      </div>`);
    expect(found()).toEqual([]);
    host.querySelector('[role="alertdialog"]')!.setAttribute("role", "group");
    expect(found()).toEqual([["div#background and div#inside", "4px"]]);
  });

  it("finds a picture, an outlined box, a ringed one and a framed one as surfaces, and one finding for two cards with parts in them", () => {
    render(`
      <img id="p" alt="" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" style="position:fixed;left:10px;top:10px;width:60px;height:30px">
      ${box("o", 74, 10, 60, 30, "outline:2px solid #888")}
      ${box("r", 138, 10, 60, 30, "box-shadow:0 0 0 2px #888, inset 0 0 0 4px #fff")}
      ${box("f", 202, 10, 60, 30, "border:1px solid #888")}`);
    expect(found()).toEqual([
      ["img#p and div#o", "4px"],
      ["div#o and div#r", "4px"],
      ["div#r and div#f", "4px"],
    ]);
    host.innerHTML = `
      <div id="x" style="position:fixed;left:10px;top:10px;width:100px;height:80px;background:#eee"><div style="width:50px;height:30px;background:#cde"></div></div>
      <div id="y" style="position:fixed;left:114px;top:10px;width:100px;height:80px;background:#eee"><div style="width:50px;height:30px;background:#cde"></div></div>`;
    expect(found()).toEqual([["div#x and div#y", "4px"]]);
  });

  it("reads the minimum from the page's --ouro-gap-min, and the option's value where the page has none", () => {
    render(`${box("a", 10, 10, 60, 30)}${box("b", 80, 10, 60, 30)}`);
    expect(found()).toEqual([]);
    document.documentElement.style.setProperty("--ouro-gap-min", "initial");
    expect(of("near-miss", { gapMin: 12 }).map((issue) => issue.detail)).toEqual(["10px apart: more than 0 and under the 12px minimum gap, so neither touching nor clearly apart"]);
    try {
      document.documentElement.style.setProperty("--ouro-gap-min", "0.75rem");
      expect(found()).toEqual([["div#a and div#b", "10px"]]);
      document.documentElement.style.setProperty("--ouro-gap-min", "4px");
      expect(found()).toEqual([]);
    } finally {
      document.documentElement.style.removeProperty("--ouro-gap-min");
    }
  });

  it("passes a pinned button beside a row the page scrolls past it, and still finds a pinned sidebar beside the page, and the two when neither scrolls", () => {
    const row = `<div id="row" style="position:absolute;left:10px;top:20px;width:60px;height:30px;background:#cde"></div>`;
    const tall = '<div style="height:3000px"></div>';
    render(`${box("search", 74, 20, 60, 30)}${row}${tall}`);
    expect(found()).toEqual([]);
    host.innerHTML = `${box("search", 74, 20, 60, 30)}${row}`;
    expect(found()).toEqual([["div#search and div#row", "4px"]]);
    host.innerHTML = `${row}<div id="side" style="position:fixed;left:74px;top:0;bottom:0;width:60px;background:#cde"></div>${tall}`;
    expect(found()).toEqual([["div#row and div#side", "4px"]]);
  });

  it("passes a pinned button above a wide row the page scrolls sideways past it", () => {
    render(`${box("search", 20, 54, 60, 30)}<div id="row" style="position:absolute;left:20px;top:20px;width:60px;height:30px;background:#cde"></div><div style="width:6000px;height:10px"></div>`);
    expect(found()).toEqual([]);
  });

  it("passes the current tab a hair inside an Ouro tab bar", () => {
    render(`<div data-ouro="tab-bar"><ul style="position:fixed;left:10px;bottom:10px;display:flex;margin:0;padding:4px;list-style:none;background:#eee"><li><a href="#a" style="display:block;width:80px;height:48px;background:#cde">Home</a></li><li><a href="#b" style="display:block;width:80px;height:48px">Search</a></li></ul></div>`);
    expect(found()).toEqual([]);
  });

  it("passes surfaces that touch, are a gap apart, overlap or nest, small and unfilled boxes, and the opted out", () => {
    render(`
      ${box("a", 10, 10, 60, 30)}${box("b", 70, 10, 60, 30)}
      ${box("c", 10, 60, 60, 30)}${box("d", 78, 60, 60, 30)}
      ${box("e", 10, 110, 60, 30)}${box("f", 40, 120, 60, 30)}
      ${box("g", 10, 160, 60, 30)}${box("h", 74, 188, 60, 30)}
      ${box("i", 10, 240, 12, 30)}${box("j", 25, 240, 60, 30)}
      ${box("k", 10, 290, 60, 30, "background:transparent")}${box("l", 74, 290, 60, 30, "background:transparent")}
      ${box("m", 10, 340, 60, 30, "border:1px solid transparent")}${box("n", 74, 340, 60, 30, "border:0 solid #888;border-left:1px solid #888")}
      ${box("o", 10, 390, 60, 30, "outline:0 solid #888")}${box("p", 74, 390, 60, 30, "outline:2px solid transparent")}
      ${box("q", 10, 440, 60, 30, "box-shadow:inset 0 0 0 2px #888")}${box("r", 74, 440, 60, 30, "box-shadow:0 0 0 0 #888")}
      <p style="position:fixed;left:10px;top:540px;margin:0;width:200px"><span style="background:#cde;padding:4px 8px">An inline chip</span> <span style="background:#cde;padding:4px 8px">beside it</span></p>
      <svg style="position:fixed;left:10px;top:590px" width="60" height="30"><rect width="60" height="30" fill="#cde"/></svg><svg style="position:fixed;left:74px;top:590px" width="60" height="30"><rect width="60" height="30" fill="#cde"/></svg>
      <div hidden style="background:#cde;width:60px;height:30px"></div>
      <div data-ouro-allow="near-miss" data-ouro-allow-why="a deliberate hairline" style="position:fixed;left:10px;top:640px;width:60px;height:30px;background:#cde"></div>${box("t", 74, 640, 60, 30)}
      <div id="card" style="position:fixed;left:200px;top:10px;width:200px;height:100px;box-sizing:border-box;background:#eee;padding:0"><div style="width:60px;height:30px;background:#cde"></div><div style="margin:20px 0 0 8px;width:60px;height:30px;background:#cde"></div></div>`);
    expect(found()).toEqual([]);
  });

  it("passes a surface a few pixels inside a button, switch, checkbox, radio or slider, whose parts are drawn as one piece", () => {
    const piece = (left: number, extra = "") =>
      `<div ${extra} style="position:fixed;left:${left}px;top:10px;width:200px;height:100px;box-sizing:border-box;padding:3px 40px 40px 40px;background:#eee">${box("in", 0, 0, 60, 30).replace("position:fixed", "position:relative")}</div>`;
    render(`${piece(10, 'role="switch" tabindex="0"')}${piece(220, 'role="checkbox" tabindex="0"')}${piece(430, 'role="radio" tabindex="0"')}${piece(640, 'role="slider" tabindex="0"')}`);
    expect(found()).toEqual([]);
    host.innerHTML = `<button style="position:fixed;left:10px;top:10px;width:200px;height:100px;box-sizing:border-box;padding:3px 40px 40px 40px;background:#eee;border:0">${box("in", 0, 0, 60, 30).replace("position:fixed", "position:relative")}</button>`;
    expect(found()).toEqual([]);
    // A plain div with no control role still finds the same gap: the skip is for a control's own parts only.
    host.innerHTML = `<div style="position:fixed;left:10px;top:10px;width:200px;height:100px;box-sizing:border-box;padding:3px 40px 40px 40px;background:#eee">${box("in", 0, 0, 60, 30).replace("position:fixed", "position:relative")}</div>`;
    expect(found()).toEqual([["div and div#in", "3px"]]);
  });

  it("skips the container gap on an axis a nearer scrolling ancestor overflows, since where it lands is the scroll position's, not the design's, but still finds one in a container that does not scroll", () => {
    render(`<div id="scroller" style="position:fixed;left:10px;top:10px;width:200px;height:106px;overflow-y:auto;box-sizing:border-box;background:#eee">
      <div style="height:120px"></div>
      <div><div id="row" style="height:40px;background:#cde"></div></div>
      <div style="height:200px"></div>
    </div>`);
    const scroller = host.querySelector("#scroller")!;
    scroller.scrollTop = 59;
    expect(found()).toEqual([]);
    host.innerHTML = `<div id="card" style="position:fixed;left:10px;top:10px;width:200px;height:106px;box-sizing:border-box;overflow:hidden;background:#eee"><div id="row" style="margin-top:71px;width:60px;height:30px;background:#cde"></div></div>`;
    expect(found()).toEqual([["div#card and div#row", "5px"]]);
    host.innerHTML = `<div id="hscroller" style="position:fixed;left:10px;top:10px;width:106px;height:60px;overflow-x:auto;box-sizing:border-box;background:#eee;white-space:nowrap">
      <div style="display:inline-block;width:120px;height:40px"></div>
      <div id="col" style="display:inline-block;width:40px;height:40px;background:#cde"></div>
      <div style="display:inline-block;width:200px;height:40px"></div>
    </div>`;
    const hscroller = host.querySelector("#hscroller")!;
    hscroller.scrollLeft = 59;
    expect(found()).toEqual([]);
  });

  it("passes a floating button paired with content that scrolls under it, where the gap is wherever the scroll lands, but still finds the same two elements as static siblings apart", () => {
    render(`
      <div id="scroller" style="position:fixed;left:10px;top:10px;width:200px;height:200px;overflow-y:auto;box-sizing:border-box;background:#eee">
        <div style="height:300px"></div>
        <div id="bubble" style="width:60px;height:30px;background:#cde"></div>
        <div style="height:300px"></div>
      </div>
      <button id="jump" style="position:fixed;left:10px;top:170px;width:60px;height:30px;background:#cde;border:0">Jump to latest</button>`);
    const scroller = host.querySelector("#scroller")!;
    scroller.scrollTop = 174;
    expect(found()).toEqual([]);
    // The same pair with the button first in the document, so the scrolling side is the second of the pair.
    host.append(host.querySelector("#jump")!.cloneNode(true));
    host.querySelector("#jump")!.remove();
    host.prepend(host.lastElementChild!);
    expect(found()).toEqual([]);
    host.innerHTML = `
      ${box("bubble2", 10, 136, 60, 30)}
      ${box("jump2", 10, 170, 60, 30)}`;
    expect(found()).toEqual([["div#bubble2 and div#jump2", "4px"]]);
  });

  it("finds content that scrolls a few pixels short of a bar that sits in the page after the scroller, since that bar does not float", () => {
    render(`
      <div id="pane" style="position:fixed;left:10px;top:10px;width:200px">
        <div id="scroller" style="height:200px;overflow-y:auto;background:#eee">
          <div style="height:300px"></div>
          <div id="bubble" style="width:60px;height:30px;background:#cde"></div>
          <div style="height:300px"></div>
        </div>
        <div id="bar" style="width:60px;height:30px;background:#cde"></div>
      </div>`);
    host.querySelector("#scroller")!.scrollTop = 134;
    expect(found()).toContainEqual(["div#bubble and div#bar", "4px"]);
  });

  it("passes a surface a box around it clips wholly away, as one scrolled out of its pane, with what is outside that box, but finds two the box hides, one in a box with no box of its own, and a fixed or absolute one, or one in a fixed box, that escapes it", () => {
    // A header's surface, and a pane under it whose page scrolled its own surface up 3px under the header's; and a row
    // that scrolled its surface 3px beside the one before the row. Each pane clips its surface away, so it's drawn nowhere.
    render(`
      <div style="position:fixed;left:10px;top:10px;width:300px">
        <div id="head" style="padding:10px 20px 38px"><div id="new" style="width:120px;height:32px;background:#cde"></div></div>
        <div id="pane" style="height:200px;overflow:auto"><div id="page" style="height:800px;padding:100px 20px 0"><div id="not" style="width:120px;height:32px;background:#cde"></div></div></div>
      </div>
      <div style="position:fixed;left:10px;top:400px;display:flex;gap:70px">
        <div id="start" style="width:60px;height:30px;background:#cde"></div>
        <div id="row" style="width:200px;overflow-x:auto;overflow-y:hidden"><div style="width:800px;padding-left:100px"><div id="item" style="width:60px;height:30px;background:#cde"></div></div></div>
      </div>`);
    host.querySelector("#pane")!.scrollTop = 135;
    host.querySelector("#row")!.scrollLeft = 167;
    expect([host.querySelector("#not")!.getBoundingClientRect().top, host.querySelector("#item")!.getBoundingClientRect().left]).toEqual([55, 73]);
    expect(found()).toEqual([]);
    host.querySelector("#head")!.insertAdjacentHTML("beforeend", '<div style="display:contents;overflow:auto"><div id="shown" style="width:120px;height:32px;margin-top:3px;background:#cde"></div></div>');
    expect(found()).toEqual([["div#new and div#shown", "3px"]]);
    // Surfaces in the pane that escape it, 3px beside the header's: a fixed one, one in a fixed box, and an absolute one
    // whose containing block is outside the pane.
    host.querySelector("#page")!.insertAdjacentHTML(
      "beforeend",
      `${box("fixed", 153, 20, 60, 30)}<div style="position:fixed;left:153px;top:60px"><div id="under" style="width:60px;height:30px;background:#cde"></div></div>${box("abs", 160, 400, 60, 30).replace("fixed", "absolute")}`,
    );
    host.querySelector("#head")!.insertAdjacentHTML("beforeend", box("abs2", 223, 400, 60, 30).replace("fixed", "absolute"));
    expect(found()).toEqual([
      ["div#new and div#shown", "3px"],
      ["div#new and div#fixed", "3px"],
      ["div#shown and div#under", "3px"],
      ["div#abs2 and div#abs", "3px"],
    ]);
    // A row that hides its overflow, its surface past its end and 3px inside the card around it; a box that hides its
    // surface 3px above the one after the box; and a pane that hides two surfaces 3px apart below its end, whose gap is
    // their design wherever the pane scrolls; and a pane that shows its surface 3px from a static one beside the pane, below it and above it.
    host.innerHTML = `
      <div id="card" style="position:fixed;left:10px;top:10px;width:300px;height:100px;box-sizing:border-box;padding:40px;background:#eee"><div style="width:100px;height:30px;overflow:hidden"><div style="width:60px;height:30px;margin-left:197px;background:#cde"></div></div></div>
      <div style="position:fixed;left:10px;top:400px;width:60px;height:30px;overflow:hidden"><div style="width:60px;height:30px;margin-top:40px;background:#cde"></div></div>${box("after", 10, 473, 60, 30)}
      <div style="position:fixed;left:10px;top:200px;width:200px;height:100px;overflow:auto"><div style="height:200px"></div>${box("c", 0, 0, 60, 30).replace("position:fixed;", "")}${box("d", 0, 0, 60, 30).replace("position:fixed;", "margin-top:3px;")}</div>
      <div style="position:fixed;left:400px;top:10px"><div style="height:30px;overflow-y:auto"><div id="e" style="width:60px;height:30px;background:#cde"></div><div style="height:90px"></div></div><div id="f" style="width:60px;height:30px;margin-top:3px;background:#cde"></div></div>
      <div style="position:fixed;left:600px;top:10px"><div id="g" style="width:60px;height:30px;margin-bottom:3px;background:#cde"></div><div style="height:30px;overflow-y:auto"><div id="h" style="width:60px;height:30px;background:#cde"></div><div style="height:90px"></div></div></div>`;
    expect(found()).toEqual([
      ["div#c and div#d", "3px"],
      ["div#e and div#f", "3px"],
      ["div#g and div#h", "3px"],
    ]);
  });

  it("passes a pill that floats because its header does, paired with content that scrolls under it", () => {
    render(`
      <div id="scroller" style="position:fixed;left:10px;top:10px;width:200px;height:200px;overflow-y:auto;box-sizing:border-box;background:#eee">
        <div style="height:300px"></div>
        <div id="bubble" style="width:60px;height:30px;background:#cde"></div>
        <div style="height:300px"></div>
      </div>
      <div id="header" style="position:fixed;left:10px;top:170px;width:200px;height:30px"><div id="pill" style="width:60px;height:30px;background:#cde"></div></div>`);
    host.querySelector("#scroller")!.scrollTop = 174;
    expect(found()).toEqual([]);
  });

  it("passes a sticky or fixed header paired with page content scrolled under it, while still finding gaps at scroll zero and inside the header", () => {
    render(`
      <header id="sticky" style="position:sticky;top:0;height:30px;display:flex;gap:16px">
        <div id="logo" style="width:40px;height:30px;background:#cde"></div>
        <div id="search" style="width:40px;height:30px;background:#cde"></div>
      </header>
      <div id="top-item" style="margin-top:4px;width:40px;height:30px;background:#cde"></div>
      <div style="height:1200px"></div>
      <div id="deep-item" style="width:40px;height:30px;background:#cde"></div>
      <div style="height:1200px"></div>`);
    window.scrollTo({ top: 0, behavior: "instant" });
    try {
      // At scroll zero the sticky header sits in normal flow, so a 4px gap below it is a real near miss.
      expect(found()).toContainEqual(["div#logo and div#top-item", "4px"]);
      const deepTop = host.querySelector("#deep-item")!.getBoundingClientRect().top + window.scrollY;
      // Scrolled so #deep-item lands 4px below the stuck #logo: their gap is the scroll position, not the design's.
      window.scrollTo({ top: deepTop - 34, behavior: "instant" });
      expect(found().filter(([el]) => el?.includes("deep-item"))).toEqual([]);
      // Two surfaces inside the stuck header are still judged against each other.
      (host.querySelector("#sticky") as HTMLElement).style.gap = "4px";
      expect(found()).toContainEqual(["div#logo and div#search", "4px"]);
      // Same across a horizontally scrolled page: a sticky sidebar paired with content scrolled beside it passes.
      host.innerHTML = `
        <div style="display:flex;width:2400px">
          <div id="rail" style="position:sticky;left:0;width:40px;height:60px;background:#cde;flex:none"></div>
          <div style="width:800px;flex:none"></div>
          <div id="wide-item" style="width:40px;height:60px;background:#cde;flex:none"></div>
        </div>`;
      window.scrollTo({ left: 796, top: 0, behavior: "instant" });
      expect(found().filter(([el]) => el?.includes("wide-item"))).toEqual([]);
    } finally {
      window.scrollTo({ left: 0, top: 0, behavior: "instant" });
    }
  });

  it("passes the parts of one control group, and finds two groups, or a group and a surface outside it, that nearly touch", () => {
    const part = (id: string, left: number) => `<div id="${id}" style="position:absolute;left:${left}px;top:0;width:60px;height:30px;background:#cde"></div>`;
    const group = (attrs: string, top: number, ...parts: string[]) => `<div ${attrs} style="position:fixed;left:10px;top:${top}px;width:300px;height:30px">${parts.join("")}</div>`;
    const narrow = (attrs: string, left: number, top: number, content: string) => `<div ${attrs} style="position:fixed;left:${left}px;top:${top}px;width:60px;height:30px">${content}</div>`;
    render(`
      ${group('role="group"', 10, part("a", 0), part("b", 64))}
      ${group('role="radiogroup"', 60, part("c", 0), part("d", 64))}
      ${group('role="toolbar"', 110, part("e", 0), part("f", 64))}
      ${group('role="tablist"', 160, part("g", 0), part("h", 64))}
      ${group('data-ouro="toggle-group"', 210, part("i", 0), part("j", 64))}
      <div role="toolbar" style="position:fixed;left:10px;top:260px;width:200px;height:40px;box-sizing:border-box;padding:3px;background:#eee"><div id="k" style="width:60px;height:30px;background:#cde"></div></div>
      <fieldset class="ouro-segmented" style="position:fixed;left:10px;top:310px;margin:0;width:200px;height:34px;box-sizing:border-box;padding:2px;border:0;background:#eee"><div id="l" style="width:60px;height:30px;background:#cde"></div></fieldset>`);
    expect(found()).toEqual([]);
    host.innerHTML = `
      ${narrow('role="group"', 10, 10, part("a", 0))}${narrow('role="group"', 74, 10, part("b", 0))}
      ${narrow('role="group"', 10, 60, part("c", 0))}<div id="d" style="position:fixed;left:74px;top:60px;width:60px;height:30px;background:#cde"></div>`;
    expect(found()).toEqual([
      ["div#a and div#b", "4px"],
      ["div#c and div#d", "4px"],
    ]);
  });

  it("passes a small surface centred in a control's frame, and finds one that is off centre, in a frame with room, or in no control", () => {
    const field = (id: string, frame: string, kbd: string, control = '<input style="position:absolute;left:10px;top:10px;width:100px;height:10px;border:0;background:none">') =>
      `<div id="${id}" style="position:fixed;box-sizing:border-box;left:10px;width:240px;border:1px solid #888;${frame}">${control}<kbd style="position:absolute;right:20px;width:30px;background:#cde;${kbd}"></kbd></div>`;
    render(`
      ${field("a", "top:10px;height:32px", "top:5.5px;height:19px")}
      ${field("b", "top:60px;height:32px", "top:5.5px;height:19px", '<button style="position:absolute;left:0;top:0;width:5px;height:5px;padding:0;border:0"></button>')}
      ${field("c", "top:110px;height:36px", "top:7.5px;height:19px")}`);
    expect(found()).toEqual([]);
    host.innerHTML = `
      ${field("d", "top:10px;height:32px", "top:3px;height:19px")}
      ${field("e", "top:60px;height:32px", "top:5.5px;height:19px", "")}
      ${field("f", "top:110px;height:36px", "top:7.6px;height:18px")}`;
    expect(found()).toEqual([
      ["div#d and kbd", "3px"],
      ["div#e and kbd", "5.5px"],
      ["div#f and kbd", "7.6px"],
    ]);
  });

  it("measures a fill against the page behind it, and passes a nested surface with room, for pages with nothing filled", () => {
    const [root, body] = [document.documentElement, document.body];
    const [rootBackground, bodyBackground] = [root.style.background, body.style.background];
    root.style.background = body.style.background = "transparent";
    try {
      render(`${box("a", 10, 10, 60, 30)}${box("b", 74, 10, 60, 30)}`);
      expect(found()).toEqual([["div#a and div#b", "4px"]]);
    } finally {
      root.style.background = rootBackground;
      body.style.background = bodyBackground;
    }
    host.innerHTML = `<div style="position:fixed;left:0;top:0;width:200px;height:100px;background:#eee;padding:10px"><div style="width:60px;height:30px;background:#cde"></div></div>`;
    expect(found()).toEqual([]);
    host.innerHTML = `<div style="position:fixed;left:0;top:0;width:200px;height:100px;background:#eee"><div style="width:60px;height:30px;background:#eee"></div></div>`;
    expect(found()).toEqual([]);
  });
});
