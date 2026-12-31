import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { findEyeIssues, findIconIssues, toggleMoved, togglePlace, toggleStill, watchToggle } from "@/registry/ouro/check/eye-check";

// Ouro check's rules for what people kept catching by eye, in a real browser: what fails, the near misses that pass, and
// the opt-outs. scripts/check/check.test.mts runs the whole check on their fixture pages.

const state = window as unknown as { __ouroCheckRef?: number };
let added: Element[] = [];
const size = [innerWidth, innerHeight] as const;

afterEach(() => {
  for (const el of added) el.remove();
  added = [];
  delete state.__ouroCheckRef;
  scrollTo(0, 0);
  return page.viewport(...size);
});

function render(html: string): HTMLDivElement {
  const host = document.createElement("div");
  host.innerHTML = html;
  document.body.append(host);
  added.push(host);
  return host;
}

const of = (rule: string) => findEyeIssues().filter((issue) => issue.rule === rule);
const bar = (side: string, inside = "") => `<div style="position:fixed;left:0;right:0;${side}:0;height:80px;z-index:1;background:white">${inside}</div>`;
const tall = `<div style="height:3000px"></div>`;

describe("findEyeIssues: covered-control", () => {
  it("finds a control no scroll brings out from under a bar, at the page's start and at its end", () => {
    render(`${bar("top", "Kitchen")}<div style="position:absolute;top:20px;left:40px"><button id="add" class="a b c d" data-ouro-check-ref="d1">Add a recipe to the book you keep of the week's cooking</button></div>
      ${tall}<div style="height:70px"><a id="last" href="#top" aria-label="Back to the top"></a><a href="#x">The last link</a></div>${bar("bottom", "Tabs")}`);
    scrollTo(0, 40);
    const found = of("covered-control");
    expect(found.map(({ element, detail }) => [element, detail])).toEqual([
      [`button#add.a.b.c "Add a recipe to the book you keep of the…"`, `under div "Kitchen" with the page at its start, so no scroll brings it out: leave the bar's height clear there`],
      [`a "The last link"`, `under div "Tabs" with the page at its end, so no scroll brings it out: leave the bar's height clear there`],
    ]);
    expect(document.getElementById("add")!.getAttribute("data-ouro-check-ref")).toBe(`d1 ${found[0]!.ref}`);
    expect(scrollY).toBe(40);
  });

  it("names a drawn bar, which has no text of its own to read, by its element alone", () => {
    render(`<button style="position:absolute;top:20px;left:40px">Under</button><svg style="position:fixed;left:0;top:0;width:100%;height:80px;z-index:1"><rect width="100%" height="100%" fill="white" /></svg>`);
    expect(of("covered-control").map(({ detail }) => detail)).toEqual(["under svg with the page at its start, so no scroll brings it out: leave the bar's height clear there"]);
  });

  it("passes a control that scrolls clear, one in the bar itself, one behind a dialog or a full-height panel, and one allowed with a reason", () => {
    const under = (attributes = "") => `<button style="position:absolute;top:20px;left:40px" ${attributes}>Under</button>`;
    for (const html of [
      `${bar("bottom")}<div style="height:calc(100vh - 60px)"></div><button>Scrolls clear</button>${tall}`,
      bar("top", "<button>In the bar</button>"),
      `${under()}<div role="dialog" style="position:fixed;inset:0 0 auto;height:80px;background:white"></div>`,
      `${under()}${bar("top", '<div role="listbox" style="height:80px"><div role="option">Avery Kim</div></div>')}`,
      `${under()}<div style="position:fixed;inset:0;background:white"></div>`,
      `${under('data-ouro-allow="covered-control" data-ouro-allow-why="a skip link the bar covers until focus"')}${bar("top")}`,
      `<div inert>${under()}</div>${bar("top")}`,
      `${under('style="display:none"')}`,
    ]) {
      const host = render(html);
      expect(of("covered-control"), html).toEqual([]);
      host.remove();
    }
    render(`${under('data-ouro-allow="covered-control"')}${bar("top")}`);
    expect(of("covered-control")).toHaveLength(1);
  });
});

