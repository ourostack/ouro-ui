import { createRef, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Composer, type ComposerEditor } from "@/registry/ouro/components/ouro/composer/composer";
import { forgetRichEditor } from "@/registry/ouro/components/ouro/composer/composer-styles";
import { Markdown } from "@/registry/ouro/components/ouro/markdown/markdown";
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

it.each(["quote", "codeBlock"] as const)("keeps the words and the selection when a rich editor is asked for %s, which it has no format for", async (format) => {
  const handle = createRef<ComposerEditor>();
  const { editor } = await render(<Composer label="Reply" format="rich" editorRef={handle} defaultValue="A **little** light" onSend={() => {}} />);
  await act(async () => editor.focus());
  await select(editor, ["little", 0], ["little", 6]);
  const before = editor.innerHTML;
  await act(async () => handle.current!.format(format));
  expect(editor.innerHTML).toBe(before);
  expect(selected()).toEqual(["little", 0, "little", 6]);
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
  editor.scrollTop = 4;
  expect(anchorGap(host, editor, "Lantern a").at.top).toBeLessThan(before);
  await expect.poll(() => anchorGap(host, editor, "Lantern a").gap).toBeLessThanOrEqual(1);
});

it("keeps the link field at its words when they spill out of an ancestor that does not clip them", async () => {
  const handle = createRef<ComposerEditor>();
  const { editor, host } = await render(<Composer label="Reply" format="rich" editorRef={handle} defaultValue="A little light" onSend={() => {}} />);
  host.style.height = "0px";
  await act(async () => editor.focus());
  (editor as Control).setSelectionRange(2, 8);
  await act(async () => handle.current!.format("link"));
  await expect.poll(() => document.querySelector("[data-ouro-composer-link]")).not.toBeNull();
  expect(host.querySelector("[data-ouro-composer-link-selection]")).not.toBeNull();
  await expect.poll(() => anchorGap(host, editor, "little").gap).toBeLessThanOrEqual(1);
});

