/** The controls whose press needs the page's JavaScript, Select's div trigger among them. Links answer on their own. */
export const EARLY_CONTROLS = 'button, [role="button"], [role="combobox"], [role="checkbox"], [role="switch"], [role="radio"], [role="tab"], input[type="checkbox"], input[type="radio"]';

/** The fields whose text React would set back to its own when it hydrates them. */
export const EARLY_FIELDS = 'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="file"]), textarea, select';

/**
 * The controls a press moves by where it lands and goes, not by a click: a slider, and a row that swipes open. A tap or
 * a drag there is kept as where the finger came down and where it lifted, and made again along that line.
 */
export const EARLY_POINTS = '[data-ouro-slider-control], [data-ouro="swipe-actions"]';

/** Where React renders: a control elsewhere is never hydrated, so a tap on it is left to the page. */
export const EARLY_SCOPE = "#root";

/** How long a tap or text is kept, in ms, before it is let go: past that, its control is not coming. */
export const EARLY_PATIENCE = 10_000;

/** How long a pressed control waits, in ms, for the page to answer before it looks let go anyway. */
export const EARLY_ANSWER = 1000;

export type EarlyInputMode = "last" | "fifo";

export interface EarlyInputOptions {
  /** "fifo" keeps presses in the order a person made them; "last" keeps only the last press. */
  mode?: EarlyInputMode;
  /** Keep text entered before React hydrates. */
  keepText?: boolean;
  /** Keep pointer drags on sliders and swipe rows. */
  keepPoints?: boolean;
  /** Hold a form send while a choice or field in that form is still waiting for React. */
  holdFormSends?: boolean;
}

/** What the head script keeps on the window: a count of what waits (the page hurries hydration for it), and a trace hook. */
export type EarlyInputWindow = Window & { __ouroEarlyInput?: number; __ouroEarlyTrace?: (line: string) => void };

/**
 * Keeps the last tap and each field's text from before their controls hydrate, and answers them once they have.
 * Serialized into the head script, so it is self-contained.
 *
 * A kept tap goes no further, so React, if it is listening on a part still to hydrate, never takes it as well as the
 * press that answers it; and its default action waits too, as a checkbox would otherwise tick before React knew, and a
 * submit button send its form unchecked.
 *
 * A Nautilus chapter's island holds its own presses first, on the window (voyage/chapters/island.tsx), so this script
 * never sees a press inside one; both drop a kept press once the reader presses elsewhere.
 */
