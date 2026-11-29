export { focusState, markStateTargets, rememberState, restoreState, stateChanges, statePoint, stateScrolled, walkStates };
export type { StateChanges, StateDriver, StateKind, StateTarget };

import type { FocusRingBaseline } from "./theme-check.ts";

// These functions run in the page after it has loaded. They share no module state because Playwright serializes each
// one separately; the saved focus and scroll positions stay on the page until the current state has been judged.

interface StateTarget {
  ref: string;
  element: string;
  focus: boolean;
  row: boolean;
}

type StateKind = "hover" | "focus";

interface StateChanges {
  layout: boolean;
  paint: boolean;
  ring: boolean;
  reach: boolean;
  added: boolean;
  revealed: boolean;
  attributes: boolean;
  stylesheets: boolean;
}

interface StatePreparation {
  point: { x: number; y: number } | null;
  focused: boolean;
}

interface StateDriver {
  targets: () => Promise<StateTarget[]>;
  prepare: (target: StateTarget, state: StateKind) => Promise<StatePreparation>;
  beginFocus: () => Promise<void>;
  endFocus: () => Promise<void>;
  beginHover: () => Promise<void>;
  endHover: () => Promise<void>;
  point: (ref: string) => Promise<{ x: number; y: number } | null>;
  hover: (point: { x: number; y: number }) => Promise<void>;
  inspect: (target: StateTarget, state: StateKind, context: readonly string[]) => Promise<StateChanges>;
  park: () => Promise<void>;
  restore: () => Promise<void>;
}

async function walkStates(driver: StateDriver): Promise<void> {
  const initial = await driver.targets();
  const visit = async (target: StateTarget, state: StateKind, parentHover: StateTarget | null, context: string[], ancestors: ReadonlySet<string>, visible: ReadonlyMap<string, StateTarget>) => {
    if (ancestors.has(target.ref)) return false;
    if (ancestors.size >= 32) throw new Error(`Ouro check: state traversal exceeded 32 nested reveals at ${target.element}; make the reveal stable while it is inspected`);
    const path = new Set([...ancestors, target.ref]);
    try {
      const { point, focused } = await driver.prepare(target, state);
      if (state === "hover") {
        if (!point) return false;
        await driver.hover(point);
      } else if (!focused) return false;
      const changes = await driver.inspect(target, state, context);
      if (changes.revealed) {
        const current = await driver.targets();
        const newlyVisible = current.filter((candidate) => {
          const previous = visible.get(candidate.ref);
          return !previous || (candidate.focus && !previous.focus) || (candidate.row && !previous.row);
        });
        if (newlyVisible.length) {
          await visitAll(newlyVisible, state === "hover" ? target : parentHover, [...context, `${state} of ${target.element}`], path);
        }
      }
      return changes.revealed;
    } finally {
      await driver.restore();
    }
  };
  const visitAll = async (targets: StateTarget[], parentHover: StateTarget | null, context: string[], ancestors: ReadonlySet<string>) => {
    const focusTargets = targets.filter((candidate) => candidate.focus);
    if (focusTargets.length) {
      await driver.beginFocus();
      try {
        let visible = new Map((await driver.targets()).map((candidate) => [candidate.ref, candidate]));
        for (const target of focusTargets) {
          if (await visit(target, "focus", parentHover, context, ancestors, visible)) {
            visible = new Map((await driver.targets()).map((candidate) => [candidate.ref, candidate]));
          }
        }
      } finally {
        await driver.endFocus();
      }
    }
    const visible = new Map((await driver.targets()).map((candidate) => [candidate.ref, candidate]));
    await driver.beginHover();
    try {
      for (const target of targets) await visit(target, "hover", parentHover, context, ancestors, visible);
    } finally {
      await driver.endHover();
      const point = parentHover && await driver.point(parentHover.ref);
      if (point) await driver.hover(point);
      else await driver.park();
    }
  };
  await visitAll(initial, null, [], new Set());
}

