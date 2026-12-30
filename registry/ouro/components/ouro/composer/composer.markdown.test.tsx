import { describe, expect, it } from "vitest";
import { armedAfter, armedFormats, armedMarkdown, formatsAt, htmlRuns, linkEdit, movedRange, pasteEdit, richFormatEdit, separateBlocks, separatedOffset, type ArmedFormats } from "@/registry/ouro/components/ouro/composer/composer-styles";

// The Markdown Composer writes itself while the rich editor is still loading. `undefined` is an edit it leaves to the editor.

/** The value after an edit, with [ and ] around what it selects. */
function applied(value: string, edit: { from: number; to: number; text: string; start: number; end: number } | undefined) {
  if (!edit) return undefined;
  const next = value.slice(0, edit.from) + edit.text + value.slice(edit.to);
  return `${next.slice(0, edit.start)}‹${next.slice(edit.start, edit.end)}›${next.slice(edit.end)}`;
}

/** A value written with ‹ and › around its selection. */
function selection(marked: string) {
  const start = marked.indexOf("‹");
  const end = marked.indexOf("›") - 1;
  return { value: marked.replace(/[‹›]/g, ""), start, end };
}

const armed = (over: Partial<ArmedFormats>): ArmedFormats => ({ before: "", words: "", after: "", on: [], marks: [{ at: 0, format: "bold" }], ...over });

describe("Composer's Markdown: a format put on a selection", () => {
  it.each<[string, Parameters<typeof richFormatEdit>[3], string | undefined]>([
    ["a ‹b› c", "bold", "a **‹b›** c"],
    ["a **‹b›** c", "bold", "a ‹b› c"],
    ["a __‹b›__ c", "italic", undefined],
    ["a *‹b›* c", "bold", undefined],
    ["a _‹b›_ c", "bold", "a _**‹b›**_ c"],
    ["a ++‹b›++ c", "underline", "a ‹b› c"],
    ["a ~~‹b›~~ c", "strike", "a ‹b› c"],
    ["a `‹b›` c", "code", "a ‹b› c"],
    ["a `b‹c›d` e", "code", "a `b`‹c›`d` e"],
    ["a ‹b› c", "code", "a `‹b›` c"],
    ["**a ‹b›**", "code", "**a `‹b›`**"],
    ["‹a **b** c›", "bold", "**‹a b c›**"],
    ["‹**a** _b_›", "bold", "**‹a _b›_**"],
    ["one\n‹two›\nthree", "bold", "one\n**‹two›**\nthree"],
    ["‹one\ntwo›\nthree", "bold", "**‹one**\n**two›**\nthree"],
    ["one\n‹\ntwo›", "italic", "one\n\n_‹two›_"],
    ["‹- one›", "bold", "- **‹one›**"],
    ["‹12. one›", "bold", "12. **‹one›**"],
    ["‹> one›", "bold", "> **‹one›**"],
    ["a ‹- b›", "bold", "a **‹- b›**"],
    ["‹   ›", "bold", undefined],
    ["a‹› b", "bold", undefined],
    ["a‹ b› c", "bold", "a‹ **b›** c"],
    ["‹a [b](https://x.test/) c›", "bold", "**‹a [b](https://x.test/) c›**"],
    ["a [‹b›](https://x.test/) c", "bold", undefined],
    ["![‹b›](https://x.test/)", "bold", undefined],
    ["‹a [b]› c", "bold", "**‹a [b]›** c"],
    // Characters that are plain in code and marks outside it, or the other way round.
    ["‹a [b]›", "code", undefined],
    ["‹a \\* b› c", "code", undefined],
    ["‹a \\* b› c", "bold", "**‹a \\* b›** c"],
    ["a \\‹*› b", "bold", undefined],
    ["a ‹\\›* b", "bold", undefined],
    ["a \\\\‹b› c", "bold", "a \\\\**‹b›** c"],
    ["`a\\‹b›`", "code", "`a\\`‹b›"],
    // A mark with nothing to close it, one inside its own, and one that only spells a word are the editor's or plain.
    ["**a ‹b› c", "bold", undefined],
    ["a ‹b› c**", "bold", "a **‹b›** c**"],
    ["**a _b **‹c›", "bold", undefined],
    ["a * b ‹c›", "bold", "a * b **‹c›**"],
    ["a_b ‹c›", "bold", "a_b **‹c›**"],
    ["snake_case_name ‹c›", "bold", "snake_case_name **‹c›**"],
    ["‹a›_ b", "bold", "**‹a›**_ b"],
    ["```\n‹a›\n```", "bold", undefined],
    ["```\na\n```\n‹b›", "bold", "```\na\n```\n**‹b›**"],
    ["a ``` b\n‹c›", "bold", "a ``` b\n**‹c›**"],
    ["`a **b** c` ‹d›", "bold", "`a **b** c` **‹d›**"],
    ["`[a](b)` ‹d›", "bold", "`[a](b)` **‹d›**"],
    // An underscore against a letter is no mark.
    ["**a‹b›c**", "italic", undefined],
    ["**a‹b›**", "italic", undefined],
    ["**‹a›b**", "italic", undefined],
    ["a‹b›c", "italic", "a*‹b›*c"],
    ["a‹b›", "italic", "a*‹b›*"],
    ["‹a›b", "italic", "*‹a›*b"],
    ["‹a›**b**", "italic", "_‹a›_**b**"],
    ["‹a›. b", "italic", "_‹a›_. b"],
    ["‹a› [b](https://x.test/) c", "bold", "**‹a›** [b](https://x.test/) c"],
    ["‹a \\*b› c", "bold", "**‹a \\*b›** c"],
    ["a*‹b›*c", "italic", "a‹b›c"],
    ["**a** \\‹*› b", "bold", undefined],
    ["‹a\nb›", "bold", "**‹a**\n**b›**"],
    ["‹one\n- two›", "bold", "**‹one**\n- **two›**"],
    ["‹one\ntw›o", "bold", "**‹one**\n**tw›**o"],
    ["‹a [b›](https://x.test/) c", "bold", undefined],
    ["‹a›\n**b", "bold", "**‹a›**\n**b"],
    ["‹**a** **b**›", "bold", "‹a b›"],
    ["‹a_b **c**›", "code", undefined],
    ["**_‹a›_**", "bold", "_‹a›_"],
    ["‹a  b›c", "italic", "*‹a  b›*c"],
    ["‹>one›", "bold", ">**‹one›**"],
    ["‹one\n›a `b", "bold", "**‹one›**\na `b"],
    ["**c‹d**\ne›", "italic", undefined],
  ])("%s with %s", (marked, format, expected) => {
    const { value, start, end } = selection(marked);
    expect(applied(value, richFormatEdit(value, start, end, format))).toBe(expected);
  });
});

