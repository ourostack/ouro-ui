export { findForNowIssues };

import type { PageIssue } from "./size-check.ts";

// Runs in the page (page.evaluate), so nothing in it may close over anything outside its function.
//
//   for-now  words that are only true for now, typed into the page: a version number, what is coming, what isn't ready
//            yet, a beta or an "Experimental" label. They go wrong by themselves, on a day nobody is looking. A line
//            whose end is tied to its source (settleHtml, until or since in lib/ouro/live-facts.ts) carries data-ouro-
//            read and passes, because it goes by itself. A version beside its date ("1.2, 3 December 2026") is history
//            and passes, as does what the other text rules leave out: code, editable text and anything not drawn.
//
// It reads a list of words, so it reports and never fails a check: a stale line in other words is the fresh reader's to
// find (feel/critic), and a quote can use these words and stay true. An element opts out with data-ouro-allow="for-now"
// and a reason in data-ouro-allow-why.

function findForNowIssues(): PageIssue[] {
  const issues: PageIssue[] = [];
  const counter = window as unknown as { __ouroCheckRef?: number };
  const ref = (el: Element) => {
    counter.__ouroCheckRef = (counter.__ouroCheckRef ?? 0) + 1;
    const id = `t${counter.__ouroCheckRef}`;
    el.setAttribute("data-ouro-check-ref", `${el.getAttribute("data-ouro-check-ref") ?? ""} ${id}`.trim());
    return id;
  };
  const optedOut = (el: Element) => {
    for (let n: Element | null = el; n; n = n.parentElement) {
      const rules = (n.getAttribute("data-ouro-allow") ?? "").split(/\s+/);
      if ((rules.includes("for-now") || rules.includes("all")) && (n.getAttribute("data-ouro-allow-why") ?? "").trim()) return true;
    }
    return false;
  };
  const places = "(?:the )?(?:app store|google play|play store|mac app store|microsoft store|iphone|ipad|ios|android|mac|macos|windows|linux|web)";
  const things = "(?:apps?|version(?: \\d+(?:\\.\\d+)*)?|release|update|support|build|android|ios|iphone|ipad|sync|maps)";
  const not = "(?:not|isn['’]t|aren['’]t)";
  const never = "(?:haven['’]t|hasn['’]t|have not|has not)";
  // Stands for words the rule leaves out, so the words on either side of them never touch.
  const gap = "\uFFFC";
  // Up to n characters of one sentence; the point in "iOS 18.2" doesn't end it.
  const within = (n: number) => `(?:[^.!?\\n]|\\.(?=\\d)){0,${n}}`;
  // About something of the reader's: "It looks like your invoice", not "Sync for your notes" or "The app your team uses".
  const yours = `(?<!(?<!\\b(?:for|with|to|on|in|from|of|by|into|across|between|(?:that|which) \\w+|${things}) )\\byour (?:(?!\\b(?:and|but|which|that|while|because)\\b)[^.!?,;:—–\\n]){0,60})`;
  // A refund or an invoice that hasn't been released is somebody's account, not the product.
  const money = "(?<!\\b(?:refund|deposit|payment|payout|invoice|fund|money|salary|result|grade)s?\\b[^.!?\\n]{0,40})";
  const signUps = "(?:sign-?ups?|registrations?|testers)";
  const elsewhere = "(?! (?:home|back|out|in|up|down|there|here|from|over|to)\\b)";
  const phrases: [string, RegExp][] = [
    ["what is coming", new RegExp(`\\bcoming (?:soon|later|(?:in|with) (?:an?|the next|the new|version|v?\\d+(?:\\.\\d+)*)|to ${places})\\b|\\b(?:launching|available|arriving|out|here) (?:very )?soon\\b(?! (?:after|as)\\b)|\\blaunching (?:in|on|this|next) \\w+`, "i")],
    ["what is on its way", new RegExp(`\\bon (?:its|the|their) way to ${places}\\b|\\b${things}\\b[^.!?\\n]{0,30}\\bon (?:its|the|their) way\\b${elsewhere}|(?<!\\b(?:order|parcel|package|delivery|driver|courier|bus|train|taxi|car|ride|food|help)s? )\\b(?:is|are) on (?:its|the|their) way\\b${elsewhere}`, "i")],
    ["what comes later", new RegExp(`\\b(?:the |our |a )?(?:next|later|future|upcoming) (?:version|release|update)\\b|\\blater this (?:week|month|year|spring|summer|autumn|fall|winter)\\b|\\b${places} is next\\b|\\b(?:support|sync|app)\\b[^.!?\\n]{0,30}\\b(?:is|are) planned\\b|\\bwe(?:['’]re planning| are planning| plan) to\\b`, "i")],
    ["how it is for now", /\bfor now\b|\bfor the time being\b|\bat the moment\b|\bat present\b|\bas of (?:this writing|today)\b|\bcurrently (?:(?:\w+ )?only|not|un(?:available|supported|released)|in (?:beta|review|testing|development)|being|supports?|working on|testing)\b/i],
    ["what isn't ready", new RegExp(`\\bnot yet (?:available|supported|released|out)\\b|\\b${not} (?:available|supported|released|out)(?: \\w+){0,3} yet\\b|\\bnot yet (?:on|in) ${places}\\b|\\b${not} (?:on|in) ${places} yet\\b|\\bnot open (?:for|to) (?:new )?${signUps} yet\\b|\\b${signUps} (?:(?:(?:are|is) )?not|aren['’]t|isn['’]t) open yet\\b|\\b${things}\\b[^.!?\\n]{0,30}\\b${not} (?:ready|finished|done) yet\\b|\\b(?:is not|are not|isn['’]t|aren['’]t) yet\\b|\\b(?:don['’]t|doesn['’]t|do not|does not) (?:yet )?support\\b[^.!?\\n]{0,30}\\byet\\b|\\b${never} (?:shipped|released|launched|built)\\b|${yours}${money}\\b${never} been (?:proven|released|launched)\\b${within(60)}\\byet\\b|(?<!\\byour (?:\\w+ ){0,3})\\b${things}\\b${within(30)}\\b${never} been (?:tested|built)\\b${within(60)}\\byet\\b|\\bno (?:\\w+ )?(?:app|version|release|update|support|build|date) yet\\b|\\bno (?:native|official) (?:[\\w-]+ ){0,2}plug-?in yet\\b(?!\\?)|\\bstill (?:being built|in development|working on)\\b|\\bunder construction\\b`, "i")],
    ["what waits for a review", new RegExp(`\\b(?:waiting for|pending) (?:app review|(?:apple|google)\\b|(?:review|approval) (?:by|from|with) )|\\bin review (?:by|with) \\w+|\\b(?:apps?|version(?: \\d+(?:\\.\\d+)*)?|update)\\b[^.!?\\n]{0,20}\\b(?:waiting for|in|pending) (?:review|approval)\\b`, "i")],
    ["a test stage", /\b(?:in|the|our|an?|public|open|closed|private) (?:beta|alpha|early access)\b|\bearly access\b/i],
    ["which version is out", /\b(?:today['’]s|the latest|the newest) (?:version|release)\b|\b(?:the current|this) (?:version|release) (?:is|has|adds|brings|needs|requires|works|only)\b/i],
    ["a version number", /\bversion \d+(?:\.\d+)*\b|\b(?:version|release|download): ?v?\d+(?:\.\d+)*\b|\bv\d+(?:\.\d+)+\b|(?<![\d.])\d+\.\d+\.\d+(?!\.?\d)|\b(?:this is|in|since|from|until|update to) \d+\.\d+(?=\W*$|[,:;)]|\. )/i],
  ];
  // A phrase can run over a line break ("Coming<br>Soon"), though the open part of a pattern can't, nor "In review" over
  // "By Sam".
  const kinds = phrases.map(([kind, { source }]): [string, RegExp] => [kind, new RegExp(kind === "what waits for a review" ? source : source.replace(/ /g, "[ \\n]"), "gi")]);
  // Said by a piece of text on its own: a badge beside a name, or a line that is only this.
  const labels: Record<string, RegExp> = {
    "what isn't ready": /^\W*not open yet[^\w?]*$/i,
    "what waits for a review": /^waiting for review\W*$/i,
    "a test stage": /^\W*(?:beta|alpha|experimental)\s*(?:\W*$|[—–:·])/i,
    "a version number": /\b(?:this is|in|since|from|until|update to) \d+\.\d+\W*$/i,
  };
  const months = "(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\\.?";
  const dated = new RegExp(`\\b\\d{1,2} ${months},? \\d{4}\\b|\\b${months} \\d{1,2},? \\d{4}\\b|\\b\\d{4}-\\d\\d-\\d\\d\\b`);
  const history = (el: Element) => {
    const row = el.closest("li, tr, article, h1, h2, h3, h4, p") ?? el;
    return row.querySelector("time") !== null || dated.test(row.textContent!);
  };
  const skip = 'code, pre, kbd, samp, var, script, style, noscript, template, textarea, [contenteditable]:not([contenteditable="false"]), [data-ouro-read]';
  const drawn = (el: Element) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
  type Match = { start: number; end: number; said: string };
  type Piece = { el: Element; start: number; end: number };
  type Block = { text: string; pieces: Piece[]; breaks: number[] };
  // Each block's words, read once with their spaces collapsed, and where each piece of text is in them. A sentence with a
  // word in bold is several pieces, and only the whole sentence says whether "not open yet" is about a pharmacy.
  const blocks = new Map<Element, Block>();
  const blockOf = (el: Element): Element => (el.parentElement && getComputedStyle(el).display.startsWith("inline") ? blockOf(el.parentElement) : el);
  const add = (block: Block, raw: string, el?: Element) => {
    const text = raw.replace(/\s+/g, " ");
    const start = block.text.length;
    block.text += /[^ \n]$/.test(block.text) ? text : text.trimStart();
    if (el && block.text.length > start) block.pieces.push({ el, start, end: block.text.length });
  };
  const goesOn = /^\s*(?:[a-z]|(?:Not|In|On|Is|Isn|Are|Aren|Has|Hasn|Review)\b)/;
  const unfinished = /\b(?:an?|the|for|to|on|in|with|of|and|or|by|from|is|are|support)\s*$/i;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let last: Element | undefined;
  let broken: Element | undefined;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement!;
    if (node instanceof Element) {
      if (node.tagName === "BR" && drawn(el) && getComputedStyle(node).display !== "none") broken = blockOf(el);
      continue;
    }
    if (!drawn(el)) continue;
    const at = blockOf(el);
    let block = blocks.get(at);
    if (!block) blocks.set(at, (block = { text: "", pieces: [], breaks: [] }));
    // Another block came between this block's words, so they aren't read together.
    else if (last !== at) add(block, gap);
    last = at;
    // A <br> ends a clause, unless the next line goes on ("Sync isn't<br>ready yet", "iPhone app<br>In review") or this one
    // can't end here ("Support for<br>Windows").
    if (broken && node.textContent!.trim()) {
      if (broken === at && block.text) {
        block.text = (block.text.endsWith(" ") ? block.text.slice(0, -1) : block.text) + (goesOn.test(node.textContent!) || unfinished.test(block.text.slice(-12)) ? " " : "\n");
        block.breaks.push(block.text.length - 1);
      }
      broken = undefined;
    }
    if (el.closest(skip) || optedOut(el)) add(block, gap);
    else add(block, node.textContent!, el);
  }
  const spans = (pattern: RegExp, text: string, from = 0): Match[] =>
    [...text.matchAll(new RegExp(pattern, "gi"))].map((m) => ({ start: from + m.index, end: from + m.index + m[0].length, said: m[0].trim().replace(/\s+/g, " ") }));
  const isWord = (char: string | undefined) => char !== undefined && /\w/.test(char);
  // "His music was <em>experimental</em>." is a sentence with a word styled, not a label. A badge is a box of its own.
  const inSentence = ({ el, start, end }: Piece, lines: string, at: Element, pieces: Piece[]) => {
    const words = lines.slice(start, end);
    if (!/experimental|not open yet/i.test(words) || (el !== at && getComputedStyle(el).display !== "inline")) return false;
    const before = lines[lines[start - 1] === " " ? start - 2 : start - 1];
    const after = words.endsWith("\n") ? "\n" : lines[lines[end] === " " ? end + 1 : end];
    // Plain text that goes on past a name or code, "Experimental <a>React</a> features", not a label with a link after it.
    if (el === at && /experimental\s*$/i.test(words) && after !== undefined && (isWord(after) || after === gap)) {
      const next = after === gap ? end : (pieces.find((piece) => piece.start >= end)?.end ?? end);
      if (/\w/.test(lines.slice(next).split("\n", 1)[0]!)) return true;
    }
    return (after !== undefined && /[a-z,;?]/.test(after)) || (before !== undefined && !/[:.!?(|·•—–\n]/.test(before) && !/^\W*[A-Z]/.test(words));
  };
  // What a piece says by itself: a label, or a phrase with no space between it and the next piece ("Tide" beside "Coming soon").
  const alone = (piece: Piece, text: string, lines: string, at: Element, pieces: Piece[], kind: string, pattern: RegExp): Match[] => {
    const raw = text.slice(piece.start, piece.end);
    const from = piece.start + raw.length - raw.trimStart().length;
    const words = raw.trim();
    const label = labels[kind];
    const found = label && label.test(words) && !inSentence(piece, lines, at, pieces) ? spans(label, words, from) : [];
    const joined = (at: number) => isWord(text[at - 1]) && isWord(text[at]);
    const [left, right] = [joined(piece.start), joined(piece.end)];
    if (left || right) found.push(...spans(pattern, words, from).filter((m) => (left && m.start === piece.start) || (right && m.end === piece.end)));
    return found;
  };
  // A label that is a whole line, whatever part of it a tag styles: "Not <b>open</b> yet". From its first letter to its last.
  const wholeLines = (lines: string, label: RegExp | undefined): Match[] => {
    const found: Match[] = [];
    let from = 0;
    for (const line of label ? lines.split("\n") : []) {
      for (const m of spans(label!, line.trimEnd(), from)) {
        const words = lines.slice(m.start, m.end);
        found.push({ ...m, start: m.start + Math.max(0, words.search(/\w/)), end: m.end - words.match(/\W*$/)![0].length });
      }
      from += line.length + 1;
    }
    return found;
  };
  const done = new Set<Element>();
  const report = (el: Element, [kind, said]: [string, string], words: string, where = "") => {
    if (["a version number", "which version is out"].includes(kind) && history(el)) return;
    done.add(el);
    const name = (el.textContent!.trim() || words).replace(/\s+/g, " ");
    const at = el.tagName.toLowerCase() + (el.id ? `#${el.id}` : "");
    issues.push({ ref: ref(el), rule: "for-now", element: `${at} "${name.slice(0, 40)}${name.length > 40 ? "…" : ""}"`, detail: `says ${kind}${where}: "${said}"` });
  };
  // A phrase inside one piece is that piece's element's; one that runs from a piece into another is the block's, told last.
  const split: [Element, [string, string], string][] = [];
  for (const [at, { text, pieces, breaks }] of blocks) {
    // The same words with every break a line's end: a label on its own line is one in lower case too.
    const chars = breaks.length ? text.split("") : [];
    for (const place of breaks) chars[place] = "\n";
    const lines = breaks.length ? chars.join("") : text;
    const hits = new Map<Piece, [string, string]>();
    let crossing: [string, string] | undefined;
    for (const [kind, pattern] of kinds) {
      const own = pieces.map((piece) => alone(piece, text, lines, at, pieces, kind, pattern));
      const said = pieces.map((piece, i) => own[i]![0]);
      let i = 0;
      const place = (match: Match, label = false) => {
        while (i < pieces.length - 1 && pieces[i]!.end <= match.start) i += 1;
        if (match.end <= pieces[i]!.end) said[i] ??= label ? undefined : match;
        else {
          let taken = false;
          for (let j = i; j < pieces.length && pieces[j]!.start < match.end; j += 1) taken ||= own[j]!.some((o) => o.start < match.end && match.start < o.end);
          if (!taken) crossing ??= [kind, match.said];
        }
      };
      for (const match of spans(pattern, text)) place(match);
      for (const by of new Set([text, kind === "a version number" ? text : lines])) {
        i = 0;
        for (const match of wholeLines(by, labels[kind])) place(match, true);
      }
      pieces.forEach((piece, n) => {
        if (said[n] && !hits.has(piece)) hits.set(piece, [kind, said[n]!.said]);
      });
    }
    for (const piece of pieces) {
      const hit = hits.get(piece);
      if (hit && !done.has(piece.el)) report(piece.el, hit, text.slice(piece.start, piece.end));
    }
    if (crossing) split.push([at, crossing, text]);
  }
  for (const el of document.body.querySelectorAll("[title], [aria-label], img[alt], [placeholder]")) {
    if (el.closest(skip) || !drawn(el) || optedOut(el)) continue;
    for (const name of ["title", "aria-label", "alt", "placeholder"]) {
      const words = (el.getAttribute(name) ?? "").trim().replace(/\s+/g, " ");
      if (!words || done.has(el)) continue;
      for (const [kind, pattern] of kinds) {
        const match = spans(pattern, words)[0] ?? (labels[kind] ? spans(labels[kind], words)[0] : undefined);
        if (!match) continue;
        report(el, [kind, match.said], words, ` in its ${name}`);
        break;
      }
    }
  }
  for (const [el, hit, text] of split) report(el, hit, text);
  return issues;
}
