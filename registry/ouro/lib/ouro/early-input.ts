export { keepEarlyInput, earlyInputScript };

/** The controls whose press needs the page's JavaScript, Select's div trigger among them. Links answer on their own. */
export const EARLY_CONTROLS = 'button, input[type="button"], input[type="submit"], [role="button"], [role="combobox"], [role="checkbox"], [role="switch"], [role="radio"], [role="tab"], input[type="checkbox"], input[type="radio"]';

/** The fields whose text React would set back to its own when it hydrates them. */
export const EARLY_FIELDS = 'input:not([type="checkbox"]):not([type="radio"]):not([type="hidden"]):not([type="file"]), textarea, select';

/**
 * The controls a press moves by where it lands and goes, not by a click: a slider, and a row that swipes open. A tap or
 * a drag there is kept as where the finger came down and where it lifted, and made again along that line.
 */
export const EARLY_POINTS = '[data-ouro-slider-control], [data-ouro="swipe-actions"]';

/** A site-style React root scope, used when an app renders one page into #root. */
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
  /** Let native checkboxes and radios show their choice immediately, then synchronize it with React. Default false. */
  nativeChoices?: boolean;
}

/** What the head script keeps on the window: a count of what waits (the page hurries hydration for it), and a trace hook. */
export type EarlyInputWindow = Window & { __ouroEarlyInput?: number; __ouroEarlyTrace?: (line: string) => void; __ouroEarlyStop?: () => void };

/**
 * Keeps a server-rendered press, field text or pointer drag until its exact control hydrates, then answers it once.
 * Use `earlyInputScript()` for the inline page script; this function runs it and a replay coordinator.
 * @internal
 * @example
 * keepEarlyInput(window, EARLY_CONTROLS, EARLY_POINTS, EARLY_FIELDS, "html", EARLY_PATIENCE, EARLY_ANSWER, { mode: "fifo" })
 */