interface SavedState {
  active: HTMLElement | SVGElement | null;
  modality: string | null;
  focusRings: FocusRingBaseline | undefined;
  looks: Map<Element, StateLook> | undefined;
  animations: Set<Animation> | undefined;
  sheets: string | undefined;
  scrolls: { el: Element; left: number; top: number }[];
  pressed: { el: Element; focus: string | null; within: string | null }[];
}

interface StateLook {
  layout: string;
  paint: string;
  ring: string;
  attributes: string;
  themeAttributes: string;
  tabIndex: string | null;
  visible: boolean;
}

function stateChanges(request: boolean | { finish: string }): StateChanges {
  const saved = window as unknown as { __ouroCheckLooks?: Map<Element, StateLook>; __ouroCheckAnimations?: Set<Animation>; __ouroCheckSheets?: string; __ouroCheckThemeAttributes?: Set<string> };
  if (typeof request !== "boolean") {
    const el = document.querySelector(`[data-ouro-check-ref~="${request.finish}"]`);
    const animations = new Set([...(el?.getAnimations({ subtree: true }) ?? []), ...document.getAnimations().filter((animation) => !saved.__ouroCheckAnimations?.has(animation))]);
    for (const animation of animations) {
      if (animation.effect?.getTiming().iterations === Infinity || animation.playState === "finished") continue;
      try {
        animation.finish();
      } catch (error) {
        if (!(error instanceof DOMException) || error.name !== "InvalidStateError") throw error;
      }
    }
  }
  const capture = request === true;
  const looks = new Map<Element, StateLook>();
  const values = (style: CSSStyleDeclaration, names: string[]) => names.map((name) => style.getPropertyValue(name)).join("|");
  const layoutProperties = ["display", "visibility", "position", "transform", "overflow-x", "overflow-y", "clip", "clip-path", "contain", "mask-image", "mask-position", "mask-size", "mask-repeat", "font", "letter-spacing", "line-height", "white-space", "text-transform", "text-overflow", "-webkit-line-clamp", "box-sizing", "border-top-width", "border-right-width", "border-bottom-width", "border-left-width", "border-top-style", "border-right-style", "border-bottom-style", "border-left-style", "cursor", "--spacing"];
  const paintProperties = ["opacity", "color", "background-color", "background-image", "background-position", "background-size", "background-repeat", "background-clip", "border-top-color", "border-right-color", "border-bottom-color", "border-left-color", "border-radius", "corner-shape", "text-decoration", "text-shadow", "filter", "backdrop-filter", "object-fit", "object-position", "z-index", "isolation", "mix-blend-mode", "pointer-events"];
  const vectorProperties = ["fill", "fill-opacity", "fill-rule", "stroke", "stroke-opacity", "stroke-width", "stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray", "stroke-dashoffset", "vector-effect"];
  const ringProperties = ["outline", "outline-offset", "box-shadow"];
  const transient = new Set(["tabindex", "data-focus", "data-focus-visible", "data-focused", "data-hover", "data-hovered", "data-highlighted", "data-popup-open", "data-ouro-modality", "data-ouro-pressed-focus", "data-ouro-pressed-within"]);
  const watched = saved.__ouroCheckThemeAttributes;
  const range = document.createRange();
  for (const el of [document.documentElement, document.body, ...document.body.querySelectorAll("*")]) {
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const textNodes = [...el.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE);
    const text = textNodes.map((node) => node.textContent).join("");
    const ink = textNodes.filter((node) => node.textContent?.trim()).flatMap((node) => {
      range.selectNodeContents(node);
      return [...range.getClientRects()].map((box) => [box.x, box.y, box.width, box.height].join(","));
    }).join("|");
    const value = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement ? el.value : "";
    const attrs = [...el.attributes].filter(({ name }) => name !== "data-ouro-check-ref");
    const attributes = [style.display, ...attrs.filter(({ name }) => name === "tabindex" || !transient.has(name)).map(({ name, value }) => `${name}=${value}`)].sort().join("|");
    const themeAttributes = attrs.filter(({ name }) => !watched || watched.has("*") || watched.has(name) || name === "style").map(({ name, value }) => `${name}=${value}`).sort();
    if (watched?.has("$form") && (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement || el instanceof HTMLOptionElement)) {
      themeAttributes.push(`form=${el.matches(":checked")},${el.matches(":disabled")},${el.matches(":valid")},${el.matches(":invalid")},${el.matches(":required")},${el.matches(":placeholder-shown")}`);
    }
    const semantic = attrs.filter(({ name }) => !transient.has(name)).map(({ name, value }) => `${name}=${value}`).sort().join("|");
    const pseudos = ["::before", "::after"].map((pseudo) => {
      const s = getComputedStyle(el, pseudo);
      if (s.content === "none" || s.content === "normal" || s.display === "none") return { layout: "", paint: "", ring: "" };
      return {
        layout: [s.content, s.position, s.inset, s.width, s.height, values(s, layoutProperties)].join("|"),
        paint: values(s, paintProperties),
        ring: values(s, ringProperties),
      };
    });
    looks.set(el, {
      layout: [rect.x, rect.y, rect.width, rect.height, text, ink, value, semantic, values(style, layoutProperties), ...pseudos.map((pseudo) => pseudo.layout)].join("|"),
      paint: [values(style, paintProperties), el instanceof SVGElement ? values(style, vectorProperties) : "", ...pseudos.map((pseudo) => pseudo.paint)].join("|"),
      ring: [values(style, ringProperties), ...pseudos.map((pseudo) => pseudo.ring)].join("|"),
      attributes,
      themeAttributes: themeAttributes.join("|"),
      tabIndex: el.getAttribute("tabindex"),
      visible: rect.width > 1 && rect.height > 1 && Number(style.opacity) > 0.05 && !el.closest('[hidden], [inert], [aria-hidden=true]') && el.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
    });
  }
  const sheets = [...new Set([...document.styleSheets, ...document.adoptedStyleSheets])].map((sheet) => {
    let rules = "";
    try {
      rules = [...sheet.cssRules].map((rule) => rule.cssText).join("\n");
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== "SecurityError") throw error;
    }
    return [sheet.href, sheet.disabled, sheet.media.mediaText, rules];
  });
  const stylesheetLook = JSON.stringify(sheets);
  if (capture) {
    saved.__ouroCheckLooks = looks;
    saved.__ouroCheckAnimations = new Set(document.getAnimations());
    saved.__ouroCheckSheets = stylesheetLook;
    return { layout: false, paint: false, ring: false, reach: false, added: false, revealed: false, attributes: false, stylesheets: false };
  }
  const before = saved.__ouroCheckLooks;
  const changed: StateChanges = { layout: !before || before.size !== looks.size, paint: false, ring: false, reach: false, added: false, revealed: Boolean(before && before.size > looks.size), attributes: watched?.has("$dynamic") ?? false, stylesheets: saved.__ouroCheckSheets !== stylesheetLook };
  for (const [el, now] of looks) {
    const was = before?.get(el);
    if (!was) changed.added = true;
    if (!was || now.layout !== was.layout || now.visible !== was.visible) changed.layout = true;
    if (!was || now.paint !== was.paint) changed.paint = true;
    if (!was || now.ring !== was.ring) changed.ring = true;
    if (!was || now.tabIndex !== was.tabIndex) changed.reach = true;
    if (!was || now.themeAttributes !== was.themeAttributes) changed.attributes = true;
    if (!was || now.visible !== was.visible || (now.visible && now.attributes !== was.attributes)) changed.revealed = true;
  }
  delete saved.__ouroCheckLooks;
  delete saved.__ouroCheckAnimations;
  delete saved.__ouroCheckSheets;
  return changed;
}

