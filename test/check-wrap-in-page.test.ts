import { afterEach, describe, expect, it } from "vitest";
import { findWrapIssues, readHeroArt } from "@/registry/ouro/check/wrap-check";

// Ouro check's wrap rules, early-break, tall-heading, one-word-line, hard-break and narrow-heading, and the hero art that
// dark-art compares, in a real browser: for each a page that fails it and the near misses that pass, and the opt-outs.
// Text is set in a monospace font at a width in ch, so its lines fall in the same places in every browser.
// scripts/check/check.test.mts runs the whole check on their fixture pages, and dark-art across a light and a dark run.

const state = window as unknown as { __ouroCheckRef?: number };
let host: HTMLDivElement;

afterEach(() => {
  host?.remove();
  delete state.__ouroCheckRef;
  document.body.style.background = "";
  document.documentElement.style.background = "";
});

function render(html: string): HTMLDivElement {
  host = document.createElement("div");
  host.style.width = "600px";
  host.innerHTML = html;
  document.body.append(host);
  return host;
}

const mono = (size: number, width: string) => `font:${size}px/1.25 monospace;width:${width};margin:0;text-wrap:wrap`;
const of = (rule: string, options?: Parameters<typeof findWrapIssues>[0]) => findWrapIssues(options).filter((issue) => issue.rule === rule);

