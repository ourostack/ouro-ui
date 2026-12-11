export interface ChromeFinding {
  element: string;
  bounds: { x: number; y: number; width: number; height: number };
  related?: string;
  relatedBounds?: { x: number; y: number; width: number; height: number };
  relatedElements?: Array<{ element: string; bounds: ChromeFinding["bounds"] }>;
  measurements: Record<string, number>;
}

export type ChromeCheck = () => ChromeFinding[];

const tokenNames = ["--ouro-size-0_5", "--ouro-size-2", "--ouro-size-8", "--radius-ouro-sm"];
// A token an app declares only under Tailwind's `@theme inline` is never emitted on :root, so it falls back to its definition.
const tokenFallbacks: Record<string, string> = {
  "--radius-ouro-sm": "calc(var(--radius, 0.625rem) * var(--ouro-radius-scale, 1) * 0.6)",
};
const tokenProbes = new Map<string, HTMLElement>();

export function prepareChromeTokens(): void {
  // A WebKit init script runs before the document has its root element; the first token read adds the probes instead.
  if (!document.documentElement) return;
  for (const token of tokenNames) {
    if (tokenProbes.get(token)?.isConnected) continue;
    const probe = document.createElement("span");
    probe.dataset["ouroFeelInternal"] = token;
    probe.setAttribute("aria-hidden", "true");
    probe.style.cssText = `position:fixed;top:0;left:0;visibility:hidden;pointer-events:none;box-sizing:border-box;margin:0;padding:0;border:0;height:0;overflow:hidden;width:var(${token}${tokenFallbacks[token] ? `, ${tokenFallbacks[token]}` : ""})`;
    document.documentElement.append(probe);
    tokenProbes.set(token, probe);
  }
}

export function visible(element: Element): boolean {
  const style = getComputedStyle(element);
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0 || style.display === "none" || style.visibility === "hidden" || Number(style.opacity) <= 0) return false;
  if (element.closest("[inert]")) return false;
  for (let up = element.parentElement; up; up = up.parentElement) {
    if (Number(getComputedStyle(up).opacity) <= 0) return false;
  }
  return true;
}

export function nodeName(element: Element): string {
  const attributes = ["data-ouro", "data-ouro-part", "data-ouro-control", "data-slot", "role"]
    .map((name) => {
      const value = element.getAttribute(name);
      return value ? `[${name}=${JSON.stringify(value)}]` : "";
    })
    .join("");
  return `${element.tagName.toLowerCase()}${attributes}`;
}

export function box(element: Element): ChromeFinding["bounds"] {
  const rect = element.getBoundingClientRect();
  const scale = window.devicePixelRatio || 1;
  const px = (value: number) => Math.round(value * scale * 10) / 10;
  return { x: px(rect.x), y: px(rect.y), width: px(rect.width), height: px(rect.height) };
}

export function finding(element: Element, measurements: Record<string, number>, related?: Element): ChromeFinding {
  return {
    element: nodeName(element),
    bounds: box(element),
    ...(related ? { related: nodeName(related), relatedBounds: box(related) } : {}),
    measurements,
  };
}

export function tokenPx(token: string): number {
  prepareChromeTokens();
  return tokenProbes.get(token)?.getBoundingClientRect().width ?? 0;
}

export function radius(element: Element, corner: keyof Pick<CSSStyleDeclaration, "borderTopLeftRadius" | "borderTopRightRadius" | "borderBottomRightRadius" | "borderBottomLeftRadius">): number {
  const value = getComputedStyle(element)[corner].trim();
  const rect = element.getBoundingClientRect();
  if (value.includes("%")) return (parseFloat(value) / 100) * Math.min(rect.width, rect.height);
  return Math.min(parseFloat(value) || 0, rect.width / 2, rect.height / 2);
}

/** A reason on the element or a box around it allows a rule, as in Ouro check: the rule's name (or `all`) in `data-ouro-allow` and a non-blank `data-ouro-allow-why`. */
export function allowed(element: Element, ...rules: string[]): boolean {
  for (let node: Element | null = element; node; node = node.parentElement) {
    const names = node.getAttribute("data-ouro-allow")?.split(/\s+/) ?? [];
    if (node.getAttribute("data-ouro-allow-why")?.trim() && names.some((name) => name === "all" || rules.includes(name))) return true;
  }
  return false;
}

export function isSurface(element: Element): boolean {
  if (!visible(element) || element.matches('button, a[href], input, textarea, select, svg, img, [data-ouro="avatar"], [data-ouro-avatar-surface]')) return false;
  const style = getComputedStyle(element);
  const round = Math.max(
    radius(element, "borderTopLeftRadius"),
    radius(element, "borderTopRightRadius"),
    radius(element, "borderBottomRightRadius"),
    radius(element, "borderBottomLeftRadius"),
  );
  const frame = (["borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth"] as const).some((side) => parseFloat(style[side]) > 0);
  const shadow = hasElevationShadow(element);
  const fill = style.backgroundColor !== "rgba(0, 0, 0, 0)" && style.backgroundColor !== "transparent";
  return round >= tokenPx("--radius-ouro-sm") && (frame || shadow || fill);
}

export function isFramedSurface(element: Element): boolean {
  if (!isSurface(element)) return false;
  const style = getComputedStyle(element);
  return (
    (["borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth"] as const).some((side) => parseFloat(style[side]) > 0) ||
    hasElevationShadow(element)
  );
}

export function hasElevationShadow(element: Element): boolean {
  const shadow = getComputedStyle(element).boxShadow;
  if (shadow === "none") return false;
  return [...shadow.matchAll(/(-?\d+(?:\.\d+)?)px\s+(-?\d+(?:\.\d+)?)px\s+(-?\d+(?:\.\d+)?)px(?:\s+(-?\d+(?:\.\d+)?)px)?/g)].some(
    ([, x, y, blur]) => Number(x) !== 0 || Number(y) !== 0 || Number(blur) !== 0,
  );
}

export function visibleText(element: Element): boolean {
  return Boolean(element.textContent?.trim()) || element.querySelector("img, svg, canvas, video, input, button, [role=button]") !== null;
}

export function gap(a: DOMRect, b: DOMRect): number {
  const dx = Math.max(0, a.left - b.right, b.left - a.right);
  const dy = Math.max(0, a.top - b.bottom, b.top - a.bottom);
  return Math.hypot(dx, dy);
}
