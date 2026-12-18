import { allowed, finding, isSurface, radius, tokenPx, type ChromeFinding } from "./common.ts";

/** A pane runs the height of the box it sits in; a corner cell or a tile in a grid does not. */
function spansParent(element: Element): boolean {
  const parent = element.parentElement?.getBoundingClientRect();
  return !parent || element.getBoundingClientRect().height >= parent.height / 2;
}

export function paneEdgeMismatch(): ChromeFinding[] {
  const threshold = 1;
  const maxGap = tokenPx("--ouro-size-8") * (window.devicePixelRatio || 1);
  const round = tokenPx("--radius-ouro-sm") * (window.devicePixelRatio || 1);
  const scale = window.devicePixelRatio || 1;
  const candidates = [...document.querySelectorAll("body *")]
    .filter(
      (element) =>
        isSurface(element) &&
        !element.matches('[data-ouro="skeleton"], [data-ouro-part="ring"], th, td, [role="cell"], [role="gridcell"], [role="columnheader"], [role="rowheader"]') &&
        !allowed(element, "near-miss", "pane-edge-mismatch") &&
        spansParent(element) &&
        element.getBoundingClientRect().width * scale >= round * 2 &&
        element.getBoundingClientRect().height * scale >= round * 2,
    );
  const findings: ChromeFinding[] = [];
  for (const parent of new Set(candidates.map((element) => element.parentElement).filter((element): element is HTMLElement => element !== null))) {
    const siblings = candidates.filter((element) => element.parentElement === parent);
    for (let first = 0; first < siblings.length; first++) {
      for (let second = first + 1; second < siblings.length; second++) {
        const a = siblings[first]!;
        const b = siblings[second]!;
        const ar = a.getBoundingClientRect();
        const br = b.getBoundingClientRect();
        const [left, right] = ar.left <= br.left ? [a, b] : [b, a];
        const l = left.getBoundingClientRect();
        const r = right.getBoundingClientRect();
        const deviceGap = Math.max(0, r.left - l.right) * scale;
        if (deviceGap > maxGap || r.left < l.right - threshold / scale || Math.min(l.bottom, r.bottom) <= Math.max(l.top, r.top)) continue;
        const edges = {
          top: Math.abs(l.top - r.top) * scale,
          bottom: Math.abs(l.bottom - r.bottom) * scale,
        };
        const topRadiusDelta = Math.abs(radius(left, "borderTopRightRadius") - radius(right, "borderTopLeftRadius")) * scale;
        const bottomRadiusDelta = Math.abs(radius(left, "borderBottomRightRadius") - radius(right, "borderBottomLeftRadius")) * scale;
        const mismatchedCorners =
          (radius(left, "borderTopRightRadius") === 0 && radius(right, "borderTopLeftRadius") >= round / scale) ||
          (radius(left, "borderBottomRightRadius") === 0 && radius(right, "borderBottomLeftRadius") >= round / scale) ||
          (radius(right, "borderTopLeftRadius") === 0 && radius(left, "borderTopRightRadius") >= round / scale) ||
          (radius(right, "borderBottomLeftRadius") === 0 && radius(left, "borderBottomRightRadius") >= round / scale);
        if (edges.top > threshold || edges.bottom > threshold || mismatchedCorners) {
          findings.push(finding(right, {
            topEdgeDelta: Math.round(edges.top * 10) / 10,
            bottomEdgeDelta: Math.round(edges.bottom * 10) / 10,
            topRadiusDelta: Math.round(topRadiusDelta * 10) / 10,
            bottomRadiusDelta: Math.round(bottomRadiusDelta * 10) / 10,
            gap: Math.round(deviceGap * 10) / 10,
          }, left));
        }
      }
    }
  }
  return findings;
}
