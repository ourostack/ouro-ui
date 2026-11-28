export { finishState, focusState, markStateTargets, rememberState, restoreState, stateChanges, statePoint, walkStates };
export type { StateChanges, StateDriver, StateKind, StateTarget };

// These functions run in the page after it has loaded. They share no module state because Playwright serializes each
// one separately; the saved focus and scroll positions stay on the page until the current state has been judged.

interface StateTarget {
  ref: string;
  element: string;
  focus: boolean;
}

type StateKind = "hover" | "focus";

interface StateChanges {
  layout: boolean;
  paint: boolean;
  ring: boolean;
}

interface StateDriver {
  targets: () => Promise<StateTarget[]>;
  remember: () => Promise<void>;
  point: (ref: string) => Promise<{ x: number; y: number } | null>;
  hover: (point: { x: number; y: number }) => Promise<void>;
  focus: (ref: string) => Promise<boolean>;
  capture: () => Promise<void>;
  changes: () => Promise<StateChanges>;
  finish: (ref: string) => Promise<void>;
  inspect: (target: StateTarget, state: StateKind, changes: StateChanges) => Promise<void>;
  park: () => Promise<void>;
  restore: () => Promise<void>;
}

async function walkStates(driver: StateDriver): Promise<void> {
  for (const target of await driver.targets()) {
    for (const state of target.focus ? ["hover", "focus"] as const : ["hover"] as const) {
      await driver.remember();
      try {
        const point = await driver.point(target.ref);
        if (state === "hover" && !point) continue;
        await driver.capture();
        if (state === "hover") {
          await driver.hover(point!);
        } else if (!await driver.focus(target.ref)) continue;
        await driver.finish(target.ref);
        await driver.inspect(target, state, await driver.changes());
      } finally {
        await driver.park();
        await driver.restore();
      }
    }
  }
}

interface SavedState {
  active: HTMLElement | null;
  modality: string | null;
  scrolls: { el: Element; left: number; top: number }[];
  pressed: { el: Element; focus: string | null; within: string | null }[];
}

interface StateLook {
  layout: string;
  paint: string;
  ring: string;
}

function stateChanges(capture: boolean): StateChanges {
  const saved = window as unknown as { __ouroCheckLooks?: Map<Element, StateLook> };
  const looks = new Map<Element, StateLook>();
  const values = (style: CSSStyleDeclaration, names: string[]) => names.map((name) => style.getPropertyValue(name)).join("|");
  const layoutProperties = ["display", "visibility", "opacity", "position", "transform", "overflow-x", "overflow-y", "clip-path", "font", "letter-spacing", "line-height", "white-space", "text-overflow", "-webkit-line-clamp"];
  const paintProperties = ["color", "background-color", "background-image", "border-top-color", "border-right-color", "border-bottom-color", "border-left-color", "text-decoration"];
  const ringProperties = ["outline", "outline-offset", "box-shadow"];
  for (const el of document.body.querySelectorAll("*")) {
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const text = [...el.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.textContent).join("");
    const pseudos = ["::before", "::after"].map((pseudo) => {
      const s = getComputedStyle(el, pseudo);
      if (s.content === "none" || s.content === "normal" || s.display === "none") return "";
      return [s.content, s.position, s.inset, s.width, s.height, values(s, layoutProperties), values(s, paintProperties), values(s, ringProperties)].join("|");
    }).join("/");
    looks.set(el, {
      layout: [rect.x, rect.y, rect.width, rect.height, text, values(style, layoutProperties), pseudos].join("|"),
      paint: values(style, paintProperties),
      ring: values(style, ringProperties),
    });
  }
  if (capture) {
    saved.__ouroCheckLooks = looks;
    return { layout: false, paint: false, ring: false };
  }
  const before = saved.__ouroCheckLooks;
  const changed: StateChanges = { layout: !before || before.size !== looks.size, paint: false, ring: false };
  for (const [el, now] of looks) {
    const was = before?.get(el);
    if (!was || now.layout !== was.layout) changed.layout = true;
    if (!was || now.paint !== was.paint) changed.paint = true;
    if (!was || now.ring !== was.ring) changed.ring = true;
  }
  delete saved.__ouroCheckLooks;
  return changed;
}