it.each(["elsewhere on the page", "nowhere"])("opens the link field at the box when the page's selection is %s", async (place) => {
  const handle = createRef<ComposerEditor>();
  const { editor, host } = await render(<Composer label="Reply" format="rich" editorRef={handle} defaultValue="A little light" onSend={() => {}} />);
  const outside = document.createElement("p");
  outside.textContent = "Outside";
  // Beside the box, on the same line of the page, so it would show if the field marked it.
  const beside = editor.getBoundingClientRect();
  outside.style.cssText = `position: fixed; margin: 0; left: ${beside.right + 8}px; top: ${beside.top}px`;
  host.append(outside);
  await act(async () => editor.focus());
  (editor as Control).setSelectionRange(2, 8);
  await act(async () => {
    if (place === "nowhere") document.getSelection()!.removeAllRanges();
    // Words, not a caret, which has no width to measure, so a field that opened at this selection would be out here.
    else document.getSelection()!.setBaseAndExtent(outside.firstChild!, 0, outside.firstChild!, 7);
    handle.current!.format("link");
  });
  await expect.poll(() => document.querySelector("[data-ouro-composer-link]")).not.toBeNull();
  expect(host.querySelector("[data-ouro-composer-link-selection]")).toBeNull();
  const anchor = host.querySelector("[data-ouro-composer-link-anchor]")!.getBoundingClientRect();
  const box = editor.getBoundingClientRect();
  expect(anchor.top).toBeGreaterThanOrEqual(box.top - 1);
  expect(anchor.bottom).toBeLessThanOrEqual(box.bottom + 1);
  expect(anchor.left).toBeLessThanOrEqual(box.right);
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
  // The caret's line at the bottom of what shows, so a shorter box hides it.
  editor.scrollTop -= caretInside(editor).bottom;
  // The frames the caret's own move asked for, so only the shorter box can ask for the next.
  await act(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  expect(Math.abs(caretInside(editor).bottom)).toBeLessThanOrEqual(1);
  editor.style.maxHeight = `${editor.clientHeight / 2}px`;
  expect(caretInside(editor).bottom).toBeLessThan(-1);
  await expect.poll(() => Math.abs(caretInside(editor).bottom)).toBeLessThanOrEqual(1);
});

const linkField = () => document.querySelector<HTMLElement>("[data-ouro-composer-link]");
const linkAnchor = (host: HTMLElement) => host.querySelector("[data-ouro-composer-link-anchor]")!.getBoundingClientRect();
const linkWords = (host: HTMLElement) => [...host.querySelectorAll('[data-slot="composer-link-selection-rect"]')].map((word) => word.getBoundingClientRect());

it.each([["the end", 1], ["the middle", 0.5]] as const)("opens the link field on a line that shows when the whole draft is selected and scrolled to %s", async (_, share) => {
  const { editor, host, handle } = await renderFolded();
  await act(async () => editor.setSelectionRange(0, editor.value.length));
  editor.scrollTop = (editor.scrollHeight - editor.clientHeight) * share;
  await act(async () => handle.current!.format("link"));
  await expect.poll(linkField).not.toBeNull();
  const box = editor.getBoundingClientRect();
  const inside = (rect: DOMRect) => rect.height > 0 && rect.top >= box.top - 1 && rect.bottom <= box.bottom + 1;
  await expect.poll(() => inside(linkAnchor(host))).toBe(true);
  expect(linkAnchor(host).height).toBeLessThanOrEqual(parseFloat(getComputedStyle(editor).lineHeight) + 1);
  expect(linkWords(host).length).toBeGreaterThan(1);
  expect(linkWords(host).every(inside)).toBe(true);
  await expect.poll(() => {
    const field = linkField()!.getBoundingClientRect();
    return field.top >= 0 && field.bottom <= window.innerHeight;
  }).toBe(true);
});

it("keeps the link field at the box while its words are scrolled out of it", async () => {
  const { editor, host, handle } = await renderFolded();
  await act(async () => editor.setSelectionRange(0, 7));
  editor.scrollTop = 0;
  await act(async () => handle.current!.format("link"));
  await expect.poll(() => linkWords(host).length).toBe(1);
  editor.scrollTop = editor.scrollHeight;
  await expect.poll(() => linkWords(host).length).toBe(0);
  const box = editor.getBoundingClientRect();
  for (const side of ["left", "top", "width", "height"] as const) expect(Math.abs(linkAnchor(host)[side] - box[side])).toBeLessThanOrEqual(1);
  editor.scrollTop = 0;
  await expect.poll(() => linkWords(host).length).toBe(1);
  expect(anchorGap(host, editor, "Lantern a").gap).toBeLessThanOrEqual(1);
});

it("keeps the link field at its words when the page's body ends above them", async () => {
  const { editor, host, handle } = await renderFolded();
  const page = document.createElement("style");
  page.textContent = "body { height: 0 !important; min-height: 0 !important; overflow-y: scroll !important; }";
  host.append(page);
  await act(async () => editor.setSelectionRange(0, 7));
  editor.scrollTop = 0;
  expect(document.body.getBoundingClientRect().bottom).toBeLessThanOrEqual(editor.getBoundingClientRect().top);
  await act(async () => handle.current!.format("link"));
  await expect.poll(() => linkWords(host).length).toBe(1);
  expect(anchorGap(host, editor, "Lantern a").gap).toBeLessThanOrEqual(1);
});

it("marks no words for a link asked for with only the caret, and opens its field there", async () => {
  const handle = createRef<ComposerEditor>();
  const { editor, host } = await render(<Composer label="Reply" format="rich" editorRef={handle} defaultValue="A little light" onSend={() => {}} />);
  await act(async () => editor.focus());
  await act(async () => (editor as Control).setSelectionRange(9, 9));
  const caret = document.getSelection()!.getRangeAt(0).getBoundingClientRect();
  await act(async () => handle.current!.format("link"));
  await expect.poll(linkField).not.toBeNull();
  expect(host.querySelector("[data-ouro-composer-link-selection]")).toBeNull();
  expect(Math.abs(linkAnchor(host).left - caret.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(linkAnchor(host).top - caret.top)).toBeLessThanOrEqual(1);
});

/** The draft's lines as a person sees them: a bullet or the number shown, then the words, indented by depth. */
function outline(editor: HTMLElement): string[] {
  const walk = (block: Element, depth: number): string[] => {
    if (!block.matches("ul, ol")) return [block.textContent!.replaceAll("\u200b", "")];
    return [...block.children].flatMap((item) =>
      item.firstElementChild?.matches("ul, ol")
        ? walk(item.firstElementChild, depth + 1)
        : [`${"  ".repeat(depth)}${block.matches("ul") ? "-" : `${(item as HTMLLIElement).value}.`} ${item.textContent}`],
    );
  };
  return [...editor.children].flatMap((block) => walk(block, 0));
}

/** A sent message's list items, written as `outline` writes the draft's. */
const items = (message: Element) =>
  [...message.querySelectorAll("li")].map((item) => {
    const list = item.parentElement!;
    let depth = 0;
    for (let around = list.closest("li"); around; around = around.parentElement!.closest("li")) depth++;
    const words = item.cloneNode(true) as HTMLElement;
    words.querySelectorAll("ul, ol").forEach((inner) => inner.remove());
    const marker = list.matches("ul") ? "-" : `${(list as HTMLOListElement).start + [...list.children].indexOf(item)}.`;
    return `${"  ".repeat(depth)}${marker} ${words.textContent!.trim()}`;
  });

type Place = [word: string, offset: number];
/** Selects from one place to another, so a selection can run backwards, and waits until the editor has heard. */
async function select(editor: HTMLElement, from: Place, to: Place) {
  const text = (word: string) => [...editor.querySelectorAll("[data-lexical-text]")].find((leaf) => leaf.textContent === word)!.firstChild!;
  await act(async () => {
    const heard = new Promise<void>((resolve) => document.addEventListener("selectionchange", () => resolve(), { once: true }));
    document.getSelection()!.removeAllRanges();
    document.getSelection()!.setBaseAndExtent(text(from[0]), from[1], text(to[0]), to[1]);
    await heard;
  });
}
const selected = () => {
  const { anchorNode, anchorOffset, focusNode, focusOffset } = document.getSelection()!;
  return [anchorNode!.textContent, anchorOffset, focusNode!.textContent, focusOffset];
};
const pressUndo = () => userEvent.keyboard(/Mac|iPhone|iPad|iPod/.test(navigator.platform) ? "{Meta>}z{/Meta}" : "{Control>}z{/Control}");

const bulleted = "- one\n- two\n- three";
const nested = "- one\n    - inner\n- three";
const numbered = "1. one\n2. two\n3. three";
const quoted = "> one\n> two\n> three";
it.each<[string, string, "bullets" | "numbers", Place, Place, string[]]>([
  ["takes only the caret's item out of a list", bulleted, "bullets", ["two", 1], ["two", 1], ["- one", "two", "- three"]],
  ["numbers only the caret's item", bulleted, "numbers", ["two", 1], ["two", 1], ["- one", "1. two", "- three"]],
  ["keeps the numbers after an item taken out", numbered, "numbers", ["two", 1], ["two", 1], ["1. one", "two", "3. three"]],
  ["bullets only the caret's item in numbers", numbered, "bullets", ["two", 1], ["two", 1], ["1. one", "- two", "3. three"]],
  ["keeps a list's first number", "5. one\n6. two\n7. three", "numbers", ["one", 1], ["one", 1], ["one", "6. two", "7. three"]],
  ["keeps an item's nested item when it is taken out", nested, "bullets", ["one", 1], ["one", 1], ["one", "- inner", "- three"]],
  ["changes only a nested item", nested, "numbers", ["inner", 1], ["inner", 1], ["- one", "  1. inner", "- three"]],
  ["takes out an item and its nested item", nested, "bullets", ["one", 1], ["inner", 2], ["one", "inner", "- three"]],
  ["numbers a list around a nested one that is numbered", "- one\n    1. inner\n- three", "numbers", ["one", 1], ["three", 2], ["1. one", "  1. inner", "2. three"]],
  ["moves every nested item out with the item it was under", "- one\n    - inner\n        - deep\n    - more\n- three", "bullets", ["one", 1], ["one", 1], ["one", "- inner", "  - deep", "- more", "- three"]],
  ["counts on from nested numbers that move out", "1. one\n    1. inner\n2. three", "numbers", ["one", 1], ["one", 1], ["one", "1. inner", "2. three"]],
  ["keeps nested numbers that move out apart from the bullets after", "- one\n    1. inner\n- three", "bullets", ["one", 1], ["one", 1], ["one", "1. inner", "- three"]],
  ["numbers an item and leaves its nested bullet and the next one", nested, "numbers", ["one", 1], ["one", 1], ["1. one", "  - inner", "- three"]],
  ["keeps two nested items it doesn't touch in one list", "- one\n    - inner\n    - more\n- three", "numbers", ["three", 1], ["three", 1], ["- one", "  - inner", "  - more", "1. three"]],
  ["bullets only a quote's first line", quoted, "bullets", ["one", 1], ["one", 1], ["- one", "twothree"]],
  ["bullets only a quote's middle line", quoted, "bullets", ["two", 1], ["two", 1], ["one", "- two", "three"]],
  ["numbers only a quote's last line", quoted, "numbers", ["three", 1], ["three", 1], ["onetwo", "1. three"]],
  ["bullets each selected line of a quote", quoted, "bullets", ["one", 1], ["two", 2], ["- one", "- two", "three"]],
  ["bullets every line of a quote", quoted, "bullets", ["one", 0], ["three", 5], ["- one", "- two", "- three"]],
  ["numbers from a quote's line into the text after it, backwards", "> one\n> two\n\nthree", "numbers", ["three", 2], ["two", 1], ["one", "1. two", "", "2. three"]],
  ["counts on after a blank line", "1. one\n    - inner\n\nthree", "numbers", ["three", 1], ["three", 1], ["1. one", "  - inner", "", "2. three"]],
  ["counts the numbers after it on, across blank lines", "1. one\n\ntwo\n\n2. three", "numbers", ["two", 1], ["two", 1], ["1. one", "", "2. two", "", "3. three"]],
  ["counts the numbers after a new first one on", "one\n\n1. two\n2. three", "numbers", ["one", 1], ["one", 1], ["1. one", "", "2. two", "3. three"]],
  ["counts the numbers after it on, below bullets", "- one\n\ntwo\n\n1. three", "numbers", ["two", 1], ["two", 1], ["- one", "", "1. two", "", "2. three"]],
  ["counts on after a line of only spaces", "1. one\n\n  \nthree", "numbers", ["three", 1], ["three", 1], ["1. one", "", "  ", "2. three"]],
  ["counts on after a line of only a zero-width space", "1. one\n\n\u200b\n\nthree", "numbers", ["three", 1], ["three", 1], ["1. one", "", "", "", "2. three"]],
  ["starts again after a code block", "1. one\n\n```\n```\n\nthree", "numbers", ["three", 1], ["three", 1], ["1. one", "", "", "", "1. three"]],
  ["starts again after other text", "1. one\n\ntext\n\nthree", "numbers", ["three", 1], ["three", 1], ["1. one", "", "text", "", "1. three"]],
  ["starts again after bullets below numbers", "1. one\n\n- two\n\nthree", "numbers", ["three", 1], ["three", 1], ["1. one", "", "- two", "", "1. three"]],
  ["starts at one after bullets and a blank line", "- one\n- two\n\nthree", "numbers", ["three", 1], ["three", 1], ["- one", "- two", "", "1. three"]],
  ["leaves another quote whole", "> one\n> two\n\nthree", "bullets", ["three", 1], ["three", 1], ["onetwo", "", "- three"]],
  ["leaves a selected code block as it is", "```\ncode\n```\n\ntwo", "bullets", ["code", 1], ["two", 2], ["code", "", "- two"]],
  ["leaves every line of a selected code block as it is", "```\ncode\nmore\n```\n\ntwo", "bullets", ["code\nmore", 1], ["two", 2], ["code\nmore", "", "- two"]],
  ["leaves a code block selected from its second line as it is", "```\ncode\nmore\n```\n\ntwo", "bullets", ["code\nmore", 6], ["two", 2], ["code\nmore", "", "- two"]],
  ["bullets a paragraph and an item together", "one\n- two", "bullets", ["one", 1], ["two", 2], ["- one", "- two"]],
  ["bullets a paragraph and an item selected backwards", "one\n- two", "bullets", ["two", 2], ["one", 1], ["- one", "- two"]],
  ["numbers a paragraph and an item together", "one\n- two", "numbers", ["one", 1], ["two", 2], ["1. one", "2. two"]],
  ["bullets only the selected paragraphs", "one\ntwo\nthree", "bullets", ["one", 1], ["two", 2], ["- one", "- two", "three"]],
  ["leaves a blank line between them without a bullet", "one\n\ntwo", "bullets", ["one", 1], ["two", 2], ["- one", "", "- two"]],
  ["leaves the line a selection only reaches the start of", "one\ntwo", "bullets", ["one", 1], ["two", 0], ["- one", "two"]],
  ["leaves the third line a selection only reaches the start of", "one\ntwo\nthree", "bullets", ["one", 1], ["three", 0], ["- one", "- two", "three"]],
  ["leaves the line a backwards selection starts before", "one\ntwo", "bullets", ["two", 0], ["one", 1], ["- one", "two"]],
  ["bullets the line a selection starts at the start of", "one\ntwo", "bullets", ["one", 0], ["two", 2], ["- one", "- two"]],
  ["bullets the line the caret is at the start of", "one\ntwo", "bullets", ["two", 0], ["two", 0], ["one", "- two"]],
])("rich list formatting %s, keeps the selection and undoes in one step", async (_, markdown, format, from, to, expected) => {
  const handle = createRef<ComposerEditor>();
  let value = markdown;
  const { editor, host } = await render(<Composer label="Reply" format="rich" editorRef={handle} defaultValue={markdown} onValueChange={(next) => void (value = next)} onSend={() => {}} />);
  await act(async () => editor.focus());
  const before = outline(editor);
  await select(editor, from, to);
  const marked = selected();
  await act(async () => handle.current!.format(format));
  await expect.poll(() => outline(editor)).toEqual(expected);
  expect(selected()).toEqual(marked);
  // Items side by side share one list, and only a numbered list says where it starts.
  expect(editor.querySelector("ul + ul, ol + ol, li:has(> ul) + li:has(> ul), li:has(> ol) + li:has(> ol), ul[start]")).toBeNull();
  const message = createRoot(host.appendChild(document.createElement("div")));
  roots.push(message);
  await act(async () => message.render(<Markdown>{value}</Markdown>));
  expect(items(host.lastElementChild!)).toEqual(expected.filter((line) => /^ *(?:-|\d+\.) /.test(line)));
  await pressUndo();
  await expect.poll(() => outline(editor)).toEqual(before);
});

it("rich list formatting changes an item the selection ends inside, at the start of its second line", async () => {
  const handle = createRef<ComposerEditor>();
  const { editor } = await render(<Composer label="Reply" format="rich" editorRef={handle} defaultValue={"- one\n- two\n  more"} onSend={() => {}} />);
  await act(async () => editor.focus());
  await select(editor, ["one", 1], ["more", 0]);
  await act(async () => handle.current!.format("numbers"));
  await expect.poll(() => outline(editor)).toEqual(["1. one", "2. twomore"]);
});

it("rich list formatting puts a quote's empty first line in a list, with the caret in it", async () => {
  const handle = createRef<ComposerEditor>();
  const { editor } = await render(<Composer label="Reply" format="rich" editorRef={handle} defaultValue={"> one\n> two"} onSend={() => {}} />);
  await act(async () => editor.focus());
  await select(editor, ["one", 0], ["one", 3]);
  await userEvent.keyboard("{Backspace}");
  await expect.poll(() => outline(editor)).toEqual(["two"]);
  await act(async () => handle.current!.format("bullets"));
  await userEvent.keyboard("new");
  await expect.poll(() => outline(editor)).toEqual(["- new", "two"]);
});

it("rich list formatting takes words the app inserts straight after it on an empty line", async () => {
  const handle = createRef<ComposerEditor>();
  const { editor } = await render(<Composer label="Reply" format="rich" editorRef={handle} defaultValue="one" onSend={() => {}} />);
  await act(async () => editor.focus());
  await userEvent.keyboard("{Shift>}{Enter}{/Shift}");
  await expect.poll(() => outline(editor)).toEqual(["one", ""]);
  await act(async () => {
    handle.current!.format("bullets");
    handle.current!.insert("two");
  });
  await expect.poll(() => outline(editor)).toEqual(["one", "- two"]);
});

it("rich list formatting puts a quote's empty last line in a list, with the caret in it", async () => {
  const handle = createRef<ComposerEditor>();
  const { editor } = await render(<Composer label="Reply" format="rich" editorRef={handle} defaultValue={"> one\n> two"} onSend={() => {}} />);
  await act(async () => editor.focus());
  await userEvent.keyboard("{Shift>}{Enter}{/Shift}");
  await expect.poll(() => editor.querySelectorAll("blockquote br").length).toBeGreaterThan(1);
  await act(async () => handle.current!.format("bullets"));
  await userEvent.keyboard("three");
  await expect.poll(() => outline(editor)).toEqual(["onetwo", "- three"]);
  expect(editor.querySelectorAll("blockquote br")).toHaveLength(1);
});

async function paste(editor: HTMLElement, type: string, text: string) {
  const data = new DataTransfer();
  data.setData(type, text);
  await act(async () => void editor.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data })));
}

