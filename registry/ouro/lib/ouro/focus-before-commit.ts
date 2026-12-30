"use client";

import { Component, type RefObject } from "react";

/** Props for {@link FocusBeforeCommit}. */
export interface FocusBeforeCommitProps {
  /** Where the focused element is written. */
  into: RefObject<Element | null>;
  /** Gives the element to look in: focus outside it is written as null. Leave it out to read focus anywhere on the page. */
  within?: () => Element;
  /** The values that can disable, hide or remove what has focus, joined or in an array. Passing them keeps React Compiler from reusing an earlier element and skipping the read. */
  changes: unknown;
}

/**
 * Reads what has focus just before React changes the page. Chromium 150 reports none once the
 * focused button is disabled, so a layout effect is too late to ask. Focus and blur events are no
 * substitute: React drops those its own changes raise, an app may stop them, and a window that
 * goes to the background sends a blur while the button keeps its focus.
 *
 * Internal: Ouro UI components use it; apps don't need to.
 *
 * @claim "Chromium 150 reports none once the focused button is disabled" registry/ouro/components/ouro/carousel/carousel.test.tsx verify:testExists(registry/ouro/components/ouro/carousel/carousel.test.tsx::Carousel navigation > hands focus on where the browser drops it as the button is disabled, and not once the person has left)
 * @claim "Focus and blur events are no substitute" registry/ouro/components/ouro/carousel/carousel.test.tsx verify:testExists(registry/ouro/components/ouro/carousel/carousel.test.tsx::Carousel navigation > hands focus on where the browser drops it as the button is disabled, and not once the person has left) verify:testExists(registry/ouro/components/ouro/carousel/carousel.test.tsx::Carousel navigation > leaves focus on the page once a slide's control has lost it, however it was lost)
 *
 * @internal
 */
export class FocusBeforeCommit extends Component<FocusBeforeCommitProps> {
  override getSnapshotBeforeUpdate(): null {
    const { into, within } = this.props;
    const active = document.activeElement;
    into.current = within && !within().contains(active) ? null : active;
    return null;
  }
  // React asks for this beside getSnapshotBeforeUpdate.
  override componentDidUpdate(): void {}
  // Stryker disable next-line BlockStatement: React draws nothing for undefined, as for null.
  override render(): null {
    return null;
  }
}
