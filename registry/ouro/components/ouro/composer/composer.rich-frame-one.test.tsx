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
