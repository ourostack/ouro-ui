import { finding, visible, type ChromeFinding } from "./common.ts";

const surfaces = "[data-ouro=alert], [data-ouro=empty], [data-ouro=update-surface], [data-ouro=toast], [role=alert], [role=status]";

// Blank space above and below the content, beyond the surface's own padding, that makes it a slab: at least this much and half the content's height.
const MIN_BLANK_PX = 24;

/**
 * A status surface whose box is much taller than what it holds: the blank space between its padding and its content
 * is at least 24px and half the content's height. Such a surface is a slab with a line in it, where a box fitted to
 * its content would do.
 */
export function containerFit(): ChromeFinding[] {
  const scale = window.devicePixelRatio || 1;
  const findings: ChromeFinding[] = [];
  for (const surface of document.querySelectorAll(surfaces)) {
    if (!visible(surface) || surface.closest("[data-test-harness]")) continue;
    if (surface.parentElement?.closest(surfaces)) continue;
    const content = [...surface.querySelectorAll("*")].filter((node) => visible(node) && node.children.length === 0 && (node.textContent?.trim() || node.matches("svg, img, button, input")));
    if (content.length === 0) continue;
    const box = surface.getBoundingClientRect();
    const style = getComputedStyle(surface);
    const top = Math.min(...content.map((node) => node.getBoundingClientRect().top));
    const bottom = Math.max(...content.map((node) => node.getBoundingClientRect().bottom));
    const height = bottom - top;
    const padTop = Number.parseFloat(style.paddingTop) || 0;
    const padBottom = Number.parseFloat(style.paddingBottom) || 0;
    const blank = box.height - padTop - padBottom - height;
    if (blank >= MIN_BLANK_PX && blank >= height / 2) {
      findings.push(finding(surface, { boxHeight: Math.round(box.height * scale * 10) / 10, contentHeight: Math.round(height * scale * 10) / 10, blank: Math.round(blank * scale * 10) / 10 }));
    }
  }
  return findings;
}
