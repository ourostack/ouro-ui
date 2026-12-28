"use client";

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";

type EmojiPickerModule = typeof import("@/registry/ouro/components/ouro/emoji-picker/emoji-picker-lazy");

let state: EmojiPickerModule | undefined;
let loading: Promise<EmojiPickerModule> | undefined;
const listeners = new Set<() => void>();

/**
 * Loads what an EmojiPicker opens, once; a failed load is forgotten, so the next call tries again. `load` is the import,
 * which a test can stand in for.
 *
 * @internal
 */
export function loadEmojiPicker(load: () => Promise<EmojiPickerModule> = () => import("@/registry/ouro/components/ouro/emoji-picker/emoji-picker-lazy")): Promise<EmojiPickerModule> {
  loading ??= load().then(
    (m) => {
      state = m;
      listeners.forEach((l) => l());
      return m;
    },
    (error: unknown) => {
      loading = undefined;
      throw error;
    },
  );
  return loading;
}

/**
 * The load a picker started, while it is on its way or once it brought the code; undefined before any load and after a
 * failed one. A test that waits for a page to settle waits on it too.
 *
 * @internal
 */
export function emojiPickerLoad(): Promise<EmojiPickerModule> | undefined {
  return loading;
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  // Stryker disable next-line ArrowFunction: React ignores a store change for an unmounted component, so a listener left behind costs memory and nothing a test can see.
  return () => void listeners.delete(l);
};

/** How long a pressed picker waits for its code before it gives up and closes. */
export const emojiPickerWaitMs = 15_000;

/**
 * What an EmojiPicker opens, fetched as soon as the picker is on the page, and whether to show it. While the picker is open
 * and the code is not here, a failed load or `emojiPickerWaitMs` calls `onFail`.
 * After a wait it is drawn closed for a frame and then opens, so it enters as it does when the code was already here.
 *
 * @internal
 */
export function useLoadedEmojiPicker(isOpen: boolean, onFail: () => void): { loaded: EmojiPickerModule | undefined; shown: boolean } {
  // Stryker disable next-line ArrowFunction: the server snapshot is read only when rendering on a server, where nothing loads.
  const loaded = useSyncExternalStore(subscribe, () => state, () => undefined);
  const waiting = isOpen && loaded === undefined;
  const failed = useRef(onFail);
  useLayoutEffect(() => {
    failed.current = onFail;
  });
  // Runs again as a wait starts and ends, so an open after a failed load tries once more.
  useEffect(() => {
    const load = loadEmojiPicker();
    if (!waiting) {
      load.catch(() => {});
      return;
    }
    let over = false;
    const fail = () => {
      if (!over) failed.current();
    };
    load.catch(fail);
    const timer = setTimeout(fail, emojiPickerWaitMs);
    return () => {
      over = true;
      // Stryker disable next-line CallExpression: a timer left running finds the wait over and does nothing.
      clearTimeout(timer);
    };
  }, [waiting]);
  const [waited, setWaited] = useState(waiting);
  if (waiting && !waited) setWaited(true);
  const entering = waited && !waiting;
  useEffect(() => {
    // Stryker disable next-line ConditionalExpression: clearing it while nothing enters changes nothing, as a wait sets it again in its render.
    if (entering) requestAnimationFrame(() => setWaited(false));
  }, [entering]);
  return { loaded, shown: isOpen && !waiting && !entering };
}

/**
 * While `waiting`, calls `onDismiss` when the person moves on: Escape, Tab, or a press anywhere. Focus an app moves does not
 * count, so a picker opened from a menu still opens after the menu hands focus back. Nor does a press that has the app point
 * the picker at another element, given by `target`: it asked for the picker there.
 *
 * @internal
 */
export function useWaitDismissal(waiting: boolean, onDismiss: () => void, target: () => Element | null | undefined): void {
  // Stryker disable next-line ObjectLiteral: the layout effect fills it before any listener reads it.
  const latest = useRef({ onDismiss, target });
  useLayoutEffect(() => {
    latest.current = { onDismiss, target };
  });
  useEffect(() => {
    if (!waiting) return;
    let pressed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onKey = (event: KeyboardEvent) => {
      // Stopped, so a dialog around the picker stays open.
      if (event.key === "Escape") event.stopPropagation();
      else if (event.key !== "Tab") return;
      latest.current.onDismiss();
    };
    const onPress = () => {
      pressed = true;
    };
    // Letting go of the press that opened the picker, as after a long press, is no new press; a click with no detail is a key's.
    // Captured, so a control that stops its clicks counts too, and then left until the click is over, so a button that toggles
    // the picker closes it itself rather than finding it closed and opening it again.
    const onClick = (event: MouseEvent) => {
      if (!pressed && event.detail !== 0) return;
      const before = latest.current.target();
      timer = setTimeout(() => {
        const now = latest.current.target();
        // One the press took away, as when it deletes the message, is no request to open elsewhere.
        if (!now || now === before) latest.current.onDismiss();
      });
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onPress, true);
    window.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      // Stryker disable next-line CallExpression,StringLiteral,BooleanLiteral: only the click listener removed below reads what this one notes, so one left behind does nothing.
      window.removeEventListener("pointerdown", onPress, true);
      window.removeEventListener("click", onClick, true);
      clearTimeout(timer);
    };
  }, [waiting]);
}