const list = (row: string, rest = "<li>Ana Ruiz</li>") => `<ul style="list-style:none;margin:0;padding:0">${rest}${row}</ul>`;

describe("findEyeIssues: blank-row", () => {
  it("finds a row that keeps its height and draws nothing, beside rows with words", () => {
    render(list(`<li style="height:44px"><span></span></li>`));
    expect(of("blank-row").map(({ element, detail }) => [element, detail])).toEqual([["li", "keeps 44px of the list and draws nothing, beside rows that hold words: show what it holds, say why it can't, or leave it out"]]);
  });

  it("passes a placeholder, a busy list, a drawn row, a short gap and a list with no words", () => {
    const row = (inside: string, style = "") => `<li style="height:44px;${style}">${inside}</li>`;
    for (const html of [
      list(row(`<span style="display:block;height:20px;background:#ddd"></span>`)),
      list(row("", "background-image:linear-gradient(red, blue)")),
      list(row("", "border-top:1px solid")),
      `<style>.dot::before{content:"•"}</style>${list(`<li class="dot" style="height:44px"></li>`)}`,
      list(row(`<img alt="" src="data:,">`)),
      `<div aria-busy="true">${list(row(""))}</div>`,
      list(`<li style="height:12px"></li>`),
      list(`<li style="height:44px;width:20px"></li>`),
      list(row("", "visibility:hidden")),
      list(row(""), row("")),
      `<div><p>Words</p><div role="listitem" style="height:44px"></div></div>`,
    ]) {
      const host = render(html);
      expect(of("blank-row"), html).toEqual([]);
      host.remove();
    }
  });
});

const plain = "font:400 16px sans-serif;color:rgb(0, 0, 200);margin:0;text-decoration:none";

describe("findEyeIssues: heading-like-item", () => {
  it("finds a navigation's heading drawn exactly as the links under it", () => {
    render(`<nav><div><div><h2 style="${plain}">Forms</h2></div><a href="#field" aria-current="page" style="${plain};font-weight:700">Field</a><a href="#select" style="${plain}">Select</a></div></nav>`);
    expect(of("heading-like-item").map(({ element, detail }) => [element, detail])).toEqual([[`h2 "Forms"`, `drawn exactly as a "Select", so it reads as one more link: give it a weight, a size or a colour of its own`]]);
  });

  it("passes one with a look of its own, one that is a link and one with no link after it", () => {
    render(`
      <nav><h2 style="${plain};font-weight:700">Forms</h2><a href="#field" style="${plain}">Field</a></nav>
      <nav><a href="#all" style="${plain}"><h2 style="${plain}">Overlays</h2></a><h2 style="${plain}"><a href="#d">Dialog</a></h2></nav>
      <nav><a href="#x" style="${plain}">Text</a><h2 style="${plain}">After</h2></nav>
      <nav><h2 style="${plain}">Alone</h2></nav>
      <nav><h2 style="${plain}" hidden>Hidden</h2><a href="#y" style="${plain}">Lists</a></nav>`);
    expect(of("heading-like-item")).toEqual([]);
  });
});

// A picture drawn on a canvas, as a data: address.
const picture = (width: number, height: number, draw: (context: CanvasRenderingContext2D) => void) => {
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  draw(canvas.getContext("2d")!);
  return canvas.toDataURL();
};

describe("findEyeIssues: heavy-image", () => {
  it("finds a heavy file with far more pixels than it is drawn with, and passes one drawn at its size", async () => {
    const src = picture(400, 300, (context) => context.fillRect(0, 0, 400, 300));
    const show = async (style: string) => {
      const img = render(`<img alt="Harbour" style="${style}" src="${src}">`).querySelector("img")!;
      await img.decode();
      return img;
    };
    await show("width:20px;height:15px");
    await show("width:400px;height:300px");
    await show("display:none");
    const heavy = findEyeIssues({ heavyBytes: 100 }).filter(({ rule }) => rule === "heavy-image");
    expect(heavy.map(({ element, detail }) => [element, detail.replace(/\d+ KB/, "n KB")])).toEqual([["img", "a n KB file of 400×300 drawn at 20×15: offer a smaller one with srcset and sizes"]]);
    // A small file is no weight, whatever its pixels; nor is one whose size the browser doesn't say.
    expect(of("heavy-image")).toEqual([]);
    const blob = await (await fetch(src)).blob();
    const unknown = render(`<img alt="" style="width:20px;height:15px" src="${URL.createObjectURL(blob)}">`).querySelector("img")!;
    await unknown.decode();
    expect(findEyeIssues({ heavyBytes: 100 }).filter(({ rule }) => rule === "heavy-image")).toHaveLength(1);
  });
});

