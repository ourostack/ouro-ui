import { createRef, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Composer, type ComposerEditor } from "@/registry/ouro/components/ouro/composer/composer";
import { forgetRichEditor } from "@/registry/ouro/components/ouro/composer/composer-styles";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

type Control = HTMLElement & { value: string; selectionStart: number; selectionEnd: number; setSelectionRange(start: number, end: number): void };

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
  const find = () => host.querySelector<HTMLElement>("[data-ouro-composer-editor][data-lexical-editor]");
  await expect.poll(find).not.toBeNull();
  return { host, editor: find()! };
}

afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  hosts.splice(0).forEach((host) => host.remove());
});

it.each([
  [0, 9, "Peer", "@[Peer](peer)"],
  [1, 6, "APeerday", "**A**@[Peer](peer)day"],
])("replaces rich text offsets %i–%i with Markdown across marks", async (start, end, expected, markdown) => {
  const handle = createRef<ComposerEditor>();
  const sent = vi.fn();
  const { editor } = await render(<Composer label="Reply" format="rich" editorRef={handle} defaultValue="**Ask** today" onSend={sent} />);
  const control = editor as Control;
  await act(async () => control.focus());
  control.setSelectionRange(start, end);
  await act(async () => handle.current!.insert("@[Peer](peer)", { format: "markdown" }));
  expect(editor.textContent).toBe(expected);
  expect(editor.querySelector("[data-ouro-mention]")?.textContent).toBe("Peer");
  await userEvent.keyboard("{Enter}");
  expect(sent.mock.calls[0]?.[0]).toBe(markdown);
});

it("keeps rich Markdown insertion neighbours, text offsets, focus and one-step undo", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const handle = createRef<ComposerEditor>();
  const { editor } = await render(<Composer label="Reply" format="rich" editorRef={handle} defaultValue="**Ask** today after [lunch](https://example.test/lunch)." onSend={() => {}} />);
  const control = editor as Control;
  await act(async () => control.focus());
  control.setSelectionRange(4, 9);
  await act(async () => handle.current!.insert("@[Peer](peer)", { format: "markdown" }));
  expect(editor.querySelector("[data-ouro-mention]")?.textContent).toBe("Peer");
  expect(editor.querySelector("strong")?.textContent).toBe("Ask");
  expect(editor.querySelector("a")?.getAttribute("href")).toBe("https://example.test/lunch");
  expect(document.activeElement).toBe(editor);
  expect(control.selectionStart).toBe(control.value.indexOf(" after"));
  expect(control.selectionEnd).toBe(control.selectionStart);
  const mod = /Mac|iPhone|iPad|iPod/.test(navigator.platform) ? "Meta" : "Control";
  await userEvent.keyboard(`{${mod}>}z{/${mod}}`);
  await expect.poll(() => editor.textContent).toBe("Ask today after lunch.");
  expect([control.selectionStart, control.selectionEnd]).toEqual([4, 9]);
  await act(async () => handle.current!.insert("@[Guest](guest)", { format: "text" }));
  expect(editor.querySelector("[data-ouro-mention]")).toBeNull();
  expect(editor.textContent).toBe("Ask @[Guest](guest) after lunch.");
});

it.each([false, true])("inserts rich Markdown without a selection unless read-only (%s)", async (readOnly) => {
  const handle = createRef<ComposerEditor>();
  const { editor } = await render(<Composer label="Reply" format="rich" editorRef={handle} defaultValue="Ask " readOnly={readOnly} onSend={() => {}} />);
  await act(async () => handle.current!.insert("@[Peer](peer)", { format: "markdown" }));
  expect(editor.textContent).toBe(readOnly ? "Ask " : "Ask Peer");
  expect(editor.querySelector("[data-ouro-mention]")?.textContent).toBe(readOnly ? undefined : "Peer");
});