it("rich list formatting leaves lines pasted into a selected code block as they are", async () => {
  const handle = createRef<ComposerEditor>();
  const { editor } = await render(<Composer label="Reply" format="rich" editorRef={handle} defaultValue={"```\nold\n```\n\ntwo"} onSend={() => {}} />);
  await act(async () => editor.focus());
  await select(editor, ["old", 0], ["old", 3]);
  await paste(editor, "text/plain", "code\nmore");
  await expect.poll(() => outline(editor)).toEqual(["codemore", "", "two"]);
  await select(editor, ["code", 1], ["two", 2]);
  await act(async () => handle.current!.format("bullets"));
  await expect.poll(() => outline(editor)).toEqual(["codemore", "", "- two"]);
  expect(editor.querySelectorAll("code")).toHaveLength(1);
});

it("rich list formatting bullets only the caret's line of a pasted paragraph with a line break", async () => {
  const handle = createRef<ComposerEditor>();
  const { editor } = await render(<Composer label="Reply" format="rich" editorRef={handle} onSend={() => {}} />);
  await act(async () => editor.focus());
  await paste(editor, "text/html", "<p><b>one</b><br>two<br>three</p>");
  await expect.poll(() => outline(editor)).toEqual(["onetwothree"]);
  await select(editor, ["two", 1], ["two", 1]);
  await act(async () => handle.current!.format("bullets"));
  await expect.poll(() => outline(editor)).toEqual(["one", "- two", "three"]);
  expect([...editor.children].map((block) => block.localName)).toEqual(["p", "ul", "p"]);
  expect(selected()).toEqual(["two", 1, "two", 1]);
});