const ground = (context: CanvasRenderingContext2D) => {
  context.fillStyle = "#1d4e89";
  context.fillRect(0, 0, 90, 90);
  context.fillStyle = "#fff";
};
const icon = (rel: string, href: string) => {
  const link = Object.assign(document.createElement("link"), { rel, href });
  document.head.append(link);
  added.push(link);
};
const manifest = (json: unknown) => icon("manifest", URL.createObjectURL(new Blob([JSON.stringify(json)])));

describe("findIconIssues: bad-icon", () => {
  it("finds an icon that doesn't load, isn't square, is clear in its corners or is drawn to its edge", async () => {
    icon("icon", "data:image/png;base64,AAAA");
    icon("icon", "data:image/png;base64,AAAA");
    icon("apple-touch-icon", picture(90, 90, (context) => context.fillRect(20, 20, 50, 50)));
    icon("apple-touch-icon", picture(90, 90, (context) => { ground(context); context.fillRect(42, 0, 6, 90); }));
    manifest({ icons: [{ src: picture(60, 30, ground) }, { src: "http://[" }] });
    const found = await findIconIssues();
    expect(found.map(({ rule, element, detail }) => [rule, element, detail])).toEqual([
      ["bad-icon", "the tab's icon, data:", "doesn't load as a picture: publish the file, or take its link out"],
      ["bad-icon", "the home-screen icon, data:", "clear in its corners, which a phone fills in black or white: draw its ground to every edge"],
      ["bad-icon", "the home-screen icon, data:", "its art runs to the edge of a plain ground: leave a margin round it, as the icons beside it have"],
      ["bad-icon", "the manifest's icon, data:", "60×30, so it is drawn squashed or between bars: make it square"],
    ]);
  });

  it("passes a square icon with a margin, art that fills the icon or is cropped by its edge, and a page with no icons or a manifest that can't be read", async () => {
    expect(await findIconIssues()).toEqual([]);
    icon("icon", URL.createObjectURL(await (await fetch(picture(90, 90, (context) => context.fillRect(0, 0, 90, 90)))).blob()));
    icon("apple-touch-icon", picture(90, 90, (context) => { ground(context); context.fillRect(25, 25, 40, 40); }));
    icon("apple-touch-icon", picture(90, 90, (context) => { ground(context); context.fillRect(0, 0, 90, 45); }));
    icon("apple-touch-icon", picture(90, 90, (context) => { ground(context); context.fillRect(0, 30, 40, 30); }));
    icon("manifest", URL.createObjectURL(new Blob(["not json"])));
    expect(await findIconIssues()).toEqual([]);
    added.at(-1)!.remove();
    manifest({ name: "No icons" });
    expect(await findIconIssues()).toEqual([]);
  });
});

