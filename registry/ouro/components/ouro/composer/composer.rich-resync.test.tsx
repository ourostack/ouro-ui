import { useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { forgetRichEditor } from "@/registry/ouro/components/ouro/composer/composer-styles";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

type Control = HTMLElement & { value: string; selectionStart: number; selectionEnd: number; setSelectionRange: (start: number, end: number) => void };

const roots: Root[] = [];
const hosts: HTMLElement[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  forgetRichEditor();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const host of hosts.splice(0)) host.remove();
});

// A controlled box that keeps what it reports, as an app does, and takes a new draft as an app restoring a saved one would.
function Held({ conversation = "a", draft }: { conversation?: string; draft: string }) {
  const [value, setValue] = useState(draft);
  const [shown, setShown] = useState(draft);
  if (shown !== draft) {
    setShown(draft);
    setValue(draft);
  }
  return <Composer label="Message" format="rich" conversation={conversation} value={value} onValueChange={setValue} onSend={() => {}} />;
}

async function render(node: ReactNode) {
  const host = document.createElement("div");
  host.style.width = "480px";
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  await act(async () => void host.querySelector('[data-ouro="composer"]')?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true })));
  const find = () => host.querySelector<Control>("[data-ouro-composer-editor][data-lexical-editor]");
  await expect.poll(find).not.toBeNull();
  return { host, root, editor: find()! };
}

// The box writes "a * b c" back without the escape; a saved draft can hold it escaped, which reads as the same words.
const own = "a * b c";
const escaped = "a \\* b c";

// Focus puts the caret at the end a microtask later, so the place is set after that has run.
async function caretAt(editor: Control, start: number, end = start) {
  await act(async () => editor.focus());
  await act(async () => editor.setSelectionRange(start, end));
  await expect.poll(() => [editor.selectionStart, editor.selectionEnd]).toEqual([start, end]);
}

describe("Composer rich editor value read back as the same words", () => {
  it("keeps the caret where the person had it when the app sets the same words in other Markdown", async () => {
    const { root, editor } = await render(<Held draft={own} />);
    await caretAt(editor, 2);
    await act(async () => root.render(<Held draft={escaped} />));
    expect(editor.textContent).toBe(own);
    expect([editor.selectionStart, editor.selectionEnd]).toEqual([2, 2]);
    await userEvent.keyboard("x");
    await expect.poll(() => editor.textContent).toBe("a x* b c");
  });

  it("keeps a selection the person made when the app sets the same words in other Markdown", async () => {
    const { root, editor } = await render(<Held draft={own} />);
    await caretAt(editor, 2, 5);
    await act(async () => root.render(<Held draft={escaped} />));
    expect([editor.selectionStart, editor.selectionEnd]).toEqual([2, 5]);
  });

  it("puts the caret at the end when the app sets other words", async () => {
    const { root, editor } = await render(<Held draft={own} />);
    await caretAt(editor, 2);
    await act(async () => root.render(<Held draft="other **words**" />));
    expect(editor.textContent).toBe("other words");
    expect([editor.selectionStart, editor.selectionEnd]).toEqual([11, 11]);
  });

  it("puts the caret at the end when another conversation's draft reads as the same words", async () => {
    const { root, editor } = await render(<Held draft={own} />);
    await caretAt(editor, 2);
    await act(async () => root.render(<Held conversation="b" draft={escaped} />));
    expect([editor.selectionStart, editor.selectionEnd]).toEqual([7, 7]);
  });

  it("leaves the caret of a box the person has left where the new value puts it, and focus where the person is", async () => {
    const { host, root, editor } = await render(<Held draft={own} />);
    await caretAt(editor, 2);
    const elsewhere = document.createElement("input");
    host.append(elsewhere);
    elsewhere.focus();
    await act(async () => root.render(<Held draft={escaped} />));
    expect(document.activeElement).toBe(elsewhere);
    expect([editor.selectionStart, editor.selectionEnd]).toEqual([0, 0]);
  });
});
