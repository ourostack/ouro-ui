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
 * The address a link may open: an absolute `http:`, `https:` or `mailto:` address, as written, or `undefined` for any
 * other (`javascript:`, `data:`, a relative path), which then stays text.
 *
 * Internal: Ouro UI components use it; apps don't need to.
 *
 * @claim "an absolute `http:`, `https:` or `mailto:` address" registry/ouro/lib/ouro/parse-markdown.test.ts verify:testExists(registry/ouro/lib/ouro/parse-markdown.test.ts::safeHref > opens only http, https and mailto addresses)
 */
function safeHref(href: string): string | undefined {
  const trimmed = href.trim();
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return undefined;
  }
  return url.protocol === "http:" || url.protocol === "https:" || url.protocol === "mailto:" ? trimmed : undefined;
}

const FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*([^`\s]*)[^`]*$/;
const HEADING = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
const RULE = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
const QUOTE = /^ {0,3}> ?/;
const ITEM = /^( {0,3})([-*+]|\d{1,9}[.)])([ \t]+|$)/;
const DELIMITER = /^ {0,3}\|?[ \t]*:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;
const blank = (line: string) => line.trim() === "";

/** Splits a table row into its cells' source, without the outer pipes; `\|` stays in its cell. */
function cells(line: string): string[] {
  const row = line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "");
  return row.split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, "|"));
}

/** Whether `line` starts a block other than a paragraph, so a paragraph ends before it. */
function startsBlock(line: string): boolean {
  return FENCE.test(line) || HEADING.test(line) || RULE.test(line) || QUOTE.test(line) || ITEM.test(line);
}

/**
 * Reads an agent's Markdown into blocks and runs of text, never into HTML: CommonMark's blocks (paragraphs, headings,
 * nested lists, quotes, fenced code, rules) with GitHub's tables, and inline bold, italic, strikethrough, code, links
 * and line breaks. Raw HTML stays text. A fence still open at the end is code so far, and an emphasis or code mark with
 * no closing mark yet stays text, so a reply that streams in never flips from formatted to plain.
 *
 * Internal: Ouro UI components use it; apps don't need to.
 *
 * @example
 * parseMarkdown("**Three** dinners"); // [{ type: "paragraph", children: [{ type: "strong", ... }, { type: "text", text: " dinners" }] }]
 * @claim "Reads an agent's Markdown into blocks" registry/ouro/lib/ouro/parse-markdown.test.ts verify:testExists(registry/ouro/lib/ouro/parse-markdown.test.ts::parseMarkdown > reads headings, paragraphs, quotes, rules and fenced code)
 * @claim "A fence still open at the end is code so far" registry/ouro/lib/ouro/parse-markdown.test.ts verify:testExists(registry/ouro/lib/ouro/parse-markdown.test.ts::parseMarkdown > keeps a reply steady while it streams: an open fence is code, an open mark is text)
 */
function parseMarkdown(source: string): MarkdownBlock[] {
  return blocks(source.replace(/\r\n?/g, "\n").replace(/\t/g, "    ").split("\n"));
}

function blocks(lines: readonly string[]): MarkdownBlock[] {
  const out: MarkdownBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i]!;
    if (blank(line)) {
      i++;
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence !== null) {
      const marker = fence[1]!;
      const indent = line.length - line.trimStart().length;
      const code: string[] = [];
      i++;
      let open = true;
      while (i < lines.length) {
        const next = lines[i]!;
        if (new RegExp(`^ {0,3}${marker[0] === "`" ? "`" : "~"}{${marker.length},}[ \\t]*$`).test(next)) {
          open = false;
          i++;
          break;
        }
        code.push(next.replace(new RegExp(`^ {0,${indent}}`), ""));
        i++;
      }
      out.push({ type: "code", language: fence[2]!, code: code.join("\n"), open });
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading !== null) {
      out.push({ type: "heading", depth: heading[1]!.length, children: inline(heading[2] ?? "") });
      i++;
      continue;
    }
    if (RULE.test(line)) {
      out.push({ type: "rule" });
      i++;
      continue;
    }
    if (QUOTE.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i]!)) quoted.push(lines[i++]!.replace(QUOTE, ""));
      out.push({ type: "quote", children: blocks(quoted) });
      continue;
    }
    const item = ITEM.exec(line);
    if (item !== null) {
      i = list(lines, i, out);
      continue;
    }
    if (line.includes("|") && i + 1 < lines.length && DELIMITER.test(lines[i + 1]!) && lines[i + 1]!.includes("-")) {
      const header = cells(line);
      const align = cells(lines[i + 1]!).map((cell) =>
        cell.startsWith(":") && cell.endsWith(":") ? "center" : cell.endsWith(":") ? "end" : cell.startsWith(":") ? "start" : undefined,
      );
      if (align.length === header.length) {
        const rows: MarkdownInline[][][] = [];
        i += 2;
        while (i < lines.length && !blank(lines[i]!) && lines[i]!.includes("|")) {
          const row = cells(lines[i]!);
          rows.push(header.map((_, column) => inline(row[column] ?? "")));
          i++;
        }
        out.push({ type: "table", align, header: header.map((cell) => inline(cell)), rows });
        continue;
      }
    }
    const paragraph: string[] = [line];
    i++;
    while (i < lines.length && !blank(lines[i]!) && !startsBlock(lines[i]!)) paragraph.push(lines[i++]!);
    out.push({ type: "paragraph", children: inline(paragraph.map((part) => part.trim()).join("\n")) });
  }
  return out;
}

