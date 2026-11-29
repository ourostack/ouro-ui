import { createRef } from "react";
import { flushSync } from "react-dom";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { Composer, type ComposerEditor } from "@/registry/ouro/components/ouro/composer/composer";
import { forgetRichEditor } from "@/registry/ouro/components/ouro/composer/composer-styles";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// A file of its own: each box here first draws before Composer's cache holds the rich editor's module, as on a page that
// hasn't loaded the editor yet, and the editor binds once the load settles.
const nodes: Element[] = [];
const roots: Root[] = [];
beforeEach(() => forgetRichEditor());
afterEach(async () => {
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  for (const node of nodes.splice(0)) node.remove();
});

/** Draws a rich Composer in one synchronous commit, before its editor's module can load. */
function draw(props: Partial<React.ComponentProps<typeof Composer>> = {}) {
  const host = document.createElement("div");
  document.body.append(host);
  nodes.push(host);
  const root = createRoot(host);
  roots.push(root);
  flushSync(() => root.render(<Composer label="Message" format="rich" onSend={() => {}} {...props} />));
  return host;
}

const bound = (box: HTMLElement) => box.hasAttribute("data-lexical-editor");

describe("Composer rich mode, before its editor has loaded", () => {
  it("draws the editor's own box from the first frame, and the editor binds to that same box, keeping the words, the caret and the focus", async () => {
    const seen: string[] = [];
    const host = draw({ defaultValue: "abcdef", onValueChange: (value) => void seen.push(value) });
    expect(host.querySelector("textarea")).toBeNull();
    const box = host.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    expect(box.isContentEditable).toBe(true);
    expect(box.getAttribute("role")).toBe("textbox");
    expect(box.textContent).toBe("abcdef");
    expect(bound(box)).toBe(false);
    box.focus();
    (box as unknown as HTMLTextAreaElement).setSelectionRange(3, 3);
    await expect.poll(() => bound(box)).toBe(true);
    expect(host.querySelector("[data-ouro-composer-editor]")).toBe(box);
    expect(document.activeElement).toBe(box);
    await userEvent.keyboard("X");
    await expect.poll(() => box.textContent).toBe("abcXdef");
    expect(seen.at(-1)).toBe("abcXdef");
  });

  it("keeps a box that takes focus after the load settles but before the editor binds", async () => {
    const host = draw({ defaultValue: "abcdef" });
    const box = host.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    // Let the load schedule the editor while the box has no focus, then reach it before React commits.
    await import("@/registry/ouro/components/ouro/composer/composer-parts");
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    box.focus();
    (box as unknown as HTMLTextAreaElement).setSelectionRange(3, 3);
    await expect.poll(() => bound(box)).toBe(true);
    expect(host.querySelector("[data-ouro-composer-editor]")).toBe(box);
    expect(document.activeElement).toBe(box);
    await userEvent.keyboard("X");
    await expect.poll(() => box.textContent).toBe("abcXdef");
  });

  it("takes plain typing before the editor binds, reports it as the value, and the editor keeps it", async () => {
    const seen: string[] = [];
    const host = draw({ placeholder: "Write a message", onValueChange: (value) => void seen.push(value) });
    const box = host.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    expect(host.querySelector("[data-ouro-composer-placeholder]")).not.toBeNull();
    box.focus();
    flushSync(() => document.execCommand("insertText", false, "hi"));
    expect(bound(box)).toBe(false);
    expect(seen).toEqual(["hi"]);
    expect(host.querySelector("[data-ouro-composer-placeholder]")).toBeNull();
    await expect.poll(() => bound(box)).toBe(true);
    expect(box.textContent).toBe("hi");
    expect(document.activeElement).toBe(box);
    await userEvent.keyboard("!");
    await expect.poll(() => seen.at(-1)).toBe("hi!");
  });

  it("answers value and selection, and inserts through editorRef, before the editor binds", async () => {
    const handle = createRef<ComposerEditor>();
    const seen: string[] = [];
    const host = draw({ defaultValue: "ab\ncd", editorRef: handle, onValueChange: (value) => void seen.push(value) });
    const box = host.querySelector<HTMLElement>("[data-ouro-composer-editor]")! as unknown as HTMLTextAreaElement;
    expect(box.value).toBe("ab\ncd");
    box.focus();
    box.setSelectionRange(4, 4);
    expect([box.selectionStart, box.selectionEnd]).toEqual([4, 4]);
    flushSync(() => handle.current!.insert("Z"));
    expect(box.value).toBe("ab\ncZd");
    expect(seen.at(-1)).toBe("ab\ncZd");
    await expect.poll(() => bound(box as unknown as HTMLElement)).toBe(true);
    expect(box.value).toBe("ab\ncZd");
  });

  it("hands the focus and caret of the server's plain box to the editor's box that hydration draws, and the editor keeps them", async () => {
    const node = <Composer label="Message" format="rich" defaultValue="abcdef" onSend={() => {}} />;
    const host = document.createElement("div");
    document.body.append(host);
    nodes.push(host);
    host.innerHTML = renderToString(node);
    const plain = host.querySelector("textarea")!;
    plain.focus();
    // A person's edit marks the box's value as theirs, so hydration's write of defaultValue leaves the caret alone; an
    // untouched textarea's caret goes back to the start, wherever the person put it, in any app React hydrates.
    plain.value = "abcdef";
    plain.setSelectionRange(2, 2);
    await act(async () => {
      roots.push(hydrateRoot(host, node));
    });
    const box = host.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    await expect.poll(() => bound(box)).toBe(true);
    expect(document.activeElement).toBe(box);
    await userEvent.keyboard("X");
    await expect.poll(() => box.textContent).toBe("abXcdef");
  });

  it("focuses an autoFocus box once, in its first frame, and the editor keeps that focus", async () => {
    let moves = 0;
    const count = () => moves++;
    document.addEventListener("focusin", count);
    try {
      const host = draw({ autoFocus: true, defaultValue: "abc" });
      const box = host.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
      expect(document.activeElement).toBe(box);
      await expect.poll(() => bound(box)).toBe(true);
      expect(document.activeElement).toBe(box);
      expect(moves).toBe(1);
      await userEvent.keyboard("d");
      await expect.poll(() => box.textContent).toBe("abcd");
    } finally {
      document.removeEventListener("focusin", count);
    }
  });
});

