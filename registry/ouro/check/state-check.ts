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
  revealed: boolean;
}

interface StateDriver {
  targets: () => Promise<StateTarget[]>;
  remember: () => Promise<void>;
  point: (ref: string) => Promise<{ x: number; y: number } | null>;
  hover: (point: { x: number; y: number }) => Promise<void>;
  focus: (ref: string) => Promise<boolean>;
  capture: (target: StateTarget, state: StateKind) => Promise<void>;
  changes: () => Promise<StateChanges>;
  finish: (ref: string) => Promise<void>;
  inspect: (target: StateTarget, state: StateKind, changes: StateChanges, context: readonly string[]) => Promise<void>;
  park: () => Promise<void>;
  restore: () => Promise<void>;
}

async function walkStates(driver: StateDriver): Promise<void> {
  const initial = await driver.targets();
  const visit = async (target: StateTarget, visible: Set<string>, parentHover: StateTarget | null, context: string[]) => {
    for (const state of target.focus ? ["hover", "focus"] as const : ["hover"] as const) {
      await driver.remember();
      try {
        const point = await driver.point(target.ref);
        if (state === "hover" && !point) continue;
        await driver.capture(target, state);
        if (state === "hover") {
          await driver.hover(point!);
        } else if (!await driver.focus(target.ref)) continue;
        await driver.finish(target.ref);
        const changes = await driver.changes();
        await driver.inspect(target, state, changes, context);
        if (changes.revealed) {
          const current = await driver.targets();
          const newlyVisible = current.filter((candidate) => !visible.has(candidate.ref));
          const nextVisible = new Set(current.map((candidate) => candidate.ref));
          for (const candidate of newlyVisible) {
            await visit(candidate, nextVisible, state === "hover" ? target : parentHover, [...context, `${state} of ${target.element}`]);
          }
        }
      } finally {
        await driver.restore();
        if (state === "hover") {
          const point = parentHover && await driver.point(parentHover.ref);
          if (point) await driver.hover(point);
          else await driver.park();
        }
      }
    }
  };
  const visible = new Set(initial.map((target) => target.ref));
  for (const target of initial) {
    await visit(target, visible, null, []);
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
  visible: boolean;
}

function stateChanges(capture: boolean): StateChanges {
  const saved = window as unknown as { __ouroCheckLooks?: Map<Element, StateLook>; __ouroCheckAnimations?: Set<Animation> };
  const looks = new Map<Element, StateLook>();
  const values = (style: CSSStyleDeclaration, names: string[]) => names.map((name) => style.getPropertyValue(name)).join("|");
  const layoutProperties = ["display", "visibility", "opacity", "position", "transform", "overflow-x", "overflow-y", "clip-path", "font", "letter-spacing", "line-height", "white-space", "text-overflow", "-webkit-line-clamp", "box-sizing", "border-top-width", "border-right-width", "border-bottom-width", "border-left-width", "border-top-style", "border-right-style", "border-bottom-style", "border-left-style", "cursor"];
  const paintProperties = ["color", "background-color", "background-image", "border-top-color", "border-right-color", "border-bottom-color", "border-left-color", "text-decoration", "text-shadow", "box-shadow", "filter", "backdrop-filter"];
  const ringProperties = ["outline", "outline-offset", "box-shadow"];
  for (const el of document.body.querySelectorAll("*")) {
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const text = [...el.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.textContent).join("");
    const value = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement ? el.value : "";
    const attributes = [...el.attributes].filter(({ name }) => name !== "data-ouro-check-ref").map(({ name, value }) => `${name}=${value}`).sort().join("|");
    const pseudos = ["::before", "::after"].map((pseudo) => {
      const s = getComputedStyle(el, pseudo);
      if (s.content === "none" || s.content === "normal" || s.display === "none") return "";
      return [s.content, s.position, s.inset, s.width, s.height, values(s, layoutProperties), values(s, paintProperties), values(s, ringProperties)].join("|");
    }).join("/");
    looks.set(el, {
      layout: [rect.x, rect.y, rect.width, rect.height, text, value, attributes, values(style, layoutProperties), pseudos].join("|"),
      paint: values(style, paintProperties),
      ring: values(style, ringProperties),
      visible: rect.width > 1 && rect.height > 1 && !el.closest('[hidden], [inert], [aria-hidden=true]') && el.checkVisibility({ opacityProperty: true, visibilityProperty: true }),
    });
  }
  if (capture) {
    saved.__ouroCheckLooks = looks;
    saved.__ouroCheckAnimations = new Set(document.getAnimations());
    return { layout: false, paint: false, ring: false, revealed: false };
  }
  const before = saved.__ouroCheckLooks;
  const changed: StateChanges = { layout: !before || before.size !== looks.size, paint: false, ring: false, revealed: false };
  for (const [el, now] of looks) {
    const was = before?.get(el);
    if (!was || now.layout !== was.layout) changed.layout = true;
    if (!was || now.paint !== was.paint) changed.paint = true;
    if (!was || now.ring !== was.ring) changed.ring = true;
    if (now.visible && !was?.visible) changed.revealed = true;
  }
  delete saved.__ouroCheckLooks;
  delete saved.__ouroCheckAnimations;
  return changed;
}

function markStateTargets(): StateTarget[] {
  const controls = 'a[href], area[href], button, input:not([type=hidden]), select, textarea, summary, [tabindex], [contenteditable=""], [contenteditable=true], [role=button], [role=link], [role=tab], [role=menuitem], [role=checkbox], [role=switch], [role=radio], [role=option], [role=slider]';
  const counter = window as unknown as { __ouroCheckRef?: number; __ouroCheckTargets?: WeakMap<Element, string> };
  counter.__ouroCheckTargets ??= new WeakMap();
  const targets: StateTarget[] = [];
  // A row's reveal can come from an event listener rather than a CSS :hover selector, so its markup does not identify it.
  for (const el of document.body.querySelectorAll("*")) {
    if (!(el instanceof HTMLElement || el instanceof SVGElement) || el.closest('[hidden], [inert], [aria-hidden=true]') || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const box = el.getBoundingClientRect();
    if (box.width <= 1 || box.height <= 1) continue;
    let ref = counter.__ouroCheckTargets.get(el);
    if (!ref) {
      counter.__ouroCheckRef = (counter.__ouroCheckRef ?? 0) + 1;
      ref = `v${counter.__ouroCheckRef}`;
      counter.__ouroCheckTargets.set(el, ref);
      el.setAttribute("data-ouro-check-ref", `${el.getAttribute("data-ouro-check-ref") ?? ""} ${ref}`.trim());
    }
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
  const saved = window as unknown as { __ouroCheckState?: SavedState[] };
  (saved.__ouroCheckState ??= []).push({
    active: document.activeElement instanceof HTMLElement ? document.activeElement : null,
    modality: document.documentElement.getAttribute("data-ouro-modality"),
    scrolls: scrollers.map((el) => ({ el, left: el.scrollLeft, top: el.scrollTop })),
    pressed,
  });
}

function statePoint(ref: string): { x: number; y: number } | null {
  const el = document.querySelector<HTMLElement | SVGElement>(`[data-ouro-check-ref~="${ref}"]`);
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
  const el = document.querySelector<HTMLElement | SVGElement>(`[data-ouro-check-ref~="${ref}"]`);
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
  const before = (window as unknown as { __ouroCheckAnimations?: Set<Animation> }).__ouroCheckAnimations;
  const el = document.querySelector(`[data-ouro-check-ref~="${ref}"]`);
  const animations = new Set([...(el?.getAnimations({ subtree: true }) ?? []), ...document.getAnimations().filter((animation) => !before?.has(animation))]);
  for (const animation of animations) {
    if (animation.effect?.getTiming().iterations === Infinity || animation.playState === "finished") continue;
    try {
      animation.finish();
    } catch (error) {
      if (!(error instanceof DOMException) || error.name !== "InvalidStateError") throw error;
    }
  }
}

function restoreState(): void {
  const saved = window as unknown as { __ouroCheckState?: SavedState[] };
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
  if (!saved.__ouroCheckState?.length) delete saved.__ouroCheckState;
}