it.each([false, true])("inserts Markdown before the rich editor binds unless read-only (%s)", async (readOnly) => {
  forgetRichEditor();
  const handle = createRef<ComposerEditor>();
  const host = document.createElement("div");
  host.style.width = "480px";
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  flushSync(() => root.render(<Composer label="Reply" format="rich" editorRef={handle} defaultValue="Ask today" readOnly={readOnly} onSend={() => {}} />));
  const editor = host.querySelector<Control>("[data-ouro-composer-editor]")!;
  expect(editor.hasAttribute("data-lexical-editor")).toBe(false);
  await act(async () => {
    editor.focus();
    editor.setSelectionRange(4, 9);
    handle.current!.insert("@[Peer](peer)", { format: "markdown" });
    if (readOnly) host.querySelector('[data-ouro="composer"]')?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
  });
  await expect.poll(() => editor.hasAttribute("data-lexical-editor")).toBe(true);
  expect(editor.textContent).toBe(readOnly ? "Ask today" : "Ask Peer");
  expect(editor.querySelector("[data-ouro-mention]")?.textContent).toBe(readOnly ? undefined : "Peer");
  expect(document.activeElement).toBe(editor);
  expect([editor.selectionStart, editor.selectionEnd]).toEqual(readOnly ? [4, 9] : [editor.value.length, editor.value.length]);
});

it("applies and removes rich lists through the formatting API", async () => {
  const handle = createRef<ComposerEditor>();
  const { editor } = await render(<Composer label="Reply" format="rich" editorRef={handle} defaultValue="Lanterns" onSend={() => {}} />);
  await userEvent.click(editor);
  for (const [format, tag] of [["bullets", "ul"], ["numbers", "ol"]] as const) {
    await act(async () => handle.current!.format(format));
    await expect.poll(() => editor.querySelector(`${tag} li`)?.textContent).toBe("Lanterns");
    await act(async () => handle.current!.format(format));
    await expect.poll(() => editor.querySelector(tag)).toBeNull();
  }
});

it("ignores rich list and link formatting in a read-only editor", async () => {
  const handle = createRef<ComposerEditor>();
  const { editor } = await render(<Composer label="Reply" format="rich" editorRef={handle} defaultValue="Lanterns" readOnly onSend={() => {}} />);
  await userEvent.click(editor);
  await act(async () => {
    handle.current!.format("bullets");
    handle.current!.format("numbers");
    handle.current!.format("link");
  });
  expect(editor.textContent).toBe("Lanterns");
  expect(editor.querySelector("ul, ol, a")).toBeNull();
  expect(document.querySelector("[data-ouro-composer-link]")).toBeNull();
});

