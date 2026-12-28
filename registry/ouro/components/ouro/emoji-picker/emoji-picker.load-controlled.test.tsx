import { useRef, type ReactNode } from "react";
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

function Controlled({ onOpenChange }: { onOpenChange: (open: boolean) => void }) {
  const anchor = useRef<HTMLDivElement>(null);
  return (
    <>
      <div ref={anchor}>Message</div>
      <EmojiPicker label="Add a reaction" presentation="popover" open onOpenChange={onOpenChange} anchor={anchor} categories={categories} onSelect={() => {}} />
    </>
  );
}

it("asks the app to close once, through its newest handler, when a controlled picker's load fails", async () => {
  const said = watchAnnouncements();
  const lose = losable();
  const older = vi.fn();
  const newer = vi.fn();
  await render(<Controlled onOpenChange={older} />);
  await render(<Controlled onOpenChange={newer} />);
  await lose();
  await expect.poll(() => said.count(failure)).toBe(1);
  // An app that leaves it open and draws again starts no loop of loads and messages.
  await render(<Controlled onOpenChange={newer} />);
  said.stop();
  expect(older).not.toHaveBeenCalled();
  expect(newer.mock.calls).toEqual([[false]]);
  expect(said.count(failure)).toBe(1);
});

it("opens a controlled picker with its entrance once the panel arrives", async () => {
  let arrive!: () => void;
  const held = new Promise<void>((resolve) => (arrive = resolve));
  const load = loadEmojiPicker(async () => {
    await held;
    return import("@/registry/ouro/components/ouro/emoji-picker/emoji-picker-lazy");
  });
  const onOpenChange = vi.fn();
  await render(<Controlled onOpenChange={onOpenChange} />);
  expect(panel()).toBeNull();
  // Whether the popover had its starting style each time it changed: mounted open, it would first draw at rest.
  const starts: boolean[] = [];
  const watch = new MutationObserver(() => {
    if (panel()) starts.push(panel()!.closest("[data-starting-style]") !== null);
  });
  watch.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-starting-style"] });
  await act(async () => {
    arrive();
    await load;
  });
  await expect.poll(() => panel()).not.toBeNull();
  await expect.poll(() => document.querySelector("[data-starting-style]")).toBeNull();
  watch.disconnect();
  expect(starts[0]).toBe(true);
  expect(onOpenChange).not.toHaveBeenCalled();
});