// Each test here runs to its end in one task, so the editor's load, which settles in a later one, hasn't bound to the box.
describe("Composer rich mode, its box before the editor binds", () => {
  type Box = HTMLElement & Pick<HTMLTextAreaElement, "value" | "selectionStart" | "selectionEnd" | "setSelectionRange" | "setRangeText">;
  const boxOf = (host: Element) => host.querySelector<Box>("[data-ouro-composer-editor]")!;
  const caret = (box: Box) => [box.selectionStart, box.selectionEnd];

  it("reads and selects its lines as a textarea does, an empty line and a line break within a line too", () => {
    const seen: string[] = [];
    const box = boxOf(draw({ defaultValue: "ab\n\ncd", onValueChange: (value) => void seen.push(value) }));
    expect(box.value).toBe("ab\n\ncd");
    box.focus();
    box.setSelectionRange(1, 5);
    expect(caret(box)).toEqual([1, 5]);
    box.setSelectionRange(3, 3);
    expect(caret(box)).toEqual([3, 3]);
    box.setSelectionRange(0, 0);
    expect(caret(box)).toEqual([0, 0]);
    // A caret at an element's edge rather than in its text, as a browser can leave it.
    const first = box.firstElementChild!;
    getSelection()!.collapse(first, 0);
    expect(caret(box)).toEqual([0, 0]);
    getSelection()!.collapse(first, first.childNodes.length);
    expect(caret(box)).toEqual([2, 2]);
    box.setSelectionRange(1, 1);
    flushSync(() => document.execCommand("insertLineBreak"));
    expect(box.value).toBe("a\nb\n\ncd");
    expect(seen).toEqual(["a\nb\n\ncd"]);
    expect(caret(box)).toEqual([2, 2]);
    box.setSelectionRange(2, 2);
    expect(caret(box)).toEqual([2, 2]);
    box.setSelectionRange(4, 4);
    expect(caret(box)).toEqual([4, 4]);
  });

  it("takes a caret in a box emptied of every line", () => {
    const box = boxOf(draw({ defaultValue: "ab" }));
    box.focus();
    box.replaceChildren();
    box.setSelectionRange(0, 0);
    expect(box.value).toBe("");
    expect(caret(box)).toEqual([0, 0]);
  });

  it("replaces a range of its text, as Autocomplete does, with the caret after it, unless it is read-only", () => {
    const seen: string[] = [];
    const box = boxOf(draw({ defaultValue: "ab\ncd", onValueChange: (value) => void seen.push(value) }));
    box.focus();
    flushSync(() => box.setRangeText("XY", 1, 3));
    expect(box.value).toBe("aXYcd");
    expect(caret(box)).toEqual([3, 3]);
    expect(seen).toEqual(["aXYcd"]);
    const fixed = boxOf(draw({ defaultValue: "ab", readOnly: true }));
    flushSync(() => fixed.setRangeText("X", 0, 1));
    expect(fixed.value).toBe("ab");
  });

  it("shows a value the app sets, with the caret at its end while focused, and the placeholder once it is empty", () => {
    const props = { label: "Message", format: "rich" as const, placeholder: "Write a message", onSend: () => {}, onValueChange: () => {} };
    const host = draw({ ...props, value: "ab" });
    const box = boxOf(host);
    box.focus();
    flushSync(() => roots.at(-1)!.render(<Composer {...props} value={"ab\ncde"} />));
    expect(box.value).toBe("ab\ncde");
    expect(caret(box)).toEqual([6, 6]);
    expect(host.querySelector("[data-ouro-composer-placeholder]")).toBeNull();
    flushSync(() => roots.at(-1)!.render(<Composer {...props} value="" />));
    expect(box.value).toBe("");
    expect(host.querySelector("[data-ouro-composer-placeholder]")).not.toBeNull();
  });

  it("shows the placeholder again when the person deletes every word, and reports only a change", () => {
    const seen: string[] = [];
    const host = draw({ placeholder: "Write a message", onValueChange: (value) => void seen.push(value) });
    const box = boxOf(host);
    box.focus();
    flushSync(() => document.execCommand("insertText", false, "h"));
    expect(host.querySelector("[data-ouro-composer-placeholder]")).toBeNull();
    flushSync(() => box.dispatchEvent(new InputEvent("input", { bubbles: true })));
    flushSync(() => document.execCommand("delete"));
    expect(box.value).toBe("");
    expect(seen).toEqual(["h", ""]);
    expect(host.querySelector("[data-ouro-composer-placeholder]")).not.toBeNull();
  });

  it("inserts through editorRef at the end of a box that doesn't have focus, and focuses it", () => {
    const handle = createRef<ComposerEditor>();
    const box = boxOf(draw({ defaultValue: "ab", editorRef: handle }));
    flushSync(() => handle.current!.insert("Z"));
    expect(document.activeElement).toBe(box);
    expect(box.value).toBe("abZ");
  });

  it("takes a paste as plain text", () => {
    const box = boxOf(draw({ defaultValue: "ab" }));
    box.focus();
    box.setSelectionRange(1, 1);
    const data = new DataTransfer();
    data.setData("text/plain", "X");
    data.setData("text/html", "<b>X</b>");
    flushSync(() => box.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true })));
    expect(box.value).toBe("aXb");
    expect(box.querySelector("b")).toBeNull();
  });

  it("sends on Enter, and the key goes no further", () => {
    const sent: string[] = [];
    const host = draw({ defaultValue: "hi", onSend: (text) => void sent.push(text) });
    const box = boxOf(host);
    const passed: string[] = [];
    const listen = (event: KeyboardEvent) => void passed.push(event.key);
    host.addEventListener("keydown", listen);
    box.focus();
    flushSync(() => box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
    host.removeEventListener("keydown", listen);
    expect(sent).toEqual(["hi"]);
    expect(passed).toEqual([]);
  });
});

describe("Composer rich mode, once its editor has bound", () => {
  it("reports the editor's Markdown, never the box's plain words", async () => {
    const seen: string[] = [];
    const host = draw({ defaultValue: "a **b**", onValueChange: (value) => void seen.push(value) });
    const box = host.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    await expect.poll(() => bound(box)).toBe(true);
    box.focus();
    await userEvent.keyboard("{End}c");
    await expect.poll(() => seen.at(-1)).toBe("a **b**c");
    expect(seen.filter((value) => !value.includes("**"))).toEqual([]);
  });
});
