import { Activity, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { clearComposerDrafts, composerDrafts, forgetRichEditor } from "@/registry/ouro/components/ouro/composer/composer-styles";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
const hosts: HTMLElement[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  forgetRichEditor();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  // A box that leaves the page keeps its draft, so the drafts are cleared after it has.
  clearComposerDrafts();
  for (const host of hosts.splice(0)) host.remove();
});

async function render(node: ReactNode) {
  const host = document.createElement("div");
  host.style.width = "480px";
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  await act(async () => void host.querySelector('[data-ouro="composer"]')?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true })));
  const find = () => host.querySelector<HTMLElement>("[data-ouro-composer-editor][data-lexical-editor]");
  await expect.poll(find).not.toBeNull();
  return { editor: find()!, rerender: (next: ReactNode) => act(async () => root.render(next)) };
}

const rich = (props: Partial<React.ComponentProps<typeof Composer>>) => <Composer label="Message" format="rich" onSend={() => {}} {...props} />;
// A controlled box that keeps what it reports, as an app does.
function Held({ conversation, start }: { conversation: string; start: string }) {
  const [value, setValue] = useState(start);
  const [shown, setShown] = useState(conversation);
  if (shown !== conversation) {
    setShown(conversation);
    setValue(start);
  }
  return rich({ conversation, value, onValueChange: setValue });
}
const linkForm = () => document.querySelector<HTMLFormElement>("[data-ouro-composer-link]");

describe("Composer rich editor across conversations", () => {
  it.each(["switch", "hide and reveal"])("keeps an interrupted HTML paste in its own conversation through a %s", async (action) => {
    forgetRichEditor();
    const host = document.body.appendChild(document.createElement("div"));
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    const changes = vi.fn();
    const show = (conversation: string, mode: "visible" | "hidden") =>
      act(async () => root.render(<Activity mode={mode}>{rich({ conversation, onValueChange: changes })}</Activity>));
    await show("a", "visible");
    const box = host.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    box.focus();
    const data = new DataTransfer();
    data.setData("text/plain", "First");
    data.setData("text/html", "<b>First</b>");
    const runner = Reflect.get(window, "__vitest_browser_runner__");
    const load = vi.spyOn(runner, "wrapDynamicImport").mockRejectedValueOnce(new TypeError("Importing a module script failed."));
    await act(async () => void box.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true })));
    expect(load).toHaveBeenCalled();
    load.mockRestore();
    if (action === "switch") await show("b", "visible");
    else {
      await show("a", "hidden");
      await show("a", "visible");
    }
    await act(async () => void box.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
    await expect.poll(() => box.hasAttribute("data-lexical-editor")).toBe(true);
    await act(async () => {});
    if (action === "switch") {
      expect(box.textContent).toBe("");
      // The paste was reported while its own conversation was still the one shown.
      expect(changes.mock.calls).toEqual([["**First**"]]);
      await show("a", "visible");
      await expect.poll(() => box.textContent).toBe("First");
    } else {
      await expect.poll(() => box.textContent).toBe("First");
      expect(changes).toHaveBeenCalledWith("**First**");
    }
  });

  it("clears undo history when the conversation changes, so undo cannot bring back the last conversation's words", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { editor, rerender } = await render(<Held conversation="a" start="one" />);
    editor.focus();
    await userEvent.keyboard("{End}x");
    await expect.poll(() => editor.textContent).toBe("onex");
    await rerender(<Held conversation="b" start="two" />);
    await expect.poll(() => editor.textContent).toBe("two");
    editor.focus();
    await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
    await act(async () => {});
    expect(editor.textContent).toBe("two");
  });

  it("keeps undo history while the conversation stays", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { editor, rerender } = await render(<Held conversation="a" start="one" />);
    editor.focus();
    await userEvent.keyboard("{End}x");
    await expect.poll(() => editor.textContent).toBe("onex");
    await rerender(<Held conversation="a" start="one" />);
    await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
    await expect.poll(() => editor.textContent).toBe("one");
  });

  it("closes an open link popover when the conversation changes", async () => {
    const { editor, rerender } = await render(rich({ conversation: "a", defaultValue: "words" }));
    editor.focus();
    await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}");
    await act(async () => void editor.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "k", metaKey: true })));
    await expect.poll(linkForm).not.toBeNull();
    await rerender(rich({ conversation: "b", defaultValue: "words" }));
    await expect.poll(linkForm).toBeNull();
  });

  it("leaves the stored drafts alone when a controlled box changes conversation", async () => {
    function Controlled({ conversation }: { conversation: string }) {
      const [value, setValue] = useState("typed");
      return rich({ conversation, value, onValueChange: setValue });
    }
    const { rerender } = await render(<Controlled conversation="a" />);
    await rerender(<Controlled conversation="b" />);
    expect(composerDrafts.has("a")).toBe(false);
  });

  it("keeps a controlled box's own text out of the stored drafts, and an uncontrolled box after it takes the next conversation's draft", async () => {
    composerDrafts.set("b", "stored");
    const { editor, rerender } = await render(rich({ conversation: "a", value: "typed", onValueChange: () => {}, defaultValue: "own" }));
    await rerender(rich({ conversation: "b", value: "typed", onValueChange: () => {}, defaultValue: "own" }));
    expect(composerDrafts.has("a")).toBe(false);
    await rerender(rich({ conversation: "b", defaultValue: "own" }));
    await expect.poll(() => editor.textContent).toBe("stored");
  });

  it("keeps and restores the drafts of an uncontrolled box across conversations", async () => {
    const { editor, rerender } = await render(rich({ conversation: "a", defaultValue: "one" }));
    await rerender(rich({ conversation: "b", defaultValue: "two" }));
    expect(composerDrafts.get("a")).toBe("one");
    await rerender(rich({ conversation: "a", defaultValue: "two" }));
    await expect.poll(() => editor.textContent).toBe("one");
  });
});
