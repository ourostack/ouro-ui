import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { EmojiPicker } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker";
import { emojiPickerLoad } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker-loader";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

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

it("EmojiPicker's panel is fetched once the picker is on the page, before any press", async () => {
  expect(emojiPickerLoad()).toBeUndefined();
  const trigger = await render();
  expect(emojiPickerLoad()).toBeDefined();
  await act(async () => void (await emojiPickerLoad()));
  expect(panel()).toBeNull();
  await act(async () => trigger.click());
  expect(trigger.hasAttribute("aria-busy")).toBe(false);
  expect(panel()).not.toBeNull();
});
