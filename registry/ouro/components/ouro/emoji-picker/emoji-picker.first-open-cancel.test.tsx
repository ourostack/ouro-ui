import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { EmojiPicker } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker";
import { loadEmojiPicker } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker-loader";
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