describe("findWrapIssues: early-break", () => {
  const at = (style = "") => `style="font:16px/1.25 monospace;width:30ch;margin:0;${style}"`;
  const words = "the words of a paragraph that is long enough to wrap onto lines";
  const found = () => of("early-break").map(({ element, detail }) => [element, detail]);

  it("finds each way a line is made to end early, once for each cause, with how many texts it touches and how to take it out", () => {
    render(`
      <h2 ${at("text-wrap:balance")}>${words}</h2>
      <p id="one" ${at("text-wrap:pretty")}>${words}</p>
      <div ${at("text-wrap:pretty")}>${words}</div>
      <p id="held" ${at()}>${words} and end on the last&nbsp;words.</p>
      <p id="nowrap" ${at()}>${words} <span style="white-space:nowrap">held as one</span></p>
      <p id="br" ${at()}>One and the same sentence goes on<br>after a break nobody asked for.</p>
      <p id="typed" ${at("white-space:pre-line")}>A sentence somebody wrapped by hand in their editor\nand then went on writing.</p>`);
    expect(found()).toEqual([
      ["text-wrap: balance", 'text-wrap: balance ends lines early in 1 text, such as h2 "the words of a paragraph that is long en…": take it off, so each line fills before the next starts'],
      ["text-wrap: pretty", 'text-wrap: pretty ends lines early in 2 texts, such as p#one "the words of a paragraph that is long en…": take it off, so each line fills before the next starts'],
      ["a no-break space between ordinary words", 'a no-break space between ordinary words ("last words.") ends lines early in 1 text, such as p#held "the words of a paragraph that is long en…": type a plain space, and keep &nbsp; for a real pair such as 8 px'],
      ["a phrase held on one line inside running text", 'a phrase held on one line inside running text ("held as one") ends lines early in 1 text, such as p#nowrap "the words of a paragraph that is long en…": let it wrap: take off white-space: nowrap, or the inline-block'],
      ["a <br> in the middle of a sentence", 'a <br> in the middle of a sentence ends lines early in 1 text, such as p#br "One and the same sentence goes onafter a…": take it out'],
      ["a new line typed in the middle of a sentence", 'a new line typed in the middle of a sentence ends lines early in 1 text, such as p#typed "A sentence somebody wrapped by hand in t…": join the lines, and let the text wrap'],
    ]);
    expect(host.querySelector("#one")!.getAttribute("data-ouro-check-ref")).toBeTruthy();
  });

  it("passes the same words left to flow", () => {
    render(`<h2 ${at()}>${words}</h2><p ${at()}>${words}</p><p ${at()}>${words} and end on the last words.</p><p ${at("white-space:pre-line")}>A sentence nobody wrapped by hand in their editor and then went on writing.</p>`);
    expect(found()).toEqual([]);
  });

  it("passes a no-break space that joins a real pair, and finds one between ordinary words, across a link too", () => {
    const pair = (text: string) => {
      render(`<p ${at()}>${words} ${text} and more</p>`);
      const held = found().length;
      host.remove();
      return held;
    };
    for (const real of ["8&nbsp;px", "page&nbsp;4", "J.&nbsp;Smith", "vitamin&nbsp;C", "Mr.&nbsp;smith", "New&nbsp;York", "iPhone&nbsp;Pro", "macOS&nbsp;Tahoe", "wide&nbsp;×&nbsp;tall", "one&nbsp;— two", "quoi&#8239;!", "<code>a&nbsp;b</code>", "晩ご飯&nbsp;食べる"]) expect(pair(real), real).toBe(0);
    for (const ordinary of ["a&nbsp;link", "the&nbsp;words", "Then&nbsp;it", "read&nbsp;<a href='#'>the guide</a>", "one&nbsp;two&nbsp;3"]) expect(pair(ordinary), ordinary).toBe(1);
  });

  it("tells a real pair from ordinary words the same way however they are held", () => {
    const holds = {
      "a no-break space": (a: string, b: string) => `${a}&nbsp;${b}`,
      nowrap: (a: string, b: string) => `<span style="white-space:nowrap">${a} ${b}</span>`,
      "inline-block": (a: string, b: string) => `<span style="display:inline-block">${a} ${b}</span>`,
    };
    const real = ["et al.", "Smith et", "van Gogh", "Ludwig van", "de Gaulle", "von Neumann", "Appendix a", "Ouro check", "Baltic herring", "8 px", "page 4", "J. Smith", "vitamin C", "New York", "iPhone Pro"];
    const ordinary = ["last words", "a link", "the end.", "Then it", "Ouro is", "have a", "the van"];
    for (const [how, hold] of Object.entries(holds)) {
      for (const [pairs, count] of [[real, 0], [ordinary, 1]] as const) {
        for (const pair of pairs) {
          const [a, b] = pair.split(" ") as [string, string];
          render(`<p ${at()}>${words} ${hold(a, b)} and more</p>`);
          expect(found().length, `${pair}, held by ${how}`).toBe(count);
          host.remove();
        }
      }
    }
  });

  it("finds a break anywhere inside a running sentence, a <br> or a typed new line, and none once the sentence is joined up", () => {
    const inside: [before: string, after: string][] = [
      ["The lines of this paragraph read on and on", "and broken here"],
      ["The lines of this paragraph read on and on,", "and broken here"],
      ["The lines of this paragraph read on and on;", "they were broken here"],
      ["The lines of this paragraph read on and on —", "broken here"],
      ["The lines of this paragraph read on and on", "— broken here"],
      ["The lines of this paragraph (which read on)", "were broken here"],
      ["The lines of this paragraph read on and on", "(and were broken here)"],
      ["The lines of this paragraph are called “long”", "“and broken” here"],
      ["The lines of this paragraph are about the", "Ouro UI kit"],
      ["The recipe for this good soup takes no more than", "20 minutes"],
      ["The whole recipe for this good soup is yours for a", "$8 share"],
      ["Before you send the page off, check it with the", "<code>pnpm check</code> command"],
      ["One and the same sentence goes on and on", "after a break nobody asked for"],
      ["The kitchen is in the big house at the end", "of the lane"],
      ["Plan the week and shop once for all of this week", "to cook with what you have"],
      ["The bread is up on the wooden shelf at the back", "in the kitchen"],
      ["The kitchen is open to all of the cooks and", "the guests who come to eat"],
      ["2 large aubergines, sliced as thin as you can,", "then salted and left to drain."],
    ];
    const outside: [before: string, after: string][] = [
      ["The lines of this paragraph come to an end.", "and the next starts here"],
      ["The lines of this paragraph “come to an end.”", "and the next starts here"],
      ["These are the things you need from the shop:", "salt and oil"],
      ["The third house along the lane, Little Barton,", "Oxfordshire"],
      ["The kitchen is open from noon on weekdays", "Closed on Mondays"],
      ["The kitchen has been open for a long time", "12 Mill Lane"],
      ["The name of the account that you sign in with", "Your email address"],
      ["Before you can sign in with a new account, sign in", "Check your email"],
      ["What the sauce in this recipe is made of", "Tomatoes, basil and oil"],
      ["Where all of your orders are sent from", "12 Mill Lane, Oxford"],
      ["You are signed in to the kitchen just now with", "Google"],
      ["2 large ripe aubergines, cut into slices (salted)", "olive oil"],
      ["400 g of ripe tomatoes, peeled and then chopped,", "olive oil"],
      ["400 g of ripe tomatoes, peeled and then chopped", "olive oil"],
      ["400 g of ripe tomatoes, peeled and then chopped", "olive oil."],
      ["What this page in the kitchen's own book is for", "It shows every order from your kitchen."],
      ["The name of the account that you sign in with", "Your email address, which we never share."],
      ["Where all of your orders are sent from", "12 Mill Lane, Oxford."],
      ["The order that you called the kitchen about", "3 late boxes"],
      ["How every one of your orders gets to you", "by post"],
      ["to buy from the shop at the end of the lane", "to cook when everyone is home"],
      ["— two dozen eggs and a whole pint of milk", "— bread and butter"],
      ["Thank you for cooking with all of us this week", "— the Spoonjoy team"],
    ];
    // A label over its value reads the same as each of these, so the check can't judge them.
    const unsure: [before: string, after: string][] = [
      ["The lines of this paragraph are written with", "Ouro UI, and broken."],
      ["The lines of this paragraph have been read for", "8 weeks, and broken."],
      ["The whole recipe for this good soup is yours for", "$8 a head."],
      ["Before you send the page off, check it with", "<code>pnpm check</code>."],
      ["Cover the bowl and leave the dough to rest until", "Monday"],
      ["The whole recipe for this good soup takes about", "20 minutes"],
      ["The whole recipe for this good soup takes between", "20 and 30 minutes"],
      ["You can keep the soup on the stove for as long as", "you like."],
      ["When the bread comes out of the oven, leave it", "on the rack to cool."],
      ["When you plan the week, shop once this Sunday", "for all of it."],
      ["The lines of this paragraph read on and on", "broken here."],
      ["The lines of this paragraph read on and on", "— the ones broken here"],
    ];
    // Reported, though each is a label over its value: the words are those of a sentence that carries on, so these take the opt-out.
    const reported: [before: string, after: string][] = [
      ["Fresh bread from the bakery in our own village", "with salted butter"],
      ["Your next delivery from the kitchen's own shop", "on Tuesday"],
      ["Your name, as all of the other cooks will see it", "you can change it later"],
    ];
    for (const [cases, count] of [[inside, 1], [outside, 0], [unsure, 0], [reported, 1]] as const) {
      for (const [before, after] of cases) {
        render(`<p ${at()}>${before}<br>${after}</p>`);
        expect(found().length, `${before}<br>${after}`).toBe(count);
        host.innerHTML = `<p ${at("white-space:pre-line")}>${before}\n${after}</p>`;
        expect(found().length, `${before} [new line] ${after}`).toBe(count);
        host.innerHTML = `<p ${at("white-space:pre-line")}>${before} ${after}</p>`;
        expect(found(), `${before} ${after}`).toEqual([]);
        host.remove();
      }
    }
  });

  it("reads an opt-out with its reason on the held words or the <br> itself", () => {
    const why = 'data-ouro-allow="early-break" data-ouro-allow-why="the poet set it so"';
    render(`
      <p ${at()}>${words} <span ${why} style="white-space:nowrap">last words</span> and more</p>
      <p ${at()}>${words} <span ${why}>last&nbsp;words</span> and more</p>
      <p ${at()}>${words}<br ${why}>and more</p>`);
    expect(found()).toEqual([]);
    host.innerHTML = host.innerHTML.replaceAll(/ data-ouro-allow-why="[^"]*"/g, "");
    expect(found()).toHaveLength(3);
  });

  it("holds one letter to the next word in a language whose typesetters do", () => {
    document.documentElement.lang = "cs";
    try {
      render(`<p ${at()}>${words} a&nbsp;slova</p>`);
      expect(found()).toEqual([]);
    } finally {
      document.documentElement.removeAttribute("lang");
    }
  });

  it("finds a phrase in an inline-block that draws nothing of its own, and passes a badge, a link, a name and a text that is all one phrase", () => {
    const phrase = (style: string, text: string, tag = "span") => {
      render(`<p ${at()}>${words} <${tag} href="#" style="${style}">${text}</${tag}></p>`);
      const held = found().length;
      host.remove();
      return held;
    };
    expect(phrase("display:inline-block", "a phrase kept whole")).toBe(1);
    expect(phrase("display:inline-block;padding:0 8px", "not yet started")).toBe(0);
    expect(phrase("display:inline-block;background:#eee", "not yet started")).toBe(0);
    expect(phrase("white-space:nowrap;padding:0 8px;background:#eee", "not yet started")).toBe(0);
    expect(phrase("white-space:nowrap", "read the guide", "a")).toBe(0);
    expect(phrase("white-space:nowrap", "New York")).toBe(0);
    render(`<p ${at()}><span style="display:inline-block">${words}</span></p>`);
    expect(found()).toEqual([]);
  });

  it("passes a <br> after a sentence, in an address or a list of short lines, and leaves a heading's to hard-break", () => {
    render(`
      <p ${at()}>One sentence that ends where it breaks.<br>and the next starts here.</p>
      <address ${at()}>The third house along the lane<br>past the mill</address>
      <p ${at()}>Salt<br>oil<br>lemon<br>parsley</p>
      <h2 ${at()}>One and the same heading goes on<br>after a break</h2>`);
    expect(found()).toEqual([]);
  });

  it("passes text on one line, a control's and the navigation's labels, code, hidden text and what an opt-out with a reason allows", () => {
    render(`
      <p style="text-wrap:pretty;width:max-content">Short words</p>
      <nav><p ${at("text-wrap:balance")}>${words}</p></nav>
      <button ${at("text-wrap:balance")}>${words}</button>
      <pre ${at("text-wrap:balance;white-space:pre-wrap")}>${words}</pre>
      <p hidden ${at("text-wrap:pretty")}>${words}</p>
      <div data-ouro-allow="early-break" data-ouro-allow-why="a verse, as its poet set it"><p ${at("text-wrap:pretty")}>${words}</p></div>
      <p data-ouro-allow="all" data-ouro-allow-why="every rule waived here" ${at("text-wrap:pretty")}>${words}</p>`);
    expect(found()).toEqual([]);
    host.insertAdjacentHTML("beforeend", `<p data-ouro-allow="early-break" ${at("text-wrap:pretty")}>${words}</p>`);
    expect(found()).toHaveLength(1);
  });

  it("reads only the lines a person sees: none past a line clamp or a box that hides its overflow", () => {
    render(`
      <p ${at("text-wrap:pretty;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:1;overflow:hidden")}>${words}</p>
      <div style="max-height:20px;overflow:hidden"><p ${at("text-wrap:pretty")}>${words}</p></div>`);
    expect(found()).toEqual([]);
    host.innerHTML = `<div style="max-height:20px;overflow:auto"><p ${at("text-wrap:pretty")}>${words}</p></div>`;
    expect(found()).toHaveLength(1);
  });
});

