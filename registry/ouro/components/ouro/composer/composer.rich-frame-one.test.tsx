import { createRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { Composer, type ComposerEditor } from "@/registry/ouro/components/ouro/composer/composer";
import { forgetRichEditor, isApple, preloadRichEditor, richEditorModule } from "@/registry/ouro/components/ouro/composer/composer-styles";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// A file of its own: each box here first draws before Composer's cache holds the rich editor's module, as on a page that
// hasn't loaded the editor yet, and the editor binds once the load settles.
const nodes: Element[] = [];
const roots: Root[] = [];
beforeEach(() => forgetRichEditor());
afterEach(async () => {
  vi.useRealTimers();
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  for (const node of nodes.splice(0)) node.remove();
});

/** Draws a node in one synchronous commit, before a rich Composer's editor module can load. */
function mount(node: ReactNode, watch?: (host: HTMLElement) => void) {
  const host = document.createElement("div");
  document.body.append(host);
  nodes.push(host);
  watch?.(host);
  const root = createRoot(host);
  roots.push(root);
  flushSync(() => root.render(node));
  return host;
}

/** Draws a rich Composer in one synchronous commit, before its editor's module can load. */
function draw(props: Partial<React.ComponentProps<typeof Composer>> = {}) {
  return mount(<Composer label="Message" format="rich" onSend={() => {}} {...props} />);
}

/** A rich Composer whose value the app holds, as most apps hold theirs. */
function Held({ start }: { start: string }) {
  const [value, setValue] = useState(start);
  return <Composer label="Message" format="rich" onSend={() => {}} value={value} onValueChange={setValue} />;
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

  it("draws a picture in its slot from the first frame, reads it back as its Markdown, and keeps the line's height as the editor binds", async () => {
    const src = "data:image/svg+xml,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27%20width=%2740%27%20height=%27200%27%2F%3E";
    const first = `a ![x](${src})`;
    const second = `![y](${src})`;
    const value = `${first} bc ${second}`;
    const host = draw({ defaultValue: value });
    const box = host.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    const control = box as unknown as HTMLTextAreaElement;
    expect(bound(box)).toBe(false);
    expect(box.querySelector("[data-ouro-picture]")!.getAttribute("aria-label")).toBe("x");
    expect(control.value).toBe(value);
    // A caret inside a picture's Markdown is the caret before the picture, and its end the caret after it.
    const caret = (offset: number) => {
      control.setSelectionRange(offset, offset);
      return control.selectionStart;
    };
    expect([1, 4, first.length + 2, value.length - 3, value.length].map(caret)).toEqual([1, 2, first.length + 2, value.length - second.length, value.length]);
    const height = box.getBoundingClientRect().height;
    await expect.poll(() => bound(box)).toBe(true);
    await expect.poll(() => box.querySelector("[data-ouro-picture]:not([data-ouro-markdown])")).not.toBeNull();
    expect(box.getBoundingClientRect().height).toBe(height);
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

  it("reports the words typed before the editor binds again as it binds, when the app's value is still behind them", async () => {
    const seen: string[] = [];
    const host = draw({ value: "", onValueChange: (value) => void seen.push(value) });
    const box = host.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    box.focus();
    flushSync(() => document.execCommand("insertText", false, "hi"));
    expect(seen).toEqual(["hi"]);
    await expect.poll(() => bound(box)).toBe(true);
    expect(seen).toEqual(["hi", "hi"]);
    expect(box.textContent).toBe("hi");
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
    expect(plain.hasAttribute("data-ouro-pressed-focus")).toBe(false);
    expect(host.querySelector("[data-ouro-pressed-within]")).toBeNull();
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

  it("reads and places a caret across a line break the browser draws as an element", () => {
    const box = boxOf(draw({ defaultValue: "ab" }));
    box.focus();
    box.innerHTML = "<p><span>a</span><br><span>b</span></p><p><br></p>";
    expect(box.value).toBe("a\nb\n");
    box.setSelectionRange(2, 2);
    expect(getSelection()!.anchorNode!.textContent).toBe("b");
    expect(caret(box)).toEqual([2, 2]);
  });

  it("reads a caret outside it as at its end, as a textarea's with no caret of its own", () => {
    const box = boxOf(draw({ defaultValue: "ab\ncd" }));
    getSelection()!.collapse(document.body, 0);
    expect(caret(box)).toEqual([5, 5]);
  });

  it("draws its lines as the editor does, a line to a paragraph and a line break in an empty one, with no placeholder over them", () => {
    const host = draw({ defaultValue: "a\n\nb", placeholder: "Write a message" });
    expect(boxOf(host).innerHTML).toBe('<p><span data-lexical-text="true">a</span></p><p><br></p><p><span data-lexical-text="true">b</span></p>');
    expect(host.querySelector("[data-ouro-composer-placeholder]")).toBeNull();
  });

  it("leaves the page's selection where it is when its text changes while it doesn't have focus", () => {
    const props = { label: "Message", format: "rich" as const, onSend: () => {}, onValueChange: () => {} };
    const host = draw({ ...props, value: "ab" });
    const box = boxOf(host);
    const elsewhere = document.createElement("p");
    elsewhere.textContent = "elsewhere";
    document.body.append(elsewhere);
    nodes.push(elsewhere);
    getSelection()!.collapse(elsewhere.firstChild, 3);
    flushSync(() => box.setRangeText("X", 0, 1));
    expect(box.value).toBe("Xb");
    expect([getSelection()!.anchorNode, getSelection()!.anchorOffset]).toEqual([elsewhere.firstChild, 3]);
    flushSync(() => roots.at(-1)!.render(<Composer {...props} value="cd" />));
    expect(box.value).toBe("cd");
    expect([getSelection()!.anchorNode, getSelection()!.anchorOffset]).toEqual([elsewhere.firstChild, 3]);
  });

  it("keeps the caret where the person types in a value the app holds", () => {
    const box = boxOf(mount(<Held start="abcd" />));
    box.focus();
    box.setSelectionRange(1, 1);
    flushSync(() => document.execCommand("insertText", false, "X"));
    expect(box.value).toBe("aXbcd");
    expect(caret(box)).toEqual([2, 2]);
  });

  it("takes a format through editorRef as nothing, and the focus back after a press of Send, before the editor binds", () => {
    const handle = createRef<ComposerEditor>();
    const host = draw({ defaultValue: "ab", editorRef: handle });
    const box = boxOf(host);
    handle.current!.format("bold");
    expect(box.value).toBe("ab");
    flushSync(() => host.querySelector<HTMLButtonElement>('[data-ouro-part="send"]')!.click());
    expect(document.activeElement).toBe(box);
    expect([box.value, ...caret(box)]).toEqual(["", 0, 0]);
  });

  it("binds on a second editor request after a failed press and replays the queued HTML paste", async () => {
    const seen: string[] = [];
    const box = boxOf(draw({ onValueChange: (value) => void seen.push(value) }));
    const runner = Reflect.get(window, "__vitest_browser_runner__");
    const load = vi.spyOn(runner, "wrapDynamicImport").mockRejectedValueOnce(new TypeError("Importing a module script failed."));
    try {
      await act(async () => void box.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
      expect(load).toHaveBeenCalled();
      expect(bound(box)).toBe(false);
    } finally {
      load.mockRestore();
    }
    box.focus();
    const data = new DataTransfer();
    data.setData("text/plain", "Kept");
    data.setData("text/html", "<b>Kept</b>");
    await act(async () => void box.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true })));
    await expect.poll(() => seen.at(-1)).toBe("**Kept**");
    expect(bound(box)).toBe(true);
  });

  it("takes a plain paste, a pasteText callback, and ⌘⇧V with HTML as plain text at once", async () => {
    const seen: string[] = [];
    const box = boxOf(draw({ defaultValue: "ab", onValueChange: (value) => void seen.push(value) }));
    box.focus();
    box.setSelectionRange(1, 1);
    const plain = new DataTransfer();
    plain.setData("text/plain", "X");
    const first = new ClipboardEvent("paste", { clipboardData: plain, bubbles: true, cancelable: true });
    flushSync(() => box.dispatchEvent(first));
    // A paste whose default is prevented is one the browser doesn't also put in.
    expect(first.defaultPrevented).toBe(true);
    expect(box.value).toBe("aXb");

    flushSync(() => box.dispatchEvent(new KeyboardEvent("keydown", { key: "v", metaKey: true, shiftKey: true, bubbles: true, cancelable: true })));
    const rich = new DataTransfer();
    rich.setData("text/plain", "Y");
    rich.setData("text/html", "<b>Y</b>");
    const second = new ClipboardEvent("paste", { clipboardData: rich, bubbles: true, cancelable: true });
    flushSync(() => box.dispatchEvent(second));
    expect(second.defaultPrevented).toBe(true);
    expect(box.value).toBe("aXYb");
    expect(box.querySelector("b")).toBeNull();

    // The plain-paste flag resets after consuming ⌘⇧V, so the next HTML paste replays formatted.
    const nextHtml = new DataTransfer();
    nextHtml.setData("text/plain", "Z");
    nextHtml.setData("text/html", "<b>Z</b>");
    flushSync(() => box.dispatchEvent(new ClipboardEvent("paste", { clipboardData: nextHtml, bubbles: true, cancelable: true })));
    await expect.poll(() => bound(box)).toBe(true);
    await expect.poll(() => seen.at(-1)).toBe("aXY**Z**b");

    forgetRichEditor();
    const custom = boxOf(draw({ defaultValue: "ab", pasteText: () => "Z" }));
    custom.focus();
    custom.setSelectionRange(1, 1);
    const html = new DataTransfer();
    html.setData("text/plain", "ignored");
    html.setData("text/html", "<b>ignored</b>");
    flushSync(() => custom.dispatchEvent(new ClipboardEvent("paste", { clipboardData: html, bubbles: true, cancelable: true })));
    expect(custom.value).toBe("aZb");
  });

  it("puts a plain paste's carriage returns and Unicode line separators in as line breaks before the editor binds", () => {
    const box = boxOf(draw({ defaultValue: "ab" }));
    box.focus();
    box.setSelectionRange(1, 1);
    const data = new DataTransfer();
    data.setData("text/plain", "X\u2028Y\rZ\u2029W");
    flushSync(() => box.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true })));
    expect(box.value).toBe("aX\nY\nZ\nWb");
  });

  it("defers binding the rich editor past paint when empty, and binds on pointer enter, pointer down, typing or the idle fallback", async () => {
    await preloadRichEditor();
    const raf = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const idle = draw();
    const idleBox = boxOf(idle);
    expect(bound(idleBox)).toBe(false);
    await raf();
    await raf();
    expect(bound(idleBox)).toBe(false);
    await act(async () => void vi.advanceTimersByTime(449));
    expect(bound(idleBox)).toBe(false);
    await act(async () => void vi.advanceTimersByTime(1));
    expect(bound(idleBox)).toBe(true);

    // Escape and Tab leave an idle empty box unbound; an editing key binds it at once.
    const keyed = draw();
    const keyedBox = boxOf(keyed);
    keyedBox.focus();
    await act(async () => {
      keyedBox.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
      keyedBox.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
    });
    expect(bound(keyedBox)).toBe(false);
    await act(async () => void keyedBox.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true, cancelable: true })));
    expect(bound(keyedBox)).toBe(true);

    // Pointer enter on the composer and pointer down on the box both bind immediately.
    const hovered = draw();
    const hoveredBox = boxOf(hovered);
    expect(bound(hoveredBox)).toBe(false);
    await act(async () => void hovered.querySelector("[data-ouro='composer']")!.dispatchEvent(new PointerEvent("pointerover", { bubbles: true })));
    expect(bound(hoveredBox)).toBe(true);

    const pressed = draw();
    const pressedBox = boxOf(pressed);
    expect(bound(pressedBox)).toBe(false);
    await act(async () => void pressedBox.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
    expect(bound(pressedBox)).toBe(true);

    // Unmounting at any stage before the idle bind fires cancels the pending frames and timer so the cold module stays unloaded.
    const flushTask = () =>
      new Promise<void>((resolve) => {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => resolve();
        channel.port2.postMessage(0);
      });
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "requestAnimationFrame", "cancelAnimationFrame"] });
    for (const framesBeforeUnmount of [0, 1, 2]) {
      forgetRichEditor();
      const gone = draw();
      const goneRoot = roots.pop()!;
      await act(async () => {});
      for (let i = 0; i < framesBeforeUnmount; i++) vi.advanceTimersToNextFrame();
      await act(async () => goneRoot.unmount());
      await act(async () => void vi.advanceTimersByTime(600));
      await flushTask();
      expect(gone.childElementCount).toBe(0);
      expect(richEditorModule()).toBeUndefined();
    }
    vi.useRealTimers();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });

    // When the module is cold, a pointer press requests and binds it without waiting on the idle timer.
    forgetRichEditor();
    const cold = draw();
    const coldBox = boxOf(cold);
    expect(bound(coldBox)).toBe(false);
    await act(async () => void coldBox.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })));
    await act(async () => {
      await import("@/registry/ouro/components/ouro/composer/composer-parts");
    });
    expect(bound(coldBox)).toBe(true);
    vi.useRealTimers();
  });

  it.each(["quote", "codeBlock"] as const)("replays early rich %s formatting across the text typed before binding", async (format) => {
    const handle = createRef<ComposerEditor>();
    const host = draw({ editorRef: handle, defaultValue: "one\ntwo" });
    const box = boxOf(host);
    box.focus();
    box.setSelectionRange(5, 5);
    flushSync(() => handle.current!.format(format));
    flushSync(() => document.execCommand("insertText", false, "X"));
    await expect.poll(() => bound(box)).toBe(true);
    expect(box.querySelector(format === "quote" ? "blockquote" : "code")?.textContent).toBe("tXwo");
    expect([box.selectionStart, box.selectionEnd]).toEqual([6, 6]);
    await userEvent.keyboard("Y");
    await expect.poll(() => box.querySelector(format === "quote" ? "blockquote" : "code")?.textContent).toBe("tXYwo");
  });

  it.each(["quote", "codeBlock"] as const)("replays early rich %s formatting on every line put in before binding", async (format) => {
    const handle = createRef<ComposerEditor>();
    const box = boxOf(draw({ editorRef: handle, defaultValue: "one\ntwo" }));
    box.focus();
    box.setSelectionRange(5, 5);
    flushSync(() => handle.current!.format(format));
    flushSync(() => handle.current!.insert("X\nY"));
    await expect.poll(() => bound(box)).toBe(true);
    expect(box.querySelector(format === "quote" ? "blockquote" : "code")?.textContent).toBe("tXYwo");
    expect([box.selectionStart, box.selectionEnd]).toEqual([8, 8]);
  });

  it("replays early formatting pressed before the editor binds across words typed since, keeping the mark active, and skips read-only boxes", async () => {
    const mod = isApple() ? { metaKey: true } : { ctrlKey: true };
    const seen: string[] = [];
    const host = draw({ onValueChange: (value) => void seen.push(value) });
    const box = boxOf(host);
    box.focus();
    flushSync(() => box.dispatchEvent(new KeyboardEvent("keydown", { key: "b", code: "KeyB", ...mod, bubbles: true, cancelable: true })));
    flushSync(() => document.execCommand("insertText", false, "bold"));
    await expect.poll(() => bound(box)).toBe(true);
    await expect.poll(() => seen.at(-1)).toBe("**bold**");
    await userEvent.keyboard("!");
    await expect.poll(() => seen.at(-1)).toBe("**bold!**");

    // Mid-line Mod+B compares only the prefix before the caret, so typing inside existing text formats the inserted run.
    forgetRichEditor();
    const midSeen: string[] = [];
    const midHost = draw({ defaultValue: "ac", onValueChange: (value) => void midSeen.push(value) });
    const midBox = boxOf(midHost);
    midBox.focus();
    midBox.setSelectionRange(1, 1);
    flushSync(() => midBox.dispatchEvent(new KeyboardEvent("keydown", { key: "b", code: "KeyB", ...mod, bubbles: true, cancelable: true })));
    flushSync(() => document.execCommand("insertText", false, "b"));
    await expect.poll(() => bound(midBox)).toBe(true);
    await expect.poll(() => midSeen.at(-1)).toBe("a**b**c");

    // Collapsed Mod+B with no typing before bind leaves bold armed for the next typed character.
    forgetRichEditor();
    const toggleSeen: string[] = [];
    const toggleHost = draw({ defaultValue: "ab", offsets: "markdown", onValueChange: (value) => void toggleSeen.push(value) });
    const toggleBox = boxOf(toggleHost);
    toggleBox.focus();
    toggleBox.setSelectionRange(2, 2);
    flushSync(() => toggleBox.dispatchEvent(new KeyboardEvent("keydown", { key: "b", code: "KeyB", ...mod, bubbles: true, cancelable: true })));
    await expect.poll(() => bound(toggleBox)).toBe(true);
    await userEvent.keyboard("c");
    await expect.poll(() => toggleSeen.at(-1)).toBe("ab**c**");

    // Replacing text before the saved caret offset cancels range replay so unrelated characters are not formatted.
    forgetRichEditor();
    const editedSeen: string[] = [];
    const handle = createRef<ComposerEditor>();
    const editedHost = draw({ defaultValue: "ab", editorRef: handle, onValueChange: (value) => void editedSeen.push(value) });
    const editedBox = boxOf(editedHost);
    editedBox.focus();
    editedBox.setSelectionRange(2, 2);
    handle.current!.format("bold");
    flushSync(() => editedBox.setRangeText("xyz", 0, 2));
    await expect.poll(() => bound(editedBox)).toBe(true);
    expect(editedSeen.at(-1)).toBe("xyz");
    expect(editedBox.querySelector("strong")).toBeNull();

    // Selecting a range after collapsed Mod+B + typing replays format on that selection rather than the typed range.
    forgetRichEditor();
    const rangeSeen: string[] = [];
    const rangeHost = draw({ onValueChange: (value) => void rangeSeen.push(value) });
    const rangeBox = boxOf(rangeHost);
    rangeBox.focus();
    flushSync(() => rangeBox.dispatchEvent(new KeyboardEvent("keydown", { key: "b", code: "KeyB", ...mod, bubbles: true, cancelable: true })));
    flushSync(() => document.execCommand("insertText", false, "ab"));
    rangeBox.setSelectionRange(1, 2);
    await expect.poll(() => bound(rangeBox)).toBe(true);
    await expect.poll(() => rangeSeen.at(-1)).toBe("a**b**");

    // A non-collapsed selection formatted before bind formats that selection; collapsing it before bind leaves it unformatted.
    forgetRichEditor();
    const selSeen: string[] = [];
    const selHandle = createRef<ComposerEditor>();
    const selHost = draw({ defaultValue: "ab", editorRef: selHandle, onValueChange: (value) => void selSeen.push(value) });
    const selBox = boxOf(selHost);
    selBox.focus();
    selBox.setSelectionRange(0, 2);
    selHandle.current!.format("bold");
    await expect.poll(() => bound(selBox)).toBe(true);
    await expect.poll(() => selSeen.at(-1)).toBe("**ab**");

    forgetRichEditor();
    const collapsedHandle = createRef<ComposerEditor>();
    const collapsedHost = draw({ defaultValue: "ab", editorRef: collapsedHandle });
    const collapsedBox = boxOf(collapsedHost);
    collapsedBox.focus();
    collapsedBox.setSelectionRange(0, 2);
    collapsedHandle.current!.format("bold");
    collapsedBox.setSelectionRange(2, 2);
    await expect.poll(() => bound(collapsedBox)).toBe(true);
    expect(collapsedBox.querySelector("strong")).toBeNull();

    // Unfocused format before bind does not range-format text typed after focusing.
    forgetRichEditor();
    const unfocusedHandle = createRef<ComposerEditor>();
    const unfocusedHost = draw({ editorRef: unfocusedHandle });
    const unfocusedBox = boxOf(unfocusedHost);
    unfocusedHandle.current!.format("bold");
    unfocusedBox.focus();
    flushSync(() => document.execCommand("insertText", false, "x"));
    await expect.poll(() => bound(unfocusedBox)).toBe(true);
    expect(unfocusedBox.querySelector("strong")).toBeNull();

    // On a warm empty box, editorRef.format binds immediately while readOnly ignores it without binding.
    await preloadRichEditor();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const roHandle = createRef<ComposerEditor>();
    const roHost = draw({ readOnly: true, editorRef: roHandle });
    const roBox = boxOf(roHost);
    await act(async () => void roHandle.current!.format("bold"));
    expect(bound(roBox)).toBe(false);

    const immediateHandle = createRef<ComposerEditor>();
    const immediateHost = draw({ editorRef: immediateHandle });
    const immediateBox = boxOf(immediateHost);
    await act(async () => void immediateHandle.current!.format("bold"));
    expect(bound(immediateBox)).toBe(true);
    vi.useRealTimers();
  });

  it("replays ⌘K pressed before the editor binds to open the link popover once bound, and ignores Shift, Alt and readOnly", async () => {
    const ignored = draw();
    const ignoredBox = boxOf(ignored);
    ignoredBox.focus();
    const withShift = new KeyboardEvent("keydown", { key: "k", metaKey: true, shiftKey: true, bubbles: true, cancelable: true });
    const withAlt = new KeyboardEvent("keydown", { key: "k", ctrlKey: true, altKey: true, bubbles: true, cancelable: true });
    flushSync(() => {
      ignoredBox.dispatchEvent(withShift);
      ignoredBox.dispatchEvent(withAlt);
    });
    expect(withShift.defaultPrevented).toBe(false);
    expect(withAlt.defaultPrevented).toBe(false);

    const locked = draw({ readOnly: true });
    const lockedBox = boxOf(locked);
    lockedBox.focus();
    const lockedKey = new KeyboardEvent("keydown", { key: "k", metaKey: true, bubbles: true, cancelable: true });
    flushSync(() => lockedBox.dispatchEvent(lockedKey));
    expect(lockedKey.defaultPrevented).toBe(false);

    await preloadRichEditor();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const host = draw();
    const box = boxOf(host);
    const bubbled: string[] = [];
    const listen = (event: KeyboardEvent) => void bubbled.push(event.key);
    host.addEventListener("keydown", listen);
    box.focus();
    const shortcut = new KeyboardEvent("keydown", { key: "K", ctrlKey: true, bubbles: true, cancelable: true });
    await act(async () => void box.dispatchEvent(shortcut));
    host.removeEventListener("keydown", listen);
    expect(shortcut.defaultPrevented).toBe(true);
    expect(bubbled).toEqual([]);
    expect(bound(box)).toBe(true);
    vi.useRealTimers();
    await expect.poll(() => document.querySelector("[data-ouro-composer-link]")).not.toBeNull();
  });

  it("replays an HTML paste before the editor binds through the allowlist, and keeps ⌘⇧V plain text even when the editor binds between keydown and paste", async () => {
    // Focused cold HTML paste replays at the caret once bound.
    const focusedSeen: string[] = [];
    const focused = draw({ defaultValue: "ab", onValueChange: (value) => void focusedSeen.push(value) });
    const focusedBox = boxOf(focused);
    focusedBox.focus();
    focusedBox.setSelectionRange(1, 1);
    const htmlData = new DataTransfer();
    htmlData.setData("text/plain", "X");
    htmlData.setData("text/html", "<b>X</b>");
    flushSync(() => focusedBox.dispatchEvent(new ClipboardEvent("paste", { clipboardData: htmlData, bubbles: true, cancelable: true })));
    await expect.poll(() => bound(focusedBox)).toBe(true);
    await expect.poll(() => focusedSeen.at(-1)).toBe("a**X**b");

    // HTML that strips to nothing falls back to text/plain on replay, and pasting HTML into a warm empty box binds at once.
    await preloadRichEditor();
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const fbSeen: string[] = [];
    const fbHost = draw({ onValueChange: (value) => void fbSeen.push(value) });
    const fbBox = boxOf(fbHost);
    fbBox.focus();
    const stripped = new DataTransfer();
    stripped.setData("text/plain", "fallback");
    stripped.setData("text/html", "<script>bad</script>");
    await act(async () => void fbBox.dispatchEvent(new ClipboardEvent("paste", { clipboardData: stripped, bubbles: true, cancelable: true })));
    expect(bound(fbBox)).toBe(true);
    vi.useRealTimers();
    await expect.poll(() => fbSeen.at(-1)).toBe("fallback");

    // Unfocused cold HTML paste replays at the end once bound.
    forgetRichEditor();
    const unfocusedSeen: string[] = [];
    const unfocused = draw({ defaultValue: "ab", onValueChange: (value) => void unfocusedSeen.push(value) });
    const unfocusedBox = boxOf(unfocused);
    getSelection()!.removeAllRanges();
    const italicData = new DataTransfer();
    italicData.setData("text/plain", "Y");
    italicData.setData("text/html", "<em>Y</em>");
    flushSync(() => unfocusedBox.dispatchEvent(new ClipboardEvent("paste", { clipboardData: italicData, bubbles: true, cancelable: true })));
    await expect.poll(() => bound(unfocusedBox)).toBe(true);
    await expect.poll(() => unfocusedSeen.at(-1)).toBe("ab_Y_");

    // Keys other than Mod+Shift+V (without Alt) do not arm plain paste before bind, so HTML still replays formatted.
    for (const init of [
      { key: "v", metaKey: true, shiftKey: true, altKey: true },
      { key: "V", shiftKey: true },
      { key: "v", metaKey: true },
      { key: "x", metaKey: true, shiftKey: true },
    ]) {
      forgetRichEditor();
      const nonPlainSeen: string[] = [];
      const nonPlainHost = draw({ onValueChange: (value) => void nonPlainSeen.push(value) });
      const nonPlainBox = boxOf(nonPlainHost);
      nonPlainBox.focus();
      flushSync(() => nonPlainBox.dispatchEvent(new KeyboardEvent("keydown", { ...init, bubbles: true, cancelable: true })));
      const data = new DataTransfer();
      data.setData("text/plain", "x");
      data.setData("text/html", "<b>x</b>");
      flushSync(() => nonPlainBox.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true })));
      await expect.poll(() => bound(nonPlainBox)).toBe(true);
      await expect.poll(() => nonPlainSeen.at(-1)).toBe("**x**");
    }

    // Warm first-keystroke Mod+Shift+V: keydown triggers immediate Lexical bind before the paste event arrives;
    // the shared plainPasteRef ensures Lexical still pastes plain text and resets for the next paste.
    await preloadRichEditor();
    const warmSeen: string[] = [];
    const warmHost = draw({ onValueChange: (value) => void warmSeen.push(value) });
    const warmBox = boxOf(warmHost);
    expect(bound(warmBox)).toBe(false);
    warmBox.focus();
    await act(async () => void warmBox.dispatchEvent(new KeyboardEvent("keydown", { key: "V", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true })));
    await expect.poll(() => bound(warmBox)).toBe(true);
    const plainData = new DataTransfer();
    plainData.setData("text/plain", "raw");
    plainData.setData("text/html", "<b>raw</b>");
    await act(async () => void warmBox.dispatchEvent(new ClipboardEvent("paste", { clipboardData: plainData, bubbles: true, cancelable: true })));
    await expect.poll(() => warmSeen.at(-1)).toBe("raw");
    expect(warmBox.querySelector("strong, b")).toBeNull();
    const boldData = new DataTransfer();
    boldData.setData("text/plain", "bold");
    boldData.setData("text/html", "<b>bold</b>");
    await act(async () => void warmBox.dispatchEvent(new ClipboardEvent("paste", { clipboardData: boldData, bubbles: true, cancelable: true })));
    await expect.poll(() => warmSeen.at(-1)).toBe("raw**bold**");
  });

  it("sends on Enter, and the key goes no further, while other keys and a press go on", () => {
    const sent: string[] = [];
    const host = draw({ defaultValue: "hi", onSend: (text) => void sent.push(text) });
    const box = boxOf(host);
    const passed: string[] = [];
    const listen = (event: KeyboardEvent) => void passed.push(event.key);
    host.addEventListener("keydown", listen);
    box.focus();
    box.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    flushSync(() => box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
    flushSync(() => box.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true, cancelable: true })));
    host.removeEventListener("keydown", listen);
    expect(sent).toEqual(["hi"]);
    expect(passed).toEqual(["a"]);
  });
});