/** Reads the list that starts at `lines[start]` into `out`, and returns the line after it. */
function list(lines: readonly string[], start: number, out: MarkdownBlock[]): number {
  const first = ITEM.exec(lines[start]!)!;
  const ordered = /\d/.test(first[2]!);
  const kind = ordered ? first[2]!.slice(-1) : first[2]!;
  const items: MarkdownBlock[][] = [];
  let i = start;
  while (i < lines.length) {
    const marker = ITEM.exec(lines[i]!);
    if (marker === null || (ordered ? marker[2]!.slice(-1) !== kind || !/\d/.test(marker[2]!) : marker[2] !== kind)) break;
    // The item's text starts after its marker; its other lines are indented at least that far.
    const width = marker[1]!.length + marker[2]!.length + Math.max(1, Math.min(marker[3]!.length, 4));
    const body: string[] = [lines[i]!.slice(marker[0]!.length)];
    i++;
    while (i < lines.length) {
      const next = lines[i]!;
      if (blank(next)) {
        // A blank line stays in the item only when indented text follows it.
        const after = lines.slice(i + 1).find((later) => !blank(later));
        if (after === undefined || after.length - after.trimStart().length < width) break;
        body.push("");
        i++;
        continue;
      }
      const indent = next.length - next.trimStart().length;
      if (indent >= width) body.push(next.slice(width));
      else if (!startsBlock(next) && !blank(body.at(-1)!)) body.push(next.trim());
      else break;
      i++;
    }
    items.push(blocks(body));
    if (i < lines.length && blank(lines[i]!)) {
      // A blank line keeps the list going only when the next item of it follows.
      const after = lines.slice(i).findIndex((later) => !blank(later));
      const next = after === -1 ? null : ITEM.exec(lines[i + after]!);
      if (next === null || next[1]!.length !== first[1]!.length) break;
      i += after;
    }
  }
  out.push({ type: "list", ordered, start: ordered ? Number.parseInt(first[2]!, 10) : 1, items });
  return i;
}