it.each(["bullets", "numbers"] as const)("rich list formatting leaves two code blocks and the blank line between them alone for %s", async (format) => {
  const handle = createRef<ComposerEditor>();
  const { editor } = await render(<Composer label="Reply" format="rich" editorRef={handle} defaultValue={"```\none\n```\n\n\n```\ntwo\n```"} onSend={() => {}} />);
  await act(async () => editor.focus());
  await select(editor, ["one", 1], ["two", 3]);
  const before = outline(editor);
  await act(async () => handle.current!.format(format));
  expect(outline(editor)).toEqual(before);
  await act(async () => handle.current!.insert("!"));
  await expect.poll(() => outline(editor)).toEqual(["o!"]);
  await pressUndo();
  await expect.poll(() => outline(editor)).toEqual(before);
});

it.each(["bullets", "numbers"] as const)("rich list formatting leaves code alone for %s, with nothing to undo", async (format) => {
  const handle = createRef<ComposerEditor>();
  const { editor } = await render(<Composer label="Reply" format="rich" editorRef={handle} defaultValue={"```\ncode\n```"} onSend={() => {}} />);
  await act(async () => editor.focus());
  await select(editor, ["code", 4], ["code", 4]);
  await act(async () => handle.current!.insert("!"));
  await expect.poll(() => outline(editor)).toEqual(["code!"]);
  await act(async () => handle.current!.format(format));
  expect(outline(editor)).toEqual(["code!"]);
  await pressUndo();
  await expect.poll(() => outline(editor)).toEqual(["code"]);
});