function markStateTargets(): StateTarget[] {
  const controls = 'a[href], area[href], button, input:not([type=hidden]), select, textarea, summary, [tabindex], [contenteditable=""], [contenteditable=true], [role=button], [role=link], [role=tab], [role=menuitem], [role=checkbox], [role=switch], [role=radio], [role=option], [role=slider]';
  const rows = 'li, tr, [role=row], [role=listitem], [data-ouro=message], [data-ouro=item], [data-ouro=card], [data-linked], [onmouseenter], [onmouseover]';
  const candidates = new Set<Element>(document.body.querySelectorAll(`${controls}, ${rows}`));
  const selectors = new Set<string>();
  let inaccessible = false;
  const addSelector = (selector: string) => {
    if (CSS.supports(`selector(${selector})`)) selectors.add(selector);
    else inaccessible = true;
  };
  const readRules = (rules: CSSRuleList, parent = "") => {
    for (const rule of rules) {
      const source = "selectorText" in rule ? String(rule.selectorText) : "";
      const selector = source ? (source.includes("&") ? source.replaceAll("&", parent || "*") : parent ? `${parent} ${source}` : source) : parent;
      if (source && /(?<!\\):hover\b/.test(selector)) {
        for (const part of selector.split(/,(?![^()]*\))/)) {
          for (const match of part.matchAll(/:where\(([^()]*)\):hover\b/g)) addSelector(match[1]!);
          const hover = /(?<!\\):hover\b/.exec(part);
          if (!hover) continue;
          let prefix = part.slice(0, hover.index).trim();
          while (/:(?:is|where|has|not)\([^()]*$/.test(prefix)) prefix = prefix.replace(/:(?:is|where|has|not)\([^()]*$/, "");
          prefix = prefix.replace(/[\s>+~]+$/, "").trim();
          if (prefix) addSelector(prefix);
        }
      }
      if ("cssRules" in rule) readRules(rule.cssRules as CSSRuleList, selector);
      if ("styleSheet" in rule && rule.styleSheet instanceof CSSStyleSheet) readRules(rule.styleSheet.cssRules, selector);
    }
  };
  for (const sheet of document.styleSheets) {
    try {
      readRules(sheet.cssRules);
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== "SecurityError") throw error;
      inaccessible = true;
    }
  }
  const allSelectors = [...selectors];
  for (let i = 0; i < allSelectors.length; i += 100) {
    for (const el of document.querySelectorAll(allSelectors.slice(i, i + 100).join(","))) {
      if (el !== document.body && el !== document.documentElement && (el.matches(controls) || el.children.length > 0)) candidates.add(el);
    }
  }
  // When CSSOM cannot expose a stylesheet or selector, include every possible container rather than silently miss a row.
  if (inaccessible) for (const el of document.body.querySelectorAll("*")) if (el.children.length) candidates.add(el);
  const counter = window as unknown as { __ouroCheckRef?: number };
  const targets: StateTarget[] = [];
  for (const el of candidates) {
    if (!(el instanceof HTMLElement) || el.closest('[hidden], [inert], [aria-hidden=true]') || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const box = el.getBoundingClientRect();
    if (box.width <= 1 || box.height <= 1) continue;
    counter.__ouroCheckRef = (counter.__ouroCheckRef ?? 0) + 1;
    const ref = `v${counter.__ouroCheckRef}`;
    el.setAttribute("data-ouro-check-ref", `${el.getAttribute("data-ouro-check-ref") ?? ""} ${ref}`.trim());
    const words = (el.getAttribute("aria-label") || el.textContent || "").trim().replace(/\s+/g, " ");
    const element = `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${el.classList.length ? `.${[...el.classList].slice(0, 3).join(".")}` : ""}${words ? ` "${words.slice(0, 60)}${words.length > 60 ? "…" : ""}"` : ""}`;
    targets.push({ ref, element, focus: el.matches(controls) && !(el as HTMLButtonElement).disabled && !el.closest("fieldset[disabled]") });
  }
  return targets;
}

function rememberState(): void {
  const scrollers = [document.scrollingElement!, ...document.body.querySelectorAll("*")].filter((el) => {
    if (el === document.scrollingElement) return true;
    const style = getComputedStyle(el);
    return (style.overflowX !== "visible" && el.scrollWidth > el.clientWidth) || (style.overflowY !== "visible" && el.scrollHeight > el.clientHeight);
  });
  const pressed = [...document.querySelectorAll("[data-ouro-pressed-focus], [data-ouro-pressed-within]")].map((el) => ({
    el,
    focus: el.getAttribute("data-ouro-pressed-focus"),
    within: el.getAttribute("data-ouro-pressed-within"),
  }));
  (window as unknown as { __ouroCheckState?: SavedState }).__ouroCheckState = {
    active: document.activeElement instanceof HTMLElement ? document.activeElement : null,
    modality: document.documentElement.getAttribute("data-ouro-modality"),
    scrolls: scrollers.map((el) => ({ el, left: el.scrollLeft, top: el.scrollTop })),
    pressed,
  };
}

function statePoint(ref: string): { x: number; y: number } | null {
  const el = document.querySelector<HTMLElement>(`[data-ouro-check-ref~="${ref}"]`);
  if (!el || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return null;
  el.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
  const box = el.getBoundingClientRect();
  for (const [x, y] of [[0.5, 0.5], [0.1, 0.1], [0.9, 0.1], [0.1, 0.9], [0.9, 0.9]]) {
    const px = box.left + box.width * x!;
    const py = box.top + box.height * y!;
    if (px < 0 || py < 0 || px >= innerWidth || py >= innerHeight) continue;
    if (el.contains(document.elementFromPoint(px, py))) return { x: px, y: py };
  }
  return null;
}

function focusState(ref: string): boolean {
  const el = document.querySelector<HTMLElement>(`[data-ouro-check-ref~="${ref}"]`);
  if (!el || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return false;
  el.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
  document.documentElement.setAttribute("data-ouro-modality", "keyboard");
  el.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
  if (document.activeElement === el) {
    el.removeAttribute("data-ouro-pressed-focus");
    for (let node = el.parentElement; node; node = node.parentElement) node.removeAttribute("data-ouro-pressed-within");
  }
  return document.activeElement === el || (document.activeElement !== null && el.contains(document.activeElement));
}

function finishState(ref: string): void {
  const el = document.querySelector(`[data-ouro-check-ref~="${ref}"]`);
  if (!el) return;
  for (const animation of el.getAnimations({ subtree: true })) {
    if (animation.effect?.getTiming().iterations === Infinity || animation.playState === "finished") continue;
    try {
      animation.finish();
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== "InvalidStateError") throw error;
    }
  }
}

function restoreState(): void {
  const state = (window as unknown as { __ouroCheckState?: SavedState }).__ouroCheckState;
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
  delete (window as unknown as { __ouroCheckState?: SavedState }).__ouroCheckState;
}
