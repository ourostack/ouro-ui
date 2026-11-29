import { describe, expect, it } from "vitest";
import { parseMarkdown, safeHref, type MarkdownBlock } from "@/registry/ouro/lib/ouro/parse-markdown";

const text = (value: string) => ({ type: "text", text: value });
const paragraph = (...children: unknown[]) => ({ type: "paragraph", children });
/** The first block's runs, for inline cases. */
const runs = (source: string) => (parseMarkdown(source)[0] as Extract<MarkdownBlock, { type: "paragraph" }>).children;

describe("safeHref", () => {
  it("opens only http, https and mailto addresses", () => {
    expect(safeHref("https://example.com/a?b=1")).toBe("https://example.com/a?b=1");
    expect(safeHref(" http://example.com ")).toBe("http://example.com");
    expect(safeHref("mailto:ana@example.com")).toBe("mailto:ana@example.com");
    for (const unsafe of ["javascript:alert(1)", "JAVASCRIPT:alert(1)", "data:text/html,hi", "vbscript:x", "file:///etc/passwd", "/recipes", "recipes/roast.md", "#top", ""]) {
      expect(safeHref(unsafe)).toBeUndefined();
    }
  });
});

describe("parseMarkdown", () => {
  it("reads headings, paragraphs, quotes, rules and fenced code", () => {
    expect(parseMarkdown("# Dinners\n\nThree for Thursday.\nAll quick.\n\n> Ask Ana first.\n> She cooks.\n\n---\n\n```ts\nconst n = 3;\n```\n### Notes ###")).toEqual([
      { type: "heading", depth: 1, children: [text("Dinners")] },
      paragraph(text("Three for Thursday."), { type: "break" }, text("All quick.")),
      { type: "quote", children: [paragraph(text("Ask Ana first."), { type: "break" }, text("She cooks."))] },
      { type: "rule" },
      { type: "code", language: "ts", code: "const n = 3;", open: false },
      { type: "heading", depth: 3, children: [text("Notes")] },
    ]);
    expect(parseMarkdown("~~~\nraw <b>\n~~~")).toEqual([{ type: "code", language: "", code: "raw <b>", open: false }]);
    expect(parseMarkdown("#hashtag, not a heading")).toEqual([paragraph(text("#hashtag, not a heading"))]);
    expect(parseMarkdown("\r\n\r\nWindows lines\r\n")).toEqual([paragraph(text("Windows lines"))]);
    expect(parseMarkdown("")).toEqual([]);
  });

  it("reads ordered and bulleted lists, with nesting, numbering and several paragraphs in an item", () => {
    expect(parseMarkdown("- Roast squash\n- Leek tart\n  - with salad\n- Dal")).toEqual([
      {
        type: "list",
        ordered: false,
        start: 1,
        items: [
          [paragraph(text("Roast squash"))],
          [paragraph(text("Leek tart")), { type: "list", ordered: false, start: 1, items: [[paragraph(text("with salad"))]] }],
          [paragraph(text("Dal"))],
        ],
      },
    ]);
    expect(parseMarkdown("3. Chop\n4. Fry\n\n   Until golden.\n5) Serve")).toEqual([
      { type: "list", ordered: true, start: 3, items: [[paragraph(text("Chop"))], [paragraph(text("Fry")), paragraph(text("Until golden."))]] },
      { type: "list", ordered: true, start: 5, items: [[paragraph(text("Serve"))]] },
    ]);
    // A line that is not indented carries on the item's paragraph; a blank line before unindented text ends the list.
    expect(parseMarkdown("* One\ncarried on\n\nAfter.")).toEqual([
      { type: "list", ordered: false, start: 1, items: [[paragraph(text("One"), { type: "break" }, text("carried on"))]] },
      paragraph(text("After.")),
    ]);
    // A blank line between items keeps one list; another marker starts a new one.
    expect(parseMarkdown("- a\n\n- b\n+ c")).toEqual([
      { type: "list", ordered: false, start: 1, items: [[paragraph(text("a"))], [paragraph(text("b"))]] },
      { type: "list", ordered: false, start: 1, items: [[paragraph(text("c"))]] },
    ]);
    expect(parseMarkdown("-\n- x\n")).toEqual([{ type: "list", ordered: false, start: 1, items: [[], [paragraph(text("x"))]] }]);
  });

  it("reads a table with its alignments, its cells' runs and a cell's escaped pipe", () => {
    expect(parseMarkdown("| Dinner | Time | Oven |\n|:--|:-:|--:|\n| **Dal** | 30 min | no |\n| a \\| b | 45 |\nAfter")).toEqual([
      {
        type: "table",
        align: ["start", "center", "end"],
        header: [[text("Dinner")], [text("Time")], [text("Oven")]],
        rows: [
          [[{ type: "strong", children: [text("Dal")] }], [text("30 min")], [text("no")]],
          [[text("a | b")], [text("45")], []],
        ],
      },
      paragraph(text("After")),
    ]);
    expect(parseMarkdown("a | b\n--|--\n1 | 2")).toEqual([{ type: "table", align: [undefined, undefined], header: [[text("a")], [text("b")]], rows: [[[text("1")], [text("2")]]] }]);
    // A delimiter row whose cells don't match the header's is a paragraph.
    expect(parseMarkdown("a | b\n--|--|--")[0]!.type).toBe("paragraph");
  });

  it("reads bold, italic, strikethrough, code, links and line breaks", () => {
    expect(runs("**bold** *it* _it_ __bold__ ~~gone~~ `x`")).toEqual([
      { type: "strong", children: [text("bold")] },
      text(" "),
      { type: "em", children: [text("it")] },
      text(" "),
      { type: "em", children: [text("it")] },
      text(" "),
      { type: "strong", children: [text("bold")] },
      text(" "),
      { type: "del", children: [text("gone")] },
      text(" "),
      { type: "code", text: "x" },
    ]);
    expect(runs("***both***")).toEqual([{ type: "strong", children: [{ type: "em", children: [text("both")] }] }]);
    expect(runs("**see *this* one**")).toEqual([{ type: "strong", children: [text("see "), { type: "em", children: [text("this")] }, text(" one")] }]);
    expect(runs("`` a `b` c ``")).toEqual([{ type: "code", text: "a `b` c" }]);
    expect(runs("[the recipe](https://example.com/dal \"Dal\") and <https://example.com/x>")).toEqual([
      { type: "link", href: "https://example.com/dal", children: [text("the recipe")] },
      text(" and "),
      { type: "link", href: "https://example.com/x", children: [text("https://example.com/x")] },
    ]);
    expect(runs("line one  \nline two\\\nthree")).toEqual([text("line one"), { type: "break" }, text("line two"), { type: "break" }, text("three")]);
    expect(runs("\\*not em\\* and \\_ and \\q")).toEqual([text("*not em* and _ and \\q")]);
  });

  it("finds a bare address in a sentence, leaving its closing marks outside", () => {
    expect(runs("See https://example.com/a_(b). Then go.")).toEqual([
      text("See "),
      { type: "link", href: "https://example.com/a_(b)", children: [text("https://example.com/a_(b)")] },
      text(". Then go."),
    ]);
    expect(runs("(at https://example.com/x)")).toEqual([text("(at "), { type: "link", href: "https://example.com/x", children: [text("https://example.com/x")] }, text(")")]);
    expect(runs("myhttps://example.com")).toEqual([text("myhttps://example.com")]);
    expect(runs('src="https://example.com/a.png" and \'https://example.com/b\'')).toEqual([text('src="https://example.com/a.png" and \'https://example.com/b\'')]);
    expect(runs("*https://example.com/c*")).toEqual([{ type: "em", children: [{ type: "link", href: "https://example.com/c", children: [text("https://example.com/c")] }] }]);
  });

  it("leaves raw HTML, unsafe links and images as words, so nothing is fetched or run", () => {
    expect(runs("<script>alert(1)</script> <b>hi</b>")).toEqual([text("<script>alert(1)</script> <b>hi</b>")]);
    expect(runs("[click](javascript:alert(1)) [rel](/recipes)")).toEqual([text("click"), text(" "), text("rel")]);
    expect(runs("![a dal](https://example.com/dal.png) ![](https://example.com/x.png) ![x](data:image/png;base64,AA)")).toEqual([
      { type: "link", href: "https://example.com/dal.png", children: [text("a dal")] },
      text(" "),
      { type: "link", href: "https://example.com/x.png", children: [text("https://example.com/x.png")] },
      text(" "),
      text("x"),
    ]);
  });

  it("keeps a reply steady while it streams: an open fence is code, an open mark is text", () => {
    expect(parseMarkdown("Here:\n\n```py\nprint(1)\nprint(")).toEqual([paragraph(text("Here:")), { type: "code", language: "py", code: "print(1)\nprint(", open: true }]);
    expect(runs("Three **quick")).toEqual([text("Three **quick")]);
    expect(runs("Use `npm")).toEqual([text("Use `npm")]);
    expect(runs("A ~~half")).toEqual([text("A ~~half")]);
    expect(runs("See [the rec")).toEqual([text("See [the rec")]);
    expect(runs("See [the recipe](https://exa")).toEqual([text("See [the recipe]("), { type: "link", href: "https://exa", children: [text("https://exa")] }]);
  });

  it("reads emphasis as CommonMark does at a word's edges", () => {
    expect(runs("snake_case_name and 2*3*4")).toEqual([text("snake_case_name and 2"), { type: "em", children: [text("3")] }, text("4")]);
    expect(runs("a * b * c and ** not")).toEqual([text("a * b * c and ** not")]);
    expect(runs("*a *b*")).toEqual([text("*a "), { type: "em", children: [text("b")] }]);
    expect(runs("*a **b** c*")).toEqual([{ type: "em", children: [text("a "), { type: "strong", children: [text("b")] }, text(" c")] }]);
    expect(runs("~one~ ~~~three~~~")).toEqual([text("~one~ ~~~three~~~")]);
    expect(runs("**two\n\nparagraphs**")).toEqual([text("**two")]);
  });
});