describe("Composer's Markdown: a selection made a link", () => {
  it.each<[string, string | undefined, string | undefined]>([
    ["see ‹this› now", "https://x.test/", "see [‹this›](https://x.test/) now"],
    ["see ‹this› now", " https://x.test/ ", "see [‹this›](https://x.test/) now"],
    ["see‹ this › now", "https://x.test/", "see [‹this›](https://x.test/)  now"],
    ["see ‹https://x.test/a› now", undefined, "see [‹https://x.test/a›](https://x.test/a) now"],
    ["see ‹this› now", undefined, undefined],
    ["‹this› now", "https://x.test/", "[‹this›](https://x.test/) now"],
    ["see ‹this › now", "https://x.test/", "see [‹this›](https://x.test/)  now"],
    ["see ‹this› now", "javascript:void 0", undefined],
    ["see ‹  › now", "https://x.test/", undefined],
    ["‹one\ntwo›", "https://x.test/", undefined],
    ["see ‹a [b]› now", "https://x.test/", undefined],
    ["see ‹this› now", "https://x.test/(a)", undefined],
    ["a **b ‹c› d**", "https://x.test/", "a **b** [‹**c**›](https://x.test/) **d**"],
    ["‹- ›one", "https://x.test/", undefined],
    ["**a ‹b›", "https://x.test/", undefined],
    ["one\nsee ‹this›", "https://x.test/", "one\nsee [‹this›](https://x.test/)"],
  ])("%s to %s", (marked, address, expected) => {
    const { value, start, end } = selection(marked);
    expect(applied(value, linkEdit(value, start, end, address))).toBe(expected);
  });
});

