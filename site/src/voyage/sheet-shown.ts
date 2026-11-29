import { useEffectEvent, useLayoutEffect, type RefObject } from "react";

/**
 * Calls `shown(true)` each time the sheet around `ref` shows and `shown(false)` as it hides. The Navbar builds its sheet
 * while the page is idle, and again once each close has finished, and keeps it hidden until a press: the menu inside
 * mounts ahead of each open, not as it opens, so this is when it opens. A sheet already showing as the menu mounts (one
 * pressed open before it was built) counts as shown.
 */
export function useSheetShown(ref: RefObject<HTMLElement | null>, shown: (on: boolean) => void): void {
  const latest = useEffectEvent(shown);
  useLayoutEffect(() => {
    const popup = ref.current?.closest<HTMLElement>('[data-ouro="sheet"]');
    if (!popup) return;
    let on = !popup.hidden;
    if (on) latest(true);
    // Before the frame that draws the change: the observer's callback runs as the press's own work ends.
    const observer = new MutationObserver(() => {
      if (on === !popup.hidden) return;
      on = !popup.hidden;
      latest(on);
    });
    observer.observe(popup, { attributes: true, attributeFilter: ["hidden"] });
    return () => {
      observer.disconnect();
      if (on) latest(false);
    };
  }, [ref]);
}