it.each([
  ["puts an empty last line in a list", "one", ["one", "- two"]],
  ["takes an empty last item out of a list", "- one", ["- one", "two"]],
])("rich list formatting %s, with the caret in it", async (_, markdown, expected) => {
  const handle = createRef<ComposerEditor>();
  const { editor } = await render(<Composer label="Reply" format="rich" editorRef={handle} defaultValue={markdown} onSend={() => {}} />);
  await act(async () => editor.focus());
  await userEvent.keyboard("{Shift>}{Enter}{/Shift}");
  await expect.poll(() => outline(editor)).toHaveLength(2);
  await act(async () => handle.current!.format("bullets"));
  await userEvent.keyboard("two");
  await expect.poll(() => outline(editor)).toEqual(expected);
});

it.each([
  ["bullets", "one\ntwo", ["one", "- two"]],
  ["numbers", "one\ntwo", ["one", "1. two"]],
  ["bullets", "", ["- "]],
  ["numbers", "", ["1. "]],
] as const)("formats %s at the end of a draft nobody has been in: %j", async (format, draft, expected) => {
  const handle = createRef<ComposerEditor>();
  const { editor } = await render(<Composer label="Reply" format="rich" editorRef={handle} defaultValue={draft} onSend={() => {}} />);
  expect(document.activeElement).not.toBe(editor);
  await act(async () => handle.current!.format(format));
  await expect.poll(() => outline(editor)).toEqual(expected);
});

