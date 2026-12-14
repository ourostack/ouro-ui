export { pressOrigin };
export type { PressOrigin };

/** How a press arrived: a pointer, the keyboard, or assistive technology that clicks without either. */
type PressOrigin = "pointer" | "keyboard" | "assistive-technology";

// The element an Enter or Space key went down on, from its keydown until just after its keyup. Enter clicks on keydown and
// Space on keyup, so a click in that span is the key's.
let keyTarget: EventTarget | null = null;

/**
 * Says how a click arrived, so an action can record whether a person pressed it with a pointer, the keyboard or assistive
 * technology (a screen reader's or switch's activate). Call it with the click event: a click that carries a position is a
 * pointer's, a click with none that follows Enter or Space on the same element is the keyboard's, and any other click
 * with none (`detail` 0, no key down) is assistive technology's, as React Aria's `usePress` reads a virtual click.
 *
 * Internal: Ouro UI components use it; apps don't need to.
 *
 * @example
 * onClick={(event) => record(pressOrigin(event))}
 */
function pressOrigin(event: { detail: number; target: EventTarget | null }): PressOrigin {
  if (event.detail > 0) return "pointer";
  return keyTarget !== null && keyTarget === event.target ? "keyboard" : "assistive-technology";
}

// From module load, in the capture phase, so no handler can stop them, as last-input's listeners are.
/* istanbul ignore else @preserve -- the else path is server rendering, which has no document */
if (typeof document !== "undefined") {
  document.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Enter" || event.key === " ") keyTarget = event.target;
    },
    true,
  );
  document.addEventListener(
    "keyup",
    () => {
      // Space's click is dispatched right after its keyup, so the mark outlives this event by a task.
      setTimeout(() => {
        keyTarget = null;
      });
    },
    true,
  );
}
