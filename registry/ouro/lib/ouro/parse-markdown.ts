export { parseMarkdown, safeHref };
export type { MarkdownBlock, MarkdownInline };

/**
 * One block of an agent's Markdown: a paragraph, a heading (its `depth` counts the `#` marks), a list, a quote,
 * fenced code (`open` while its closing fence has not arrived), a rule or a table.
 */
type MarkdownBlock =
  | { type: "paragraph"; children: MarkdownInline[] }
  | { type: "heading"; depth: number; children: MarkdownInline[] }
  | { type: "list"; ordered: boolean; start: number; items: MarkdownBlock[][] }
  | { type: "quote"; children: MarkdownBlock[] }
  | { type: "code"; language: string; code: string; open: boolean }
  | { type: "rule" }
  | { type: "table"; align: ("start" | "center" | "end" | undefined)[]; header: MarkdownInline[][]; rows: MarkdownInline[][][] };

/** A run of text inside a block. A `link`'s `href` is already safe (`safeHref`), or the link is left as its words. */
type MarkdownInline =
  | { type: "text"; text: string }
  | { type: "strong" | "em" | "del"; children: MarkdownInline[] }
  | { type: "code"; text: string }
  | { type: "link"; href: string; children: MarkdownInline[] }
  | { type: "break" };

/**
 * The address a link may open: an absolute `http:` or `https:` address with its `//`, or a `mailto:` address, as the
 * browser reads it, or `undefined` for any other (`javascript:`, `data:`, a path on the app's own site), which then
 * stays text.
 *
 * Internal: Ouro UI components use it; apps don't need to.
 *
 * @claim "an absolute `http:` or `https:` address" registry/ouro/lib/ouro/parse-markdown.test.ts verify:testExists(registry/ouro/lib/ouro/parse-markdown.test.ts::safeHref > opens only http, https and mailto addresses)
 */
function safeHref(href: string): string | undefined {
  const trimmed = href.trim();
  // `https:/api` parses as https://api but opens a path on the app's own site, so the slashes must be written.
  if (!/^(?:https?:\/\/|mailto:)/i.test(trimmed)) return undefined;
  return URL.canParse(trimmed) ? new URL(trimmed).href : undefined;
}

/** How deep quotes, lists, link labels and emphasis may nest before the rest stays text. */
const MAX_DEPTH = 32;

const QUOTE = /^ {0,3}> ?/;
const ITEM = /^( {0,3})([-*+]|\d{1,9}[.)])( +|$)/;
const DELIMITER = /^ {0,3}\|? *:?-+:? *(?:\| *:?-+:? *)*\|? *$/;
const blank = (line: string) => line.trim() === "";

/**
 * A fence's marker and language, or undefined. A backtick fence's info has no backtick.
 *
 * @claim "A backtick fence's info has no backtick" registry/ouro/lib/ouro/parse-markdown.test.ts verify:testExists(registry/ouro/lib/ouro/parse-markdown.test.ts::parseMarkdown > reads a fence's indent, length and info, and an item's width)
 */