it.each(["A little", ""])("adds a link at the end of a draft nobody has been in: %j", async (draft) => {
  const handle = createRef<ComposerEditor>();
  const { editor } = await render(<Composer label="Reply" format="rich" editorRef={handle} defaultValue={draft} onSend={() => {}} />);
  expect(document.activeElement).not.toBe(editor);
  await act(async () => handle.current!.format("link"));
  await expect.poll(linkField).not.toBeNull();
  await userEvent.fill(page.getByRole("textbox", { name: "Link address" }), "https://example.com/light");
  await userEvent.click(page.getByRole("button", { name: "Add link", exact: true }));
  await expect.poll(() => editor.querySelector("a")?.getAttribute("href")).toBe("https://example.com/light");
  expect(editor.textContent!.startsWith(draft)).toBe(true);
});

/** A tall rich draft with room to scroll below it, all selected. */
async function renderTall() {
  const handle = createRef<ComposerEditor>();
  const lines = Array.from({ length: 20 }, (_, at) => `Line ${at + 1}`).join("\n");
  const { editor, host } = await render(<Composer label="Reply" format="rich" editorRef={handle} defaultExpanded expandedRows={20} defaultValue={lines} onSend={() => {}} />);
  host.style.paddingBottom = "2000px";
  await act(async () => editor.focus());
  await act(async () => (editor as Control).setSelectionRange(0, (editor as Control).value.length));
  const ask = async () => {
    await act(async () => handle.current!.format("link"));
    await expect.poll(linkField).not.toBeNull();
  };
  return { editor, host, ask };
}
const onScreen = (rect: DOMRect) => rect.height > 0 && rect.top >= -1 && rect.bottom <= window.innerHeight + 1;

