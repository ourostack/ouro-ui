"use client";

import { useCallback, useLayoutEffect, useRef, type RefCallback } from "react";

type InitialFocus = boolean | ((...args: never[]) => unknown) | { current: HTMLElement | null } | undefined;
type FinalFocus = boolean | ((...args: never[]) => unknown) | { current: HTMLElement | null } | undefined;

// What a focus prop points at: a function's answer, a ref's element, or the prop itself.
const pick = (choice: FinalFocus, ...args: never[]) => (typeof choice === "function" ? (choice as (...args: never[]) => unknown)(...args) : choice && typeof choice === "object" ? choice.current : choice);

/**
 * Hands an overlay's focus back the moment it starts to leave. Once a person closes an overlay it is gone to
 * them, so while its exit transition runs the popup turns `inert` and focus goes to where `finalFocus` says
 * (or to what had focus when it opened), instead of staying in a fading layer that Tab and screen readers can
 * still reach.
 *
 * @internal Shared by Dialog, Sheet and Lightbox; apps don't need it. Pass the popup's `finalFocus`, put the
 * returned `ref` on the popup and give it the returned `finalFocus`: a `finalFocus` function is asked once per close,
 * so one that answers differently the second time (a palette's restoreFocus, a viewer's returnFocus) still decides.
 * Focus the person or the app moves while the exit runs stays where it went.
 */
export function useExitHandoff(
  finalFocus: FinalFocus,
  initialFocus?: InitialFocus,
): { ref: RefCallback<HTMLElement>; finalFocus: FinalFocus } {
  const latest = useRef(finalFocus);
  const initial = useRef(initialFocus);
  // What a finalFocus function answered when the exit started, for the popup's own close to reuse, and the popup and
  // what had focus once the exit had handed it back.
  const answered = useRef<{ value: unknown; popup?: HTMLElement; focused?: Element | null } | undefined>(undefined);
  // Synced after each commit, not during render, so the observer reads the props the popup last rendered with.
  useLayoutEffect(() => {
    latest.current = finalFocus;
    initial.current = initialFocus;
  });
  const ref = useCallback((popup: HTMLElement) => {
    // What had focus when the popup mounted; a focused SVG part is not an element to hand focus back to.
    const opener = document.activeElement;
    const observer = new MutationObserver(() => {
      // A popup reopened mid-exit keeps its element, so it must stop being inert.
      if (!popup.hasAttribute("data-ending-style")) {
        if (!popup.inert) return;
        popup.inert = false;
        // A reopen lands focus where a normal open does: the popup's own initialFocus target. Focus can't be in the
        // popup yet, since it was inert until now.
        const picked = pick(initial.current);
        if (picked !== false) {
          const first = popup.querySelector<HTMLElement>("input,select,textarea,button,a[href],[tabindex]:not([tabindex='-1'])");
          (picked instanceof HTMLElement ? picked : first ?? popup).focus({ preventScroll: true });
        }
        return;
      }
      if (popup.inert) return;
      const target = pick(latest.current);
      answered.current = { value: target };
      const element = target === true || latest.current === undefined ? opener : target;
      // Another dialog took over focus (finalFocus says undefined), so there is nothing to hand back.
      if (!(element instanceof HTMLElement) || !element.isConnected) return;
      if (popup.contains(document.activeElement)) element.focus({ preventScroll: true });
      popup.inert = true;
      answered.current = { value: target, popup, focused: document.activeElement };
    });
    observer.observe(popup, { attributes: true, attributeFilter: ["data-ending-style"] });
    return () => observer.disconnect();
  },
  // Stryker disable next-line ArrayDeclaration: equivalent; any constant dependency list keeps the callback the same for the popup's life.
  []);
  const asked = useCallback((...args: never[]) => {
    const answer = answered.current;
    answered.current = undefined;
    // Base UI focuses what this answers whatever has focus by now, so it gets no answer once focus has moved on: to the
    // search a closing menu opened, or a field pressed while the popup faded. A place in the popup's portal, such as a focus guard
    // or a dialog nested in it, goes with the popup, so it doesn't count as a move.
    const now = document.activeElement;
    if (answer?.popup && now !== answer.focused && now !== document.body && !answer.popup.closest("[data-base-ui-portal]")?.contains(now)) return undefined;
    return answer && typeof latest.current === "function" ? answer.value : pick(latest.current, ...args);
  },
  // Stryker disable next-line ArrayDeclaration: equivalent; any constant dependency list keeps the callback the same for the popup's life.
  []);
  return { ref, finalFocus: finalFocus && finalFocus !== true ? asked : finalFocus };
}
