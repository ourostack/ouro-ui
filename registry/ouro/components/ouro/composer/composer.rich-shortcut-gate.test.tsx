import { createRef, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { Composer, type ComposerEditor } from "@/registry/ouro/components/ouro/composer/composer";
import { forgetRichEditor } from "@/registry/ouro/components/ouro/composer/composer-styles";
import type { EmojiCatalogue, EmojiItem } from "@/registry/ouro/components/ouro/emoji/emoji";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { createEditor } from "lexical";

// A file of its own: it counts Lexical's editor updates, which every other test's editors would add to.
type Updater = (this: unknown, fn: () => void, options?: { tag?: unknown; discrete?: boolean }) => void;
const proto = Object.getPrototypeOf(createEditor()) as { update: Updater };
type Control = HTMLElement & { value: string };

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
  const editor = find()!;
  editor.focus();
  await act(async () => {});
  return editor;
}

const rich = (props: Partial<React.ComponentProps<typeof Composer>> = {}) => <Composer label="Message" format="rich" offsets="markdown" onSend={() => {}} {...props} />;

// What the system's typing hands Lexical for one character, as a key, an input method or dictation does.
const insert = (editor: HTMLElement, data: string) => act(async () => void editor.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText", data, bubbles: true, cancelable: true })));

// Lexical adds empty-alt images of its own beside an inline decorator in WebKit.
const pictures = (editor: HTMLElement) => editor.querySelectorAll('img:not([alt=""])').length;

describe("Composer rich Markdown shortcut gate", () => {
  it.each([
    ["a space after a word", "a", " "],
    ["a letter after a code fence", "```", "j"],
  ])("runs no second update of the box's editor for %s, which finishes no shortcut", async (_, before, key) => {
    const editor = await render(rich());
    // The box's own editor: the copy that works out Markdown offsets for marks updates too.
    const own = (editor as unknown as { __lexicalEditor: unknown }).__lexicalEditor;
    await userEvent.keyboard(before);
    await act(async () => {});
    const update = vi.spyOn(proto, "update");
    await userEvent.keyboard(key);
    expect(update.mock.contexts.filter((context) => context === own)).toEqual([]);
    expect(editor.textContent).toBe(before + key);
  });

  it.each([
    ["an indented dash", "  - item", "ul > li", "item"],
    ["a two-digit number", "10. tenth", "ol > li", "tenth"],
  ])("turns %s typed out into its list", async (_, typed, item, words) => {
    const editor = await render(rich());
    await userEvent.keyboard(typed);
    await expect.poll(() => editor.querySelector(item)?.textContent).toBe(words);
  });

  const image = (name: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><title>${name}</title></svg>`)}`;
  const listed = (id: string, text: string): EmojiItem => ({ id, name: `Listed ${id}`, shortcodes: [id], text, src: image(id) });
  // A catalogue that lists the characters either side of printable ASCII's ends, so a look in it shows as a picture.
  const catalogue: EmojiCatalogue = { categories: [{ id: "ends", label: "Ends", items: [listed("unit", "\u001f"), listed("space", " "), listed("tilde", "~"), listed("delete", "\u007f")] }] };

  it.each([
    ["U+001F, just before printable ASCII", "\u001f", 1],
    ["a space, printable ASCII's first character", " ", 0],
    ["a tilde, printable ASCII's last character", "~", 0],
    ["U+007F, just after printable ASCII", "\u007f", 1],
  ])("looks %s up in the catalogue only outside printable ASCII", async (_, data, drawn) => {
    const editor = await render(rich({ catalogue }));
    await insert(editor, data);
    // Drawn as its picture, or put in as the character itself.
    await expect.poll(() => [pictures(editor), editor.textContent === data]).toEqual([drawn, drawn === 0]);
  });

  it("keeps the active format on a character past ASCII typed into a box with no catalogue", async () => {
    const handle = createRef<ComposerEditor>();
    const editor = await render(rich({ editorRef: handle }));
    await act(async () => handle.current!.format("bold"));
    await insert(editor, "é");
    await expect.poll(() => editor.querySelector("strong")?.textContent).toBe("é");
    expect(editor.value).toBe("**é**");
  });
});
