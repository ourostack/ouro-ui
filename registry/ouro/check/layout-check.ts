export { findLayoutIssues };

import type { PageIssue } from "./size-check.ts";
import type { FocusRingBaseline } from "./theme-check.ts";

// Runs in the page (page.evaluate), so nothing in it may close over anything outside its function. Layout a person sees
// as broken, measured from the boxes the browser drew, after Apple's Human Interface Guidelines on layout (content stays
// in the visible area) and Refactoring UI (Wathan and Schoger) on hierarchy (one way to do a thing in view):
//
//   off-screen         text or a control the screen cuts off at its left or right edge, where no scrolling reaches it:
//                      more than `cutPx` of it lies past the edge and no box around it scrolls that way. A box wholly
//                      off the screen (a closed drawer) and visually hidden text (1px, or clipped) are left out
//   duplicate-control  two controls in view with the same role and name in one place (the same nearest section, group,
//                      nav, header, aside, form or dialog), such as two Close buttons on a panel, outside repeated
//                      items (a list's rows, a table's cells, cards), where each has its own. Two links count only when
//                      they go to different places: two that go to the same one are the same link. Two toggles that
//                      each control their own panel (`aria-controls`) are two controls
//   stray-scrollbar    a region that scrolls by `minScroll` to `maxScroll` px down, or 2 to `maxScroll` px across: a
//                      scrollbar, and a scroll, for almost nothing, often a rounding or a margin that spills over. Text
//                      that doesn't wrap (code, a nowrap row) scrolls across by however long its line is, so it doesn't
//                      count across, and nor does a list's region (messages, rows, options): it holds as many as
//                      there are, so it overflows by however much they add up to. The page itself counts too, down (across, it is
//                      sideways-scroll's)
//   near-miss          two separate surfaces, or a surface and the edge of the surface it sits in, that are neither
//                      touching nor `gapMin` apart: a gap of more than 0 and under the minimum gap token
//                      (--ouro-gap-min, read from the page; `gapMin` px where it has none). A surface is a block or inline-block box of at
//                      least 16x16 with a fill unlike what is behind it, a frame (a border on every side, an outline
//                      or a ring) or a picture. Two surfaces are a near miss when they don't overlap, aren't nested
//                      and face each other across that gap along at least half of the shorter one's facing side. Two kinds
//                      of near miss are no miss: parts of one control group, which read as one thing with their own
//                      rhythm (surfaces under the same group root: role group, radiogroup, toolbar or tablist, or an Ouro
//                      ToggleGroup, ButtonGroup, SegmentedControl, Tabs and the like), and a small adornment centred in a
//                      control's frame (a Kbd hint, a clear button) whose frame is too small to hold the minimum gap on
//                      both sides: the field's own padding insets it, it isn't placed beside anything.
//                      A surface's inner edge is never judged against the surface it sits in when that surface is, or
//                      sits inside, a button or a switch, checkbox, radio or slider role: a control's own parts
//                      (Switch's track and thumb, a custom checkbox's box and mark) are drawn as one piece. Nor is it
//                      judged against a focus-only outline alone: that ring is not a surface, and clearance
//                      separately checks paint crossing it. A filled or bordered box is still a surface.
//                      Nor is it
//                      judged on an axis a scrolling ancestor between it and that surface scrolls: where it sits down
//                      that axis is wherever it's scrolled to, not a design gap. The same skip applies to two separate
//                      surfaces: a floating one (fixed, sticky or absolutely positioned, or inside such an element
//                      below their shared ancestor, such as a "Jump to latest" button) paired with one that scrolls under it, on the axis their shared scrolling ancestor
//                      scrolls, since that gap is the scroll position's, not the design's. When the floating surface
//                      actually overlaps the scrollport, it is a separate layer on the other axis too: scrolling can
//                      bring any row beside it. Two that both scroll, or both float, are still judged unless one is
//                      pinned sticky over the other's scrollport.
//                      Modal contents and the page behind their backdrop, floating opaque dialogs and popups, and a tooltip
//                      and its trigger are separate visual planes, not neighbors; gaps within each plane are still judged.
//
// An element opts out of a rule with data-ouro-allow="<rule ids>" and a reason in data-ouro-allow-why, as the other rules
// do. `element` names the element by its words, the same at every size; `detail` has this size's numbers.

interface LayoutOptions {
  cutPx?: number;
  minScroll?: number;
  maxScroll?: number;
  gapMin?: number;
  clearance?: boolean;
}

