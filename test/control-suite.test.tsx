import { afterEach, describe, expect, it } from "vitest";
import { openReopened, reopener } from "./control-suite.tsx";
import { cleanupStories, OpenerGoneError, overlayOpeners, renderStory } from "./stories.tsx";

// Regression for #2948: a MessageList moves its one shared action bar to whichever row is
// current, so the trigger a first overlayOpeners() query found can be briefly gone from the page
// (while the bar is mid-move to another row) before it lands on its row again. reopener() must
// wait for the named opener to come back instead of grabbing whatever a fresh query returns at
// the same index, which can be a different opener or none at all.

afterEach(async () => {
  await cleanupStories();
});

describe("reopener", () => {
  it("waits for a named opener that briefly leaves the page to come back", async () => {
    const host = await renderStory(() => (
      <button type="button" aria-haspopup="menu">
        Moving opener
      </button>
    ));
    // The bar leaves this row (as it does while the pointer or focus moves to another one) and
    // comes back a moment later: the opener is gone from the DOM, then present again.
    const button = host.querySelector("button")!;
    button.remove();
    setTimeout(() => host.append(button), 50);
    const opener = await reopener("control-suite-reopener-spec", host, "Moving opener", {});
    expect(opener.name).toBe("Moving opener");
  });

  it("names the opener it never finds again", async () => {
    const host = await renderStory(() => <div />);
    // short poll: an opener that is never there proves the same true negative in far less than the real-world wait.
    await expect(reopener("control-suite-reopener-spec", host, "Gone for good", {}, { timeout: 500, interval: 20 })).rejects.toThrow('"Gone for good" is no longer there to open');
  });
});

// Regression for #5485: a re-render that replaces an opener's node between the query and the press left the press
// aimed at a detached node, which Playwright waited 30 s for. The press now names it at once and the opener is found again.
function nativeButton(label: string): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.setAttribute("aria-haspopup", "dialog");
  button.textContent = label;
  return button;
}

describe("openReopened", () => {
  it("presses the opener that replaced the one the query found", async () => {
    const host = await renderStory(() => <div />);
    const first = nativeButton("Replaced opener");
    host.append(first);
    const replacement = nativeButton("Replaced opener");
    let presses = 0;
    replacement.addEventListener("click", () => {
      presses++;
      const dialog = document.createElement("div");
      dialog.setAttribute("role", "dialog");
      dialog.setAttribute("data-open", "");
      host.append(dialog);
    });
    // The page swaps the node on a frame the press is waiting through.
    requestAnimationFrame(() => first.replaceWith(replacement));
    const popup = await openReopened("control-suite-reopener-spec", host, "Replaced opener", {});
    expect(popup.getAttribute("role")).toBe("dialog");
    expect(presses).toBe(1);
  });

  it("names a detached opener at once instead of waiting out the click's timeout", async () => {
    const host = await renderStory(() => <div />);
    host.append(nativeButton("Detached opener"));
    const opener = await reopener("control-suite-reopener-spec", host, "Detached opener", {});
    opener.element?.remove();
    const started = performance.now();
    await expect(opener.open()).rejects.toBeInstanceOf(OpenerGoneError);
    expect(performance.now() - started).toBeLessThan(2000);
  });

  it("finds a replaced story opener again when it is pressed", async () => {
    const host = await renderStory(() => <div />);
    const first = nativeButton("Story opener");
    first.setAttribute("aria-haspopup", "dialog");
    host.append(first);
    const [opener] = overlayOpeners("control-suite-reopener-spec", host, {}, false);
    let presses = 0;
    const replacement = nativeButton("Story opener");
    replacement.setAttribute("aria-haspopup", "dialog");
    replacement.addEventListener("click", () => presses++);
    requestAnimationFrame(() => first.replaceWith(replacement));
    await opener!.open();
    expect(presses).toBe(1);
  });
});