describe("findWrapIssues: tall-heading", () => {
  it("finds an h1 at display size that runs five lines or more, and passes four lines, a small one and an h2", () => {
    const words = (n: number) => Array.from({ length: n }, (_, i) => String.fromCharCode(97 + i).repeat(4)).join(" ");
    render(`
      <h1 style="${mono(40, "12ch")}">${words(10)}</h1>
      <h1 style="${mono(40, "12ch")}">${words(8)}</h1>
      <h1 style="${mono(20, "12ch")}">${words(10)}</h1>
      <h2 style="${mono(40, "12ch")}">${words(10)}</h2>`);
    expect(of("tall-heading").map(({ element, detail }) => [element, detail])).toEqual([
      ['h1 "aaaa bbbb cccc dddd eeee ffff gggg hhhh …"', "5 lines at 40px: aaaa bbbb / cccc dddd / eeee ffff / gggg hhhh / iiii jjjj"],
    ]);
    expect(of("tall-heading", { tallLines: 4 })).toHaveLength(2);
    // A word broken at its hyphen is named by the piece each line drew.
    host.insertAdjacentHTML("beforeend", `<h1 style="${mono(40, "10ch")}">aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii-jjjjjj</h1>`);
    expect(of("tall-heading").at(-1)!.detail).toMatch(/ \/ iiii- \/ jjjjjj$/);
  });
});

