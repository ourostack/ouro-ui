import { afterEach, describe, expect, it } from "vitest";
import { findThemeIssues } from "@/registry/ouro/check/theme-check";

// Ouro check's theme rules, focus-ring, unbidden-ring, dark-miss, hero-dark-art and theme-tree, in a real browser: for each a page that fails it and the near
// misses that pass, and the opt-outs. scripts/check/check.test.mts runs the whole check on their fixture pages.

const state = window as unknown as { __ouroCheckRef?: number };
let host: HTMLDivElement;

afterEach(() => {
  host?.remove();
  delete state.__ouroCheckRef;
  document.body.style.background = "";
  document.body.style.color = "";
  document.documentElement.style.background = "";
});

function render(html: string): HTMLDivElement {
  host = document.createElement("div");
  host.innerHTML = html;
  document.body.append(host);
  return host;
}

const of = (rule: string, options?: Parameters<typeof findThemeIssues>[0]) => findThemeIssues(options).filter((issue) => issue.rule === rule);

// Every control here takes off the browser's own ring, so each shows only the focus the page gives it.
const reset = "<style>.t :focus-visible { outline: none; }</style>";

describe("findThemeIssues: focus-ring", () => {
  it("judges keyboard focus before the first input and restores the initial mark", () => {
    const root = document.documentElement;
    const seen = root.getAttribute("data-ouro-input-seen");
    root.removeAttribute("data-ouro-input-seen");
    try {
      render(`${reset}<div class="t">
        <style>
          :root:not([data-ouro-input-seen]) .quiet:focus-visible { outline: none !important; }
          .quiet:focus-visible { outline: 2px solid #36f; }
        </style>
        <button class="quiet">Save</button>
        <button id="bare">Cancel</button>
      </div>`);
      expect(of("focus-ring").map(({ element }) => element)).toEqual(['button#bare "Cancel"']);
      expect(root.hasAttribute("data-ouro-input-seen")).toBe(false);
    } finally {
      if (seen !== null) root.setAttribute("data-ouro-input-seen", seen);
    }
  });

  it("judges a control Ouro marked as pressed-focused as a keyboard user sees it (#2524)", () => {
    // Ouro's last-input tracker marks focus that lands after a press, and the elements around it; this stands in for it.
    const press = (event: FocusEvent) => {
      (event.target as Element).setAttribute("data-ouro-pressed-focus", "");
      for (let around = (event.target as Element).parentElement; around; around = around.parentElement) around.setAttribute("data-ouro-pressed-within", "");
    };
    document.addEventListener("focusin", press, true);
    try {
      render(`${reset}<div class="t">
        <style>
          .quiet[data-ouro-pressed-focus]:focus-visible { outline: none !important; }
          .quiet:focus-visible { outline: 2px solid #36f; }
          .frame { border: 1px solid #888; }
          .frame:focus-within { border-color: #36f; }
          .frame[data-ouro-pressed-within] { border-color: #888; }
        </style>
        <button class="quiet">Save</button>
        <label class="frame"><input class="field" /></label>
        <button id="bare">Cancel</button>
      </div>`);
      expect(of("focus-ring").map(({ element }) => element)).toEqual(['button#bare "Cancel"']);
    } finally {
      document.removeEventListener("focusin", press, true);
      for (const element of document.querySelectorAll("[data-ouro-pressed-within]")) element.removeAttribute("data-ouro-pressed-within");
    }
  });

  it("judges a screen reached by clicks as a keyboard user sees it, and leaves the page's modality as it was", () => {
    document.documentElement.setAttribute("data-ouro-modality", "pointer");
    try {
      render(`${reset}<div class="t">
        <style>
          :root[data-ouro-modality="pointer"] .quiet:focus-visible { outline: none !important; }
          .quiet:focus-visible { outline: 2px solid #36f; }
        </style>
        <button class="quiet">Save</button>
        <button id="bare">Cancel</button>
      </div>`);
      expect(of("focus-ring").map(({ element }) => element)).toEqual(['button#bare "Cancel"']);
      expect(document.documentElement.getAttribute("data-ouro-modality")).toBe("pointer");
      document.documentElement.removeAttribute("data-ouro-modality");
      of("focus-ring");
      expect(document.documentElement.hasAttribute("data-ouro-modality")).toBe(false);
    } finally {
      document.documentElement.removeAttribute("data-ouro-modality");
    }
  });

  it("finds a control whose keyboard focus changes nothing a person can see, a transparent or 0-wide ring too", () => {
    render(`${reset}<div class="t">
      <style>
        .clear:focus-visible { outline: 2px solid transparent !important; }
        .zero:focus-visible { outline: 0 solid red !important; }
        .unseen { position: relative; } .unseen::after { content: ""; position: absolute; inset: 0; opacity: 0; outline: 2px solid transparent; } .unseen:focus-visible::after { outline-color: #36f; }
        .ghost:focus-visible { box-shadow: 0 0 0 3px rgb(0 0 0 / 0); }
        .frame { border: 0 solid red; } .frame:focus-visible { border-color: blue; }
      </style>
      <button id="bare">Save</button>
      <a href="#x" class="clear">A link whose words run on well past forty letters</a>
      <button class="zero" title="Settings" style="width:24px;height:24px"></button>
      <span tabindex="0" class="ghost" style="display:inline-block;width:24px;height:24px"></span>
      <input class="frame" aria-label="Name">
      <button class="unseen">A ring that never shows</button>
    </div>`);
    const issues = of("focus-ring");
    expect(issues.map(({ element, detail }) => [element, detail])).toEqual([
      ['button#bare "Save"', "nothing a person can see changes when it gets keyboard focus"],
      ['a.clear "A link whose words run on well past fort…"', "nothing a person can see changes when it gets keyboard focus"],
      ['button.zero "Settings"', "nothing a person can see changes when it gets keyboard focus"],
      ["span.ghost", "nothing a person can see changes when it gets keyboard focus"],
      ['input.frame "Name"', "nothing a person can see changes when it gets keyboard focus"],
      ['button.unseen "A ring that never shows"', "nothing a person can see changes when it gets keyboard focus"],
    ]);
    expect(host.querySelector("#bare")!.getAttribute("data-ouro-check-ref")).toBe(issues[0]!.ref);
    // A second run marks the same control again, beside its first mark.
    expect(of("focus-ring")[0]!.ref).toBe("t7");
    expect(host.querySelector("#bare")!.getAttribute("data-ouro-check-ref")).toBe("t1 t7");
  });

  it("passes a ring, a shadow, a border, a fill, a colour or an underline, on it, its frame, what is in it or a pseudo-element", () => {
    render(`${reset}<div class="t">
      <style>
        .ring:focus-visible { outline: 2px solid #36f !important; }
        .shadow:focus-visible { box-shadow: 0 0 0 2px #36f; }
        .frame { border: 1px solid #ccc; } .frame:focus-visible { border-color: #36f; }
        .fill:focus-visible { background: #eef; }
        .ink:focus-visible { color: #36f; }
        .line { text-decoration: underline; text-decoration-color: #ccc; } .line:focus-visible { text-decoration-color: #36f; text-decoration-thickness: 2px; }
        .field:focus-within { box-shadow: 0 0 0 2px #36f; }
        .row:has(.row-link:focus-visible) { outline: 2px solid #36f; }
        .cell { display: grid; } .cell > * { grid-area: 1 / 1; } .cell:has(> .code:focus-visible) > .overlay { outline: 2px solid #36f; }
        .card:focus-visible .title { outline: 2px solid #36f; }
        .stretch { position: relative; } .stretch::after { content: ""; position: absolute; inset: 0; } .stretch:focus-visible::after { outline: 2px solid #36f; }
        .spin { animation: spin 1s linear infinite; } .spin:focus-visible { outline: 2px solid #36f !important; }
        .fade { transition: background-color 10s; } .fade:focus-visible { background-color: #eef; }
        .appear { position: relative; } .appear::after { content: ""; position: absolute; inset: -4px; outline: 2px solid #36f; opacity: 0; } .appear:focus-visible::after { opacity: 1; }
        .lift { opacity: 0.6; } .lift:focus-visible { opacity: 1; }
        .first:focus-visible { outline: 2px solid #36f !important; }
        @keyframes spin { to { rotate: 1turn; } }
      </style>
      <button class="ring">Ring</button><button class="shadow">Shadow</button><button class="frame">Border</button>
      <button class="fill">Fill</button><button class="ink">Colour</button><a href="#u" class="line">Underline</a>
      <label class="field"><input aria-label="In a frame"></label>
      <a href="#c" class="card"><span class="title">A card</span></a>
      <a href="#s" class="stretch">Stretched</a>
      <div class="row"><div><p><a href="#r" class="row-link">A row's link, three boxes in</a></p></div></div>
      <div class="cell"><span class="overlay" aria-hidden="true"></span><pre class="code" tabindex="0" style="margin:0">const ring = "beside";</pre></div>
      <button class="spin">Spinning</button><button class="fade">Fading in</button>
      <button class="appear">A ring that appears</button><button class="lift">Lifts</button>
      <button class="first" autofocus>Already focused</button>
    </div>`);
    // Focused before the check, as autofocus leaves it: it is read unfocused first, then focused.
    host.querySelector<HTMLElement>(".first")!.focus();
    expect(of("focus-ring")).toEqual([]);
    expect(document.activeElement).toBe(host.querySelector(".first"));
  });

  it("judges one control of a kind, passes controls it can't focus or judge and allowed ones, and stops at maxControls, then gives focus back", () => {
    render(`${reset}<div class="t">
      <button class="same">Twin</button><button class="same">Twin</button>
      <button disabled>Disabled</button>
      <fieldset disabled><button>In a disabled set</button></fieldset>
      <button hidden>Hidden</button>
      <div style="opacity:0"><button>Faded out</button></div>
      <a href="#main" style="position:absolute;width:1px;height:1px;overflow:hidden">Skip to the content</a>
      <button data-ouro-allow="focus-ring" data-ouro-allow-why="a vendor's widget">Allowed</button>
      <div data-ouro-allow="all" data-ouro-allow-why="a vendor's widget"><button>Allowed by all</button></div>
      <span tabindex="0" id="hands-on">Hands focus on</span><input id="taker" aria-label="Taker">
      <input id="was" aria-label="Was focused" style="outline:2px solid #36f">
    </div>`);
    const was = host.querySelector<HTMLInputElement>("#was")!;
    host.querySelector("#hands-on")!.addEventListener("focus", () => host.querySelector<HTMLElement>("#taker")!.focus());
    was.focus();
    expect(of("focus-ring").map((issue) => issue.element)).toEqual(['button.same "Twin"', 'input#taker "Taker"', 'input#was "Was focused"']);
    expect(document.activeElement).toBe(was);
    was.blur();
    expect(of("focus-ring", { maxControls: 2 }).map((issue) => issue.element)).toEqual(['button.same "Twin"']);
    expect(document.activeElement).toBe(document.body);
    host.innerHTML = `${reset}<div class="t"><button data-ouro-allow="focus-ring">No reason</button></div>`;
    expect(of("focus-ring").map((issue) => issue.element)).toEqual(['button "No reason"']);
  });
});