it("anchors link entry to the selected rich text and links that selection", async () => {
  const handle = createRef<ComposerEditor>();
  const { editor, host } = await render(<Composer label="Reply" format="rich" editorRef={handle} defaultValue="A little light" onSend={() => {}} />);
  await userEvent.click(editor);
  (editor as Control).setSelectionRange(2, 8);
  const range = window.getSelection()!.getRangeAt(0);
  const selected = range.getBoundingClientRect();
  await act(async () => handle.current!.format("link"));
  await expect.poll(() => document.querySelector("[data-ouro-composer-link]")).not.toBeNull();
  expect(host.querySelector("[data-ouro-composer-link-selection]")).not.toBeNull();
  const anchor = host.querySelector<HTMLElement>("[data-ouro-composer-link-anchor]")!;
  expect(anchor.getBoundingClientRect().width).toBeGreaterThan(0);
  expect(Math.abs(anchor.getBoundingClientRect().left - selected.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(anchor.getBoundingClientRect().top - selected.top)).toBeLessThanOrEqual(1);
  const drawn = host.querySelector('[data-slot="composer-link-selection-rect"]')!.getBoundingClientRect();
  for (const side of ["left", "top", "width", "height"] as const) expect(Math.abs(drawn[side] - selected[side])).toBeLessThanOrEqual(1);
  await userEvent.fill(page.getByRole("textbox", { name: "Link address" }), "https://example.com/light");
  await userEvent.click(page.getByRole("button", { name: "Add link", exact: true }));
  await expect.poll(() => editor.querySelector("a")?.textContent).toBe("little");
});

it.each(["native input", "editor insertion"] as const)("keeps the active rich line inside folded padding after %s", async (method) => {
  const handle = createRef<ComposerEditor>();
  const { editor, host } = await render(<Composer label="Reply" format="rich" editorRef={handle} defaultExpanded={false} maxRows={2} defaultValue="A little light" onSend={() => {}} />);
  host.style.width = "320px";
  await act(async () => editor.focus());
  const thought = " for an evening with music, warm bread, and good company around the table.";
  if (method === "native input") await userEvent.fill(editor, `A little light${thought}`);
  else await act(async () => handle.current!.insert(thought));
  await expect.poll(() => {
    const leaves = editor.querySelectorAll("[data-lexical-text]");
    const text = leaves[leaves.length - 1]!.firstChild!;
    const range = document.createRange();
    range.selectNodeContents(text);
    range.setStart(text, text.textContent!.length - 1);
    return range.getBoundingClientRect().bottom - editor.getBoundingClientRect().bottom + parseFloat(getComputedStyle(editor).paddingBottom);
  }).toBeLessThanOrEqual(1);
  expect(editor.scrollTop).toBeGreaterThan(0);
  await act(async () => (editor as Control).setSelectionRange(0, 0));
  await expect.poll(() => {
    const range = document.createRange();
    const text = editor.querySelector("[data-lexical-text]")!.firstChild!;
    range.setStart(text, 0);
    range.setEnd(text, 1);
    return editor.getBoundingClientRect().top + parseFloat(getComputedStyle(editor).paddingTop) - range.getBoundingClientRect().top;
  }).toBeLessThanOrEqual(1);
});

/** How far the link field's anchor is from the first letters of `word`, and where those letters are. */
function anchorGap(host: HTMLElement, editor: HTMLElement, word: string) {
  const text = [...editor.querySelectorAll("[data-lexical-text]")].find((leaf) => leaf.textContent!.includes(word))!.firstChild!;
  const range = document.createRange();
  const start = text.textContent!.indexOf(word);
  range.setStart(text, start);
  range.setEnd(text, start + word.length);
  const at = range.getBoundingClientRect();
  const anchor = host.querySelector("[data-ouro-composer-link-anchor]")!.getBoundingClientRect();
  return { at, gap: Math.max(Math.abs(anchor.left - at.left), Math.abs(anchor.top - at.top)) };
}

it("keeps the link field at its words when the composer narrows", async () => {
  const handle = createRef<ComposerEditor>();
  const text = "An evening with music, warm bread and good company around the lantern";
  const { editor, host } = await render(<Composer label="Reply" format="rich" editorRef={handle} defaultValue={text} onSend={() => {}} />);
  await act(async () => editor.focus());
  (editor as Control).setSelectionRange(text.length - "lantern".length, text.length);
  await act(async () => handle.current!.format("link"));
  await expect.poll(() => document.querySelector("[data-ouro-composer-link]")).not.toBeNull();
  const before = anchorGap(host, editor, "lantern");
  expect(before.gap).toBeLessThanOrEqual(1);
  host.style.width = "260px";
  expect(anchorGap(host, editor, "lantern").at.top).not.toBe(before.at.top);
  await expect.poll(() => anchorGap(host, editor, "lantern").gap).toBeLessThanOrEqual(1);
});

const lines = Array.from({ length: 12 }, (_, index) => `Lantern ${String.fromCharCode(97 + index)}`);

async function renderFolded(value = lines.join("\n")) {
  const handle = createRef<ComposerEditor>();
  const rendered = await render(<Composer label="Reply" format="rich" editorRef={handle} defaultExpanded={false} maxRows={3} defaultValue={value} onSend={() => {}} />);
  const editor = rendered.editor as Control;
  await act(async () => editor.focus());
  expect(editor.scrollHeight).toBeGreaterThan(editor.clientHeight * 2);
  return { ...rendered, editor, handle };
}

it("keeps the link field at its words when the draft scrolls", async () => {
  const { editor, host, handle } = await renderFolded();
  editor.setSelectionRange(0, 7);
  await act(async () => handle.current!.format("link"));
  await expect.poll(() => document.querySelector("[data-ouro-composer-link]")).not.toBeNull();
  editor.scrollTop = 0;
  await expect.poll(() => anchorGap(host, editor, "Lantern a").gap).toBeLessThanOrEqual(1);
  const before = anchorGap(host, editor, "Lantern a").at.top;
  editor.scrollTop = 12;
  expect(anchorGap(host, editor, "Lantern a").at.top).toBeLessThan(before);
  await expect.poll(() => anchorGap(host, editor, "Lantern a").gap).toBeLessThanOrEqual(1);
});

it.each(["elsewhere on the page", "nowhere"])("opens the link field at the box when the page's selection is %s", async (place) => {
  const handle = createRef<ComposerEditor>();
  const { editor, host } = await render(<Composer label="Reply" format="rich" editorRef={handle} defaultValue="A little light" onSend={() => {}} />);
  const outside = document.createElement("p");
  outside.textContent = "Outside";
  host.append(outside);
  await act(async () => editor.focus());
  (editor as Control).setSelectionRange(2, 8);
  await act(async () => {
    if (place === "nowhere") document.getSelection()!.removeAllRanges();
    else document.getSelection()!.selectAllChildren(outside);
    handle.current!.format("link");
  });
  await expect.poll(() => document.querySelector("[data-ouro-composer-link]")).not.toBeNull();
  expect(host.querySelector("[data-ouro-composer-link-selection]")).toBeNull();
  const anchor = host.querySelector("[data-ouro-composer-link-anchor]")!.getBoundingClientRect();
  const box = editor.getBoundingClientRect();
  expect(anchor.top).toBeGreaterThanOrEqual(box.top - 1);
  expect(anchor.bottom).toBeLessThanOrEqual(box.bottom + 1);
});

it.each([
  ["paragraphs with a blank line between", "one\n\ntwo", "p", ["one", "", "two"]],
  ["a list", "- one\n- two", "ul > li", ["one", "two"]],
])("inserts %s from Markdown as separate blocks", async (_, markdown, selector, expected) => {
  const handle = createRef<ComposerEditor>();
  const { editor } = await render(<Composer label="Reply" format="rich" editorRef={handle} onSend={() => {}} />);
  await act(async () => editor.focus());
  await act(async () => handle.current!.insert(markdown, { format: "markdown" }));
  expect([...editor.querySelectorAll(selector)].map((block) => block.textContent)).toEqual(expected);
});

it("inserts one line of Markdown into a code block without a paragraph inside it", async () => {
  const handle = createRef<ComposerEditor>();
  const { editor } = await render(<Composer label="Reply" format="rich" editorRef={handle} defaultValue={"```\nwarm\n```"} onSend={() => {}} />);
  const control = editor as Control;
  await act(async () => control.focus());
  control.setSelectionRange(control.value.length, control.value.length);
  await act(async () => handle.current!.insert("light", { format: "markdown" }));
  expect(editor.querySelector("code")?.textContent).toBe("warmlight");
  expect(editor.querySelector("code p")).toBeNull();
});

it("removes the selected words when the inserted Markdown is empty", async () => {
  const handle = createRef<ComposerEditor>();
  const { editor } = await render(<Composer label="Reply" format="rich" editorRef={handle} defaultValue="A little light" onSend={() => {}} />);
  await act(async () => editor.focus());
  (editor as Control).setSelectionRange(1, 8);
  await act(async () => handle.current!.insert("", { format: "markdown" }));
  expect(editor.textContent).toBe("A light");
});

/** Holds the page's frames, so a test decides what has happened by the time one runs. */
function holdFrames() {
  let frames: FrameRequestCallback[] = [];
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((frame) => frames.push(frame));
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => {});
  return {
    run: () => act(async () => {
      expect(frames.length).toBeGreaterThan(0);
      const due = frames;
      frames = [];
      due.forEach((frame) => frame(performance.now()));
    }),
  };
}