describe("Composer's Markdown: a formatted paste", () => {
  it.each<[string, string, string, string | undefined]>([
    ["a ‹› c", "<b>b</b>", "b", "a **b**‹› c"],
    ["a ‹x› c", "<b>b</b>", "b", "a **b**‹› c"],
    ["one\na ‹› c\ntwo", "<b>b</b>", "b", "one\na **b**‹› c\ntwo"],
    ["‹one\ntwo› three", "<b>b</b>", "b", "**b**‹› three"],
    ["**a‹›d**", "<b>b</b>", "b", "**ab‹›d**"],
    ["**a ‹›d**", "<span>b</span>", "b", "**a b‹›d**"],
    ["**a ‹›d**", "<span>b</span>", "b\r\nc", "**a b**\n**c‹›d**"],
    ["a ‹›**d**", "<i>b</i>", "b", "a _b_‹›**d**"],
    ["`a‹›d`", "<span>b*</span>", "b*", "`ab*‹›d`"],
    ["", "<p>a</p><p><b>b</b></p>", "a\nb", "a\n**b**‹›"],
    ["", "<code>a`b</code>", "a`b", undefined],
    ["", "<b>a`b</b>", "a`b", "**a\\`b**‹›"],
    ["", "<b>[a](b)</b>", "[a](b)", undefined],
    ["", "<b>c++</b>", "c++", undefined],
    ["", '<a href="https://x.test/">c++</a>', "c++", "[c++](https://x.test/)‹›"],
    ["", '<a href="https://x.test/">[c]</a>', "[c]", undefined],
    ["", '<a href="https://x.test/">a</a><a href="https://y.test/">b</a> c', "ab c", "[a](https://x.test/)[b](https://y.test/) c‹›"],
    ["", '<a href="https://x.test/">a <b>b</b></a>', "a b", "[a **b**](https://x.test/)‹›"],
    ["[a‹›b](https://x.test/)", "<b>c</b>", "c", undefined],
    ["[‹a›b](https://x.test/)", "<b>c</b>", "c", undefined],
    ["a ‹[b›c](https://x.test/)", "<b>c</b>", "c", undefined],
    ["[a](https://x.test/)‹› b", "<b>c</b>", "c", "[a](https://x.test/)**c**‹› b"],
    ["*‹›*a**", "<b>c</b>", "c", undefined],
    ["a\\‹›* b", "<b>c</b>", "c", undefined],
    ["", "<b>a</b> b*c * d ~e ~~f _g_ h_i", "", "**a** b\\*c * d ~e \\~\\~f \\_g\\_ h_i‹›"],
    ["", "<b>a</b> back\\slash", "", "**a** back\\slash‹›"],
    ["", "<b>a</b> * back\\slash", "", "**a** \\* back\\\\slash‹›"],
    ["", "<b>a</b> \\", "", "**a** \\‹›"],
    ["", "<pre><b>a  </b>b</pre>", "", "**a**  b‹›"],
    ["", "<code>a<b>b</b></code>", "", "`a`**`b`**‹›"],
    ["a ‹›\nb", "<b>b</b>", "b", "a **b**‹›\nb"],
    ["‹›\na", "<b>b</b>", "b", "**b**‹›\na"],
    ["", "<b>[a]</b>(b)", "", undefined],
  ])("%s takes %s, or as text %s", (marked, html, plain, expected) => {
    const { value, start, end } = marked ? selection(marked) : { value: "", start: 0, end: 0 };
    expect(applied(value, pasteEdit(value, start, end, html, plain))).toBe(expected);
  });

  it("reads a paste's lines and formats", () => {
    const run = (text: string, formats: string[] = []) => ({ text, formats, link: undefined });
    expect(htmlRuns("<div>a<br><b>b</b></div>", "a")).toEqual([[run("a"), run("\n"), run("b", ["bold"])]]);
    expect(htmlRuns("<div><br><b>b</b></div>", "b")).toEqual([[run("\n"), run("b", ["bold"])]]);
    expect(htmlRuns("<pre>a\nb</pre>", "a")).toEqual([[run("a"), run("\n"), run("b")]]);
    expect(htmlRuns("<ul><li>a</li></ul><ol><li>b</li><li>c</li></ol>", "a")).toEqual([
      [{ text: "- ", formats: [] }, run("a")],
      [{ text: "1. ", formats: [] }, run("b")],
      [{ text: "2. ", formats: [] }, run("c")],
    ]);
    expect(htmlRuns("<!-- a --><b>b</b>", "b")).toEqual([[run("b", ["bold"])]]);
    expect(htmlRuns("<blockquote>a</blockquote>", "a")).toEqual([[{ text: "> ", formats: [] }, run("a")]]);
    expect(htmlRuns("<b> </b>", "")).toBeUndefined();
    expect(htmlRuns("<p>a</p>", "a")).toBeUndefined();
    expect(htmlRuns("<p> a </p>", "")).toEqual([[run("a")]]);
  });
});