export function keepEarlyInput(
  page: EarlyInputWindow,
  controls: string,
  points: string,
  fields: string,
  scope: string,
  patience: number,
  answerWithin: number,
  options: EarlyInputOptions = {},
): void {
  const document = page.document;
  const mode = options.mode ?? "fifo";
  const keepText = options.keepText ?? true;
  const keepPoints = options.keepPoints ?? true;
  const holdFormSends = options.holdFormSends ?? true;
  let since = 0;
  const fiber = (node: Element) => Object.keys(node).some((key) => key.indexOf("__reactFiber$") === 0);
  // What React holds for a field: the `value` it last rendered, under the key it keeps the node's props on. Undefined
  // where React holds none (no props, or a field the page leaves uncontrolled), so there is nothing to confirm.
  const heldValue = (node: Element): unknown => {
    const key = Object.keys(node).find((name) => name.indexOf("__reactProps$") === 0);
    return key ? (node as unknown as Record<string, { value?: unknown } | undefined>)[key]?.value : undefined;
  };
  // Seen hydrated on a frame before this one: its effects have had a frame to run.
  const seen = new Set<Element>();
  const ready = (node: Element) => {
    if (!fiber(node)) return false;
    if (seen.has(node)) return true;
    seen.add(node);
    return false;
  };
  let tap: HTMLElement | null = null;
  let pending: HTMLElement[] = [];
  const replayed = new WeakSet<HTMLElement>();
  // Where a press on a control in `points` left it, and on what, and when: how long the finger moved and how long it then
  // rested before it lifted. And whether the finger is still down.
  let point: { from: [number, number]; x: number; y: number; type: string; at: number; moved: number; rest: number } | null = null;
  let down = false;
  // The kept control stays pressed until it is answered, so the tap shows it landed: the theme's press scale, where
  // motion is welcome, and a little dimmer. Set on the element and put back as it was.
  let before: [string, string] = ["", ""];
  const still = typeof page.matchMedia === "function" && page.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const hold = (control: HTMLElement | null) => {
    point = null;
    if (tap) [tap.style.scale, tap.style.opacity] = before;
    if (!control) {
      tap = null;
      pending = [];
      return;
    }
    if (mode === "fifo") {
      if (!tap) {
        tap = control;
      } else if (tap === control && control.matches('[data-ouro-part="increment"],[data-ouro-part="decrement"]')) {
        pending.push(control);
      } else if (tap !== control) {
        pending = pending.filter((one) => one !== control);
        if (control.matches('[data-ouro-part="increment"],[data-ouro-part="decrement"]')) {
          pending.push(control);
        } else if (control.matches('[role="radio"]') || (control as HTMLInputElement).type === "radio") {
          const radio = control as HTMLInputElement;
          const inGroup = (one: HTMLElement) => {
            if (!one.matches('[role="radio"],input[type="radio"]')) return false;
            if (radio.tagName === "INPUT") return (one as HTMLInputElement).name === radio.name && (one as HTMLInputElement).form === radio.form;
            return one.getAttribute("name") === radio.getAttribute("name");
          };
          pending = pending.filter((one) => !inGroup(one));
          pending.push(control);
        } else {
          pending.push(control);
        }
      }
    } else {
      tap = control;
      pending = [];
    }
    before = [control.style.scale, control.style.opacity];
    if (!still) control.style.scale = "var(--ouro-press-scale, 0.97)";
    control.style.opacity = "0.8";
  };
  const texts: Array<{ field: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement; value: string; replays: number }> = [];
  // Set while the script puts text back, so the input event it sends is not the reader's typing.
  let replaying = false;
  let replayingPress = false;
  let frame = 0;
  const waiting = () => (tap ? 1 : 0) + pending.length + texts.length;
  const replay = (kept: (typeof texts)[number]) => {
    if (kept.replays > 0) page.__ouroEarlyTrace?.(`React wrote over the kept text in ${label(kept.field)}; putting it back`);
    kept.replays += 1;
    replaying = true;
    try {
      // React may have set the field back to its own value, or, hydrating, left the reader's text in the field with
      // its own state still empty. Either way the page hears the text as typed: the field's own setter clears what
      // React last knew of it, the element's sets the text, and an input event follows, which React reads as a change.
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(kept.field), "value")!.set!;
      kept.field.value = "";
      setter.call(kept.field, kept.value);
      kept.field.dispatchEvent(new Event("input", { bubbles: true }));
      kept.field.dispatchEvent(new Event("change", { bubbles: true }));
    } catch {
      // A field that will not take it keeps what it has; the rest are still answered.
    } finally {
      replaying = false;
    }
  };
  const label = (field: Element) => field.getAttribute("placeholder") || field.getAttribute("aria-label") || field.tagName.toLowerCase();
  const answer = () => {
    frame = 0;
    // Past its patience nothing kept is coming: the control's look goes back and the tap and text are let go.
    if (Date.now() - since > patience) {
      hold(null);
      texts.length = 0;
    }
    for (let index = texts.length - 1; index >= 0; index--) {
      const kept = texts[index]!;
      if (!kept.field.isConnected) texts.splice(index, 1);
      else if (ready(kept.field)) {
        // A replay can land before React commits the field's hydration, and that commit writes React's own value back
        // over the text. So the text is put back again once the field shows React's value, and it is let go only once
        // React holds the text, which the page's state confirms, not a frame's wait.
        if (kept.replays === 0 || kept.field.value !== kept.value) replay(kept);
        const held = heldValue(kept.field);
        if (typeof held !== "string" || held === kept.value) {
          texts.splice(index, 1);
          page.__ouroEarlyTrace?.(`kept text in ${label(kept.field)} is applied (replayed ${kept.replays} time${kept.replays === 1 ? "" : "s"})`);
        }
      }
    }
    if (tap && (!tap.isConnected || !tap.closest(scope) || tap.closest('[inert],[aria-hidden="true"]'))) {
      hold(null);
    } else {
      pending = pending.filter((control) => control.isConnected && control.closest(scope) && !control.closest('[inert],[aria-hidden="true"]'));
    }
    if (tap && ready(tap)) {
      if (holdFormSends) {
        const form = (tap as HTMLButtonElement).form;
        if (form && (tap.matches('button[type="submit"],input[type="submit"]') || tap.closest('[role="button"]'))) {
          const choiceWaiting = pending.some(
            (control) =>
              form.contains(control) &&
              control.matches('input[type="checkbox"],input[type="radio"],[role="checkbox"],[role="switch"],[role="radio"],[data-ouro-part="increment"],[data-ouro-part="decrement"]'),
          );
          const textWaiting = texts.some((kept) => form.contains(kept.field));
          if (choiceWaiting || textWaiting) {
            page.__ouroEarlyInput = waiting();
            if (waiting()) frame = requestAnimationFrame(answer);
            return;
          }
        }
      }
      const pressed = tap;
      const look = before;
      const at = point;
      tap = mode === "fifo" ? pending.shift() ?? null : null;
      pending = mode === "fifo" ? pending : [];
      point = null;
      if (!replayed.has(pressed)) {
        replayed.add(pressed);
        setTimeout(() => answerControl(pressed, look, at), 0);
      }
    }
    page.__ouroEarlyInput = waiting();
    if (waiting()) frame = requestAnimationFrame(answer);
  };
  // Presses the kept control, which stays pressed until the page answers: its first change to the page, or a field's
  // input, since a control whose answer loads first (Search's palette) would otherwise look let go while it loads.
  const answerControl = (pressed: HTMLElement, look: [string, string], at: typeof point) => {
    let done = false;
    let observer: MutationObserver | null = null;
    const finish = () => {
      if (done) return;
      done = true;
      if (observer) observer.disconnect();
      document.removeEventListener("input", finish, true);
      document.removeEventListener("change", finish, true);
      clearTimeout(limit);
      [pressed.style.scale, pressed.style.opacity] = look;
    };
    if (typeof MutationObserver === "function") {
      observer = new MutationObserver((records) => {
        // Not the press's own look, and not the page's <head>, where a preload for what the press opens lands first.
        const head = (document as unknown as Document).head;
        if (records.some((record) => !(record.target === pressed && record.attributeName === "style") && !(head && head.contains(record.target)))) finish();
      });
      observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    }
    document.addEventListener("input", finish, true);
    document.addEventListener("change", finish, true);
    const limit = setTimeout(finish, answerWithin);
    if (!at) {
      replayingPress = true;
      try {
        pressed.click();
      } finally {
        replayingPress = false;
      }
    }
    else {
      // On the control itself, so a drag that began on a slider's thumb moves the slider rather than the thumb in place:
      // down where the finger came down, along to where it lifted, and up there. Pointer 0, which no browser pointer has,
      // so a control that tries to capture it is told no.
      const event = (x: number, y: number, buttons: number) =>
        ({ bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, button: 0, buttons, pointerId: 0, isPrimary: true, pointerType: at.type }) as PointerEventInit;
      // Over the time the finger took (up to 400 ms, then at most 200 ms at rest): a row reads a swipe's speed as a
      // fling, and a whole swipe in one instant would fling it far past where the finger left it.
      const took = Math.min(at.moved - at.at, 400);
      pressed.dispatchEvent(new PointerEvent("pointerdown", event(at.from[0], at.from[1], 1)));
      // Each step waits from the one before, and the lift from the last move: on a busy page a late move would otherwise
      // be followed at once by the lift, a short rest that reads as a fling (#792).
      const move = (step: number) => {
        if (step > 4) {
          setTimeout(() => pressed.dispatchEvent(new PointerEvent("pointerup", event(at.x, at.y, 0))), Math.min(at.rest, 200));
          return;
        }
        setTimeout(() => {
          pressed.dispatchEvent(new PointerEvent("pointermove", event(at.from[0] + ((at.x - at.from[0]) * step) / 4, at.from[1] + ((at.y - at.from[1]) * step) / 4, 1)));
          move(step + 1);
        }, took / 4);
      };
      move(1);
    }
  };
  const soon = () => {
    since = Date.now();
    page.__ouroEarlyInput = waiting();
    if (!frame) frame = requestAnimationFrame(answer);
  };
  document.addEventListener(
    "click",
    (event) => {
      if (replayingPress) return;
      const target = event.target as Element | null;
      const control = target && target.closest ? target.closest(controls) : null;
      // The click that ends a kept press on a slider is that press's own.
      if (point && tap && target && tap.contains(target)) return;
      if (!control || fiber(control) || !control.closest(scope) || control.closest('[disabled], [aria-disabled="true"]')) {
        // A press the page answers itself makes a kept tap stale: the reader has moved on, so it is let go, not made late.
        if (tap) hold(null);
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      hold(control as HTMLElement);
      soon();
    },
    true,
  );
  const typed = (event: Event) => {
    if (!keepText || replaying) return;
    const field = event.target as Element | null;
    if (!field || !field.matches || !field.matches(fields) || !field.closest(scope)) return;
    const kept = field as HTMLInputElement;
    // Typed once the field has hydrated: React has it, and any text kept from before is now older than the field's.
    if (fiber(field)) {
      for (let index = texts.length - 1; index >= 0; index--) if (texts[index]!.field === kept) texts.splice(index, 1);
      return;
    }
    for (const entry of texts) if (entry.field === kept) entry.value = kept.value;
    if (!texts.some((entry) => entry.field === kept)) texts.push({ field: kept, value: kept.value, replays: 0 });
    soon();
  };
  document.addEventListener(
    "pointerdown",
    (event) => {
      if (!keepPoints) return;
      const target = event.target as Element | null;
      const control = target && target.closest ? target.closest(points) : null;
      if (!control || fiber(control) || !control.closest(scope) || control.closest('[disabled], [data-disabled], [aria-disabled="true"]')) return;
      // A press on a button inside a row is the button's: kept by its click.
      const inner = target!.closest(controls);
      if (inner && control.contains(inner) && inner !== control) return;
      // Kept, not also taken by React, should it hydrate the control within this press: the replay is the press.
      event.stopPropagation();
      hold(control as HTMLElement);
      // A whole track shrinking would read as the slider moving: it only dims.
      (control as HTMLElement).style.scale = before[0];
      point = { from: [event.clientX, event.clientY], x: event.clientX, y: event.clientY, type: event.pointerType, at: event.timeStamp, moved: event.timeStamp, rest: 0 };
      down = true;
      soon();
    },
    true,
  );
  document.addEventListener(
    "pointermove",
    (event) => {
      if (down && point) [point.x, point.y, point.moved] = [event.clientX, event.clientY, event.timeStamp];
    },
    { capture: true, passive: true },
  );
  document.addEventListener(
    "pointerup",
    (event) => {
      if (down && point) point.rest = event.timeStamp - point.moved;
      down = false;
    },
    true,
  );
  // The browser took the finger for a scroll: nothing was pressed, and the control looks as it did.
  document.addEventListener(
    "pointercancel",
    () => {
      if (down && point) {
        hold(null);
        page.__ouroEarlyInput = waiting();
      }
      down = false;
    },
    true,
  );
  document.addEventListener("input", typed, true);
  document.addEventListener("change", typed, true);
}

/** Builds the inline script for <head>, so React can hydrate the whole document or a scoped root. */
export function makeEarlyInputScript(options: EarlyInputOptions & { scope?: string; patience?: number; answerWithin?: number } = {}): string {
  const scope = options.scope ?? "html";
  const patience = options.patience ?? EARLY_PATIENCE;
  const answerWithin = options.answerWithin ?? EARLY_ANSWER;
  const kept = {
    mode: options.mode ?? "fifo",
    keepText: options.keepText ?? true,
    keepPoints: options.keepPoints ?? true,
    holdFormSends: options.holdFormSends ?? true,
  };
  return `try{(${keepEarlyInput.toString()})(window,${[EARLY_CONTROLS, EARLY_POINTS, EARLY_FIELDS, scope].map((text) => JSON.stringify(text)).join(",")},${patience},${answerWithin},${JSON.stringify(kept)})}catch(e){}`;
}

/** The default inline script: FIFO presses, text and drags, for React rendering the whole document. */
export const earlyInputScript = makeEarlyInputScript();