describe("findThemeIssues: unbidden-ring", () => {
  const ring = "<style>.u button:focus { outline: 2px solid #36f; } .u .quiet:focus { outline: none; }</style>";

  it("finds the control holding focus that draws a ring when no key was pressed, and gives focus back", () => {
    render(`${ring}<div class="u"><button id="first">Rename</button></div>`);
    const button = host.querySelector<HTMLButtonElement>("#first")!;
    button.focus();
    expect(of("unbidden-ring").map(({ element }) => element)).toEqual(['button#first "Rename"']);
    expect(document.activeElement).toBe(button);
  });

  it("says what Ouro's focus tracker had written on the page and the focused control", () => {
    const root = document.documentElement;
    const before = ["data-ouro-modality", "data-ouro-input-seen"].map((name) => [name, root.getAttribute(name)] as const);
    for (const [name] of before) root.removeAttribute(name);
    try {
      render(`${ring}<div class="u"><button id="first">Rename</button></div>`);
      const button = host.querySelector<HTMLButtonElement>("#first")!;
      // Leaving takes the mark off, as Ouro's tracker does, so the finding has to read it before it blurs.
      button.addEventListener("blur", () => button.removeAttribute("data-ouro-pressed-focus"));
      button.focus();
      button.removeAttribute("data-ouro-pressed-focus");
      expect(of("unbidden-ring")[0]!.detail).toContain("(data-ouro-pressed-focus absent, data-ouro-modality none, data-ouro-input-seen absent)");
      root.setAttribute("data-ouro-modality", "pointer");
      root.setAttribute("data-ouro-input-seen", "");
      button.focus();
      button.setAttribute("data-ouro-pressed-focus", "");
      expect(of("unbidden-ring")[0]!.detail).toContain("(data-ouro-pressed-focus present, data-ouro-modality pointer, data-ouro-input-seen present)");
    } finally {
      for (const [name, value] of before) {
        if (value === null) root.removeAttribute(name);
        else root.setAttribute(name, value);
      }
    }
  });

  it("leaves a popup that is already closing alone", () => {
    render(`${ring}<div class="u" data-ending-style><button id="loud">Rename</button></div>`);
    host.querySelector<HTMLButtonElement>("#loud")!.focus();
    expect(of("unbidden-ring")).toEqual([]);
  });

  it("passes a quiet control, keyboard modality, a text field, an allowed control and a page with no focus", () => {
    render(`${ring}<div class="u"><button class="quiet">Quiet</button><button id="loud">Loud</button><input id="field" /></div>`);
    host.querySelector<HTMLElement>(".quiet")!.focus();
    expect(of("unbidden-ring")).toEqual([]);
    host.querySelector<HTMLElement>("#field")!.focus();
    expect(of("unbidden-ring")).toEqual([]);
    const loud = host.querySelector<HTMLElement>("#loud")!;
    loud.focus();
    document.documentElement.setAttribute("data-ouro-modality", "keyboard");
    try {
      expect(of("unbidden-ring")).toEqual([]);
    } finally {
      document.documentElement.removeAttribute("data-ouro-modality");
    }
    loud.setAttribute("data-ouro-allow", "unbidden-ring");
    loud.setAttribute("data-ouro-allow-why", "a vendor's widget");
    loud.focus();
    expect(of("unbidden-ring")).toEqual([]);
    loud.blur();
    expect(of("unbidden-ring")).toEqual([]);
  });
});

