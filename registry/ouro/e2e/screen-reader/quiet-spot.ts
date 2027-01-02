import type { Page } from "@playwright/test";

/**
 * A point in the viewport where a click lands on the page background, not on a control or
 * modal surface: a corner, or the middle of an edge. The middle of the body
 * can be a control: in Celebrate's InContext story it is the last chore's label, and a click there
 * ticked it before the spec began. Null when every spot holds something.
 */
export async function quietSpot(page: Page): Promise<{ x: number; y: number } | null> {
  return page.evaluate(quietPoint);
}

/** The in-page hit test, shared with the harness's browser regressions. */
export function quietPoint(): { x: number; y: number } | null {
  const width = innerWidth;
  const height = innerHeight;
  const spots: Array<[number, number]> = [
    [1, 1],
    [width - 2, 1],
    [1, height - 2],
    [width - 2, height - 2],
    [Math.round(width / 2), height - 2],
    [Math.round(width / 2), 1],
  ];
  for (const [x, y] of spots) {
    const hit = document.elementFromPoint(x, y);
    if (!hit) return { x, y };
    // A focus-handoff container can have tabindex="-1" without being a control.
    if (hit.closest('button, a, input, select, textarea, label, summary, [tabindex]:not([tabindex="-1"]), [contenteditable], [data-ouro-control], [role="button"], [role="link"], [role="checkbox"], [role="radio"], [role="switch"], [role="dialog"], [role="alertdialog"], [data-slot*="backdrop"], [data-slot*="overlay"]')) continue;
    let clickable = false;
    for (let element: Element | null = hit; element; element = element.parentElement) {
      if (element instanceof HTMLElement && element.onclick) {
        // React leaves an empty click trap on portal and Storybook roots.
        const trap = (element === document.body || element.id === "storybook-root")
          && /^function[^{]*\{\s*\}$/.test(Function.prototype.toString.call(element.onclick));
        if (!trap) { clickable = true; break; }
      }
    }
    if (!clickable) return { x, y };
  }
  return null;
}
