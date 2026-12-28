import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it } from "vitest";
import { EmojiPicker } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker";
import { loadEmojiPicker } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker-loader";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { watchAnnouncements } from "@/registry/ouro/lib/ouro/testing/announcements";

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

it("closes and says so when the panel can't be fetched, then opens on the next press", async () => {
  let fail!: () => void;
  const load = loadEmojiPicker(() => new Promise((_, reject) => (fail = () => reject(new Error("offline")))));
  load.catch(() => {});
  const announcements = watchAnnouncements();
  const trigger = await render();
  await act(async () => trigger.click());
  expect(trigger.getAttribute("aria-busy")).toBe("true");

  await act(async () => fail());
  await expect.poll(() => trigger.getAttribute("aria-expanded")).toBe("false");
  expect(trigger.hasAttribute("aria-busy")).toBe(false);
  await expect.poll(() => announcements.count("The emoji couldn't load. Try again, or reload the page.")).toBe(1);
  announcements.stop();

  await act(async () => trigger.click());
  await expect.poll(panel).not.toBeNull();
});
