"use client";

import { useEffect, useSyncExternalStore } from "react";

type EmojiPickerModule = typeof import("@/registry/ouro/components/ouro/emoji-picker/emoji-picker-lazy");

let state: EmojiPickerModule | false | undefined;
let loading: Promise<EmojiPickerModule> | undefined;
let generation = 0;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/**
 * Loads the emoji picker panel once; a failed or stalled load is forgotten so the next open can retry.
 *
 * @internal
 */
function loadEmojiPicker(
  load: () => Promise<EmojiPickerModule> = () => import("@/registry/ouro/components/ouro/emoji-picker/emoji-picker-lazy"),
): Promise<EmojiPickerModule> {
  if (loading !== undefined) return loading;
  if (state) return Promise.resolve(state);

  state = undefined;
  notify();
  const attempt = ++generation;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const request = new Promise<EmojiPickerModule>((resolve, reject) => {
    timer = setTimeout(() => reject(new Error("EmojiPicker panel load timed out")), 15_000);
    Promise.resolve().then(load).then(resolve, reject);
  });
  loading = request.then(
    (module) => {
      if (attempt === generation) {
        state = module;
        loading = undefined;
        notify();
      }
      return module;
    },
    (error: unknown) => {
      if (attempt === generation) {
        state = false;
        loading = undefined;
        notify();
      }
      throw error;
    },
  ).finally(() => {
    if (timer !== undefined) clearTimeout(timer);
  });
  return loading;
}

/**
 * The panel module and whether its last requested load failed.
 *
 * @internal
 */
export function useLoadedEmojiPicker(wanted: boolean): { module: EmojiPickerModule | undefined; failed: boolean } {
  const current = useSyncExternalStore(subscribe, () => state, () => undefined);
  useEffect(() => {
    if (wanted) loadEmojiPicker().catch(() => {});
  }, [wanted]);
  return { module: current || undefined, failed: current === false };
}