/** How far the caret's line is inside the box's padding, from the top and from the bottom. */
function caretInside(editor: HTMLElement) {
  const caret = document.getSelection()!.getRangeAt(0).getBoundingClientRect();
  const box = editor.getBoundingClientRect();
  const style = getComputedStyle(editor);
  return { top: caret.top - box.top - parseFloat(style.paddingTop), bottom: box.bottom - parseFloat(style.paddingBottom) - caret.bottom };
}

const lineEnd = (editor: Control, index: number) => editor.value.indexOf(lines[index]!) + lines[index]!.length;

it("scrolls a folded draft just far enough to show the caret's line", async () => {
  const { editor } = await renderFolded();
  const frames = holdFrames();
  const place = async (index: number, scrollTop: number) => {
    await act(async () => editor.setSelectionRange(lineEnd(editor, index), lineEnd(editor, index)));
    editor.scrollTop = scrollTop;
    await frames.run();
  };
  await place(7, 0);
  expect(Math.abs(caretInside(editor).bottom)).toBeLessThanOrEqual(1);
  const settled = editor.scrollTop;
  await place(6, settled);
  expect(editor.scrollTop).toBe(settled);
  await place(3, editor.scrollHeight);
  expect(Math.abs(caretInside(editor).top)).toBeLessThanOrEqual(1);
});

