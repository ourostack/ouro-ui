import { allowed, finding, visible, type ChromeFinding } from "./common.ts";

const presenceMarks = [
  "[data-ouro-avatar-presence]",
  "[data-ouro-presence-shape]",
  "[data-agent-presence]",
  "[data-status-badge]",
  '[data-ouro="status"]',
  '[data-ouro="badge"][data-tone]',
].join(", ");

/** The share of an avatar's area a backing must cover to be heavy. */
const HEAVY_BACKING = 0.5;

function filled(style: CSSStyleDeclaration): boolean {
  const colour = style.backgroundColor;
  return colour !== "transparent" && !/^rgba\(.*,\s*0\)$/.test(colour) || style.backgroundImage !== "none";
}

/** The picture or glyph the avatar shows. */
function mark(avatar: Element): Element | null {
  for (const candidate of avatar.querySelectorAll("svg, img")) if (visible(candidate)) return candidate;
  return null;
}

/** A filled box inside the avatar, around its mark, covering at least half of it: a second squircle under the mark. */
function backing(avatar: Element): Element | null {
  const glyph = mark(avatar);
  if (!glyph) return null;
  const outer = avatar.getBoundingClientRect();
  for (let node = glyph.parentElement; node && node !== avatar; node = node.parentElement) {
    if (node.hasAttribute("data-ouro-avatar-surface") || !filled(getComputedStyle(node))) continue;
    const inner = node.getBoundingClientRect();
    if (inner.width * inner.height >= outer.width * outer.height * HEAVY_BACKING) return node;
  }
  return null;
}

/** Marks inside a heavy backing squircle that sibling marks in the same row do not have. */
function heavyBackings(): ChromeFinding[] {
  const findings: ChromeFinding[] = [];
  const avatars = [...document.querySelectorAll('[data-ouro="avatar"]')].filter((avatar) => visible(avatar) && !allowed(avatar, "agent-presence") && avatar.getAttribute("data-shape") !== "group" && mark(avatar));
  for (const parent of new Set(avatars.map((avatar) => avatar.parentElement))) {
    const row = avatars.filter((avatar) => avatar.parentElement === parent).map((avatar) => [avatar, backing(avatar)] as const);
    if (row.length < 2 || row.every(([, back]) => back) || row.every(([, back]) => !back)) continue;
    for (const [avatar, back] of row) {
      if (!back) continue;
      const outer = avatar.getBoundingClientRect();
      const inner = back.getBoundingClientRect();
      findings.push(finding(avatar, { heavyBacking: 1, backingShare: (inner.width * inner.height) / (outer.width * outer.height), siblingsWithout: row.filter(([, other]) => !other).length }, back));
    }
  }
  return findings;
}

export function agentPresence(): ChromeFinding[] {
  const findings: ChromeFinding[] = [...heavyBackings()];
  for (const agent of document.querySelectorAll('[data-ouro="avatar"][data-shape="agent"], [data-ouro="avatar"][data-agent], [data-ouro-agent-identity]')) {
    const indicators = [...agent.querySelectorAll(presenceMarks)];
    if (indicators.length === 0 && agent.matches("[data-presence]:not([data-presence=''])")) indicators.push(agent);
    for (const indicator of indicators) findings.push(finding(agent, { presenceIndicator: 1 }, indicator));
  }
  return findings;
}