describe("Composer's Markdown: the formats on at a caret", () => {
  it.each<[string, readonly string[] | undefined]>([
    ["a ‹›b", []],
    ["a **b‹›c**", ["bold"]],
    ["a **_b‹›_**", ["bold", "italic"]],
    ["a `b‹›`", undefined],
    ["a *‹›*b**", undefined],
    ["**a ‹›b", undefined],
    ["[a](https://x.test/)‹›", []],
    ["**[a](https://x.test/)‹›**", ["bold"]],
    ["[a‹›](https://x.test/)", undefined],
    ["one\n**‹›two**", ["bold"]],
    ["‹›\n**a", []],
    ["_‹›a_", ["italic"]],
    ["", []],
  ])("%s", (marked, expected) => {
    expect(marked ? formatsAt(selection(marked).value, selection(marked).start) : formatsAt("", 0)).toEqual(expected);
  });
});

describe("Composer's Markdown: a range that waits, as the text moves", () => {
  it.each<[string, { start: number; end: number }, string, string, boolean, number | undefined, { start: number; end: number } | undefined]>([
    ["words typed before it move it", { start: 4, end: 7 }, "one two", "new one two", false, 4, { start: 8, end: 11 }],
    ["words taken from before it move it back", { start: 4, end: 7 }, "one two", "two", false, 0, { start: 0, end: 3 }],
    ["words typed after it leave it", { start: 0, end: 3 }, "one two", "one two new", false, 11, { start: 0, end: 3 }],
    ["words typed right after it leave it", { start: 0, end: 3 }, "one two", "one! two", false, 4, { start: 0, end: 3 }],
    ["words typed right before it move it", { start: 4, end: 7 }, "one two", "one !two", false, 5, { start: 5, end: 8 }],
    ["a change inside it ends it", { start: 0, end: 3 }, "one two", "oe two", false, 1, undefined],
    ["words typed at a caret become its range", { start: 4, end: 4 }, "one two", "one new two", true, 8, { start: 4, end: 8 }],
    ["the same letter typed after the caret's word is not its own", { start: 1, end: 1 }, "aa", "aaa", true, 1, { start: 2, end: 2 }],
    ["the same letter typed at the caret is", { start: 1, end: 1 }, "aa", "aaa", true, 2, { start: 1, end: 2 }],
    ["the same letter typed past the caret is not", { start: 1, end: 1 }, "aa", "aaa", true, 3, { start: 1, end: 1 }],
    ["a change with no caret is read from the words alone", { start: 2, end: 3 }, "a b c", "a b d", false, undefined, { start: 2, end: 3 }],
    ["a change with no caret before it moves it", { start: 2, end: 3 }, "a b c", "aaa b c", false, undefined, { start: 4, end: 5 }],
    ["a caret that does not fit the words is not used", { start: 2, end: 3 }, "a b c", "x b c", false, 0, { start: 2, end: 3 }],
    ["the same letter typed at a caret past other words is its own", { start: 2, end: 2 }, "xaa", "xaaa", true, 3, { start: 2, end: 3 }],
    ["a repeated letter with no caret goes after them", { start: 1, end: 2 }, "aa", "aaa", false, undefined, { start: 1, end: 2 }],
    ["the whole text replaced ends it", { start: 1, end: 2 }, "abc", "xyz", false, undefined, undefined],
    ["the same words again leave it", { start: 1, end: 2 }, "abc", "abc", false, undefined, { start: 1, end: 2 }],
    ["repeated letters taken away before it move it back once", { start: 3, end: 4 }, "aaab", "aab", false, undefined, { start: 2, end: 3 }],
  ])("%s", (_name, range, before, now, caret, at, expected) => {
    expect(movedRange(range, before, now, caret, at)).toEqual(expected);
  });

  it.each<[string, string, number, { start: number; end: number } | undefined]>([
    ["grows with words typed among a format's own", "a oxne b", 4, { start: 2, end: 6 }],
    ["shrinks with a letter taken from among them", "a oe b", 3, { start: 2, end: 4 }],
    ["ends where its first letter is typed over", "a xne b", 3, undefined],
    ["ends where its last letter is typed over", "a onx b", 5, undefined],
    ["moves with a word typed right before it", "a xone b", 3, { start: 3, end: 6 }],
    ["leaves out a word typed right after it", "a onex b", 6, { start: 2, end: 5 }],
  ])("a format's range %s", (_name, now, at, expected) => {
    expect(movedRange({ start: 2, end: 5 }, "a one b", now, false, at, true)).toEqual(expected);
  });
});

