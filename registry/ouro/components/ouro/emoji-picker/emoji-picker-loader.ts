"use client";

import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from "react";

type EmojiPickerModule = typeof import("@/registry/ouro/components/ouro/emoji-picker/emoji-picker-lazy");

let state: EmojiPickerModule | undefined;
let loading: Promise<EmojiPickerModule> | undefined;
const listeners = new Set<() => void>();

/** How long a load may take before it counts as failed, so a picker opened on a stalled connection doesn't stay busy. */
const loadLimitMs = 15_000;

/**
 * Loads the emoji picker's panel once; a failed or stalled load is forgotten so the next call tries again. `load` is the
 * import, which a test can stand in for.
 *
 * @internal
 */
export function loadEmojiPicker(
  load: () => Promise<EmojiPickerModule> = () => import("@/registry/ouro/components/ouro/emoji-picker/emoji-picker-lazy"),
): Promise<EmojiPickerModule> {
  loading ??= new Promise<EmojiPickerModule>((resolve, reject) => {
    setTimeout(() => reject(new Error("EmojiPicker's panel took too long to load")), loadLimitMs);
    load().then(resolve, reject);
  }).then(
    (module) => {
      state = module;
      listeners.forEach((listener) => listener());
      return module;
    },
    (error: unknown) => {
      loading = undefined;
      throw error;
    },
  );
  return loading;
}

/**
 * The load `loadEmojiPicker` started, while it is on its way or once it brought the panel; undefined before any load and
 * after a failed one. A test that waits for a page to settle waits on it too.
 *
 * @internal
 */
export function emojiPickerLoad(): Promise<EmojiPickerModule> | undefined {
  return loading;
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  // Stryker disable next-line ArrowFunction: React ignores a store change for an unmounted component, so a listener left behind costs memory and nothing a test can see.
  return () => void listeners.delete(listener);
};

/**
 * The panel's module once it is here. It starts to load when the picker mounts, so it is usually here before a person
 * opens it, and loads again on an open after a failure. `onLost` runs when the load an open is waiting for fails.
 *
 * @internal
 */
export function useLoadedEmojiPicker(isOpen: boolean, onLost: () => void): EmojiPickerModule | undefined {
  // Stryker disable next-line ArrowFunction: the server snapshot is read only when rendering on a server, where nothing loads.
  const module = useSyncExternalStore(subscribe, () => state, () => undefined);
  const latestOnLost = useRef(onLost);
  useLayoutEffect(() => {
    latestOnLost.current = onLost;
  });
  useEffect(() => {
    let waiting = isOpen;
    loadEmojiPicker().catch(() => {
      if (waiting) latestOnLost.current();
    });
    return () => {
      waiting = false;
    };
  }, [isOpen]);
  return module;
}
