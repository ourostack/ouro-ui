import { afterEach, describe, expect, it, vi } from "vitest";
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

  it("names an opener the page replaces while its press is on the way, instead of waiting out the click's timeout", async () => {
    const host = await renderStory(() => <div />);
    const first = nativeButton("Swapped mid-press");
    host.append(first);
    const opener = await reopener("control-suite-reopener-spec", host, "Swapped mid-press", {});
    // The press reads the page's hit test last before it asks Playwright to click; the swap lands in the next microtask, so
    // it is always on the page before Playwright looks for the opener.
    const hitTest = document.elementFromPoint.bind(document);
    let swapped = false;
    const spy = vi.spyOn(document, "elementFromPoint").mockImplementation((x, y) => {
      const hit = hitTest(x, y);
      if (!swapped && hit === first) {
        swapped = true;
        queueMicrotask(() => first.replaceWith(nativeButton("Swapped mid-press")));
      }
      return hit;
    });
    try {
      const started = performance.now();
      await expect(opener.open()).rejects.toBeInstanceOf(OpenerGoneError);
      expect(swapped).toBe(true);
      expect(performance.now() - started).toBeLessThan(5000);
    } finally {
      spy.mockRestore();
    }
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

  it("skips a trigger inside a closing [data-ending-style] subtree instead of routing it to the keyboard", async () => {
    const host = await renderStory(() => (
      <div data-ending-style="" style={{ pointerEvents: "none", opacity: 0 }}>
        <button type="button" aria-haspopup="menu">
          More actions
        </button>
      </div>
    ));
    expect(overlayOpeners("control-suite-reopener-spec", host, {})).toEqual([]);
  });

  it("names a detached pointer-events:none opener at once instead of pressing Enter on the page", async () => {
    const host = await renderStory(() => (
      <button type="button" aria-haspopup="menu" style={{ pointerEvents: "none" }}>
        More actions
      </button>
    ));
    const opener = overlayOpeners("control-suite-reopener-spec", host, {})[0]!;
    opener.trigger?.remove();
    await expect(opener.open()).rejects.toBeInstanceOf(OpenerGoneError);
  });
});

// Regression for #5924: each test file is its own instance of stories.tsx, and Vitest finds a locator in whichever test frame
// is on the page. A press a file left behind (its opener left the page while the press was on the way) went on looking for
// its test id, and the next file's press that gave its own opener that id had the opener clicked twice.
describe("a press left behind", () => {
  it("never takes another file's opener", async () => {
    type Stories = typeof import("./stories.tsx");
    const fresh = async (name: string) => (await import(/* @vite-ignore */ `./stories.tsx?instance=${name}`)) as Stories;
    const left = await fresh("left");
    const host = await renderStory(() => <div />);
    const first = nativeButton("Left behind");
    host.append(first);
    const hitTest = document.elementFromPoint.bind(document);
    let swapped = false;
    const spy = vi.spyOn(document, "elementFromPoint").mockImplementation((x, y) => {
      const hit = hitTest(x, y);
      if (!swapped && hit === first) {
        swapped = true;
        queueMicrotask(() => first.remove());
      }
      return hit;
    });
    try {
      await expect(left.overlayOpeners("control-suite-left-behind", host, {}, false)[0]!.open()).rejects.toBeInstanceOf(left.OpenerGoneError);
    } finally {
      spy.mockRestore();
    }
    const next = await fresh("next");
    const opener = nativeButton("Next file's opener");
    let presses = 0;
    opener.addEventListener("click", () => {
      presses++;
      if (host.querySelector('[role="dialog"]')) return;
      const dialog = document.createElement("div");
      dialog.setAttribute("role", "dialog");
      dialog.setAttribute("data-open", "");
      host.append(dialog);
    });
    host.append(opener);
    await next.overlayOpeners("control-suite-left-behind", host, {}, false)[0]!.open();
    await vi.waitFor(() => {
      if (!host.querySelector('[role="dialog"]')) throw new Error("the press opened nothing");
    }, { timeout: 10_000, interval: 20 });
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    expect(presses).toBe(1);
  });
});
