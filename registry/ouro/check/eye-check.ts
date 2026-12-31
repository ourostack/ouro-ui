export { findEyeIssues, findIconIssues, togglePlace, toggleMoved, toggleStill, watchToggle };

import type { PageIssue } from "./size-check.ts";

// What a person kept catching by eye, each as a rule. Each function runs in the page (page.evaluate), so nothing in one
// may close over anything outside it.
//
//   covered-control    a control that no scroll brings out from under a fixed or sticky bar: under a bar at the top of the
//                      screen with the page at its start, or under one at the foot with the page at its end. One that
//                      scrolls clear passes.
//   blank-row          a row of a list that keeps its height and draws nothing, beside rows that hold words: content that
//                      never arrived. A placeholder (a fill, a frame or a busy region) passes.
//   heading-like-item  a heading in a navigation that is drawn exactly as the links under it (size, weight, colour, case,
//                      spacing, slant), so it reads as one more thing to press. A heading that is a link passes.
//   heavy-image        a picture whose file is over `heavyBytes` and holds over `heavyPixels` times the pixels it is drawn
//                      with at the screen's density: a phone waits for detail it can't show.
//   bad-icon           an icon the page names (a favicon, a home-screen icon, or one in its manifest) that doesn't load,
//                      isn't square, so it is drawn squashed or between bars, or, on a home screen, has clear corners, which a phone fills
//                      itself, or art that just touches its edge on a plain ground (art cropped by the edge passes)
//   moves-under-press  a checkbox, switch, radio or toggle button that is somewhere else once it is pressed, as when a line
//                      that counts what is checked appears above the list. The runner presses the controls inp lists.
//
//   still-toggle       a checkbox or switch the page draws itself that changes with no motion at all: no transition or
//                      animation on it or in its label, and no script moving a part of it. The browser's own passes.
//   uneven-rows        rows of one list with different room between them: the words of one sit well nearer the next, or well
//                      further from it, than the list's other rows do, as when a height is set and a second line fills it.
//   uneven-lines       a box of plain words in a sentence, such as a link made 44px tall, that pushes its line further from
//                      the next than the sentence's own lines are. One line, or a box with a fill or a frame, passes.
//   unused-width       on a wide screen, a section whose words and pictures stop short of `usedShare` of the width the page's
//                      other parts fill, with nothing beside them. An article's column and a centred section pass.
//   idle-card          two or more boxes side by side or stacked, each framed or raised, that hold words and nothing to
//                      press: a box says "press me". One notice, a code block, a chart or a table passes.
//
// An element opts out with data-ouro-allow="<rule id>" and a reason in data-ouro-allow-why, as the other rules do.

interface EyeOptions {
  heavyBytes?: number;
  heavyPixels?: number;
  usedShare?: number;
}

