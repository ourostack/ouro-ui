import { allowed, box, finding, gap, nodeName, visible, type ChromeFinding } from "./common.ts";

function labelControls(): Array<{ label: Element; control: Element }> {
  const pairs: Array<{ label: Element; control: Element }> = [];
  for (const label of document.querySelectorAll("label")) {
    const control = (label as HTMLLabelElement).control;
    if (control) pairs.push({ label, control });
  }
  for (const control of document.querySelectorAll("[aria-labelledby]")) {
    for (const id of control.getAttribute("aria-labelledby")!.split(/\s+/)) {
      const label = document.getElementById(id);
      if (label) pairs.push({ label, control });
    }
  }
  return pairs;
}

function selected(control: Element): boolean {
  return control.getAttribute("aria-pressed") === "true" ||
    control.getAttribute("aria-selected") === "true" ||
    (control.hasAttribute("aria-current") && control.getAttribute("aria-current") !== "false") ||
    control.getAttribute("data-state") === "on";
}

/** The box a composite control draws around its parts (a multi-select's chips and remove buttons): the control and the boxes around it that the label is not in. */
function ownBox(control: Element, label: Element): Element {
  if (!control.hasAttribute("data-ouro-control")) return control;
  let box = control;
  while (box.parentElement && box.parentElement !== document.body && !box.parentElement.contains(label) && box.parentElement.querySelectorAll("label").length === 0) box = box.parentElement;
  return box;
}

function labelNearForeignIcon(): ChromeFinding[] {
  const findings: ChromeFinding[] = [];
  for (const { label, control } of labelControls()) {
    if (label === control || !visible(label) || !visible(control)) continue;
    if (label.closest("[data-ouro-control]") === control.closest("[data-ouro-control]") && label.closest("[data-ouro-control]")) continue;
    const labelBox = label.getBoundingClientRect();
    const own = ownBox(control, label);
    const ownDistance = gap(labelBox, own.getBoundingClientRect());
    if (!Number.isFinite(ownDistance)) continue;
    const controlGroup = control.closest("[data-ouro-control]");
    for (const icon of document.querySelectorAll("button svg, button img, button [data-ouro-icon], a[href] svg, a[href] img, [role=button] svg, [role=button] img, [role=tab] svg, [role=tab] img")) {
      const iconControl = icon.closest("button, a[href], [role=button], [role=tab]");
      if (!iconControl || iconControl === control || (selected(iconControl) && iconControl.contains(label)) || !icon.getClientRects().length) continue;
      if (controlGroup && iconControl.closest("[data-ouro-control]") === controlGroup) continue;
      if (own.contains(iconControl)) continue;
      const iconDistance = gap(labelBox, icon.getBoundingClientRect());
      if (iconDistance < ownDistance) {
        const entry = finding(label, { ownControlDistance: ownDistance * (window.devicePixelRatio || 1), unrelatedIconDistance: iconDistance * (window.devicePixelRatio || 1) }, iconControl);
        entry.relatedElements = [{ element: nodeName(control), bounds: box(control) }];
        findings.push(entry);
        break;
      }
    }
  }
  return findings;
}

/** How far a label's words may reach outside their own item, in CSS pixels, and still sit inside it. */
export const LABEL_REACH_LIMIT = 0.5;

const activeItems =
  '[aria-current]:not([aria-current="false"]), [role="tab"][aria-selected="true"], [role="option"][aria-selected="true"], [role="treeitem"][aria-selected="true"], [role="menuitemradio"][aria-checked="true"]';

function truncates(element: Element): boolean {
  const style = getComputedStyle(element);
  return style.textOverflow === "ellipsis" && style.overflowX !== "visible";
}

/** A screen-reader-only box: clipped to a pixel or two, so its words are never drawn. */
function visuallyHidden(element: Element): boolean {
  const style = getComputedStyle(element);
  if (style.overflowX === "visible" && style.overflowY === "visible") return false;
  const { width, height } = element.getBoundingClientRect();
  return width <= 2 || height <= 2;
}

