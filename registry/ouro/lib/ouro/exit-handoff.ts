"use client";

import { useCallback, useLayoutEffect, useRef, type RefCallback } from "react";

type InitialFocus = boolean | ((...args: never[]) => unknown) | { current: HTMLElement | null } | undefined;
type FinalFocus = boolean | ((...args: never[]) => unknown) | { current: HTMLElement | null } | undefined;

/**
 * Hands an overlay's focus back the moment it starts to leave. Once a person closes an overlay it is gone to
 * them, so while its exit transition runs the popup turns `inert` and focus goes to where `finalFocus` says
 * (or to what had focus when it opened), instead of staying in a fading layer that Tab and screen readers can
 * still reach.
 *
 * @internal Shared by Dialog, Sheet and Lightbox; apps don't need it. Pass the popup's `finalFocus` and put the
 * returned ref on the popup.
 */
export function useExitHandoff(finalFocus: FinalFocus, initialFocus?: InitialFocus): RefCallback<HTMLElement> {
  const latest = useRef(finalFocus);
  const initial = useRef(initialFocus);
  // Synced after each commit, not during render, so the observer reads the props the popup last rendered with.
  useLayoutEffect(() => {
    latest.current = finalFocus;
    initial.current = initialFocus;
  });
  return useCallback((popup: HTMLElement) => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const observer = new MutationObserver(() => {
      // A popup reopened mid-exit keeps its element, so it must stop being inert.
      if (!popup.hasAttribute("data-ending-style")) {
        if (!popup.inert) return;
        popup.inert = false;
        // A reopen lands focus where a normal open does: the popup's own initialFocus target.
        if (!popup.contains(document.activeElement)) {
          const choice = initial.current;
          const picked = typeof choice === "function" ? choice() : choice && typeof choice === "object" ? choice.current : choice;
          if (picked !== false) {
            const first = popup.querySelector<HTMLElement>("input,select,textarea,button,a[href],[tabindex]:not([tabindex='-1'])");
            (picked instanceof HTMLElement ? picked : first ?? popup).focus({ preventScroll: true });
          }
        }
        return;
      }
      if (popup.inert) return;
      const choice = latest.current;
      const target = typeof choice === "function" ? choice() : choice && typeof choice === "object" ? choice.current : choice === false ? null : opener;
      const element = target === true ? opener : target;
      // Another dialog took over focus (finalFocus says undefined), so there is nothing to hand back.
      if (!(element instanceof HTMLElement) || !element.isConnected) return;
      if (popup.contains(document.activeElement)) element.focus({ preventScroll: true });
      popup.inert = true;
    });
    observer.observe(popup, { attributes: true, attributeFilter: ["data-ending-style"] });
    return () => observer.disconnect();
  }, []);
}
