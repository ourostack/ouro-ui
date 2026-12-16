import { type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { forgetRichEditor } from "@/registry/ouro/components/ouro/composer/composer-styles";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { $getRoot, createEditor } from "lexical";

// A file of its own: it watches window.getSelection and Lexical's setRootElement, which would count every other test's calls too.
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
  const find = () => host.querySelector<HTMLElement & { value: string }>("[data-ouro-composer-editor][data-lexical-editor]");
  await expect.poll(find).not.toBeNull();
  return find()!;
}

describe("Composer rich editor mount", () => {
  it("holds the first text in the editor before the editor takes its page element", async () => {
    forgetRichEditor();
    const seen: string[] = [];
    const proto = Object.getPrototypeOf(createEditor()) as { setRootElement: (this: ReturnType<typeof createEditor>, root: HTMLElement | null) => void };
    const attach = proto.setRootElement;
    vi.spyOn(proto, "setRootElement").mockImplementation(function (this: ReturnType<typeof createEditor>, root) {
      if (root) seen.push(this.getEditorState().read(() => $getRoot().getTextContent()));
      return attach.call(this, root);
    });
    const onValueChange = vi.fn();
    await render(<Composer label="Message" format="rich" defaultValue="first draft" onValueChange={onValueChange} onSend={() => {}} />);
    expect(seen[0]).toBe("first draft");
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it("keeps the backslashes of a plain draft as written", async () => {
    for (const draft of ["keeps \\_marker here", "keeps \\\\\\\\\\\\_marker here", "one\n\ntwo \\\\_x", "keeps \\_snake_case here"]) {
      const editor = await render(<Composer label="Message" format="rich" defaultValue={draft} onSend={() => {}} />);
      expect(editor.value).toBe(draft);
      const markdown = await render(<Composer label="Message" format="rich" offsets="markdown" defaultValue={draft} onSend={() => {}} />);
      expect(markdown.value).toBe(draft);
    }
  });

  it.each([
    ["an underscore that could close a mark", "keeps \\_a_ b", "keeps _a_ b"],
    ["an underscore that could open a mark", "keeps \\_a _b", "keeps _a _b"],
    ["a star mark", "keeps \\_x *y*", "keeps _x y"],
    ["a strike", "keeps \\_x ~~y~~", "keeps _x y"],
    ["a code span", "keeps \\_x `y`", "keeps _x y"],
    ["the importer's own mark character", "keeps \\_x \uE000 y", "keeps _x \uE000 y"],
    ["an escaped backslash before a space", "keeps \\_marker \\\\ here", "keeps _marker \\ here"],
    ["a quote mark with no space", ">\\_x", ">_x"],
    ["a link", "keeps \\_marker [here](https://example.com)", "keeps _marker here"],
    ["a lone star on another line", "keeps \\_marker here\na * b", "keeps _marker here\na * b"],
    ["a lone tilde on another line", "keeps \\_marker here\na ~ b", "keeps _marker here\na ~ b"],
    ["a lone backtick on another line", "keeps \\_marker here\na ` b", "keeps _marker here\na ` b"],
    ["the importer's own mark character on another line", "keeps \\_marker here\na \uE000 b", "keeps _marker here\na \uE000 b"],
    ["an escaped backslash on another line", "keeps \\_marker here\na \\\\ b", "keeps _marker here\na \\ b"],
    ["an underscore word on another line", "keeps \\_marker here\nsnake_case", "keeps _marker here\nsnake_case"],
    ["a quote on another line", "keeps \\_marker here\n> quoted", "keeps _marker here\nquoted"],
    ["a list on another line", "keeps \\_marker here\n- item", "keeps _marker here\nitem"],
    ["a list item that takes the next line in", "keeps \\_marker here\n- item\n  more", "keeps _marker here\nitem\nmore"],
    ["a link on another line", "keeps \\_marker here\n[a](https://example.com)", "keeps _marker here\na"],
    ["an underline on another line", "keeps \\_marker here\n++under++", "keeps _marker here\nunder"],
  ])("reads a draft with %s as Markdown, backslashes and all", async (_name, draft, shown) => {
    const editor = await render(<Composer label="Message" format="rich" defaultValue={draft} onSend={() => {}} />);
    expect(editor.value).toBe(shown);
  });

  it("reads an unfocused box's text without asking the page for its selection", async () => {
    const editor = await render(<Composer label="Message" format="rich" defaultValue="first draft" onSend={() => {}} />);
    const getSelection = vi.spyOn(window, "getSelection");
    expect(document.activeElement).not.toBe(editor);
    expect(editor.value).toBe("first draft");
    expect(getSelection).not.toHaveBeenCalled();
  });

  it("reads Markdown text without asking the page for its selection", async () => {
    const editor = await render(<Composer label="Message" format="rich" offsets="markdown" defaultValue="**bold** text" onSend={() => {}} />);
    const getSelection = vi.spyOn(window, "getSelection");
    expect(editor.value).toBe("**bold** text");
    expect(editor.value).toBe("**bold** text");
    expect(getSelection).not.toHaveBeenCalled();
  });

  it("reuses the Markdown the editor read for its state, however often an app asks", async () => {
    const editor = await render(<Composer label="Message" format="rich" offsets="markdown" defaultValue="**bold** text" onSend={() => {}} />);
    const lexical = (editor as unknown as { __lexicalEditor: { getEditorState(): { read(fn: () => unknown): unknown } } }).__lexicalEditor;
    const reads = vi.spyOn(lexical.getEditorState(), "read");
    expect(editor.value).toBe("**bold** text");
    expect(editor.value).toBe("**bold** text");
    expect(reads).not.toHaveBeenCalled();
  });

  it("puts an unfocused Markdown box's caret at the end of its text", async () => {
    const editor = await render(<Composer label="Message" format="rich" offsets="markdown" defaultValue="**bold** text" onSend={() => {}} />);
    const control = editor as unknown as { selectionStart: number; selectionEnd: number };
    expect(document.activeElement).not.toBe(editor);
    expect([control.selectionStart, control.selectionEnd]).toEqual([13, 13]);
  });

  it("reads a changed text after the person edits it, and not the text it read before", async () => {
    const editor = await render(<Composer label="Message" format="rich" defaultValue="first" onSend={() => {}} />);
    expect(editor.value).toBe("first");
    editor.focus();
    await act(async () => {
      getSelection()!.selectAllChildren(editor);
      document.execCommand("insertText", false, "second");
    });
    expect(editor.value).toBe("second");
  });
});