it("opens the link field on screen when the page has scrolled the first selected words away", async () => {
  const { editor, host, ask } = await renderTall();
  window.scrollBy(0, editor.getBoundingClientRect().top + 150);
  await ask();
  await expect.poll(() => onScreen(linkAnchor(host))).toBe(true);
  await expect.poll(() => onScreen(linkField()!.getBoundingClientRect())).toBe(true);
  expect(linkWords(host).every(onScreen)).toBe(true);
});

it("opens the link field inside a scrolled panel, and at the whole writing box once that has left it", async () => {
  const { editor, host, ask } = await renderTall();
  Object.assign(host.style, { height: "260px", overflowY: "auto" });
  host.scrollTop = 150;
  await ask();
  const panel = host.getBoundingClientRect();
  const inside = (rect: DOMRect) => rect.height > 0 && rect.top >= panel.top - 1 && rect.bottom <= panel.bottom + 1;
  await expect.poll(() => inside(linkAnchor(host))).toBe(true);
  expect(linkWords(host).every(inside)).toBe(true);
  expect(linkWords(host).length).toBeLessThan(20);
  host.scrollTop = 1500;
  await expect.poll(() => linkWords(host).length).toBe(0);
  const box = editor.closest('[data-slot="composer-rich"]')!.getBoundingClientRect();
  for (const side of ["left", "top", "width", "height"] as const) expect(Math.abs(linkAnchor(host)[side] - box[side])).toBeLessThanOrEqual(2);
});