/** Intersects a text box with any overflow-clipping ancestors up to `stop`; null when nothing is painted. */
function clippedToAncestors(rect: DOMRect, parent: Element, stop: Element): DOMRect | null {
  let { left, top, right, bottom } = rect;
  for (let up: Element | null = parent; up; up = up.parentElement) {
    const style = getComputedStyle(up);
    const clipsX = style.overflowX !== "visible";
    const clipsY = style.overflowY !== "visible";
    if (clipsX || clipsY) {
      const box = up.getBoundingClientRect();
      if (clipsX) {
        left = Math.max(left, box.left);
        right = Math.min(right, box.right);
      }
      if (clipsY) {
        top = Math.max(top, box.top);
        bottom = Math.min(bottom, box.bottom);
      }
      if (right <= left || bottom <= top) return null;
    }
    if (up === stop) break;
  }
  return new DOMRect(left, top, right - left, bottom - top);
}

/** The boxes where an element's words are drawn, however their element is sized. Words in an ellipsized box are skipped: only what fits is drawn. */
function wordBoxes(label: Element): DOMRect[] {
  const boxes: DOMRect[] = [];
  const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!node.textContent?.trim() || !parent || !visible(parent)) continue;
    let cut = false;
    for (let up: Element | null = parent; up; up = up.parentElement) {
      if (truncates(up) || visuallyHidden(up)) cut = true;
      if (up === label) break;
    }
    if (cut) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const rect of range.getClientRects()) {
      const painted = clippedToAncestors(rect, parent, label);
      if (painted) boxes.push(painted);
    }
  }
  return boxes;
}

/** The elements that name an item: those it is labelled by, else its own words (an item that holds other controls names none). */
function namesOf(item: Element): Element[] {
  const named = (item.getAttribute("aria-labelledby") ?? "").split(/\s+/).flatMap((id) => document.getElementById(id) ?? []);
  if (named.length > 0) return named;
  return item.querySelector("button, a[href], [role=button], [tabindex]") ? [] : [item];
}

/**
 * The active Place's label box sits inside its own item's box, within half a pixel, in this frame. A label drawn outside its
 * item reads as the caption of whatever is beside it. Opt out with `data-ouro-allow="label-grouping"` and a reason.
 */
function labelOutsideItem(): ChromeFinding[] {
  const findings: ChromeFinding[] = [];
  for (const item of document.querySelectorAll(activeItems)) {
    if (!visible(item) || allowed(item, "label-grouping")) continue;
    const own = item.getBoundingClientRect();
    for (const label of namesOf(item)) {
      if (truncates(label)) continue;
      for (const words of wordBoxes(label)) {
        const reach = Math.max(own.left - words.left, words.right - own.right, own.top - words.top, words.bottom - own.bottom) * (window.devicePixelRatio || 1);
        if (reach <= LABEL_REACH_LIMIT * (window.devicePixelRatio || 1)) continue;
        findings.push(finding(label, { reachOutside: reach, limit: LABEL_REACH_LIMIT }, item));
        break;
      }
    }
  }
  return findings;
}

const worst = new Map<string, ChromeFinding>();

/** Called on every animation frame while a case is watched: keeps, per label, the frame it reached farthest outside its item. */
export function sampleLabelFrame(): void {
  if (!document.querySelector(activeItems)) return;
  for (const found of labelOutsideItem()) {
    const key = `${found.element}|${found.related}`;
    const before = worst.get(key);
    if (!before || found.measurements["reachOutside"]! > before.measurements["reachOutside"]!) worst.set(key, found);
  }
}

export function resetLabelFrames(): void {
  worst.clear();
}

/** Labels outside their own item at this frame or at any sampled frame, plus a label nearer another control's icon than its own control. */
export function labelGrouping(): ChromeFinding[] {
  const now = labelOutsideItem();
  const seen = new Set(now.map((found) => `${found.element}|${found.related}`));
  const earlier = [...worst].filter(([key]) => !seen.has(key)).map(([, found]) => found);
  return [...now, ...earlier, ...labelNearForeignIcon()];
}