function keepEarlyInput(
  page: EarlyInputWindow,
  controls: string,
  points: string,
  fields: string,
  scope: string,
  patience: number,
  answerWithin: number,
  options: EarlyInputOptions = {},
): () => void {
  if (page.__ouroEarlyStop) return page.__ouroEarlyStop;
  const document = page.document;
  const lastMode = options.mode === "last";
  const keepText = options.keepText ?? true;
  const keepPoints = options.keepPoints ?? true;
  const holdFormSends = options.holdFormSends ?? true;
  const nativeChoices = options.nativeChoices ?? false;
  // Window capture precedes React's listener even when React renders the document itself.
  const events = typeof page.addEventListener === "function" ? page : document;
  const listeners: Array<() => void> = [];
  const listen = (type: string, handler: EventListener, passive = false) => {
    events.addEventListener(type, handler, { capture: true, passive });
    listeners.push(() => events.removeEventListener(type, handler, true));
  };
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const later = (work: () => void, delay = 0) => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      work();
    }, delay);
    timers.add(timer);
    return timer;
  };
  const valid = (node: Element) => node.isConnected && !!node.closest(scope) &&
    !node.closest('[inert],[aria-hidden="true"],[hidden],[disabled],[data-disabled],[aria-disabled="true"]');
  const targetOf = (event: Event) => {
    const target = event.target as Element | null;
    return target && typeof target.closest === "function" ? target : null;
  };
  let since = 0;
  const fiber = (node: Element) => Object.keys(node).some((key) => key.indexOf("__reactFiber$") === 0);
  // What React holds for a field: the `value` it last rendered, under the key it keeps the node's props on. Undefined
  // where React holds none (no props, or a field the page leaves uncontrolled), so there is nothing to confirm.
  const heldValue = (node: Element): unknown => {
    const key = Object.keys(node).find((name) => name.indexOf("__reactProps$") === 0);
    return key ? (node as unknown as Record<string, { value?: unknown } | undefined>)[key]?.value : undefined;
  };
  // Seen hydrated on a frame before this one: its effects have had a frame to run.
  const seen = new WeakSet<Element>();
  const ready = (node: Element) => {
    if (!fiber(node)) return false;
    if (seen.has(node)) return true;
    seen.add(node);
    return false;
  };
  // Where a press on a control in `points` left it, and on what, and when: how long the finger moved and how long it then
  // rested before it lifted. And whether the finger is still down.
  type Point = { from: [number, number]; x: number; y: number; type: string; id: number; at: number; moved: number; rest: number };
  type Press = { control: HTMLElement; parent: Element | null; animation: Animation; point: Point | null; at: number; checked?: boolean };
  let pending: Press[] = [];
  const scheduled = new Set<Press>();
  const blocked = new Set<Element>();
  let dragging: Press | null = null;
  let lastPoint: Press | null = null;
  // A constant animation effect acknowledges the press without changing the server-rendered style attribute.
  let shown: Press | null = null;
  const still = typeof page.matchMedia === "function" && page.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const restore = (press: Press) => {
    press.animation.cancel();
    if (shown === press) shown = null;
  };
  const choice = 'input[type="checkbox"],input[type="radio"],[role="checkbox"],[role="switch"],[role="radio"],[data-ouro-part="increment"],[data-ouro-part="decrement"]';
  const formOf = (control: HTMLElement) => (control as HTMLButtonElement).form ?? control.closest("form");
  const sameRadio = (a: HTMLElement, b: HTMLElement) => {
    if (!a.matches('input[type="radio"],[role="radio"]') || !b.matches('input[type="radio"],[role="radio"]')) return false;
    if (a.tagName === "INPUT" && b.tagName === "INPUT") {
      return !!(a as HTMLInputElement).name && (a as HTMLInputElement).name === (b as HTMLInputElement).name && formOf(a) === formOf(b);
    }
    const group = a.closest('[role="radiogroup"]');
    return !!group && group === b.closest('[role="radiogroup"]');
  };
  const hold = (control: HTMLElement | null): Press | null => {
    if (shown) restore(shown);
    if (!control) {
      pending = [];
      scheduled.clear();
      dragging = null;
      if (lastPoint) blocked.delete(lastPoint.control);
      lastPoint = null;
      sends.length = 0;
      return null;
    }
    if (lastMode) {
      // A native send still needs an earlier choice in its own form, even in last-press mode.
      const form = formOf(control);
      const dependency = (one: Press) => !!(holdFormSends && control.matches('button:not([type="button"]):not([type="reset"]),input[type="submit"]') &&
        form && formOf(one.control) === form && one.control.matches(choice));
      pending = pending.filter(dependency);
      for (const one of scheduled) if (!dependency(one)) scheduled.delete(one);
    } else {
      const counts = control.matches('[data-ouro-part="increment"],[data-ouro-part="decrement"]');
      if (!counts) pending = pending.filter((one) => one.control !== control && !sameRadio(one.control, control));
    }
    const effect = !still && !(keepPoints && control.matches(points))
      ? { scale: "var(--ouro-press-scale, 0.97)", opacity: "0.8" }
      : { opacity: "0.8" };
    const animation = control.animate([effect, effect], { duration: patience, fill: "both" });
    const press: Press = { control, parent: control.parentElement, animation, point: null, at: Date.now() };
    pending.push(press);
    shown = press;
    return press;
  };
  const texts: Array<{ field: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement; parent: Element | null; value: string; replays: number; at: number }> = [];
  const stale = new WeakSet<object>();
  const usable = (press: Press) => !stale.has(press) && valid(press.control) && press.control.parentElement === press.parent && Date.now() - press.at <= patience;
  const identity = new MutationObserver((records) => {
    for (const record of records) for (const removed of record.removedNodes) {
      for (const press of [...pending, ...scheduled]) if (removed.contains(press.control)) stale.add(press);
      for (const kept of texts) if (removed.contains(kept.field)) stale.add(kept);
      for (const send of sends) if (removed.contains(send.form) || (send.submitter && removed.contains(send.submitter))) stale.add(send);
    }
  });
  identity.observe(document, { subtree: true, childList: true });
  // Set while the script puts text back, so the input event it sends is not the reader's typing.
  let replaying = false;
  let replayingPress = false;
  let frame = 0;
  const waiting = () => pending.length + scheduled.size + texts.length + sends.length;
  const replay = (kept: (typeof texts)[number]) => {
    if (kept.replays > 0) page.__ouroEarlyTrace?.(`React wrote over the kept text in ${label(kept.field)}; putting it back`);
    kept.replays += 1;
    replaying = true;
    try {
      // Invalidate React's tracker separately from the native setter: even clearing a field must trigger onChange.
      const prototype = kept.field.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype :
        kept.field.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
      const setter = Object.getOwnPropertyDescriptor(prototype, "value")!.set!;
      setter.call(kept.field, kept.value);
      const tracker = (kept.field as typeof kept.field & { _valueTracker?: { setValue: (value: string) => void } })._valueTracker;
      tracker?.setValue(`${kept.value}\0`);
      kept.field.dispatchEvent(new Event("input", { bubbles: true }));
      kept.field.dispatchEvent(new Event("change", { bubbles: true }));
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
      sends.length = 0;
    }
    for (let index = texts.length - 1; index >= 0; index--) {
      const kept = texts[index]!;
      if (stale.has(kept) || !valid(kept.field) || kept.field.parentElement !== kept.parent || Date.now() - kept.at > patience) texts.splice(index, 1);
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
    pending = pending.filter((one) => {
      const keep = usable(one);
      if (!keep) restore(one);
      return keep;
    });
    const press = pending[0];
    const form = press && formOf(press.control);
    const sending = press?.control.matches('button:not([type="button"]):not([type="reset"]),input[type="submit"]') && !press.control.matches(choice);
    if (!scheduled.size && press && press !== dragging && ready(press.control) &&
      !(holdFormSends && sending && form && unmade(form, press))) {
      pending.shift();
      scheduled.add(press);
      later(() => {
        if (scheduled.has(press) && usable(press)) answerControl(press);
        else {
          restore(press);
          scheduled.delete(press);
        }
      });
    }
    for (let index = sends.length - 1; index >= 0; index--) {
      const send = sends[index]!;
      if (stale.has(send) || !valid(send.form) || Date.now() - send.at > patience || (send.submitter && (!valid(send.submitter) || formOf(send.submitter) !== send.form))) sends.splice(index, 1);
      else if (!unmade(send.form)) {
        sends.splice(index, 1);
        replayingPress = true;
        try {
          send.form.requestSubmit(send.submitter ?? undefined);
        } finally {
          replayingPress = false;
        }
      }
    }
    page.__ouroEarlyInput = waiting();
    if (waiting()) frame = requestAnimationFrame(answer);
  };
  // Presses the kept control, which stays pressed until the page answers: its first change to the page, or a field's
  // input, since a control whose answer loads first (Search's palette) would otherwise look let go while it loads.
  const finishes = new Set<() => void>();
  let generation = Symbol();
  const answerControl = (press: Press) => {
    const { control: pressed, point: at } = press;
    const started = generation;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      finishes.delete(finish);
      observer.disconnect();
      document.removeEventListener("input", finish, true);
      document.removeEventListener("change", finish, true);
      clearTimeout(limit);
      timers.delete(limit);
      restore(press);
    };
    const observer = new MutationObserver((records) => {
      // Not the press's own look, and not the page's <head>, where a preload for what the press opens lands first.
      const head = (document as unknown as Document).head;
      if (records.some((record) => !(record.target === pressed && record.attributeName === "style") && !(head && head.contains(record.target)))) finish();
    });
    observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
    document.addEventListener("input", finish, true);
    document.addEventListener("change", finish, true);
    const limit = later(finish, answerWithin);
    finishes.add(finish);
    if (!at) {
      replayingPress = true;
      try {
        if (press.checked !== undefined) (pressed as HTMLInputElement).checked = !press.checked;
        pressed.click();
      } finally {
        replayingPress = false;
        scheduled.delete(press);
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
      const dispatch = (type: string, x: number, y: number, buttons: number) => {
        if (generation !== started || !usable(press)) {
          finish();
          scheduled.delete(press);
          return false;
        }
        replayingPress = true;
        try {
          pressed.dispatchEvent(new PointerEvent(type, event(x, y, buttons)));
        } finally {
          replayingPress = false;
        }
        if (type === "pointerup") scheduled.delete(press);
        return scheduled.has(press);
      };
      if (!dispatch("pointerdown", at.from[0], at.from[1], 1)) return;
      // Each step waits from the one before, and the lift from the last move: on a busy page a late move would otherwise
      // be followed at once by the lift, a short rest that reads as a fling (#792).
      const move = (step: number) => {
        if (step > 4) {
          later(() => dispatch("pointerup", at.x, at.y, 0), Math.min(at.rest, 200));
          return;
        }
        later(() => {
          if (dispatch("pointermove", at.from[0] + ((at.x - at.from[0]) * step) / 4, at.from[1] + ((at.y - at.from[1]) * step) / 4, 1)) move(step + 1);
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
  const sends: Array<{ form: HTMLFormElement; submitter: HTMLButtonElement | HTMLInputElement | null; at: number }> = [];
  const unmade = (form: HTMLFormElement, before?: Press) => [...(before ? pending.slice(0, pending.indexOf(before)) : pending), ...scheduled].some((one) => formOf(one.control) === form && one.control.matches(choice)) ||
    texts.some((kept) => formOf(kept.field) === form);
  const nativeSend = (control: HTMLElement) => {
    const form = formOf(control);
    return !!form?.hasAttribute("method") && !control.matches(choice) && control.matches('button:not([type="button"]):not([type="reset"]),input[type="submit"]') &&
      (!holdFormSends || !unmade(form));
  };
  listen(
    "click",
    (event) => {
      if (replayingPress) return;
      const target = targetOf(event);
      const control = target?.closest(controls);
      // The click that ends a kept press on a slider is that press's own.
      if (lastPoint && target && lastPoint.control.contains(target)) {
        event.preventDefault();
        event.stopImmediatePropagation();
        blocked.delete(lastPoint.control);
        lastPoint = null;
        return;
      }
      generation = Symbol();
      const owned = control && blocked.delete(control);
      if (!control || (!owned && fiber(control)) || !valid(control) || nativeSend(control as HTMLElement)) {
        // A press the page answers itself makes a kept tap stale: the reader has moved on, so it is let go, not made late.
        hold(null);
        return;
      }
      const nativeChoice = nativeChoices && control.matches('input[type="checkbox"],input[type="radio"]');
      if (!nativeChoice) event.preventDefault();
      event.stopImmediatePropagation();
      const press = hold(control as HTMLElement)!;
      if (nativeChoice) press.checked = (control as HTMLInputElement).checked;
      soon();
    },
  );
  const typed = (event: Event) => {
    if (replaying) return;
    const field = targetOf(event);
    if (nativeChoices && field?.matches('input[type="checkbox"],input[type="radio"]') &&
      pending.some((one) => one.control === field)) {
      event.stopImmediatePropagation();
      return;
    }
    if (!keepText) return;
    if (!field || !field.matches(fields) || !field.closest(scope)) return;
    const kept = field as HTMLInputElement;
    // Typed once the field has hydrated: React has it, and any text kept from before is now older than the field's.
    if (fiber(field)) {
      for (let index = texts.length - 1; index >= 0; index--) if (texts[index]!.field === kept) texts.splice(index, 1);
      return;
    }
    for (const entry of texts) if (entry.field === kept) {
      entry.value = kept.value;
      entry.at = Date.now();
    }
    if (!texts.some((entry) => entry.field === kept)) texts.push({ field: kept, parent: kept.parentElement, value: kept.value, replays: 0, at: Date.now() });
    soon();
  };
  const parts = ["pointerdown", "mousedown", "touchstart", "pointerup", "mouseup", "touchend"];
  for (const type of parts) listen(
    type,
    (event) => {
      if (replayingPress) return;
      const target = targetOf(event);
      const control = target?.closest(controls);
      if (!control || !valid(control) || nativeSend(control as HTMLElement)) return;
      if (keepPoints && control.matches(points) && (type === "pointerdown" || type === "pointerup")) return;
      if (type === "pointerdown") generation = Symbol();
      if (blocked.has(control) || !fiber(control) || dragging?.control === control) {
        blocked.add(control);
        event.stopImmediatePropagation();
      }
    },
    // Stryker disable next-line BooleanLiteral: these handlers never prevent the default; the flag reserves that promise.
    true,
  );
  listen(
    "pointerdown",
    (raw) => {
      if (replayingPress) return;
      generation = Symbol();
      if (!keepPoints) return;
      const event = raw as PointerEvent;
      const target = targetOf(event);
      const control = target?.closest(points);
      if (!control || fiber(control) || !valid(control)) return;
      // A press on a button inside a row is the button's: kept by its click.
      const inner = target!.closest(controls);
      if (inner && inner !== control) return;
      // Kept, not also taken by React, should it hydrate the control within this press: the replay is the press.
      event.stopImmediatePropagation();
      const press = hold(control as HTMLElement)!;
      press.point = { from: [event.clientX, event.clientY], x: event.clientX, y: event.clientY, type: event.pointerType, id: event.pointerId, at: event.timeStamp, moved: event.timeStamp, rest: 0 };
      dragging = press;
      lastPoint = press;
      soon();
    },
  );
  listen(
    "pointermove",
    (raw) => {
      const event = raw as PointerEvent;
      const point = dragging?.point;
      if (point && point.id === event.pointerId) {
        [point.x, point.y, point.moved] = [event.clientX, event.clientY, event.timeStamp];
        event.stopImmediatePropagation();
      }
    },
    // Stryker disable next-line BooleanLiteral: this handler never prevents the default; the flag reserves that promise.
    true,
  );
  listen(
    "pointerup",
    (raw) => {
      const event = raw as PointerEvent;
      const point = dragging?.point;
      if (point && point.id === event.pointerId) {
        point.rest = event.timeStamp - point.moved;
        dragging = null;
        event.stopImmediatePropagation();
      }
    },
  );
  // The browser took the finger for a scroll: nothing was pressed, and the control looks as it did.
  listen(
    "pointercancel",
    (event) => {
      if (dragging && dragging.point!.id === (event as PointerEvent).pointerId) {
        hold(null);
        page.__ouroEarlyInput = waiting();
      }
      blocked.clear();
    },
  );
  listen("submit", (raw) => {
    if (replayingPress || !holdFormSends) return;
    const event = raw as SubmitEvent;
    const form = targetOf(event) as HTMLFormElement | null;
    if (!form || !form.matches("form") || !valid(form) || !unmade(form)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const submitter = event.submitter as HTMLButtonElement | HTMLInputElement | null;
    if (!sends.some((one) => one.form === form)) sends.push({ form, submitter, at: Date.now() });
    soon();
  });
  listen("keydown", (raw) => {
    const event = raw as KeyboardEvent;
    if (event.key !== "Enter") return;
    const target = targetOf(event);
    const box = target?.closest('button[role="checkbox"]');
    if (!box || !valid(box) || fiber(box)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const form = formOf(box as HTMLElement);
    const submitter = form?.querySelector<HTMLElement>('button:not([type="button"]):not([type="reset"]):not([role="checkbox"]),input[type="submit"]');
    submitter?.click();
  });
  listen("input", typed);
  listen("change", typed);
  const stop = () => {
    identity.disconnect();
    for (const remove of listeners) remove();
    for (const timer of timers) clearTimeout(timer);
    for (const finish of finishes) finish();
    cancelAnimationFrame(frame);
    hold(null);
    texts.length = 0;
    sends.length = 0;
    page.__ouroEarlyInput = 0;
    delete page.__ouroEarlyStop;
  };
  page.__ouroEarlyStop = stop;
  return stop;
}

/**
 * Builds an inline script that keeps early input until its original control hydrates.
 * Install `lib-early-input` using [Installing](https://ui.ouroboros.bot/docs/installing/#server-rendered-react-presses).
 *
 * Put it in `<head>` before the app's React content, as a classic inline script, not async or a module.
 * If your Content Security Policy requires a nonce, pass that nonce to the script.
 * Render the same script and options on the server and client.
 *
 * The default scope is `html`, with FIFO actions, text and pointer drags. Repeated ordinary controls
 * coalesce at their latest position; each increment or decrement press is retained. Use `mode: "last"`
 * when only the latest action should survive, and `scope: "#root"` when React renders only that root.
 * Set `keepText: false` or `keepPoints: false` to retain only the input your app needs.
 *
 * A form with a method stays native unless an earlier choice or text in that form is pending.
 * `nativeChoices: true` preserves native radios' and checkboxes' immediate visual state.
 *
 * `patience` defaults to `10_000` milliseconds: input older than that expires without replay,
 * and its pressed feedback clears. Ask the person to retry once the page is ready.
 * `answerWithin` defaults to `1000` milliseconds: after replay, pressed feedback clears when
 * the page responds or that time elapses; the action is not repeated.
 * Use nothing instead on a client-only page, where no server-rendered control is waiting for hydration.
 *
 * @group App setup
 * @example
 * <html>
 *   <head>
 *     <script nonce={nonce} dangerouslySetInnerHTML={{ __html: earlyInputScript() }} />
 *   </head>
 *   <body>{children}</body>
 * </html>
 * @claim "Builds an inline script that keeps early input until its original control hydrates" registry/ouro/lib/ouro/early-input.test.ts verify:testExists(registry/ouro/lib/ouro/early-input.test.ts::early-input > isolates an early interaction from React and document listeners under %s)
 * @claim "Repeated ordinary controls coalesce at their latest position" registry/ouro/lib/ouro/early-input.test.ts verify:testExists(registry/ouro/lib/ouro/early-input.test.ts::early-input > coalesces a repeated choice at its latest position and restores every held look)
 * @claim "each increment or decrement press is retained" registry/ouro/lib/ouro/early-input.test.ts verify:testExists(registry/ouro/lib/ouro/early-input.test.ts::early-input > retains every stepper press under %s)
 * @claim "A form with a method stays native unless an earlier choice or text in that form is pending" registry/ouro/lib/ouro/early-input.test.ts verify:testExists(registry/ouro/lib/ouro/early-input.test.ts::early-input > holds a keyboard or requestSubmit send only behind a same-form choice under %s)
 * @claim "preserves native radios' and checkboxes' immediate visual state" registry/ouro/lib/ouro/early-input.test.ts verify:testExists(registry/ouro/lib/ouro/early-input.test.ts::early-input > preserves a native checkbox's visible choice and synchronizes it once under %s)
 * @claim "`patience` defaults to `10_000` milliseconds" registry/ouro/lib/ouro/early-input.ts verify:fileLine(registry/ouro/lib/ouro/early-input.ts, /EARLY_PATIENCE = 10_000/) verify:testExists(registry/ouro/lib/ouro/early-input.test.ts::early-input > serializes the head script with its scope and defaults)
 * @claim "input older than that expires without replay, and its pressed feedback clears" site/src/early-input.test.ts; registry/ouro/lib/ouro/early-input.test.ts verify:testExists(site/src/early-input.test.ts::keepEarlyInput > lets a tap go, looking as it did, once its control has not hydrated in time) verify:testExists(registry/ouro/lib/ouro/early-input.test.ts::early-input > expires an outstanding form send without sending it)
 * @claim "`answerWithin` defaults to `1000` milliseconds" registry/ouro/lib/ouro/early-input.ts verify:fileLine(registry/ouro/lib/ouro/early-input.ts, /EARLY_ANSWER = 1000/) verify:testExists(registry/ouro/lib/ouro/early-input.test.ts::early-input > serializes the head script with its scope and defaults)
 * @claim "after replay, pressed feedback clears when the page responds or that time elapses; the action is not repeated" site/src/early-input.test.ts verify:testExists(site/src/early-input.test.ts::keepEarlyInput > keeps the pressed look until the page answers the press, or for at most its limit)
 */
function earlyInputScript(options: EarlyInputOptions & { scope?: string; patience?: number; answerWithin?: number } = {}): string {
  const scope = options.scope ?? "html";
  const patience = options.patience ?? EARLY_PATIENCE;
  const answerWithin = options.answerWithin ?? EARLY_ANSWER;
  const kept = {
    mode: options.mode ?? "fifo",
    keepText: options.keepText ?? true,
    keepPoints: options.keepPoints ?? true,
    holdFormSends: options.holdFormSends ?? true,
    nativeChoices: options.nativeChoices ?? false,
  };
  const quote = (value: unknown) => JSON.stringify(value).replace(/</g, "\\u003c");
  return `try{(${keepEarlyInput.toString()})(window,${[EARLY_CONTROLS, EARLY_POINTS, EARLY_FIELDS, scope].map(quote).join(",")},${quote(patience)},${quote(answerWithin)},${quote(kept)})}catch(e){console.error("[ouro-ui] EarlyInput: could not start. Fix: check the inline script and its scope.",e)}`;
}