it("leaves a folded draft where it is when the caret is on an empty last line", async () => {
  const { editor } = await renderFolded(`${lines.join("\n")}\n`);
  const frames = holdFrames();
  await act(async () => editor.setSelectionRange(editor.value.length, editor.value.length));
  editor.scrollTop = editor.scrollHeight;
  const end = editor.scrollTop;
  await frames.run();
  expect(editor.scrollTop).toBe(end);
});

it.each([
  ["focus moves to a button", (_: Control, outside: HTMLElement) => outside.querySelector("button")!.focus()],
  ["words are selected", (editor: Control) => document.getSelection()!.extend(editor.querySelector("[data-lexical-text]")!.firstChild!, 0)],
  ["the page's selection is cleared", () => document.getSelection()!.removeAllRanges()],
  ["the selection moves outside the editor", (_: Control, outside: HTMLElement) => document.getSelection()!.collapse(outside.querySelector("p")!.firstChild, 1)],
])("does not scroll to the caret when %s before the frame runs", async (_, change) => {
  const { editor, host } = await renderFolded();
  const outside = document.createElement("div");
  outside.innerHTML = "<p>Outside</p><button>Elsewhere</button>";
  host.append(outside);
  const frames = holdFrames();
  await act(async () => editor.setSelectionRange(editor.value.length, editor.value.length));
  change(editor, outside);
  editor.scrollTop = 0;
  await frames.run();
  expect(editor.scrollTop).toBe(0);
});

it("shows the caret's line again when the box gets shorter", async () => {
  const { editor } = await renderFolded();
  await act(async () => editor.setSelectionRange(lineEnd(editor, 7), lineEnd(editor, 7)));
  await expect.poll(() => caretInside(editor).bottom).toBeGreaterThanOrEqual(-1);
  editor.style.maxHeight = `${editor.clientHeight / 2}px`;
  expect(caretInside(editor).bottom).toBeLessThan(-1);
  await expect.poll(() => Math.abs(caretInside(editor).bottom)).toBeLessThanOrEqual(1);
});