function findEyeIssues({ heavyBytes = 300_000, heavyPixels = 4, usedShare = 0.6 }: EyeOptions = {}): PageIssue[] {
  const issues: PageIssue[] = [];
  const counter = window as unknown as { __ouroCheckRef?: number };
  const describe = (el: Element) => {
    const words = (el.getAttribute("aria-label") ?? (el as HTMLElement).innerText ?? "").trim().replace(/\s+/g, " ");
    return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${el.classList.length ? `.${[...el.classList].slice(0, 3).join(".")}` : ""}${words ? ` "${words.slice(0, 40)}${words.length > 40 ? "…" : ""}"` : ""}`;
  };
  const optedOut = (el: Element, rule: string) => {
    for (let n: Element | null = el; n; n = n.parentElement) {
      const rules = (n.getAttribute("data-ouro-allow") ?? "").split(/\s+/);
      if ((rules.includes(rule) || rules.includes("all")) && (n.getAttribute("data-ouro-allow-why") ?? "").trim()) return true;
    }
    return false;
  };
  const add = (el: Element, rule: string, detail: string) => {
    if (optedOut(el, rule)) return;
    counter.__ouroCheckRef = (counter.__ouroCheckRef ?? 0) + 1;
    const ref = `e${counter.__ouroCheckRef}`;
    el.setAttribute("data-ouro-check-ref", `${el.getAttribute("data-ouro-check-ref") ?? ""} ${ref}`.trim());
    issues.push({ ref, rule, element: describe(el), detail });
  };
  const drawn = (el: Element) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !el.closest('[inert], [aria-hidden="true"]');

  // covered-control: hit-tested at the page's start and at its end, where the page can go no further.
  const barOver = (el: Element) => {
    for (let n: Element | null = el; n; n = n.parentElement) if (/fixed|sticky/.test(getComputedStyle(n).position)) return n;
    return null;
  };
  const was = { top: scrollY, left: scrollX, behavior: "instant" as const };
  const controls = [...document.body.querySelectorAll("a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=link], [role=tab], [role=switch], [role=checkbox]")].filter((el) => drawn(el) && !barOver(el));
  const covered = new Set<Element>();
  for (const end of [false, true]) {
    scrollTo({ top: end ? document.documentElement.scrollHeight : 0, left: 0, behavior: "instant" });
    for (const el of controls) {
      const box = el.getBoundingClientRect();
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      if (covered.has(el) || box.width < 2 || box.height < 2) continue;
      const hit = document.elementFromPoint(x, y);
      const bar = hit && !el.contains(hit) && !hit.contains(el) ? barOver(hit) : null;
      // A dialog, a menu, a list of suggestions, a scrim or a sidebar the height of the screen covers the page on purpose.
      if (!bar || hit!.closest("dialog, [role=dialog], [role=alertdialog], [role=menu], [role=listbox], [role=tooltip], [popover]") || bar.getBoundingClientRect().height > innerHeight / 2 || y > innerHeight / 2 !== end) continue;
      covered.add(el);
      add(el, "covered-control", `under ${describe(bar)} with the page at its ${end ? "end" : "start"}, so no scroll brings it out: leave the bar's height clear there`);
    }
  }
  scrollTo(was);

  const paints = (el: Element) => {
    const style = getComputedStyle(el);
    const fill = !/^rgba\(.*, 0\)$|^transparent$/.test(style.backgroundColor);
    return fill || style.backgroundImage !== "none" || parseFloat(style.borderTopWidth) > 0 || ["::before", "::after"].some((part) => !/^(none|normal|"")$/.test(getComputedStyle(el, part).content));
  };
  for (const row of document.body.querySelectorAll("li, [role=listitem], [role=option], [role=row]")) {
    const box = row.getBoundingClientRect();
    if (box.height < 24 || box.width < 40 || row.textContent!.trim() || !drawn(row) || row.closest("[aria-busy=true]")) continue;
    if (![...row.parentElement!.children].some((other) => other.tagName === row.tagName && other.textContent!.trim())) continue;
    if (row.querySelector("img, svg, canvas, video, iframe, input, button, select, textarea, hr, [role=progressbar], [aria-label]") || [row, ...row.querySelectorAll("*")].some(paints)) continue;
    add(row, "blank-row", `keeps ${Math.round(box.height)}px of the list and draws nothing, beside rows that hold words: show what it holds, say why it can't, or leave it out`);
  }

  // What an element shows: each line of its words, each picture and, asked for, each control, cut to the boxes that clip
  // them and the screen's sides. A picture that is hidden from screen readers, or yet to arrive, still fills its place.
  const PICTURES = "img, svg, canvas, video, iframe";
  const CONTROLS = "input, select, textarea, button, table, pre";
  // With `drawings`, what a picture drawn in HTML paints counts too: one hidden from screen readers and from every press, such
  // as a component shown small beside its name. One placed out of the flow is a layer, such as a tint behind the words.
  const partsOf = (el: Element, media: string, drawings = false) => {
    // A picture turned or scaled in place keeps the room it was laid out with.
    const boxes = [...el.querySelectorAll<HTMLElement>(media)].map((part) => {
      const box = part.getBoundingClientRect();
      const [width, height] = part.offsetWidth ? [part.offsetWidth, part.offsetHeight] : [box.width, box.height];
      return { part: part as Element, box: new DOMRect(box.x + (box.width - width) / 2, box.y + (box.height - height) / 2, width, height) };
    });
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      // A no-break space holds its line open for words to come, so it counts.
      if (/^[ \t\r\n\f]*$/.test(node.textContent!)) continue;
      range.selectNodeContents(node);
      for (const box of range.getClientRects()) boxes.push({ part: node.parentElement!, box });
    }
    if (drawings) {
      const placed = (n: Element): boolean => n !== el && (/absolute|fixed/.test(getComputedStyle(n).position) || placed(n.parentElement!));
      const pictures = [...el.querySelectorAll("[aria-hidden=true][inert]")].filter((picture) => !placed(picture));
      for (const part of pictures.flatMap((picture) => [picture, ...picture.querySelectorAll("*")])) if (!part.matches(media) && paints(part)) boxes.push({ part, box: part.getBoundingClientRect() });
    }
    return boxes.flatMap(({ part, box }) => {
      if (!part.checkVisibility(part.matches(PICTURES) ? {} : { visibilityProperty: true, opacityProperty: true })) return [];
      let { left, right, top, bottom } = box;
      for (let n = part.matches(PICTURES) ? part.parentElement : part; n && n !== document.body; n = n.parentElement) {
        if (getComputedStyle(n).overflow === "visible") continue;
        const clip = n.getBoundingClientRect();
        [left, right, top, bottom] = [Math.max(left, clip.left), Math.min(right, clip.right), Math.max(top, clip.top), Math.min(bottom, clip.bottom)];
      }
      [left, right] = [Math.max(0, left), Math.min(innerWidth, right)];
      return right - left > 1 && bottom - top > 1 ? [{ left, right, top, bottom }] : [];
    });
  };
  const around = (boxes: ReturnType<typeof partsOf>) => ({ left: Math.min(...boxes.map((b) => b.left)), right: Math.max(...boxes.map((b) => b.right)), top: Math.min(...boxes.map((b) => b.top)), bottom: Math.max(...boxes.map((b) => b.bottom)) });

  for (const list of document.body.querySelectorAll("ul, ol, dl, [role=list], [role=listbox], [role=group]")) {
    const rows = [...list.children].filter(drawn).map((el) => ({ el, ink: around(partsOf(el, PICTURES, true)) })).filter(({ ink }) => ink.bottom > ink.top);
    if (rows.length < 4 || rows.some(({ el, ink }, i) => el.tagName !== rows[0]!.el.tagName || (i > 0 && ink.top < rows[i - 1]!.ink.bottom))) continue;
    // A divider between two groups of rows parts them further on purpose.
    const gaps = rows.slice(1).map(({ el, ink }, i) => ({ el, gap: ink.top - rows[i]!.ink.bottom })).filter(({ el }, i) => el.previousElementSibling === rows[i]!.el);
    if (gaps.length < 3) continue;
    const usual = gaps.map(({ gap }) => gap).sort((a, b) => a - b)[Math.floor(gaps.length / 2)]!;
    const odd = gaps.filter(({ gap }) => Math.abs(gap - usual) > Math.max(6, usual * 0.4));
    if (odd.length) add(odd[0]!.el, "uneven-rows", `${Math.round(odd[0]!.gap)}px from the row above it, where this list's rows are ${Math.round(usual)}px apart${odd.length > 1 ? ` (and ${odd.length - 1} more)` : ""}: give every row the same padding above and below, not a set height`);
  }

  // The block whose lines a piece of text stands in. A box in a sentence belongs to its line, a wrapper set in a row holds
  // lines of its own, and what is taken out of the flow, or floated, stands in none.
  const WORDS = "a, button, span, strong, em, b, i, code, time, label, abbr";
  const inLine = (el: Element) => el.matches(WORDS) && /^inline-(block|flex|grid)$/.test(getComputedStyle(el).display);
  const blockOf = (el: Element) => {
    let block: Element | null = null;
    for (let n: Element | null = el; n && n !== document.documentElement; n = n.parentElement) {
      const { display, position, float } = getComputedStyle(n);
      if (inLine(n)) block = null;
      if (!block && (/absolute|fixed/.test(position) || float !== "none")) return null;
      if (!block && !inLine(n) && !/^(inline|contents)$/.test(display)) block = n;
    }
    return block;
  };
  const framed = (el: Element) => {
    const { boxShadow, outlineStyle } = getComputedStyle(el);
    return boxShadow !== "none" || outlineStyle !== "none" || [el, ...el.querySelectorAll("*")].some(paints);
  };
  const beside = (el: Element, side: "previousSibling" | "nextSibling") => {
    let node = el[side];
    while (node && node.nodeName !== "BR" && !node.textContent!.trim()) node = node[side];
    return node;
  };
  const pushed = new Set<Element>();
  for (const box of document.body.querySelectorAll(WORDS)) {
    if (!inLine(box) || !box.textContent!.trim() || !drawn(box) || framed(box) || box.querySelector(`${PICTURES}, ${CONTROLS}`)) continue;
    const block = blockOf(box);
    if (!block || pushed.has(block) || !/^(block|list-item|flow-root|table-cell|inline-block)$/.test(getComputedStyle(block).display)) continue;
    const texts: { box: DOMRect; mine: boolean }[] = [];
    let own = "";
    let height = 0;
    const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const parent = node.parentElement!;
      if (!node.textContent!.trim() || !parent.checkVisibility() || blockOf(parent) !== block) continue;
      range.selectNodeContents(node);
      const rects = [...range.getClientRects()].filter((rect) => rect.width > 1);
      if (!parent.closest("a, button") && !box.contains(parent)) {
        own += ` ${node.textContent}`;
        height = Math.max(height, ...rects.map((rect) => rect.height));
      }
      texts.push(...rects.map((rect) => ({ box: rect, mine: box.contains(parent) })));
    }
    // Links in a row with only a dot or a comma between them are a menu, so its lines may stand apart.
    if ((own.match(/\p{L}+/gu) ?? []).length < 2) continue;
    const { lineHeight } = getComputedStyle(block);
    const line = parseFloat(lineHeight) || height;
    const edge = box.getBoundingClientRect();
    if (edge.height <= line + 4) continue;
    const lines: { middle: number; tallest: number; mine: boolean; alone: boolean }[] = [];
    for (const { box: rect, mine } of texts.sort((a, b) => a.box.top + a.box.bottom - b.box.top - b.box.bottom)) {
      const middle = (rect.top + rect.bottom) / 2;
      const last = lines.at(-1);
      if (!last || middle - last.middle > line / 2) lines.push({ middle, tallest: rect.height, mine, alone: mine });
      else {
        if (rect.height > last.tallest) [last.middle, last.tallest] = [middle, rect.height];
        last.mine ||= mine;
        last.alone &&= mine;
      }
    }
    // A link the page sets on a line of its own stands under the words, not in them.
    if ([beside(box, "previousSibling"), beside(box, "nextSibling")].some((node) => node?.nodeName === "BR") && lines.some(({ alone }) => alone)) continue;
    const far = lines.slice(1).flatMap(({ middle, mine }, i) => {
      const above = lines[i]!;
      // An empty line between two others parts them on purpose, so the box has to be what fills the room.
      const room = mine ? edge.top - above.middle : middle - edge.bottom;
      return mine !== above.mine && middle - above.middle > line + 4 && room < line ? [middle - above.middle] : [];
    });
    if (!far.length) continue;
    pushed.add(block);
    add(box, "uneven-lines", `${Math.round(Math.max(...far))}px between its line and the next, where this text sets its lines ${Math.round(line)}px apart: let it be as tall as the words around it, and grow its touch area with a pseudo-element placed over it`);
  }

  if (innerWidth >= 1200) {
    const parts = partsOf(document.body, `${PICTURES}, ${CONTROLS}`);
    const page = around(parts);
    const full = page.right - page.left;
    for (const section of document.body.querySelectorAll("main section")) {
      if (full < 900 || section.closest("article, dialog, [role=dialog]") || section.querySelector("section") || !drawn(section) || section.textContent!.trim().length < 120) continue;
      // A line or a fill across the page uses its width, however short the words on it.
      const across = [...section.querySelectorAll("*")].filter((el) => drawn(el) && paints(el)).map((el) => el.getBoundingClientRect());
      const ink = around([...partsOf(section, `${PICTURES}, ${CONTROLS}`), ...across]);
      const used = ink.right - ink.left;
      if (used >= full * usedShare || ink.left - page.left > full * 0.15) continue;
      if (parts.some((part) => part.left >= ink.right && Math.min(part.bottom, ink.bottom) - Math.max(part.top, ink.top) > 8)) continue;
      add(section, "unused-width", `uses ${Math.round(used)}px of the ${Math.round(full)}px the page fills, with nothing beside it: set its heading or a picture beside its words, or lay it out in columns`);
    }
  }

  const boxed = (el: Element) => {
    const s = getComputedStyle(el);
    return ["Top", "Right", "Bottom", "Left"].every((side) => parseFloat(s.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0) || /(^|\) )[^i]*px/.test(s.boxShadow);
  };
  const idle = (el: Element) => el.matches("div, li, section, article, aside, p") && drawn(el) && el.textContent!.trim().length >= 60 && boxed(el) && !el.querySelector(`a[href], summary, [tabindex], [role=button], ${PICTURES}, ${CONTROLS}`) && !el.closest("a, button, label, dialog, [role=dialog], [role=alert], [role=status], [role=note], [role=log]");
  for (const parent of new Set([...document.body.querySelectorAll("div, li, section, article, aside, p")].filter(idle).map((el) => el.parentElement!))) {
    // A pair side by side in the source: the framed replies of a conversation alternate with the person's own words.
    const cards = [...parent.children].filter((el) => idle(el) && [el.previousElementSibling, el.nextElementSibling].some((other) => other && idle(other)));
    if (cards.length) add(cards[0]!, "idle-card", `one of ${cards.length} boxes that hold words and nothing to press: take the frame away and let space and headings part them, or make each one open what it names`);
  }

  const look = (el: Element) => {
    const s = getComputedStyle(el);
    return [s.fontSize, s.fontWeight, s.color, s.textTransform, s.letterSpacing, s.fontStyle, s.fontFamily, s.opacity].join("|");
  };
  for (const heading of document.body.querySelectorAll("nav :is(h2, h3, h4, h5, h6, [role=heading]), [role=navigation] :is(h2, h3, h4, h5, h6, [role=heading])")) {
    if (heading.closest("a, button") || heading.querySelector("a, button") || !drawn(heading)) continue;
    let group = heading.parentElement!;
    while (!group.querySelector("a[href]") && !group.matches("nav, [role=navigation]")) group = group.parentElement!;
    const link = [...group.querySelectorAll("a[href]:not([aria-current])")].find((a) => drawn(a) && Boolean(heading.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING));
    if (link && look(link) === look(heading)) add(heading, "heading-like-item", `drawn exactly as ${describe(link)}, so it reads as one more link: give it a weight, a size or a colour of its own`);
  }

  const bytes = new Map((performance.getEntriesByType("resource") as PerformanceResourceTiming[]).map((entry) => [entry.name, entry.encodedBodySize]));
  for (const img of document.images) {
    // A picture written into the page has no request to read: its own text is its size, a third larger than its bytes.
    const size = bytes.get(img.currentSrc) ?? (img.currentSrc.startsWith("data:") ? img.currentSrc.length * 0.75 : 0);
    const needed = img.clientWidth * img.clientHeight * devicePixelRatio ** 2;
    const has = img.naturalWidth * img.naturalHeight;
    if (size <= heavyBytes || !needed || has <= heavyPixels * needed || !drawn(img)) continue;
    add(img, "heavy-image", `a ${Math.round(size / 1000)} KB file of ${img.naturalWidth}×${img.naturalHeight} drawn at ${img.clientWidth}×${img.clientHeight}: offer a smaller one with srcset and sizes`);
  }
  return issues;
}

