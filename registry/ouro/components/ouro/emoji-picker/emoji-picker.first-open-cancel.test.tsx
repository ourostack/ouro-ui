import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { EmojiPicker } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker";
import { loadEmojiPicker, useWaitDismissal } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker-loader";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";
import { watchAnnouncements } from "@/registry/ouro/lib/ouro/testing/announcements";

// In a file of its own, so the picker's code is not here until this test lets it arrive.

let root: Root | undefined;
let host: HTMLElement | undefined;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  host?.remove();
  host = undefined;
});

const panel = () => document.querySelector('[data-ouro="emoji-picker"]');
async function render(after?: ReactNode) {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () =>
    root!.render(
      <>
        <EmojiPicker
          label="Add a reaction"
          trigger={<Button>React</Button>}
          presentation="popover"
          categories={[{ label: "People", emoji: [{ emoji: "👍", name: "thumbs up" }] }]}
          onSelect={() => {}}
        />
        {after}
      </>,
    ),
  );
  return host.querySelector<HTMLButtonElement>("button")!;
}

it("gives up the wait with Escape, Tab or a press elsewhere, and opens nothing when the panel arrives", async () => {
  let arrive!: () => void;
  const held = new Promise<void>((resolve) => (arrive = resolve));
  const load = loadEmojiPicker(async () => {
    await held;
    return import("@/registry/ouro/components/ouro/emoji-picker/emoji-picker-lazy");
  });
  const announcements = watchAnnouncements();
  const outerKey = vi.fn();
  const trigger = await render(<input aria-label="Reply" />);
  const reply = host!.querySelector("input")!;
  host!.addEventListener("keydown", outerKey);

  await userEvent.click(trigger);
  expect(trigger.getAttribute("aria-busy")).toBe("true");
  await userEvent.keyboard("a");
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  expect(outerKey).toHaveBeenCalledTimes(1);
  await userEvent.keyboard("{Escape}");
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(trigger);
  // A dialog around the picker never hears that Escape, so it stays open.
  expect(outerKey).toHaveBeenCalledTimes(1);

  await userEvent.click(trigger);
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  await pressTab();
  expect(trigger.getAttribute("aria-expanded")).toBe("false");

  await userEvent.click(trigger);
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  await userEvent.click(trigger);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");

  // Safari gives a pressed button no focus, so moving on from it takes focus from nothing.
  await userEvent.click(trigger);
  await act(async () => trigger.blur());
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  await userEvent.click(reply);
  await expect.poll(() => trigger.getAttribute("aria-expanded")).toBe("false");

  arrive();
  await act(async () => void (await load));
  await act(async () => void (await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))));
  expect(panel()).toBeNull();
  expect(document.activeElement).toBe(reply);
  expect(announcements.changes).toEqual([]);
  announcements.stop();

  // With the panel here, a press in it no longer closes the picker.
  await userEvent.click(trigger);
  await expect.poll(() => panel()?.contains(document.activeElement)).toBe(true);
  await userEvent.click(panel()!.querySelector("input")!);
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
});

function Wait({ waiting }: { waiting: boolean }) {
  useWaitDismissal(waiting, () => {}, () => null);
  return null;
}

it("takes every window listener off when a wait ends or its picker goes away", async () => {
  const listening = new Map<string, Set<unknown>>();
  const at = (type: string, options: unknown) => {
    const capture = typeof options === "object" ? !!(options as AddEventListenerOptions | null)?.capture : !!options;
    const key = `${type} ${capture}`;
    return listening.get(key) ?? listening.set(key, new Set()).get(key)!;
  };
  const { addEventListener, removeEventListener } = window;
  const add = vi.spyOn(window, "addEventListener").mockImplementation((type: string, listener: unknown, options?: unknown) => {
    at(type, options).add(listener);
    addEventListener.call(window, type, listener as EventListener, options as boolean);
  });
  const remove = vi.spyOn(window, "removeEventListener").mockImplementation((type: string, listener: unknown, options?: unknown) => {
    at(type, options).delete(listener);
    removeEventListener.call(window, type, listener as EventListener, options as boolean);
  });
  const counts = () => ["keydown", "pointerdown", "click"].map((type) => at(type, true).size);
  try {
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
    await act(async () => root!.render(<Wait waiting={false} />));
    const before = counts();
    const during = before.map((count) => count + 1);

    await act(async () => root!.render(<Wait waiting />));
    expect(counts()).toEqual(during);
    await act(async () => root!.render(<Wait waiting={false} />));
    expect(counts()).toEqual(before);

    await act(async () => root!.render(<Wait waiting />));
    expect(counts()).toEqual(during);
    await act(async () => root!.unmount());
    root = undefined;
    expect(counts()).toEqual(before);
  } finally {
    add.mockRestore();
    remove.mockRestore();
  }
});
