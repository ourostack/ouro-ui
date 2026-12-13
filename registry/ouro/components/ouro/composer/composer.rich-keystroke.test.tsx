import { type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { forgetRichEditor } from "@/registry/ouro/components/ouro/composer/composer-styles";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { createEditor } from "lexical";

// A file of its own: it counts Lexical's editor updates, which every other test's editors would add to.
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

const markdown = (props: Partial<React.ComponentProps<typeof Composer>> = {}) => <Composer label="Message" format="rich" offsets="markdown" onSend={() => {}} {...props} />;

describe("Composer rich editor keystrokes", () => {
  it("reads plain words as Markdown without a copy of the editor to work offsets in", async () => {
    const { editor } = await render(markdown({ defaultValue: "plain words\nsecond line" }));
    const update = vi.spyOn(proto, "update");
    expect(editor.value).toBe("plain words\nsecond line");
    expect([editor.selectionStart, editor.selectionEnd]).toEqual([0, 0]);
    expect(update).not.toHaveBeenCalled();
  });

  it("puts a plain box's Markdown offset at the same text offset, held within the text", async () => {
    const { editor } = await render(markdown({ defaultValue: "plain words" }));
    editor.focus();
    await act(async () => {});
    const set = editor as unknown as { setSelectionRange: (start: number, end: number) => void };
    set.setSelectionRange(6, 99);
    await expect.poll(() => [editor.selectionStart, editor.selectionEnd]).toEqual([6, 11]);
    set.setSelectionRange(-4, 5);
    await expect.poll(() => [editor.selectionStart, editor.selectionEnd]).toEqual([0, 5]);
  });

  it.each([
    ["a list", "- item", "- item"],
    ["a quote", "> quoted", "> quoted"],
    ["bold words", "**bold** text", "**bold** text"],
    ["an escaped mark", "snake\\_case", "snake\\_case"],
  ])("keeps the Markdown of %s", async (_name, defaultValue, expected) => {
    const { editor } = await render(markdown({ defaultValue }));
    expect(editor.value).toBe(expected);
  });

  it("reads a lone caret among marks as one place, and a range as two", async () => {
    const { editor } = await render(markdown({ defaultValue: "**bold** text" }));
    editor.focus();
    await act(async () => {});
    const text = editor.querySelector("strong")!.firstChild!;
    const select = async (from: number, to: number) => {
      await act(async () => getSelection()!.setBaseAndExtent(text, from, text, to));
    };
    const readOffsets = async () => {
      const update = vi.spyOn(proto, "update");
      const read = [editor.selectionStart, editor.selectionEnd];
      const count = update.mock.calls.length;
      update.mockRestore();
      return { read, count };
    };
    await select(2, 2);
    await expect.poll(async () => (await readOffsets()).read).toEqual([4, 4]);
    const caret = (await readOffsets()).count;
    await select(1, 3);
    await expect.poll(async () => (await readOffsets()).read).toEqual([3, 5]);
    const range = (await readOffsets()).count;
    expect(caret).toBeGreaterThan(0);
    expect(range).toBe(caret * 2);
  });

  it("clears a focused box to empty without scrolling the box into view", async () => {
    const { editor, rerender } = await render(markdown({ value: "words to send", onValueChange: () => {} }));
    editor.focus();
    await act(async () => {});
    const update = vi.spyOn(proto, "update");
    await rerender(markdown({ value: "", onValueChange: () => {} }));
    expect(editor.value).toBe("");
    const tags = update.mock.calls.flatMap(([, options]) => (Array.isArray(options?.tag) ? (options.tag as string[]) : []));
    expect(tags).toContain("skip-scroll-into-view");
    update.mockClear();
    await rerender(markdown({ value: "words again", onValueChange: () => {} }));
    expect(editor.value).toBe("words again");
    const again = update.mock.calls.flatMap(([, options]) => (Array.isArray(options?.tag) ? (options.tag as string[]) : []));
    expect(again).not.toContain("skip-scroll-into-view");
  });

  it("keeps the caret in a box that sends on Enter, without moving it again", async () => {
    const onSend = vi.fn();
    const { editor } = await render(markdown({ defaultValue: "to send", onSend }));
    editor.focus();
    await act(async () => {});
    const update = vi.spyOn(proto, "update");
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => onSend.mock.calls.length).toBe(1);
    expect(document.activeElement).toBe(editor);
    const moves = update.mock.calls.filter(([, options]) => options?.discrete === true && options.tag === undefined);
    expect(moves).toHaveLength(0);
  });
});
