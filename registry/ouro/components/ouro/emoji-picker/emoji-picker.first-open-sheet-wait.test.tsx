import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { EmojiPicker } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker";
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

it("keeps the trigger busy until the explicitly requested sheet can open", async () => {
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

  await act(async () => {
    arrive();
    await sheetLoad;
  });
  await expect.poll(() => document.querySelector('[data-ouro="emoji-picker"]')).not.toBeNull();
  expect(document.querySelector('[data-ouro="sheet"]')).not.toBeNull();
  expect(trigger.hasAttribute("aria-busy")).toBe(false);
});
