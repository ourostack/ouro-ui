import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { EmojiPicker, type EmojiPickerEmoji } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { loadSheet } from "@/registry/ouro/components/ouro/sheet/sheet-loader";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// Runs in Chromium and WebKit. This file imports no sheet itself, so the sheet's code arrives only through sheet-loader.ts,
// as it does in an app whose first load leaves it out.

let root: Root | undefined;
let host: HTMLElement | undefined;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  host?.remove();
  host = undefined;
  await page.viewport(1280, 800);
});

const people: EmojiPickerEmoji[] = [
  { emoji: "👍", name: "thumbs up", skinTones: true },
  { emoji: "👋", name: "waving hand", skinTones: true },
];

async function render() {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root!.render(<EmojiPicker label="Add a reaction" trigger={<Button>React</Button>} categories={[{ label: "People", emoji: people }]} onSelect={() => {}} />));
}

const trigger = () => host!.querySelector<HTMLButtonElement>("button")!;
const presentation = () => document.querySelector<HTMLElement>("[data-ouro-presentation]")?.dataset.ouroPresentation;
const skinTone = () => document.querySelector<HTMLButtonElement>('[data-ouro-control="emoji-picker"][data-ouro-part="skin-tone"]');

describe("EmojiPicker tapped before the sheet's code is here", () => {
  it("opens its panel as a sheet, preview row and all, when the code arrives within the wait", async () => {
    let arrive: () => void = () => {};
    const held = new Promise<void>((resolve) => (arrive = resolve));
    const first = loadSheet(async () => {
      await held;
      return import("@/registry/ouro/components/ouro/sheet/sheet");
    });
    await page.viewport(390, 844);
    await render();
    await act(async () => trigger().click());
    expect(presentation()).toBeUndefined();
    await act(async () => {
      arrive();
      await first;
    });
    await expect.poll(() => presentation()).toBe("sheet");
    expect(document.querySelector('[data-slot="emoji-picker-preview-text"]')).not.toBeNull();
  });
});