describe("findThemeIssues: dark-miss", () => {
  const dark = () => {
    document.body.style.background = "#0a0a0a";
    document.body.style.color = "#f5f5f5";
  };

  it("finds a light neutral surface on a dark page, once for a nest, by its fill and the page's", () => {
    dark();
    render(`
      <div id="panel" style="background:#ffffff;width:200px;height:100px">A white panel <div style="background:#fff;width:100px;height:40px">Inside</div></div>
      <section style="background:#fbf6e8;width:300px;height:40px"><img alt="" style="width:20px;height:20px"></section>
      <textarea aria-label="Notes" style="background:#e0e0e0;width:200px;height:60px"></textarea>`);
    const issues = of("dark-miss");
    expect(issues.map(({ element, detail }) => [element, detail])).toEqual([
      ['div#panel "A white panel Inside"', "filled #ffffff on a dark page filled #0a0a0a"],
      ["section", "filled #fbf6e8 on a dark page filled #0a0a0a"],
      ['textarea "Notes"', "filled #e0e0e0 on a dark page filled #0a0a0a"],
    ]);
    expect(host.querySelector("#panel")!.getAttribute("data-ouro-check-ref")).toBe(issues[0]!.ref);
  });

  it("passes accents, controls, an inversion, translucent, dim, small, hidden, picture-filled and allowed surfaces, and surfaces on a picture", () => {
    dark();
    const box = "width:200px;height:100px";
    render(`
      <div style="background:#9af3f7;${box}">An accent</div>
      <button style="background:#ffffff;${box}">A light button</button>
      <span style="display:block;background:#f5f5f5;${box}">In the text colour</span>
      <div style="background:rgb(255 255 255 / 0.5);${box}">Translucent</div>
      <div style="background:#333;${box}">Dim</div>
      <div style="background:#fff;width:40px;height:100px">Narrow</div>
      <div style="background:#fff;width:200px;height:20px">Short</div>
      <div hidden style="background:#fff;${box}">Hidden</div>
      <div style="background:#fff url(data:image/gif;base64,R0lGODlhAQABAAAAACw=);${box}">A picture fill</div>
      <div data-ouro-allow="dark-miss" data-ouro-allow-why="a paper preview" style="background:#fff;${box}">Allowed</div>
      <svg width="200" height="100"><foreignObject width="200" height="100"><div style="background:#fff;${box}">In a picture</div></foreignObject></svg>
      <figure style="position:relative;margin:0"><img alt="" style="display:block;width:300px;height:200px"><figcaption style="position:absolute;top:10px;left:10px;background:#fff;width:200px;height:60px">A speech bubble</figcaption></figure>
      <figure style="margin:0"><img alt="" style="display:block;width:300px;height:20px"><div style="background:#fff;${box};margin-top:40px">Under a picture, not on it</div></figure>`);
    expect(of("dark-miss").map((issue) => issue.element)).toEqual(['div "Under a picture, not on it"']);
  });

  it("passes a fill traced to a token the theme gives a dark value, through var() chains, media queries, layers and nesting, and finds one with none", async () => {
    dark();
    const box = "width:200px;height:100px";
    // Another origin's stylesheet (this server under another host name) can't be read, and is left out: its rules throw,
    // whether or not it loaded.
    const other = document.createElement("link");
    other.rel = "stylesheet";
    other.href = `${location.protocol}//${location.hostname === "localhost" ? "127.0.0.1" : "localhost"}:${location.port}/test/shadcn-stock.css`;
    const loaded = new Promise((resolve) => {
      other.addEventListener("load", resolve, { once: true });
      other.addEventListener("error", resolve, { once: true });
    });
    document.head.append(other);
    try {
      await loaded;
      render(`<style>
        :root { --t-primary: #171717; --t-card: #e0e0e0; --t-wide: #e0e0e0; --t-loop-a: var(--t-loop-b); --t-loop-b: var(--t-loop-a); }
        .t-scope { --t-color-primary: var(--t-primary); }
        .dark { --t-primary: #d4d4d4; }
        @media (prefers-color-scheme: dark) { :root { --t-muted: #e5e5e5; } }
        @media (min-width: 1px) { :root { --t-wide: #e0e0e0; } }
        @supports (display: grid) { @layer t-theme { .dark { --t-layered: #e5e5e5; } } }
        .t-nest { & .dark { --t-nested: #e5e5e5; @media (min-width: 1px) { --t-deep: #e5e5e5; } } }
        @keyframes t-fade { from { opacity: 0; } }
        .t-primary { background-color: var(--t-color-primary); }
        .t-card { background: var(--t-card); }
        .t-loop { background-color: var(--t-loop-a, #e0e0e0); }
        .t-ink { color: #121212; }
      </style>
      <div class="t-nest"><div class="dark t-scope">
        <div class="t-primary t-ink" style="${box}">Through a var() chain</div>
        <div style="background:var(--t-muted, #e5e5e5);${box}">Dark in a media query</div>
        <div style="background:var(--t-layered);${box}">Dark in a layer</div>
        <div style="background:var(--t-nested);${box}">Dark in a nested rule</div>
        <div style="background:var(--t-deep);${box}">Dark in a query in a dark rule</div>
        <div style="background:var(--t-none, #e0e0e0);${box}">A token nothing declares</div>
        <div class="t-card t-ink" style="${box}">No dark value</div>
        <div style="background:var(--t-wide);${box}">A media query that isn't dark</div>
        <div class="t-loop" style="${box}">A loop with no dark value</div>
      </div></div>`);
      expect(of("dark-miss").map((issue) => issue.element)).toEqual(['div "A token nothing declares"', 'div.t-card.t-ink "No dark value"', 'div "A media query that isn\'t dark"', 'div.t-loop "A loop with no dark value"']);
    } finally {
      other.remove();
    }
  });

  it("follows a token an element's own style re-points, as Message's bubble does, and finds one that leads to no dark value", () => {
    dark();
    const box = "width:200px;height:100px";
    render(`<style>
        :root { --t-primary: #171717; }
        .dark { --t-primary: #d4d4d4; }
        .t-bubble { background-color: var(--t-bubble); }
      </style>
      <div class="dark">
        <article style="--t-bubble: var(--t-action, var(--t-primary))"><div class="t-bubble" style="${box}">Re-pointed to the theme</div></article>
        <article style="--t-bubble: #e0e0e0"><div class="t-bubble" style="${box}">Re-pointed to a fixed colour</div></article>
        <article style="--t-ring-a: var(--t-ring-b); --t-ring-b: var(--t-ring-a)"><div style="background:var(--t-ring-a, #e0e0e0);${box}">Re-pointed in a loop</div></article>
      </div>`);
    expect(of("dark-miss").map((issue) => issue.element)).toEqual(['div.t-bubble "Re-pointed to a fixed colour"', 'div "Re-pointed in a loop"']);
  });

  it("leaves a light page alone, whatever it fills, and a page with no fill of its own is white", () => {
    render(`<div style="background:#fff;width:200px;height:100px">A white panel</div>`);
    expect(of("dark-miss")).toEqual([]);
    document.body.style.background = "transparent";
    document.documentElement.style.background = "transparent";
    expect(of("dark-miss")).toEqual([]);
    document.body.style.background = "#fafafa";
    expect(of("dark-miss")).toEqual([]);
  });
});

