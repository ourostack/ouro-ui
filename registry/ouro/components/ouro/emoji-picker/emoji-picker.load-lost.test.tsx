import { type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { EmojiPicker } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker";
import { loadEmojiPicker } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker-loader";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { watchAnnouncements } from "@/registry/ouro/lib/ouro/testing/announcements";

let root: Root | undefined;
let host: HTMLElement | undefined;

afterEach(async () => {
  vi.useRealTimers();
  await act(async () => root?.unmount());
  root = undefined;
  host?.remove();
  host = undefined;
});

const categories = [{ label: "People", emoji: [{ emoji: "👍", name: "thumbs up" }] }];
const failure = "EmojiPicker couldn't load. Try opening it again.";
const panel = () => document.querySelector('[data-ouro="emoji-picker"]');
const trigger = () => host!.querySelector<HTMLButtonElement>("button")!;

async function render(node: ReactNode) {
  if (!root) {
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
  }
  await act(async () => root!.render(node));
}

/** A load that fails when the test says so. */
function losable() {
  let lose!: () => void;
  const load = loadEmojiPicker(() => new Promise((_, reject) => (lose = () => reject(new Error("offline")))));
  return () =>
    act(async () => {
      lose();
      await load.catch(() => undefined);
    });
}

it("closes and says so once when the load an open waits for fails, then opens on the next press", async () => {
  const said = watchAnnouncements();
  const lose = losable();
  await render(<EmojiPicker label="Add a reaction" trigger={<Button>React</Button>} categories={categories} onSelect={() => {}} />);
  await act(async () => trigger().click());
  expect(trigger().getAttribute("aria-busy")).toBe("true");
  await lose();
  expect(trigger().getAttribute("aria-expanded")).toBe("false");
  expect(trigger().hasAttribute("aria-busy")).toBe(false);
  await expect.poll(() => said.count(failure)).toBe(1);
  await act(async () => trigger().click());
  await expect.poll(() => panel()).not.toBeNull();
  expect(trigger().getAttribute("aria-expanded")).toBe("true");
  said.stop();
  expect(said.count(failure)).toBe(1);
});