/** bad-icon, from the pixels of the icons the page names. */
async function findIconIssues(): Promise<PageIssue[]> {
  const icons: { href: string; what: string; home: boolean }[] = [];
  for (const link of document.querySelectorAll<HTMLLinkElement>("link[rel~=icon][href], link[rel=apple-touch-icon][href]")) {
    const home = link.rel === "apple-touch-icon";
    icons.push({ href: link.href, what: home ? "the home-screen icon" : "the tab's icon", home });
  }
  const manifest = document.querySelector<HTMLLinkElement>("link[rel=manifest][href]");
  if (manifest) {
    const { icons: listed = [] } = (await fetch(manifest.href).then((answer) => answer.json()).catch(() => ({}))) as { icons?: { src: string }[] };
    for (const { src } of listed) if (URL.canParse(src, manifest.href)) icons.push({ href: new URL(src, manifest.href).href, what: "the manifest's icon", home: false });
  }
  const issues: PageIssue[] = [];
  const seen = new Set<string>();
  for (const { href, what, home } of icons) {
    const file = href.startsWith("data:") ? "data:" : new URL(href).pathname;
    const add = (detail: string) => issues.push({ ref: "", rule: "bad-icon", element: `${what}, ${file}`, detail });
    if (seen.has(href + what)) continue;
    seen.add(href + what);
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = href;
    if (!(await img.decode().then(() => true, () => false))) {
      add("doesn't load as a picture: publish the file, or take its link out");
      continue;
    }
    const { naturalWidth: width, naturalHeight: height } = img;
    if (Math.max(width, height) > Math.min(width, height) * 1.1) {
      add(`${width}×${height}, so it is drawn squashed or between bars: make it square`);
      continue;
    }
    if (!home) continue;
    const side = 90;
    const context = Object.assign(document.createElement("canvas"), { width: side, height: side }).getContext("2d")!;
    context.drawImage(img, 0, 0, side, side);
    const { data } = context.getImageData(0, 0, side, side);
    const at = (x: number, y: number) => [...data.slice((y * side + x) * 4, (y * side + x) * 4 + 4)];
    const corners = [at(0, 0), at(side - 1, 0), at(0, side - 1), at(side - 1, side - 1)];
    const ground = corners[0]!;
    const unlike = (pixel: number[]) => pixel.some((value, i) => Math.abs(value - ground[i]!) > 24);
    if (corners.some((pixel) => pixel[3]! < 250)) add("clear in its corners, which a phone fills in black or white: draw its ground to every edge");
    else if (!corners.some(unlike)) {
      // Art that crosses a long stretch of an edge is cropped there on purpose; art that only touches one has no margin.
      let edge = side;
      const crossed = [0, 0, 0, 0];
      for (let y = 0; y < side; y++) {
        for (let x = 0; x < side; x++) {
          if (!unlike(at(x, y))) continue;
          const to = [x, y, side - 1 - x, side - 1 - y];
          edge = Math.min(edge, ...to);
          to.forEach((distance, i) => { if (!distance) crossed[i]!++; });
        }
      }
      if (edge < side * 0.04 && Math.max(...crossed) < side * 0.15) add("its art runs to the edge of a plain ground: leave a margin round it, as the icons beside it have");
    }
  }
  return issues;
}