describe("findThemeIssues: hero-dark-art", () => {
  const hero = (media: string, attrs = "") =>
    `<header data-ouro="hero"${attrs}><div><h1>Dinner, sorted</h1></div><div data-ouro-part="media">${media}</div></header>`;
  const day = '<picture><img alt="A table set for four" width="40" height="20"></picture>';

  it("finds a hero whose picture has no night art, in light mode too, named by its words", () => {
    render(`${hero(day)}${hero('<picture data-scheme="light"><img alt="" width="40" height="20"></picture>')}`);
    const issues = of("hero-dark-art");
    expect(issues.map(({ element, detail }) => [element, detail])).toEqual([
      ['header "Dinner, sorted"', "shows its day picture in dark mode too; give it night art with picture={{ light, dark }}"],
      ['header "Dinner, sorted"', "shows its day picture in dark mode too; give it night art with picture={{ light, dark }}"],
    ]);
    expect(host.querySelector("header")!.getAttribute("data-ouro-check-ref")).toBe(issues[0]!.ref);
  });

  it("passes a hero with night art, live media, words only and a picture outside the hero's frame", () => {
    render(`
      ${hero(`<picture data-scheme="light"><img alt="" width="40" height="20"></picture><picture data-scheme="dark" class="hidden"><img alt="" width="40" height="20"></picture>`)}
      ${hero('<video muted width="40" height="20"></video>')}
      ${hero('<div><picture><img alt="" width="40" height="20"></picture></div>')}
      <header data-ouro="hero"><div><h1>Words only</h1></div></header>
      <section><div data-ouro-part="media">${day}</div></section>`);
    expect(of("hero-dark-art")).toEqual([]);
  });

  it("takes no allow, even with a reason", () => {
    render(hero(day, ' data-ouro-allow="hero-dark-art" data-ouro-allow-why="a night photo already"'));
    expect(of("hero-dark-art").map((issue) => issue.element)).toEqual(['header "Dinner, sorted"']);
  });
});

