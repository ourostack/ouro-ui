import { useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { EmojiPicker } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker";
import { loadEmojiPicker } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker-loader";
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

function Controlled() {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button ref={anchor} aria-expanded={open} onClick={() => setOpen(!open)}>
        React
      </button>
      <input aria-label="Reply" />
      <EmojiPicker
        label="Add a reaction"
        open={open}
        onOpenChange={setOpen}
        anchor={anchor}
        presentation="popover"
        categories={[{ label: "People", emoji: [{ emoji: "👍", name: "thumbs up" }] }]}
        onSelect={() => {}}
      />
    </>
  );
}

it("lets a controlled picker's wait go when the person presses elsewhere or its button again, and keeps it when the app moves focus", async () => {
  let arrive!: () => void;
  const held = new Promise<void>((resolve) => (arrive = resolve));
  const load = loadEmojiPicker(async () => {
    await held;
    return import("@/registry/ouro/components/ouro/emoji-picker/emoji-picker-lazy");
  });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root!.render(<Controlled />));
  const button = host.querySelector("button")!;
  const reply = host.querySelector("input")!;

  await userEvent.click(button);
  expect(button.getAttribute("aria-expanded")).toBe("true");
  await userEvent.click(reply);
  expect(button.getAttribute("aria-expanded")).toBe("false");

  await userEvent.click(button);
  await userEvent.click(button);
  expect(button.getAttribute("aria-expanded")).toBe("false");

  // As a menu does when it closes behind the item that opened the picker.
  await userEvent.click(button);
  await act(async () => reply.focus());
  expect(button.getAttribute("aria-expanded")).toBe("true");

  arrive();
  await act(async () => void (await load));
  await expect.poll(() => panel()?.contains(document.activeElement)).toBe(true);
});
