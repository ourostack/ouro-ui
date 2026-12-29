import type { KeyboardEvent } from "react";

export { ignoreHeldEnter };

/**
 * Keeps an Enter that is still held down from clicking a button, and says whether it did. Enter clicks a button as it goes down and
 * again at each repeat, so when a press inside a popup closes it and focus goes back to the button that opened it, the rest of that
 * press would open it again. Space clicks on its release, so holding it never does.
 *
 * Internal: Ouro UI components use it; apps don't need to.
 *
 * @example
 * <button type="button" aria-haspopup="dialog" onKeyDown={ignoreHeldEnter} onClick={open} />
 */
function ignoreHeldEnter(event: KeyboardEvent<HTMLElement>): boolean {
  if (!event.repeat || event.key !== "Enter") return false;
  event.preventDefault();
  return true;
}
