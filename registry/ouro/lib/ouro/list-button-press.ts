import type { FocusEvent, KeyboardEvent, PointerEvent } from "react";
import { holdPageAtPress } from "@/registry/ouro/lib/ouro/page-scroll-hold";

export { listButtonPress };

// The button a Space went down on, until it is released or focus leaves.
let spaceDownOn: EventTarget | null = null;

/**
 * Event props for a button that opens a list or menu: {@link holdPageAtPress}'s `listButton`, and a guard that opens it only for a
 * key pressed on the button itself. An item is chosen as its key goes down, which closes the popup and gives the button focus, so
 * the rest of that press (its repeats and its release) reaches the button and would open the popup again.
 *
 * Internal: Ouro UI components use it; apps don't need to.
 *
 * @example
 * <BaseMenu.Trigger render={trigger} {...listButtonPress} />
 */
const listButtonPress = {
  onPointerDown: (event: PointerEvent<HTMLElement>) => holdPageAtPress.listButton.onPointerDown(event),
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
    // Enter clicks at every repeat, and a repeated Space readies a native button to click on release.
    if (event.repeat && (event.key === "Enter" || event.key === " ")) {
      event.preventDefault();
      return;
    }
    holdPageAtPress.listButton.onKeyDown(event);
    if (event.key === " ") spaceDownOn = event.defaultPrevented ? null : event.currentTarget;
  },
  onKeyUp: (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== " ") return;
    // Base UI clicks a button that isn't a native one at any Space release, wherever the press began.
    if (spaceDownOn !== event.currentTarget) event.preventDefault();
    // Not left to onBlur: focus moves into the popup a moment later, and not at all when the popup closes first.
    spaceDownOn = null;
  },
  onBlur: (_event: FocusEvent<HTMLElement>) => {
    spaceDownOn = null;
  },
};