it("keeps the link field at words that show above an on-screen keyboard", async () => {
  const { host, ask } = await renderTall();
  await ask();
  await expect.poll(() => linkWords(host).length).toBe(20);
  const lines = linkWords(host);
  const middle = (at: number) => (lines[at]!.top + lines[at]!.bottom) / 2;
  const viewport = window.visualViewport!;
  // The field also measures when the box is first observed and on any scroll of the page. Neither may stand in for the viewport's own events.
  await new Promise<void>((resolve) => {
    const settled = new ResizeObserver(() => {
      settled.disconnect();
      resolve();
    });
    settled.observe(host);
  });
  const block = (event: Event) => event.stopImmediatePropagation();
  window.addEventListener("scroll", block, true);
  onTestFinished(() => window.removeEventListener("scroll", block, true));
  vi.spyOn(viewport, "offsetTop", "get").mockReturnValue(middle(2));
  vi.spyOn(viewport, "height", "get").mockReturnValue(middle(5) - middle(2));
  await act(async () => viewport.dispatchEvent(new Event("resize")));
  expect(linkWords(host).length).toBe(4);
  expect(Math.abs(linkAnchor(host).top - middle(2))).toBeLessThanOrEqual(1);
  // Panning a zoomed page moves what shows without resizing it.
  vi.spyOn(viewport, "offsetTop", "get").mockReturnValue(middle(8));
  await act(async () => viewport.dispatchEvent(new Event("scroll")));
  expect(Math.abs(linkAnchor(host).top - middle(8))).toBeLessThanOrEqual(1);
});
