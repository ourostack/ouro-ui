import { createRef, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Composer, type ComposerEditor } from "@/registry/ouro/components/ouro/composer/composer";
import { forgetRichEditor } from "@/registry/ouro/components/ouro/composer/composer-styles";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const loader = vi.hoisted(() => {
  let release = () => {};
  let wait = Promise.resolve();
  return {
    hold: () => { wait = new Promise<void>((resolve) => { release = resolve; }); },
    resume: () => release(),
    waiting: () => wait,
  };
});
vi.mock("./composer-parts", async (importOriginal) => {
  await loader.waiting();
  return importOriginal();
});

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
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  hosts.splice(0).forEach((host) => host.remove());
});

it("keeps a queued rich insertion on its original range and cancels it after the draft changes or sends", async () => {
  loader.hold();
  forgetRichEditor();
  const handles = Array.from({ length: 6 }, () => createRef<ComposerEditor>());
  const sent = vi.fn();
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  const show = (conversation: string) => (
    <>
      {["Moved", "Edited", "Reverted", "Sent"].map((label, index) => (
        <Composer key={label} label={label} format="rich" conversation={label} editorRef={handles[index]} defaultValue={index === 0 ? "abc def **end**" : "Ask today"} onSend={sent} />
      ))}
      <Composer label="Switched" format="rich" conversation={conversation} editorRef={handles[4]} value="Ask today" onValueChange={() => {}} onSend={sent} />
      <Composer label="Controlled send" format="rich" editorRef={handles[5]} value="Ask today" onValueChange={() => {}} onSend={sent} />
    </>
  );
  await act(async () => root.render(show("first")));
  const editors = [...host.querySelectorAll<Control>("[data-ouro-composer-editor]")];
  const queue = async (index: number) => {
    const editor = editors[index]!;
    await act(async () => editor.focus());
    editor.setSelectionRange(index === 0 ? 8 : 4, index === 0 ? 13 : 9);
    await act(async () => handles[index]!.current!.insert("@[Peer](peer)", { format: "markdown" }));
    expect(editor.hasAttribute("data-lexical-editor")).toBe(false);
  };
  await queue(1);
  await userEvent.keyboard("!");
  await queue(2);
  editors[2]!.setSelectionRange(9, 9);
  await userEvent.keyboard("!{Backspace}");
  await queue(3);
  await userEvent.keyboard("{Enter}");
  expect(sent).toHaveBeenCalledOnce();
  await userEvent.keyboard("New draft");
  await queue(4);
  await act(async () => root.render(show("second")));
  await queue(5);
  await userEvent.keyboard("{Enter}");
  expect(sent).toHaveBeenCalledTimes(2);
  await act(async () => editors[0]!.focus());
  editors[0]!.setSelectionRange(4, 7);
  await act(async () => editors[0]!.blur());
  await act(async () => handles[0]!.current!.insert("@[Peer](peer)", { format: "markdown" }));
  expect(document.activeElement).toBe(editors[0]);
  await act(async () => handles[0]!.current!.insert("@[Peer](peer)", { format: "markdown" }));
  editors[0]!.setSelectionRange(0, 3);
  await act(async () => handles[0]!.current!.insert("@[Guest](guest)", { format: "markdown" }));
  editors[0]!.setSelectionRange(10, 13);
  await act(async () => handles[0]!.current!.insert("@[Role](role)", { format: "markdown" }));
  await act(async () => handles[0]!.current!.insert("@[Role](role)", { format: "markdown" }));
  editors[0]!.setSelectionRange(5, 7);
  await act(async () => handles[0]!.current!.insert("@[Other](other)", { format: "markdown" }));
  editors[0]!.setSelectionRange(0, 0);
  await act(async () => loader.resume());
  await expect.poll(() => editors.every((editor) => editor.hasAttribute("data-lexical-editor"))).toBe(true);
  expect(editors.map((editor) => editor.textContent)).toEqual(["Guest PeerPeer RoleRole", "Ask !", "Ask today", "New draft", "Ask today", "Ask today"]);
  expect(editors[0]!.querySelector("[data-ouro-mention]")?.textContent).toBe("Guest");
  expect(document.activeElement).toBe(editors[0]);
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

it.each([false, true])("queues Markdown insertion before the rich editor binds unless read-only (%s)", async (readOnly) => {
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
  expect([editor.selectionStart, editor.selectionEnd]).toEqual(readOnly ? [4, 9] : [9, 9]);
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
