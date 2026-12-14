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

// Clears the key's mark on the next task, so it outlives a keyup by exactly the click Space dispatches after it. A message
// channel rather than a timer, so no fake clock a test holds ever counts a timer of this module's.
let clear: MessageChannel | undefined;
function clearSoon(): void {
  if (keyTarget === null) return;
  if (!clear) {
    clear = new MessageChannel();
    clear.port1.onmessage = () => {
      keyTarget = null;
    };
  }
  clear.port2.postMessage(null);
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
  document.addEventListener("keyup", clearSoon, true);
  // A press or a focus change ends a key that was never released, so a later bare click on the element is not its.
  for (const type of ["pointerdown", "focusout"])
    document.addEventListener(
      type,
      () => {
        keyTarget = null;
      },
      true,
    );
}
