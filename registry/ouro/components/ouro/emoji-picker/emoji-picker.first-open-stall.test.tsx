import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { EmojiPicker } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker";
import { emojiPickerWaitMs, loadEmojiPicker } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker-loader";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { watchAnnouncements } from "@/registry/ouro/lib/ouro/testing/announcements";

// In a file of its own, so the picker's code is not here until this test lets it arrive.

let root: Root | undefined;
let host: HTMLElement | undefined;

afterEach(async () => {
  vi.useRealTimers();
  await act(async () => root?.unmount());
  root = undefined;
  host?.remove();
  host = undefined;
});

const panel = () => document.querySelector('[data-ouro="emoji-picker"]');
async function render() {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () =>
    root!.render(
      <EmojiPicker
        label="Add a reaction"
        trigger={<Button>React</Button>}
        presentation="popover"
        categories={[{ label: "People", emoji: [{ emoji: "👍", name: "thumbs up" }] }]}
        onSelect={() => {}}
      />,
    ),
  );
  return host.querySelector<HTMLButtonElement>("button")!;
}

it("closes and says so when the panel is still on its way after the longest wait", async () => {
  void loadEmojiPicker(() => new Promise(() => {}));
  const announcements = watchAnnouncements();
  const trigger = await render();
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  await act(async () => trigger.click());
  await act(async () => vi.advanceTimersByTime(emojiPickerWaitMs - 1));
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  await act(async () => vi.advanceTimersByTime(1));
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  await act(async () => vi.advanceTimersByTime(1000));
  vi.useRealTimers();
  await expect.poll(() => announcements.count("The emoji couldn't load. Try again.")).toBe(1);
  announcements.stop();
});
