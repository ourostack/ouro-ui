// Ouro Feel's resting-layer check (MC-16 in ouro-ui-core's standard/hx/motion-craft.md): once nothing moves, no element keeps a
// compositing layer it asked for. `will-change`, a `backface-visibility: hidden` hack and a 3D transform that moves nothing
// (`translateZ(0)`, Tailwind's `transform-gpu`) each hold the element on a layer of its own for as long as it is on screen,
// which costs memory and blurs text on every frame, not only while it moves. Ask for the layer while the element moves (a
// `data-dragging` or `data-starting-style` variant), and drop it when it settles. It takes no engine's help, so it runs the same
// in Chromium and WebKit; test/feel-layers.test.tsx runs it over every story, closed and with each overlay open.

/** One element that holds a layer at rest, and why. */
export interface RestingLayer {
  /** The element's component and part markers and the start of its tag. */
  element: string;
  /** What asks for the layer: `will-change: transform`, `backface-visibility: hidden` or `transform: translateZ(0)`. */
  reason: string;
}

/** A transform function that only a 3D context needs: with no 3D around it, it is there to force a layer. */
const threeD = /\b(translateZ|translate3d|scale3d|scaleZ|rotate3d|rotateX|rotateY|matrix3d|perspective)\s*\(/;

/** A `translate` or `scale` with a third value, which is 3D in the same way. */
const threeValues = /^\s*\S+\s+\S+\s+\S+\s*$/;

/** The 3D transform a style declares, as `property: value`, or null. */
function declared3d(style: CSSStyleDeclaration): string | null {
  for (const property of ["transform", "translate", "scale", "rotate"] as const) {
    const value = style.getPropertyValue(property);
    if (value === "") continue;
    if (threeD.test(value) || ((property === "translate" || property === "scale") && threeValues.test(value) && !value.includes("var("))) return `${property}: ${value.trim()}`;
  }
  return null;
}

/** Whether a grouping rule's condition holds in this page, so its rules apply. A container query is read as holding. */
function applies(rule: CSSRule): boolean {
  // An entrance's first frame (`@starting-style`) is motion, not rest.
  if (rule.constructor.name === "CSSStartingStyleRule") return false;
  if (typeof CSSMediaRule !== "undefined" && rule instanceof CSSMediaRule) return matchMedia(rule.media.mediaText).matches;
  if (typeof CSSSupportsRule !== "undefined" && rule instanceof CSSSupportsRule) return CSS.supports(rule.conditionText);
  return true;
}

/** Every style rule in the page that declares a 3D transform: its selector, nesting resolved, and the declaration. */
function rules3d(): { selector: string; declaration: string }[] {
  const found: { selector: string; declaration: string }[] = [];
  const walk = (list: CSSRuleList, parent: string | null) => {
    for (const rule of list) {
      if (rule instanceof CSSStyleRule) {
        const selector = parent === null ? rule.selectorText : rule.selectorText.includes("&") ? rule.selectorText.replaceAll("&", `:is(${parent})`) : `:is(${parent}) ${rule.selectorText}`;
        const declaration = declared3d(rule.style);
        if (declaration !== null) found.push({ selector, declaration });
        if (rule.cssRules) walk(rule.cssRules, selector);
      } else if ("cssRules" in rule && applies(rule)) {
        walk((rule as CSSGroupingRule).cssRules, parent);
      }
    }
  };
  for (const sheet of document.styleSheets) {
    let list: CSSRuleList;
    try {
      list = sheet.cssRules;
    } catch {
      continue;
    }
    walk(list, null);
  }
  return found;
}

function matches(element: Element, selector: string): boolean {
  try {
    return element.matches(selector);
  } catch {
    // A selector with a pseudo-element (`::before`) names no element.
    return false;
  }
}

function describe(element: Element): string {
  const marked = element.closest("[data-ouro]");
  const name = marked ? `${marked.getAttribute("data-ouro")}${element.getAttribute("data-ouro-part") ? `/${element.getAttribute("data-ouro-part")}` : ""}` : "unmarked";
  return `${name} ${element.outerHTML.slice(0, 120)}`;
}

/** Whether a box takes no space, so it is drawn nowhere and holds no layer. */
function drawn(element: Element): boolean {
  return element.getClientRects().length > 0 && element.checkVisibility({ visibilityProperty: true });
}

/**
 * Every element in `scope` that holds a compositing layer it asked for, read once the page has settled. An element that is
 * moving right now (a running animation or transition on it, or a spring Ouro marks with `data-ouro-settling`) is left out, since
 * a layer while it moves is the point; call this when nothing runs.
 */
export function restingLayers(scope: ParentNode = document.body): RestingLayer[] {
  const moving = new Set(
    document
      .getAnimations()
      .filter((animation) => animation.playState === "running" || animation.pending)
      .map((animation) => (animation.effect as KeyframeEffect | null)?.target)
      .filter((target): target is Element => target instanceof Element),
  );
  const elements = [...(scope instanceof Element ? [scope] : []), ...scope.querySelectorAll("*")].filter(
    (element) => drawn(element) && !moving.has(element) && element.closest("[data-ouro-settling]") === null,
  );
  const sheets = rules3d();
  const found: RestingLayer[] = [];
  for (const element of elements) {
    const style = getComputedStyle(element);
    const reasons: string[] = [];
    if (style.willChange !== "auto" && style.willChange !== "") reasons.push(`will-change: ${style.willChange}`);
    if (style.backfaceVisibility === "hidden" && style.transformStyle !== "preserve-3d" && element.parentElement && getComputedStyle(element.parentElement).transformStyle !== "preserve-3d") {
      reasons.push("backface-visibility: hidden");
    }
    const applied = style.transform !== "none" || style.translate !== "none" || style.scale !== "none" || style.rotate !== "none";
    if (applied) {
      const inline = element instanceof HTMLElement || element instanceof SVGElement ? declared3d(element.style) : null;
      const rule = inline ?? sheets.find((candidate) => matches(element, candidate.selector))?.declaration ?? null;
      if (rule !== null) reasons.push(rule);
    }
    if (reasons.length > 0) found.push({ element: describe(element), reason: reasons.join("; ") });
  }
  return found;
}
