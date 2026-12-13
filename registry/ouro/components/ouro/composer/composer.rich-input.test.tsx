import { type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { forgetRichEditor } from "@/registry/ouro/components/ouro/composer/composer-styles";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { createEditor } from "lexical";

// A file of its own: it counts Lexical's editor updates and the page's caret measurements, which every other test would add to.
type Updater = (this: unknown, fn: () => void, options?: { tag?: unknown; discrete?: boolean }) => void;
const proto = Object.getPrototypeOf(createEditor()) as { update: Updater };
type Control = HTMLElement & { value: string; selectionStart: number; selectionEnd: number };

const roots: Root[] = [];
const hosts: HTMLElement[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  forgetRichEditor();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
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
  const find = () => host.querySelector<Control>("[data-ouro-composer-editor][data-lexical-editor]");
  await expect.poll(find).not.toBeNull();
  return { editor: find()!, rerender: (next: ReactNode) => act(async () => root.render(next)) };
}

const firstText = (node: Node) => document.createTreeWalker(node, NodeFilter.SHOW_TEXT).nextNode()!;

const markdown = (props: Partial<React.ComponentProps<typeof Composer>> = {}) => <Composer label="Message" format="rich" offsets="markdown" onSend={() => {}} {...props} />;

describe("Composer rich editor input", () => {
  it("reports each typed letter once, and the first letter does not measure the caret to scroll it", async () => {
    const { editor } = await render(markdown());
    let inputs = 0;
    let measures = 0;
    editor.addEventListener("input", () => (inputs += 1));
    const measure = Range.prototype.getBoundingClientRect;
    vi.spyOn(Range.prototype, "getBoundingClientRect").mockImplementation(function (this: Range) {
      if (this.collapsed && editor.contains(this.startContainer)) measures += 1;
      return measure.call(this);
    });
    editor.focus();
    await userEvent.keyboard("h");
    await expect.poll(() => editor.value).toBe("h");
    expect(measures).toBe(0);
    await userEvent.keyboard("ello");
    await expect.poll(() => editor.value).toBe("hello");
    expect(inputs).toBe(5);
  });

  it("reads a caret inside the only text of a Markdown box straight from the page", async () => {
    const { editor } = await render(markdown({ defaultValue: "hello" }));
    editor.focus();
    const text = firstText(editor);
    await act(async () => {});
    const update = vi.spyOn(proto, "update");
    window.getSelection()!.setBaseAndExtent(text, 5, text, 1);
    expect([editor.selectionStart, editor.selectionEnd]).toEqual([1, 5]);
    expect(update).not.toHaveBeenCalled();
  });

  it("works offsets out in the copy when the text holds marks", async () => {
    const { editor } = await render(markdown({ defaultValue: "a **b** c" }));
    editor.focus();
    const text = firstText(editor);
    await act(async () => {});
    window.getSelection()!.setBaseAndExtent(text, 1, text, 2);
    expect([editor.selectionStart, editor.selectionEnd]).toEqual([1, 2]);
  });
});
