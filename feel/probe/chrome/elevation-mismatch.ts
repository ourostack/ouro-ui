import { finding, gap, hasElevationShadow, isSurface, tokenPx, type ChromeFinding } from "./common.ts";

export function elevationMismatch(): ChromeFinding[] {
  const scale = window.devicePixelRatio || 1;
  const maxGap = tokenPx("--ouro-size-8") * scale;
  const candidates = [...document.querySelectorAll("body *")]
    .filter((element) => isSurface(element) && !element.matches('[role="group"], [role="radiogroup"]'));
  const findings: ChromeFinding[] = [];
  for (const outer of candidates) {
    if (!hasElevationShadow(outer)) continue;
    for (const child of [...outer.children]) {
      if (candidates.includes(child) && hasElevationShadow(child)) findings.push(finding(child, { nestedElevation: 1 }, outer));
    }
  }
  const parents = new Set(candidates.map((element) => element.parentElement).filter((element): element is HTMLElement => element !== null));
  for (const parent of parents) {
    const siblings = candidates.filter((element) => element.parentElement === parent);
    for (let first = 0; first < siblings.length; first++) {
      for (let second = first + 1; second < siblings.length; second++) {
        const a = siblings[first]!;
        const b = siblings[second]!;
        if (/^(absolute|fixed)$/.test(getComputedStyle(a).position) || /^(absolute|fixed)$/.test(getComputedStyle(b).position)) continue;
        const aBox = a.getBoundingClientRect();
        const bBox = b.getBoundingClientRect();
        const distance = gap(aBox, bBox) * scale;
        if (distance <= maxGap && hasElevationShadow(a) !== hasElevationShadow(b)) {
          findings.push(finding(b, { elevationDelta: 1 }, a));
        }
      }
    }
  }
  return findings;
}