const PUNCTUATION = /[!-/:-@[-`{-~]/;
const WORD = /[\p{L}\p{N}]/u;

/** Reads a block's text into runs: escapes, code, links, emphasis and line breaks. */
function inline(text: string): MarkdownInline[] {
  const out: MarkdownInline[] = [];
  let buffer = "";
  const flush = () => {
    if (buffer !== "") out.push({ type: "text", text: buffer });
    buffer = "";
  };
  let i = 0;
  while (i < text.length) {
    const char = text[i]!;
    if (char === "\\" && i + 1 < text.length) {
      const next = text[i + 1]!;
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
      buffer = buffer.replace(/ +$/, "");
      flush();
      out.push({ type: "break" });
      i++;
      continue;
    }
    if (char === "`") {
      const run = /^`+/.exec(text.slice(i))![0];
      const close = text.indexOf(run, i + run.length);
      // Only a run of the same length closes it; a longer run is part of the code.
      let end = close;
      while (end !== -1 && text[end + run.length] === "`") end = text.indexOf(run, end + run.length + 1);
      if (end === -1) {
        buffer += run;
        i += run.length;
        continue;
      }
      flush();
      const code = text.slice(i + run.length, end).replace(/\n/g, " ");
      out.push({ type: "code", text: /^ .* $/.test(code) && code.trim() !== "" ? code.slice(1, -1) : code });
      i = end + run.length;
      continue;
    }
    if (char === "<") {
      const auto = /^<((?:https?|mailto):[^\s<>]+)>/i.exec(text.slice(i));
      if (auto !== null) {
        flush();
        out.push(link(auto[1]!, [{ type: "text", text: auto[1]! }]));
        i += auto[0].length;
        continue;
      }
    }
    if (char === "[" || (char === "!" && text[i + 1] === "[")) {
      const image = char === "!";
      const found = bracket(text, image ? i + 1 : i);
      if (found !== undefined) {
        flush();
        const words = inline(found.label);
        // An image is never fetched: it stays its words, as a link to where it is.
        out.push(link(found.href, words.length > 0 ? words : [{ type: "text", text: found.href }]));
        i = found.end;
        continue;
      }
    }
    // A bare address starts a word, after a space or `*`, `_`, `~` or `(`, as GitHub's autolinks do.
    if ((char === "h" || char === "H") && (i === 0 || /[\s*_~(]/.test(text[i - 1]!))) {
      const bare = /^https?:\/\/[^\s<>"'`]+/i.exec(text.slice(i));
      if (bare !== null) {
        // A sentence's closing marks are not part of the address.
        let address = bare[0].replace(/[.,:;!?'"*_~]+$/, "");
        if (address.endsWith(")") && (address.match(/\(/g) ?? []).length < (address.match(/\)/g) ?? []).length) address = address.slice(0, -1);
        flush();
        out.push(link(address, [{ type: "text", text: address }]));
        i += address.length;
        continue;
      }
    }
    if (char === "*" || char === "_" || char === "~") {
      const found = emphasis(text, i);
      if (found !== undefined) {
        flush();
        out.push(found.node);
        i = found.end;
        continue;
      }
      const run = new RegExp(`^\\${char}+`).exec(text.slice(i))![0];
      buffer += run;
      i += run.length;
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

/** `[label](href "title")` from `start`, or undefined when it does not close. */
function bracket(text: string, start: number): { label: string; href: string; end: number } | undefined {
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    const char = text[i]!;
    if (char === "\\") {
      i++;
      continue;
    }
    if (char === "[") depth++;
    else if (char === "]" && --depth === 0) {
      const target = /^\(\s*(<[^<>\n]*>|[^\s()]*(?:\([^\s()]*\)[^\s()]*)*)(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/.exec(text.slice(i + 1));
      if (target === null) return undefined;
      const href = target[1]!.replace(/^<|>$/g, "");
      return { label: text.slice(start + 1, i), href, end: i + 1 + target[0].length };
    }
  }
  return undefined;
}

/** The emphasis that opens at `start` and closes later in the text, or undefined when it does not close. */
function emphasis(text: string, start: number): { node: MarkdownInline; end: number } | undefined {
  const char = text[start]!;
  const run = new RegExp(`^\\${char}+`).exec(text.slice(start))![0];
  const size = char === "~" ? 2 : Math.min(run.length, 2);
  if (char === "~" && run.length !== 2) return undefined;
  const before = start === 0 ? " " : text[start - 1]!;
  const after = text[start + run.length] ?? " ";
  // An opener has text right after it, and `_` inside a word is not one.
  if (/\s/.test(after) || (char === "_" && WORD.test(before))) return undefined;
  const mark = char.repeat(size);
  for (let found = text.indexOf(mark, start + size); found !== -1; found = text.indexOf(mark, found + 1)) {
    // In `***both***` the strong mark closes on the run's last two, leaving `*both*` inside it.
    const close = size === 2 && text[found + 2] === char ? found + 1 : found;
    const inner = text.slice(start + size, close);
    if (inner === "" || /\s/.test(text[close - 1]!)) continue;
    const next = text[close + size] ?? " ";
    if (char === "_" && WORD.test(next)) continue;
    // A single mark never closes on half of a longer run, as in `*a **b** c*`.
    if (size === 1 && (text[close - 1] === char || text[close + 1] === char)) continue;
    // A later opener of the same mark inside takes this closer, as in `*a *b*`.
    if (new RegExp(`(?:^|\\s)${mark.replace(/./g, "\\$&")}(?![${char === "~" ? "~" : "*_"}\\s])`).test(inner)) return undefined;
    if (inner.includes("\n\n")) return undefined;
    const children = inline(inner);
    const node: MarkdownInline = char === "~" ? { type: "del", children } : size === 2 ? { type: "strong", children } : { type: "em", children };
    return { node, end: close + size };
  }
  return undefined;
}
