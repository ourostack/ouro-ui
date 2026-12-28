import { type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { EmojiPicker } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker";
import { emojiPickerLoad, loadEmojiPicker } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker-loader";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { watchAnnouncements } from "@/registry/ouro/lib/ouro/testing/announcements";

// In a file of its own: the panel's code loads once a page, so only the last test here lets it arrive.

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

const picker = <EmojiPicker label="Add a reaction" trigger={<Button>React</Button>} categories={categories} onSelect={() => {}} />;

it("counts a load that stalls as failed, so the next call can try again", async () => {
  vi.useFakeTimers();
  const stalled = loadEmojiPicker(() => new Promise(() => {}));
  const lost = expect(stalled).rejects.toThrow("EmojiPicker's panel took too long to load");
  expect(emojiPickerLoad()).toBe(stalled);
  await vi.advanceTimersByTimeAsync(15_000);
  await lost;
  expect(emojiPickerLoad()).toBeUndefined();
});

it("says nothing when the load fails after the person closed the picker again", async () => {
  const said = watchAnnouncements();
  const lose = losable();
  await render(picker);
  await act(async () => trigger().click());
  expect(trigger().getAttribute("aria-busy")).toBe("true");
  await act(async () => trigger().click());
  expect(trigger().getAttribute("aria-expanded")).toBe("false");
  expect(trigger().hasAttribute("aria-busy")).toBe(false);
  await lose();
  const lostAt = performance.now();
  // The announcer writes each message in turn after a short wait, so a load that spoke would show by now.
  await expect.poll(() => performance.now() - lostAt).toBeGreaterThan(200);
  said.stop();
  expect(said.count(failure)).toBe(0);
});

it("starts to load the panel when the picker mounts, before anyone opens it", async () => {
  expect(emojiPickerLoad()).toBeUndefined();
  await render(picker);
  expect(emojiPickerLoad()).toBeDefined();
  await act(async () => void (await emojiPickerLoad()));
  expect(panel()).toBeNull();
  await act(async () => trigger().click());
  expect(panel()).not.toBeNull();
  expect(trigger().hasAttribute("aria-busy")).toBe(false);
});
