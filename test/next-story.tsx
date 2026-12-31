import type { ComponentType } from "react";
import { cleanupStories } from "./stories.tsx";

// What a check still running after its test has ended does to the next test's story (#7836).

/**
 * Ends the story on the page, as a test that runs out of time does, and puts the next one there: a popup open with
 * focus in it. `done` takes it away and says what was done to it: keys, presses, moves of focus, and changes to the
 * root's `--spacing`.
 */
export function nextStory(): { done: () => Promise<string[]> } {
  const closed = cleanupStories();
  const popup = document.createElement("div");
  popup.setAttribute("role", "menu");
  popup.setAttribute("aria-label", "Next");
  popup.setAttribute("data-open", "");
  const buttons = ["One", "Two"].map((name) => Object.assign(document.createElement("button"), { type: "button", textContent: name }));
  popup.append(...buttons);
  document.body.append(popup);
  buttons[0]!.focus();
  const done: string[] = [];
  const kinds = ["keydown", "pointerdown", "focusin", "focusout"];
  const note = (event: Event) => {
    done.push(event instanceof KeyboardEvent ? `${event.type} ${event.key}` : event.type);
    // As a popup does, so a run that closes it goes on instead of waiting for that until this test runs out of time.
    if (event instanceof KeyboardEvent && event.key === "Escape") popup.removeAttribute("data-open");
  };
  for (const kind of kinds) document.addEventListener(kind, note, true);
  const root = document.documentElement;
  let spacing = root.style.getPropertyValue("--spacing");
  const styled = new MutationObserver(() => {
    const now = root.style.getPropertyValue("--spacing");
    if (now !== spacing) done.push(`--spacing ${now}`);
    spacing = now;
  });
  styled.observe(root, { attributes: true, attributeFilter: ["style"] });
  return {
    done: async () => {
      for (const kind of kinds) document.removeEventListener(kind, note, true);
      styled.disconnect();
      await closed;
      popup.remove();
      return done;
    },
  };
}

/**
 * Runs a check whose test ends when `end` is called, and says whether the page was then given to the next test while
 * the check still ran, or with a story of the check's left on it. Empty when neither happened.
 */
export async function pageHandedOver(check: (end: () => void) => Promise<unknown>): Promise<string[]> {
  let stopped = false;
  let handed: Promise<string[]> | undefined;
  const end = () => {
    handed ??= cleanupStories().then(() => [
      ...(stopped ? [] : ["the check was still running"]),
      ...(document.querySelector("[data-story-host], [data-story-page]") ? ["a story of the check's was left"] : []),
    ]);
  };
  try {
    await check(end);
  } finally {
    stopped = true;
    await handed;
  }
  if (!handed) throw new Error("the check never came to where its test ends");
  return handed;
}

/** {@link pageHandedOver} for a check whose test ends as its menu's trigger is pressed. */
export const handedOverOnPress = (check: (Story: ComponentType) => Promise<unknown>): Promise<string[]> =>
  pageHandedOver((end) => check(() => <button type="button" aria-haspopup="menu" onClick={() => queueMicrotask(end)}>Open</button>));

/** Runs a check on a story whose test ends as its menu's trigger is pressed, and resolves to what the run then did to the next one. */
export async function doneToNextStory(check: (Story: ComponentType) => Promise<unknown>): Promise<string[]> {
  let next: ReturnType<typeof nextStory> | undefined;
  // After the press's own handlers, so the story isn't unmounted from inside one.
  const end = () => queueMicrotask(() => (next ??= nextStory()));
  try {
    await check(() => <button type="button" aria-haspopup="menu" onClick={end}>Open</button>);
    if (!next) throw new Error("the check never pressed the story's trigger, so its test never ended");
    return await next.done();
  } finally {
    await next?.done();
  }
}