function findLayoutIssues({ cutPx = 2, minScroll = 1, maxScroll = 8, gapMin: gapMinFallback = 8, clearance = false }: LayoutOptions = {}): PageIssue[] {
  const issues: PageIssue[] = [];
  const styles = new WeakMap<Element, CSSStyleDeclaration>();
  const getComputedStyle = (el: Element) => {
    let style = styles.get(el);
    if (!style) { style = window.getComputedStyle(el); styles.set(el, style); }
    return style;
  };
  const counter = window as unknown as { __ouroCheckRef?: number };
  const ref = (...els: Element[]) => {
    counter.__ouroCheckRef = (counter.__ouroCheckRef ?? 0) + 1;
    const id = `l${counter.__ouroCheckRef}`;
    for (const el of els) el.setAttribute("data-ouro-check-ref", `${el.getAttribute("data-ouro-check-ref") ?? ""} ${id}`.trim());
    return id;
  };
  const optedOut = (el: Element, rule: string) => {
    for (let n: Element | null = el; n; n = n.parentElement) {
      const rules = (n.getAttribute("data-ouro-allow") ?? "").split(/\s+/);
      if ((rules.includes(rule) || rules.includes("all")) && (n.getAttribute("data-ouro-allow-why") ?? "").trim()) return true;
    }
    return false;
  };
  const nameOf = (el: Element) => {
    const labelled = (el.getAttribute("aria-labelledby") ?? "")
      .split(/\s+/)
      .map((id) => (id ? document.getElementById(id)?.textContent : "") ?? "")
      .join(" ")
      .trim();
    return (el.getAttribute("aria-label") || labelled || (el as HTMLElement).innerText || el.getAttribute("title") || "").trim().replace(/\s+/g, " ");
  };
  const describe = (el: Element) => {
    const words = nameOf(el);
    return `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${el.classList.length ? `.${[...el.classList].slice(0, 3).join(".")}` : ""}${words ? ` "${words.slice(0, 40)}${words.length > 40 ? "…" : ""}"` : ""}`;
  };
  // Drawn: no box around it hides it, fades it out or is closed, and it is bigger than the 1px of visually hidden text.
  const drawn = (el: Element, thin = false) => {
    if (el.closest('[hidden], [inert], [aria-hidden="true"], template, details:not([open]) > :not(summary)')) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= (thin ? 0.5 : 1) || r.height <= (thin ? 0.5 : 1)) return false;
    for (let n: Element | null = el; n && n !== document.documentElement; n = n.parentElement) {
      const s = getComputedStyle(n);
      if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) <= 0.05 || /^rect\(0(px)?,? 0(px)?/.test(s.clip) || s.clipPath === "inset(50%)") return false;
    }
    return true;
  };
  const controls = "button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [role=link], [role=tab], [role=menuitem], [role=checkbox], [role=switch], [role=radio], [role=option]";
  const roleOf = (el: Element) => {
    const role = el.getAttribute("role");
    if (role) return role;
    const tag = el.tagName.toLowerCase();
    if (tag === "a") return "link";
    if (tag === "input") return `${(el as HTMLInputElement).type} field`;
    return tag;
  };

  // Off the screen.
  const width = document.documentElement.clientWidth;
  // A box around it that scrolls already clips it to its own edges (drawnBox), so only the page's own scroll is left.
  const pageScrollsAcross = !/hidden|clip/.test(getComputedStyle(document.documentElement).overflowX) && document.documentElement.scrollWidth > width;
  // As drawn: each box around it that hides overflow cuts it to its own edges first, so text an ellipsis or a clipping
  // panel already cuts inside the screen is clipped-text's, not this rule's.
  const drawnBox = (el: Element) => {
    const r = el.getBoundingClientRect();
    let { left, right } = r;
    for (let n = el.parentElement; n && n !== document.documentElement && n !== document.body; n = n.parentElement) {
      if (getComputedStyle(n).overflowX === "visible") continue;
      const c = n.getBoundingClientRect();
      left = Math.max(left, c.left);
      right = Math.min(right, c.right);
    }
    return { left, right };
  };
  const textBlocks = [...document.body.querySelectorAll("*")].filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()));
  const candidates = new Set([...document.body.querySelectorAll(controls), ...textBlocks]);
  const cut: Element[] = [];
  for (const el of candidates) {
    if (el.closest("svg, script, style, noscript") || optedOut(el, "off-screen") || !drawn(el)) continue;
    const r = drawnBox(el);
    if ((-r.left <= cutPx && r.right - width <= cutPx) || r.right <= 0 || r.left >= width || pageScrollsAcross) continue;
    cut.push(el);
  }
  // The outermost of each nest of cut elements: a button cut off with the words in it is one finding.
  for (const el of cut.filter((el) => !cut.some((other) => other !== el && other.contains(el)))) {
    const r = drawnBox(el);
    const side = r.left < -cutPx ? `${Math.round(-r.left)}px past the left edge` : `${Math.round(r.right - width)}px past the right edge`;
    issues.push({ ref: ref(el), rule: "off-screen", element: describe(el), detail: `${side} of a ${width}px screen, where nothing scrolls to it` });
  }

  // The same control twice.
  const repeated = "li, tr, td, th, article, [role=row], [role=listitem], [role=gridcell], [role=option], [role=article]";
  const place = "section, form, dialog, fieldset, figure, nav, header, footer, aside, main, [role=dialog], [role=alertdialog], [role=region], [role=group], [role=toolbar], [role=tablist], [role=menu], [role=menubar]";
  const destination = (el: Element) => (el.tagName.toLowerCase() === "a" ? (el as HTMLAnchorElement).href : "");
  // Two toggles that each open their own panel, such as a Show more under each of two blocks, are two controls.
  const controlsOwn = (a: Element, b: Element) => Boolean(a.getAttribute("aria-controls") && b.getAttribute("aria-controls") && a.getAttribute("aria-controls") !== b.getAttribute("aria-controls"));
  const seen = new Map<string, Element>();
  const twice = new Set<string>();
  for (const el of document.body.querySelectorAll(controls)) {
    if (el.closest(repeated) || optedOut(el, "duplicate-control") || !drawn(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= width) continue;
    const name = nameOf(el);
    if (!name) continue;
    const key = `${roleOf(el)}\u0000${name.toLowerCase()}`;
    const first = seen.get(key);
    if (!first) {
      seen.set(key, el);
      continue;
    }
    if (twice.has(key) || first.contains(el) || el.contains(first) || (destination(el) && destination(el) === destination(first)) || controlsOwn(first, el) || first.closest(place) !== el.closest(place)) continue;
    twice.add(key);
    issues.push({ ref: ref(first, el), rule: "duplicate-control", element: `${roleOf(el)} "${name.slice(0, 40)}"`, detail: `drawn twice in view: ${describe(first)} and ${describe(el)}` });
  }

  // Scrolls for almost nothing.
  const lists = "ul, ol, table, [role=list], [role=listbox], [role=log], [role=feed], [role=grid], [role=tree]";
  const listRegion = (el: Element) => el.matches(lists) || el.firstElementChild?.matches(lists) || Boolean(el.querySelector('[data-ouro="message"]'));
  for (const el of [document.documentElement, ...document.body.querySelectorAll("*")]) {
    const s = getComputedStyle(el);
    const page = el === document.documentElement;
    if (!page && !/auto|scroll/.test(s.overflowX) && !/auto|scroll/.test(s.overflowY)) continue;
    // A list's region (messages, rows, options) holds as many as there are, so it overflows by whatever they add up to.
    if (optedOut(el, "stray-scrollbar") || (!page && (!drawn(el) || listRegion(el)))) continue;
    // The page's own sideways scroll is sideways-scroll's.
    const unwrapped = /pre|nowrap/.test(s.whiteSpace) || Boolean(el.querySelector("pre, code"));
    const across = page || unwrapped ? 0 : /auto|scroll/.test(s.overflowX) ? el.scrollWidth - el.clientWidth : 0;
    const down = page ? el.scrollHeight - innerHeight : /auto|scroll/.test(s.overflowY) ? el.scrollHeight - el.clientHeight : 0;
    const by = [down >= minScroll && down <= maxScroll && !(page && /hidden|clip/.test(s.overflowY)) ? `${down}px down` : "", across >= Math.max(2, minScroll) && across <= maxScroll ? `${across}px across` : ""].filter(Boolean);
    if (!by.length) continue;
    issues.push({ ref: ref(page ? document.body : el), rule: "stray-scrollbar", element: page ? "the page" : describe(el), detail: `scrolls by ${by.join(" and ")}` });
  }

  // Separate surfaces are touching or a minimum gap apart.
  const probe = document.createElement("div");
  probe.style.cssText = `position:absolute;visibility:hidden;width:var(--ouro-gap-min, ${gapMinFallback}px)`;
  document.body.append(probe);
  const gapMin = probe.getBoundingClientRect().width;
  probe.style.width = "calc(var(--spacing, 0.25rem) * 0.5)";
  const clearanceMin = probe.getBoundingClientRect().width;
  probe.remove();
  const touchPx = 0.5;
  const clear = (c: string) => c === "rgba(0, 0, 0, 0)" || c.endsWith("/ 0)");
  const behind = (el: Element) => {
    for (let n = el.parentElement; n; n = n.parentElement) if (!clear(getComputedStyle(n).backgroundColor)) return getComputedStyle(n).backgroundColor;
    return "";
  };
  const bordersOf = (s: CSSStyleDeclaration) => [
    { side: "top", width: parseFloat(s.borderTopWidth), color: s.borderTopColor },
    { side: "right", width: parseFloat(s.borderRightWidth), color: s.borderRightColor },
    { side: "bottom", width: parseFloat(s.borderBottomWidth), color: s.borderBottomColor },
    { side: "left", width: parseFloat(s.borderLeftWidth), color: s.borderLeftColor },
  ] as const;
  const paintedBorder = ({ width, color }: { width: number; color: string }) => width > 0 && !clear(color);
  const isSurface = (el: Element, innerEdge = false, partial = false) => {
    if (el.matches("img, video, canvas, picture")) return true;
    const s = getComputedStyle(el);
    const filled = !clear(s.backgroundColor) && s.backgroundColor !== behind(el);
    const borders = bordersOf(s);
    const framed = partial ? borders.some(paintedBorder) : borders.every(paintedBorder);
    const focusRings = (window as unknown as { __ouroCheckFocusRings?: FocusRingBaseline }).__ouroCheckFocusRings;
    const baseline = focusRings?.looks.get(el)?.[0].split("|");
    const outline = `${s.outlineStyle} ${s.outlineWidth} ${s.outlineColor} ${s.outlineOffset}`;
    const focusOutline = baseline && (baseline[0] === "none" || baseline[0] === "hidden") && baseline[0] !== outline;
    const outlined = s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0 && !clear(s.outlineColor) &&
      !focusOutline && !(parseFloat(s.outlineOffset) >= 0 && innerEdge &&
        ((!baseline && (el.matches(":focus-visible") || el.matches(":focus-within"))) ||
          (focusRings?.control !== el && el.matches(":focus-visible"))));
    const ring = /0px 0px 0px [1-9]/;
    const ringed = ring.test(s.boxShadow.replace(/[^,]*inset[^,]*/g, "")) && (!baseline || ring.test(baseline[1] ?? ""));
    return filled || (partial && s.backgroundImage !== "none") || framed || outlined || ringed;
  };
  // A control's own parts (Switch's track and thumb, a custom checkbox's box and mark, a slider's track and thumb)
  // are drawn as one piece, so a surface's inner edge is never judged against a control it sits in.
  const controlPieceRoles = new Set(["button", "switch", "checkbox", "radio", "slider"]);
  const isControlPiece = (el: Element) => {
    for (let n: Element | null = el; n; n = n.parentElement) if (controlPieceRoles.has(roleOf(n))) return true;
    return false;
  };
  // Read clipping boxes once. Positioned descendants escape boxes below their containing block.
  const clippingBoxes = (el: Element) => {
    const boxes: { element: Element; rect: { left: number; top: number; right: number; bottom: number }; x: boolean; y: boolean }[] = [];
    let { position } = getComputedStyle(el);
    for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
      const s = getComputedStyle(n);
      const containing = s.transform !== "none" || s.perspective !== "none" || s.filter !== "none" || /layout|paint|strict|content/.test(s.contain);
      if (/^(inline|contents)$/.test(s.display) || (!containing && (position === "fixed" || (position === "absolute" && s.position === "static")))) continue;
      const paint = /paint|strict|content/.test(s.contain);
      const x = paint || s.overflowX !== "visible";
      const y = paint || s.overflowY !== "visible";
      if (x || y) {
        boxes.push({ element: n, rect: innerBox(n), x, y });
      }
      position = s.position;
    }
    return boxes;
  };
  const surfaces = [...document.body.querySelectorAll("*")].filter((el) => {
    if (el instanceof SVGElement || getComputedStyle(el).display === "inline" || (optedOut(el, "near-miss") && (!clearance || optedOut(el, "clearance"))) || !drawn(el, clearance)) return false;
    const r = el.getBoundingClientRect();
    return (clearance || (r.width >= 16 && r.height >= 16)) && isSurface(el, false, clearance);
  });
  const rects = new Map(surfaces.map((el) => [el, el.getBoundingClientRect()]));
  const innerBoxes = new WeakMap<Element, { left: number; top: number; right: number; bottom: number }>();
  const innerBox = (el: Element, box?: DOMRect) => {
    const cached = innerBoxes.get(el);
    if (cached) return cached;
    box ??= el.getBoundingClientRect();
    const style = getComputedStyle(el);
    const left = parseFloat(style.borderLeftWidth);
    const right = parseFloat(style.borderRightWidth);
    const top = parseFloat(style.borderTopWidth);
    const bottom = parseFloat(style.borderBottomWidth);
    const borderBox = (size: string, padding: number, border: number) =>
      parseFloat(size) + (style.boxSizing === "border-box" ? 0 : padding + border);
    const width = borderBox(style.width, parseFloat(style.paddingLeft) + parseFloat(style.paddingRight), left + right);
    const height = borderBox(style.height, parseFloat(style.paddingTop) + parseFloat(style.paddingBottom), top + bottom);
    let scaleX = 1;
    let scaleY = 1;
    let axisAligned = true;
    for (let node: Element | null = el; node; node = node.parentElement) {
      const current = getComputedStyle(node);
      const transform = new DOMMatrixReadOnly(current.transform === "none" ? undefined : current.transform);
      const rotate = current.getPropertyValue("rotate");
      if (!transform.is2D || transform.b !== 0 || transform.c !== 0 || transform.a < 0 || transform.d < 0 ||
        (rotate !== "" && rotate !== "none" && parseFloat(rotate) !== 0)) { axisAligned = false; break; }
      const individual = current.getPropertyValue("scale");
      const scales = individual && individual !== "none" ? individual.split(/\s+/).map(Number) : [1];
      if (scales.some((value) => !Number.isFinite(value) || value < 0)) { axisAligned = false; break; }
      const zoom = parseFloat(current.getPropertyValue("zoom")) || 1;
      scaleX *= transform.a * scales[0]! * zoom;
      scaleY *= transform.d * (scales[1] ?? scales[0]!) * zoom;
    }
    if (!axisAligned) {
      scaleX = width > 0 ? box.width / width : 1;
      scaleY = height > 0 ? box.height / height : 1;
    }
    const html = el as HTMLElement;
    const leftInset = left + Math.max(0, html.clientLeft - Math.round(left));
    const topInset = top + Math.max(0, html.clientTop - Math.round(top));
    const rightInset = right + Math.max(0, html.offsetWidth - html.clientWidth - html.clientLeft - Math.round(right));
    const bottomInset = bottom + Math.max(0, html.offsetHeight - html.clientHeight - html.clientTop - Math.round(bottom));
    const inner = {
      left: box.left + leftInset * scaleX,
      top: box.top + topInset * scaleY,
      right: box.right - rightInset * scaleX,
      bottom: box.bottom - bottomInset * scaleY,
    };
    innerBoxes.set(el, inner);
    return inner;
  };
  const popupPlanes = new Map<Element, Element | null>();
  const floatingPopup = (popup: Element) => {
    if (popupPlanes.has(popup)) return popupPlanes.get(popup)!;
    let opaque = false;
    for (let node: Element | null = popup; node && node !== document.body; node = node.parentElement) {
      const style = getComputedStyle(node);
      const [, , , alpha = "1"] = style.backgroundColor.replace(/^color\([-\w]+\s+|^[a-z]+\(|\)$/g, "").split(/[\s,/]+/);
      opaque ||= !clear(style.backgroundColor) && Number(alpha) >= 0.9;
      if (/^(absolute|fixed)$/.test(style.position)) {
        const plane = opaque ? popup : null;
        popupPlanes.set(popup, plane);
        return plane;
      }
    }
    popupPlanes.set(popup, null);
    return null;
  };
  const planes = new Map(surfaces.map((el) => {
    let base = el.closest('[role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"], dialog:modal, [role=tooltip], [data-ouro=tooltip]');
    const popup = el.closest('[role=menu], [role=listbox], [popover], [data-popover], [data-ouro=navigation-menu-popup]');
    if (popup && (!base || base.contains(popup))) base = floatingPopup(popup) ?? base;
    const dialog = el.closest('[role=dialog], [role=alertdialog], dialog[open]');
    if (!dialog || (base && dialog.contains(base))) return [el, base] as const;
    const style = getComputedStyle(dialog);
    const [, , , alpha = "1"] = style.backgroundColor.replace(/^color\([-\w]+\s+|^[a-z]+\(|\)$/g, "").split(/[\s,/]+/);
    const floating = /^(absolute|fixed)$/.test(style.position) && !clear(style.backgroundColor) && Number(alpha) >= 0.9;
    return [el, floating ? dialog : base] as const;
  }));
  const clips = new Map(surfaces.map((el) => [el, clippingBoxes(el)]));
  const hidden = new Map(surfaces.map((el) => {
    const r = rects.get(el)!;
    const clip = clips.get(el)!.find(({ rect: c, x, y }) => (x && (r.right <= c.left || r.left >= c.right)) || (y && (r.bottom <= c.top || r.top >= c.bottom)));
    return [el, clip?.element];
  }));
  // Inside a shared pane retain design geometry; only its outside neighbours see the clipped edges.
  const outsideRect = (el: Element, other: Element) => {
    let { left, top, right, bottom } = rects.get(el)!;
    for (const { element, rect, x, y } of clips.get(el)!) {
      if (element.contains(other)) continue;
      if (x) [left, right] = [Math.max(left, rect.left), Math.min(right, rect.right)];
      if (y) [top, bottom] = [Math.max(top, rect.top), Math.min(bottom, rect.bottom)];
    }
    return { left, top, right, bottom };
  };
  // A surface hidden wholly is near nothing outside the box that hides it; two it hides, such as two scrolled out of
  // the same pane, are still apart by their design.
  const hiddenFrom = (a: Element, b: Element) => {
    const box = hidden.get(a);
    return box != null && !box.contains(b);
  };
  const axes = [
    { axis: "x", start: "left", end: "right", sideStart: "top", sideEnd: "bottom" },
    { axis: "y", start: "top", end: "bottom", sideStart: "left", sideEnd: "right" },
  ] as const;
  // A scrolling ancestor the walk reaches before (or at) nearest: both els share an ancestor, so the walk from either
  // one up always reaches the other's, and the loop always returns from inside it.
  const nearestCommonAncestor = (a: Element, b: Element) => {
    const ancestors = new Set<Element>();
    for (let n: Element | null = a; n; n = n.parentElement) ancestors.add(n);
    for (let n: Element | null = b; n; n = n.parentElement) if (ancestors.has(n)) return n;
    /* istanbul ignore next @preserve -- both els are always under document.body, so the loop above always returns there or sooner */
    return document.body;
  };
  // A surface's position against a scrolling ancestor is wherever it's scrolled to, not a design gap.
  const scrolls = (el: Element, axis: "x" | "y") => (axis === "x" ? /auto|scroll/.test(getComputedStyle(el).overflowX) && el.scrollWidth > el.clientWidth : /auto|scroll/.test(getComputedStyle(el).overflowY) && el.scrollHeight > el.clientHeight);
  // container is always an ancestor of a (the caller only calls this with a container that contains a), so the walk
  // always reaches it and returns from inside the loop: no trailing fallback return is reachable.
  const scrollsBetween = (a: Element, container: Element, axis: "x" | "y") => {
    let n = a.parentElement!;
    for (;;) {
      if (scrolls(n, axis)) return true;
      if (n === container) return false;
      n = n.parentElement!;
    }
  };
  // An element floats by its own position, or because an ancestor below the shared container does (a title pill in a
  // fixed header over a scroller).
  const floats = (el: Element, container: Element) => {
    for (let n: Element | null = el; n && n !== container; n = n.parentElement) if (/fixed|sticky|absolute/.test(getComputedStyle(n).position)) return true;
    return false;
  };
  const pinnedSticky = (floating: Element, content: Element, container: Element, axis: "x" | "y") => {
    for (let node: Element | null = floating; node && node !== container; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.position !== "sticky") continue;
      for (let port = node.parentElement; port; port = port.parentElement) {
        const overflow = axis === "y" ? getComputedStyle(port).overflowY : getComputedStyle(port).overflowX;
        const page = port === document.scrollingElement;
        if (!page && !/^(auto|scroll|hidden|overlay)$/.test(overflow)) continue;
        const scrollable = page ? (axis === "y" ? port.scrollHeight > port.clientHeight : port.scrollWidth > port.clientWidth) : scrolls(port, axis);
        if (scrollable) {
          if (!port.contains(content) || (axis === "y" ? port.scrollTop : Math.abs(port.scrollLeft)) <= touchPx) return false;
          for (let part: Element | null = content; part && part !== port; part = part.parentElement) {
            if (/^(fixed|sticky)$/.test(getComputedStyle(part).position)) return false;
          }
          const box = node.getBoundingClientRect();
          const edge = page ? { left: 0, top: 0, right: innerWidth, bottom: innerHeight } : innerBox(port);
          const start = parseFloat(axis === "y" ? style.top : style.left);
          const end = parseFloat(axis === "y" ? style.bottom : style.right);
          return (Number.isFinite(start) && Math.abs((axis === "y" ? box.top - edge.top : box.left - edge.left) - start) <= touchPx) ||
            (Number.isFinite(end) && Math.abs((axis === "y" ? edge.bottom - box.bottom : edge.right - box.right) - end) <= touchPx);
        }
        return false;
      }
    }
    return false;
  };
  const viewportFixed = new WeakMap<Element, boolean>();
  const pageFlow = new WeakMap<Element, boolean>();
  const fixedToViewport = (el: Element) => {
    const cached = viewportFixed.get(el);
    if (cached !== undefined) return cached;
    let fixed: Element | null = el;
    while (fixed && getComputedStyle(fixed).position !== "fixed") fixed = fixed.parentElement;
    let viewport = Boolean(fixed);
    for (let node = fixed?.parentElement; node && node !== document.documentElement; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.transform !== "none" || style.perspective !== "none" || style.filter !== "none" || style.backdropFilter !== "none" ||
        /layout|paint|strict|content/.test(style.contain) || /transform|perspective|filter/.test(style.willChange) || style.contentVisibility === "auto") {
        viewport = false;
        break;
      }
    }
    viewportFixed.set(el, viewport);
    return viewport;
  };
  const scrollsWithPage = (el: Element) => {
    const cached = pageFlow.get(el);
    if (cached !== undefined) return cached;
    let scrolls = true;
    for (let node: Element | null = el; node && node !== document.body; node = node.parentElement) {
      if (/^(fixed|sticky)$/.test(getComputedStyle(node).position)) {
        scrolls = false;
        break;
      }
    }
    pageFlow.set(el, scrolls);
    return scrolls;
  };
  const fixedOverPage = (floating: Element, content: Element, axis: "x" | "y") => {
    const page = document.scrollingElement;
    return Boolean(page && (axis === "y" ? page.scrollHeight > page.clientHeight : page.scrollWidth > page.clientWidth) &&
      fixedToViewport(floating) && scrollsWithPage(content));
  };
  // A pair where one sits over a scroll area the other scrolls in (a "Jump to latest" button, a header pill over a
  // picture that scrolls under it): their gap depends on scroll position, not a design gap, like a surface's own
  // scrolling container's edge.
  const floatsOverScroll = (a: Element, b: Element, axis: "x" | "y") => {
    const container = nearestCommonAncestor(a, b);
    const aScrolls = container !== a && scrollsBetween(a, container, axis);
    const bScrolls = container !== b && scrollsBetween(b, container, axis);
    const overOtherAxis = (content: Element, floating: Element) => {
      if (!floats(floating, container)) return false;
      const box = rects.get(floating)!;
      const other = axis === "x" ? "y" : "x";
      for (let node = content.parentElement; node; node = node.parentElement) {
        if (scrolls(node, other) && !node.contains(floating)) {
          const port = node.getBoundingClientRect();
          if (box.left < port.right && box.right > port.left && box.top < port.bottom && box.bottom > port.top) return true;
        }
        if (node === container) break;
      }
      return false;
    };
    return (aScrolls && !bScrolls && floats(b, container)) || (bScrolls && !aScrolls && floats(a, container)) ||
      pinnedSticky(a, b, container, axis) || pinnedSticky(b, a, container, axis) ||
      fixedOverPage(a, b, axis) || fixedOverPage(b, a, axis) ||
      overOtherAxis(a, b) || overOtherAxis(b, a);
  };
  const apart = (a: Element, b: Element) => {
    const ra = outsideRect(a, b);
    const rb = outsideRect(b, a);
    if (ra.right <= ra.left || ra.bottom <= ra.top || rb.right <= rb.left || rb.bottom <= rb.top) return 0;
    for (const { axis, start, end, sideStart, sideEnd } of axes) {
      const gap = Math.max(ra[start] - rb[end], rb[start] - ra[end]);
      const along = Math.min(ra[sideEnd], rb[sideEnd]) - Math.max(ra[sideStart], rb[sideStart]);
      if (gap > touchPx && gap < gapMin && along >= Math.min(ra[sideEnd] - ra[sideStart], rb[sideEnd] - rb[sideStart]) / 2 && !floatsOverScroll(a, b, axis)) return gap;
    }
    return 0;
  };
  const groups = '[role=group], [role=radiogroup], [role=toolbar], [role=tablist], [data-ouro="toggle-group"], [data-ouro="button-group"], [data-ouro="segmented-control"], [data-ouro="tabs"], [data-ouro="radio-group"], [data-ouro="checkbox-group"], [data-ouro="pagination"], [data-ouro="otp-field"], [data-ouro="avatar-group"], [data-ouro="toolbar"]';
  const sameGroup = (a: Element, b: Element) => {
    const group = a.closest(groups);
    return Boolean(group) && group === b.closest(groups);
  };
  const joinedGroups = '[role=tablist], [data-ouro="toggle-group"], [data-ouro="button-group"], [data-ouro="segmented-control"], [data-ouro="tabs"], [data-ouro="pagination"], [data-ouro="otp-field"], [data-ouro="avatar-group"], [data-ouro="avatar"][data-shape="group"]';
  const sameJoinedGroup = (a: Element, b: Element) => {
    for (let group = a.closest(joinedGroups); group; group = group.parentElement?.closest(joinedGroups) ?? null) {
      if (group.contains(b)) return true;
    }
    return false;
  };
  const adjoiningShell = (sidebar: Element, header: Element) => {
    if (!header.hasAttribute("data-ouro-sidebar-layout-header")) return false;
    const layout = header.parentElement;
    const cell = sidebar.closest("[data-ouro-sidebar-layout-sidebar]");
    const nav = sidebar.matches("nav") ? sidebar : sidebar.parentElement;
    if (!layout?.matches('[data-ouro="sidebar-layout"]') || cell?.parentElement !== layout ||
      !nav?.matches("nav") || !nav.parentElement?.matches('[data-ouro="sidebar"]') || !cell.contains(nav) ||
      (sidebar !== nav && sidebar.matches(controls))) return false;
    const a = rects.get(sidebar)!;
    const b = rects.get(header)!;
    return ((a.right === b.left || b.right === a.left) && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top)) ||
      ((a.bottom === b.top || b.bottom === a.top) && Math.min(a.right, b.right) > Math.max(a.left, b.left));
  };
  const joinedSidebar = (a: Element, b: Element) => {
    const nav = a.parentElement;
    if (nav !== b.parentElement || !nav?.matches("nav") || !nav.parentElement?.matches('[data-ouro="sidebar"]') ||
      (a.nextElementSibling !== b && b.nextElementSibling !== a) || a.matches(controls) || b.matches(controls)) return false;
    const styles = [getComputedStyle(a), getComputedStyle(b)];
    if (clear(styles[0]!.backgroundColor) || styles[0]!.backgroundColor !== styles[1]!.backgroundColor ||
      styles.some((s) => s.backgroundImage !== "none" || s.outlineStyle !== "none" || s.boxShadow !== "none" || bordersOf(s).some(paintedBorder))) return false;
    const first = rects.get(a)!;
    const second = rects.get(b)!;
    return first.left === second.left && first.right === second.right &&
      (first.bottom === second.top || second.bottom === first.top);
  };
  const tableRowEdge = (cell: Element, row: Element) => {
    if (!cell.matches("td, th") || !row.matches("tr")) return false;
    const ownRow = cell.parentElement;
    if (!ownRow?.matches("tr") || ownRow.parentElement !== row.parentElement) return false;
    const style = getComputedStyle(cell);
    if (!clear(style.backgroundColor) || style.backgroundImage !== "none" || style.outlineStyle !== "none" || style.boxShadow !== "none") return false;
    const box = rects.get(cell)!;
    const next = rects.get(row)!;
    return (ownRow.nextElementSibling === row && Math.abs(box.bottom - next.top) <= touchPx && paintedBorder(bordersOf(style)[2]!)) ||
      (row.nextElementSibling === ownRow && Math.abs(box.top - next.bottom) <= touchPx && paintedBorder(bordersOf(style)[0]!));
  };
  const collapsedCellBorders = (a: Element, b: Element) => {
    if (!a.matches("td, th") || !b.matches("td, th")) return false;
    const table = a.closest("table");
    if (!table || table !== b.closest("table") || getComputedStyle(table).borderCollapse !== "collapse") return false;
    return [a, b].every((cell) => {
      const style = getComputedStyle(cell);
      return clear(style.backgroundColor) && style.backgroundImage === "none" && style.outlineStyle === "none" && style.boxShadow === "none";
    });
  };
  const nearSurfaces = surfaces.filter((el) => {
    const r = rects.get(el)!;
    return r.width >= 16 && r.height >= 16 && !optedOut(el, "near-miss") && (!clearance || isSurface(el));
  });
  const near: { a: Element; b: Element; gap: number }[] = [];
  nearSurfaces.forEach((a, i) => {
    for (const b of nearSurfaces.slice(i + 1)) {
      const ra = rects.get(a)!;
      const rb = rects.get(b)!;
      if (ra.right + gapMin <= rb.left || rb.right + gapMin <= ra.left || ra.bottom + gapMin <= rb.top || rb.bottom + gapMin <= ra.top) continue;
      const gap = planes.get(a) !== planes.get(b) || a.contains(b) || b.contains(a) || sameGroup(a, b) || hiddenFrom(a, b) || hiddenFrom(b, a) ? 0 : apart(a, b);
      if (gap) near.push({ a, b, gap });
    }
    const container = nearSurfaces.filter((c) => c !== a && c.contains(a) && isSurface(c, true)).pop();
    if (!container || planes.get(a) !== planes.get(container) || isControlPiece(container) || sameGroup(a, container) || hiddenFrom(a, container)) return;
    const r = rects.get(a)!;
    const c = rects.get(container)!;
    const edge = innerBox(container, c);
    const scrollX = scrollsBetween(a, container, "x");
    const scrollY = scrollsBetween(a, container, "y");
    const inner = [
      scrollX ? Infinity : r.left - edge.left,
      scrollY ? Infinity : r.top - edge.top,
      scrollX ? Infinity : edge.right - r.right,
      scrollY ? Infinity : edge.bottom - r.bottom,
    ];
    // Centred across a control's frame too small to give it the minimum gap on both sides: the frame's padding insets it.
    const inControl = container.matches(controls) || Boolean(container.querySelector(controls));
    const insetBy = (lo: number, hi: number) => inControl && Math.abs(lo - hi) <= 1 && lo + hi < 2 * gapMin;
    const gap = Math.min(...inner.filter((d, k) => d > touchPx && d < gapMin && !insetBy(inner[k % 2 ? 1 : 0]!, inner[k % 2 ? 3 : 2]!)));
    if (gap < Infinity) near.push({ a: container, b: a, gap });
  });
  // The outermost of each nest of near misses: two cards a hair apart are one finding, not one for each part of them.
  const within = (inner: Element, outer: Element) => outer.contains(inner);
  for (const { a, b, gap } of near.filter((n) => !near.some((o) => o !== n && ((within(n.a, o.a) && within(n.b, o.b)) || (within(n.a, o.b) && within(n.b, o.a)))))) {
    const ancestry: Element[] = [];
    for (let n: Element | null = b; n; n = n.parentElement) ancestry.push(n);
    const trace = a.matches('[data-ouro="navigation-menu-popup"]') ? `; debug ${JSON.stringify({
      gap, gapMin, inner: innerBox(a), child: rects.get(b),
      ancestors: ancestry.map((n) => ({
        tag: n.tagName, part: n.getAttribute("data-ouro"), scale: getComputedStyle(n).scale,
        transform: getComputedStyle(n).transform, padding: getComputedStyle(n).padding, rect: n.getBoundingClientRect(),
      })),
      animations: a.getAnimations({ subtree: true }).map((animation) => ({ currentTime: animation.currentTime, playState: animation.playState, timing: animation.effect?.getComputedTiming() })),
    })}` : "";
    issues.push({ ref: ref(a, b), rule: "near-miss", element: `${describe(a)} and ${describe(b)}`, detail: `${Math.round(gap * 10) / 10}px apart: more than 0 and under the ${Math.round(gapMin * 10) / 10}px minimum gap, so neither touching nor clearly apart${trace}` });
  }
  if (clearance) {
    const paintClipRects = new WeakMap<Element, DOMRect>();
    const painted = new Map(surfaces.map((el) => {
      const box = rects.get(el)!;
      const s = getComputedStyle(el);
      const picture = el.matches("img, video, canvas, picture");
      const background = (!clear(s.backgroundColor) && s.backgroundColor !== behind(el)) || s.backgroundImage !== "none";
      const clips = s.backgroundClip.split(",").map((clip) => clip.trim());
      const usedClips = s.backgroundImage === "none" ? clips.slice(-1) : clips;
      const paddingBox = usedClips.every((clip) => clip === "padding-box" || clip === "content-box");
      const contentBox = usedClips.every((clip) => clip === "content-box");
      const boxes = picture ? [{ left: box.left, right: box.right, top: box.top, bottom: box.bottom }] : [
        ...(background ? [{
          left: box.left + (paddingBox ? parseFloat(s.borderLeftWidth) : 0) + (contentBox ? parseFloat(s.paddingLeft) : 0),
          right: box.right - (paddingBox ? parseFloat(s.borderRightWidth) : 0) - (contentBox ? parseFloat(s.paddingRight) : 0),
          top: box.top + (paddingBox ? parseFloat(s.borderTopWidth) : 0) + (contentBox ? parseFloat(s.paddingTop) : 0),
          bottom: box.bottom - (paddingBox ? parseFloat(s.borderBottomWidth) : 0) - (contentBox ? parseFloat(s.paddingBottom) : 0),
        }] : []),
        ...(!background || paddingBox ? bordersOf(s).filter(paintedBorder).map(({ side, width }) => ({
          left: side === "right" ? box.right - width : box.left,
          right: side === "left" ? box.left + width : box.right,
          top: side === "bottom" ? box.bottom - width : box.top,
          bottom: side === "top" ? box.top + width : box.bottom,
        })) : []),
      ];
      const clipped = boxes.map((paint) => {
        let { position } = s;
        for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
          if (position === "fixed") break;
          const ancestor = getComputedStyle(n);
          if (ancestor.display === "contents" || (position === "absolute" && ancestor.position === "static")) continue;
          if (ancestor.overflowX !== "visible" || ancestor.overflowY !== "visible") {
            const bounds = rects.get(n) ?? paintClipRects.get(n) ?? n.getBoundingClientRect();
            paintClipRects.set(n, bounds);
            if (ancestor.overflowX !== "visible") {
              paint.left = Math.max(paint.left, bounds.left);
              paint.right = Math.min(paint.right, bounds.right);
            }
            if (ancestor.overflowY !== "visible") {
              paint.top = Math.max(paint.top, bounds.top);
              paint.bottom = Math.min(paint.bottom, bounds.bottom);
            }
          }
          position = ancestor.position;
        }
        return paint;
      }).filter((paint) => paint.right - paint.left > touchPx && paint.bottom - paint.top > touchPx);
      return [el, clipped] as const;
    }));
    for (const [i, a] of surfaces.entries()) {
      if (optedOut(a, "clearance")) continue;
      for (const b of surfaces.slice(i + 1)) {
        const ra = rects.get(a)!;
        const rb = rects.get(b)!;
        if (ra.right + clearanceMin <= rb.left || rb.right + clearanceMin <= ra.left || ra.bottom + clearanceMin <= rb.top || rb.bottom + clearanceMin <= ra.top) continue;
        if (optedOut(b, "clearance") || planes.get(a) !== planes.get(b) || a.contains(b) || b.contains(a) || sameJoinedGroup(a, b) ||
          adjoiningShell(a, b) || adjoiningShell(b, a) || joinedSidebar(a, b) ||
          tableRowEdge(a, b) || tableRowEdge(b, a) || collapsedCellBorders(a, b) || hiddenFrom(a, b) || hiddenFrom(b, a)) continue;
        let gap = Infinity;
        for (const pa of painted.get(a)!) for (const pb of painted.get(b)!) {
          const across = Math.min(pa.right, pb.right) - Math.max(pa.left, pb.left);
          const down = Math.min(pa.bottom, pb.bottom) - Math.max(pa.top, pb.top);
          if (across > touchPx && down > touchPx) continue;
          const horizontalLine = pa.bottom - pa.top <= 3 && pb.bottom - pb.top <= 3 &&
            Math.abs(pa.top - pb.top) <= touchPx && Math.abs(pa.bottom - pb.bottom) <= touchPx && across >= -touchPx;
          const verticalLine = pa.right - pa.left <= 3 && pb.right - pb.left <= 3 &&
            Math.abs(pa.left - pb.left) <= touchPx && Math.abs(pa.right - pb.right) <= touchPx && down >= -touchPx;
          if (horizontalLine || verticalLine) continue;
          if ((across <= touchPx && floatsOverScroll(a, b, "x")) || (down <= touchPx && floatsOverScroll(a, b, "y"))) continue;
          gap = Math.min(gap, Math.hypot(Math.max(0, -across), Math.max(0, -down)));
        }
        if (gap < clearanceMin) {
          issues.push({
            ref: ref(a, b),
            rule: "clearance",
            element: `${describe(a)} and ${describe(b)}`,
            detail: `${Math.round(gap * 10) / 10}px apart; leave at least ${Math.round(clearanceMin * 10) / 10}px, the theme's smallest spacing step`,
          });
        }
      }
    }
  }
  return issues;
}