describe("findThemeIssues: theme-tree", () => {
  it("finds an element that a scheme hides or reorders with no twin, named by its words", () => {
    render(`
      <button class="dark:hidden">Upgrade</button>
      <a href="/x" class="hidden dark:block contrast-more:order-2">Pricing</a>
      <p class="forced-colors:hidden">Shown to most</p>
      <ul><li class="max-sm:dark:order-first">a</li><li class="dark:order-2">b</li></ul>`);
    expect(of("theme-tree").map(({ element, detail }) => [element, detail])).toEqual([
      ['button.dark:hidden "Upgrade"', "dark:hidden changes what a screen reader reads in that scheme; pair it with a twin of the same name for the other scheme, or aria-hidden"],
      ['a.hidden.dark:block.contrast-more:order-2 "Pricing"', "dark:block contrast-more:order-2 changes what a screen reader reads in that scheme; keep the order the same in every scheme"],
      ['p.forced-colors:hidden "Shown to most"', "forced-colors:hidden changes what a screen reader reads in that scheme; pair it with a twin of the same name for the other scheme, or aria-hidden"],
      ['li.max-sm:dark:order-first "a"', "max-sm:dark:order-first changes what a screen reader reads in that scheme; keep the order the same in every scheme"],
      ['li.dark:order-2 "b"', "dark:order-2 changes what a screen reader reads in that scheme; keep the order the same in every scheme"],
    ]);
  });

  it("passes twins of one name, aria-hidden, empty and hidden elements, the opt-out and a variant that changes only looks", () => {
    render(`
      <div><picture class="dark:hidden"><img alt="Beans"></picture><picture class="hidden dark:block"><img alt="Beans"></picture></div>
      <span class="dark:hidden" aria-hidden="true">decor</span>
      <div hidden><span class="dark:hidden">gone</span></div>
      <span class="dark:hidden"></span>
      <button class="dark:hidden" data-ouro-allow="theme-tree" data-ouro-allow-why="the dark theme has its own entry point">Go</button>
      <button class="dark:bg-black dark:block contrast-more:border-2 hover:dark:text-white">Look</button>
      <i class="dark:[display:none]">x</i>`);
    expect(of("theme-tree")).toEqual([]);
  });

  it("finds a twin pair whose names differ, and a name only one scheme has", () => {
    render(`<div><b class="dark:hidden">Moon</b><b class="hidden dark:block">Sun</b></div>`);
    expect(of("theme-tree")).toHaveLength(2);
  });
});
