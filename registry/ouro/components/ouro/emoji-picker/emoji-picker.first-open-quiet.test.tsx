import { useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { EmojiPicker, type EmojiPickerProps } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker";
import { loadEmojiPicker } from "@/registry/ouro/components/ouro/emoji-picker/emoji-picker-loader";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// In a file of its own, because no test here lets the picker's code arrive.

let root: Root | undefined;
let host: HTMLElement | undefined;

afterEach(async () => {
  await act(async () => root?.unmount());
  root = undefined;
  host?.remove();
  host = undefined;
  document.querySelector("[data-ouro-announcer]")?.remove();
});

const picker = (props: Partial<EmojiPickerProps>) => {
  const all = { label: "Add a reaction", presentation: "popover", categories: [{ label: "People", emoji: [{ emoji: "👍", name: "thumbs up" }] }], onSelect: () => {}, ...props };
  return <EmojiPicker {...(all as EmojiPickerProps)} />;
};

/** Draws a picker whose load is held, and returns what makes that load fail. */
async function renderHeld(props: Partial<EmojiPickerProps>) {
  let fail!: () => void;
  // Nothing here handles the failure, so the picker has to.
  void loadEmojiPicker(() => new Promise((_, reject) => (fail = () => reject(new Error("offline")))));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root!.render(picker(props)));
  return () => act(async () => fail());
}

/** The region `announce` adds to the page as soon as it is called. */
const announced = () => document.querySelector("[data-ouro-announcer]") !== null;

it("handles a failed load quietly while the picker is closed", async () => {
  const unhandled = vi.fn();
  window.addEventListener("unhandledrejection", unhandled);
  onTestFinished(() => window.removeEventListener("unhandledrejection", unhandled));
  const fail = await renderHeld({ trigger: <Button>React</Button> });
  await fail();
  await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  expect(unhandled).not.toHaveBeenCalled();
  expect(announced()).toBe(false);
});

it("says nothing about a load that fails after Escape ended the wait", async () => {
  const fail = await renderHeld({ trigger: <Button>React</Button> });
  const trigger = host!.querySelector("button")!;
  await userEvent.click(trigger);
  expect(trigger.getAttribute("aria-busy")).toBe("true");
  await userEvent.keyboard("{Escape}");
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  await fail();
  expect(announced()).toBe(false);
});

it("tells the app's newest onOpenChange when a wait is dismissed or fails", async () => {
  const first = vi.fn();
  const newest = vi.fn();
  const anchor = { current: document.body };
  const fail = await renderHeld({ open: true, onOpenChange: first, anchor });
  await act(async () => root!.render(picker({ open: true, onOpenChange: newest, anchor })));
  await userEvent.keyboard("{Escape}");
  expect(newest.mock.calls).toEqual([[false]]);
  // The app kept it open, so the wait goes on until the load fails.
  await fail();
  expect(newest.mock.calls).toEqual([[false], [false]]);
  expect(first).not.toHaveBeenCalled();
  expect(announced()).toBe(true);
});

it("tells an app nothing more once the app's own button has closed the waiting picker", async () => {
  const onOpenChange = vi.fn();
  const App = () => {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button type="button" aria-pressed={open} onClick={() => setOpen(!open)}>
          Emoji
        </button>
        {picker({ open, onOpenChange, anchor: { current: document.body } })}
      </>
    );
  };
  await renderHeld({ open: false, onOpenChange, anchor: { current: document.body } });
  await act(async () => root!.render(<App />));
  const button = host!.querySelector("button")!;
  await userEvent.click(button);
  expect(button.getAttribute("aria-pressed")).toBe("true");
  await userEvent.click(button);
  expect(button.getAttribute("aria-pressed")).toBe("false");
  await userEvent.keyboard("{Escape}");
  expect(onOpenChange).not.toHaveBeenCalled();
});

it("keeps a waiting picker that several buttons share open when another of them asks for it, and lets it go on a press of the same one", async () => {
  const onOpenChange = vi.fn();
  const App = () => {
    const [open, setOpen] = useState(false);
    const anchor = useRef<HTMLElement>(null);
    const ask = (button: HTMLElement) => {
      anchor.current = button;
      setOpen(true);
    };
    return (
      <>
        <button type="button" onClick={(event) => ask(event.currentTarget)}>
          React to the first
        </button>
        <button type="button" onClick={(event) => ask(event.currentTarget)}>
          React to the second
        </button>
        {picker({ open, onOpenChange, anchor })}
      </>
    );
  };
  await renderHeld({ open: false, onOpenChange, anchor: { current: document.body } });
  await act(async () => root!.render(<App />));
  const [first, second] = host!.querySelectorAll("button") as unknown as [HTMLButtonElement, HTMLButtonElement];
  await userEvent.click(first);
  await userEvent.click(second);
  // Set after the click's own dismissal would have been, so it runs after it.
  await new Promise((resolve) => setTimeout(resolve));
  expect(onOpenChange).not.toHaveBeenCalled();
  await userEvent.click(second);
  await expect.poll(() => onOpenChange.mock.calls).toEqual([[false]]);
});

it("ends the wait when the press takes the picker's anchor away, or there is none", async () => {
  const onOpenChange = vi.fn();
  const App = () => {
    const [deleted, setDeleted] = useState(false);
    const anchor = useRef<HTMLParagraphElement>(null);
    return (
      <>
        {!deleted && <p ref={anchor}>Lunch?</p>}
        <button type="button" onClick={() => setDeleted(true)}>
          Delete
        </button>
        {picker({ open: true, onOpenChange, anchor })}
      </>
    );
  };
  await renderHeld({ open: false, onOpenChange, anchor: { current: document.body } });
  await act(async () => root!.render(<App />));
  await userEvent.click(host!.querySelector("button")!);
  await expect.poll(() => onOpenChange.mock.calls).toEqual([[false]]);
  expect(host!.querySelector("p")).toBeNull();

  // The types ask for an anchor; an app without them can leave it out.
  await act(async () => root!.render(picker({ open: true, onOpenChange })));
  await userEvent.click(document.body);
  await expect.poll(() => onOpenChange.mock.calls).toEqual([[false], [false]]);
});