describe("togglePlace and toggleMoved: moves-under-press", () => {
  it("names how far a toggle moved once it was pressed", () => {
    const host = render(`<div style="height:0"></div><input type="checkbox" data-ouro-check-ref="e1">`);
    const before = togglePlace("e1");
    (host.firstElementChild as HTMLElement).style.height = "40px";
    expect(toggleMoved(before, togglePlace("e1"))).toEqual([{ rule: "moves-under-press", element: "itself", detail: "moves 40px down when it is pressed, out from under the pointer: keep the room for what the press adds" }]);
    const from = (x: number, y: number) => toggleMoved({ x: 50, y: 50 }, { x, y })[0]!.detail.split(" when")[0];
    expect([from(50, 20), from(80, 60), from(20, 50)]).toEqual(["moves 30px up", "moves 10px down and 30px right", "moves 30px left"]);
  });

  it("passes a toggle that stays, a control that is no toggle, one that is gone and one behind a modal", () => {
    const host = render(`<button data-ouro-check-ref="e1">Add</button><input type="radio" data-ouro-check-ref="e2"><input type="radio" hidden data-ouro-check-ref="e3"><dialog>Sure?</dialog>`);
    const place = togglePlace("e2");
    expect(toggleMoved(place, { x: place!.x + 2, y: place!.y - 2 })).toEqual([]);
    expect([togglePlace("e1"), togglePlace("e3"), togglePlace("e9")]).toEqual([null, null, null]);
    expect([toggleMoved(null, place), toggleMoved(place, null)]).toEqual([[], []]);
    host.querySelector("dialog")!.showModal();
    expect(togglePlace("e2")).toBeNull();
  });
});

