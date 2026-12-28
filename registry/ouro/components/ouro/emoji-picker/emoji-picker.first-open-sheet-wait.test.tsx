import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { EmojiPicker } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker";
import { loadEmojiPicker } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker-loader";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { loadSheet } from "@/registry/ouro/components/ouro/sheet/sheet-loader";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

let root: Root | undefined;
let host: HTMLElement | undefined;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  host?.remove();
  host = undefined;
});

it("keeps the trigger busy until the explicitly requested sheet can open, and gives up with Escape", async () => {
  // The panel is here, so only the sheet keeps the picker waiting.
  await loadEmojiPicker();
  let arrive: () => void = () => {};
  const held = new Promise<void>((resolve) => (arrive = resolve));
  const sheetLoad = loadSheet(async () => {
    await held;
    return import("@/registry/ouro/components/ouro/sheet/sheet");
  });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () =>
    root!.render(
      <EmojiPicker
        label="Add a reaction"
        trigger={<Button>React</Button>}
        presentation="sheet"
        categories={[{ label: "People", emoji: [{ emoji: "👍", name: "thumbs up" }] }]}
        onSelect={() => {}}
      />,
    ),
  );
  const trigger = host.querySelector<HTMLButtonElement>("button")!;
  await act(async () => trigger.click());
  await expect.poll(() => trigger.getAttribute("aria-busy")).toBe("true");
  expect(document.querySelector('[data-ouro="sheet"]')).toBeNull();
  await userEvent.keyboard("{Escape}");
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  await act(async () => trigger.click());
  await expect.poll(() => trigger.getAttribute("aria-busy")).toBe("true");

  await act(async () => {
    arrive();
    await sheetLoad;
  });
  await expect.poll(() => document.querySelector('[data-ouro="emoji-picker"]')).not.toBeNull();
  expect(document.querySelector('[data-ouro="sheet"]')).not.toBeNull();
  expect(trigger.hasAttribute("aria-busy")).toBe(false);
});
