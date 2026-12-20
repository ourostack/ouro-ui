import { describe, expect, it } from "vitest";
import { parseMarkdown, safeHref, type MarkdownBlock } from "@/registry/ouro/lib/ouro/parse-markdown";

const text = (value: string) => ({ type: "text", text: value });
const paragraph = (...children: unknown[]) => ({ type: "paragraph", children });
/** The first block's runs, for inline cases. */
const runs = (source: string) => (parseMarkdown(source)[0] as Extract<MarkdownBlock, { type: "paragraph" }>).children;

/**
 * The text `parse` reads through strings' and patterns' own methods: what each call scans, from where it starts to what it
 * finds or to the end of the string, or what it returns. It grows with the work a parse does, on any runner.
 */
function parserWork(parse: () => void): number {
  type Method = (...args: unknown[]) => unknown;
  type Read = (self: never, args: unknown[], result: unknown) => number;
  const whole: Read = (self: string) => self.length;
  // A pattern reads from where it starts (the string's start, or its lastIndex when it is global or sticky) to the end of
  // its match, or to the string's end when nothing matches.
  const fromStart = (self: RegExp, args: unknown[], lastIndex: number, result: unknown) => {
    const begin = self.global || self.sticky ? lastIndex : 0;
    const match = result as RegExpExecArray | boolean | null;
    if (match === null || match === false) return String(args[0]).length - begin;
    return (match === true ? self.lastIndex || String(args[0]).length : match.index + match[0].length) - begin;
  };
  const strings = String.prototype as unknown as Record<string, Method>;
  const patterns = RegExp.prototype as unknown as Record<string, Method>;
  const reads: [Record<string, Method>, string, Read][] = [
    [strings, "slice", (_, __, result) => (result as string).length],
    [strings, "substring", (_, __, result) => (result as string).length],
    [strings, "indexOf", (self: string, args, result) => ((result as number) < 0 ? self.length : (result as number) + String(args[0]).length) - Math.max(0, Number(args[1] ?? 0))],
    [strings, "lastIndexOf", (self: string, args, result) => Math.min(self.length, Number(args[1] ?? self.length)) - Math.max(0, result as number)],
    [strings, "includes", (self: string, args) => self.length - Math.max(0, Number(args[1] ?? 0))],
    [strings, "startsWith", (_, args) => String(args[0]).length],
    [strings, "endsWith", (_, args) => String(args[0]).length],
    ...["trim", "trimStart", "trimEnd", "replace", "replaceAll", "split", "match", "search", "repeat"].map((method): [Record<string, Method>, string, Read] => [strings, method, whole]),
    [patterns, "exec", whole],
    [patterns, "test", whole],
  ];
  let work = 0;
  let inside = false;
  const originals = reads.map(([owner, method]) => owner[method]!);
  reads.forEach(([owner, method, read], index) => {
    const original = originals[index]!;
    owner[method] = function (this: never, ...args: unknown[]) {
      // Calls a counted call makes (replace runs exec) are part of its own read.
      if (inside) return original.apply(this, args);
      inside = true;
      try {
        const lastIndex = owner === patterns ? (this as RegExp).lastIndex : 0;
        const result = original.apply(this, args);
        work += owner === patterns ? fromStart(this as RegExp, args, lastIndex, result) : read(this, args, result);
        return result;
      } finally {
        inside = false;
      }
    };
  });
  try {
    parse();
  } finally {
    reads.forEach(([owner, method], index) => (owner[method] = originals[index]!));
  }
  return work;
}