function fenceOf(line: string): { marker: string; language: string } | undefined {
  const found = /^ {0,3}(`{3,}|~{3,})/.exec(line);
  if (found === null) return undefined;
  const info = line.slice(found[0].length);
  if (found[1]![0] === "`" && info.includes("`")) return undefined;
  return { marker: found[1]!, language: info.trim().split(/\s/)[0]! };
}

/** A heading's depth and text, or undefined. Written by hand, so a long line of spaces costs one pass. */
function headingOf(line: string): { depth: number; text: string } | undefined {
  const found = /^ {0,3}(#{1,6})(?= |$)/.exec(line);
  if (found === null) return undefined;
  let text = line.slice(found[0].length).trim();
  // A closing run of `#` goes when a space comes before it, or when it is the whole text.
  let end = text.length;
  while (text[end - 1] === "#") end--;
  if (end === 0 || text[end - 1] === " ") text = text.slice(0, end).trimEnd();
  return { depth: found[1]!.length, text };
}

/**
 * Whether `line` is a rule: three or more of one of `-`, `*` or `_`, with only spaces between.
 *
 * @claim "Whether `line` is a rule" registry/ouro/lib/ouro/parse-markdown.test.ts verify:testExists(registry/ouro/lib/ouro/parse-markdown.test.ts::parseMarkdown > reads a fence's indent, length and info, and an item's width)
 */
function isRule(line: string): boolean {
  const body = line.trimStart();
  const mark = body[0];
  if (mark !== "-" && mark !== "*" && mark !== "_") return false;
  let count = 0;
  for (const char of body) {
    if (char === mark) count++;
    else if (char !== " ") return false;
  }
  return count >= 3;
}

/** Splits a table row into its cells' source, without the outer pipes; `\|` stays in its cell. */
function cells(line: string): string[] {
  const row = line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "");
  return row.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, "|"));
}

/** Whether `lines[i]` starts a block other than a paragraph, so a paragraph ends before it. */
function startsBlock(lines: readonly string[], i: number): boolean {
  const line = lines[i]!;
  return fenceOf(line) !== undefined || headingOf(line) !== undefined || isRule(line) || QUOTE.test(line) || ITEM.test(line) || startsTable(lines, i);
}

/** Whether a table starts at `lines[i]`: a row, then a delimiter row with as many cells. */
function startsTable(lines: readonly string[], i: number): boolean {
  const next = lines[i + 1];
  // Stryker disable next-line ConditionalExpression: past the last line DELIMITER reads "undefined", which is no delimiter.
  return lines[i]!.includes("|") && next !== undefined && DELIMITER.test(next) && cells(next).length === cells(lines[i]!).length;
}

/**
 * Reads an agent's Markdown into blocks and runs of text, never into HTML: CommonMark's blocks (paragraphs, headings,
 * nested lists, quotes, fenced code, rules) with GitHub's tables, and inline bold, italic, strikethrough, code, links
 * and line breaks. Raw HTML stays text. A fence still open at the end is code so far, and an emphasis or code mark with
 * no closing mark yet stays text. With `streaming`, a link still arriving at the end, and a mark still open in the last
 * block, shows its words alone until it closes (`holdArriving`), so the words don't move when it does, and a table's
 * header waits for its delimiter row. Its time grows with
 * the reply's length, not faster, and nesting past 32 levels stays text.
 *
 * Internal: Ouro UI components use it; apps don't need to.
 *
 * @example
 * parseMarkdown("**Three** dinners"); // [{ type: "paragraph", children: [{ type: "strong", ... }, { type: "text", text: " dinners" }] }]
 * @claim "Reads an agent's Markdown into blocks" registry/ouro/lib/ouro/parse-markdown.test.ts verify:testExists(registry/ouro/lib/ouro/parse-markdown.test.ts::parseMarkdown > reads headings, paragraphs, quotes, rules and fenced code)
 * @claim "A fence still open at the end is code so far" registry/ouro/lib/ouro/parse-markdown.test.ts verify:testExists(registry/ouro/lib/ouro/parse-markdown.test.ts::parseMarkdown > keeps a reply steady while it streams: an open fence is code, an open mark is text)
 * @claim "a table's header waits for its delimiter row" registry/ouro/lib/ouro/parse-markdown.test.ts verify:testExists(registry/ouro/lib/ouro/parse-markdown.test.ts::parseMarkdown > holds a streaming table's header until its delimiter row ends, then shows each row as it arrives, its header and alignment never changing)
 * @claim "Its time grows with the reply's length" registry/ouro/lib/ouro/parse-markdown.test.ts verify:testExists(registry/ouro/lib/ouro/parse-markdown.test.ts::parseMarkdown > reads hostile input in time that grows with its length, and nesting past its limit as text)
 */