describe("Composer's Markdown: formats on for the words typed next", () => {
  const at = (...marks: number[]) => marks.map((one) => ({ at: one, format: "bold" as const }));
  it.each<[string, ArmedFormats, string, number, ArmedFormats | null]>([
    ["words typed at them join them", armed({ before: "a ", after: " c" }), "a b c", 3, armed({ before: "a ", words: "b", after: " c" })],
    ["more words join the end", armed({ before: "a ", words: "b", after: " c" }), "a bb c", 4, armed({ before: "a ", words: "bb", after: " c" })],
    ["a change before them moves them", armed({ before: "a ", words: "b", after: " c" }), "xa b c", 1, armed({ before: "xa ", words: "b", after: " c" })],
    ["a change after them moves what follows", armed({ before: "a ", words: "b", after: " c" }), "a b cd", 6, armed({ before: "a ", words: "b", after: " cd" })],
    ["a change over them ends them", armed({ before: "a ", words: "bc", after: " d" }), "a", 1, null],
    ["a change elsewhere with no words typed ends them", armed({ before: "a ", after: " c" }), "xa  c", 1, null],
    ["the same letter typed past them is not theirs", armed({ before: "a", words: "b", after: "bc" }), "abbbc", 4, armed({ before: "a", words: "b", after: "bbc" })],
    ["the same letter typed before them in a line is not theirs", armed({ before: "xa", words: "a", after: "" }), "xaaa", 3, armed({ before: "xaa", words: "a", after: "" })],
    ["the same letter typed before them at a line's start is", armed({ before: "x\n", words: "a", after: "" }), "x\naa", 3, armed({ before: "x\n", words: "aa", after: "", marks: at(0) })],
    ["a letter typed before the caret's place is not theirs", armed({ before: "a", words: "", after: "" }), "aa", 1, null],
    ["a letter taken from them leaves the rest", armed({ words: "abc", marks: at(0, 2) }), "ac", 1, armed({ words: "ac", marks: at(0, 1) })],
    ["the last letter taken leaves them on", armed({ before: "a", words: "b" }), "a", 1, armed({ before: "a" })],
    ["the first letter taken keeps the rest", armed({ before: "a", words: "bc" }), "ac", 1, armed({ before: "a", words: "c" })],
    ["a letter typed among them moves a later press", armed({ words: "abcd", marks: at(0, 3) }), "axbcd", 2, armed({ words: "axbcd", marks: at(0, 4) })],
    ["a letter typed among them leaves an earlier press", armed({ words: "abcd", marks: at(0, 1) }), "abcxd", 4, armed({ words: "abcxd", marks: at(0, 1) })],
    ["a letter typed at a press goes before it", armed({ words: "abcd", marks: at(0, 2) }), "abxcd", 3, armed({ words: "abxcd", marks: at(0, 3) })],
    ["a letter typed on from the last press leaves it there", armed({ words: "ab", marks: at(0, 2) }), "abx", 3, armed({ words: "abx", marks: at(0, 2) })],
    ["all of the text replaced ends them", armed({ before: "a ", words: "b", after: " c" }), "zzzzzz", 6, null],
    ["words taken from what follows", armed({ before: "a ", words: "b", after: " c d" }), "a b d", 3, armed({ before: "a ", words: "b", after: " d" })],
    ["another letter in place of their first at a line's start", armed({ words: "b", after: " c" }), "x c", 0, armed({ words: "x", after: " c" })],
    ["the same letters taken with nothing to tell from which side", armed({ before: "aaa", words: "a", after: "aaa" }), "aaaa", 3, armed({ words: "a", after: "aaa" })],
    ["words taken from before them", armed({ before: "ab ", words: "b", after: " c" }), "b b c", 0, armed({ before: "b ", words: "b", after: " c" })],
  ])("%s", (_name, was, text, caret, expected) => {
    expect(armedAfter(was, text, caret)).toEqual(expected);
  });

  it("turns each pressed format on, or off where it was on", () => {
    expect(armedFormats(armed({ words: "ab" }))).toEqual(["bold"]);
    expect(armedFormats(armed({ words: "ab", on: ["bold", "italic"] }))).toEqual(["italic"]);
    expect(armedFormats(armed({ words: "ab", on: ["italic"] }))).toEqual(["italic", "bold"]);
    expect(armedFormats(armed({ words: "ab", marks: at(0, 0) }))).toEqual([]);
    expect(armedFormats(armed({ words: "ab", on: ["bold"], marks: at(0, 0) }))).toEqual(["bold"]);
    expect(armedFormats(armed({ words: "ab", marks: at(0, 1) }), 0)).toEqual(["bold"]);
    expect(armedFormats(armed({ words: "ab", marks: at(1) }), 0)).toEqual([]);
  });

  it.each<[string, ArmedFormats, string, number[]]>([
    ["marks the words", armed({ before: "a ", words: "b", after: " c" }), "a **b** c", [0, 1, 2, 5, 8, 9]],
    ["marks nothing before a word is typed", armed({ before: "a ", after: "c" }), "a c", [0, 1, 2, 3]],
    ["starts part way", armed({ words: "abcd", marks: at(2) }), "ab**cd**", [0, 1, 2, 5, 6]],
    ["stops part way", armed({ words: "abcd", marks: at(0, 2) }), "**ab**cd", [0, 3, 4, 7, 8]],
    ["takes a press at the end for the words after it", armed({ words: "ab", marks: at(0, 2) }), "**ab**", [0, 3, 4]],
    ["joins the marks it is in", armed({ before: "**a", words: "b", after: "c**", on: ["bold"], marks: [{ at: 0, format: "italic" }] }), "**a_b_c**", [0, 1, 2, 3, 5, 7, 8, 9]],
    ["marks them alone by a mark left open", armed({ before: "_a **", words: "b", after: " c" }), "_a ****b** c", [5, 8, 11, 12]],
    ["goes on from the bold words before them", armed({ before: "one\na **b**", words: "sb", after: " c" }), "one\na **bsb** c", [9, 9, 9, 10, 11, 14, 15]],
    ["keeps the lines around", armed({ before: "one\na ", words: "b", after: " c\ntwo" }), "one\na **b** c\ntwo", [15, 16, 17]],
    ["leaves marks typed in them as they are", armed({ before: "a ", words: "b*c" }), "a **b*c**", [7]],
  ])("as Markdown: %s", (_name, was, text, offsets) => {
    const written = armedMarkdown(was);
    expect(written.text).toBe(text);
    const length = was.before.length + was.words.length + was.after.length;
    expect(offsets.map((_offset, index) => written.at(length + 1 - offsets.length + index))).toEqual(offsets);
  });
});

describe("Composer's Markdown: blocks kept apart", () => {
  it.each([
    ["one\na - b", "one\na - b", 5, 5],
    ["x- a\nb", "x- a\nb", 6, 6],
    ["- a\nb", "- a\n\nb", 4, 5],
    ["- a\nb", "- a\n\nb", 3, 3],
    ["- a\nb\n> c", "- a\n\nb\n\n> c", 9, 11],
  ])("%j becomes %j, and %i becomes %i", (text, separated, offset, moved) => {
    expect(separateBlocks(text)).toBe(separated);
    expect(separatedOffset(text, separated, offset)).toBe(moved);
  });
});