describe("safeHref", () => {
  it("opens only http, https and mailto addresses", () => {
    expect(safeHref("https://example.com/a?b=1")).toBe("https://example.com/a?b=1");
    // As the browser reads it: a host gets its slash, and a scheme its lower case.
    expect(safeHref(" http://example.com ")).toBe("http://example.com/");
    expect(safeHref("HTTPS://Example.com/A")).toBe("https://example.com/A");
    expect(safeHref("mailto:ana@example.com")).toBe("mailto:ana@example.com");
    // A scheme without its slashes would open a path on the app's own site.
    for (const unsafe of ["javascript:alert('https://x.example')", "x https://example.com", "javascript:alert(1)", "JAVASCRIPT:alert(1)", "data:text/html,hi", "vbscript:x", "file:///etc/passwd", "/recipes", "recipes/roast.md", "#top", "", "https:/api/logout", "https:api", "//example.com", "http://[bad", " java\tscript:x"]) {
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

  it("reads each mark, address and block right up to its edges", () => {
    expect(runs("~~a~~~")).toEqual([text("~~a~~~")]);
    expect(runs("**a*")).toEqual([text("**a*")]);
    expect(runs("`a `")).toEqual([{ type: "code", text: "a " }]);
    expect(runs("` a`")).toEqual([{ type: "code", text: " a" }]);
    expect(runs("a_b_")).toEqual([text("a_b_")]);
    expect(runs("HTTPS://x.example and https://x.example/a)b")).toEqual([
      { type: "link", href: "https://x.example/", children: [text("HTTPS://x.example")] },
      text(" and "),
      { type: "link", href: "https://x.example/a)b", children: [text("https://x.example/a)b")] },
    ]);
    for (const target of ["https://x.example/a(bc)d", "https://x.example  \"T\"", "https://x.example 'Title'", "https://x.example \"T\" "]) {
      expect(runs(`[a](${target})`)).toEqual([{ type: "link", href: target.startsWith("https://x.example/") ? target : "https://x.example/", children: [text("a")] }]);
    }
    expect(runs("<http://x.example> or http://y.example")).toEqual([
      { type: "link", href: "http://x.example/", children: [text("http://x.example")] },
      text(" or "),
      { type: "link", href: "http://y.example/", children: [text("http://y.example")] },
    ]);
    expect(runs("(https://x.example/a(b))")).toEqual([text("("), { type: "link", href: "https://x.example/a(b)", children: [text("https://x.example/a(b)")] }, text(")")]);
    expect(runs("[a]x(https://y.example)")).toEqual([text("[a]x("), { type: "link", href: "https://y.example/", children: [text("https://y.example")] }, text(")")]);
    expect(runs("[a](https://x.example/a<b)")).toEqual([{ type: "link", href: "https://x.example/a%3Cb", children: [text("a")] }]);
    expect(parseMarkdown("a | b\n--|-- x")[0]!.type).toBe("paragraph");
    expect(parseMarkdown("  ***")).toEqual([{ type: "rule" }]);
    expect(parseMarkdown("-\ta")).toEqual([{ type: "list", ordered: false, start: 1, items: [[paragraph(text("a"))]] }]);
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
    expect(runs("See [the recipe](https://exa")).toEqual([text("See [the recipe]("), { type: "link", href: "https://exa/", children: [text("https://exa")] }]);
  });

  it("holds a streaming table's header until its delimiter row ends, then shows each row as it arrives, its header and alignment never changing", () => {
    const before = "Three dinners:\n\n";
    const head = "| Dinner | Time | Oven |\n|:--|--:|:-:|\n";
    const rows = "| Roast squash | 35 min | 200°C |\n| Dal | 30 min | no |\n";
    const reply = `${before}${head}${rows}\nAna said no mushrooms.`;
    // Until the delimiter row's line ends, only the words before the table: its header never shows as a line of pipes,
    // and a column's alignment never changes as the delimiter row arrives.
    for (let length = before.length; length < before.length + head.length; length++) {
      expect(parseMarkdown(reply.slice(0, length), { streaming: true }), reply.slice(0, length)).toEqual(parseMarkdown(before));
    }
    // From then on the table shows, with the header and alignment it ends with, and each row as it arrives.
    const whole = parseMarkdown(reply).find((block) => block.type === "table") as Extract<MarkdownBlock, { type: "table" }>;
    let shown = 0;
    for (let length = before.length + head.length; length <= before.length + head.length + rows.length; length++) {
      const table = parseMarkdown(reply.slice(0, length), { streaming: true }).at(-1) as Extract<MarkdownBlock, { type: "table" }>;
      expect([table.type, table.header, table.align], reply.slice(0, length)).toEqual(["table", whole.header, whole.align]);
      expect(table.rows.length).toBeGreaterThanOrEqual(shown);
      shown = table.rows.length;
    }
    expect(shown).toBe(2);
    // The lines before a header still arriving show as they are, each on its own line.
    expect(parseMarkdown("a\nb\n| x", { streaming: true })).toEqual(parseMarkdown("a\nb"));
    // A delimiter row with no pipe of its own yet is still a header arriving.
    expect(parseMarkdown("a | b\n-", { streaming: true })).toEqual([]);
    // A line with a pipe shows once the next line proves it no table, and a run that is no table shows.
    expect(parseMarkdown("x | y\nmore", { streaming: true })).toEqual(parseMarkdown("x | y\nmore"));
    expect(parseMarkdown("| a | b |\n| c |\n| d |", { streaming: true })).toEqual(parseMarkdown("| a | b |\n| c |\n| d |"));
    // Only the last line can be a delimiter row so far; one with a row after it is no table's.
    expect(parseMarkdown("-", { streaming: true })).toEqual(parseMarkdown("-"));
    expect(parseMarkdown("| a |\n-\n| b |", { streaming: true })).toEqual(parseMarkdown("| a |\n-\n| b |"));
    // A line is a delimiter row so far only if it is all dashes, colons, pipes and spaces, and only at the very end.
    expect(parseMarkdown("a | b\nword -", { streaming: true })).toEqual(parseMarkdown("a | b\nword -"));
    expect(parseMarkdown("a | b\n- c", { streaming: true })).toEqual(parseMarkdown("a | b\n- c"));
    expect(parseMarkdown("| a | b |\n--\n| c", { streaming: true })).toEqual(parseMarkdown("| a | b |\n--"));
    // A rule or a list item arriving at the end is no table.
    expect(parseMarkdown("a\n\n---", { streaming: true })).toEqual(parseMarkdown("a\n\n---"));
    expect(parseMarkdown("a\n\n- b", { streaming: true })).toEqual(parseMarkdown("a\n\n- b"));
  });

  it("keeps a mark that is still open in the last paragraph out of the words while it streams, so they don't move when it closes", () => {
    const streamed = (source: string) => (parseMarkdown(source, { streaming: true }).at(-1) as Extract<MarkdownBlock, { type: "paragraph" }>).children;
    const strong = (value: string) => ({ type: "strong", children: [text(value)] });
    // The words show without the open mark, and closed they are the same words, marked.
    expect(streamed("All three take **under 40 min")).toEqual([text("All three take under 40 min")]);
    expect(streamed("All three take **under 40 minutes** and")).toEqual([text("All three take "), strong("under 40 minutes"), text(" and")]);
    expect(streamed("A ~~half")).toEqual([text("A half")]);
    expect(streamed("Use `npm")).toEqual([text("Use npm")]);
    expect(streamed("Use ``npm ` i")).toEqual([text("Use npm ` i")]);
    expect(streamed("a *b")).toEqual([text("a b")]);
    expect(streamed("a _b")).toEqual([text("a b")]);
    // Every mark still open in the last paragraph, inner and outer.
    expect(streamed("**a *b")).toEqual([text("a b")]);
    expect(streamed("**a** and *b")).toEqual([strong("a"), text(" and b")]);
    // What is no opener stays: a mark before a space, one inside a word, an escaped one, and one in an earlier paragraph.
    expect(streamed("a * b")).toEqual([text("a * b")]);
    expect(streamed("snake_case")).toEqual([text("snake_case")]);
    expect(streamed("a \\*b")).toEqual([text("a *b")]);
    expect(streamed("**a\n\nb")).toEqual([text("b")]);
    expect((parseMarkdown("**a\n\nb", { streaming: true })[0] as Extract<MarkdownBlock, { type: "paragraph" }>).children).toEqual([text("**a")]);
    expect(streamed("x\n\n**a")).toEqual([text("a")]);
    // Openers and closers: a mark before a space opens nothing and one after a space closes nothing, `~` takes two, `__` is
    // one mark, a star closes before a word, and a mark at the very end opens nothing.
    expect(streamed("*a *b")).toEqual([text("a b")]);
    expect(streamed("a *")).toEqual([text("a *")]);
    expect(streamed("a ~b")).toEqual([text("a ~b")]);
    expect(streamed("a __b")).toEqual([text("a b")]);
    expect(streamed("*a*b")).toEqual([{ type: "em", children: [text("a")] }, text("b")]);
    // A closer closes its kind's last open mark and drops what opened inside it; a dropped one closes nothing later.
    expect(streamed("**a *b** c*")).toEqual([strong("a *b"), text(" c*")]);
    // Inside open code no other mark counts, and closed code is no longer open.
    expect(streamed("Use `a *b")).toEqual([text("Use a *b")]);
    expect(streamed("Use `a` *b")).toEqual([text("Use "), { type: "code", text: "a" }, text(" b")]);
    // The last block starts after a blank line, even one with spaces, or at a list item, a heading or a quote, indented
    // up to three spaces.
    for (const [start, block] of [["- ", "list"], ["+ ", "list"], ["12. ", "list"], ["12) ", "list"], ["## ", "heading"], ["   > ", "quote"], [" \t\n", "paragraph"]] as const) {
      const blocks = parseMarkdown(`**a\n${start}*b`, { streaming: true });
      expect(blocks[0], start).toEqual(paragraph(text("**a")));
      expect(JSON.stringify(blocks.at(-1)), start).toContain('{"type":"text","text":"b"}');
      expect(blocks.at(-1)!.type, start).toBe(block);
    }
    // An open fence's text is kept as written.
    expect(parseMarkdown("```\nlet *a", { streaming: true })).toEqual([{ type: "code", language: "", code: "let *a", open: true }]);
  });

  it("keeps a link that is still arriving at the end as its words, so nothing on screen moves when it closes", () => {
    const streamed = (source: string) => (parseMarkdown(source, { streaming: true })[0] as Extract<MarkdownBlock, { type: "paragraph" }>).children;
    // The words show without the brackets, and the address that is still arriving is no link of its own.
    expect(streamed("See [")).toEqual([text("See")]);
    expect(streamed("See [the rec")).toEqual([text("See the rec")]);
    expect(streamed("See [the recipe]")).toEqual([text("See the recipe")]);
    expect(streamed("See [the recipe](https://exa")).toEqual([text("See the recipe")]);
    expect(streamed("See ![the photo](https://exa")).toEqual([text("See the photo")]);
    expect(streamed("See [the **recipe**](")).toEqual([text("See the "), { type: "strong", children: [text("recipe")] }]);
    // Closed, it is the same words as a link.
    expect(streamed("See [the recipe](https://example.com)")).toEqual([text("See "), { type: "link", href: "https://example.com/", children: [text("the recipe")] }]);
    // A bare address becomes a link once something follows it.
    expect(streamed("Open https://exa")).toEqual([text("Open https://exa")]);
    expect(streamed("Open https://example.com ")).toEqual([text("Open "), { type: "link", href: "https://example.com/", children: [text("https://example.com")] }]);
    expect(streamed("See [the site https://exa")).toEqual([text("See the site https://exa")]);
    expect(streamed("https://exa")).toEqual([text("https://exa")]);
    expect(streamed("(https://exa")).toEqual([text("(https://exa")]);
    expect(streamed("Open http://exa")).toEqual([text("Open http://exa")]);
    expect(streamed("[a] https://exa")).toEqual([text("[a] https://exa")]);
    // A bracket that the text has moved past, an escaped one, one starting with a space and one across lines stay as written.
    expect(streamed("[a] b [c")).toEqual([text("[a] b c")]);
    expect(streamed("See \\[the rec")).toEqual([text("See [the rec")]);
    expect(streamed("See \\\\[the rec")).toEqual([text("See \\the rec")]);
    expect(streamed("See [the\nrec")).toEqual([text("See [the"), { type: "break" }, text("rec")]);
    expect(parseMarkdown("", { streaming: true })).toEqual([]);
    expect(parseMarkdown("- [ ", { streaming: true })).toEqual([{ type: "list", ordered: false, start: 1, items: [[paragraph(text("["))]] }]);
    // An open fence is code, kept as written; so is one inside a list or a quote.
    expect(parseMarkdown("```\nlet a = [b", { streaming: true })).toEqual([{ type: "code", language: "", code: "let a = [b", open: true }]);
    expect(parseMarkdown("> - ```\n>   go https://exa", { streaming: true })).toEqual([
      { type: "quote", children: [{ type: "list", ordered: false, start: 1, items: [[{ type: "code", language: "", code: "go https://exa", open: true }]] }] },
    ]);
    // Without streaming, the text is read as it is.
    expect(runs("See [the recipe](https://exa")).toEqual([text("See [the recipe]("), { type: "link", href: "https://exa/", children: [text("https://exa")] }]);
  });

  it("reads links' targets, titles and escapes, and never puts a link inside a link", () => {
    expect(runs("[a\\]b](https://x.example) [c](<https://x.example/a b>) [d](https://x.example 'T') [e](https://x.example  )")).toEqual([
      { type: "link", href: "https://x.example/", children: [text("a]b")] },
      text(" "),
      { type: "link", href: "https://x.example/a%20b", children: [text("c")] },
      text(" "),
      { type: "link", href: "https://x.example/", children: [text("d")] },
      text(" "),
      { type: "link", href: "https://x.example/", children: [text("e")] },
    ]);
    expect(runs("[https://example.com](https://example.com) [[a](http://x.example)](http://y.example)")).toEqual([
      { type: "link", href: "https://example.com/", children: [text("https://example.com")] },
      text(" "),
      { type: "link", href: "http://y.example/", children: [text("[a](http://x.example)")] },
    ]);
    // An unsafe link keeps its words, marks and line breaks dropped.
    expect(runs("[**a**\\\nb `c`](javascript:x)")).toEqual([text("a\nb c")]);
    // A space between the words and the address makes no link of the words; the address is a bare one.
    expect(runs("[a] (https://x.example) and [b]")).toEqual([text("[a] ("), { type: "link", href: "https://x.example/", children: [text("https://x.example")] }, text(") and [b]")]);
  });

  it("keeps a code span's brackets and marks out of the links and emphasis around it", () => {
    expect(runs("[the slot `queue[0]](https://x.example)` here")).toEqual([text("[the slot "), { type: "code", text: "queue[0]](https://x.example)" }, text(" here")]);
    expect(runs("*a `b* c` d*")).toEqual([{ type: "em", children: [text("a "), { type: "code", text: "b* c" }, text(" d")] }]);
    // A span that never closes holds nothing; the links after its backtick still pair.
    expect(runs("`[a](https://x.example)")).toEqual([text("`"), { type: "link", href: "https://x.example/", children: [text("a")] }]);
    // A run of another length inside a span is skipped, and the span ends at its own closer.
    expect(runs("``a` [x](https://x.example) ``[b](https://y.example)")).toEqual([
      { type: "code", text: "a` [x](https://x.example) " },
      { type: "link", href: "https://y.example/", children: [text("b")] },
    ]);
    // A longer run inside a span is not its closer, so the brackets after it stay inside the span.
    expect(runs("`a``[b](https://x.example)`")).toEqual([{ type: "code", text: "a``[b](https://x.example)" }]);
    // A longer run inside a span ends no sooner than its own closer, so what follows it stays inside the span.
    expect(runs("[a `x```[y` b](https://x.example)")).toEqual([
      { type: "link", href: "https://x.example/", children: [text("a "), { type: "code", text: "x```[y" }, text(" b")] },
    ]);
    // A span whose run never comes again holds nothing, however many backticks lie before it.
    expect(runs("``a`[b](https://x.example)")).toEqual([text("``a`"), { type: "link", href: "https://x.example/", children: [text("b")] }]);
    expect(runs("`` a ` [b](https://x.example)")).toEqual([text("`` a ` "), { type: "link", href: "https://x.example/", children: [text("b")] }]);
    // The closer belongs to the span, so a later backtick does not pair with it.
    expect(runs("`a`[b](https://x.example)`")).toEqual([
      { type: "code", text: "a" },
      { type: "link", href: "https://x.example/", children: [text("b")] },
      text("`"),
    ]);
  });

  it("reads code spans by their run's length, trimming one space each side", () => {
    expect(runs("`a``b`")).toEqual([{ type: "code", text: "a``b" }]);
    expect(runs("`  `")).toEqual([{ type: "code", text: "  " }]);
    expect(runs("` a `")).toEqual([{ type: "code", text: "a" }]);
    expect(runs("`a\nb`")).toEqual([{ type: "code", text: "a b" }]);
    expect(runs("``a` and `` ``b")).toEqual([{ type: "code", text: "a` and " }, text(" ``b")]);
  });

  it("reads a fence's indent, length and info, and an item's width", () => {
    expect(parseMarkdown("  ```\n  a\n    b\n c\n  ```")).toEqual([{ type: "code", language: "", code: "a\n  b\nc", open: false }]);
    expect(parseMarkdown("````\n```\n````")).toEqual([{ type: "code", language: "", code: "```", open: false }]);
    expect(parseMarkdown("```js title\nx\n```")).toEqual([{ type: "code", language: "js", code: "x", open: false }]);
    expect(parseMarkdown("``` a`b\n")[0]).toEqual(paragraph(text("``` a`b")));
    expect(parseMarkdown("~~~ a`b\nx\n~~~")).toEqual([{ type: "code", language: "a`b", code: "x", open: false }]);
    expect(parseMarkdown("1.  a\n\n   b")).toEqual([{ type: "list", ordered: true, start: 1, items: [[paragraph(text("a"))]] }, paragraph(text("b"))]);
    expect(parseMarkdown("1.  a\n\n    b")).toEqual([{ type: "list", ordered: true, start: 1, items: [[paragraph(text("a")), paragraph(text("b"))]] }]);
    expect(parseMarkdown("- a\n\n\n  b")).toEqual([{ type: "list", ordered: false, start: 1, items: [[paragraph(text("a")), paragraph(text("b"))]] }]);
    expect(parseMarkdown("# Title ##\n#\n## a#\n### ###")).toEqual([
      { type: "heading", depth: 1, children: [text("Title")] },
      { type: "heading", depth: 1, children: [] },
      { type: "heading", depth: 2, children: [text("a#")] },
      { type: "heading", depth: 3, children: [] },
    ]);
    expect(parseMarkdown("* * *\n_ _ _\n--\n- - x")).toEqual([
      { type: "rule" },
      { type: "rule" },
      paragraph(text("--")),
      { type: "list", ordered: false, start: 1, items: [[{ type: "list", ordered: false, start: 1, items: [[paragraph(text("x"))]] }]] },
    ]);
  });

  it("starts a table right under a paragraph line, as GitHub does", () => {
    expect(parseMarkdown("Compare:\n| a | b |\n|---|---|\n| 1 | 2 |")).toEqual([
      paragraph(text("Compare:")),
      { type: "table", align: [undefined, undefined], header: [[text("a")], [text("b")]], rows: [[[text("1")], [text("2")]]] },
    ]);
  });

  it("reads hostile input in time that grows with its length, and nesting past its limit as text", () => {
    // Each of these took seconds when a step rescanned the rest of the reply. The parser's work, the text its string and
    // pattern calls read, is counted rather than timed, so a loaded runner can't fail it: four times the input is about four
    // times the work, where a rescan would be sixteen.
    const N = 10_000;
    const hostile: [string, (n: number) => string][] = [
      ["open stars", (n) => "*a ".repeat(n / 3)],
      ["open underscores", (n) => "_a ".repeat(n / 3)],
      ["open tildes", (n) => "~~a ".repeat(n / 4)],
      ["unmatched strong", (n) => "**a ".repeat(n / 8) + "b" + "**".repeat(n / 8)],
      ["brackets", (n) => "[".repeat(n)],
      ["unclosed links", (n) => ("[a](x" + " ".repeat(2000)).repeat(n / 2000)],
      ["heading spaces", (n) => "# a" + " ".repeat(n) + "x"],
      ["fence spaces", (n) => "~~~" + " ".repeat(n) + "`"],
      ["list lines", (n) => "- a" + "\n".repeat(n) + "    b"],
      ["code runs", (n) => "` ``".repeat(n / 4)],
    ];
    // Streaming too, which also reads the reply's end for a link or a mark still arriving.
    for (const [name, make] of hostile) {
      for (const streaming of [false, true]) {
        const ratio = parserWork(() => parseMarkdown(make(4 * N), { streaming })) / parserWork(() => parseMarkdown(make(N), { streaming }));
        expect(ratio, `${name}${streaming ? ", streaming" : ""}`).toBeLessThan(6);
      }
    }
    const quotes = parseMarkdown(">".repeat(3000) + " deep");
    expect(JSON.stringify(quotes)).toContain(">".repeat(2000));
    expect(() => parseMarkdown("- ".repeat(3000) + "x")).not.toThrow();
    expect(() => parseMarkdown("[".repeat(3000) + "a" + "](http://x.example)".repeat(3000))).not.toThrow();
    expect(() => parseMarkdown("*a ".repeat(40) + "b" + "*".repeat(40))).not.toThrow();
    // Emphasis past the limit, in quotes 32 deep, keeps its words as text, marks and all.
    expect(JSON.stringify(parseMarkdown(">".repeat(32) + " *a **b** a*"))).toContain('{"type":"em","children":[{"type":"text","text":"a **b** a"}]}');
    expect(JSON.stringify(parseMarkdown(">".repeat(32) + " [*a*](https://x.example)"))).toContain('"children":[{"type":"text","text":"*a*"}]');
    // At 32 levels the blocks are still read; past it they stay text.
    expect(JSON.stringify(parseMarkdown(">".repeat(32) + " **x**"))).toContain('"type":"strong"');
    expect(JSON.stringify(parseMarkdown(">".repeat(33) + " **x**"))).toContain('"text":"**x**"');
    // Past the limit, the lines left are one paragraph of words, trimmed.
    let deepest: unknown = parseMarkdown(`${">".repeat(33)}  a\n${">".repeat(33)} b `);
    for (let level = 0; level < 33; level++) deepest = (deepest as [{ children: unknown }])[0].children;
    expect(deepest).toEqual([paragraph(text("a\nb"))]);
  });

  it("reads each block only where it starts, and ends a paragraph at any other block", () => {
    expect(parseMarkdown(">no space\n10. ten\n11) eleven")).toEqual([
      { type: "quote", children: [paragraph(text("no space"))] },
      { type: "list", ordered: true, start: 10, items: [[paragraph(text("ten"))]] },
      { type: "list", ordered: true, start: 11, items: [[paragraph(text("eleven"))]] },
    ]);
    expect(parseMarkdown("a | b\nx --|--")).toEqual([paragraph(text("a | b"), { type: "break" }, text("x --|--"))]);
    expect(parseMarkdown("a\n--")).toEqual([paragraph(text("a"), { type: "break" }, text("--"))]);
    expect(parseMarkdown("a # b\naaa")).toEqual([paragraph(text("a # b"), { type: "break" }, text("aaa"))]);
    expect(parseMarkdown("a\n   \nb")).toEqual([paragraph(text("a")), paragraph(text("b"))]);
    expect(parseMarkdown("a\n   b")).toEqual([paragraph(text("a"), { type: "break" }, text("b"))]);
    expect(parseMarkdown("a\rb\r\nc")).toEqual([paragraph(text("a"), { type: "break" }, text("b"), { type: "break" }, text("c"))]);
    // Each block ends the paragraph above it.
    for (const [after, type] of [["# h", "heading"], ["> q", "quote"], ["- i", "list"], ["```", "code"], ["***", "rule"], ["| x |\n|--|", "table"]] as const) {
      expect(parseMarkdown(`para\n${after}`).map((block) => block.type)).toEqual(["paragraph", type]);
    }
    // A quote's lines are the ones that start with `>`.
    expect(parseMarkdown("> a\n\nb")).toEqual([{ type: "quote", children: [paragraph(text("a"))] }, paragraph(text("b"))]);
    // A table indented a little reads its cells the same.
    expect(parseMarkdown("  | a | b |\n  |--|--|\n  | 1 | 2 |")).toEqual([{ type: "table", align: [undefined, undefined], header: [[text("a")], [text("b")]], rows: [[[text("1")], [text("2")]]] }]);
  });

  it("nests lists by their markers' width, and ends a list at a block or another kind", () => {
    expect(parseMarkdown("1. a\n   - b\n     - c")).toEqual([
      {
        type: "list",
        ordered: true,
        start: 1,
        items: [[paragraph(text("a")), { type: "list", ordered: false, start: 1, items: [[paragraph(text("b")), { type: "list", ordered: false, start: 1, items: [[paragraph(text("c"))]] }]] }]],
      },
    ]);
    expect(parseMarkdown("- a\n# h").map((block) => block.type)).toEqual(["list", "heading"]);
    // An item marker indented a little less than the first stays in the same list, as CommonMark reads it.
    expect(parseMarkdown("- a\n\n - b")).toEqual([{ type: "list", ordered: false, start: 1, items: [[paragraph(text("a"))], [paragraph(text("b"))]] }]);
  });

  it("pairs each mark only with its own kind", () => {
    expect(runs("_a*")).toEqual([text("_a*")]);
    expect(runs("**a*")).toEqual([text("**a*")]);
    expect(runs("a * b*")).toEqual([text("a * b*")]);
    expect(runs("a < b <https://x.example>")).toEqual([text("a < b "), { type: "link", href: "https://x.example/", children: [text("https://x.example")] }]);
    expect(runs("[<https://x.example/a>](https://y.example)")).toEqual([{ type: "link", href: "https://y.example/", children: [text("<https://x.example/a>")] }]);
    expect(runs("hello https://x.example")).toEqual([text("hello "), { type: "link", href: "https://x.example/", children: [text("https://x.example")] }]);
    expect(runs("see https://x.example/a!.")).toEqual([text("see "), { type: "link", href: "https://x.example/a", children: [text("https://x.example/a")] }, text("!.")]);
    expect(runs("[a] x (https://x.example)")).toEqual([text("[a] x ("), { type: "link", href: "https://x.example/", children: [text("https://x.example")] }, text(")")]);
    expect(runs("[a](https://x.example/a>b)")).toEqual([{ type: "link", href: "https://x.example/a%3Eb", children: [text("a")] }]);
    expect(runs("a\\")).toEqual([text("a\\")]);
  });

  it("reads emphasis as CommonMark does at a word's edges", () => {
    expect(runs("snake_case_name and 2*3*4")).toEqual([text("snake_case_name and 2"), { type: "em", children: [text("3")] }, text("4")]);
    expect(runs("a * b * c and ** not")).toEqual([text("a * b * c and ** not")]);
    expect(runs("*a *b*")).toEqual([text("*a "), { type: "em", children: [text("b")] }]);
    expect(runs("*a **b** c*")).toEqual([{ type: "em", children: [text("a "), { type: "strong", children: [text("b")] }, text(" c")] }]);
    expect(runs("~one~ ~~~three~~~")).toEqual([text("~one~ ~~~three~~~")]);
    expect(runs("**two\n\nparagraphs**")).toEqual([text("**two")]);
    expect(runs("*****a")).toEqual([text("*****a")]);
    expect(runs("_foo_bar baz_")).toEqual([{ type: "em", children: [text("foo_bar baz")] }]);
    expect(runs("**a** **b")).toEqual([{ type: "strong", children: [text("a")] }, text(" **b")]);
  });
});
