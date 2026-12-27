export { holdLastWords };

// A page's HTML with the last two words of each block of text held together by a no-break space, so none ends on one
// word alone: Chromium's `text-wrap: pretty` leaves a last word by itself once it fills about a third of the line, which on
// a phone is most long words. It is what Ouro HX's own text does, for a page written or built as HTML. The words, the tags
// and everything else in the file stay as they are, and a second run changes nothing.
//
// Left alone: a block of fewer than four words, a pair of over 24 characters, which might be wider than a narrow box, words
// in code, a break the writer put before the last word, a block that holds other blocks (they are read themselves), and
// what no person reads as text or a script owns (scripts, styles, comments, templates, <pre>, a hydrated island).

const LONGEST = 24;
const FEWEST = 4;
const SKIPPED = /<!--[\s\S]*?-->|<(script|style|pre|svg|textarea|template|astro-island)\b[\s\S]*?<\/\1\s*>/gi;
const BLOCK = /(<(p|li|dd|dt|figcaption|blockquote)\b[^>]*>)((?:(?!<(?:p|li|dd|dt|figcaption|blockquote|div|section|article|ul|ol|dl|pre|table|h[1-6])\b)[\s\S])*?)<\/\2\s*>/gi;
const HELD = /&nbsp;|&#160;|&#xa0;/i;

function holdBlock(html: string): string {
  // The text alone, with where each of its characters is in the HTML.
  const at: number[] = [];
  let text = "";
  for (const piece of html.matchAll(/<[^>]*>|[^<]+|</g)) {
    if (/^<./.test(piece[0])) continue;
    for (let i = 0; i < piece[0].length; i++) at.push(piece.index + i);
    text += piece[0];
  }
  const pair = /(\S+)([ \t\r\n]+)(\S+)\s*$/.exec(text);
  if (!pair || HELD.test(pair[3]!) || text.trim().split(/\s+/).length < FEWEST) return html;
  if (`${pair[1]} ${pair[3]}`.replace(/&#?\w+;/g, "x").length > LONGEST) return html;
  const start = at[pair.index + pair[1]!.length]!;
  const end = start + pair[2]!.length;
  // The space is in one run of text, no <br> follows it, and it isn't in code, where a space is a character to copy.
  if (html.slice(start, end) !== pair[2] || /<br\b/i.test(html.slice(end))) return html;
  if (/<(code|kbd|samp)\b(?![\s\S]*<\/\1)/i.test(html.slice(0, start))) return html;
  return `${html.slice(0, start)}&nbsp;${html.slice(end)}`;
}

function holdLastWords(html: string): string {
  const skipped = [...html.matchAll(SKIPPED)].map((match) => [match.index, match.index + match[0].length] as const);
  return html.replace(BLOCK, (block: string, open: string, _tag: string, inner: string, index: number) =>
    skipped.some(([from, to]) => index < to && index + block.length > from) ? block : open + holdBlock(inner) + block.slice(open.length + inner.length),
  );
}
