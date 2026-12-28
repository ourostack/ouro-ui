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
 * and the code is not here, Escape calls `onGiveUp(false)`, and a failed load or `emojiPickerWaitMs` calls `onGiveUp(true)`.
 * After a wait it is drawn closed for a frame and then opens, so it enters as it does when the code was already here.
 *
 * @internal
 */
export function useLoadedEmojiPicker(isOpen: boolean, onGiveUp: (failed: boolean) => void): { loaded: EmojiPickerModule | undefined; shown: boolean } {
  // Stryker disable next-line ArrowFunction: the server snapshot is read only when rendering on a server, where nothing loads.
  const loaded = useSyncExternalStore(subscribe, () => state, () => undefined);
  const waiting = isOpen && loaded === undefined;
  const giveUp = useRef(onGiveUp);
  useLayoutEffect(() => {
    giveUp.current = onGiveUp;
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
      if (!over) giveUp.current(true);
    };
    // Captured and stopped, so Escape gives up the wait and leaves a dialog around the picker open.
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      giveUp.current(false);
    };
    load.catch(fail);
    const timer = setTimeout(fail, emojiPickerWaitMs);
    window.addEventListener("keydown", onKey, true);
    return () => {
      over = true;
      clearTimeout(timer);
      window.removeEventListener("keydown", onKey, true);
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
