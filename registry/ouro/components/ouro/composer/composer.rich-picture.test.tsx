import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { createRef, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { Composer, type ComposerEditor } from "@/registry/ouro/components/ouro/composer/composer";
import { $createParagraphNode, $createTextNode, $getRoot, $nodesOfType, type ElementNode, type LexicalEditor } from "lexical";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const png = () => new File([Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0))], "dot.png", { type: "image/png" });

function pasteFile(editor: Element, ...files: File[]) {
  const data = new DataTransfer();
  files.forEach((file) => data.items.add(file));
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
  await act(async () => void host.querySelector('[data-ouro="composer"]')?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true })));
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
    await expect.poll(() => onChange.mock.lastCall?.[0]).toBe("![](https://example.com/a.png#ouro=1x1)");
  });

  it("writes a pasted picture's size into its Markdown as a hint, and leaves the hint off the address it reports", async () => {
    const onChange = vi.fn();
    const onPictures = vi.fn();
    const screen = await render(<Composer label="Message" format="rich" onSend={() => {}} onValueChange={onChange} onPicturesChange={onPictures} />);
    const editor = screen.container.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    editor.focus();
    const close = vi.spyOn(ImageBitmap.prototype, "close");
    try {
      await act(async () => pasteFile(editor, png()));
      await expect.poll(() => onPictures.mock.lastCall?.[0]).toHaveLength(1);
      const src: string = onPictures.mock.lastCall![0][0].src;
      expect(src).toMatch(/^blob:[^#]+$/);
      await expect.poll(() => onChange.mock.lastCall?.[0]).toBe(`![](${src}#ouro=1x1)`);
      // The bitmap its size was read from lets go of its pixels at once.
      expect(close).toHaveBeenCalledTimes(1);
    } finally {
      close.mockRestore();
    }
  });

  it("writes no size hint for a picture the browser can't read the size of", async () => {
    const onChange = vi.fn();
    const screen = await render(<Composer label="Message" format="rich" onSend={() => {}} onValueChange={onChange} />);
    const editor = screen.container.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    editor.focus();
    // Called a picture, but not one: no bitmap can be made from it, so its size is unknown.
    await act(async () => pasteFile(editor, new File(["not a picture"], "broken.png", { type: "image/png" })));
    await expect.poll(() => onChange.mock.lastCall?.[0]).toMatch(/^!\[\]\(blob:[^#)]+\)$/);
  });

  it("draws a picture whose Markdown gives its size in a slot of its own shape, uncropped", async () => {
    const screen = await render(<Composer label="Message" format="rich" onSend={() => {}} defaultValue="a ![wide](https://example.invalid/wide.png#ouro=300x100) b ![tall](https://example.invalid/tall.png#ouro=40x80) c ![none](https://example.invalid/none.png) d" />);
    await expect.poll(() => screen.container.querySelectorAll("[data-ouro-picture]:not([data-ouro-markdown])").length).toBe(3);
    const size = (name: string) => {
      const box = screen.container.querySelector(`[data-ouro-picture][aria-label="${name}"]`)!.getBoundingClientRect();
      return `${Math.round(box.width)}x${Math.round(box.height)}`;
    };
    expect([size("wide"), size("tall"), size("none")]).toEqual(["240x80", "40x80", "160x80"]);
  });

  it("reads a signed address with its own query string and a data address back out unchanged apart from the size hint", async () => {
    const signed = "https://cdn.example.com/photos/a.png?X-Amz-Signature=ab%2Fcd&X-Amz-Expires=300&v=1";
    const data = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
    // An address's own fragment that only starts like a hint is the address's, not a size.
    const value = `![s](${signed}#ouro=1200x800) and ![d](${data}#ouro=1x1) and ![f](https://example.com/b.png#top) and ![g](https://example.com/c.png#ouro=2x2-page)`;
    const onChange = vi.fn();
    const onPictures = vi.fn();
    const screen = await render(<Composer label="Message" format="rich" onSend={() => {}} defaultValue={value} onValueChange={onChange} onPicturesChange={onPictures} />);
    await expect.poll(() => onPictures.mock.lastCall?.[0].map((picture: { src: string }) => picture.src)).toEqual([signed, data, "https://example.com/b.png#top", "https://example.com/c.png#ouro=2x2-page"]);
    const editor = screen.container.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    editor.focus();
    await userEvent.keyboard("{Control>}{End}{/Control}{Meta>}{ArrowDown}{/Meta}!");
    await expect.poll(() => onChange.mock.lastCall?.[0]).toBe(`${value}!`);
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

  it("draws a picture as a labelled, undraggable frame around a decorative image that fills its slot", async () => {
    const screen = await render(<Composer label="Message" format="rich" onSend={() => {}} value="a ![x](https://example.com/a.png) b" onValueChange={() => {}} />);
    const frame = await vi.waitFor(() => screen.container.querySelector<HTMLElement>("[data-ouro-picture]")!, { timeout: 10_000 });
    const image = frame.querySelector("img")!;
    expect(frame.getAttribute("data-ouro-picture")).toBe("");
    expect(frame.contentEditable).toBe("false");
    expect(frame.getAttribute("role")).toBe("img");
    expect(image.getAttribute("alt")).toBe("");
    expect(image.draggable).toBe(false);
    expect(getComputedStyle(image).display).toBe("block");
    expect(getComputedStyle(image).objectFit).toBe("cover");
  });

  // A picture's line is as tall from the first frame as once it has decoded (#5695): its slot is a fixed size, whatever its shape.
  it("keeps a picture's slot, and the line it sits on, the same size before it decodes and after, whatever its shape", async () => {
    const svg = (width: number, height: number) =>
      `data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20width=%27${width}%27%20height=%27${height}%27%3E%3Crect%20width=%27${width}%27%20height=%27${height}%27%20fill=%27%23888%27%2F%3E%3C/svg%3E`;
    const sizes: string[] = [];
    for (const src of [svg(160, 90), svg(40, 200), "https://example.invalid/never.png"]) {
      const screen = await render(<Composer label="Message" format="rich" onSend={() => {}} defaultValue={`a ![x](${src}) b`} />);
      const frame = await vi.waitFor(() => screen.container.querySelector<HTMLElement>("[data-ouro-picture]")!, { timeout: 10_000 });
      const line = frame.parentElement!;
      const size = () => `${frame.getBoundingClientRect().width}x${frame.getBoundingClientRect().height} on a ${line.getBoundingClientRect().height}px line`;
      const first = size();
      await frame.querySelector("img")!.decode().catch(() => {});
      expect(size()).toBe(first);
      sizes.push(first);
      await act(async () => roots.splice(0).forEach((root) => root.unmount()));
    }
    expect(new Set(sizes).size).toBe(1);
    expect(sizes[0]).toMatch(/^160x80 /);
  });

  it("reads a picture from a web address with or without a secure connection, and gives each its own number", async () => {
    const onPictures = vi.fn();
    const screen = await render(<Composer label="Message" format="rich" onSend={() => {}} value="![a](http://example.com/a.png) ![b](https://example.com/b.png)" onValueChange={() => {}} onPicturesChange={onPictures} />);
    await expect.poll(() => screen.container.querySelectorAll("[data-ouro-picture]").length).toBe(2);
    await expect.poll(() => onPictures.mock.lastCall?.[0]?.length).toBe(2);
    const [first, second] = onPictures.mock.lastCall![0].map((picture: { id: string }) => picture.id);
    expect(first).toMatch(/^picture-\d+$/);
    expect(Number(second.slice("picture-".length))).toBe(Number(first.slice("picture-".length)) + 1);
  });

  it("numbers the pictures a person adds one after the other", async () => {
    const onPictures = vi.fn();
    const screen = await render(<Composer label="Message" format="rich" onSend={() => {}} onValueChange={() => {}} onPicturesChange={onPictures} />);
    const editor = screen.container.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    editor.focus();
    await act(async () => pasteFile(editor, png()));
    await act(async () => pasteFile(editor, png()));
    await expect.poll(() => onPictures.mock.lastCall?.[0]?.length).toBe(2);
    const [first, second] = onPictures.mock.lastCall![0].map((picture: { id: string }) => picture.id);
    expect(first).toMatch(/^picture-\d+$/);
    expect(Number(second.slice("picture-".length))).toBe(Number(first.slice("picture-".length)) + 1);
  });

  it("gives a picture no text of its own, and writes a description's brackets and line breaks out as spaces", async () => {
    const onChange = vi.fn();
    const screen = await render(<Composer label="Message" format="rich" onSend={() => {}} defaultValue="a ![x](https://example.com/a.png) b" onValueChange={onChange} />);
    const editor = screen.container.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    const lexical = (editor as unknown as { __lexicalEditor: LexicalEditor }).__lexicalEditor;
    await expect.poll(() => editor.querySelector("[data-ouro-picture]")).not.toBeNull();
    const PictureNodeClass = lexical.getEditorState().read(() => $nodesOfType(lexical._nodes.get("ouro-picture")!.klass))[0]!.constructor as never;
    expect(lexical.getEditorState().read(() => $getRoot().getTextContent())).toBe("a  b");
    lexical.update(() => {
      ($nodesOfType(PictureNodeClass)[0]!.getWritable() as unknown as { __alt: string }).__alt = "[x] y\nz";
    }, { discrete: true });
    await expect.poll(() => onChange.mock.lastCall?.[0]).toBe("a ![x  y z](https://example.com/a.png) b");
  });

  it("tells the app again when a picture's description or address changes, and not when other text does", async () => {
    const onPictures = vi.fn();
    const screen = await render(<Composer label="Message" format="rich" onSend={() => {}} defaultValue="a ![one](https://example.com/a.png) b" onValueChange={() => {}} onPicturesChange={onPictures} />);
    const editor = screen.container.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    const lexical = (editor as unknown as { __lexicalEditor: LexicalEditor }).__lexicalEditor;
    await expect.poll(() => onPictures.mock.lastCall?.[0]?.[0]?.alt).toBe("one");
    const PictureNodeClass = lexical.getEditorState().read(() => $nodesOfType(lexical._nodes.get("ouro-picture")!.klass))[0]!.constructor as never;
    const edit = (change: (node: { __src: string; __alt: string }) => void) =>
      lexical.update(() => change($nodesOfType(PictureNodeClass)[0]!.getWritable() as unknown as { __src: string; __alt: string }), { discrete: true });
    edit((node) => (node.__alt = "two"));
    expect(onPictures.mock.lastCall![0][0].alt).toBe("two");
    edit((node) => (node.__src = "https://example.com/b.png"));
    expect(onPictures.mock.lastCall![0][0].src).toBe("https://example.com/b.png");
    const calls = onPictures.mock.calls.length;
    editor.focus();
    await userEvent.keyboard("{End}z");
    await expect.poll(() => editor.textContent).toContain("bz");
    expect(onPictures).toHaveBeenCalledTimes(calls);
  });

  it("gives back the addresses it made for the pictures it added when the box leaves the page", async () => {
    const revoke = vi.spyOn(URL, "revokeObjectURL");
    try {
      const onChange = vi.fn();
      const screen = await render(<Composer label="Message" format="rich" onSend={() => {}} onValueChange={onChange} />);
      const editor = screen.container.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
      editor.focus();
      await act(async () => pasteFile(editor, png()));
      await expect.poll(() => onChange.mock.lastCall?.[0]).toMatch(/^!\[\]\(blob:.+\)$/);
      const made = /\((blob:[^#)]+)/.exec(onChange.mock.lastCall![0])![1];
      expect(revoke).not.toHaveBeenCalledWith(made);
      await act(async () => roots.splice(0).forEach((root) => root.unmount()));
      expect(revoke).toHaveBeenCalledWith(made);
    } finally {
      revoke.mockRestore();
    }
  });

  it("stops taking drops and drags once the box has left the page", async () => {
    const screen = await render(<Composer label="Message" format="rich" onSend={() => {}} onValueChange={() => {}} />);
    const editor = screen.container.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    await act(async () => roots.splice(0).forEach((root) => root.unmount()));
    const fire = (type: "drop" | "dragover") => {
      const data = new DataTransfer();
      data.items.add(png());
      const event = new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true });
      editor.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(fire("drop")).toBe(false);
    expect(fire("dragover")).toBe(false);
  });

  it("copes with a drop that carries no data", async () => {
    const screen = await render(<Composer label="Message" format="rich" defaultValue="hi" onSend={() => {}} onValueChange={() => {}} />);
    const editor = screen.container.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    const failures: unknown[] = [];
    const record = (event: ErrorEvent) => {
      event.preventDefault();
      failures.push(event.error);
    };
    window.addEventListener("error", record);
    editor.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true }));
    window.removeEventListener("error", record);
    expect(failures).toEqual([]);
  });

  it("puts a dropped image at the end of the box when the browser cannot place the drop point", async () => {
    const onChange = vi.fn();
    const screen = await render(<Composer label="Message" format="rich" defaultValue="hello world" onSend={() => {}} onValueChange={onChange} />);
    const editor = screen.container.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    await expect.poll(() => editor.textContent).toContain("hello world");
    // The caret is at the start, so a drop that went to the caret, not the end, would show.
    editor.focus();
    (editor as unknown as HTMLTextAreaElement).setSelectionRange(0, 0);
    const original = Object.getOwnPropertyDescriptor(document, "caretPositionFromPoint");
    Object.defineProperty(document, "caretPositionFromPoint", { configurable: true, value: undefined });
    try {
      const data = new DataTransfer();
      data.items.add(png());
      await act(async () => void editor.dispatchEvent(new DragEvent("drop", { dataTransfer: data, bubbles: true, cancelable: true, clientX: 1, clientY: 1 })));
      await expect.poll(() => onChange.mock.lastCall?.[0]).toMatch(/^hello world!\[\]\(blob:[^#)]+#ouro=1x1\)$/);
    } finally {
      if (original) Object.defineProperty(document, "caretPositionFromPoint", original);
      else delete (document as { caretPositionFromPoint?: unknown }).caretPositionFromPoint;
    }
  });

  it("takes only the images from a paste, and leaves the clipboard's text out when it does", async () => {
    const accept = vi.fn(() => true as boolean | string);
    const onChange = vi.fn();
    const screen = await render(<Composer label="Message" format="rich" onSend={() => {}} onValueChange={onChange} acceptPicture={accept} />);
    const editor = screen.container.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    editor.focus();
    const paste = (files: File[], text?: string) => {
      const data = new DataTransfer();
      files.forEach((file) => data.items.add(file));
      if (text) data.setData("text/plain", text);
      editor.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    };
    await act(async () => paste([new File(["x"], "n.txt", { type: "text/plain" })]));
    expect(accept).not.toHaveBeenCalled();
    await act(async () => paste([png()], "TEXT"));
    await expect.poll(() => onChange.mock.lastCall?.[0]).toMatch(/^!\[\]\(blob:.+\)$/);
    expect(editor.textContent).not.toContain("TEXT");
  });

  it.each([
    ["on a line that becomes code before the app accepts it", "one", true],
    ["into code that was already there", "```\none\n```", false],
  ])("sends a picture pasted %s, on a line below the code", async (_, value, formats) => {
    let answer!: (address: string) => void;
    const accepted = new Promise<string>((resolve) => (answer = resolve));
    const handle = createRef<ComposerEditor>();
    const onChange = vi.fn();
    const onPictures = vi.fn();
    const screen = await render(<Composer label="Message" format="rich" onSend={() => {}} defaultValue={value} editorRef={handle} onValueChange={onChange} onPicturesChange={onPictures} acceptPicture={() => accepted} />);
    const editor = screen.container.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    editor.focus();
    await act(async () => pasteFile(editor, png()));
    if (formats) await act(async () => handle.current!.format("codeBlock"));
    await act(async () => answer("https://example.com/a.png"));
    await expect.poll(() => onChange.mock.lastCall?.[0]).toBe("```\none\n```\n\n![](https://example.com/a.png#ouro=1x1)");
    expect(editor.querySelector("code [data-ouro-picture]")).toBeNull();
    expect(onPictures.mock.lastCall![0]).toHaveLength(1);
  });

  it.each([
    ["one paste, into code", "```\none\n```", [2], false],
    ["two pastes, into code", "```\none\n```", [1, 1], false],
    ["one paste, on a line that becomes code first", "one", [2], true],
  ] as const)("keeps two pictures in the order they came below the code: %s", async (_, value, pastes, formats) => {
    let answer!: () => void;
    const asked = new Promise<void>((resolve) => (answer = resolve));
    const names = ["a", "b"];
    const handle = createRef<ComposerEditor>();
    const onChange = vi.fn();
    const accept = async () => {
      await asked;
      return `https://example.com/${names.shift()}.png`;
    };
    const screen = await render(<Composer label="Message" format="rich" onSend={() => {}} defaultValue={value} editorRef={handle} onValueChange={onChange} acceptPicture={accept} />);
    const editor = screen.container.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    editor.focus();
    for (const count of pastes) await act(async () => pasteFile(editor, ...Array.from({ length: count }, png)));
    if (formats) await act(async () => handle.current!.format("codeBlock"));
    await act(async () => answer());
    await expect.poll(() => onChange.mock.lastCall?.[0]).toBe("```\none\n```\n\n![](https://example.com/a.png#ouro=1x1)![](https://example.com/b.png#ouro=1x1)");
    expect([...editor.querySelectorAll("[data-ouro-picture] img")].map((image) => image.getAttribute("src")?.match(/\w\.png/)?.[0])).toEqual(["a.png", "b.png"]);
    await userEvent.keyboard("X");
    await expect.poll(() => editor.querySelector("code")?.textContent).toBe("oneX");
  });

  it.each([
    ["an empty line", ""],
    ["a line of words", "words"],
    ["a picture with words after it", "![](https://example.com/z.png) words"],
    ["words with another picture under them", "words\n![](https://example.com/z.png)"],
    ["an empty code block with a picture of its own", "```\n```\n![](https://example.com/z.png)"],
  ])("gives a picture added to code a line of its own above %s", async (_, next) => {
    const screen = await render(<Composer label="Message" format="rich" onSend={() => {}} defaultValue={next.includes("!") ? `\`\`\`\none\n\`\`\`\n${next}` : "```\none\n```"} onValueChange={() => {}} />);
    const editor = screen.container.querySelector<HTMLElement & { __lexicalEditor: LexicalEditor; setSelectionRange: (start: number, end: number) => void }>("[data-ouro-composer-editor]")!;
    // Focus puts the caret at the end once it settles, so wait for that before placing it.
    await act(async () => editor.focus());
    if (!next.includes("!"))
      await act(async () => editor.__lexicalEditor.update(() => {
        $getRoot().append($createParagraphNode().append(...(next ? [$createTextNode(next)] : [])));
        ($getRoot().getFirstChildOrThrow() as ElementNode).selectEnd();
      }, { discrete: true }));
    else await act(async () => editor.setSelectionRange(3, 3));
    const lines = editor.children.length;
    const last = editor.lastElementChild!.textContent;
    await act(async () => pasteFile(editor, png()));
    await expect.poll(() => editor.children.length).toBe(lines + 1);
    expect(editor.children[1]!.querySelectorAll("[data-ouro-picture]")).toHaveLength(1);
    expect(editor.children[1]!.textContent).toBe("");
    expect(editor.lastElementChild!.textContent).toBe(last);
  });

  const addresses = (editor: Element) => [...editor.querySelectorAll("[data-ouro-picture] img")].map((image) => image.getAttribute("src")?.match(/\w\.png/)?.[0]);

  it.each([
    ["one picture", "```\none\n```\n\n![](https://example.com/a.png)", ["a.png", "z.png"]],
    ["pictures on two lines", "```\none\n```\n\n![](https://example.com/a.png)\n![](https://example.com/b.png)", ["a.png", "b.png", "z.png"]],
  ])("adds a picture to code after %s of a draft that was read back in", async (_, value, order) => {
    const onChange = vi.fn();
    const screen = await render(<Composer label="Message" format="rich" onSend={() => {}} defaultValue={value} onValueChange={onChange} acceptPicture={async () => "https://example.com/z.png"} />);
    const editor = screen.container.querySelector<HTMLElement & { setSelectionRange: (start: number, end: number) => void }>("[data-ouro-composer-editor]")!;
    await act(async () => editor.focus());
    await act(async () => editor.setSelectionRange(3, 3));
    await act(async () => pasteFile(editor, png()));
    await expect.poll(() => addresses(editor)).toEqual(order);
    expect((onChange.mock.lastCall![0] as string).match(/\w\.png/g)).toEqual(order);
  });

  it.each([
    ["typing its opening backticks", "one ![](https://example.com/a.png)\n![](https://example.com/b.png)", 0, "``` "],
    ["Backspace at the start of the picture's line", "```\none\n```\n![](https://example.com/a.png)\n![](https://example.com/b.png)", 1, "{Backspace}"],
    ["Delete at the end of the code", "```\none\n```\n![](https://example.com/a.png)\n![](https://example.com/b.png)", -1, "{Delete}"],
  ] as const)("keeps the order of a draft's pictures when one is taken into code by %s", async (_, value, line, keys) => {
    const onChange = vi.fn();
    const screen = await render(<Composer label="Message" format="rich" onSend={() => {}} defaultValue={value} onValueChange={onChange} />);
    const editor = screen.container.querySelector<HTMLElement & { __lexicalEditor: LexicalEditor }>("[data-ouro-composer-editor]")!;
    await act(async () => editor.focus());
    await act(async () => editor.__lexicalEditor.update(() => {
      const block = $getRoot().getChildAtIndex(Math.max(line, 0)) as ElementNode;
      if (line < 0) block.selectEnd();
      else block.select(0, 0);
    }, { discrete: true }));
    await userEvent.keyboard(keys);
    // The caret is in the code, so a letter typed there shows the key before it is done.
    await userEvent.keyboard("X");
    await expect.poll(() => editor.querySelector("code")?.textContent).toContain("X");
    expect(addresses(editor)).toEqual(["a.png", "b.png"]);
    expect((onChange.mock.lastCall![0] as string).match(/\w\.png/g)).toEqual(["a.png", "b.png"]);
  });
});