describe("findWrapIssues: one-word-line", () => {
  it("finds big text of three lines or more with one word alone on a line before its last by choice, and passes words too long to share a line and small text", () => {
    render(`
      <p style="${mono(30, "10ch")}">aa <span style="display:inline-block">bbbb cc dd</span> ee</p>
      <p style="${mono(20, "10ch")}">aa <span style="display:inline-block">bbbb cc dd</span> ee</p>
      <p style="${mono(30, "10ch")}">aa bbbbbbbbbb cc dd ee</p>
      <p style="${mono(30, "10ch")};display:grid"><span>aa <span style="display:inline-block">bbbb cc dd</span> ee</span><span>ff</span></p>
      <p style="${mono(30, "10ch")}">aa bb cc dd ee</p>
      <p style="${mono(30, "14ch")}">aaaa bbbb cc https://example.com/x dd ee</p>
      <p style="${mono(30, "10ch")}">aa bb cccc-dddd ee <span style="position:absolute;width:1px;height:1px;overflow:hidden">ff</span></p>`);
    expect(of("one-word-line").map(({ element, detail }) => [element, detail])).toEqual([['p "aa bbbb cc dd ee"', '"aa" alone on a line at 30px: aa / bbbb cc dd / ee']]);
  });
});

describe("findWrapIssues: hard-break", () => {
  it("finds a heading broken by a <br> or split into block-level line spans, and passes inline spans, one block and an icon's box", () => {
    render(`
      <h1>One line<br>and the next</h1>
      <h2><span style="display:block">When an agent</span> <span style="display:block">gets it wrong</span></h2>
      <h2><span>Inline</span> <em>spans</em></h2>
      <h2><span style="display:block">A kicker</span> and its title</h2>
      <h2><span style="display:block"><svg width="16" height="16"></svg>Icon</span><span style="display:block">Title</span></h2>
      <p>Not a heading<br>at all</p>`);
    expect(of("hard-break").map(({ element, detail }) => [element, detail])).toEqual([
      ['h1 "One lineand the next"', "a <br> breaks it by hand"],
      ['h2 "When an agent gets it wrong"', "its words are split into 2 block-level line spans"],
    ]);
  });
});

