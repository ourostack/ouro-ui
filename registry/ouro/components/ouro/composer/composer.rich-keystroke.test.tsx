import { type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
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

const firstText = (node: Node) => document.createTreeWalker(node, NodeFilter.SHOW_TEXT).nextNode()!;

const markdown = (props: Partial<React.ComponentProps<typeof Composer>> = {}) => <Composer label="Message" format="rich" offsets="markdown" onSend={() => {}} {...props} />;

describe("Composer rich editor keystrokes", () => {
  it("reads plain words as Markdown without a copy of the editor to work offsets in", async () => {
    const { editor } = await render(markdown({ defaultValue: "plain words\nsecond line" }));
    const update = vi.spyOn(proto, "update");
    expect(editor.value).toBe("plain words\nsecond line");
    expect([editor.selectionStart, editor.selectionEnd]).toEqual([23, 23]);
    expect(update).not.toHaveBeenCalled();
  });

  it("puts the caret of an unfocused box holding marks at the end of its Markdown", async () => {
    const { editor } = await render(markdown({ defaultValue: "some **bold** words" }));
    expect(editor.value).toBe("some **bold** words");
    expect([editor.selectionStart, editor.selectionEnd]).toEqual([19, 19]);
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
    ["an underscore word", "snake_case", "snake_case"],
    ["lines with a gap and a blank line", "one\n\ntwo\nthree", "one\n\ntwo\nthree"],
    ["an escaped dash", "\\- not a list", "- not a list"],
    ["an escaped number", "1\\. not a list", "1. not a list"],
    ["an escaped quote", "\\> not a quote", "> not a quote"],
    ["an escaped plus", "\\+ not a list", "+ not a list"],
    ["an escaped star", "a \\* b", "a * b"],
    ["a backslash", "a \\\\ b", "a \\ b"],
    ["a code span", "`code` here", "`code` here"],
    ["a strike", "~~gone~~ here", "~~gone~~ here"],
    ["a mark and plain words", "plain then _slanted_", "plain then _slanted_"],
  ])("keeps the Markdown of %s", async (_name, defaultValue, expected) => {
    const { editor } = await render(markdown({ defaultValue }));
    expect(editor.value).toBe(expected);
  });

  it("reads a lone caret among marks as one place, and a range as two", async () => {
    const { editor } = await render(markdown({ defaultValue: "**bold** text" }));
    editor.focus();
    await act(async () => {});
    const text = editor.querySelector("strong")!.firstChild!;
    const offsetsAfter = async (from: number, to: number) => {
      await act(async () => getSelection()!.setBaseAndExtent(text, from, text, to));
      const update = vi.spyOn(proto, "update");
      const read = [editor.selectionStart, editor.selectionEnd];
      const count = update.mock.calls.length;
      update.mockRestore();
      return { read, count };
    };
    const caret = await offsetsAfter(2, 2);
    expect(caret.read).toEqual([4, 4]);
    const range = await offsetsAfter(1, 3);
    expect(range.read).toEqual([3, 5]);
    expect(caret.count).toBeGreaterThan(0);
    expect(range.count).toBe(caret.count * 2);
  });

  it("reads a range across lines as two places in the Markdown", async () => {
    const { editor } = await render(markdown({ defaultValue: "first line\nsecond **line**" }));
    editor.focus();
    await act(async () => {});
    const paragraphs = editor.querySelectorAll("p");
    await act(async () => getSelection()!.setBaseAndExtent(firstText(paragraphs[0]!), 2, firstText(paragraphs[1]!), 3));
    expect([editor.selectionStart, editor.selectionEnd]).toEqual([2, 14]);
  });

  it("strips zero-width characters from words among marks", async () => {
    const { editor } = await render(markdown({ defaultValue: "one\u200btwo **bold**" }));
    expect(editor.value).toBe("onetwo **bold**");
  });

  it("reads a plain box's words once for each editor state, however often an app asks", async () => {
    const { editor } = await render(<Composer label="Message" format="rich" onSend={() => {}} defaultValue="plain words" />);
    const reads = vi.spyOn(Object.getPrototypeOf(createEditor()) as { read: () => unknown }, "read");
    expect(editor.value).toBe("plain words");
    const first = reads.mock.calls.length;
    expect(editor.value).toBe("plain words");
    expect(reads.mock.calls.length).toBe(first);
  });

  it("reads a range between lines at equal offsets as two places", async () => {
    const { editor } = await render(markdown({ defaultValue: "first line\nsecond **line**" }));
    editor.focus();
    await act(async () => {});
    const paragraphs = editor.querySelectorAll("p");
    await act(async () => getSelection()!.setBaseAndExtent(firstText(paragraphs[0]!), 2, firstText(paragraphs[1]!), 2));
    expect([editor.selectionStart, editor.selectionEnd]).toEqual([2, 13]);
  });

  it("reads a focused plain box's caret without a copy of the editor to work offsets in", async () => {
    const { editor } = await render(markdown({ defaultValue: "plain words" }));
    editor.focus();
    await act(async () => {});
    const set = editor as unknown as { setSelectionRange: (start: number, end: number) => void };
    set.setSelectionRange(2, 5);
    await act(async () => {});
    const update = vi.spyOn(proto, "update");
    expect([editor.selectionStart, editor.selectionEnd]).toEqual([2, 5]);
    expect(editor.value).toBe("plain words");
    expect(update).not.toHaveBeenCalled();
  });

  // The copy of the editor that offsets in Markdown are worked in: a box of plain words has no use for it.
  const countCopyUpdates = () => {
    const original = proto.update;
    const seen = { count: 0 };
    vi.spyOn(proto, "update").mockImplementation(function (this: unknown, ...args: Parameters<Updater>) {
      if ((this as { _config: { namespace: string } })._config.namespace === "ouro-composer-offsets") seen.count++;
      return original.apply(this, args);
    });
    return seen;
  };
  const caretIn = async (defaultValue: string) => {
    const seen = countCopyUpdates();
    const { editor } = await render(markdown({ defaultValue }));
    editor.focus();
    await act(async () => {});
    (editor as unknown as { setSelectionRange: (start: number, end: number) => void }).setSelectionRange(1, 2);
    await act(async () => {});
    void [editor.selectionStart, editor.selectionEnd, editor.value];
    return seen.count;
  };

  it.each(["words", "a - b", "a > b", "a. b", "1.5 x", "-x", "a 12. b", "x\n\ny", "one \u200b two"])("works plain %j without a copy of the editor", async (text) => {
    expect(await caretIn(text)).toBe(0);
  });

  it.each(["\\- a", "\\* a", "\\+ a", "1\\. a", "12\\. a", "\\> a", "words\n\n\\- a", "\u00a0\\- a"])("works %j in a copy of the editor, as it reads like a block", async (text) => {
    expect(await caretIn(text)).toBeGreaterThan(0);
  });

  it("runs the Markdown shortcuts' own update after a character that can start one, and not after a plain letter", async () => {
    const { editor } = await render(markdown({ defaultValue: "" }));
    editor.focus();
    await act(async () => {});
    const update = vi.spyOn(proto, "update");
    await userEvent.keyboard("a");
    const plain = update.mock.calls.length;
    update.mockClear();
    await userEvent.keyboard("*");
    const marker = update.mock.calls.length;
    expect(plain).toBe(0);
    expect(marker).toBeGreaterThan(0);
  });

  it("strips zero-width characters from plain words", async () => {
    const { editor } = await render(markdown({ defaultValue: "one\u200btwo" }));
    expect(editor.value).toBe("onetwo");
  });

  it("puts focus in the box when Send is pressed", async () => {
    const onSend = vi.fn();
    const { editor } = await render(markdown({ defaultValue: "to send", onSend }));
    await userEvent.click(page.getByRole("button", { name: "Send" }));
    await expect.poll(() => onSend.mock.calls.length).toBe(1);
    expect(document.activeElement).toBe(editor);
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