describe("Composer rich mode, once its editor has bound", () => {
  it("reports the editor's Markdown, never the box's plain words", async () => {
    const seen: string[] = [];
    const host = draw({ defaultValue: "**a** b", onValueChange: (value) => void seen.push(value) });
    const box = host.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    await expect.poll(() => bound(box)).toBe(true);
    box.focus();
    await userEvent.keyboard("{End}c");
    await expect.poll(() => seen.at(-1)).toBe("**a** bc");
    expect(seen.filter((value) => !value.includes("**"))).toEqual([]);
  });

  it("leaves a value the app sets to the editor, which draws its formatting, and never its Markdown marks as words", async () => {
    const props = { label: "Message", format: "rich" as const, onSend: () => {}, onValueChange: () => {} };
    const host = draw({ ...props, value: "ab" });
    const box = host.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    await expect.poll(() => bound(box)).toBe(true);
    const drawn: string[] = [];
    const observer = new MutationObserver((records) => records.forEach((record) => record.addedNodes.forEach((node) => void drawn.push(node.textContent ?? ""))));
    observer.observe(box, { childList: true, subtree: true });
    try {
      await act(async () => roots.at(-1)!.render(<Composer {...props} value="**x** y" />));
      await expect.poll(() => box.querySelector("strong")?.textContent).toBe("x");
      expect(box.textContent).toBe("x y");
      drawn.push(...observer.takeRecords().flatMap((record) => [...record.addedNodes].map((node) => node.textContent ?? "")));
      expect(drawn.filter((text) => text.includes("*"))).toEqual([]);
    } finally {
      observer.disconnect();
    }
  });

  it("carries the editor's own inline styles from its first frame, so binding changes none of them", async () => {
    const box = draw({ defaultValue: "ab" }).querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    const first = box.style.cssText;
    expect([box.style.whiteSpace, box.style.wordBreak]).toEqual(["pre-wrap", "break-word"]);
    await expect.poll(() => bound(box)).toBe(true);
    expect(box.style.cssText).toBe(first);
  });

  it("points at its marks' description once the editor binds, and follows the marks as they change", async () => {
    const props = { label: "Message", format: "rich" as const, onSend: () => {}, defaultValue: "a b" };
    const host = draw({ ...props, highlights: [{ start: 2, end: 3, label: "Suggested" }] });
    const box = host.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    expect(box.getAttribute("aria-describedby")).toBeNull();
    await expect.poll(() => document.getElementById(box.getAttribute("aria-describedby") ?? "")?.textContent).toBe("Suggested: “b”.");
    await act(async () => roots.at(-1)!.render(<Composer {...props} highlights={[]} />));
    await expect.poll(() => box.getAttribute("aria-describedby")).toBeNull();
  });

  it("points at its marks' description from the first frame when the editor has loaded already, so the editor's report changes nothing", async () => {
    await preloadRichEditor();
    const changes: MutationRecord[] = [];
    const observer = new MutationObserver((records) => void changes.push(...records));
    const watch = (host: HTMLElement) => observer.observe(host, { subtree: true, attributes: true, attributeFilter: ["aria-describedby"] });
    try {
      const marked = mount(<Composer label="Message" format="rich" onSend={() => {}} defaultValue="a b" highlights={[{ start: 2, end: 3, label: "Suggested" }]} />, watch);
      const plain = mount(<Composer label="Message" format="rich" onSend={() => {}} defaultValue="a b" />, watch);
      const [box, other] = [marked, plain].map((host) => host.querySelector<HTMLElement>("[data-ouro-composer-editor][data-lexical-editor]")!);
      expect(document.getElementById(box!.getAttribute("aria-describedby")!)?.textContent).toBe("Suggested: “b”.");
      expect(other!.getAttribute("aria-describedby")).toBeNull();
      await act(async () => {});
      changes.push(...observer.takeRecords());
      expect(changes).toEqual([]);
    } finally {
      observer.disconnect();
    }
  });
});
