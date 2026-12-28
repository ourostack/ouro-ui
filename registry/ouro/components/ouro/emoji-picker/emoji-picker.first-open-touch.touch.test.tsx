import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { commands } from "vitest/browser";
import { EmojiPicker } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { loadSheet } from "@/registry/ouro/components/ouro/sheet/sheet-loader";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const delayed = vi.hoisted(() => {
  let release = () => {};
  const promise = new Promise<void>((resolve) => (release = resolve));
  return { promise, release: () => release() };
});

vi.mock(import("@/registry/ouro/components/ouro/emoji-picker/emoji-picker-lazy"), async (importOriginal) => {
  await delayed.promise;
  return importOriginal();
});

let root: Root | undefined;
let host: HTMLElement | undefined;

afterEach(async () => {
  delayed.release();
  await act(async () => root?.unmount());
  root = undefined;
  host?.remove();
  host = undefined;
});

it("keeps the trigger and page still while the first touch open loads, then focuses the sheet", async () => {
  await act(async () => void (await loadSheet()));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () =>
    root!.render(
      <EmojiPicker
        label="Add a reaction"
        trigger={<Button>React</Button>}
        categories={[{ label: "People", emoji: [{ emoji: "👍", name: "thumbs up" }] }]}
        onSelect={() => {}}
      />,
    ),
  );
  const trigger = host.querySelector<HTMLButtonElement>("button")!;
  const bounds = { x: trigger.offsetLeft, y: trigger.offsetTop, width: trigger.offsetWidth, height: trigger.offsetHeight };
  const pageHeight = document.body.scrollHeight;
  await commands.tap("button");

  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  expect(trigger.getAttribute("aria-busy")).toBe("true");
  expect(document.querySelector('[data-ouro="emoji-picker"]')).toBeNull();
  expect(document.activeElement).toBe(trigger);
  expect({ x: trigger.offsetLeft, y: trigger.offsetTop, width: trigger.offsetWidth, height: trigger.offsetHeight }).toEqual(bounds);
  expect(document.body.scrollHeight).toBe(pageHeight);

  await act(async () => delayed.release());
  await expect.poll(() => document.querySelector('[data-ouro="emoji-picker"]')).not.toBeNull();
  const sheet = document.querySelector<HTMLElement>('[data-ouro="sheet"]')!;
  await expect.poll(() => document.activeElement).toBe(sheet);
});
