import { finding, tokenPx, visible, type ChromeFinding } from "./common.ts";

const badges = "[data-ouro-avatar-presence], [data-ouro-badge], [data-ouro=badge][data-ouro-anchored]";

function anchorOf(badge: Element): Element | null {
  return badge.closest("[data-ouro=avatar], [data-ouro-avatar], [role=tab]");
}

export function badgeInconsistent(): ChromeFinding[] {
  const scale = window.devicePixelRatio || 1;
  const tolerance = tokenPx("--ouro-size-0_5") * scale;
  const groups = new Map<string, Array<{ badge: Element; anchor: Element }>>();
  const parents = new Map<Element, number>();
  for (const badge of document.querySelectorAll(badges)) {
    const anchor = anchorOf(badge);
    if (!anchor || !anchor.parentElement || !visible(badge)) continue;
    // Badges scale by size step, so only anchors of the same size are compared.
    if (!parents.has(anchor.parentElement)) parents.set(anchor.parentElement, parents.size);
    const key = `${parents.get(anchor.parentElement)}:${Math.round(anchor.getBoundingClientRect().width)}`;
    const list = groups.get(key) ?? [];
    list.push({ badge, anchor });
    groups.set(key, list);
  }
  const findings: ChromeFinding[] = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const measured = list.map(({ badge, anchor }) => {
      const b = badge.getBoundingClientRect();
      const a = anchor.getBoundingClientRect();
      return { badge, anchor, right: (a.right - b.right) / a.width, bottom: (a.bottom - b.bottom) / a.height, size: b.width / a.width };
    });
    const [first, ...rest] = measured;
    for (const item of rest) {
      const w = item.anchor.getBoundingClientRect().width * scale;
      const dx = Math.abs(item.right - first!.right) * w;
      const dy = Math.abs(item.bottom - first!.bottom) * w;
      const dsize = Math.abs(item.size - first!.size) * w;
      if (dx > tolerance || dy > tolerance || dsize > tolerance) {
        findings.push(finding(item.badge, { offsetRightDelta: Math.round(dx * 10) / 10, offsetBottomDelta: Math.round(dy * 10) / 10, sizeDelta: Math.round(dsize * 10) / 10 }, first!.badge));
      }
    }
  }
  return findings;
}
