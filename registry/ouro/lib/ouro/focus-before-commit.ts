"use client";

import { Component, type RefObject } from "react";

/** Props for {@link FocusBeforeCommit}. */
export interface FocusBeforeCommitProps {
  /** Where the focused element is written. */
  into: RefObject<Element | null>;
  /** The values that can disable or hide what has focus, joined. Passing them keeps React Compiler from reusing an earlier element and skipping the read. */
  changes: string;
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
    this.props.into.current = document.activeElement;
    return null;
  }
  // React asks for this beside getSnapshotBeforeUpdate.
  override componentDidUpdate(): void {}
  // Stryker disable next-line BlockStatement: React draws nothing for undefined, as for null.
  override render(): null {
    return null;
  }
}