function parseMarkdown(source: string, options: { streaming?: boolean | undefined } = {}): MarkdownBlock[] {
  const read = (text: string) => blocks(text.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n"), 0);
  const parsed = read(source);
  if (options.streaming !== true || endsInCode(parsed)) return parsed;
  const held = holdArriving(source);
  // Stryker disable next-line ConditionalExpression: reading the same text again gives the same blocks; this only saves the work.
  return held === source ? parsed : read(held);
}

/**
 * The text a streaming reply shows while its end is still arriving: a link that has not closed shows its words alone,
 * without the brackets or the address, and a bare address at the very end stays text until something follows it. So
 * when the link closes, its words stay where they are, and no link icon rides the end of a growing address.
 *
 * @claim "a link that has not closed shows its words alone" registry/ouro/lib/ouro/parse-markdown.test.ts verify:testExists(registry/ouro/lib/ouro/parse-markdown.test.ts::parseMarkdown > keeps a link that is still arriving at the end as its words, so nothing on screen moves when it closes)
 * @claim "So when the link closes, its words stay where they are, and no link icon rides the end of a growing address" registry/ouro/components/ouro/markdown/markdown.test.tsx verify:testExists(registry/ouro/components/ouro/markdown/markdown.test.tsx::Markdown > keeps a link's words where they are while its address arrives) verify:testExists(registry/ouro/lib/ouro/parse-markdown.test.ts::parseMarkdown > keeps a link that is still arriving at the end as its words, so nothing on screen moves when it closes)
 */
function holdArriving(source: string): string {
  let text = withoutArrivingHeader(source);
  // `[words`, `[words]` or `[words](address` at the very end, with no other bracket inside and words not starting with a space.
  const open = /!?\[(?!\s)([^[\]\n]*)(?:\](?:\([^)\n]*)?)?$/.exec(text);
  if (open !== null && !escaped(text, open.index)) text = text.slice(0, open.index) + open[1]!;
  text = withoutOpenMarks(text);
  // A bare address the next character could still lengthen, not a closed link's `](address)`: escaping its colon
  // keeps it text.
  const bare = /(^|[\s*_~(])(https?)(:\/\/[^\s<>"'`]*)$/i.exec(text);
  if (bare !== null && !(bare[1] === "(" && text[bare.index - 1] === "]")) text = `${text.slice(0, text.length - bare[3]!.length)}\\${bare[3]!}`;
  return text;
}

/**
 * `text` without a table's header still arriving at its end: a header line shows first as a line of words, and its
 * delimiter row, until its line ends, can still change a column's alignment. So the header line and the delimiter row
 * wait until the delimiter row's line has ended, and the table then shows with its rows arriving after it. A line with a
 * pipe at the very end waits for the next line, which tells whether it starts a table.
 *
 * @claim "`text` without a table's header still arriving at its end" registry/ouro/lib/ouro/parse-markdown.test.ts verify:testExists(registry/ouro/lib/ouro/parse-markdown.test.ts::parseMarkdown > holds a streaming table's header until its delimiter row ends, then shows each row as it arrives, its header and alignment never changing)
 */
function withoutArrivingHeader(text: string): string {
  const lines = text.split("\n");
  // Every line but the last has ended; the last has ended too when the text ends with a line break.
  const ended = text.endsWith("\n");
  if (ended) lines.pop();
  const delimiterSoFar = (line: string) => /^[\s:|-]+$/.test(line);
  const end = lines.length;
  let first = end;
  while (first > 0 && (lines[first - 1]!.includes("|") || (first === end && first > 1 && delimiterSoFar(lines[first - 1]!) && lines[first - 2]!.includes("|")))) first--;
  const run = end - first;
  // A lone line with a pipe after a one-column table's header and delimiter, which has none, is that table's row.
  const row = first >= 2 && startsTable(lines, first - 2);
  const header = !row && (run === 1 || (run === 2 && delimiterSoFar(lines[first + 1]!) && !(ended && startsTable(lines, first))));
  if (!header) return text;
  return lines.slice(0, first).join("\n");
}

/**
 * `text` without the marks still open in its last block (emphasis, strikethrough and code that no closing mark has reached),
 * so their words show as they will once the mark closes, and don't move when it does. A mark before a space, one inside a
 * word and an escaped one open nothing, and inside open code no other mark counts. A closing mark closes the last open mark
 * of its kind and length.
 *
 * @claim "`text` without the marks still open in its last block" registry/ouro/lib/ouro/parse-markdown.test.ts verify:testExists(registry/ouro/lib/ouro/parse-markdown.test.ts::parseMarkdown > keeps a mark that is still open in the last paragraph out of the words while it streams, so they don't move when it closes)
 * @claim "A mark before a space, one inside a word and an escaped one open nothing, and inside open code no other mark counts." registry/ouro/lib/ouro/parse-markdown.test.ts verify:testExists(registry/ouro/lib/ouro/parse-markdown.test.ts::parseMarkdown > keeps a mark that is still open in the last paragraph out of the words while it streams, so they don't move when it closes)
 */
function withoutOpenMarks(text: string): string {
  // The last block starts after a blank line, or at a line that starts a list item, a heading or a quote.
  let start = 0;
  for (const boundary of text.matchAll(/\n[ \t]*\n|\n(?= {0,3}(?:[-*+] |\d{1,9}[.)] |#{1,6} |>))/g)) start = boundary.index + boundary[0].length;
  type Opener = { at: number; mark: string; index: number };
  const open: Opener[] = [];
  // Each kind's openers, latest last, so a closing mark finds its own at once; ones a closer has dropped are skipped.
  const byMark = new Map<string, Opener[]>();
  let code: { at: number; mark: string } | undefined;
  for (const run of text.slice(start).matchAll(/\*+|_+|~+|`+/g)) {
    const at = start + run.index;
    const mark = run[0];
    if (escaped(text, at)) continue;
    if (mark[0] === "`") {
      if (code === undefined) code = { at, mark };
      else if (code.mark === mark) code = undefined;
      continue;
    }
    if (code !== undefined || (mark[0] === "~" && mark.length !== 2)) continue;
    const before = text.charAt(at - 1);
    const after = text.charAt(at + mark.length);
    const word = mark[0] === "_" ? /\w/ : /(?!)/;
    // Stryker disable next-line ArrayDeclaration: the loop below drops whatever a new kind's list starts with, as no open mark is it.
    const mine = byMark.get(mark) ?? [];
    byMark.set(mark, mine);
    while (mine.length > 0 && open[mine.at(-1)!.index] !== mine.at(-1)) mine.pop();
    if (/\S/.test(before) && !word.test(after) && mine.length > 0) {
      // It closes its own kind's last open mark, and any opened inside it that never closed.
      open.length = mine.pop()!.index;
      continue;
    }
    if (/\S/.test(after) && !word.test(before)) {
      const opener = { at, mark, index: open.length };
      open.push(opener);
      mine.push(opener);
    }
  }
  if (code !== undefined) open.push({ ...code, index: open.length });
  // Cut once, in order, so many open marks cost one pass over the text. They are in order already: openers come in the
  // text's order, and none opens inside open code, which comes last.
  let kept = "";
  let from = 0;
  for (const { at, mark } of open) {
    kept += text.slice(from, at);
    from = at + mark.length;
  }
  return kept + text.slice(from);
}

/** Whether the character at `at` follows an odd run of backslashes, which escapes it. */
function escaped(text: string, at: number): boolean {
  let count = 0;
  while (text[at - 1 - count] === "\\") count++;
  return count % 2 === 1;
}

/** Whether the last block, inside any list or quote, is fenced code, whose text is kept as written. */
function endsInCode(blocks: readonly MarkdownBlock[]): boolean {
  const last = blocks.at(-1);
  if (last?.type === "code") return true;
  if (last?.type === "quote") return endsInCode(last.children);
  if (last?.type === "list") return endsInCode(last.items.at(-1)!);
  return false;
}

function blocks(lines: readonly string[], depth: number): MarkdownBlock[] {
  if (depth > MAX_DEPTH) return [{ type: "paragraph", children: [{ type: "text", text: lines.join("\n").trim() }] }];
  const out: MarkdownBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (blank(line)) {
      i++;
      continue;
    }
    const fence = fenceOf(line);
    if (fence !== undefined) {
      const indent = line.length - line.trimStart().length;
      const closing = new RegExp(`^ {0,3}${fence.marker[0] === "`" ? "`" : "~"}{${fence.marker.length},} *$`);
      const code: string[] = [];
      i++;
      let open = true;
      while (i < lines.length) {
        const next = lines[i++]!;
        if (closing.test(next)) {
          open = false;
          break;
        }
        // A fence indented by n spaces takes up to n spaces off each of its lines.
        code.push(next.replace(new RegExp(`^ {0,${indent}}`), ""));
      }
      out.push({ type: "code", language: fence.language, code: code.join("\n"), open });
      continue;
    }
    const heading = headingOf(line);
    if (heading !== undefined) {
      out.push({ type: "heading", depth: heading.depth, children: inline(heading.text, depth) });
      i++;
      continue;
    }
    if (isRule(line)) {
      out.push({ type: "rule" });
      i++;
      continue;
    }
    if (QUOTE.test(line)) {
      const quoted: string[] = [];
      // Stryker disable next-line ConditionalExpression,EqualityOperator: past the last line QUOTE reads "undefined", which is no quote.
      while (i < lines.length && QUOTE.test(lines[i]!)) quoted.push(lines[i++]!.replace(QUOTE, ""));
      out.push({ type: "quote", children: blocks(quoted, depth + 1) });
      continue;
    }
    if (ITEM.test(line)) {
      i = list(lines, i, out, depth);
      continue;
    }
    if (startsTable(lines, i)) {
      const header = cells(line);
      const align = cells(lines[i + 1]!).map((cell) =>
        cell.startsWith(":") && cell.endsWith(":") ? "center" : cell.endsWith(":") ? "end" : cell.startsWith(":") ? "start" : undefined,
      );
      const rows: MarkdownInline[][][] = [];
      i += 2;
      while (i < lines.length && !blank(lines[i]!) && lines[i]!.includes("|")) {
        const row = cells(lines[i++]!);
        rows.push(header.map((_, column) => inline(row[column] ?? "", depth)));
      }
      out.push({ type: "table", align, header: header.map((cell) => inline(cell, depth)), rows });
      continue;
    }
    const paragraph: string[] = [line.trim()];
    i++;
    while (i < lines.length && !blank(lines[i]!) && !startsBlock(lines, i)) paragraph.push(lines[i++]!.trim());
    out.push({ type: "paragraph", children: inline(paragraph.join("\n"), depth) });
  }
  return out;
}

/** Reads the list that starts at `lines[start]` into `out`, and returns the line after it. */
function list(lines: readonly string[], start: number, out: MarkdownBlock[], depth: number): number {
  const first = ITEM.exec(lines[start]!)!;
  const ordered = /\d/.test(first[2]!);
  // Its kind: the bullet, or an ordered marker's `.` or `)`; another kind starts another list.
  const kind = first[2]!.slice(-1);
  const items: MarkdownBlock[][] = [];
  let i = start;
  // Stryker disable next-line EqualityOperator: past the last line there is no marker, so the loop ends either way.
  while (i < lines.length) {
    const marker = ITEM.exec(lines[i]!);
    if (marker === null || marker[2]!.slice(-1) !== kind) break;
    // The item's text starts after its marker; its other lines, and the blank lines among them, are indented that far.
    const width = marker[1]!.length + marker[2]!.length + Math.max(1, Math.min(marker[3]!.length, 4));
    const body: string[] = [lines[i]!.slice(marker[0]!.length)];
    i++;
    while (i < lines.length) {
      const next = lines[i]!;
      if (blank(next) || next.length - next.trimStart().length >= width) body.push(next.slice(width));
      // A line that is not indented carries on the item's paragraph, unless it starts a block or a blank line came first.
      else if (!startsBlock(lines, i) && !blank(body.at(-1)!)) body.push(next);
      else break;
      i++;
    }
    items.push(blocks(body, depth + 1));
  }
  out.push({ type: "list", ordered, start: ordered ? Number.parseInt(first[2]!, 10) : 1, items });
  return i;
}

const PUNCTUATION = /[!-/:-@[-`{-~]/;
const WORD = /[\p{L}\p{N}]/u;
const SPACE = /\s/;

/** The marks emphasis is written with, longest first, so `**` is tried before `*`. */
const MARKS = ["**", "__", "~~", "*", "_"] as const;
type Mark = (typeof MARKS)[number];

/**
 * Where marks can open and close in a block's text, found once so an opener looks up its closer.
 *
 * @claim "Where marks can open and close" registry/ouro/lib/ouro/parse-markdown.test.ts verify:testExists(registry/ouro/lib/ouro/parse-markdown.test.ts::parseMarkdown > reads hostile input in time that grows with its length, and nesting past its limit as text)
 */
interface Marks {
  /** The ascending positions where `mark` can close. */
  closers: Record<Mark, number[]>;
  /** The ascending positions where a run of exactly `mark` opens, after a space or the text's start. */
  openers: Record<Mark, number[]>;
  /** The `[`s that a `]` closes, by depth as written, with their `]`. */
  brackets: Map<number, number>;
}

/** The first index in ascending `values` whose value is at least `at`. */
function firstAtLeast(values: readonly number[], at: number): number {
  let low = 0;
  let high = values.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    // Stryker disable next-line EqualityOperator: no mark's position is ever the one asked for, which is just past an opening run.
    if (values[middle]! < at) low = middle + 1;
    else high = middle;
  }
  return low;
}

/** The run of `char` that starts at `at`, as its length. */
function runAt(text: string, at: number): number {
  let end = at;
  while (text[end] === text[at]) end++;
  return end - at;
}

function scanMarks(text: string): Marks {
  const closers = { "**": [], __: [], "~~": [], "*": [], _: [] } as Record<Mark, number[]>;
  const openers = { "**": [], __: [], "~~": [], "*": [], _: [] } as Record<Mark, number[]>;
  const brackets = new Map<number, number>();
  // Stryker disable next-line ArrayDeclaration: a `]` with no `[` before it pops what's there, and nothing looks that up.
  const open: number[] = [];
  // Stryker disable next-line EqualityOperator: one step past the end reads no character.
  for (let at = 0; at < text.length; at++) {
    const char = text[at]!;
    if (char === "\\") {
      at++;
      continue;
    }
    if (char === "`") {
      // A code span binds tighter than links and emphasis, so what is inside it pairs with nothing outside it.
      const length = runAt(text, at);
      const closer = "`".repeat(length);
      let end = text.indexOf(closer, at + length);
      // Stryker disable next-line ConditionalExpression,EqualityOperator,UnaryOperator: with no closer, the search starts over and stops at the opening run, which skips the same text.
      while (end !== -1) {
        if (runAt(text, end) === length) break;
        end = text.indexOf(closer, end + runAt(text, end));
      }
      at = end === -1 ? at + length - 1 : end + length - 1;
      continue;
    }
    if (char === "[") open.push(at);
    // Stryker disable next-line ConditionalExpression,EqualityOperator: a `]` with no `[` sets a key nothing looks up.
    if (char === "]" && open.length > 0) brackets.set(open.pop()!, at);
    if (char !== "*" && char !== "_" && char !== "~") continue;
    const length = runAt(text, at);
    // The text's edges count as spaces. A run at the start opens before nothing and a run at the end closes after
    // nothing, so their edges change no pairing.
    // Stryker disable next-line StringLiteral: as above.
    const before = text[at - 1] ?? " ";
    // Stryker disable next-line StringLiteral: as above.
    const after = text[at + length] ?? " ";
    for (const mark of MARKS) {
      if (mark[0] !== char) continue;
      const size = mark.length;
      if (size > length || (char === "~" && length !== 2)) continue;
      // A run of exactly this mark after a space opens it.
      if (length === size && SPACE.test(before) && !SPACE.test(after)) openers[mark].push(at);
      if (SPACE.test(before)) continue;
      if (char === "_" && WORD.test(after)) continue;
      // A double mark closes on the run's last two, so `***both***` keeps `*both*` inside; a single only on a lone mark.
      if (size === 2) closers[mark].push(at + length - 2);
      else if (length === 1) closers[mark].push(at);
    }
    at += length - 1;
  }
  return { closers, openers, brackets };
}

/**
 * Reads a block's text into runs: escapes, code, links, emphasis and line breaks. Within a link's words, no link.
 *
 * @claim "Within a link's words, no link" registry/ouro/lib/ouro/parse-markdown.test.ts verify:testExists(registry/ouro/lib/ouro/parse-markdown.test.ts::parseMarkdown > reads links' targets, titles and escapes, and never puts a link inside a link)
 */
function inline(text: string, depth: number, linked = false): MarkdownInline[] {
  if (depth > MAX_DEPTH) return [{ type: "text", text }];
  const marks = scanMarks(text);
  const out: MarkdownInline[] = [];
  let buffer = "";
  const flush = () => {
    if (buffer !== "") out.push({ type: "text", text: buffer });
    buffer = "";
  };
  let i = 0;
  while (i < text.length) {
    const char = text[i]!;
    if (char === "\\") {
      const next = text.charAt(i + 1);
      if (next === "\n") {
        flush();
        out.push({ type: "break" });
        i += 2;
        continue;
      }
      if (PUNCTUATION.test(next)) {
        buffer += next;
        i += 2;
        continue;
      }
    }
    if (char === "\n") {
      flush();
      out.push({ type: "break" });
      i++;
      continue;
    }
    if (char === "`") {
      const length = runAt(text, i);
      // Only a run of the same length closes it; a longer run is part of the code.
      let end = text.indexOf("`".repeat(length), i + length);
      while (end !== -1 && runAt(text, end) !== length) end = text.indexOf("`".repeat(length), end + runAt(text, end));
      if (end === -1) {
        buffer += text.slice(i, i + length);
        i += length;
        continue;
      }
      flush();
      const code = text.slice(i + length, end).replace(/\n/g, " ");
      out.push({ type: "code", text: code.startsWith(" ") && code.endsWith(" ") && code.trim() !== "" ? code.slice(1, -1) : code });
      i = end + length;
      continue;
    }
    // Stryker disable next-line ConditionalExpression: a quick test before the pattern, which matches only at a `<`.
    if (!linked && char === "<") {
      const auto = /^<((?:https?|mailto):[^\s<>]+)>/i.exec(text.slice(i, i + 2048));
      if (auto !== null) {
        flush();
        out.push(link(auto[1]!, [{ type: "text", text: auto[1]! }]));
        i += auto[0].length;
        continue;
      }
    }
    // Stryker disable next-line ConditionalExpression,LogicalOperator: only a `[` that a `]` closes is in the map bracket reads.
    if (!linked && (char === "[" || (char === "!" && text[i + 1] === "["))) {
      const open = char === "!" ? i + 1 : i;
      const found = bracket(text, open, marks);
      if (found !== undefined) {
        flush();
        // A link's words hold no link; an image is never fetched: it stays its words, as a link to where it is.
        const words = inline(found.label, depth + 1, true);
        out.push(link(found.href, words.length > 0 ? words : [{ type: "text", text: found.href }]));
        i = found.end;
        continue;
      }
    }
    // A bare address starts a word, after a space or `*`, `_`, `~` or `(`, as GitHub's autolinks do.
    // Stryker disable next-line ConditionalExpression,EqualityOperator: a quick test before the pattern, which matches only at an `h`.
    if (!linked && (char === "h" || char === "H") && (i === 0 || /[\s*_~(]/.test(text[i - 1]!))) {
      const bare = /^https?:\/\/[^\s<>"'`]+/i.exec(text.slice(i, i + 2048));
      if (bare !== null) {
        // A sentence's closing marks are not part of the address.
        let address = bare[0].replace(/[.,:;!?'"*_~]+$/, "");
        // A closing bracket the address doesn't open belongs to the sentence, as in `(see https://example.com)`.
        if (address.endsWith(")") && address.split("(").length < address.split(")").length) address = address.slice(0, -1);
        flush();
        out.push(link(address, [{ type: "text", text: address }]));
        i += address.length;
        continue;
      }
    }
    if (char === "*" || char === "_" || char === "~") {
      const found = emphasis(text, i, marks, depth, linked);
      if (found !== undefined) {
        flush();
        out.push(found.node);
        i = found.end;
        continue;
      }
      const length = runAt(text, i);
      buffer += text.slice(i, i + length);
      i += length;
      continue;
    }
    buffer += char;
    i++;
  }
  flush();
  return out;
}

/** A link to `href` when it may open, else its words alone. */
function link(href: string, children: MarkdownInline[]): MarkdownInline {
  const safe = safeHref(href);
  return safe === undefined ? { type: "text", text: plain(children) } : { type: "link", href: safe, children };
}

/** A run's text without its marks. */
function plain(children: readonly MarkdownInline[]): string {
  return children.map((child) => ("text" in child ? child.text : "children" in child ? plain(child.children) : "\n")).join("");
}

/** `[label](href "title")` from the `[` at `start`, or undefined when it does not close. */
function bracket(text: string, start: number, marks: Marks): { label: string; href: string; end: number } | undefined {
  const close = marks.brackets.get(start);
  // Stryker disable next-line ConditionalExpression: without a `]`, the slice is empty and the target pattern matches nothing.
  if (close === undefined) return undefined;
  // The title's spaces and the closing spaces are separate branches, so a long run of spaces is read once.
  const target = /^\(\s*(<[^<>\n]*>|[^\s()]*(?:\([^\s()]*\)[^\s()]*)*)(?:\s+(?:"[^"\n]*"|'[^'\n]*')\s*|\s*)\)/.exec(text.slice(close + 1, close + 2049));
  if (target === null) return undefined;
  return { label: text.slice(start + 1, close), href: target[1]!.replace(/^<|>$/g, ""), end: close + 1 + target[0].length };
}

/** The emphasis that opens at `start` and closes later in the text, or undefined when it does not close. */
function emphasis(text: string, start: number, marks: Marks, depth: number, linked: boolean): { node: MarkdownInline; end: number } | undefined {
  const char = text[start]!;
  const length = runAt(text, start);
  if (char === "~" && length !== 2) return undefined;
  const size = Math.min(length, 2);
  const mark = char.repeat(size) as Mark;
  const before = text.charAt(start - 1);
  // An opener has text right after it, and `_` inside a word is not one.
  if (SPACE.test(text.charAt(start + length)) || (char === "_" && WORD.test(before))) return undefined;
  const closers = marks.closers[mark];
  // A closer within the opening run is part of it, as in `*****a`.
  const close = closers[firstAtLeast(closers, start + length)];
  if (close === undefined) return undefined;
  // A later opener of the same mark before the closer takes it, as in `*a *b*`.
  const openers = marks.openers[mark];
  // Stryker disable next-line EqualityOperator: an opener and a closer never stand at the same place.
  if ((openers[firstAtLeast(openers, start + size)] ?? Infinity) < close) return undefined;
  const children = inline(text.slice(start + size, close), depth + 1, linked);
  const node: MarkdownInline = char === "~" ? { type: "del", children } : size === 2 ? { type: "strong", children } : { type: "em", children };
  return { node, end: close + size };
}
