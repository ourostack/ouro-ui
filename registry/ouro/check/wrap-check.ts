export { findWrapIssues, readHeroArt };
export type { HeroArt, WrapOptions };

import type { PageIssue } from "./size-check.ts";

// Runs in the page (page.evaluate), so nothing in it may close over anything outside its function. Text that wraps by
// accident rather than on purpose, read from the lines the browser drew: text fills the width it has, a line ends where
// the next word doesn't fit, and nothing on the page ends it sooner (#7319).
//
//   early-break     text whose lines are made to end before they are full, one finding for each cause on the page:
//                   `text-wrap: pretty` or `balance` on text that wraps, a no-break space between two ordinary words, a
//                   phrase of ordinary words held on one line inside running text (white-space: nowrap, or an
//                   inline-block with no look of its own), and a <br> or a typed new line in the middle of a sentence. A
//                   no-break space that joins a real pair passes: a number and its unit, an initial, a name (van
//                   Gogh, Ouro check), an abbreviation, a letter that numbers (Appendix a), a sign or a mark. So do code, controls and the page's navigation, whose words are labels
//   tall-heading    an h1 drawn at `displayPx` or larger that runs `tallLines` lines or more
//   one-word-line   text drawn at `bigPx` or larger, in three lines or more, with a line before its last that holds one
//                   word alone when the next line's first word would have fit beside it: a break by choice. Words too
//                   long to share a line at that size are the heading's size, not its wrapping, and pass
//   hard-break      a heading broken by hand: a <br> in it, or its words split into two or more block-level line spans
//                   (an icon's box, or a picture, isn't a line)
//   narrow-heading  a heading drawn at `bigPx` or larger, wrapped onto more lines than one, whose max-width holds it
//                   under `narrowShare` of the width its parent gives it
//
// An element opts out of a rule with data-ouro-allow="<rule ids>" and a reason in data-ouro-allow-why, as the other rules
// do. `element` names the element by its words, the same at every size; `detail` has this size's lines.

interface WrapOptions {
  displayPx?: number;
  tallLines?: number;
  bigPx?: number;
  narrowShare?: number;
}

