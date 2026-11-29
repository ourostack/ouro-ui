import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { $nodesOfType, type LexicalEditor } from "lexical";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const png = () => new File([Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0))], "dot.png", { type: "image/png" });

function pasteFile(editor: Element, file: File) {
  const data = new DataTransfer();
  data.items.add(file);
  editor.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
}

const roots: Root[] = [];
const hosts: HTMLElement[] = [];

async function render(node: ReactNode) {
  const host = document.createElement("div");
  host.style.width = "480px";
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  await expect.poll(() => host.querySelector("[data-ouro-composer-editor][data-lexical-editor]")).not.toBeNull();
  return { container: host };
}

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  hosts.splice(0).forEach((host) => host.remove());
});

describe("Composer pictures", () => {
  it("puts a pasted image in at the caret, writes it as Markdown and tells the app", async () => {
    const onChange = vi.fn();
    const onPictures = vi.fn();
    const screen = await render(<Composer label="Message" format="rich" onSend={() => {}} onValueChange={onChange} onPicturesChange={onPictures} />);
    const editor = screen.container.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    await expect.poll(() => editor.isConnected).toBe(true);
    editor.focus();
    await act(async () => pasteFile(editor, png()));
    await expect.poll(() => editor.querySelector("[data-ouro-picture] img")).not.toBeNull();
    await expect.poll(() => onChange.mock.lastCall?.[0]).toMatch(/^!\[\]\(blob:.+\)$/);
    expect(onPictures.mock.lastCall?.[0]).toHaveLength(1);
    expect(onPictures.mock.lastCall?.[0][0].file.name).toBe("dot.png");
  });

  it("lets the app refuse a picture or swap its address", async () => {
    const onChange = vi.fn();
    const answers: (boolean | string)[] = [false, "https://example.com/a.png"];
    const screen = await render(<Composer label="Message" format="rich" onSend={() => {}} onValueChange={onChange} acceptPicture={() => answers.shift()!} />);
    const editor = screen.container.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    editor.focus();
    await act(async () => pasteFile(editor, png()));
    await act(async () => pasteFile(editor, png()));
    await expect.poll(() => onChange.mock.lastCall?.[0]).toBe("![](https://example.com/a.png)");
  });

  it("reads a picture in from Markdown", async () => {
    const screen = await render(<Composer label="Message" format="rich" onSend={() => {}} value="a ![a dot](https://example.com/a.png) b" onValueChange={() => {}} />);
    const picture = await vi.waitFor(() => screen.container.querySelector("[data-ouro-picture]")!, { timeout: 10_000 });
    expect(picture.getAttribute("aria-label")).toBe("a dot");
  });

  it("steps over a picture as one unit, and Backspace takes it out and undo brings it back", async () => {
    const onChange = vi.fn();
    const screen = await render(<Composer label="Message" format="rich" onSend={() => {}} defaultValue="a ![x](https://example.com/a.png) b" onValueChange={onChange} />);
    const editor = screen.container.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    await expect.poll(() => editor.querySelector("[data-ouro-picture]")).not.toBeNull();
    editor.focus();
    await userEvent.keyboard("{End}{ArrowLeft}{ArrowLeft}");
    await userEvent.keyboard("{Backspace}");
    await expect.poll(() => editor.querySelector("[data-ouro-picture]")).toBeNull();
    await userEvent.keyboard("{ControlOrMeta>}z{/ControlOrMeta}");
    await expect.poll(() => editor.querySelector("[data-ouro-picture]")).not.toBeNull();
    await userEvent.keyboard("{ControlOrMeta>}{Shift>}z{/Shift}{/ControlOrMeta}");
    await expect.poll(() => editor.querySelector("[data-ouro-picture]")).toBeNull();
  });

  it("deletes a picture forward with Delete", async () => {
    const screen = await render(<Composer label="Message" format="rich" onSend={() => {}} defaultValue="a ![x](https://example.com/a.png) b" onValueChange={() => {}} />);
    const editor = screen.container.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    await expect.poll(() => editor.querySelector("[data-ouro-picture]")).not.toBeNull();
    editor.focus();
    await userEvent.keyboard("{End}{ArrowLeft}{ArrowLeft}{ArrowLeft}{Delete}");
    await expect.poll(() => editor.querySelector("[data-ouro-picture]")).toBeNull();
  });

  it("puts a dropped image in the box", async () => {
    const onChange = vi.fn();
    const screen = await render(<Composer label="Message" format="rich" onSend={() => {}} onValueChange={onChange} />);
    const editor = screen.container.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    const data = new DataTransfer();
    data.items.add(png());
    await act(async () => void editor.dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true })));
    await expect.poll(() => editor.querySelector("[data-ouro-picture] img")).not.toBeNull();
    await expect.poll(() => onChange.mock.lastCall?.[0]).toMatch(/^!\[\]\(blob:.+\)$/);
  });
  it("puts a dropped image where it lands, and takes a drag over only when it carries an image", async () => {
    const onChange = vi.fn();
    const screen = await render(<Composer label="Message" format="rich" defaultValue="hello world" onSend={() => {}} onValueChange={onChange} />);
    const editor = screen.container.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    const over = (type: string) => {
      const data = new DataTransfer();
      data.items.add(new File(["x"], "f", { type }));
      const event = new DragEvent("dragover", { dataTransfer: data, bubbles: true, cancelable: true });
      editor.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(over("image/png")).toBe(true);
    expect(over("text/plain")).toBe(false);
    await expect.poll(() => editor.textContent).toContain("hello world");
    const text = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT).nextNode()!;
    const range = document.createRange();
    range.setStart(text, 6);
    range.setEnd(text, 6);
    const box = range.getBoundingClientRect();
    const data = new DataTransfer();
    data.items.add(png());
    await act(async () => void editor.dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true, clientX: box.left, clientY: box.top + box.height / 2 })));
    await expect.poll(() => onChange.mock.lastCall?.[0]).toMatch(/^hello !\[\]\(blob:.+\)world$/);
  });
  it("takes a drop only when it carries an image, and a drag over when any item is one", async () => {
    const screen = await render(<Composer label="Message" format="rich" defaultValue="hi" onSend={() => {}} onValueChange={() => {}} />);
    const editor = screen.container.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    const fire = (type: "drop" | "dragover", files: File[]) => {
      const data = new DataTransfer();
      files.forEach((file) => data.items.add(file));
      const event = new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true });
      editor.dispatchEvent(event);
      return event.defaultPrevented;
    };
    // The editor's own drop handling also prevents some drops, so the picture handler's own call is told by its stack.
    const takenByPictures = (files: File[]) => {
      const data = new DataTransfer();
      files.forEach((file) => data.items.add(file));
      const event = new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true });
      const prevent = event.preventDefault.bind(event);
      let taken = false;
      event.preventDefault = () => {
        taken ||= new Error().stack!.includes("dropPictures");
        prevent();
      };
      editor.dispatchEvent(event);
      return taken;
    };
    const text = new File(["x"], "f.txt", { type: "text/plain" });
    expect(takenByPictures([text])).toBe(false);
    expect(takenByPictures([png()])).toBe(true);
    expect(fire("dragover", [text, png()])).toBe(true);
    const failures: unknown[] = [];
    const record = (event: ErrorEvent) => {
      event.preventDefault();
      failures.push(event.error);
    };
    window.addEventListener("error", record);
    const bare = new DragEvent("dragover", { bubbles: true, cancelable: true });
    editor.dispatchEvent(bare);
    window.removeEventListener("error", record);
    expect(failures).toEqual([]);
    expect(bare.defaultPrevented).toBe(false);
  });

  it("names a picture with no description \"picture\"", async () => {
    const screen = await render(<Composer label="Message" format="rich" onSend={() => {}} value="a ![](https://example.com/a.png) b" onValueChange={() => {}} />);
    const picture = await vi.waitFor(() => screen.container.querySelector("[data-ouro-picture]")!, { timeout: 10_000 });
    expect(picture.getAttribute("aria-label")).toBe("picture");
    expect(getComputedStyle(picture).display).toBe("inline-block");
  });

  it("keeps a picture through a saved editor state, redraws it only when its address or description changes, and gives React nothing to draw", async () => {
    const screen = await render(<Composer label="Message" format="rich" onSend={() => {}} value="a ![alt one](https://example.com/a.png) @[Ada](u1) :smile: b" onValueChange={() => {}} />);
    const editor = screen.container.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    const lexical = (editor as unknown as { __lexicalEditor: LexicalEditor }).__lexicalEditor;
    const frame = () => editor.querySelector("[data-ouro-picture]")!;
    await expect.poll(() => frame()).not.toBeNull();
    const PictureNodeClass = lexical.getEditorState().read(() => $nodesOfType(lexical._nodes.get("ouro-picture")!.klass))[0]!.constructor as never;
    expect(Object.keys(lexical.getDecorators())).toEqual([]);
    lexical.setEditorState(lexical.parseEditorState(JSON.stringify(lexical.getEditorState().toJSON())), { tag: "history-merge" });
    await expect.poll(() => frame().getAttribute("aria-label")).toBe("alt one");
    const change = (edit: (node: { __src: string; __alt: string }) => void) => {
      const before = frame();
      lexical.update(() => {
        const node = $nodesOfType(PictureNodeClass)[0]!;
        edit(node.getWritable() as unknown as { __src: string; __alt: string });
      }, { discrete: true });
      return before !== frame();
    };
    expect(change(() => {})).toBe(false);
    expect(change((node) => (node.__alt = "alt two"))).toBe(true);
    expect(frame().getAttribute("aria-label")).toBe("alt two");
    expect(change((node) => (node.__src = "https://example.com/b.png"))).toBe(true);
    expect(frame().querySelector("img")!.getAttribute("src")).toBe("https://example.com/b.png");
  });

  it("puts a drop that lands nowhere in the text at the end of the box", async () => {
    const onChange = vi.fn();
    const screen = await render(<Composer label="Message" format="rich" defaultValue="hello" onSend={() => {}} onValueChange={onChange} />);
    const editor = screen.container.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    await expect.poll(() => editor.textContent).toContain("hello");
    const data = new DataTransfer();
    data.items.add(png());
    await act(async () => void editor.dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true, clientX: -5000, clientY: -5000 })));
    await expect.poll(() => onChange.mock.lastCall?.[0]).toMatch(/^hello!\[\]\(blob:.+\)$/);
  });

  it("puts a dropped image at the caret position the browser reports for the drop point", async () => {
    const onChange = vi.fn();
    const screen = await render(<Composer label="Message" format="rich" defaultValue="hello world" onSend={() => {}} onValueChange={onChange} />);
    const editor = screen.container.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    await expect.poll(() => editor.textContent).toContain("hello world");
    const text = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT).nextNode()!;
    const original = Object.getOwnPropertyDescriptor(document, "caretPositionFromPoint");
    Object.defineProperty(document, "caretPositionFromPoint", { configurable: true, value: () => ({ offsetNode: text, offset: 5 }) });
    try {
      const data = new DataTransfer();
      data.items.add(png());
      await act(async () => void editor.dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true, clientX: 1, clientY: 1 })));
      await expect.poll(() => onChange.mock.lastCall?.[0]).toMatch(/^hello!\[\]\(blob:.+\) world$/);
    } finally {
      if (original) Object.defineProperty(document, "caretPositionFromPoint", original);
      else delete (document as { caretPositionFromPoint?: unknown }).caretPositionFromPoint;
    }
  });
});