function markStateTargets(): StateTarget[] {
  const controls = 'a[href], area[href], button, input:not([type=hidden]), select, textarea, summary, audio[controls], video[controls], [tabindex], [contenteditable]:not([contenteditable=false]), [role=button], [role=link], [role=tab], [role=menuitem], [role=menuitemcheckbox], [role=menuitemradio], [role=checkbox], [role=switch], [role=radio], [role=option], [role=slider], [role=spinbutton], [role=textbox], [role=searchbox], [role=combobox], [role=treeitem]';
  const counter = window as unknown as { __ouroCheckRef?: number; __ouroCheckTargets?: WeakMap<Element, string> };
  counter.__ouroCheckTargets ??= new WeakMap();
  const targets: StateTarget[] = [];
  // A row's reveal can come from an event listener rather than a CSS :hover selector, so its markup does not identify it.
  for (const el of document.body.querySelectorAll("*")) {
    if (!(el instanceof HTMLElement || el instanceof SVGElement) || el.closest('[hidden], [inert], [aria-hidden=true]') || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const box = el.getBoundingClientRect();
    if (box.width <= 1 || box.height <= 1) continue;
    const focus = el.matches(controls) && !(el as HTMLButtonElement).disabled && !el.closest("fieldset[disabled]");
    const semanticRow = el.matches('article, li, tr, [role=row], [role=listitem]');
    const row = semanticRow || (!el.parentElement?.closest('[data-ouro="avatar"]') &&
      el.matches("div, span, section, p, label, header, footer, main, nav, aside, figure") && /^(block|inline-block|flex|inline-flex|grid|inline-grid|flow-root|table-row|list-item)$/.test(getComputedStyle(el).display) && !el.closest('[role=tooltip], [role=toolbar], [data-ouro^="tooltip"]') && !el.parentElement?.closest(controls));
    if (!focus && !row) continue;
    let ref = counter.__ouroCheckTargets.get(el);
    if (!ref) {
      counter.__ouroCheckRef = (counter.__ouroCheckRef ?? 0) + 1;
      ref = `v${counter.__ouroCheckRef}`;
      counter.__ouroCheckTargets.set(el, ref);
      el.setAttribute("data-ouro-check-ref", `${el.getAttribute("data-ouro-check-ref") ?? ""} ${ref}`.trim());
    }
    const words = (el.getAttribute("aria-label") || (el instanceof HTMLElement ? el.innerText : el.textContent) || "").trim().replace(/\s+/g, " ");
    const element = `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${el.classList.length ? `.${[...el.classList].slice(0, 3).join(".")}` : ""}${words ? ` "${words.slice(0, 60)}${words.length > 60 ? "…" : ""}"` : ""}`;
    targets.push({ ref, element, focus, row });
  }
  return targets;
}

function rememberState(): void {
  const scrollers = [document.scrollingElement!, ...document.body.querySelectorAll("*")].filter((el) => {
    if (el === document.scrollingElement) return true;
    if (el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight) return false;
    const style = getComputedStyle(el);
    return (style.overflowX !== "visible" && el.scrollWidth > el.clientWidth) || (style.overflowY !== "visible" && el.scrollHeight > el.clientHeight);
  });
  const pressed = [...document.querySelectorAll("[data-ouro-pressed-focus], [data-ouro-pressed-within]")].map((el) => ({
    el,
    focus: el.getAttribute("data-ouro-pressed-focus"),
    within: el.getAttribute("data-ouro-pressed-within"),
  }));
  const saved = window as unknown as { __ouroCheckState?: SavedState[]; __ouroCheckFocusRings?: FocusRingBaseline; __ouroCheckLooks?: Map<Element, StateLook>; __ouroCheckAnimations?: Set<Animation>; __ouroCheckSheets?: string };
  (saved.__ouroCheckState ??= []).push({
    active: document.activeElement instanceof HTMLElement || document.activeElement instanceof SVGElement ? document.activeElement : null,
    modality: document.documentElement.getAttribute("data-ouro-modality"),
    focusRings: saved.__ouroCheckFocusRings,
    looks: saved.__ouroCheckLooks,
    animations: saved.__ouroCheckAnimations,
    sheets: saved.__ouroCheckSheets,
    scrolls: scrollers.map((el) => ({ el, left: el.scrollLeft, top: el.scrollTop })),
    pressed,
  });
}

function stateScrolled(captureAnimations = false): boolean {
  const saved = window as unknown as { __ouroCheckState?: SavedState[]; __ouroCheckAnimations?: Set<Animation> };
  const state = saved.__ouroCheckState?.at(-1);
  if (!state) throw new Error("Ouro check: remember the state before checking its scroll position");
  if (captureAnimations) saved.__ouroCheckAnimations = new Set(document.getAnimations());
  return state.scrolls.some(({ el, left, top }) => el.scrollLeft !== left || el.scrollTop !== top);
}

function statePoint(ref: string): { x: number; y: number } | null {
  const el = document.querySelector<HTMLElement | SVGElement>(`[data-ouro-check-ref~="${ref}"]`);
  if (!el || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return null;
  const targets = (window as unknown as { __ouroCheckTargets?: WeakMap<Element, string> }).__ouroCheckTargets;
  el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
  const box = el.getBoundingClientRect();
  for (const [x, y] of [[0.5, 0.5], [0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]]) {
    const px = box.left + box.width * x!;
    const py = box.top + box.height * y!;
    if (px < 0 || py < 0 || px >= innerWidth || py >= innerHeight) continue;
    const hit = document.elementFromPoint(px, py);
    if (!el.contains(hit)) continue;
    let nested = false;
    for (let node = hit; node && node !== el; node = node.parentElement) {
      if (targets?.has(node)) { nested = true; break; }
    }
    if (!nested) return { x: px, y: py };
  }
  return null;
}

function focusState(ref: string): boolean {
  const el = document.querySelector<HTMLElement | SVGElement>(`[data-ouro-check-ref~="${ref}"]`);
  if (!el || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
  el.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
  document.documentElement.setAttribute("data-ouro-modality", "keyboard");
  el.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
  if (document.activeElement === el) {
    el.removeAttribute("data-ouro-pressed-focus");
    for (let node = el.parentElement; node; node = node.parentElement) node.removeAttribute("data-ouro-pressed-within");
  }
  return document.activeElement === el || (document.activeElement !== null && el.contains(document.activeElement));
}

function restoreState(): void {
  const saved = window as unknown as { __ouroCheckState?: SavedState[]; __ouroCheckFocusRings?: FocusRingBaseline; __ouroCheckLooks?: Map<Element, StateLook>; __ouroCheckAnimations?: Set<Animation>; __ouroCheckSheets?: string };
  const state = saved.__ouroCheckState?.pop();
  if (!state) return;
  if (state.active?.isConnected && state.active !== document.body) state.active.focus({ preventScroll: true });
  else (document.activeElement as HTMLElement | null)?.blur();
  for (const { el, left, top } of state.scrolls) if (el.isConnected) el.scrollTo({ left, top, behavior: "instant" });
  if (state.modality === null) document.documentElement.removeAttribute("data-ouro-modality");
  else document.documentElement.setAttribute("data-ouro-modality", state.modality);
  for (const el of document.querySelectorAll("[data-ouro-pressed-focus], [data-ouro-pressed-within]")) {
    el.removeAttribute("data-ouro-pressed-focus");
    el.removeAttribute("data-ouro-pressed-within");
  }
  for (const { el, focus, within } of state.pressed) {
    if (focus !== null) el.setAttribute("data-ouro-pressed-focus", focus);
    if (within !== null) el.setAttribute("data-ouro-pressed-within", within);
  }
  if (state.focusRings) saved.__ouroCheckFocusRings = state.focusRings;
  else delete saved.__ouroCheckFocusRings;
  if (state.looks) saved.__ouroCheckLooks = state.looks;
  else delete saved.__ouroCheckLooks;
  if (state.animations) saved.__ouroCheckAnimations = state.animations;
  else delete saved.__ouroCheckAnimations;
  if (state.sheets !== undefined) saved.__ouroCheckSheets = state.sheets;
  else delete saved.__ouroCheckSheets;
  if (!saved.__ouroCheckState?.length) delete saved.__ouroCheckState;
}
