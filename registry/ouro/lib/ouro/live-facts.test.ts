import { describe, expect, it } from "vitest";

import { settleHtml, since, until, type LiveFact } from "@/registry/ouro/lib/ouro/live-facts";

const page = `<main><h1>Drift</h1>
<p data-ouro-until="app-store 1.2">This is <b>1.2</b>, on its way.</p>
<p data-ouro-since="app-store 1.2">Split a bill in one tap.</p>
<p>Out now: <span data-ouro-fact="app-store">1.0</span>.</p></main>`;
const settled = (version: LiveFact) => settleHtml(page, { "app-store": version });
/** What it throws, read whole: `toThrow("…")` passes when the thrown value is undefined. */
const thrown = (html: string, facts: Record<string, LiveFact>) => {
  try {
    return settleHtml(html, facts);
  } catch (error) {
    return String(error);
  }
};

describe("settleHtml", () => {
  it("keeps a for-now line until its version is out, then takes it away and shows what came", () => {
    expect(settled("1.1")).toContain("on its way");
    expect(settled("1.1")).not.toContain("Split a bill");
    for (const out of ["1.2", "1.2.1", "1.10", "v2", "10.0", " 1.2\n"]) {
      expect(settled(out)).not.toContain("on its way");
      expect(settled(out)).toContain("Split a bill");
    }
    expect(settled("1.2")).toContain(`Out now: <span data-ouro-fact="app-store" data-ouro-read>1.2</span>.`);
  });

  it("marks each line it keeps, once however often it runs, and leaves the rest of the page as it was", () => {
    const once = settled("1.1");
    expect(once.match(/data-ouro-read/g)).toHaveLength(2);
    expect(settleHtml(once, { "app-store": "1.1" })).toBe(once);
    expect(settleHtml("<p>Plain</p>", {})).toBe("<p>Plain</p>");
  });

  it("says nothing it can't know when the source didn't answer, or gave no version to compare", () => {
    expect(settled(null)).toBe("<main><h1>Drift</h1>\n\n\n<p>Out now: .</p></main>");
    expect(settled(true)).not.toMatch(/on its way|Split a bill/);
    for (const unclear of ["spring edition", "1.2-beta", "build 1.2", ""]) expect(settled(unclear)).not.toMatch(/on its way|Split a bill/);
    expect(settleHtml(`<p data-ouro-since="listed">x</p><b data-ouro-fact="listed">1.0</b>`, { listed: "" })).toBe("");
  });

  it("removes a line with the same tag inside it, a picture, and one line inside another", () => {
    const facts = { listed: true };
    expect(settleHtml(`a<div data-ouro-until=listed><div>x</div><br><img src="a>b"></div>b`, facts)).toBe("ab");
    expect(settleHtml(`a<img alt="Soon" data-ouro-until='listed'>b`, facts)).toBe("ab");
    expect(settleHtml(`<ul data-ouro-since="listed"><li data-ouro-until="listed">x</li><li>y</li></ul>`, facts)).toBe(`<ul data-ouro-since="listed" data-ouro-read><li>y</li></ul>`);
    expect(settleHtml(`a<my-link data-ouro-until="listed"><link-card>x</link-card></my-link>b`, facts)).toBe("ab");
  });

  it("settles nothing inside a line it takes away or fills in", () => {
    expect(settleHtml(`a<div data-ouro-until="listed"><p data-ouro-until="listed">x</p>y</div>b`, { listed: true })).toBe("ab");
    expect(settleHtml(`<p data-ouro-fact=" app ">old <b data-ouro-since="app">x</b></p>`, { app: "1.2" })).toBe(`<p data-ouro-fact=" app " data-ouro-read>1.2</p>`);
  });

  it("reads tags only, not comments, scripts or another attribute's words", () => {
    const html = `<!-- <p data-ouro-until="gone"> --><script>"<p data-ouro-until='gone'>"</script ><style>/* <p data-ouro-until="gone"> */</style><p title="data-ouro-until=gone">x</p>`;
    expect(settleHtml(html, {})).toBe(html);
  });

  it("settles the page's own title, and what follows a comment or a tag that only starts like a script", () => {
    expect(settleHtml(`<title data-ouro-until="listed">Soon</i> in <b></title><!-- a --!><p data-ouro-until="listed">x</p><script-card></script-card><p data-ouro-until="listed">y</p><script></script>`, { listed: true })).toBe("<!-- a --!><script-card></script-card><script></script>");
  });

  it("reads a rule written with spaces or capitals, and marks the tag at its own end", () => {
    const facts = { listed: false };
    expect(settleHtml(`<p data-ouro-until = "listed">x</p>`, { listed: true })).toBe("");
    expect(settleHtml(`<p DATA-OURO-UNTIL="listed">x</p>`, { listed: true })).toBe("");
    expect(settleHtml(`<img alt="a>b" data-ouro-until="listed">`, facts)).toBe(`<img alt="a>b" data-ouro-until="listed" data-ouro-read>`);
    expect(settleHtml(`<img data-ouro-until="listed" />`, facts)).toBe(`<img data-ouro-until="listed" data-ouro-read/>`);
  });

  it("escapes the value it fills in", () => {
    expect(settleHtml(`<b data-ouro-fact="name"></b>`, { name: "<i>&" })).toBe(`<b data-ouro-fact="name" data-ouro-read>&lt;i&gt;&amp;</b>`);
  });

  it("fails today for a page that could not be settled on the day", () => {
    const says = (what: string, fix: string) => `Error: [ouro-ui] live-facts: ${what}. Fix: ${fix}.`;
    const wrong = `write "app-store" or "app-store 1.2"`;
    const unclosed = says(`<li data-ouro-until="listed"> has no clear end`, "give it and everything inside it closing tags");
    expect(thrown(`<ul><li data-ouro-until="listed">x<li>y</ul>`, { listed: false })).toBe(unclosed);
    expect(thrown(`<ul><li data-ouro-until="listed">x`, { listed: false })).toBe(unclosed);
    expect(thrown(`<p data-ouro-until="listed">x</p>`, {})).toBe(says(`the page uses "listed", which was not given`, `pass { "listed": … } from its source`));
    expect(thrown(`<p data-ouro-until="listed soon">x</p>`, { listed: false })).toBe(says(`"listed soon" is not a fact, or a fact and a version`, wrong));
    expect(thrown(`<p data-ouro-until>x</p>`, { listed: false })).toBe(says(`"" is not a fact, or a fact and a version`, wrong));
    expect(thrown(`<div data-ouro-until="listed"/>Old.`, { listed: true })).toBe(says(`<div data-ouro-until="listed"/> is not closed in HTML by its slash`, "give it an end tag"));
    expect(thrown(`<img data-ouro-fact="listed">`, { listed: "1.2" })).toBe(says(`<img data-ouro-fact="listed"> holds no text to fill in`, "put data-ouro-fact on an element with an end tag, such as a span"));
    expect(thrown(`<p data-ouro-fact="listed 1.2">x</p>`, { listed: "1.2" })).toBe(says(`data-ouro-fact="listed 1.2" names more than a fact`, "write the fact's name alone"));
  });
});

describe("until and since", () => {
  it("give the line's attributes while it is true, and null when it isn't or nobody knows", () => {
    expect(until("listed", { listed: false })).toEqual({ "data-ouro-read": "listed" });
    expect(since("listed", { listed: false })).toBeNull();
    expect(until("listed", { listed: "1.0" })).toBeNull();
    expect(since("listed", { listed: "1.0" })).toEqual({ "data-ouro-read": "listed" });
    expect(since(" listed  1.2 ", { listed: "1.2" })).toEqual({ "data-ouro-read": " listed  1.2 " });
    expect([until("listed", { listed: null }), since("listed", { listed: null })]).toEqual([null, null]);
  });
});
