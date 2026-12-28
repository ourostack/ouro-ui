import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { EmojiPicker } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker";
import { Button } from "@/registry/ouro/components/ouro/button/button";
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

it("keeps the trigger and page still while the first pointer open loads, then focuses search", async () => {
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
  const trigger = host.querySelector<HTMLButtonElement>("button")!;
  // Its place in the layout: a pressed button is still growing back to its size just after the click, which moves nothing else.
  const place = () => [trigger.offsetLeft, trigger.offsetTop, trigger.offsetWidth, trigger.offsetHeight];
  const before = place();
  const pageHeight = document.body.scrollHeight;
  await userEvent.click(trigger);

  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  expect(trigger.getAttribute("aria-busy")).toBe("true");
  expect(document.querySelector('[data-ouro="emoji-picker"]')).toBeNull();
  expect(document.activeElement).toBe(trigger);
  expect(place()).toEqual(before);
  expect(document.body.scrollHeight).toBe(pageHeight);

  // Whether the surface had its starting style when it first drew: mounted open, it would first draw at rest, with no entrance.
  const starts: boolean[] = [];
  const watch = new MutationObserver(() => {
    const surface = document.querySelector('[data-ouro="popover"]');
    if (surface) starts.push(surface.hasAttribute("data-starting-style"));
  });
  watch.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-starting-style"] });
  await act(async () => delayed.release());
  await expect.poll(() => document.activeElement?.matches('[data-ouro="emoji-picker"] input[type="search"]')).toBe(true);
  watch.disconnect();
  expect(starts[0]).toBe(true);
  expect(trigger.hasAttribute("aria-busy")).toBe(false);
});