/** Where a checkbox, switch, radio or toggle button is, from the page's top left; null for any other control, one that is gone, or one behind an open modal. */
function togglePlace(ref: string): { x: number; y: number } | null {
  const el = document.querySelector(`[data-ouro-check-ref~="${ref}"]`);
  if (!el?.matches("input[type=checkbox], input[type=radio], [role=checkbox], [role=switch], [role=radio], [aria-pressed]")) return null;
  if (document.querySelector("dialog:modal, [aria-modal=true]")) return null;
  const box = el.getBoundingClientRect();
  return box.width ? { x: box.x + scrollX, y: box.y + scrollY } : null;
}

/** moves-under-press, from a toggle's place before its press and after it. */
function toggleMoved(before: { x: number; y: number } | null, after: { x: number; y: number } | null): { rule: string; element: string; detail: string }[] {
  if (!before || !after) return [];
  const [x, y] = [Math.round(after.x - before.x), Math.round(after.y - before.y)];
  if (Math.abs(x) <= 2 && Math.abs(y) <= 2) return [];
  const way = [y && `${Math.abs(y)}px ${y > 0 ? "down" : "up"}`, x && `${Math.abs(x)}px ${x > 0 ? "right" : "left"}`].filter(Boolean).join(" and ");
  return [{ rule: "moves-under-press", element: "itself", detail: `moves ${way} when it is pressed, out from under the pointer: keep the room for what the press adds` }];
}

