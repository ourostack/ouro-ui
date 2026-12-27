export { holdLastWords };

// A page's HTML with the last two words of each block of text held together by a no-break space, so none ends on one
// word alone: Chromium's `text-wrap: pretty` leaves a last word by itself once it fills about a third of the line, which on
// a phone is most long words. It is what Ouro HX's own text does, for a page written or built as HTML. Only that space
// changes, never a tag, and a second run changes nothing.
//
// Left alone: a block of a few words, a short last word, a pair that might be wider than a narrow box, words in code, a break the writer put before the last word, a block that holds other blocks (they are read themselves), and
// what no person reads as text or a script owns (scripts, styles, comments, templates, <pre>, a hydrated island).

const LONGEST = 24;
const FEWEST = 5;
// `text-wrap: pretty` brings a shorter last word company by itself at a phone's widths.
const SHORTEST = 7;

/** The blocks of text it holds. */
const TEXT = new Set(["p", "li", "dd", "dt", "figcaption", "blockquote"]);
/** What ends a block of text: another block, and what a script or the person fills. */
const ENDS = new Set([...TEXT, "div", "section", "article", "aside", "main", "header", "footer", "nav", "figure", "form", "ul", "ol", "dl", "table", "pre", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "textarea", "astro-island"]);
/** Skipped to its own end tag, the ones inside it counted: its text isn't the page's. */
const SKIPPED = new Set(["script", "style", "pre", "svg", "textarea", "template", "astro-island"]);
/** Skipped elements whose content is characters, not tags. */
const RAW = new Set(["script", "style", "textarea"]);
const CODE = new Set(["code", "kbd", "samp"]);
const NAME = /<(\/?)([a-z][^\s/>]*)/iy;
const SPACE = /[ \t\r\n]/;

/** Where the tag at `from` ends, or a negative number. A > in a quoted attribute, such as class="[&>svg]:size-4", doesn't end it. */
function tagEnd(html: string, from: number): number {
  for (let i = from; i < html.length; i++) {
    const c = html[i]!;
    if (c === ">") return i + 1;
    if (c !== '"' && c !== "'") continue;
    i = html.indexOf(c, i + 1);
    if (i < 0) return -1;
  }
  return -1;
}

interface Block {
  name: string;
  text: string;
  /** The text's characters' places in the HTML. */
  at: number[];
  /** How much of the text comes before its last <br>, and before the end of its last code. */
  broken: number;
  code: number;
}

/** The place in the HTML of the space to change, or null for a block that is left alone. */
function lastSpace({ text, at, broken, code }: Block): [from: number, to: number] | null {
  const back = (from: number, test: (character: string) => boolean) => {
    let i = from;
    while (i > 0 && test(text[i - 1]!)) i--;
    return i;
  };
  const end = back(text.length, (c) => /\s/.test(c));
  const last = back(end, (c) => /\S/.test(c));
  const space = back(last, (c) => SPACE.test(c));
  const before = back(space, (c) => /\S/.test(c));
  if (space === last || before === space || broken > space || code > space) return null;
  if (/&(?:nbsp|#160|#xa0);/i.test(text.slice(last, end)) || text.trim().split(/\s+/).length < FEWEST) return null;
  // An entity is one character.
  const [length, lastLength] = [text.slice(before, end), text.slice(last, end)].map((words) => words.replace(/&#?\w+;/g, "x").replace(/\s+/g, " ").length) as [number, number];
  if (length > LONGEST || lastLength < SHORTEST) return null;
  // One run of spaces, with no tag in it.
  const [from, to] = [at[space]!, at[last - 1]! + 1];
  return to - from === last - space ? [from, to] : null;
}

function holdLastWords(html: string): string {
  let out = "";
  let copied = 0;
  let block = null as Block | null;
  let code = 0;
  let i = 0;
  while (i < html.length) {
    if (html[i] !== "<" || !/[a-z/!]/i.test(html[i + 1] ?? "")) {
      const next = html.indexOf("<", i + 1);
      const end = next < 0 ? html.length : next;
      if (block) {
        for (let at = i; at < end; at++) block.at.push(at);
        block.text += html.slice(i, end);
        if (code) block.code = block.text.length;
      }
      i = end;
      continue;
    }
    if (html.startsWith("<!--", i)) {
      const end = html.indexOf("-->", i + 4);
      if (end < 0) break;
      i = end + 3;
      continue;
    }
    // A tag the file never ends has no more text after it.
    const end = tagEnd(html, i);
    if (end < 0) break;
    NAME.lastIndex = i;
    const tag = NAME.exec(html);
    if (!tag) {
      // A doctype.
      i = end;
      continue;
    }
    const closes = tag[1] === "/";
    const name = tag[2]!.toLowerCase();
    const empty = html[end - 2] === "/";
    i = end;
    if (closes && block?.name === name) {
      const space = lastSpace(block);
      if (space) {
        out += `${html.slice(copied, space[0])}&nbsp;`;
        copied = space[1];
      }
    }
    if (ENDS.has(name)) {
      block = !closes && TEXT.has(name) ? { name, text: "", at: [], broken: 0, code: 0 } : null;
      code = 0;
    } else if (CODE.has(name)) code = Math.max(0, code + (closes ? -1 : 1));
    else if (name === "br" && block) block.broken = block.text.length;
    if (closes || !SKIPPED.has(name) || empty) continue;
    const ends = new RegExp(RAW.has(name) ? `</${name}\\b` : `<(/?)${name}\\b`, "gi");
    for (let depth = 1; depth > 0; ) {
      ends.lastIndex = i;
      const found = ends.exec(html);
      const after = found ? tagEnd(html, ends.lastIndex) : -1;
      if (!found || after < 0) return out + html.slice(copied);
      i = after;
      if (found[1] !== "") depth--;
      else if (html[after - 2] !== "/") depth++;
    }
  }
  return out + html.slice(copied);
}
