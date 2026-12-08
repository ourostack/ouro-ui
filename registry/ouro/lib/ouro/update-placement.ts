export type UpdatePlacementProblem = "modal" | "sheet" | "tall";

/**
 * Says what is wrong with where an update surface or chit sits, or `null` when it sits well: inside a modal or a Sheet,
 * or alone in a container over twice its own height (mostly blank). `ownWindow` skips the height check, because a window
 * is the update's own.
 *
 * @internal
 */
export function updatePlacementProblem(node: Element, ownWindow = false): UpdatePlacementProblem | null {
  if (node.closest('[aria-modal="true"], dialog:modal')) return "modal";
  if (node.closest('[data-ouro="sheet"]')) return "sheet";
  const parent = node.parentElement;
  if (!ownWindow && parent && parent.childElementCount === 1 && parent.getBoundingClientRect().height > 2 * node.getBoundingClientRect().height) return "tall";
  return null;
}

export const updatePlacementMessages: Record<UpdatePlacementProblem, string> = {
  modal: "an update must not block the app inside a modal",
  sheet: "an update must not fill a Sheet",
  tall: "an update is in a container much taller than itself, which leaves it mostly blank",
};
