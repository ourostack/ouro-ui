"use client";

import { useSyncExternalStore } from "react";

const KEYBOARD = 150;
const keyless = new Set(["button", "checkbox", "color", "file", "hidden", "image", "radio", "range", "reset", "submit"]);

function typing(): boolean {
  const field = document.activeElement;
  if (field instanceof HTMLTextAreaElement) return !field.readOnly;
  if (field instanceof HTMLInputElement) return !field.readOnly && !keyless.has(field.type);
  return field instanceof HTMLElement && field.isContentEditable;
}

let layout = { width: 0, height: 0 };

function keyboardUp(): boolean {
  const viewport = window.visualViewport;
  const field = matchMedia("(pointer: coarse)").matches && typing();
  if (viewport === null) return field;
  if (innerHeight - viewport.height * viewport.scale > KEYBOARD) return true;
  if (innerWidth === layout.width) layout.height = Math.max(layout.height, innerHeight);
  else layout = { width: innerWidth, height: innerHeight };
  return field && layout.height - innerHeight > KEYBOARD;
}

let keyboard: boolean | undefined;
let listening = 0;

function read(): boolean {
  if (listening === 0) return keyboardUp();
  keyboard ??= keyboardUp();
  return keyboard;
}

function subscribe(listener: () => void): () => void {
  listening += 1;
  const changed = () => {
    keyboard = undefined;
    listener();
  };
  const left = (event: FocusEvent) => {
    if (event.relatedTarget === null) changed();
  };
  const viewport = window.visualViewport;
  viewport?.addEventListener("resize", changed);
  document.addEventListener("focusin", changed);
  document.addEventListener("focusout", left);
  return () => {
    viewport?.removeEventListener("resize", changed);
    document.removeEventListener("focusin", changed);
    document.removeEventListener("focusout", left);
    listening -= 1;
    if (listening === 0) keyboard = undefined;
  };
}

const serverFalse = () => false;

/** Whether a software keyboard covers or resizes the screen, rather than a pinch zoom. @internal */
export function useScreenKeyboard(): boolean {
  return useSyncExternalStore(subscribe, read, serverFalse);
}
