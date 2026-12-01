import type { FloatingSide } from "@/registry/ouro/lib/ouro/floating";

/** @internal */
export function tooltipOffset(trigger: Element | null, side: FloatingSide): number {
  if (!trigger) return 6;
  const marked = trigger.closest("[data-ouro-tooltip-boundary]");
  if (!marked) return 6;
  const boundary = marked.getAttribute("data-ouro-tooltip-boundary") === "overlay"
    ? marked.closest('[data-ouro="popover"], [data-ouro="sheet"]') ?? marked
    : marked;
  const box = trigger.getBoundingClientRect();
  const outer = boundary.getBoundingClientRect();
  // Ouro passes only physical sides to the positioner; its collision flips stay physical too.
  const inset = side === "top" ? box.top - outer.top : side === "bottom" ? outer.bottom - box.bottom
    : side === "left" ? box.left - outer.left : outer.right - box.right;
  return 6 + Math.max(0, inset);
}