/** still-toggle, before the press: watches a checkbox or switch the page draws itself for any motion its change starts. */
function watchToggle(ref: string): void {
  const el = document.querySelector(`[data-ouro-check-ref~="${ref}"]`);
  const held = window as unknown as { __ouroToggle?: () => boolean };
  delete held.__ouroToggle;
  if (!el?.matches("input[type=checkbox], [role=checkbox], [role=switch]") || (el.matches("input") && getComputedStyle(el).appearance !== "none" && getComputedStyle(el).opacity !== "0" && el.getBoundingClientRect().width > 4)) return;
  const area = el.closest("label") ?? (el.matches("input") ? el.parentElement! : el);
  const state = () => (el as HTMLInputElement).checked ?? el.getAttribute("aria-checked");
  const before = state();
  let moved = false;
  const frames = new Set<number>();
  // A press scale comes back on its own whatever the control does, so the control's own transform is no sign of its change.
  const saw = (event: Event) => {
    const { target, propertyName, pseudoElement } = event as TransitionEvent;
    if (state() !== before && !((target as Element).contains(el) && !pseudoElement && /^(transform|scale|translate)$/.test(propertyName))) moved = true;
  };
  for (const type of ["transitionrun", "animationstart"]) area.addEventListener(type, saw);
  new MutationObserver(() => frames.add(document.timeline.currentTime as number)).observe(area, { attributes: true, subtree: true });
  held.__ouroToggle = () => state() !== before && !moved && frames.size < 4;
}

/** still-toggle, after the press: whether the watched control changed with nothing moving. */
function toggleStill(): { rule: string; element: string; detail: string }[] {
  if (!(window as unknown as { __ouroToggle?: () => boolean }).__ouroToggle?.()) return [];
  return [{ rule: "still-toggle", element: "itself", detail: "changes in one frame with nothing moving: fade or draw its mark, or slide its thumb, over a duration token" }];
}
