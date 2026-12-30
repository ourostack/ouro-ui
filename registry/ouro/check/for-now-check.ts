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
  // Up to n characters of one sentence; the point in "iOS 18.2" doesn't end it.
  const within = (n: number) => `(?:[^.!?]|\\.(?=\\d)){0,${n}}`;
  const signUps = "(?:sign-?ups?|registrations?|testers)";
  const elsewhere = "(?! (?:home|back|out|in|up|down|there|here|from|over|to)\\b)";
  const kinds: [string, RegExp][] = [
    ["what is coming", new RegExp(`\\bcoming (?:soon|later|(?:in|with) (?:an?|the next|the new|version|v?\\d+(?:\\.\\d+)*)|to ${places})\\b|\\b(?:launching|available|arriving|out|here) (?:very )?soon\\b(?! (?:after|as)\\b)|\\blaunching (?:in|on|this|next) \\w+`, "i")],
    ["what is on its way", new RegExp(`\\bon (?:its|the|their) way to ${places}\\b|\\b${things}\\b[^.!?]{0,30}\\bon (?:its|the|their) way\\b${elsewhere}|(?<!\\b(?:order|parcel|package|delivery|driver|courier|bus|train|taxi|car|ride|food|help)s? )\\b(?:is|are) on (?:its|the|their) way\\b${elsewhere}`, "i")],
    ["what comes later", new RegExp(`\\b(?:the |our |a )?(?:next|later|future|upcoming) (?:version|release|update)\\b|\\blater this (?:week|month|year|spring|summer|autumn|fall|winter)\\b|\\b${places} is next\\b|\\b(?:support|sync|app)\\b[^.!?]{0,30}\\b(?:is|are) planned\\b|\\bwe(?:['’]re planning| are planning| plan) to\\b`, "i")],
    ["how it is for now", /\bfor now\b|\bfor the time being\b|\bat the moment\b|\bat present\b|\bas of (?:this writing|today)\b|\bcurrently (?:(?:\w+ )?only|not|un(?:available|supported|released)|in (?:beta|review|testing|development)|being|supports?|working on|testing)\b/i],
    ["what isn't ready", new RegExp(`\\bnot yet (?:available|supported|released|out)\\b|\\b${not} (?:available|supported|released|out)(?: \\w+){0,3} yet\\b|\\bnot yet (?:on|in) ${places}\\b|\\b${not} (?:on|in) ${places} yet\\b|^\\W*not open yet[^\\w?]*$|\\bnot open (?:for|to) (?:new )?${signUps} yet\\b|\\b${signUps} (?:(?:are|is) not|aren['’]t|isn['’]t) open yet\\b|\\b${things}\\b[^.!?]{0,30}\\b${not} (?:ready|finished|done) yet\\b|\\b(?:is not|are not|isn['’]t|aren['’]t) yet\\b|\\b(?:don['’]t|doesn['’]t|do not|does not) (?:yet )?support\\b[^.!?]{0,30}\\byet\\b|\\b${never} (?:shipped|released|launched|built)\\b|(?<!\\byour (?:(?!(?:and|but)\\b)\\w+ ){1,3})\\b${never} been (?:proven|released|launched)\\b${within(60)}\\byet\\b|(?<!\\byour (?:\\w+ )?)\\b${things}\\b${within(30)}\\b${never} been (?:tested|built)\\b${within(60)}\\byet\\b|\\bno (?:\\w+ )?(?:app|version|release|update|support|build|date) yet\\b|\\bno (?:native|official) (?:[\\w-]+ ){0,2}plug-?in yet\\b(?!\\?)|\\bstill (?:being built|in development|working on)\\b|\\bunder construction\\b`, "i")],
    ["what waits for a review", new RegExp(`\\b(?:waiting for|pending) (?:app review|(?:apple|google)\\b|(?:review|approval) (?:by|from|with) )|\\bin review (?:by|with) \\w+|\\b(?:apps?|version(?: \\d+(?:\\.\\d+)*)?|update)\\b[^.!?]{0,20}\\b(?:waiting for|in|pending) (?:review|approval)\\b|^waiting for review\\W*$`, "i")],
    ["a test stage", /\b(?:in|the|our|an?|public|open|closed|private) (?:beta|alpha|early access)\b|\bearly access\b|^\W*(?:beta|alpha|experimental)\s*(?:\W*$|[—–:·])/i],
    ["which version is out", /\b(?:today['’]s|the latest|the newest) (?:version|release)\b|\b(?:the current|this) (?:version|release) (?:is|has|adds|brings|needs|requires|works|only)\b/i],
    ["a version number", /\bversion \d+(?:\.\d+)*\b|\b(?:version|release|download): ?v?\d+(?:\.\d+)*\b|\bv\d+(?:\.\d+)+\b|(?<![\d.])\d+\.\d+\.\d+(?![\d.])|\b(?:this is|in|since|from|until|update to) \d+\.\d+(?=\W*$|[,:;)]|\. )/i],
  ];
  const months = "(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\\.?";
  const dated = new RegExp(`\\b\\d{1,2} ${months},? \\d{4}\\b|\\b${months} \\d{1,2},? \\d{4}\\b|\\b\\d{4}-\\d\\d-\\d\\d\\b`);
  const history = (el: Element) => {
    const row = el.closest("li, tr, article, h1, h2, h3, h4, p") ?? el;
    return row.querySelector("time") !== null || dated.test(row.textContent!);
  };
  const skip = 'code, pre, kbd, samp, var, script, style, noscript, template, textarea, [contenteditable]:not([contenteditable="false"]), [data-ouro-read]';
  const drawn = (el: Element) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
  const sources: { el: Element; text: string; where: string; pieces?: string[]; next?: () => string }[] = [];
  // A sentence with a word in bold is several pieces of text, so each block is read whole too, after its pieces, for the
  // words that run from one piece into another. Words the rule leaves out stand as a gap, so what is on either side of
  // them is never read as one phrase.
  const gap = "\uFFFC";
  const blocks = new Map<Element, string[]>();
  const blockOf = (el: Element): Element => (el.parentElement && getComputedStyle(el).display.startsWith("inline") ? blockOf(el.parentElement) : el);
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement!;
    if (!drawn(el)) continue;
    const block = blockOf(el);
    const pieces = blocks.get(block) ?? [];
    blocks.set(block, pieces);
    const left = el.closest(skip) || optedOut(el);
    const at = pieces.push(left ? gap : node.textContent!);
    if (!left) sources.push({ el, text: node.textContent!, where: "", next: () => pieces.slice(at).join("") });
  }
  for (const el of document.body.querySelectorAll("[title], [aria-label], img[alt], [placeholder]")) {
    for (const name of ["title", "aria-label", "alt", "placeholder"]) sources.push({ el, text: el.getAttribute(name) ?? "", where: ` in its ${name}` });
  }
  for (const [el, pieces] of blocks) if (pieces.length > 1) sources.push({ el, text: pieces.join(""), where: "", pieces });
  const flat = (text: string) => text.replace(/\s+/g, " ").trimStart();
  const spans = (pattern: RegExp, text: string, from = 0) =>
    [...text.matchAll(new RegExp(pattern, "gi"))].map((m) => ({ start: from + m.index, end: from + m.index + m[0].length, said: m[0].trim() }));
  // What a block says across its pieces: a match that crosses from one into the next, and that no piece says by itself.
  const across = (pattern: RegExp, pieces: string[]) => {
    const ends = pieces.map((_, i) => flat(pieces.slice(0, i + 1).join("")).length);
    const words = flat(pieces.join(""));
    const own = ends.flatMap((end, i) => {
      const from = i ? ends[i - 1]! : 0;
      const piece = words.slice(from, end);
      return spans(pattern, piece.trim(), from + piece.length - piece.trimStart().length);
    });
    return spans(pattern, words.trimEnd()).filter((m) => ends.some((end) => m.start < end && end < m.end) && !own.some((o) => o.start < m.end && m.start < o.end));
  };
  // "<b>Experimental</b> design helps us learn" is a sentence with a word in bold, not a label. A badge is a box of its own.
  const styledWord = (el: Element, words: string, next: string) => /^\W*experimental\W*$/i.test(words) && /^\s*[a-z]/.test(next) && getComputedStyle(el).display === "inline";
  const done = new Set<Element>();
  for (const { el, text, where, pieces, next } of sources) {
    const words = flat(text).trimEnd();
    if (!words || (done.has(el) && !pieces) || el.closest(skip) || !drawn(el) || optedOut(el)) continue;
    if (next && styledWord(el, words, next())) continue;
    let hit: [string, string] | undefined;
    for (const [kind, pattern] of kinds) {
      const said = (pieces ? across(pattern, pieces) : spans(pattern, words))[0]?.said;
      if (said) {
        hit = [kind, said];
        break;
      }
    }
    if (!hit || (["a version number", "which version is out"].includes(hit[0]) && history(el))) continue;
    done.add(el);
    const name = (el.textContent!.trim() || words).replace(/\s+/g, " ");
    const at = el.tagName.toLowerCase() + (el.id ? `#${el.id}` : "");
    issues.push({ ref: ref(el), rule: "for-now", element: `${at} "${name.slice(0, 40)}${name.length > 40 ? "…" : ""}"`, detail: `says ${hit[0]}${where}: "${hit[1]}"` });
  }
  return issues;
}