describe("findEyeIssues: uneven-rows", () => {
  const long = "Olive oil, the good bottle, with a little more kept back to finish the plate, and a spoonful for the salad";
  const rows = (style: string, words = ["Lemon", "Salt", long, "Parsley", "Pasta water"]) => `<ul style="list-style:none;margin:0;padding:0;width:300px">${words.map((word) => `<li style="${style}">${word}</li>`).join("")}</ul>`;

  it("finds the row whose second line fills a set height, and says how many more", () => {
    render(rows("min-height:64px;display:flex;align-items:center"));
    const [found, ...rest] = of("uneven-rows");
    expect(rest).toEqual([]);
    expect(found!.element).toContain("Olive oil");
    expect(found!.detail).toMatch(/^\d+px from the row above it, where this list's rows are \d+px apart \(and 1 more\): give every row the same padding/);
  });

  const inEach = (html: string, layer: string) => html.replaceAll(/<li([^>]*)>([^<]*)/g, `<li$1>${layer}<span>$2</span>`);
  const picture = `<div aria-hidden="true" inert style="flex:none;width:60px;height:64px;background:#ddd"><div style="height:200px"></div></div>`;
  const layer = (fill: string) => `<span aria-hidden="true" inert style="position:absolute;inset:0;z-index:-1;background:${fill}"></span>`;

  it("counts a picture drawn in HTML, hidden from screen readers and presses, as part of its row", () => {
    const even = inEach(rows("display:flex;align-items:center;gap:8px;padding:1px 0;line-height:20px", ["Lemon", "Salt", `${long}. ${long}`, "Parsley", "Pasta water"]), picture);
    const list = render(even);
    expect(of("uneven-rows")).toEqual([]);
    list.querySelectorAll("li")[2]!.style.paddingTop = "68px";
    expect(of("uneven-rows").map(({ element }) => element)).toEqual([expect.stringContaining("Olive oil")]);
  });

  it("counts a drawn picture with a badge on it, or words read only aloud over it", () => {
    for (const extra of [
      `<b style="position:absolute;left:50px;top:4px;width:18px;height:18px;font-size:12px;line-height:18px">3</b>`,
      `<span style="position:absolute;width:1px;height:1px;overflow:hidden;white-space:nowrap">Unread</span>`,
    ]) {
      const host = render(inEach(rows("position:relative;display:flex;align-items:center;gap:8px;padding:8px 0;line-height:20px", ["Lemon", "Salt", "Oil", "Parsley", "Water"]), picture).replace(/(<li[^>]*>)(?=<div[^>]*><div[^>]*><\/div><\/div><span>Oil)/, `$1${extra}`));
      expect(host.textContent).toMatch(/Salt(3|Unread)Oil/);
      expect(of("uneven-rows"), extra).toEqual([]);
      host.querySelectorAll("li")[2]!.style.marginTop = "60px";
      expect(of("uneven-rows").map(({ element }) => element), extra).toEqual([expect.stringContaining("Oil")]);
      host.remove();
    }
  });

  it("reads rows the same with a hidden layer that draws nothing, or a tint behind the words", () => {
    render(inEach(rows("position:relative;min-height:64px;display:flex;align-items:center"), layer("none")));
    expect(of("uneven-rows").map(({ element }) => element)).toEqual([expect.stringContaining("Olive oil")]);
    for (const fill of ["none", "#def"]) {
      added.at(-1)!.remove();
      render(rows("position:relative;padding:12px 0", ["Lemon", "Salt", "Oil", "Parsley", "Water"]).replace(">Oil", `>${layer(fill)}Oil`));
      expect(of("uneven-rows")).toEqual([]);
    }
  });

  it("reads rows the same with a fill of any width behind part of their words", () => {
    const fills = (html: string) => {
      const widths = [40, 30, 0, 20, 10];
      return html.replaceAll(/<li([^>]*)>([^<]*)/g, (_, style, word) => {
        const width = widths.shift();
        return `<li${style}><span aria-hidden="true" inert style="position:absolute;inset:0 auto 0 0;width:${width}%;z-index:-1;background:#def"></span><span style="flex:1">${word}</span><span>${width}%</span>`;
      });
    };
    render(fills(rows("position:relative;display:flex;padding:12px 0", ["Lemon", "Salt", "Oil", "Parsley", "Water"])));
    expect(of("uneven-rows")).toEqual([]);
    added.at(-1)!.remove();
    render(fills(rows("position:relative;min-height:64px;display:flex;align-items:center")));
    expect(of("uneven-rows").map(({ element }) => element)).toEqual([expect.stringContaining("Olive oil")]);
  });

  it("finds one row set apart from an even list", () => {
    render(rows("padding:8px 0", ["Lemon", "Salt", "Oil", "Parsley", "Water"]).replace(">Water", ` id="far"><span style="display:block;height:60px"></span>Water`));
    expect(of("uneven-rows").map(({ detail }) => detail.includes("more)"))).toEqual([false]);
  });

  it("passes even padding, a short list, rows side by side, a divider, a line held open and rows whose extra words are cut off or read only aloud", () => {
    for (const html of [
      rows("padding:12px 0"),
      rows("min-height:64px;display:flex;align-items:center", ["Lemon", long, "Salt"]),
      rows("display:inline-block;width:30%;vertical-align:top"),
      rows("height:24px;overflow:hidden;margin-bottom:20px"),
      rows("padding:12px 0", ["Lemon", "Salt", `Oil<span style="position:absolute;width:1px;height:1px;overflow:hidden">${long}</span>`, "Parsley", "Water"]),
      rows("padding:8px 0", ["Lemon", "Salt", "Oil", "Parsley", "Water"]).replace("</li>", '</li><li role="separator" style="height:40px"></li>'),
      rows("padding:4px 0", ["", "height:80px;transform:scaleY(0.4)", "", ""].map((style) => `<img alt="" src="data:," style="display:block;width:40px;height:80px;${style}">Pal`)),
      rows("padding:8px 0", ["Lemon<p style='margin:0'>\u00a0</p>", "Salt", "Oil", "Parsley", "Water"]),
    ]) {
      const host = render(html);
      expect(of("uneven-rows"), html).toEqual([]);
      host.remove();
    }
  });
});

describe("findEyeIssues: uneven-lines", () => {
  const text = (box: string, { block = "", before = "Take the drawing, or the picture, and put", after = "on the page you are making, with room on every side of it." } = {}) => `<p style="font:16px/24px sans-serif;margin:0;width:200px;${block}">${before} ${box} ${after}</p>`;
  const tallLink = `<a href="#x" style="display:inline-flex;align-items:center;min-height:44px">the logo</a>`;

  it("finds a link made tall in a sentence, and says how far its line is from the next", () => {
    for (const html of [text(tallLink), text(tallLink.replace("the logo", "<span>the logo</span>")), text(tallLink, { block: "line-height:normal" }), text(tallLink, { before: "", after: "is the one to use on a light page" }), text(tallLink, { block: "line-height:32px" }), `<div style="display:inline-block">${text(tallLink)}</div>`, text(tallLink, { before: "<span>Take the drawing, or the picture, and put</span>", after: "" })]) {
      const host = render(html);
      const [found, ...rest] = of("uneven-lines");
      expect(rest, html).toEqual([]);
      expect(found!.element, html).toBe('a "the logo"');
      expect(found!.detail, html).toMatch(/^\d+px between its line and the next, where this text sets its lines \d+px apart: let it be as tall/);
      host.remove();
    }
  });

  it("reports a paragraph once, however many of its links are tall", () => {
    render(text(`${tallLink} and ${tallLink}`));
    expect(of("uneven-lines")).toHaveLength(1);
  });

  it("passes a link as tall as its words, one whose margins give the height back, one line, a chip, a menu, an empty line, a link on a line of its own and what is out of the flow", () => {
    for (const html of [
      text(`<a href="#x">the logo</a>`),
      text(`<a href="#x" style="display:inline-block">the logo</a>`),
      text(tallLink.replace("min-height:44px", "min-height:44px;margin:-10px 0")),
      text(tallLink, { block: "width:1200px" }),
      text(tallLink.replace("min-height:44px", "min-height:44px;background:#eee")),
      text(`${tallLink} · ${tallLink} · ${tallLink}`, { before: "", after: "" }),
      text(`<a href="#x" style="display:inline-block;height:30px;margin:-3px 0">the logo</a>`, { before: "Take the drawing.<br><br>", after: "is here" }),
      text(tallLink, { before: "Take the drawing.<br>", after: "" }),
      text(tallLink.replace("min-height:44px", "min-height:44px;box-shadow:0 0 0 1px #888")),
      text(tallLink.replace("the logo", `<span style="background:#eee">the logo</span>`)),
      text(tallLink, { block: "display:flex;flex-wrap:wrap" }),
      text(`<span style="float:left">${tallLink}</span>`),
      text(tallLink.replace("the logo", `<svg width="40" height="40"></svg>the logo`)),
    ]) {
      const host = render(html);
      expect(of("uneven-lines"), html).toEqual([]);
      host.remove();
    }
  });
});

describe("findEyeIssues: unused-width", () => {
  const words = "Small tools for people who cook, write and sail, and for the agents who help them. Each one starts with something that annoyed me for a week.";
  const layout = (section: string, beside = "") => `<header style="display:flex;justify-content:space-between"><b>Workshop</b><b>Contact</b></header><main>${section}${beside}</main>`;

  it("finds a section that stops short of the page's width with nothing beside it, on a wide screen only", async () => {
    render(layout(`<section><p style="max-width:500px">${words}</p></section>`));
    expect(of("unused-width")).toEqual([]);
    await page.viewport(1440, 900);
    const [found, ...rest] = of("unused-width");
    expect(rest).toEqual([]);
    expect(found!.detail).toMatch(/^uses \d+px of the \d+px the page fills, with nothing beside it: set its heading or a picture beside its words/);
  });

  it("passes a full section, one with a line across it, a picture or a form beside it, a centred one, an article's column and a page that is narrow throughout", async () => {
    await page.viewport(1440, 900);
    const narrow = (style = "", inside = "") => `<section style="${style}"><p style="max-width:500px">${words}</p>${inside}</section>`;
    for (const html of [
      layout(`<section><p>${words} ${words}</p></section>`),
      layout(narrow("", `<div style="border-top:1px solid"></div>`)),
      layout(narrow("position:relative", `<img alt="" src="data:," style="visibility:hidden;position:absolute;left:700px;top:0;width:500px;height:80px">`)),
      `<header style="display:flex;justify-content:space-between"><b>Workshop</b><b>Contact</b></header><main style="display:flex;gap:80px">${narrow()}<form><input aria-label="Email" style="height:80px"></form></main>`,
      layout(narrow("margin-left:450px")),
      layout(`<article>${narrow()}</article>`),
      layout(narrow().replace(words, "Short")),
      `<main>${narrow()}</main>`,
    ]) {
      const host = render(html);
      expect(of("unused-width"), html).toEqual([]);
      host.remove();
    }
  });
});

describe("findEyeIssues: idle-card", () => {
  const words = "The parts a screen is made of, with their motion and their focus done.";
  const card = (style: string, inside = words) => `<div style="${style}">${inside}</div>`;

  it("finds framed and raised boxes together that hold words and nothing to press", () => {
    render(`<div>${card("border:1px solid")}${card("border:1px solid")}</div><div>${card("box-shadow:0 1px 4px gray")}${card("box-shadow:0 1px 4px gray")}${card("box-shadow:0 1px 4px gray")}</div>`);
    expect(of("idle-card").map(({ detail }) => detail.split(":")[0])).toEqual(["one of 2 boxes that hold words and nothing to press", "one of 3 boxes that hold words and nothing to press"]);
  });

  it("passes open items, one box alone, boxes that open something or hold a picture, short labels, a conversation and a notice", () => {
    const framed = "border:1px solid";
    for (const html of [
      card("border-top:1px solid") + card("border-top:1px solid"),
      card(framed),
      card(framed, `${words} <a href="#more">More</a>`).repeat(2),
      card(framed, `${words} <svg></svg>`).repeat(2),
      `<a href="#x">${card(framed).repeat(2)}</a>`,
      card(framed, "Your laptop").repeat(2),
      card(framed) + "<p>And then?</p>" + card(framed),
      `<div role="status">${card(framed).repeat(2)}</div>`,
    ]) {
      const host = render(`<div>${html}</div>`);
      expect(of("idle-card"), html).toEqual([]);
      host.remove();
    }
  });
});

describe("watchToggle and toggleStill: still-toggle", () => {
  const press = async (html: string, change: (el: HTMLElement) => void = (el) => el.click()) => {
    const host = render(html);
    const el = host.querySelector<HTMLElement>("[data-ouro-check-ref]")!;
    // A transition starts only from a style the page has drawn.
    el.getAnimations({ subtree: true });
    watchToggle("e1");
    change(el);
    for (let frame = 0; frame < 12; frame++) await new Promise(requestAnimationFrame);
    host.remove();
    return toggleStill().map(({ rule }) => rule);
  };
  const flip = `onclick="this.setAttribute('aria-checked', this.getAttribute('aria-checked') !== 'true')"`;
  const box = (inside = "", attributes = flip) => `<button role="checkbox" aria-checked="false" data-ouro-check-ref="e1" ${attributes}>${inside}Lemon</button>`;

  it("finds a drawn checkbox that changes at once, whether a role or a hidden input, and one whose only motion is its press", async () => {
    expect(await press(box())).toEqual(["still-toggle"]);
    expect(await press(`<label><input type="checkbox" style="opacity:0" data-ouro-check-ref="e1"><span>Salt</span></label>`)).toEqual(["still-toggle"]);
    expect(await press(`<span><input type="checkbox" style="appearance:none" data-ouro-check-ref="e1"></span>`)).toEqual(["still-toggle"]);
    expect(await press(`<style>.scales{transition:scale 40ms}.scales[aria-checked=true]{scale:0.9}</style>${box("", `class="scales" ${flip}`)}`)).toEqual(["still-toggle"]);
  });

  it("passes a mark that fades, a script that moves it, a press that changes nothing, the browser's own box, a plain button and a page that never had one", async () => {
    expect(await press(`<style>.mark{opacity:0;transition:opacity 40ms}[aria-checked=true] .mark{opacity:1}</style>${box('<i class="mark">✓</i>')}`)).toEqual([]);
    expect(await press(`<style>@keyframes draw{from{opacity:0}}[aria-checked=true] .mark{animation:draw 40ms}</style>${box('<i class="mark">✓</i>')}`)).toEqual([]);
    expect(await press(box("<i>✓</i>"), (el) => {
      el.click();
      let frame = 0;
      const step = () => { el.querySelector("i")!.style.opacity = String(frame / 8); if (frame++ < 8) requestAnimationFrame(step); };
      step();
    })).toEqual([]);
    expect(await press(box("", ""))).toEqual([]);
    expect(await press(`<input type="checkbox" data-ouro-check-ref="e1">`)).toEqual([]);
    expect(await press(`<button data-ouro-check-ref="e1">Add</button>`)).toEqual([]);
    watchToggle("e9");
    expect(toggleStill()).toEqual([]);
  });
});