function findWrapIssues({ displayPx = 36, tallLines = 5, bigPx = 28, narrowShare = 0.8 }: WrapOptions = {}): PageIssue[] {
  const issues: PageIssue[] = [];
  const counter = window as unknown as { __ouroCheckRef?: number };
  const ref = (el: Element) => {
    counter.__ouroCheckRef = (counter.__ouroCheckRef ?? 0) + 1;
    const id = `w${counter.__ouroCheckRef}`;
    el.setAttribute("data-ouro-check-ref", `${el.getAttribute("data-ouro-check-ref") ?? ""} ${id}`.trim());
    return id;
  };
  const optedOut = (el: Element, rule: string) => {
    for (let n: Element | null = el; n; n = n.parentElement) {
      const rules = (n.getAttribute("data-ouro-allow") ?? "").split(/\s+/);
      if ((rules.includes(rule) || rules.includes("all")) && (n.getAttribute("data-ouro-allow-why") ?? "").trim()) return true;
    }
    return false;
  };
  // Drawn: not hidden, inert or closed, shown by its styles, and bigger than the 1px of visually hidden text.
  const drawn = (el: Element) => {
    if (el.closest('[hidden], [inert], [aria-hidden="true"], details:not([open]) > :not(summary)')) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  };
  // The lines the browser drew, top to bottom, each the words on it, inline code and footnote marks included. A word split
  // across lines (at its hyphen) puts a piece on each. A code block and visually hidden text are left out.
  type Word = { text: string; whole: string; code: boolean; width: number };
  // Inline in the text around it: an inline box, or an inline-block that draws nothing of its own, which only holds its
  // words together. A badge or a chip has a background, a border or padding, and is an object in the line.
  const bare = (style: CSSStyleDeclaration) => style.backgroundColor === "rgba(0, 0, 0, 0)" && style.backgroundImage === "none" && [style.paddingLeft, style.borderLeftWidth].every((edge) => parseFloat(edge) === 0);
  const inLine = (el: Element) => {
    const style = getComputedStyle(el);
    return /^(inline|contents)$/.test(style.display) || (style.display === "inline-block" && bare(style));
  };
  // The box that lays a piece of text out: its nearest ancestor that isn't inline.
  const boxOf = (el: Element): Element => (inLine(el) && el !== document.body ? boxOf(el.parentElement!) : el);
  const linesOf = (el: Element) => {
    const rows: { top: number; height: number; words: Word[] }[] = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement!;
      if (parent.closest("pre") || !drawn(parent)) continue;
      const code = !!parent.closest("code, kbd, samp");
      for (const match of (node as Text).data.matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(node, match.index);
        range.setEnd(node, match.index + match[0].length);
        const boxes = [...range.getClientRects()].filter((b) => b.width > 0);
        // A word split across lines is named by the piece each line drew ("agent-" / "native?"), not the whole word twice.
        const pieces = boxes.length < 2 ? [match[0]] : boxes.map(() => "");
        if (boxes.length > 1) {
          for (let i = 0; i < match[0].length; i++) {
            range.setStart(node, match.index + i);
            range.setEnd(node, match.index + i + 1);
            const top = range.getBoundingClientRect().top;
            const at = boxes.findIndex((b) => Math.abs(b.top - top) < b.height / 2);
            pieces[Math.max(at, 0)] += match[0].charAt(i);
          }
        }
        for (const [index, box] of boxes.entries()) {
          const row = rows.find((r) => Math.abs(r.top - box.top) < Math.max(r.height, box.height) / 2);
          const word = { text: pieces[index]!, whole: match[0], code, width: box.width };
          if (row) row.words.push(word);
          else rows.push({ top: box.top, height: box.height, words: [word] });
        }
      }
    }
    rows.sort((a, b) => a.top - b.top);
    // Only the lines a person sees: none past a line clamp, and none a box that hides its overflow (this one, or one
    // around it, such as a clamp's or a max-height's) cuts off. A scroller's lines can be scrolled to, so they count.
    let top = -Infinity;
    let bottom = Infinity;
    for (let box: Element | null = el; box && box !== document.body; box = box.parentElement) {
      const style = getComputedStyle(box);
      if (style.overflowY !== "hidden" && style.overflowY !== "clip") continue;
      const rect = box.getBoundingClientRect();
      top = Math.max(top, rect.top + box.clientTop);
      bottom = Math.min(bottom, rect.top + box.clientTop + box.clientHeight);
    }
    const clamp = parseInt(String((getComputedStyle(el) as CSSStyleDeclaration & { webkitLineClamp: string }).webkitLineClamp), 10);
    const shown = rows.filter((row) => row.top + row.height / 2 >= top && row.top + row.height / 2 <= bottom).slice(0, clamp > 0 ? clamp : undefined);
    return shown.map((row) => row.words);
  };
  // Judged by the whole word, so a long token split at its hyphens stays unbreakable however short its last piece.
  const breakable = ({ whole, code }: Word) => {
    const word = whole.replace(/^\W+|\W+$/g, "");
    return !code && word.length > 1 && word.length <= 20 && !/[/:@=_<>{}()[\]]|\.\w/.test(word);
  };
  const nameOf = (el: Element) => el.textContent!.trim().replace(/\s+/g, " ");
  const describe = (el: Element) => {
    const words = nameOf(el);
    return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""} "${words.slice(0, 40)}${words.length > 40 ? "…" : ""}"`;
  };
  const show = (lines: Word[][]) => lines.map((line) => line.map((word) => word.text).join(" ")).join(" / ");
  const add = (el: Element, rule: string, detail: string) => {
    if (optedOut(el, rule)) return;
    issues.push({ ref: ref(el), rule, element: describe(el), detail });
  };
  const blocks = "h1, h2, h3, h4, h5, h6, p, li, dd, dt, blockquote, figcaption, [data-slot=description]";
  for (const el of document.querySelectorAll(blocks)) {
    // A block that holds blocks of its own (a list item with paragraphs) is judged through them.
    if (el.querySelector(blocks) || !drawn(el)) continue;
    const lines = linesOf(el);
    if (!lines.length) continue;
    const size = parseFloat(getComputedStyle(el).fontSize);
    // A flex or grid row's items wrap as boxes, such as a row of tags, not as lines of text.
    const flow = el.children.length < 2 || !/flex|grid/.test(getComputedStyle(el).display);
    if (el.tagName === "H1" && size >= displayPx && lines.length >= tallLines) add(el, "tall-heading", `${lines.length} lines at ${Math.round(size)}px: ${show(lines)}`);
    if (flow && size >= bigPx && lines.length > 2) {
      // Alone by choice, not by force: the next line's first word would have fit beside it.
      const column = el.clientWidth - parseFloat(getComputedStyle(el).paddingLeft) - parseFloat(getComputedStyle(el).paddingRight);
      const alone = lines.slice(0, -1).find((line, index) => line.length === 1 && breakable(line[0]!) && line[0]!.width + size / 4 + lines[index + 1]![0]!.width <= column);
      if (alone) add(el, "one-word-line", `"${alone[0]!.text}" alone on a line at ${Math.round(size)}px: ${show(lines)}`);
    }
    if (!/^H[1-6]$/.test(el.tagName)) continue;
    const spans = [...el.querySelectorAll("*")].filter((child) => {
      const display = getComputedStyle(child).display;
      return /^(block|flex|grid|list-item|table)$/.test(display) && nameOf(child) && !child.querySelector("img, svg, picture, video, canvas") && drawn(child);
    });
    if (el.querySelector("br")) add(el, "hard-break", "a <br> breaks it by hand");
    else if (spans.length > 1) add(el, "hard-break", `its words are split into ${spans.length} block-level line spans`);
    const max = getComputedStyle(el).maxWidth;
    const room = el.parentElement!.clientWidth - parseFloat(getComputedStyle(el.parentElement!).paddingLeft) - parseFloat(getComputedStyle(el.parentElement!).paddingRight);
    const width = el.getBoundingClientRect().width;
    if (size >= bigPx && lines.length > 1 && max !== "none" && width < room * narrowShare)
      add(el, "narrow-heading", `max-width ${max} holds it to ${Math.round(width)}px of the ${Math.round(room)}px its parent gives it: ${show(lines)}`);
  }

  // early-break: every box of running text on the page, read once, and what in it ends a line before it is full. One finding
  // for each cause, whatever number of texts it touches, since one line of CSS or one habit makes them all.
  const labels = "nav, [role=navigation], button, select, option, textarea, [contenteditable], [role=button], [role=tab], [role=option], [role^=menuitem], pre, script, style, noscript, template, svg, address";
  const boxes = new Map<Element, Text[]>();
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    const parent = node.parentElement!;
    if (!(node as Text).data.trim() || parent.closest(labels) || !drawn(parent)) continue;
    const box = boxOf(parent);
    boxes.set(box, [...(boxes.get(box) ?? []), node as Text]);
  }
  const early = new Map<string, { first: Element; count: number; example: string; fix: string }>();
  const pairs = (items: string[]) => items.slice(1).map((item, index) => [items[index]!, item] as const);
  const list = (words: string) => new Set(words.split(" "));
  // Words that nothing ends on; a label can end on others ("The account you sign in with").
  const joined = list("a an the and or nor than your our my their its");
  // Words that carry a sentence on from the line above, and words that do unless that line asks a question ("How it gets to you", "by post").
  const onward = list("and but or nor that because so if then than as they it we you he she is are was were has have had");
  const placing = list("of to with for from by at in on into onto after before until without during between through over under about across near which who where when while");
  const small = new Set([...joined, ...onward, ...placing, ..."i his these those this there here not no all be been can will may do does".split(" ")]);
  // The small words inside a name or a citation: van Gogh, de Gaulle, et al.
  const particles = new Set("van von der den de del della di da do dos das du la le el al et bin ibn ter".split(" "));
  // A word that takes a letter as its number: Appendix a.
  const lettered = /^(appendix|annex|exhibit|figure|fig|table|section|part|step|option|chapter|type|plan|group|item|note|class|grade|level|clause|question|answer)$/i;
  // A box's words as they run on through its links and emphasis. Words in code, or under an opt-out with its reason, read as
  // signs, which join as they like.
  const wordsOf = (nodes: Text[]) => nodes.map((node) => (node.parentElement!.closest("code, kbd, samp") || optedOut(node.parentElement!, "early-break") ? node.data.replace(/\S/g, "#") : node.data)).join("");
  // The page's names: words it writes with a capital in the middle of a sentence, so "Ouro check" is a name and "Then it" isn't.
  const names = new Set(["Ouro"]);
  for (const nodes of boxes.values()) for (const [, name] of wordsOf(nodes).matchAll(/[\p{Ll}\d,;]\s+(\p{Lu}[\p{L}\p{M}]+)/gu)) if (!small.has(name!.toLowerCase())) names.add(name!);
  // Two words nothing ties together: both are words in a script with capitals, neither is a number, an initial or an
  // abbreviation, and they aren't a name. English's "a" is a word; elsewhere one letter is a preposition typesetters hold.
  const ordinary = (before: string, after: string) => {
    const [a, b] = [before, after].map((word) => word.replace(/^[^\p{L}\d]+|[^\p{L}\d]+$/gu, "")) as [string, string];
    const letter = (word: string) => /^\p{L}$/u.test(word) && !(/^a$/i.test(word) && /^(en\b|$)/i.test(document.documentElement.lang));
    if (![a, b].every((word) => /[\p{Lu}\p{Ll}]/u.test(word) && !/\d/.test(word) && !letter(word))) return false;
    if ((/\.$/.test(before) && a.length < 5) || (/^a$/i.test(b) && lettered.test(a))) return false;
    const named = (word: string) => /\p{Lu}/u.test(word) || particles.has(word);
    return !(named(a) && named(b)) && !(names.has(a) && !small.has(b));
  };
  // A break inside a running sentence, known by the words on each side: one that nothing ends on before it, or one that carries
  // on after it. A label over its value, the lines of a list and a signature have neither. Their last words, a capital and a
  // full stop don't tell them from a sentence, so a break with nothing else to go by passes: a miss costs less than a false alarm.
  const midSentence = (before: string, after: string, least: number) => {
    const [head, tail] = [before.trim(), after.trim().replace(/^["'“”‘’«»([]+\s*/, "")];
    if (head.length < least || /[.!?…:。！？：]["'“”‘’«»)\]]*$/.test(head)) return false;
    const first = (text: string) => /^([—–]|[\p{L}\p{M}]+)/u.exec(text)?.[0].toLowerCase() ?? "";
    if (joined.has(/[\p{L}\p{M}]+$/u.exec(head)?.[0] ?? "")) return /^([\p{L}\d#]|\p{Sc}\s?\d)/u.test(tail);
    // Lines that open alike are a list's.
    if (first(head) && first(head) === first(tail)) return false;
    if (/[—–]$/.test(head)) return /^\p{Ll}/u.test(tail);
    // After a dash, words such as "the" and "with" may open a signature.
    if (/^[—–]/.test(tail)) return /^[—–]\s*(?!(the|a|an|your|our|my|yours|all|everyone|love|with|from)\b)\p{Ll}/u.test(tail);
    const next = /^\p{Ll}+/u.exec(tail)?.[0] ?? "";
    return onward.has(next) || (placing.has(next) && !/^(what|where|when|who|whose|which|how|why)\b/i.test(head));
  };
  for (const [box, nodes] of boxes) {
    const found: [name: string, example: string, fix: string][] = [];
    const style = getComputedStyle(box);
    const wrap = (style as CSSStyleDeclaration & { textWrapStyle?: string }).textWrapStyle;
    if (wrap === "pretty" || wrap === "balance") found.push([`text-wrap: ${wrap}`, "", "take it off, so each line fills before the next starts"]);
    const run = wordsOf(nodes);
    const held = run.split(/[^\S\u00a0\u202f]+/).flatMap((words) => pairs(words.split(/[\u00a0\u202f]+/))).find(([before, after]) => ordinary(before, after));
    if (held) found.push(["a no-break space between ordinary words", held.join(" "), "type a plain space, and keep &nbsp; for a real pair such as 8 px"]);
    const phrase = [...box.querySelectorAll("*")].find((el) => {
      const words = el.textContent!.trim();
      if (words.length >= run.trim().length || el.closest(`a, code, kbd, samp, time, abbr, ${labels}`) || !nodes.some((node) => el.contains(node)) || optedOut(el, "early-break")) return false;
      const own = getComputedStyle(el);
      const holds = bare(own) && (own.display === "inline-block" || (own.display === "inline" && own.whiteSpace === "nowrap" && style.whiteSpace !== "nowrap"));
      return holds && pairs(words.split(/\s+/)).some(([before, after]) => ordinary(before, after));
    });
    if (phrase) found.push(["a phrase held on one line inside running text", nameOf(phrase).slice(0, 40), "let it wrap: take off white-space: nowrap, or the inline-block"]);
    // A heading's own <br> is hard-break's.
    const breaks = box.matches("h1, h2, h3, h4, h5, h6") ? [] : [...box.querySelectorAll("br")];
    // The words between one break and the next, or an end of the box.
    const between = (from: Element | undefined, to: Element | undefined) =>
      wordsOf(nodes.filter((node) => (!from || from.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) && (!to || to.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_PRECEDING)));
    if (breaks.some((br, index) => !optedOut(br, "early-break") && midSentence(between(breaks[index - 1], br), between(br, breaks[index + 1]), 20))) found.push(["a <br> in the middle of a sentence", "", "take it out"]);
    const typed = /^(pre-line|pre-wrap|break-spaces)$/.test(style.whiteSpace) ? run.split("\n") : [];
    if (pairs(typed).some(([before, after]) => midSentence(before, after, 40))) found.push(["a new line typed in the middle of a sentence", "", "join the lines, and let the text wrap"]);
    // Only text that wraps here has a line to end early.
    if (!found.length || linesOf(box).length < 2 || optedOut(box, "early-break")) continue;
    for (const [name, example, fix] of found) {
      const seen = early.get(name);
      if (seen) seen.count++;
      else early.set(name, { first: box, count: 1, example, fix });
    }
  }
  for (const [name, { first, count, example, fix }] of early)
    issues.push({
      ref: ref(first),
      rule: "early-break",
      element: name,
      detail: `${name}${example ? ` ("${example}")` : ""} ends lines early in ${count} ${count === 1 ? "text" : "texts"}, such as ${describe(first)}: ${fix}`,
    });
  return issues;
}

interface HeroArt {
  ref: string;
  element: string;
  src: string;
  /** The page's own background is dark: its dark theme, or a page that is dark in its light theme too. */
  darkPage: boolean;
}

// The page's hero art: the largest picture drawn in the first screen, at least `minArea` CSS pixels, with the file it
// shows. Ouro check reads it in light and in dark at each size, and a dark page that shows the light file has no night
// art (dark-art). A picture marked data-ouro-allow="dark-art", with its reason, is left out. So is a picture of the thing
// the page is about, such as a cook's photo of their soup: a photograph has no night twin. The page says which those are
// in its structured data, as the `image` of a Recipe, a Product or any other thing but the site or the app itself.
function readHeroArt({ minArea = 60000 }: { minArea?: number } = {}): HeroArt | null {
  const counter = window as unknown as { __ouroCheckRef?: number };
  // The relative luminance of an opaque colour; a see-through one (a transparent body) reads as nothing.
  const luminance = (colour: string) => {
    const [r, g, b, a = 1] = colour.match(/[\d.]+/g)!.map(Number) as [number, number, number, number?];
    const linear = (c: number) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    return a < 0.5 ? null : 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  };
  const background = luminance(getComputedStyle(document.body).backgroundColor) ?? luminance(getComputedStyle(document.documentElement).backgroundColor) ?? 1;
  const allowed = (img: Element) => {
    const holder = img.closest("[data-ouro-allow]");
    return !!holder && /(^|\s)(dark-art|all)(\s|$)/.test(holder.getAttribute("data-ouro-allow")!) && !!holder.getAttribute("data-ouro-allow-why")?.trim();
  };
  // Paths only, as structured data names the public address and the page may be served from another.
  const pathOf = (src: string) => (URL.canParse(src, document.baseURI) ? new URL(src, document.baseURI).pathname : src);
  const subjects = new Set<string>();
  const addSubjects = (node: unknown, isImage = false): void => {
    if (typeof node === "string") {
      if (isImage) subjects.add(pathOf(node));
    } else if (Array.isArray(node)) node.forEach((item) => addSubjects(item, isImage));
    else if (node && typeof node === "object") {
      const site = [(node as { "@type"?: unknown })["@type"]].flat().some((type) => /(WebSite|WebPage|Application|Organization)$/.test(String(type)));
      for (const [key, value] of Object.entries(node)) addSubjects(value, (key === "image" && !site) || (isImage && /^(url|contentUrl)$/.test(key)));
    }
  };
  for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      addSubjects(JSON.parse(script.textContent!));
    } catch {
      // Structured data that isn't JSON names nothing.
    }
  }
  const area = (img: Element) => img.getBoundingClientRect().width * img.getBoundingClientRect().height;
  const hero = [...document.images]
    .filter((img) => {
      const r = img.getBoundingClientRect();
      return r.top < innerHeight && r.bottom > 0 && area(img) >= minArea && img.currentSrc && img.checkVisibility({ visibilityProperty: true }) && !allowed(img) && !subjects.has(pathOf(img.currentSrc));
    })
    .sort((a, b) => area(b) - area(a))[0];
  if (!hero) return null;
  counter.__ouroCheckRef = (counter.__ouroCheckRef ?? 0) + 1;
  const id = `w${counter.__ouroCheckRef}`;
  hero.setAttribute("data-ouro-check-ref", `${hero.getAttribute("data-ouro-check-ref") ?? ""} ${id}`.trim());
  const alt = hero.alt.trim();
  return { ref: id, element: alt ? `img "${alt.slice(0, 40)}${alt.length > 40 ? "…" : ""}"` : "img", src: hero.currentSrc, darkPage: background < 0.2 };
}
