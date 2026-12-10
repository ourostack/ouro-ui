export interface ChromeFinding {
  element: string;
  bounds: { x: number; y: number; width: number; height: number };
  related?: string;
  relatedBounds?: { x: number; y: number; width: number; height: number };
  measurements: Record<string, number>;
}

export type ChromeCheck = () => ChromeFinding[];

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
  const attributes = ["id", "data-ouro", "data-ouro-part", "data-ouro-control", "data-slot", "role"]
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
  const probe = document.createElement("i");
  probe.style.cssText = `position:fixed;visibility:hidden;pointer-events:none;width:var(${token});height:0`;
  document.body.append(probe);
  const value = probe.getBoundingClientRect().width;
  probe.remove();
  return value;
}

export function radius(element: Element, corner: keyof Pick<CSSStyleDeclaration, "borderTopLeftRadius" | "borderTopRightRadius" | "borderBottomRightRadius" | "borderBottomLeftRadius">): number {
  const value = getComputedStyle(element)[corner].trim();
  const rect = element.getBoundingClientRect();
  if (value.includes("%")) return (parseFloat(value) / 100) * Math.min(rect.width, rect.height);
  return Math.min(parseFloat(value) || 0, rect.width / 2, rect.height / 2);
}

const borderWidths = ["borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth"] as const;

export function framed(style: CSSStyleDeclaration): boolean {
  return borderWidths.some((side) => parseFloat(style[side]) > 0);
}

export function filled(style: CSSStyleDeclaration): boolean {
  return style.backgroundColor !== "rgba(0, 0, 0, 0)" && style.backgroundColor !== "transparent";
}

/** A box shadow that draws something: not none, and not a zero-size, zero-alpha one. */
export function elevated(style: CSSStyleDeclaration): boolean {
  return style.boxShadow !== "none" && !/^0px 0px 0px 0px rgba\([^)]*, 0\)$/.test(style.boxShadow);
}

export function isSurface(element: Element): boolean {
  if (!visible(element) || element.matches("button, a[href], input, textarea, select, svg, img, [data-ouro-avatar-surface]")) return false;
  const style = getComputedStyle(element);
  const round = Math.max(
    radius(element, "borderTopLeftRadius"),
    radius(element, "borderTopRightRadius"),
    radius(element, "borderBottomRightRadius"),
    radius(element, "borderBottomLeftRadius"),
  );
  return round >= tokenPx("--radius-ouro-sm") && (framed(style) || elevated(style) || filled(style));
}

export function visibleText(element: Element): boolean {
  return Boolean(element.textContent?.trim()) || element.querySelector("img, svg, canvas, video, input, button, [role=button]") !== null;
}

export function gap(a: DOMRect, b: DOMRect): number {
  const dx = Math.max(0, a.left - b.right, b.left - a.right);
  const dy = Math.max(0, a.top - b.bottom, b.top - a.bottom);
  return Math.hypot(dx, dy);
}