describe("findWrapIssues: narrow-heading", () => {
  it("finds a big heading that wraps under a max-width holding it to less than its column, and passes the near misses", () => {
    render(`
      <h1 style="${mono(32, "auto")};max-width:12ch">aaaa bbbb cccc dddd</h1>
      <h1 style="${mono(32, "auto")}">aaaa bbbb cccc dddd</h1>
      <h1 style="${mono(32, "auto")};max-width:12ch">aaaa</h1>
      <h2 style="${mono(20, "auto")};max-width:12ch">aaaa bbbb cccc dddd</h2>
      <div style="width:240px;padding:0 20px"><h2 style="${mono(32, "auto")};max-width:9ch">aaaa bbbb</h2></div>`);
    const issues = of("narrow-heading");
    expect(issues).toHaveLength(1);
    expect(issues[0]!.element).toBe('h1 "aaaa bbbb cccc dddd"');
    expect(issues[0]!.detail).toMatch(/^max-width \d+(\.\d+)?px holds it to \d+px of the 600px its parent gives it: aaaa bbbb \/ cccc dddd$/);
  });
});

describe("readHeroArt", () => {
  const svg = (w: number, h: number, fill: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" fill="${fill}"/></svg>`)}`;
  const decoded = async () => Promise.all([...host.querySelectorAll("img")].map((img) => img.decode().catch(() => undefined)));

  it("reads the largest picture in the first screen, marks it, and says whether the page is dark", async () => {
    render(`
      <img alt="" src="${svg(400, 100, "red")}" width="400" height="100">
      <img alt="A meadow at dawn, with Ouro and the friends of every product along a winding path" src="${svg(500, 200, "green")}" width="500" height="200">
      <img alt="Below the screen" src="${svg(600, 300, "blue")}" width="600" height="300" style="position:absolute;top:200vh">`);
    await decoded();
    const art = readHeroArt()!;
    expect(art.element).toBe('img "A meadow at dawn, with Ouro and the frie…"');
    expect(art.src).toContain("green");
    expect(art.darkPage).toBe(false);
    expect(host.querySelectorAll("img")[1]!.getAttribute("data-ouro-check-ref")).toBe(art.ref);
    document.body.style.background = "rgb(10, 10, 12)";
    expect(readHeroArt()!.darkPage).toBe(true);
    document.body.style.background = "transparent";
    document.documentElement.style.background = "rgb(250, 250, 250)";
    expect(readHeroArt()!.darkPage).toBe(false);
    document.documentElement.style.background = "transparent";
    expect(readHeroArt()!.darkPage).toBe(false);
    host.querySelectorAll("img")[1]!.alt = "";
    expect(readHeroArt({ minArea: 50000 })!.element).toBe("img");
  });

  it("leaves out a photo of the thing the page is about, as its structured data names it", async () => {
    const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const about = (data: unknown) => {
      host?.remove();
      render(`
      <script type="application/ld+json">{ not json</script>
      <script type="application/ld+json">${JSON.stringify(data)}</script>
      <img alt="Photo of soup" src="${png}" width="500" height="200">`);
    };
    const subjects: unknown[] = [
      { "@type": "Recipe", image: png },
      { "@type": "Recipe", image: [{ "@type": "ImageObject", url: png }] },
      { "@graph": [{ "@type": "ItemList", itemListElement: [{ "@type": "ListItem", item: { "@type": ["Recipe", "Thing"], image: { contentUrl: png } } }] }] },
    ];
    for (const data of subjects) {
      about(data);
      await decoded();
      expect(readHeroArt(), JSON.stringify(data)).toBeNull();
    }
    // The site's or the app's own picture is its art, a picture in another field is not the subject's, and nor is another file.
    for (const data of [{ "@type": "WebSite", image: png }, { "@type": "MobileApplication", image: png }, { "@type": "Recipe", url: png, image: "https://example.com/other.png" }, { "@type": "Recipe", image: "https://" }, null]) {
      about(data);
      await decoded();
      expect(readHeroArt()?.element, JSON.stringify(data)).toBe('img "Photo of soup"');
    }
  });

  it("finds nothing without a big picture in view, and leaves out a hidden or allowed one", async () => {
    render(`
      <img alt="Small" src="${svg(100, 100, "red")}" width="100" height="100">
      <img alt="Hidden" src="${svg(500, 200, "red")}" width="500" height="200" style="visibility:hidden">
      <div data-ouro-allow="dark-art" data-ouro-allow-why="the same art by day and night"><img alt="Allowed" src="${svg(500, 200, "red")}" width="500" height="200"></div>
      <div data-ouro-allow="dark-art"><img alt="No reason" src="${svg(400, 200, "red")}" width="400" height="200"></div>
      <div data-ouro-allow="early-break" data-ouro-allow-why="another rule"><img alt="Other rule" src="${svg(300, 250, "red")}" width="300" height="250"></div>
      <img alt="Above" src="${svg(500, 200, "red")}" width="500" height="200" style="position:absolute;top:-400px">
      <img alt="Unloaded" width="500" height="200">`);
    await decoded();
    expect(readHeroArt()!.element).toBe('img "No reason"');
    host.querySelectorAll("div")[1]!.remove();
    expect(readHeroArt()!.element).toBe('img "Other rule"');
    host.querySelectorAll("div")[1]!.remove();
    expect(readHeroArt()).toBeNull();
  });
});
