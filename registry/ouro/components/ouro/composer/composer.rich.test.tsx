import { Activity, createRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { Composer, type ComposerEditor, type ComposerMove } from "@/registry/ouro/components/ouro/composer/composer";
import { forgetRichEditor, preloadRichEditor, richEditorModule } from "@/registry/ouro/components/ouro/composer/composer-styles";
import type { EmojiCatalogue, EmojiItem } from "@/registry/ouro/components/ouro/emoji/emoji";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";
import { $createLinkNode } from "@lexical/link";
import { $createLineBreakNode, $createTextNode, $getRoot, type ElementNode, type LexicalEditor } from "lexical";

const roots: Root[] = [];
let mounted: HTMLElement[] = [];
const nativeMod = /Mac/.test(navigator.platform) ? "Meta" : "Control";

/** Renders and waits for the rich editor, which loads after the first render. */
async function render(node: ReactNode) {
  const host = document.createElement("div");
  host.style.width = "480px";
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  await act(async () => void host.querySelector('[data-ouro="composer"]')?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true })));
  const find = () => host.querySelector<HTMLElement>("[data-ouro-composer-editor][data-lexical-editor]");
  await expect.poll(find).not.toBeNull();
  return {
    host,
    rerender: (next: ReactNode) => act(async () => root.render(next)),
    get editor() {
      return find()!;
    },
    get send() {
      return host.querySelector<HTMLButtonElement>('[data-ouro-control="composer"][data-ouro-part="send"]')!;
    },
  };
}

/** Renders, then focuses the editor and waits for the caret the focus places at the end of the text, which lands just after it. */
async function renderFocused(node: ReactNode) {
  const view = await render(node);
  view.editor.focus();
  await act(async () => {});
  return view;
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  Object.defineProperty(navigator, "userAgentData", { configurable: true, value: { platform: "Windows" } });
  Object.defineProperty(navigator, "platform", { configurable: true, value: "Win32" });
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted) node.remove();
  mounted = [];
  delete (navigator as { userAgentData?: unknown }).userAgentData;
  delete (navigator as { platform?: unknown }).platform;
});

const rich = (props: Partial<React.ComponentProps<typeof Composer>> = {}) => <Composer label="Message Mia" format="rich" onSend={() => {}} {...props} />;

describe("Composer rich mode", () => {
  it("rings its frame for the keyboard, and gives it the ring's border tone instead after a press, or a script's focus before any input", async () => {
    const view = await render(rich());
    const frame = view.host.querySelector<HTMLElement>("[data-ouro-composer-frame]")!;
    const probe = document.createElement("i");
    probe.style.color = "var(--ring)";
    document.body.append(probe);
    const tone = getComputedStyle(probe).color;
    probe.remove();
    const rest = getComputedStyle(frame).borderTopColor;
    expect(rest).not.toBe(tone);
    const look = () => ({ ring: getComputedStyle(frame).outlineStyle !== "none", border: getComputedStyle(frame).borderTopColor });
    const root = document.documentElement;
    const seen = root.hasAttribute("data-ouro-input-seen");
    try {
      root.setAttribute("data-ouro-input-seen", "");
      await pressTab();
      expect(document.activeElement).toBe(view.editor);
      await expect.poll(look).toEqual({ ring: true, border: rest });
      view.editor.blur();
      root.removeAttribute("data-ouro-input-seen");
      view.editor.focus();
      await expect.poll(look).toEqual({ ring: false, border: tone });
      view.editor.blur();
      root.setAttribute("data-ouro-input-seen", "");
      await userEvent.click(view.editor);
      expect(document.activeElement).toBe(view.editor);
      await expect.poll(look).toEqual({ ring: false, border: tone });
    } finally {
      if (!seen) root.removeAttribute("data-ouro-input-seen");
    }
  });

  it("resyncs the editor when a controlled parent re-renders with the same value after an edit", async () => {
    let seen = "";
    const view = await render(rich({ value: "", onValueChange: (v) => { seen = v; } }));
    const control = view.editor as unknown as { value: string; setRangeText: (t: string, s: number, e: number) => void };
    await act(async () => {
      control.setRangeText("Draft sent in the same turn", 0, 0);
    });
    expect(seen).toBe("Draft sent in the same turn");
    // Parent batches set(text) + set("") before committing, so the re-render delivers value="" again.
    await view.rerender(rich({ value: "", onValueChange: (v) => { seen = v; } }));
    expect(control.value).toBe("");
    expect(view.editor.textContent?.trim() ?? "").toBe("");
  });

  it("renders the plain textarea on the server, so a server render never touches the editor", () => {
    const html = renderToString(rich({ defaultValue: "hi", placeholder: "Write a message" }));
    expect(html).toContain("<textarea");
    expect(html).not.toContain("contenteditable");
  });

  it("swaps the textarea for a textbox named by the label, with the placeholder, once the editor has loaded", async () => {
    const { host, editor } = await render(rich({ placeholder: "Write a message" }));
    expect(host.querySelector("textarea")).toBeNull();
    expect(editor.getAttribute("role")).toBe("textbox");
    expect(editor.getAttribute("aria-multiline")).toBe("true");
    expect(editor.getAttribute("aria-label")).toBe("Message Mia");
    expect(editor.isContentEditable).toBe(true);
    expect(host.textContent).toContain("Write a message");
  });

  it("hydrates server HTML with the plain box, then draws the editor, though the page has already loaded its module", async () => {
    // A render anywhere on the page warms the module cache the state initializer reads from.
    await render(rich());
    const node = rich({ placeholder: "Write a message" });
    const host = document.createElement("div");
    host.innerHTML = renderToString(node);
    // The server draws the plain box, however warm this page's module cache is: a real server never loads the editor.
    expect(host.querySelector("textarea")).not.toBeNull();
    expect(host.querySelector("[data-ouro-composer-editor]")).toBeNull();
    document.body.append(host);
    mounted.push(host);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const recoverable = vi.fn();
    let root!: Root;
    await act(async () => {
      root = hydrateRoot(host, node, { onRecoverableError: recoverable });
    });
    roots.push(root);
    expect(recoverable).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    await expect.poll(() => host.querySelector("[data-ouro-composer-editor][data-lexical-editor]")).not.toBeNull();
  });

  it("draws the editor directly, with no plain box first, once a page has already loaded its module", async () => {
    // A render anywhere on the page warms the module cache the state initializer below reads from.
    await render(rich());
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(() => root.render(rich({ placeholder: "Write a message" })));
    expect(host.querySelector("textarea")).toBeNull();
    expect(host.querySelector("[data-ouro-composer-editor]")).not.toBeNull();
  });

  it("draws the editor within the same commit as the warm mount, before the usual async load could ever run", async () => {
    // A render anywhere on the page warms the module cache the state initializer below reads from.
    await render(rich());
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    // flushSync renders synchronously, with no chance for any effect or async load to run first, so this confirms the editor
    // comes from the component's own first render, not drawn in afterward by an effect: the async effect would draw the same
    // editor a tick later regardless.
    flushSync(() => root.render(rich({ placeholder: "Write a message" })));
    expect(host.querySelector("textarea")).toBeNull();
    expect(host.querySelector("[data-ouro-composer-editor]")).not.toBeNull();
    // Let the later effect settle before the next test unmounts this root.
    await act(async () => {});
  });

  it("draws the editor from its first render and focuses once, for a rich box mounted after preloadRichEditor() resolves", async () => {
    forgetRichEditor();
    const loading = preloadRichEditor();
    // A second call joins the first load instead of starting another.
    expect(preloadRichEditor()).toBeInstanceOf(Promise);
    await loading;
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    let focusMoves = 0;
    const onFocusIn = () => {
      focusMoves += 1;
    };
    document.addEventListener("focusin", onFocusIn);
    try {
      flushSync(() => root.render(rich({ autoFocus: true })));
      expect(host.querySelector("textarea")).toBeNull();
      expect(host.querySelector("[data-ouro-composer-editor]")).not.toBeNull();
      await act(async () => {});
    } finally {
      document.removeEventListener("focusin", onFocusIn);
    }
    expect(host.querySelector("textarea")).toBeNull();
    expect(focusMoves).toBe(1);
  });

  it("forgets an interrupted rich editor preload and binds the editor on the next request", async () => {
    forgetRichEditor();
    const runner = Reflect.get(window, "__vitest_browser_runner__");
    const load = vi.spyOn(runner, "wrapDynamicImport").mockRejectedValueOnce(new TypeError("Importing a module script failed."));
    await expect(preloadRichEditor()).resolves.toBeUndefined();
    expect(richEditorModule()).toBeUndefined();
    load.mockRestore();
    const { editor } = await render(rich({ defaultValue: "Kept" }));
    expect(editor.textContent).toBe("Kept");
  });

  it("loads the editor once however often preloadRichEditor() is called", async () => {
    forgetRichEditor();
    const first = preloadRichEditor();
    const second = preloadRichEditor();
    await Promise.all([first, second]);
    await expect(preloadRichEditor()).resolves.toBeUndefined();
    // One shared load: the module instance a later mount reads is the one both calls waited on.
    const { richEditorModule, loadRich } = await import("@/registry/ouro/components/ouro/composer/composer-styles");
    expect(richEditorModule()).toBe(await loadRich());
    forgetRichEditor();
    expect(richEditorModule()).toBeUndefined();
    await preloadRichEditor();
  });

  it("focuses once, not twice, mounting a box that asks for focus once a page has already loaded the module", async () => {
    // A render anywhere on the page warms the module cache the state initializer below reads from.
    await render(rich());
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    let focusMoves = 0;
    const onFocusIn = () => {
      focusMoves += 1;
    };
    document.addEventListener("focusin", onFocusIn);
    try {
      await act(async () => root.render(rich({ autoFocus: true })));
    } finally {
      document.removeEventListener("focusin", onFocusIn);
    }
    expect(host.querySelector("textarea")).toBeNull();
    expect(focusMoves).toBe(1);
  });

  it("carries the caret over when the person was already typing in the plain box", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    // A module that loaded before this render swaps in at once, so first load happens in the test above; focus here is the editor's own.
    await act(async () => root.render(rich({ defaultValue: "abc" })));
    await expect.poll(() => host.querySelector("[data-ouro-composer-editor][data-lexical-editor]")).not.toBeNull();
    const editor = host.querySelector<HTMLElement>("[data-ouro-composer-editor]")!;
    editor.focus();
    await userEvent.keyboard("d");
    await expect.poll(() => editor.textContent).toBe("abcd");
  });

  it("shows Markdown marks as formatting, and writes formatting back out as the same Markdown", async () => {
    const seen: string[] = [];
    const { editor } = await render(rich({ defaultValue: "**bold** _it_ ++under++ ~~gone~~ `code`", onValueChange: (value) => void seen.push(value) }));
    expect(editor.querySelector("strong")?.textContent).toBe("bold");
    expect(editor.querySelector("em")?.textContent).toBe("it");
    expect(editor.querySelector(".underline")?.textContent).toBe("under");
    expect(editor.querySelector(".line-through")?.textContent).toBe("gone");
    expect(editor.querySelector("code")?.textContent).toBe("code");
    editor.focus();
    await userEvent.keyboard("!");
    await expect.poll(() => seen.at(-1)).toBe("**bold** _it_ ++under++ ~~gone~~ `code`!");
  });

  it("draws text that is both bold and italic in both, whichever mark is outside: #7723", async () => {
    const { editor } = await render(rich({ defaultValue: "**_ab_** _**cd**_ **ef**" }));
    const drawn = [...editor.querySelectorAll("strong")].map((text) => [text.textContent, getComputedStyle(text).fontStyle, Number(getComputedStyle(text).fontWeight) >= 600]);
    expect(drawn).toEqual([
      ["ab", "italic", true],
      ["cd", "italic", true],
      ["ef", "normal", true],
    ]);
  });

  it.each([
    ["a link with underscores in its path", "see https://x.com/a_b_c", "see https://x.com/a_b_c!"],
    ["a star-spelled italic run", "Hi *there*", "Hi *there*!"],
    ["an underscore-spelled bold run", "__bold__", "__bold__!"],
    ["a mention with an underscore in its name", "@quiet_fox hi", "@quiet_fox hi!"],
    ["a lone star with no partner, as in a sum", "2*3=6", "2*3=6!"],
    ["a star-spelled italic run that is also bold, which writes back out with the default underscore instead", "**say *mixed* thing**", "**say _mixed_ thing**!"],
    ["a word-flanked underscore inside a star-spelled italic run, which CommonMark never reads as a mark", "*a_b c*", "*a_b c*!"],
    ["a space-flanked underscore inside a star-spelled italic run, escaped so it reads bare", "*wow _ cool*", "*wow \\_ cool*!"],
    ["adjacent tildes inside a star-spelled italic run, each escaped since it has a same-mark neighbor", "*note~~x end*", "*note\\~\\~x end*!"],
    ["an underscore-spelled bold run inside a word", "a__b__c", "a__b__c!"],
    ["an underscore at the very start of a star-spelled italic run, with no character before it to flank, escaped", "*_a*", "*\\_a*!"],
    ["a lone star in plain text with a word before it but a space after, which only unescapeSafeMarkText's own star-run-adjacency check reads, not a word-flank test", "a* b", "a* b!"],
  ])("round-trips %s unchanged: %s", async (_label, markdown, expected) => {
    const seen: string[] = [];
    const { editor } = await render(rich({ defaultValue: markdown, onValueChange: (value) => void seen.push(value) }));
    // Focus already puts the caret at the end, outside any mark; a following End hands the caret to the browser, which may leave it at the end of the italic run's text node, where a typed character joins the run.
    await act(() => editor.focus());
    await userEvent.keyboard("!");
    await expect.poll(() => seen.at(-1)).toBe(expected);
  });

  it.each([
    ["end in a backslash", String.raw`c\\`, "c\\"],
    ["hold a backslash and end in one", String.raw`C:\\dir\\`, "C:\\dir\\"],
    ["hold a backslash that escapes nothing", String.raw`C:\dir`, "C:\\dir"],
    ["are bold and end in a backslash", String.raw`**c\\**`, "c\\"],
    ["are star-spelled italic and end in a backslash", String.raw`*c\\*`, "c\\"],
    ["are star-spelled italic and end in two backslashes", String.raw`*c\\\\*`, String.raw`c\\`],
    ["are star-spelled italic and end in three backslashes", String.raw`*c\\\\\\*`, "c\\\\\\"],
    ["are underscore-spelled bold and end in a backslash", String.raw`__c\\__`, "c\\"],
    ["are code that ends in a backslash", "`c\\`", "c\\"],
    ["hold a backslash before a star", String.raw`a\\*b`, "a\\*b"],
    ["hold a backslash before an underscore", String.raw`a\\_b`, "a\\_b"],
    ["hold a backslash before each of two underscores", String.raw`a\\_b\\_c`, "a\\_b\\_c"],
    ["hold a backslash before a backtick", "\\\\`", "\\`"],
    ["hold a closing bracket alone", String.raw`a\]b`, "a]b"],
    ["hold an opening bracket alone", String.raw`a\[b`, "a[b"],
    ["hold a closing bracket before an opening one", String.raw`a\]b\[c`, "a]b[c"],
    ["hold a pair of brackets", "a [b] c", "a [b] c"],
    ["hold brackets that would end them early", String.raw`see [x]\(y) z`, "see [x](y) z"],
    ["hold a closing bracket and backslash that would end them early", String.raw`a\\\]\(b) c`, "a\\](b) c"],
    ["hold brackets and a parenthesis that end nothing", "a[0](b", "a[0](b"],
    ["hold an icon font's character and end in a backslash", "a\uE002b\\\\", "a\uE002b\\"],
    ["hold a pair of brackets beside one in code", "[a] `]` b", "[a] ] b"],
  ])("keeps a link whose words %s as it was written, and a link when the draft is opened again: %s", async (_label, words, shown) => {
    const draft = `[${words}](https://x.test/)`;
    const seen: string[] = [];
    const { editor } = await render(rich({ defaultValue: draft, onValueChange: (value) => void seen.push(value) }));
    expect(editor.querySelector("a")?.textContent).toBe(shown);
    await act(() => editor.focus());
    await userEvent.keyboard("!");
    await expect.poll(() => seen.at(-1)).toBe(`${draft}!`);
    const again = await render(rich({ defaultValue: seen.at(-1)! }));
    expect(again.editor.querySelector("a")?.textContent).toBe(shown);
  });

  it("doubles every backslash in a link's words when the last one has to be, and keeps the words", async () => {
    const seen: string[] = [];
    const { editor } = await render(rich({ defaultValue: String.raw`[C:\dir\\](https://x.test/)`, onValueChange: (value) => void seen.push(value) }));
    await act(() => editor.focus());
    await userEvent.keyboard("!");
    await expect.poll(() => seen.at(-1)).toBe(String.raw`[C:\\dir\\](https://x.test/)!`);
    const link = (await render(rich({ defaultValue: seen.at(-1)! }))).editor.querySelector("a");
    expect([link?.textContent, link?.getAttribute("href")]).toEqual(["C:\\dir\\", "https://x.test/"]);
  });

  it.each([
    ["stars", "\\*not italic\\*"],
    ["double stars", "\\*\\*not bold\\*\\*"],
    ["paths with stars", "C:\\*.txt D:\\*.txt"],
    ["underscores", "\\_not italic\\_"],
  ])("adds no backslash to plain text with a backslash before its %s: %s", async (_label, text) => {
    const seen: string[] = [];
    const { editor } = await render(rich({ onValueChange: (value) => void seen.push(value) }));
    await act(() => editor.focus());
    const pasted = new DataTransfer();
    pasted.setData("text/plain", text);
    await act(async () => void editor.dispatchEvent(new ClipboardEvent("paste", { clipboardData: pasted, bubbles: true, cancelable: true })));
    await expect.poll(() => seen.at(-1)).toBe(text);
  });

  it.each([
    ["an escaped pair of stars", String.raw`\*note* and *b*`, "note"],
    ["an escaped pair of stars in a link", String.raw`[\*a* b](https://x.test/)`, "a"],
  ])("keeps %s from turning italic when the draft is edited and opened again: %s", async (_label, draft, plain) => {
    const seen: string[] = [];
    const { editor } = await render(rich({ defaultValue: draft, onValueChange: (value) => void seen.push(value) }));
    const italics = (root: HTMLElement) => [...root.querySelectorAll("em")].map((em) => em.textContent);
    const before = italics(editor);
    expect(before).not.toContain(plain);
    await act(() => editor.focus());
    await userEvent.keyboard("!");
    await expect.poll(() => seen.at(-1)).toContain("!");
    const again = await render(rich({ defaultValue: seen.at(-1)!.replace("!", "") }));
    expect(italics(again.editor)).toEqual(before);
  });

  it.each([
    ["a lone bracket", ")", String.raw`a\]\(b`, "a](b"],
    ["a lone bracket", ".)", String.raw`a\]\(b`, "a](b"],
    ["a pair of brackets", ")", String.raw`a[0]\(b`, "a[0](b"],
    ["a pair of brackets", ".)", String.raw`a[0]\(b`, "a[0](b"],
    ["a lone bracket", " )", String.raw`a\]\(b`, "a](b"],
    ["a lone bracket", ' "t")', String.raw`a\]\(b`, "a](b"],
    ["a lone bracket", "(y))", String.raw`a\]\(b`, "a](b"],
    ["a pair of brackets", "\t)", String.raw`a[0]\(b`, "a[0](b"],
    ["a pair of brackets", " 'x')", String.raw`a[0]\(b`, "a[0](b"],
    ["a pair of brackets", "(y))", String.raw`a[0]\(b`, "a[0](b"],
    ["a pair of brackets", ", or this)", "a[0](b", "a[0](b"],
    ["a pair of brackets", "(z)", "a[0](b", "a[0](b"],
    ["a pair of brackets", " and [b](https://y.test/)", "a[0](b", "a[0](b"],
  ])("keeps a link whose words hold %s and a parenthesis as it was written, whatever closing parenthesis follows: %s", async (_label, after, words, shown) => {
    const draft = `(see [${words}](https://x.test/)${after}`;
    const seen: string[] = [];
    const { editor } = await render(rich({ defaultValue: draft, onValueChange: (value) => void seen.push(value) }));
    await act(() => editor.focus());
    await userEvent.keyboard("!");
    await expect.poll(() => seen.at(-1)).toBe(`${draft}!`);
    const link = (await render(rich({ defaultValue: seen.at(-1)! }))).editor.querySelector("a");
    expect([link?.textContent, link?.getAttribute("href")]).toEqual([shown, "https://x.test/"]);
  });

  it.each([
    ["italic on the link's own line uses the star its words escape", String.raw`*p* [\\\*a](https://x.test/)`],
    ["italic on another line leaves a star in the words alone", String.raw`*p*${"\n\n"}[\\*a](https://x.test/)`],
    ["italic after the link uses the underscore its words escape", String.raw`p${"\n\n"}[\\\_a](https://x.test/) _q_ x`],
    ["a quoted link comes before the parenthesis", String.raw`[a\](b](https://x.test/) ["t"](https://y.test/))`],
    ["a quoted bold word comes before the parenthesis", String.raw`[a\](b](https://x.test/) **"t"**)`],
    ["a quoted star-spelled italic word comes before the parenthesis", String.raw`[a\](b](https://x.test/) *"t"*)`],
    ["the parenthesis is bold", String.raw`[a\](b](https://x.test/) **)** x`],
    ["code that starts with a space holds the parenthesis", String.raw`[a\]\(b](https://x.test/)` + "` )` x"],
    ["bold text that ends in a quote comes before the parenthesis", String.raw`[a\](b](https://x.test/)**a "t"**)`],
    ["the words hold a backslash before an angle bracket", String.raw`[a\]\(\\<b](https://x.test/))`],
    ["the link has a title", String.raw`[a\](b](https://x.test/ "t") )`],
    ["the address holds a parenthesis", String.raw`[a\]\(b](https://x.test/\())`],
    ["the address holds a space", "[a[0](b](<https://x.test/a b>)"],
    ["the parenthesis is a link of its own", String.raw`[a\]\(b](https://x.test/)[)](https://y.test/)`],
    ["the second of two brackets would end the words", String.raw`[a\]\(b c\]\(d](https://x.test/) )`],
  ])("returns a draft with a link as it was written, and its links when opened again, when %s: %s", async (_label, draft) => {
    const links = (root: HTMLElement) => [...root.querySelectorAll("a")].map((link) => [link.textContent, link.getAttribute("href")]);
    const seen: string[] = [];
    const { editor } = await render(rich({ defaultValue: draft, onValueChange: (value) => void seen.push(value) }));
    const before = links(editor);
    expect(before.length).toBeGreaterThan(0);
    await act(() => editor.focus());
    await userEvent.keyboard("!");
    await expect.poll(() => seen.at(-1)).toBe(`${draft}!`);
    expect(links((await render(rich({ defaultValue: seen.at(-1)! }))).editor)).toEqual(before);
  });

  it.each([
    ["before the parenthesis after a link", String.raw`[a\]\(b](https://x.test/))`, ")", 0, String.raw`[a\]\(b](https://x.test/)`],
    ["after an escaped underscore in a link's words", String.raw`[a\\\_ b\\\_c](https://x.test/)`, "a\\_ b\\_c", 3, String.raw`[a\\\_`],
  ])("counts a caret %s by its place in the Markdown: %s", async (_label, draft, text, at, ahead) => {
    const { editor } = await render(rich({ defaultValue: draft, offsets: "markdown" }));
    const box = editor as HTMLElement & Pick<HTMLTextAreaElement, "value" | "selectionStart">;
    await act(() => editor.focus());
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    let node = walker.nextNode();
    while (node && node.textContent !== text) node = walker.nextNode();
    await act(async () => {
      getSelection()!.collapse(node, at);
      document.dispatchEvent(new Event("selectionchange"));
    });
    expect([box.value, box.selectionStart]).toEqual([draft, ahead.length]);
  });

  it.each([
    ["bold text ends in", "", "{Control>}b{/Control}x {Control>}b{/Control})", "**x** )"],
    ["star-spelled italic text starts with", "*x )*", "{ArrowLeft}{ArrowLeft}{Backspace}", "* )*"],
  ])("keeps a link whose words hold a bracket and a parenthesis when the %s a space after it: %s", async (_label, after, keys, written) => {
    const draft = String.raw`(see [a\]\(b](https://x.test/)`;
    const seen: string[] = [];
    const { editor } = await render(rich({ defaultValue: `${draft}${after}`, onValueChange: (value) => void seen.push(value) }));
    await act(() => editor.focus());
    await userEvent.keyboard(keys);
    await expect.poll(() => seen.at(-1)).toBe(`${draft}${written}`);
    const link = (await render(rich({ defaultValue: seen.at(-1)! }))).editor.querySelector("a");
    expect([link?.textContent, link?.getAttribute("href")]).toEqual(["a](b", "https://x.test/"]);
  });

  it.each([
    ["a closing backslash", String.raw`c\\`, "c\\"],
    ["two backslashes", String.raw`C:\\d\\`, "C:\\d\\"],
    ["a bold closing backslash", String.raw`**c\\**`, "c\\"],
    ["a bracket alone", String.raw`a\]b`, "a]b"],
    ["brackets that would end them early", String.raw`f\]\(x)`, "f](x)"],
  ])("puts text at any caret in a link's words with %s, by its place in the Markdown, and keeps the link: %s", async (_label, words, shown) => {
    const bold = words.startsWith("**") ? 1 : 0;
    const linkIn = (root: HTMLElement) => {
      const link = root.querySelector("a");
      return [link?.textContent, link?.getAttribute("href"), link?.querySelectorAll("strong").length];
    };
    for (let at = 0; at <= shown.length; at += 1) {
      const { editor } = await render(rich({ defaultValue: `[${words}](https://x.test/)`, offsets: "markdown" }));
      const box = editor as HTMLElement & Pick<HTMLTextAreaElement, "value" | "selectionStart" | "setRangeText">;
      expect(linkIn(editor)).toEqual([shown, "https://x.test/", bold]);
      await act(() => editor.focus());
      const text = document.createTreeWalker(editor.querySelector("a")!, NodeFilter.SHOW_TEXT).nextNode()!;
      await act(async () => {
        getSelection()!.collapse(text, at);
        document.dispatchEvent(new Event("selectionchange"));
      });
      await act(async () => box.setRangeText("X", box.selectionStart, box.selectionStart));
      const expected = [`${shown.slice(0, at)}X${shown.slice(at)}`, "https://x.test/", bold];
      expect(linkIn(editor)).toEqual(expected);
      expect(linkIn((await render(rich({ defaultValue: box.value }))).editor)).toEqual(expected);
    }
  });

  it("keeps a leading underscore in plain text escaped, with nothing before it to flank", async () => {
    const seen: string[] = [];
    const { editor } = await render(rich({ defaultValue: "_leading word", onValueChange: (value) => void seen.push(value) }));
    editor.focus();
    await userEvent.keyboard("{End}!");
    await expect.poll(() => seen.at(-1)).toBe("\\_leading word!");
  });

  it("keeps a trailing underscore in plain text escaped, with nothing after it to flank", async () => {
    const seen: string[] = [];
    const { editor } = await render(rich({ defaultValue: "trailing word_", onValueChange: (value) => void seen.push(value) }));
    editor.focus();
    await userEvent.keyboard("{End}!");
    await expect.poll(() => seen.at(-1)).toBe("trailing word\\_!");
  });

  // Every other trailing-underscore case here types a character after it (the "!" above), which gives unescapeSafeMarkText's `after` an actual value and leaves `after !== undefined` unable to tell "still escaped" from "a mutant that skips that check": replacing the whole value with one that still ends in the escaped underscore keeps it the exported string's own last character, the one case where `after` is truly undefined and the check's own return value is the only thing keeping the backslash.
  it("keeps a trailing underscore in plain text escaped, where it is the exported string's own last character", async () => {
    const seen: string[] = [];
    const { editor } = await render(rich({ defaultValue: "trailing word_", onValueChange: (value) => void seen.push(value) }));
    editor.focus();
    await userEvent.keyboard(`{${nativeMod}>}a{/${nativeMod}}Xtrailing word_`);
    await expect.poll(() => seen.at(-1)).toBe("Xtrailing word\\_");
  });

  // Building a run's raw text this way, then round-tripping it out, puts an un-markdown-safe `_`/`~` in a star-spelled italic node without ever handing it back through the real importer or a live keystroke: either path reparses the text as Markdown and can read the character as a second mark's delimiter, which is exactly the ambiguity escapeMarkText's bare/escaped choice exists to settle on export, so the one way to pin the input is to set the node's content and state directly.
  function starItalicState(text: string) {
    return {
      root: {
        children: [
          {
            children: [{ detail: 0, format: 2, mode: "normal", style: "", text, type: "text", version: 1, $: { composerMark: "star" } }],
            direction: null,
            format: "",
            indent: 0,
            textFormat: 2,
            textStyle: "",
            type: "paragraph",
            version: 1,
          },
        ],
        direction: null,
        format: "",
        indent: 0,
        type: "root",
        version: 1,
      },
    };
  }

  it("keeps a star-spelled italic run's mark memory for a lone tilde with space on both sides and no same-mark neighbor to pair with", async () => {
    const seen: string[] = [];
    const { editor } = await render(rich({ onValueChange: (value) => void seen.push(value) }));
    const lexical = (editor as unknown as { __lexicalEditor: { parseEditorState(json: unknown): unknown; setEditorState(state: unknown): void } }).__lexicalEditor;
    await act(async () => lexical.setEditorState(lexical.parseEditorState(starItalicState("wow ~ cool"))));
    await expect.poll(() => seen.at(-1)).toBe("*wow ~ cool*");
  });

  it("keeps a star-spelled italic run's mark memory for an underscore with a word character before it but a space after, escaped since only one side is word-flanked", async () => {
    const seen: string[] = [];
    const { editor } = await render(rich({ onValueChange: (value) => void seen.push(value) }));
    const lexical = (editor as unknown as { __lexicalEditor: { parseEditorState(json: unknown): unknown; setEditorState(state: unknown): void } }).__lexicalEditor;
    await act(async () => lexical.setEditorState(lexical.parseEditorState(starItalicState("a_ b"))));
    await expect.poll(() => seen.at(-1)).toBe("*a\\_ b*");
  });

  it("keeps a star-spelled italic run's mark memory for an underscore with a space before it but a word character after, escaped since only one side is word-flanked", async () => {
    const seen: string[] = [];
    const { editor } = await render(rich({ onValueChange: (value) => void seen.push(value) }));
    const lexical = (editor as unknown as { __lexicalEditor: { parseEditorState(json: unknown): unknown; setEditorState(state: unknown): void } }).__lexicalEditor;
    await act(async () => lexical.setEditorState(lexical.parseEditorState(starItalicState("x _b"))));
    await expect.poll(() => seen.at(-1)).toBe("*x \\_b*");
  });

  it("keeps a star-spelled italic run's mark memory for an underscore at the very end of the run, with no character after it to flank, escaped", async () => {
    const seen: string[] = [];
    const { editor } = await render(rich({ onValueChange: (value) => void seen.push(value) }));
    const lexical = (editor as unknown as { __lexicalEditor: { parseEditorState(json: unknown): unknown; setEditorState(state: unknown): void } }).__lexicalEditor;
    await act(async () => lexical.setEditorState(lexical.parseEditorState(starItalicState("a_"))));
    await expect.poll(() => seen.at(-1)).toBe("*a\\_*");
  });

  // markState's own parse validates a deserialized `$.composerMark`, since nothing but "star" and "underscore" ever reaches the two places that read it back (both strict `===` checks): both a stale, hand-edited value and the parse's own default of null land the same way there (neither is "star" or "underscore"), so the two mark checks alone cannot tell a parse that normalizes an unknown value from one that passes it through unchanged. Lexical only drops a state from a node's exported JSON when it equals that state's own default (parse(undefined)), so if parse let an invalid value "slash" straight through instead of returning null, the exported state would still carry it after a round trip; parsing it down to null, the same as the array never having seen that run's mark at all, keeps the export clean.
  it("normalizes an invalid deserialized mark state to null, not passing it through unchanged", async () => {
    const { editor } = await render(rich());
    const lexical = (
      editor as unknown as { __lexicalEditor: { getEditorState(): { toJSON(): unknown }; parseEditorState(json: unknown): unknown; setEditorState(state: unknown): void } }
    ).__lexicalEditor;
    const state = starItalicState("wow");
    (state.root.children[0]!.children[0]!.$ as { composerMark: string }).composerMark = "slash";
    await act(async () => lexical.setEditorState(lexical.parseEditorState(state)));
    expect(JSON.stringify(lexical.getEditorState().toJSON())).not.toContain("slash");
  });

  // The bold counterpart of starItalicState above, for markState's other value: an underscore-spelled bold run's mark memory round-trips through the same deserialized `$: { composerMark: "underscore" }` the editor state JSON carries, not just through $restoreMarkMemory's own import-time marker scan.
  function underscoreBoldState(text: string) {
    return {
      root: {
        children: [
          {
            children: [{ detail: 0, format: 1, mode: "normal", style: "", text, type: "text", version: 1, $: { composerMark: "underscore" } }],
            direction: null,
            format: "",
            indent: 0,
            textFormat: 1,
            textStyle: "",
            type: "paragraph",
            version: 1,
          },
        ],
        direction: null,
        format: "",
        indent: 0,
        type: "root",
        version: 1,
      },
    };
  }

  it("keeps an underscore-spelled bold run's mark memory for a lone tilde with space on both sides and no same-mark neighbor to pair with", async () => {
    const seen: string[] = [];
    const { editor } = await render(rich({ onValueChange: (value) => void seen.push(value) }));
    const lexical = (editor as unknown as { __lexicalEditor: { parseEditorState(json: unknown): unknown; setEditorState(state: unknown): void } }).__lexicalEditor;
    await act(async () => lexical.setEditorState(lexical.parseEditorState(underscoreBoldState("wow ~ cool"))));
    await expect.poll(() => seen.at(-1)).toBe("__wow ~ cool__");
  });

  it("falls back to the array's default spelling when an underscore-spelled bold run also turns italic", async () => {
    const handle = createRef<ComposerEditor>();
    const seen: string[] = [];
    const { editor } = await render(rich({ editorRef: handle, defaultValue: "__bold__", onValueChange: (value) => void seen.push(value) }));
    editor.focus();
    await userEvent.keyboard(`{${nativeMod}>}a{/${nativeMod}}`);
    await act(async () => handle.current!.format("italic"));
    await expect.poll(() => seen.at(-1)).toBe("**_bold_**");
  });

  it("formats with the keys: mod+B, mod+I, mod+U, mod+Shift+X for strikethrough and mod+Shift+E for code", async () => {
    const seen: string[] = [];
    const { editor } = await render(rich({ onValueChange: (value) => void seen.push(value) }));
    editor.focus();
    for (const [key, wrap] of [
      ["b", "**"],
      ["i", "_"],
      ["u", "++"],
      ["X", "~~"],
      ["E", "`"],
    ] as const) {
      const shift = key === key.toUpperCase();
      const toggle = `{Control>}${shift ? "{Shift>}" : ""}${key.toLowerCase()}${shift ? "{/Shift}" : ""}{/Control}`;
      // One call drives both toggles and the typed text, so a loaded shard pays one round trip
      // for the whole key sequence instead of four.
      await userEvent.keyboard(`${toggle}x${toggle} `);
      await expect.poll(() => seen.at(-1)).toContain(`${wrap}x${wrap}`);
    }
  });

  it("sends the Markdown on Enter, starts a paragraph on Shift+Enter, and clears after a send", async () => {
    const onSend = vi.fn();
    const { editor } = await render(rich({ defaultValue: "**hi**", onSend }));
    editor.focus();
    await userEvent.keyboard("{Shift>}{Enter}{/Shift}there");
    await expect.poll(() => editor.querySelectorAll("p").length).toBe(2);
    expect(editor.querySelectorAll("br")).toHaveLength(0);
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => onSend.mock.calls.length).toBe(1);
    expect(onSend.mock.calls[0]![0]).toBe("**hi**\nthere");
    await expect.poll(() => editor.textContent).toBe("");
    expect(document.activeElement).toBe(editor);
  });

  it("starts a list item with a dash after Shift+Enter, the way a fresh line does", async () => {
    const seen: string[] = [];
    const { editor } = await render(rich({ defaultValue: "hi", onValueChange: (value) => void seen.push(value) }));
    editor.focus();
    await userEvent.keyboard("{Shift>}{Enter}{/Shift}- one");
    await expect.poll(() => editor.querySelectorAll("ul > li")).toHaveLength(1);
    expect(editor.querySelector("li")?.textContent).toBe("one");
    await expect.poll(() => seen.at(-1)).toBe("hi\n\n- one");
  });

  it("keeps a line break's paragraphs through a value, editor and value round trip", async () => {
    const seen: string[] = [];
    const markdown = "one\ntwo";
    const { editor } = await render(rich({ defaultValue: markdown, onValueChange: (value) => void seen.push(value) }));
    expect(editor.querySelectorAll("p")).toHaveLength(2);
    editor.focus();
    await userEvent.keyboard("!");
    await expect.poll(() => seen.at(-1)).toBe("one\ntwo!");
  });

  it("does not send on the Enter that ends an input method's word", async () => {
    const onSend = vi.fn();
    const { editor } = await render(rich({ defaultValue: "hi", onSend }));
    editor.focus();
    await act(async () => void editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, isComposing: true })));
    await act(async () => void editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, keyCode: 229 })));
    expect(onSend).not.toHaveBeenCalled();
  });

  it("sends on the next plain Enter once a committed word lands with no compositionend, even though that Enter still reads isComposing as true (ourostack/ouro-ui#3843)", async () => {
    const onSend = vi.fn();
    const { editor } = await render(rich({ defaultValue: "hi", onSend }));
    editor.focus();
    await act(async () => void editor.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" })));
    await act(async () => void editor.dispatchEvent(new InputEvent("beforeinput", { bubbles: true, cancelable: true, inputType: "insertCompositionText", data: "にほん", isComposing: true })));
    // The input method's own Enter commits the word.
    await act(async () => void editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, keyCode: 229 })));
    // This CDP sequence (Edge) delivers the committed word as a plain insertText instead of a compositionend: the editor's own composition session never closes.
    await act(async () => void editor.dispatchEvent(new InputEvent("beforeinput", { bubbles: true, cancelable: true, inputType: "insertText", data: "にほん" })));
    // The next, plain Enter still reads isComposing as true, since compositionend never fired.
    await act(async () => void editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, isComposing: true })));
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it("does not send on a stray isComposing Enter from a plain insertText that never followed a compositionstart", async () => {
    const onSend = vi.fn();
    const { editor } = await render(rich({ defaultValue: "hi", onSend }));
    editor.focus();
    // No input method session opened this editor at all: an ordinary beforeinput, with no
    // compositionstart before it, must count for nothing toward the committed-word signal.
    await act(async () => void editor.dispatchEvent(new InputEvent("beforeinput", { bubbles: true, cancelable: true, inputType: "insertText", data: "hi" })));
    await act(async () => void editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, isComposing: true })));
    expect(onSend).not.toHaveBeenCalled();
  });

  it("does not resend on a later isComposing Enter once a second, ordinary composition starts and closes with its own compositionend", async () => {
    const onSend = vi.fn();
    const { editor } = await render(rich({ defaultValue: "hi", onSend }));
    editor.focus();
    await act(async () => void editor.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" })));
    await act(async () => void editor.dispatchEvent(new InputEvent("beforeinput", { bubbles: true, cancelable: true, inputType: "insertCompositionText", data: "にほん", isComposing: true })));
    await act(async () => void editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, keyCode: 229 })));
    await act(async () => void editor.dispatchEvent(new InputEvent("beforeinput", { bubbles: true, cancelable: true, inputType: "insertText", data: "にほん" })));
    await act(async () => void editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, isComposing: true })));
    expect(onSend).toHaveBeenCalledTimes(1);
    // A second composition opens and closes the ordinary way, with its own compositionend: starting
    // it must reset the committed-word flag the first one left behind, and closing it properly (no
    // insertText standing in) must leave no stale flag of its own for a later, unrelated Enter to read.
    await act(async () => void editor.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" })));
    await act(async () => void editor.dispatchEvent(new InputEvent("beforeinput", { bubbles: true, cancelable: true, inputType: "insertCompositionText", data: "ご", isComposing: true })));
    await act(async () => void editor.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "ご" })));
    // Ordinary typing right after, unrelated to any composition, must not look like a committed word.
    await act(async () => void editor.dispatchEvent(new InputEvent("beforeinput", { bubbles: true, cancelable: true, inputType: "insertText", data: "!" })));
    await act(async () => void editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, isComposing: true })));
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it("also sends on a committed word that lands as insertReplacementText instead of insertText, the other no-compositionend quirk", async () => {
    const onSend = vi.fn();
    const { editor } = await render(rich({ defaultValue: "hi", onSend }));
    editor.focus();
    await act(async () => void editor.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" })));
    await act(async () => void editor.dispatchEvent(new InputEvent("beforeinput", { bubbles: true, cancelable: true, inputType: "insertCompositionText", data: "にほん", isComposing: true })));
    await act(async () => void editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, keyCode: 229 })));
    // Some sequences commit the word by replacing the composition's own marked range rather than inserting plain text.
    await act(async () => void editor.dispatchEvent(new InputEvent("beforeinput", { bubbles: true, cancelable: true, inputType: "insertReplacementText", data: "にほん" })));
    await act(async () => void editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true, isComposing: true })));
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it("stops listening for the three composition signals once the box leaves the page", async () => {
    const { editor } = await render(rich({ defaultValue: "hi" }));
    const removed: string[] = [];
    vi.spyOn(editor, "removeEventListener").mockImplementation((type) => void removed.push(type));
    const root = roots.pop()!;
    const host = mounted.pop()!;
    await act(async () => root.unmount());
    host.remove();
    expect(removed).toEqual(expect.arrayContaining(["compositionstart", "compositionend", "beforeinput"]));
  });

  it("takes composed text, as Chinese, Japanese and Korean input methods write it, through composition events", async () => {
    const seen: string[] = [];
    const { editor } = await render(rich({ onValueChange: (value) => void seen.push(value) }));
    editor.focus();
    await act(async () => {
      editor.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
    });
    expect(seen).toEqual([]);
    const selection = getSelection()!;
    const text = editor.querySelector("p")!;
    selection.collapse(text, 0);
    for (const step of ["に", "にほ", "日本"]) {
      await act(async () => {
        editor.dispatchEvent(new InputEvent("beforeinput", { bubbles: true, cancelable: true, inputType: "insertCompositionText", data: step, isComposing: true }));
      });
    }
    await act(async () => {
      editor.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "日本" }));
    });
    expect(editor.textContent).not.toContain("にほ");
  });

  it("leaves focus where the person is when the app sets a value while they are outside the box", async () => {
    const { editor, rerender } = await render(rich({ value: "one", onValueChange: () => {} }));
    // The editor keeps its last caret once the person has been in it, which is what a value change used to carry back.
    editor.focus();
    await userEvent.keyboard("{End}");
    const elsewhere = document.createElement("input");
    elsewhere.setAttribute("aria-label", "Search");
    document.body.append(elsewhere);
    mounted.push(elsewhere);
    elsewhere.focus();
    await rerender(rich({ value: "two", onValueChange: () => {} }));
    await expect.poll(() => editor.textContent).toBe("two");
    expect(document.activeElement).toBe(elsewhere);
  });

  it("leaves focus where the person is when the editor fills in while they are elsewhere", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    const elsewhere = document.createElement("button");
    elsewhere.textContent = "Menu";
    document.body.append(elsewhere);
    mounted.push(elsewhere);
    elsewhere.focus();
    await act(async () => root.render(rich({ defaultValue: "hi" })));
    await expect.poll(() => host.querySelector("[data-ouro-composer-editor][data-lexical-editor]")).not.toBeNull();
    await act(async () => {});
    expect(document.activeElement).toBe(elsewhere);
  });

  it("follows a value the app sets, and reports only what the person types", async () => {
    const onValueChange = vi.fn();
    const { editor, rerender } = await render(rich({ value: "one", onValueChange }));
    expect(editor.textContent).toBe("one");
    await rerender(rich({ value: "**two**", onValueChange }));
    await expect.poll(() => editor.querySelector("strong")?.textContent).toBe("two");
    expect(onValueChange).not.toHaveBeenCalled();
    editor.focus();
    await userEvent.keyboard("!");
    await expect.poll(() => onValueChange.mock.calls.at(-1)?.[0]).toBe("**two**!");
  });

  it("undoes and redoes typing with mod+Z and mod+Shift+Z", async () => {
    // Lexical's history plugin merges consecutive character edits into one undo step only when
    // Date.now() reads them under 300ms apart (registerHistory's delay). A busy runner can take
    // longer than that to deliver the second keystroke, splitting "b" and "c" into two undo
    // entries so one mod+Z lands on "ab" instead of "a" (ourostack/ouro-ui#3069). Holding the
    // clock removes the race between that real elapsed time and the merge window, without
    // widening the window or waiting on one.
    vi.useFakeTimers({ toFake: ["Date"] });
    const { editor } = await render(rich({ defaultValue: "a" }));
    editor.focus();
    await userEvent.keyboard("bc");
    await expect.poll(() => editor.textContent).toBe("abc");
    await userEvent.keyboard(`{${nativeMod}>}z{/${nativeMod}}`);
    await expect.poll(() => editor.textContent).toBe("a");
    await userEvent.keyboard(`{${nativeMod}>}{Shift>}z{/Shift}{/${nativeMod}}`);
    await expect.poll(() => editor.textContent).toBe("abc");
  });

  // Each has a character that can end a Markdown shortcut and ends none here, so it must not end the undo step either.
  it.each(["a_b", "a*b", "a`b", "a~b", "a+b", "a)b", "10:30"])("undoes and redoes %s typed in one go as one step", async (typed) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { editor } = await render(rich({ defaultValue: "x" }));
    editor.focus();
    await userEvent.keyboard(typed);
    await expect.poll(() => editor.textContent).toBe(`x${typed}`);
    await userEvent.keyboard(`{${nativeMod}>}z{/${nativeMod}}`);
    await expect.poll(() => editor.textContent).toBe("x");
    await userEvent.keyboard(`{${nativeMod}>}{Shift>}z{/Shift}{/${nativeMod}}`);
    await expect.poll(() => editor.textContent).toBe(`x${typed}`);
  });

  it("undoes quick deleting past an underscore as one step", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const { editor } = await render(rich({ defaultValue: "x_abc" }));
    editor.focus();
    await userEvent.keyboard("{Backspace}{Backspace}{Backspace}{Backspace}");
    await expect.poll(() => editor.textContent).toBe("x");
    await userEvent.keyboard(`{${nativeMod}>}z{/${nativeMod}}`);
    await expect.poll(() => editor.textContent).toBe("x_abc");
  });

  it("keeps one mod+Z merging typed characters however long the runner takes to deliver them (ourostack/ouro-ui#3069)", async () => {
    // Holds Date so Lexical's history-merge window reads zero elapsed time between the two
    // keystrokes, while a real wait between them stands in for a busy runner's actual delay.
    // Without holding the clock, this delay alone reproduces the race: it reads over 300ms
    // elapsed, splits "b" and "c" into two undo entries, and one mod+Z leaves "ab", not "a".
    vi.useFakeTimers({ toFake: ["Date"] });
    const { editor } = await render(rich({ defaultValue: "a" }));
    editor.focus();
    await userEvent.keyboard("b");
    await expect.poll(() => editor.textContent).toBe("ab");
    await new Promise((resolve) => setTimeout(resolve, 350));
    await userEvent.keyboard("c");
    await expect.poll(() => editor.textContent).toBe("abc");
    await userEvent.keyboard(`{${nativeMod}>}z{/${nativeMod}}`);
    await expect.poll(() => editor.textContent).toBe("a");
  });

  it("pastes the clipboard's formatting through the allowlist, never its scripts", async () => {
    const seen: string[] = [];
    const { editor } = await render(rich({ onValueChange: (value) => void seen.push(value) }));
    editor.focus();
    const data = new DataTransfer();
    data.setData("text/plain", "plain");
    data.setData("text/html", "<b>plain</b><script>x</script>");
    await act(async () => void editor.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data })));
    await expect.poll(() => seen.at(-1)).toBe("**plain**");
    expect(editor.querySelector("script")).toBeNull();
    const second = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data });
    await act(async () => void editor.dispatchEvent(second));
    expect(second.defaultPrevented).toBe(true);
  });

  it("posts the Markdown under its name in a form, and a read-only box can still be reached with Tab", async () => {
    const { host, editor, rerender } = await render(
      <form>
        {rich({ name: "body", defaultValue: "**hi**" })}
      </form>,
    );
    expect(new FormData(host.querySelector("form")!).get("body")).toBe("**hi**");
    expect(editor.hasAttribute("tabindex")).toBe(false);
    await rerender(<form>{rich({ name: "body", readOnly: true })}</form>);
    expect(editor.tabIndex).toBe(0);
    await rerender(<form>{rich({ name: "body", readOnly: true, disabled: true })}</form>);
    expect(editor.hasAttribute("tabindex")).toBe(false);
    expect(new FormData(host.querySelector("form")!).get("body")).toBeNull();
  });

  it("leaves the box alone for a paste with no clipboard data, and for one with no caret in it", async () => {
    const { editor } = await render(rich({ defaultValue: "kept" }));
    const data = new DataTransfer();
    data.setData("text/plain", "more");
    await act(async () => void editor.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data })));
    expect(editor.textContent).toBe("kept");
    editor.focus();
    await act(async () => void editor.dispatchEvent(new Event("paste", { bubbles: true, cancelable: true })));
    expect(editor.textContent).toBe("kept");
  });

  it("focuses the box at mount with autoFocus, caret after the text, and renders no hidden input without a name", async () => {
    const { host, editor } = await render(rich({ defaultValue: "ab", autoFocus: true }));
    await expect.poll(() => document.activeElement).toBe(editor);
    await userEvent.keyboard("!");
    await expect.poll(() => editor.textContent).toBe("ab!");
    expect(host.querySelector('input[type="hidden"]')).toBeNull();
  });

  it("inserts at the end when the box holds no selection yet", async () => {
    const handle = createRef<ComposerEditor>();
    const { editor } = await render(rich({ editorRef: handle, defaultValue: "hi" }));
    await act(async () => handle.current!.insert(" there"));
    await expect.poll(() => editor.textContent).toBe("hi there");
  });

  it("keeps a line break when dictation or an input method delivers a whole line in one insertText event", async () => {
    const seen: string[] = [];
    const { editor } = await render(rich({ onValueChange: (value) => void seen.push(value) }));
    editor.focus();
    await act(async () => void editor.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText", data: "a\nb", bubbles: true, cancelable: true })));
    await expect.poll(() => seen.at(-1)).toBe("a\nb");
    expect(editor.querySelectorAll("br")).toHaveLength(1);
    expect(editor.querySelectorAll("p")).toHaveLength(1);
  });

  it("takes no input once it is disabled alone, or read-only alone, and takes it again when neither is set", async () => {
    const beforeInput = () => new InputEvent("beforeinput", { inputType: "insertText", data: "z", bubbles: true, cancelable: true });
    const { editor, rerender } = await render(rich({}));
    editor.focus();
    await rerender(rich({ disabled: true }));
    editor.dispatchEvent(beforeInput());
    await act(async () => {});
    expect(editor.textContent).toBe("");
    await rerender(rich({}));
    await rerender(rich({ readOnly: true }));
    editor.dispatchEvent(beforeInput());
    await act(async () => {});
    expect(editor.textContent).toBe("");
    await rerender(rich({}));
    editor.focus();
    editor.dispatchEvent(beforeInput());
    await expect.poll(() => editor.textContent).toBe("z");
  });

  it("brings the plain box back, and does not carry old focus into the editor, when format goes plain and rich again", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    const at = (format: "plain" | "rich") => <Composer label="Message Mia" format={format} onSend={() => {}} />;
    await act(async () => root.render(at("plain")));
    host.querySelector("textarea")!.focus();
    await act(async () => root.render(at("rich")));
    await expect.poll(() => host.querySelector("[data-ouro-composer-editor][data-lexical-editor]")).not.toBeNull();
    await act(async () => root.render(at("plain")));
    await expect.poll(() => host.querySelector("textarea")).not.toBeNull();
    (document.activeElement as HTMLElement).blur();
    await act(async () => root.render(at("rich")));
    await expect.poll(() => host.querySelector("[data-ouro-composer-editor][data-lexical-editor]")).not.toBeNull();
    expect(document.activeElement).toBe(document.body);
  });

  it("formats and inserts through editorRef, and ignores both in a read-only box", async () => {
    const handle = createRef<ComposerEditor>();
    const seen: string[] = [];
    const { editor, rerender } = await renderFocused(rich({ editorRef: handle, defaultValue: "hi", onValueChange: (value) => void seen.push(value) }));
    editor.focus();
    await act(async () => handle.current!.insert(" you"));
    await expect.poll(() => seen.at(-1)).toBe("hi you");
    await act(async () => handle.current!.format("bold"));
    await act(async () => handle.current!.insert("x"));
    await expect.poll(() => seen.at(-1)).toBe("hi you**x**");
    await act(async () => handle.current!.format("bullets"));
    await rerender(rich({ editorRef: handle, defaultValue: "hi", readOnly: true, onValueChange: (value) => void seen.push(value) }));
    const before = seen.length;
    await act(async () => {
      handle.current!.insert("no");
      handle.current!.format("bold");
    });
    expect(seen).toHaveLength(before);
    expect(editor.isContentEditable).toBe(false);
    expect(editor.getAttribute("aria-readonly")).toBe("true");
  });

  it.each([
    ["quote", "blockquote", "one\n\n> two\n> three\n\nfour"],
    ["codeBlock", "code", "one\n\n```\ntwo\nthree\n```\n\nfour"],
  ] as const)("toggles %s on the selected rich lines, keeps the selection and sends the displayed blocks", async (format, tag, expected) => {
    const handle = createRef<ComposerEditor>();
    const onSend = vi.fn();
    const { editor, send } = await renderFocused(rich({ editorRef: handle, defaultValue: "one\ntwo\nthree\nfour", onSend }));
    const field = editor as HTMLElement & { selectionStart: number; selectionEnd: number; setSelectionRange: (start: number, end: number) => void };
    await act(async () => field.setSelectionRange(5, 11));
    await act(async () => handle.current!.format(format));
    expect(editor.querySelectorAll(tag)).toHaveLength(1);
    expect(editor.querySelector(tag)?.textContent).toContain("two");
    expect([...editor.querySelectorAll(tag)].map((node) => node.textContent).join(" ")).not.toContain("one");
    expect([...editor.querySelectorAll(tag)].map((node) => node.textContent).join(" ")).not.toContain("four");
    if (format === "codeBlock") {
      expect([...editor.querySelectorAll(tag)].every((node) => getComputedStyle(node).display === "block")).toBe(true);
    }
    expect([field.selectionStart, field.selectionEnd]).toEqual([5, 11]);
    await act(async () => handle.current!.format(format));
    expect(editor.querySelector(tag)).toBeNull();
    expect([field.selectionStart, field.selectionEnd]).toEqual([5, 11]);
    await act(async () => handle.current!.format(format));
    await userEvent.click(send);
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onSend.mock.calls[0]![0]).toBe(expected);
  });

  it.each(["quote", "codeBlock"] as const)("undoes rich %s formatting in one step and leaves read-only text alone", async (format) => {
    const handle = createRef<ComposerEditor>();
    const { editor, rerender } = await renderFocused(rich({ editorRef: handle, defaultValue: "one\ntwo" }));
    const field = editor as HTMLElement & { setSelectionRange: (start: number, end: number) => void };
    await act(async () => field.setSelectionRange(1, 6));
    await act(async () => handle.current!.format(format));
    expect(editor.querySelector(format === "quote" ? "blockquote" : "code")).not.toBeNull();
    await userEvent.keyboard(`{${nativeMod}>}z{/${nativeMod}}`);
    await expect.poll(() => editor.querySelector(format === "quote" ? "blockquote" : "code")).toBeNull();
    expect(editor.textContent).toBe("onetwo");
    await rerender(rich({ editorRef: handle, defaultValue: "one\ntwo", readOnly: true }));
    await act(async () => handle.current!.format(format));
    expect(editor.querySelector(format === "quote" ? "blockquote" : "code")).toBeNull();
  });

  it.each([
    ["quote", "> one\n> two\n> three", "blockquote"],
    ["codeBlock", "```\none\ntwo\nthree\n```", "code"],
  ] as const)("removes rich %s from only the line at the caret", async (format, value, tag) => {
    const handle = createRef<ComposerEditor>();
    const { editor } = await renderFocused(rich({ editorRef: handle, defaultValue: value }));
    const field = editor as HTMLElement & { selectionStart: number; setSelectionRange: (start: number, end: number) => void };
    await act(async () => field.setSelectionRange(5, 5));
    await act(async () => handle.current!.format(format));
    expect(field.selectionStart).toBe(5);
    expect([...editor.querySelectorAll(tag)].map((node) => node.textContent)).toEqual(["one", "three"]);
    expect([...editor.querySelectorAll("p")].map((node) => node.textContent)).toContain("two");
    await userEvent.keyboard(`{${nativeMod}>}z{/${nativeMod}}`);
    await expect.poll(() => editor.querySelectorAll(tag).length).toBe(1);
    expect(field.selectionStart).toBe(5);
  });

  it.each(["quote", "codeBlock"] as const)("keeps blank code lines around a line formatted as %s", async (format) => {
    const handle = createRef<ComposerEditor>();
    const { editor } = await renderFocused(rich({ editorRef: handle, defaultValue: "```\n\none\n\nthree\n```" }));
    const field = editor as HTMLElement & { value: string; selectionStart: number; setSelectionRange: (start: number, end: number) => void };
    const before = field.value;
    await act(async () => field.setSelectionRange(2, 2));
    await act(async () => handle.current!.format(format));
    expect(field.value).toBe(before);
    expect(field.selectionStart).toBe(2);
  });

  it.each(["quote", "codeBlock"] as const)("formats a mixed rich selection as %s and then removes it", async (format) => {
    const handle = createRef<ComposerEditor>();
    const { editor } = await renderFocused(rich({ editorRef: handle, defaultValue: "> one\n\n two\n\nlast" }));
    const field = editor as HTMLElement & { setSelectionRange: (start: number, end: number) => void };
    await act(async () => field.setSelectionRange(1, 7));
    await act(async () => handle.current!.format(format));
    const tag = format === "quote" ? "blockquote" : "code";
    expect([...editor.querySelectorAll(tag)].map((node) => node.textContent).join(" ")).toContain("one");
    expect([...editor.querySelectorAll(tag)].map((node) => node.textContent).join(" ")).toContain("two");
    await act(async () => handle.current!.format(format));
    expect(editor.querySelector(tag)).toBeNull();
    expect(editor.textContent).toContain("last");
  });

  it.each([
    ["quote", "> one\n> two\n> three", "blockquote"],
    ["codeBlock", "```\none\ntwo\nthree\n```", "code"],
  ] as const)("splits a later rich %s block at the selected line", async (format, value, tag) => {
    const handle = createRef<ComposerEditor>();
    const onSend = vi.fn();
    const { editor, send } = await renderFocused(rich({ editorRef: handle, defaultValue: `before\n\n${value}\n\nafter`, onSend }));
    const field = editor as HTMLElement & { selectionStart: number; setSelectionRange: (start: number, end: number) => void };
    await act(async () => field.setSelectionRange(12, 12));
    await act(async () => handle.current!.format(format));
    expect([...editor.querySelectorAll(tag)].map((node) => node.textContent)).toEqual(["one", "three"]);
    expect([...editor.querySelectorAll("p")].map((node) => node.textContent)).toEqual(["before", "", "two", "", "after"]);
    expect(field.selectionStart).toBe(12);
    await userEvent.click(send);
    expect(onSend.mock.calls[0]![0]).toBe(format === "quote"
      ? "before\n\n> one\n\ntwo\n\n> three\n\nafter"
      : "before\n\n```\none\n```\n\ntwo\n\n```\nthree\n```\n\nafter");
  });

  it("joins an existing rich quote with the newly quoted selected line", async () => {
    const handle = createRef<ComposerEditor>();
    const { editor } = await renderFocused(rich({ editorRef: handle, defaultValue: "> one\n\ntwo\n\nlast" }));
    const field = editor as HTMLElement & { setSelectionRange: (start: number, end: number) => void };
    await act(async () => field.setSelectionRange(0, 7));
    await act(async () => handle.current!.format("quote"));
    expect(editor.querySelectorAll("blockquote")).toHaveLength(1);
    expect(editor.querySelector("blockquote")?.textContent).toBe("onetwo");
    expect([...editor.querySelectorAll("p")].map((node) => node.textContent)).toContain("last");
  });

  it("splits rich line breaks inside a link without losing its address", async () => {
    const handle = createRef<ComposerEditor>();
    const { editor } = await renderFocused(rich({ editorRef: handle }));
    const data = new DataTransfer();
    data.setData("text/html", '<p><a href="https://example.com">one<br>two<br>three</a></p>');
    await act(async () => void editor.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data })));
    const field = editor as HTMLElement & { setSelectionRange: (start: number, end: number) => void };
    await act(async () => field.setSelectionRange(5, 5));
    await act(async () => handle.current!.format("quote"));
    expect(editor.querySelector("blockquote")?.textContent).toBe("two");
    expect([...editor.querySelectorAll("a")].map((node) => node.getAttribute("href"))).toEqual(Array(3).fill("https://example.com/"));
  });

  it("keeps a trailing blank rich code line when the preceding line is unformatted", async () => {
    const handle = createRef<ComposerEditor>();
    const { editor } = await renderFocused(rich({ editorRef: handle, defaultValue: "```\none\n\n```" }));
    const field = editor as HTMLElement & { value: string; setSelectionRange: (start: number, end: number) => void };
    const lexical = (editor as HTMLElement & { __lexicalEditor: LexicalEditor }).__lexicalEditor;
    await act(async () => lexical.update(() => {
      ($getRoot().getFirstChildOrThrow() as ElementNode).clear().append($createTextNode("one\n"));
    }, { discrete: true }));
    expect(field.value).toBe("one\n");
    await act(async () => field.setSelectionRange(1, 1));
    await act(async () => handle.current!.format("codeBlock"));
    expect(field.value).toBe("one\n");
    expect(editor.querySelector("p")?.textContent).toBe("one");
    expect(editor.querySelector("code")?.textContent).toBe("");
  });

  it("writes rich code blocks as literal text rather than displaying inline marks", async () => {
    const handle = createRef<ComposerEditor>();
    const onSend = vi.fn();
    const { editor, send } = await renderFocused(rich({ editorRef: handle, defaultValue: "**bold**", onSend }));
    await act(async () => handle.current!.format("codeBlock"));
    expect(editor.querySelector("code strong")).toBeNull();
    await userEvent.click(send);
    expect(onSend.mock.calls[0]![0]).toBe("```\nbold\n```");
  });

  it("keeps link, mention and picture addresses when a rich line becomes code", async () => {
    const handle = createRef<ComposerEditor>();
    const onSend = vi.fn();
    const value = "[site](https://example.com) @[Ada](ada) ![cat](https://example.com/cat.png)";
    const { editor, send } = await renderFocused(rich({ editorRef: handle, defaultValue: value, onSend }));
    await act(async () => handle.current!.format("codeBlock"));
    expect(editor.querySelector("code")?.textContent).toBe(value);
    await userEvent.click(send);
    expect(onSend.mock.calls[0]![0]).toBe(`\`\`\`\n${value}\n\`\`\``);
  });

  it("keeps selected link text selected when a rich line becomes code", async () => {
    const handle = createRef<ComposerEditor>();
    const { editor } = await renderFocused(rich({ editorRef: handle, defaultValue: "[site](https://example.com)" }));
    const field = editor as HTMLElement & { setSelectionRange: (start: number, end: number) => void };
    await act(async () => field.setSelectionRange(1, 3));
    expect(getSelection()!.toString()).toBe("it");
    await act(async () => handle.current!.format("codeBlock"));
    expect(getSelection()!.toString()).toBe("it");
  });

  it.each([
    ["quote", "before"], ["quote", "after"], ["codeBlock", "before"], ["codeBlock", "after"],
  ] as const)("keeps the rich caret %s %s a picture", async (format, side) => {
    const handle = createRef<ComposerEditor>();
    const value = "![cat](https://example.com/cat.png)";
    const { editor } = await renderFocused(rich({ editorRef: handle, defaultValue: value }));
    const picture = editor.querySelector("[data-ouro-picture]")!;
    const parent = picture.parentNode!;
    const index = [...parent.childNodes].indexOf(picture);
    await act(async () => {
      getSelection()!.setPosition(parent, index + (side === "after" ? 1 : 0));
      document.dispatchEvent(new Event("selectionchange"));
    });
    await act(async () => handle.current!.format(format));
    expect(getSelection()!.isCollapsed).toBe(true);
    if (format === "codeBlock") {
      const field = editor as HTMLElement & { selectionStart: number };
      expect(field.selectionStart).toBe(side === "before" ? 0 : value.length);
    } else {
      const newPicture = editor.querySelector("[data-ouro-picture]")!;
      const selection = getSelection()!;
      expect(selection.anchorNode).toBe(newPicture.parentNode);
      expect(selection.anchorOffset).toBe([...newPicture.parentNode!.childNodes].indexOf(newPicture) + (side === "after" ? 1 : 0));
    }
  });

  it.each(["quote", "codeBlock"] as const)("keeps a rich selection around a picture when its line becomes %s", async (format) => {
    const handle = createRef<ComposerEditor>();
    const value = "![cat](https://example.com/cat.png)";
    const { editor } = await renderFocused(rich({ editorRef: handle, defaultValue: value }));
    const picture = editor.querySelector("[data-ouro-picture]")!;
    const parent = picture.parentNode!;
    const index = [...parent.childNodes].indexOf(picture);
    await act(async () => {
      getSelection()!.setBaseAndExtent(parent, index, parent, index + 1);
      document.dispatchEvent(new Event("selectionchange"));
    });
    await act(async () => handle.current!.format(format));
    if (format === "codeBlock") {
      expect(getSelection()!.toString()).toBe(value);
    } else {
      const newPicture = editor.querySelector("[data-ouro-picture]")!;
      const newParent = newPicture.parentNode!;
      const newIndex = [...newParent.childNodes].indexOf(newPicture);
      expect([getSelection()!.anchorNode, getSelection()!.anchorOffset, getSelection()!.focusNode, getSelection()!.focusOffset])
        .toEqual([newParent, newIndex, newParent, newIndex + 1]);
    }
  });

  it.each([0, 1, 2])("keeps the rich caret at picture boundary %s among adjacent pictures", async (boundary) => {
    const handle = createRef<ComposerEditor>();
    const { editor } = await renderFocused(rich({ editorRef: handle, defaultValue: "![a](https://example.com/a.png)![b](https://example.com/b.png)" }));
    const pictures = [...editor.querySelectorAll("[data-ouro-picture]")];
    const parent = pictures[0]!.parentNode!;
    const index = [...parent.childNodes].indexOf(pictures[0]!);
    await act(async () => {
      getSelection()!.setPosition(parent, index + boundary);
      document.dispatchEvent(new Event("selectionchange"));
    });
    await act(async () => handle.current!.format("quote"));
    const first = editor.querySelector("[data-ouro-picture]")!;
    expect(getSelection()!.isCollapsed).toBe(true);
    expect(getSelection()!.anchorNode).toBe(first.parentNode);
    expect(getSelection()!.anchorOffset).toBe([...first.parentNode!.childNodes].indexOf(first) + boundary);
  });

  it("keeps selected words separate from a neighbouring picture when quoting", async () => {
    const handle = createRef<ComposerEditor>();
    const { editor } = await renderFocused(rich({ editorRef: handle, defaultValue: "hi ![cat](https://example.com/cat.png) end" }));
    const field = editor as HTMLElement & { setSelectionRange: (start: number, end: number) => void };
    await act(async () => field.setSelectionRange(1, 2));
    await act(async () => handle.current!.format("quote"));
    expect(getSelection()!.toString()).toBe("i");
  });

  it("keeps a caret at the start of linked words when the line becomes code", async () => {
    const handle = createRef<ComposerEditor>();
    const { editor } = await renderFocused(rich({ editorRef: handle, defaultValue: "[site](https://example.com)" }));
    const field = editor as HTMLElement & { selectionStart: number; setSelectionRange: (start: number, end: number) => void };
    await act(async () => field.setSelectionRange(0, 0));
    await act(async () => handle.current!.format("codeBlock"));
    expect(field.selectionStart).toBe(1);
  });

  it("keeps an existing code block's language when formatting a mixed selection as code", async () => {
    const handle = createRef<ComposerEditor>();
    const onSend = vi.fn();
    const value = "```js\none\n```\n\ntwo";
    const { editor, send } = await renderFocused(rich({ editorRef: handle, defaultValue: value, onSend }));
    const field = editor as HTMLElement & { setSelectionRange: (start: number, end: number) => void };
    await act(async () => field.setSelectionRange(0, 7));
    await act(async () => handle.current!.format("codeBlock"));
    await userEvent.click(send);
    expect(onSend.mock.calls[0]![0]).toContain("```js\none\n```");
    expect(onSend.mock.calls[0]![0]).toContain("```\n\ntwo\n```");
  });

  it.each(["quote", "codeBlock"] as const)("formats one rich list line as %s without changing its neighbours", async (format) => {
    const handle = createRef<ComposerEditor>();
    const { editor } = await renderFocused(rich({ editorRef: handle, defaultValue: "- one\n- two\n- three" }));
    const field = editor as HTMLElement & { selectionStart: number; setSelectionRange: (start: number, end: number) => void };
    await act(async () => field.setSelectionRange(5, 5));
    await act(async () => handle.current!.format(format));
    expect(editor.querySelector(format === "quote" ? "blockquote" : "code")?.textContent).toBe("two");
    expect([...editor.querySelectorAll("li")].map((node) => node.textContent)).toEqual(["one", "three"]);
    expect(field.selectionStart).toBe(5);
  });

  type Field = HTMLElement & { value: string; selectionStart: number; selectionEnd: number; setSelectionRange: (start: number, end: number) => void };

  const dot = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

  /** Formats the offsets of a rich draft and gives what is then shown, selected and sent. */
  async function formatted(value: string, [start, end]: [number, number], format: "quote" | "codeBlock") {
    const handle = createRef<ComposerEditor>();
    const onSend = vi.fn();
    const { editor, send } = await renderFocused(rich({ editorRef: handle, defaultValue: value, onSend }));
    const field = editor as Field;
    const words = field.value;
    await act(async () => field.setSelectionRange(start, end));
    await act(async () => handle.current!.format(format));
    const shown = [...editor.children].map((node) => `${node.tagName.toLowerCase()}:${(node as HTMLElement).innerText.trim()}`);
    const after = { words: field.value, selection: [field.selectionStart, field.selectionEnd] };
    await userEvent.click(send);
    return { before: words, shown, ...after, sent: onSend.mock.calls[0]![0] as string };
  }

  it("sends code that holds a fence of its own as it was written", async () => {
    const code = "````\na\n```\nb\n```\nc\n````";
    const { sent } = await formatted(`${code}\n\nend`, [16, 16], "quote");
    expect(sent.startsWith(`${code}\n\n`)).toBe(true);
  });

  it("sends code as it was written when its opening line has a backtick after the language", async () => {
    const onSend = vi.fn();
    const { send } = await renderFocused(rich({ defaultValue: "```js title=`x`\na\n- b\n```\nx\n> q", onSend }));
    // A draft nobody has touched is sent as it came, so a letter makes the box write it out itself.
    await userEvent.keyboard("!");
    await userEvent.click(send);
    expect(onSend.mock.calls[0]![0]).toBe("```js title=`x`\na\n- b\n```\n\nx\n\n> q!");
  });

  it.each(["a\n```\nb", "a\n```js\nb\n```\nc\nd", "a\n`````\nb"])("sends the fence lines of %j as code when they become a code block", async (code) => {
    const handle = createRef<ComposerEditor>();
    const onSend = vi.fn();
    const { editor, send } = await renderFocused(rich({ editorRef: handle, defaultValue: "x", onSend }));
    const lexical = (editor as HTMLElement & { __lexicalEditor: LexicalEditor }).__lexicalEditor;
    await act(async () => lexical.update(() => {
      ($getRoot().getFirstChildOrThrow() as ElementNode).clear().append($createTextNode(code)).selectStart();
    }, { discrete: true }));
    await act(async () => (editor as Field).setSelectionRange(0, code.length));
    await act(async () => handle.current!.format("codeBlock"));
    await userEvent.click(send);
    const fence = code.includes("`````") ? "``````" : "````";
    expect(onSend.mock.calls[0]![0]).toBe(`${fence}\n${code}\n${fence}`);
  });

  it.each([
    ["an item with a list under it", "- a\n    - b\n- c", 0, "> a\n\n- b\n- c"],
    ["an item with two lists under each other", "- a\n    - b\n        - c", 0, "> a\n\n- b\n    - c"],
    ["a middle item of the list under another", "- a\n    - b\n    - c\n    - d", 4, "- a\n    - b\n\n> c\n\n- d"],
    ["an item whose sub-list is numbered", "- a\n    1. b", 0, "> a\n\n1. b"],
    ["a numbered item", "1. one\n2. two\n3. three", 5, "1. one\n\n> two\n\n3. three"],
    ["the first of numbers that start at five", "5. one\n6. two\n7. three", 0, "> one\n\n6. two\n7. three"],
    ["a numbered item with numbers under it", "1. a\n    1. inner\n2. three", 0, "> a\n\n1. inner\n2. three"],
    ["an item beside lists it isn't in", "- x\n\n1. a\n\n5. b\n\n* c", 0, "> x\n\n1. a\n\n5. b\n\n* c"],
    ["a line between two lists", "- a\n\nb\n\n1. c", 3, "- a\n\n> b\n\n1. c"],
  ] as const)("quotes %s and leaves no line indented under nothing", async (_, value, caret, expected) => {
    const { before, words, sent, selection } = await formatted(value, [caret, caret], "quote");
    expect(sent).toBe(expected);
    expect(words).toBe(before);
    expect(selection).toEqual([caret, caret]);
  });

  it.each([
    ["before", 0, 5],
    ["after", 5, 0],
  ] as const)("joins a newly quoted line to the quote %s it, as it is sent", async (_, quoted, caret) => {
    const handle = createRef<ComposerEditor>();
    const onSend = vi.fn();
    const { editor, send } = await renderFocused(rich({ editorRef: handle, defaultValue: "one\ntwo", onSend }));
    const field = editor as Field;
    await act(async () => field.setSelectionRange(quoted, quoted));
    await act(async () => handle.current!.format("quote"));
    await act(async () => field.setSelectionRange(caret, caret));
    await act(async () => handle.current!.format("quote"));
    expect(editor.querySelectorAll("blockquote")).toHaveLength(1);
    expect(field.selectionStart).toBe(caret);
    await userEvent.click(send);
    expect(onSend.mock.calls[0]![0]).toBe("> one\n> two");
  });

  it("leaves a code block whole when its last line and the line after become code", async () => {
    const { sent, shown } = await formatted("```js\none\ntwo\n```\nthree", [5, 10], "codeBlock");
    expect(shown).toHaveLength(2);
    expect(sent).toBe("```js\none\ntwo\n```\n\n```\nthree\n```");
  });

  it("puts lines on both sides of a code block in code blocks of their own", async () => {
    const { sent } = await formatted("one\n```js\ntwo\n```\nthree", [0, 13], "codeBlock");
    expect(sent).toBe("```\none\n```\n\n```js\ntwo\n```\n\n```\nthree\n```");
  });

  it.each([
    ["ends at the start of the next line", [0, 4], "> one\n\ntwo\nthree"],
    ["starts at the end of a line", [3, 5], "> one\n> two\n\nthree"],
    ["is only the break between two lines", [3, 4], "> one\n\ntwo\nthree"],
    ["reaches the last line", [4, 13], "one\n\n> two\n> three"],
  ] as const)("quotes only the lines touched by a selection that %s", async (_, range, expected) => {
    const { sent, selection } = await formatted("one\ntwo\nthree", [...range], "quote");
    expect(sent).toBe(expected);
    expect(selection).toEqual(range);
  });

  it.each(["quote", "codeBlock"] as const)("keeps a selection made backwards running backwards through %s", async (format) => {
    const handle = createRef<ComposerEditor>();
    const { editor } = await renderFocused(rich({ editorRef: handle, defaultValue: "one\ntwo" }));
    const texts = [...editor.querySelectorAll("p")].map((line) => document.createTreeWalker(line, NodeFilter.SHOW_TEXT).nextNode()!);
    await act(async () => {
      getSelection()!.setBaseAndExtent(texts[1]!, 2, texts[0]!, 1);
      document.dispatchEvent(new Event("selectionchange"));
    });
    await act(async () => handle.current!.format(format));
    const selection = getSelection()!;
    expect([selection.anchorNode!.textContent, selection.anchorOffset]).toEqual(["two", 2]);
    expect([selection.focusNode!.textContent, selection.focusOffset]).toEqual(["one", 1]);
  });

  it.each([
    ["quote", "a picture", `![a](data:image/png;base64,${dot})`, "[data-ouro-picture]"],
    ["quote", "a mention", "@[Avery Kim](u1)", "[data-ouro-mention]"],
    ["codeBlock", "a picture", `![a](data:image/png;base64,${dot})`, "[data-ouro-picture]"],
    ["codeBlock", "a mention", "@[Avery Kim](u1)", "[data-ouro-mention]"],
  ] as const)("covers the same words, still backwards, after %s goes on and off a selection that ends after %s", async (format, _, written, drawn) => {
    for (const times of [1, 2]) {
      const handle = createRef<ComposerEditor>();
      const { editor } = await renderFocused(rich({ editorRef: handle, defaultValue: `one ${written} two` }));
      const line = editor.querySelector("p")!;
      const beside = [...line.childNodes].findIndex((node) => node instanceof HTMLElement && (node.matches(drawn) || node.querySelector(drawn)));
      expect(beside).toBeGreaterThan(0);
      await act(async () => {
        getSelection()!.setBaseAndExtent(line, beside + 1, document.createTreeWalker(line, NodeFilter.SHOW_TEXT).nextNode()!, 0);
        document.dispatchEvent(new Event("selectionchange"));
      });
      for (let i = 0; i < times; i++) await act(async () => handle.current!.format(format));
      const { anchorNode, anchorOffset, focusNode, focusOffset } = getSelection()!;
      // A range whose end is set before its start closes up there.
      const forwards = document.createRange();
      forwards.setStart(anchorNode!, anchorOffset);
      forwards.setEnd(focusNode!, focusOffset);
      expect(forwards.collapsed).toBe(true);
      await userEvent.keyboard("X");
      await expect.poll(() => editor.firstElementChild!.textContent).toBe("X two");
    }
  });

  it("quotes the first items of a numbered list with the line above, and leaves the rest their numbers", async () => {
    const { sent, selection } = await formatted("x\n1. a\n2. b\n3. c\n4. d", [0, 5], "quote");
    expect(sent).toBe("> x\n> a\n> b\n\n3. c\n4. d");
    expect(selection).toEqual([0, 5]);
  });

  it("leaves a code block below a line that becomes code a block of its own", async () => {
    const { sent } = await formatted("one\n```js\ntwo\n```", [0, 0], "codeBlock");
    expect(sent).toBe("```\none\n```\n\n```js\ntwo\n```");
  });

  it("leaves no link and no bold in a line that becomes code", async () => {
    const handle = createRef<ComposerEditor>();
    const { editor } = await renderFocused(rich({ editorRef: handle, defaultValue: "see [**two** words](https://example.com)" }));
    expect(editor.querySelector("a strong")).not.toBeNull();
    await act(async () => handle.current!.format("codeBlock"));
    expect(editor.querySelector("code")?.textContent).toMatch(/^see \[two words\]\(https:\/\/example\.com\/?\)$/);
    expect(editor.querySelector("code a, code strong")).toBeNull();
  });

  it("keeps a quote apart from a line above it that starts with backticks and is no code block", async () => {
    const onSend = vi.fn();
    const { editor, send } = await renderFocused(rich({ defaultValue: "x\n> q", onSend }));
    const lexical = (editor as HTMLElement & { __lexicalEditor: LexicalEditor }).__lexicalEditor;
    await act(async () => lexical.update(() => {
      ($getRoot().getFirstChildOrThrow() as ElementNode).clear().append($createTextNode("a ``` b").toggleFormat("code"));
    }, { discrete: true }));
    await userEvent.click(send);
    expect(onSend.mock.calls[0]![0]).toMatch(/^````.+````\n\n> q$/);
  });

  it("quotes every line when the whole box is selected", async () => {
    const handle = createRef<ComposerEditor>();
    const onSend = vi.fn();
    const { editor, send } = await renderFocused(rich({ editorRef: handle, defaultValue: "one\n- two\n- three", onSend }));
    await act(async () => {
      getSelection()!.selectAllChildren(editor);
      document.dispatchEvent(new Event("selectionchange"));
    });
    await act(async () => handle.current!.format("quote"));
    expect(editor.children).toHaveLength(1);
    await userEvent.click(send);
    expect(onSend.mock.calls[0]![0]).toBe("> one\n> two\n> three");
  });

  it.each(["quote", "codeBlock"] as const)("undoes %s straight after typing and keeps the typed words", async (format) => {
    const handle = createRef<ComposerEditor>();
    const { editor } = await renderFocused(rich({ editorRef: handle }));
    await userEvent.keyboard("hi");
    await expect.poll(() => (editor as Field).value).toBe("hi");
    await act(async () => handle.current!.format(format));
    // The block is there as the call returns, for an app that sends in the same turn.
    expect(editor.querySelector(format === "quote" ? "blockquote" : "code")?.textContent).toBe("hi");
    await userEvent.keyboard(`{${nativeMod}>}z{/${nativeMod}}`);
    await expect.poll(() => editor.querySelector("blockquote, code")).toBeNull();
    expect((editor as Field).value).toBe("hi");
  });

  it("shows a rich block before the call that asked for it returns", async () => {
    const handle = createRef<ComposerEditor>();
    const { editor } = await renderFocused(rich({ editorRef: handle, defaultValue: "one" }));
    let shown = false;
    await act(async () => {
      handle.current!.format("quote");
      shown = editor.querySelector("blockquote") !== null;
    });
    expect(shown).toBe(true);
  });

  it.each([["quote", "blockquote"], ["codeBlock", "code"]] as const)("puts the last line in a %s when nobody has been in the rich box yet", async (format, tag) => {
    const handle = createRef<ComposerEditor>();
    const { editor } = await render(rich({ editorRef: handle, defaultValue: "one\ntwo" }));
    await act(async () => handle.current!.format(format));
    await expect.poll(() => editor.querySelector(tag)?.textContent).toBe("two");
    expect(editor.querySelector("p")?.textContent).toBe("one");
  });

  it("keeps the marks on words it quotes, and the words selected", async () => {
    const { sent, selection } = await formatted("a **bold** b\nnext", [3, 8], "quote");
    expect(sent).toBe("> a **bold** b\n\nnext");
    expect(selection).toEqual([3, 8]);
  });

  it("keeps a tab in a code line taken out of its block", async () => {
    const { words } = await formatted("```\none\n\ttwo\nthree\n```", [6, 6], "codeBlock");
    expect(words).toBe("one\n\ttwo\nthree");
  });

  it("leaves no empty link where a link's words began with the line break", async () => {
    const handle = createRef<ComposerEditor>();
    const { editor } = await renderFocused(rich({ editorRef: handle, defaultValue: "one" }));
    const lexical = (editor as HTMLElement & { __lexicalEditor: LexicalEditor }).__lexicalEditor;
    await act(async () => lexical.update(() => {
      const link = $createLinkNode("https://example.com");
      ($getRoot().getFirstChildOrThrow() as ElementNode).append(link.append($createLineBreakNode(), $createTextNode("two")));
    }, { discrete: true }));
    await act(async () => (editor as Field).setSelectionRange(5, 5));
    await act(async () => handle.current!.format("quote"));
    expect([...editor.querySelectorAll("a")].map((node) => node.textContent)).toEqual(["two"]);
    expect(editor.querySelector("p")?.textContent).toBe("one");
  });

  it.each(["quote", "codeBlock"] as const)("puts a list item of two lines in a %s whole, and leaves no line of it a new item", async (format) => {
    const { shown, words, selection, before } = await formatted("1. one\n2. two\n  more\n3. three", [9, 9], format);
    expect(shown).toEqual(["ol:one", `${format === "quote" ? "blockquote" : "code"}:two\nmore`, "ol:three"]);
    expect(words).toBe(before);
    expect(selection).toEqual([9, 9]);
  });

  it("keeps the numbers after an empty numbered item that becomes a quote", async () => {
    const handle = createRef<ComposerEditor>();
    const { editor } = await renderFocused(rich({ editorRef: handle, defaultValue: "1. one\n2. x\n3. three" }));
    await act(async () => (editor as Field).setSelectionRange(4, 5));
    await userEvent.keyboard("{Backspace}");
    await expect.poll(() => (editor as Field).value).toBe("one\n\nthree");
    await act(async () => handle.current!.format("quote"));
    expect(editor.querySelector("blockquote")).not.toBeNull();
    expect([...editor.querySelectorAll("li")].map((item) => item.value)).toEqual([1, 3]);
  });

  it("keeps all of a code block's opening line on both parts when a line is taken out of it", async () => {
    const { sent } = await formatted('```js title="x"\none\ntwo\nthree\n```', [5, 5], "codeBlock");
    expect(sent).toBe('```js title="x"\none\n```\n\ntwo\n\n```js title="x"\nthree\n```');
  });

  it.each([["quote", "> bol**x**", 1], ["codeBlock", "```\nbolx\n```", 0]] as const)("puts words inserted straight after %s in the marks the block shows", async (format, expected, marked) => {
    const handle = createRef<ComposerEditor>();
    const onSend = vi.fn();
    const { editor, send } = await renderFocused(rich({ editorRef: handle, defaultValue: "bol", onSend }));
    await act(async () => (editor as Field).setSelectionRange(3, 3));
    await act(async () => handle.current!.format("bold"));
    await act(async () => {
      handle.current!.format(format);
      handle.current!.insert("x");
    });
    await expect.poll(() => (editor as Field).value).toBe("bolx");
    expect(editor.querySelectorAll("strong")).toHaveLength(marked);
    await userEvent.click(send);
    expect(onSend.mock.calls[0]![0]).toBe(expected);
  });

  it.each([
    ["a blob: address", () => URL.createObjectURL(new Blob([Uint8Array.from(atob(dot), (c) => c.charCodeAt(0))], { type: "image/png" }))],
    ["a data: address", () => `data:image/png;base64,${dot}`],
  ])("keeps a picture with %s as a picture below the code its line becomes", async (_, addressOf) => {
    const address = addressOf();
    const { sent, shown } = await formatted(`one ![a](${address}) two\n[see ![b](${address})](https://example.com)`, [0, 13], "codeBlock");
    expect(sent).toBe(`\`\`\`\none  two\n[see ](https://example.com)\n\`\`\`\n\n![a](${address})![b](${address})`);
    expect(shown[0]).toMatch(/^code:/);
  });

  it("puts the pictures of a line that becomes code above the picture on the line after it", async () => {
    const [first, second] = ["a", "b"].map((name) => `![${name}](data:image/png;base64,${dot})`);
    const { sent } = await formatted(`one ${first}\n${second}`, [0, 0], "codeBlock");
    expect(sent).toMatch(/^```\none \n```\n\n!\[a\][^!]+!\[b\][^!]+$/);
  });

  it.each(["quote", "codeBlock"] as const)("formats the first empty rich line as %s", async (format) => {
    const handle = createRef<ComposerEditor>();
    const { editor } = await renderFocused(rich({ editorRef: handle, defaultValue: "\ntwo" }));
    const field = editor as HTMLElement & { selectionStart: number; setSelectionRange: (start: number, end: number) => void };
    await act(async () => field.setSelectionRange(0, 0));
    await act(async () => handle.current!.format(format));
    expect(editor.querySelector(format === "quote" ? "blockquote" : "code")?.textContent).toBe("");
    expect(field.selectionStart).toBe(0);
    expect(editor.querySelector("p")?.textContent).toBe("two");
  });

  it("reports to the newest onValueChange, not the one it first mounted with", async () => {
    const first = vi.fn();
    const second = vi.fn();
    const { editor, rerender } = await render(rich({ defaultValue: "a", onValueChange: first }));
    await rerender(rich({ defaultValue: "a", onValueChange: second }));
    editor.focus();
    await userEvent.keyboard("b");
    await expect.poll(() => second.mock.calls.at(-1)?.[0]).toBe("ab");
    expect(first).not.toHaveBeenCalled();
  });

  it("keeps the loaded value out of the undo history, so undoing never empties the box", async () => {
    const { editor } = await render(rich({ defaultValue: "hello" }));
    editor.focus();
    await userEvent.keyboard(`{${nativeMod}>}z{/${nativeMod}}`);
    await expect.poll(() => editor.textContent).toBe("hello");
  });

  it("draws underline and strikethrough together as one class pair", async () => {
    const handle = createRef<ComposerEditor>();
    const { editor } = await render(rich({ editorRef: handle }));
    editor.focus();
    await act(async () => {
      handle.current!.format("underline");
      handle.current!.format("strike");
      handle.current!.insert("both");
    });
    await expect.poll(() => editor.querySelector("span")?.className).toBe("underline line-through");
  });

  it("puts the caret where a press lands, and at the end for focus by any other way", async () => {
    const { editor } = await render(rich({ defaultValue: "abcd" }));
    await page.elementLocator(editor).click({ position: { x: 1, y: 10 } });
    await userEvent.keyboard("X");
    await expect.poll(() => editor.textContent).toBe("Xabcd");
    editor.blur();
    editor.focus();
    await userEvent.keyboard("Y");
    await expect.poll(() => editor.textContent).toBe("XabcdY");
  });

  it("takes input again when the box stops being disabled, and not while it is read-only", async () => {
    const { editor, rerender } = await render(rich({ disabled: true }));
    await rerender(rich({}));
    editor.focus();
    await userEvent.keyboard("a");
    await expect.poll(() => editor.textContent).toBe("a");
    await rerender(rich({ readOnly: true }));
    editor.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText", data: "z", bubbles: true, cancelable: true }));
    await act(async () => {});
    expect(editor.textContent).toBe("a");
  });

  it("moves focus into the editor, with the caret where it was, when the plain box that had it is replaced", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => root.render(rich({ format: "plain", defaultValue: "ab" })));
    host.querySelector("textarea")!.focus();
    host.querySelector("textarea")!.setSelectionRange(1, 1);
    await act(async () => root.render(rich({ defaultValue: "ab" })));
    await expect.poll(() => document.activeElement?.hasAttribute("data-ouro-composer-editor")).toBe(true);
    await userEvent.keyboard("c");
    await expect.poll(() => host.querySelector("[data-ouro-composer-editor]")!.textContent).toBe("acb");
  });

  it("keeps a blank line the app sets, and leaves focus where it was when the app sets a value", async () => {
    const { editor, rerender } = await render(rich({ value: "", onValueChange: () => {} }));
    const other = document.createElement("button");
    document.body.append(other);
    mounted.push(other);
    other.focus();
    await rerender(rich({ value: "a\n\nb", onValueChange: () => {} }));
    await expect.poll(() => editor.querySelectorAll("p").length).toBe(3);
    expect(document.activeElement).toBe(other);
  });

  it("describes the editor to assistive technology, sizes it in lines, and drops the placeholder once there is text", async () => {
    const { host, editor } = await render(rich({ placeholder: "Write a message", rows: 2, maxRows: 5, "aria-describedby": "hint" } as never));
    expect(editor.getAttribute("aria-placeholder")).toBe("Write a message");
    expect(editor.getAttribute("aria-disabled")).toBeNull();
    expect(editor.getAttribute("aria-readonly")).toBeNull();
    expect(editor.spellcheck).toBe(true);
    const line = Number.parseFloat(getComputedStyle(editor).lineHeight);
    expect(Number.parseFloat(getComputedStyle(editor).minHeight)).toBeCloseTo(2 * line, 1);
    expect(Number.parseFloat(getComputedStyle(editor).maxHeight)).toBeCloseTo(Math.min(5 * line, window.innerHeight * 0.4), 1);
    expect(host.querySelector("[data-ouro-composer-placeholder]")?.getAttribute("aria-hidden")).toBe("true");
    expect(getComputedStyle(editor.parentElement!).position).toBe("relative");
    editor.focus();
    await userEvent.keyboard("a");
    await expect.poll(() => host.querySelector("[data-ouro-composer-placeholder]")).toBeNull();
  });

  it("draws the placeholder where the typed text starts, whatever padding the app gives the editor's box", async () => {
    const { host, editor } = await render(<div style={{ width: 320 }}>{rich({ placeholder: "Write a message", className: "ps-3 pe-2" } as never)}</div>);
    await expect.poll(() => host.querySelector("[data-ouro-composer-placeholder]")).not.toBeNull();
    const placeholder = host.querySelector("[data-ouro-composer-placeholder]")!.getBoundingClientRect();
    expect(placeholder.left).toBe(editor.getBoundingClientRect().left);
    expect(placeholder.top).toBe(editor.getBoundingClientRect().top);
  });

  it("keeps lines apart in the Markdown it reports, and puts the caret after a value the app sets while it has focus", async () => {
    const seen: string[] = [];
    const { editor, rerender } = await render(rich({ value: "a\nb", onValueChange: (value) => void seen.push(value) }));
    expect(editor.querySelectorAll("p")).toHaveLength(2);
    editor.focus();
    await rerender(rich({ value: "c\nd", onValueChange: (value) => void seen.push(value) }));
    await expect.poll(() => editor.textContent).toBe("cd");
    await userEvent.keyboard("!");
    await expect.poll(() => seen.at(-1)).toBe("c\nd!");
    expect(seen).not.toContain("c\nd");
  });

  it("disables the editor, and leaves it to the send button's state", async () => {
    const { editor, send } = await render(rich({ disabled: true, defaultValue: "hi" }));
    expect(editor.isContentEditable).toBe(false);
    expect(editor.getAttribute("aria-disabled")).toBe("true");
    expect(send.disabled).toBe(true);
  });

  it("applies the app's key handler first, and a key it handles never reaches the editor", async () => {
    const { editor } = await render(rich({ defaultValue: "a", onKeyDown: (event) => event.key === "x" && event.preventDefault() }));
    editor.focus();
    await userEvent.keyboard("xy");
    await expect.poll(() => editor.textContent).toBe("ay");
  });

  it("measures the height it comes to rest at when it expands and collapses, where its lines are not the page's", async () => {
    // Lines of their own height around the box, whatever the app's and the device's are.
    const { host } = await render(<div style={{ lineHeight: "37px" }}>{rich({ defaultExpanded: false, defaultValue: "a" } as never)}</div>);
    const frame = host.querySelector<HTMLElement>("[data-ouro-composer-frame]")!;
    const moves: ComposerMove[] = [];
    host.addEventListener("ouro-composer-move", (event) => moves.push((event as CustomEvent<ComposerMove>).detail));
    for (const turn of [1, 2]) {
      await userEvent.click(host.querySelector<HTMLElement>('[data-ouro-part="expand"]')!);
      await expect.poll(() => moves.length).toBe(turn);
      await act(async () => moves.at(-1)!.playing);
      expect(moves.at(-1)!.to).toBe(frame.offsetHeight);
    }
    expect(moves[1]!.from).toBe(moves[0]!.to);
    expect(moves[1]!.to).toBe(moves[0]!.from);
  });

  it("lets an expanded box take the full width, and sends it with Ctrl+Enter while Enter starts a line", async () => {
    const onSend = vi.fn();
    const { editor } = await render(rich({ expanded: true, onExpandedChange: () => {}, onSend, defaultValue: "long" }));
    expect(editor.getBoundingClientRect().width).toBeGreaterThan(editor.closest("[data-ouro-composer-frame]")!.getBoundingClientRect().width * 0.9);
    editor.focus();
    await userEvent.keyboard("{Enter}");
    expect(onSend).not.toHaveBeenCalled();
    await userEvent.keyboard("{Control>}{Enter}{/Control}");
    await expect.poll(() => onSend.mock.calls.length).toBe(1);
  });

  it("names the fix for a format that is not one, and renders the plain box", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const host = document.createElement("div");
    document.body.append(host);
    mounted.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => root.render(<Composer label="Message Mia" format={"markdown" as never} onSend={() => {}} />));
    expect(host.querySelector("textarea")).not.toBeNull();
    expect(warn.mock.calls.some(([m]) => String(m).includes('format="markdown" is not a format'))).toBe(true);
  });

  it("does not take focus when format returns to rich after the person has moved on", async () => {
    function Switch() {
      const [format, setFormat] = useState<"plain" | "rich">("rich");
      return (
        <>
          <button onClick={() => setFormat(format === "rich" ? "plain" : "rich")}>toggle</button>
          <Composer label="Message Mia" format={format} onSend={() => {}} />
        </>
      );
    }
    const { host } = await render(<Switch />);
    expect(document.activeElement?.tagName).toBe("BODY");
    await page.getByRole("button", { name: "toggle" }).click();
    await expect.poll(() => host.querySelector("textarea")).not.toBeNull();
    await page.getByRole("button", { name: "toggle" }).click();
    await expect.poll(() => host.querySelector("[data-ouro-composer-editor][data-lexical-editor]")).not.toBeNull();
    expect(document.activeElement).not.toBe(host.querySelector("[data-ouro-composer-editor]"));
  });

  it("goes back to the plain textarea when format returns to plain", async () => {
    function Switch() {
      const [format, setFormat] = useState<"plain" | "rich">("rich");
      return (
        <>
          <button onClick={() => setFormat("plain")}>plain</button>
          <Composer label="Message Mia" format={format} defaultValue="hi" onSend={() => {}} />
        </>
      );
    }
    const { host } = await render(<Switch />);
    await page.getByRole("button", { name: "plain" }).click();
    await expect.poll(() => host.querySelector("textarea")?.value).toBe("hi");
  });
});

describe("Composer rich mode focused together", () => {
  it("puts the caret at the end of the text in the microtask after focus, before the next one", async () => {
    const view = await render(<Composer label="Draft" format="rich" defaultValue="hello" onSend={() => {}} />);
    view.editor.focus();
    await Promise.resolve();
    const selection = getSelection()!;
    expect(selection.anchorNode?.textContent).toBe("hello");
    expect(selection.anchorOffset).toBe(5);
  });

  it("settles with one of two composers focused in the same tick, without focus passing between them on later frames", async () => {
    const first = await render(<Composer label="First" format="rich" onSend={() => {}} />);
    const second = await render(<Composer label="Second" format="rich" onSend={() => {}} />);
    const events: string[] = [];
    for (const editor of [first.editor, second.editor]) editor.addEventListener("focus", () => events.push("focus"));
    await act(async () => {
      first.editor.focus();
      second.editor.focus();
    });
    const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));
    await frame();
    const settled = events.length;
    for (let at = 0; at < 6; at++) await frame();
    expect(events).toHaveLength(settled);
    expect(document.activeElement).toBe(second.editor);
  });
});

describe("Composer rich mode with offsets in Markdown", () => {
  // The box has the focus, as it does for a person who has a selection in it.
  const field = (editor: HTMLElement) => (editor.focus(), editor) as HTMLElement & { value: string; selectionStart: number; selectionEnd: number; setSelectionRange: (start: number, end: number) => void; setRangeText: (text: string, start: number, end: number) => void };

  it("answers value and selection over the text without its marks by default, and over the Markdown with offsets=\"markdown\"", async () => {
    const plain = await renderFocused(rich({ defaultValue: "a **b** c" }));
    expect(field(plain.editor).value).toBe("a b c");
    await act(async () => field(plain.editor).setSelectionRange(2, 3));
    expect([field(plain.editor).selectionStart, field(plain.editor).selectionEnd]).toEqual([2, 3]);
    const { editor } = await renderFocused(rich({ defaultValue: "a **b** c", offsets: "markdown" }));
    expect(field(editor).value).toBe("a **b** c");
    await act(async () => field(editor).setSelectionRange(4, 5));
    // The Markdown offset 4 is inside the bold, which is the text offset 2 before it as well; the same two characters are selected.
    expect([field(editor).selectionStart, field(editor).selectionEnd]).toEqual([2, 5]);
    await act(async () => field(editor).setRangeText("X", 4, 5));
    await expect.poll(() => field(editor).value).toBe("a **X** c");
    await act(async () => field(editor).setSelectionRange(0, 9));
    expect([field(editor).selectionStart, field(editor).selectionEnd]).toEqual([0, 9]);
  });

  it("reads a caret in the Markdown after the person moves it, one block to a line and a blank line between blocks", async () => {
    const { editor } = await renderFocused(rich({ defaultValue: "- one\n- two\n\nend", offsets: "markdown" }));
    expect(field(editor).value).toBe("- one\n- two\n\nend");
    await act(async () => field(editor).setSelectionRange(8, 8));
    expect([field(editor).selectionStart, field(editor).selectionEnd]).toEqual([8, 8]);
    editor.focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect.poll(() => field(editor).selectionStart).toBe(9);
    await act(async () => field(editor).setSelectionRange(15, 15));
    expect(field(editor).selectionStart).toBe(15);
    await userEvent.keyboard("!");
    await expect.poll(() => field(editor).value).toBe("- one\n- two\n\nen!d");
  });

  it("puts the caret at the end of the Markdown when the box holds no selection yet, and keeps an empty line's place", async () => {
    const { editor } = await renderFocused(rich({ defaultValue: "- a\n\n\nb", offsets: "markdown" }));
    expect(field(editor).selectionStart).toBe(field(editor).value.length);
    await act(async () => field(editor).setSelectionRange(5, 5));
    expect(field(editor).selectionStart).toBe(5);
  });

  it("replaces a range of the Markdown with Markdown, reports it, and leaves the caret after it", async () => {
    const seen: string[] = [];
    const { editor } = await renderFocused(rich({ defaultValue: "a **b** c", offsets: "markdown", onValueChange: (value) => void seen.push(value) }));
    await act(async () => field(editor).setRangeText("X", 4, 5));
    await expect.poll(() => field(editor).value).toBe("a **X** c");
    expect(seen.at(-1)).toBe("a **X** c");
    expect([field(editor).selectionStart, field(editor).selectionEnd]).toEqual([5, 5]);
    await act(async () => field(editor).setRangeText("_new_ ", 0, 0));
    await expect.poll(() => field(editor).value).toBe("_new_ a **X** c");
    expect(editor.querySelector("em")?.textContent).toBe("new");
    expect(field(editor).selectionStart).toBe(6);
  });

  it("clamps a range past the end, as a textarea does", async () => {
    const { editor } = await render(rich({ defaultValue: "ab", offsets: "markdown" }));
    await act(async () => field(editor).setRangeText("!", 9, 12));
    await expect.poll(() => field(editor).value).toBe("ab!");
    await act(async () => field(editor).setSelectionRange(0, 99));
    expect([field(editor).selectionStart, field(editor).selectionEnd]).toEqual([0, 3]);
  });

  it("names the fix for an offsets value that is not one, and answers over the text", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { editor } = await render(rich({ defaultValue: "**b**", offsets: "bytes" as "text" }));
    expect(field(editor).value).toBe("b");
    expect(warn.mock.calls.some(([m]) => String(m).includes('offsets="bytes" is not an offset; use "text" or "markdown"'))).toBe(true);
  });

  it("takes no change from setRangeText in a read-only box", async () => {
    const { editor } = await render(rich({ defaultValue: "a **b**", offsets: "markdown", readOnly: true }));
    await act(async () => field(editor).setRangeText("X", 0, 1));
    expect(field(editor).value).toBe("a **b**");
  });

  it("has the caret in place as soon as setRangeText returns, and keeps the blank lines it was given", async () => {
    const { editor } = await render(rich({ defaultValue: "ab", offsets: "markdown" }));
    let at = -1;
    await act(async () => {
      field(editor).setRangeText("X", 0, 0);
      at = field(editor).selectionStart;
    });
    expect(at).toBe(1);
    await act(async () => field(editor).setRangeText("x\n\n\ny", 0, 0));
    await expect.poll(() => field(editor).value).toBe("x\n\n\nyXab");
  });

  it("reads a caret in an empty line after a list, which is no text of its own", async () => {
    const { editor } = await render(rich({ defaultValue: "- a", offsets: "markdown", sendOn: "mod-enter" }));
    await act(async () => field(editor).setSelectionRange(3, 3));
    await userEvent.keyboard("{Enter}{Enter}");
    expect(field(editor).value).toBe("- a\n");
    expect(field(editor).selectionStart).toBe(4);
  });

  it("changes between the two as the prop does, with no remount", async () => {
    const { editor, rerender } = await render(rich({ defaultValue: "**b**" }));
    expect(field(editor).value).toBe("b");
    await rerender(rich({ defaultValue: "**b**", offsets: "markdown" }));
    expect(field(editor).value).toBe("**b**");
    await rerender(rich({ defaultValue: "**b**", offsets: "text" }));
    expect(field(editor).value).toBe("b");
  });
});

describe("Composer rich mode with a catalogue", () => {
  const image = (name: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><title>${name}</title></svg>`)}`;
  const party: EmojiItem = { id: "party", name: "Party popper", shortcodes: ["party", "tada"], text: "🎉", src: image("party") };
  const wave: EmojiItem = {
    id: "wave",
    name: "Waving hand",
    shortcodes: ["wave"],
    text: "👋",
    src: image("wave"),
    skinTones: [1, 2, 3, 4, 5].map((tone) => ({ id: `wave-tone${tone}`, src: image(`wave tone${tone}`), text: `👋${String.fromCodePoint(0x1f3fa + tone)}` })),
  };
  const catalogue: EmojiCatalogue = { categories: [{ id: "people", label: "People", items: [party, wave] }] };
  const field = (editor: HTMLElement) => (editor.focus(), editor) as HTMLElement & { value: string };
  // Lexical adds empty-alt images of its own beside an inline decorator in WebKit.
  const pictures = (editor: HTMLElement) => [...editor.querySelectorAll("img:not([alt=\"\"])")];
  const withCatalogue = (props: Partial<React.ComponentProps<typeof Composer>> = {}) => rich({ catalogue, offsets: "markdown", ...props });

  it("draws a token the catalogue lists as its picture, named by the emoji's name, with the token as the Markdown", async () => {
    const { editor } = await render(withCatalogue({ defaultValue: "hi :party: and :tada: :wave:" }));
    const drawn = pictures(editor);
    expect(drawn.map((img) => img.getAttribute("alt"))).toEqual(["Party popper", "Party popper", "Waving hand"]);
    expect(drawn[0]!.getAttribute("src")).toBe(party.src);
    expect(field(editor).value).toBe("hi :party: and :tada: :wave:");
  });

  it("draws a skin tone's own picture, and keeps text a token that names nothing", async () => {
    const { editor } = await render(withCatalogue({ defaultValue: ":wave-tone3: :nope: :party" }));
    expect(pictures(editor).map((img) => img.getAttribute("src"))).toEqual([image("wave tone3")]);
    expect(field(editor).value).toBe(":wave-tone3: :nope: :party");
  });

  it("keeps a link followed by a colon a link: a token never spans its address", async () => {
    const { editor } = await render(withCatalogue({ defaultValue: "[docs](https://example.com/docs): read it :party:" }));
    expect(editor.querySelector("a")?.getAttribute("href")).toBe("https://example.com/docs");
    expect(pictures(editor).map((img) => img.getAttribute("alt"))).toEqual(["Party popper"]);
    expect(field(editor).value).toBe("[docs](https://example.com/docs): read it :party:");
  });

  it("draws nothing without a catalogue, and tokens stay text", async () => {
    const { editor } = await render(rich({ defaultValue: "hi :party:" }));
    expect(pictures(editor)).toEqual([]);
    expect(editor.textContent).toBe("hi :party:");
  });

  it("turns a token the person types into its picture, and reports the token", async () => {
    const seen: string[] = [];
    const { editor } = await render(withCatalogue({ onValueChange: (value) => void seen.push(value) }));
    editor.focus();
    await userEvent.keyboard("go :party:");
    await expect.poll(() => pictures(editor).length).toBe(1);
    expect(seen.at(-1)).toBe("go :party:");
    await userEvent.keyboard("{Backspace}");
    await expect.poll(() => seen.at(-1)).toBe("go ");
    expect(pictures(editor)).toEqual([]);
  });

  it("turns a token typed after one the catalogue does not list into its picture", async () => {
    const { editor } = await render(withCatalogue());
    editor.focus();
    await userEvent.keyboard("hi :nope: :party:");
    await expect.poll(() => pictures(editor).length).toBe(1);
    expect(field(editor).value).toBe("hi :nope: :party:");
  });

  it("keeps a half-formed token as text, and draws it once its colon closes it", async () => {
    const { editor } = await render(withCatalogue());
    editor.focus();
    await userEvent.keyboard("party: :party");
    expect(pictures(editor)).toEqual([]);
    await userEvent.keyboard(":");
    await expect.poll(() => pictures(editor).length).toBe(1);
    expect(field(editor).value).toBe("party: :party:");
  });

  it("leaves a typed token the catalogue does not list as text", async () => {
    const onValueChange = vi.fn();
    const { editor } = await render(withCatalogue({ onValueChange }));
    editor.focus();
    await userEvent.keyboard(":nope:");
    expect(pictures(editor)).toEqual([]);
    expect(field(editor).value).toBe(":nope:");
    await expect.poll(() => onValueChange.mock.calls.slice(-2)).toEqual([[":nope"], [":nope:"]]);
  });

  it("leaves a non-string composition payload to Lexical's own handling", async () => {
    const { editor } = await render(withCatalogue());
    editor.focus();
    const selection = getSelection()!;
    const text = editor.querySelector("p")!;
    selection.collapse(text, 0);
    // A yanked selection hands the control the native event, not a string: Lexical's own
    // insertFromYank/insertFromDrop/insertFromComposition/insertReplacementText paths all pass
    // the raw InputEvent through, under the hood, same as this does.
    await act(async () => void editor.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertFromYank", data: "ok", bubbles: true, cancelable: true })));
    await expect.poll(() => field(editor).value).toBe("ok");
  });

  it("lets Lexical insert plain multi-character text with no emoji under the active format", async () => {
    const handle = createRef<ComposerEditor>();
    const { editor } = await render(withCatalogue({ editorRef: handle }));
    editor.focus();
    await act(async () => handle.current!.format("bold"));
    await act(async () => void editor.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText", data: "hi", bubbles: true, cancelable: true })));
    await expect.poll(() => editor.querySelector("strong")?.textContent).toBe("hi");
  });

  it("puts an emoji the system inserts in as its token, drawn as the picture", async () => {
    const seen: string[] = [];
    const { editor } = await render(withCatalogue({ onValueChange: (value) => void seen.push(value) }));
    editor.focus();
    await act(async () => void editor.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText", data: "a🎉b", bubbles: true, cancelable: true })));
    await expect.poll(() => pictures(editor).length).toBe(1);
    expect(seen.at(-1)).toBe("a:party:b");
  });

  it("puts emoji in pasted text, and in the editorRef's insert, in as pictures", async () => {
    const handle = createRef<ComposerEditor>();
    const { editor } = await render(withCatalogue({ editorRef: handle }));
    editor.focus();
    const data = new DataTransfer();
    data.setData("text/plain", "🎉 :wave:");
    await act(async () => void editor.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data })));
    await expect.poll(() => pictures(editor).length).toBe(2);
    await act(async () => handle.current!.insert(" :tada:"));
    await expect.poll(() => pictures(editor).length).toBe(3);
    expect(field(editor).value).toBe(":party: :wave: :tada:");
  });

  it("copies a picture and pastes it back as the same picture, through Lexical's own clipboard format", async () => {
    const { editor } = await render(withCatalogue({ defaultValue: ":party:" }));
    editor.focus();
    (editor as HTMLElement & { setSelectionRange: (s: number, e: number) => void }).setSelectionRange(0, 7);
    const data = new DataTransfer();
    await act(async () => void editor.dispatchEvent(new ClipboardEvent("copy", { bubbles: true, cancelable: true, clipboardData: data })));
    expect(data.getData("application/x-lexical-editor")).toContain(":party:");
    (editor as HTMLElement & { setSelectionRange: (s: number, e: number) => void }).setSelectionRange(7, 7);
    await act(async () => void editor.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data })));
    await expect.poll(() => pictures(editor).length).toBe(2);
    expect(field(editor).value).toBe(":party::party:");
  });

  it("loads a saved state back with its pictures, by the type each node saves", async () => {
    const { editor } = await render(withCatalogue({ defaultValue: "a :party: b" }));
    const lexical = (editor as unknown as { __lexicalEditor: { getEditorState(): { toJSON(): unknown }; parseEditorState(json: unknown): unknown; setEditorState(state: unknown): void } }).__lexicalEditor;
    const json = lexical.getEditorState().toJSON();
    expect(JSON.stringify(json)).toContain('"type":"ouro-emoji"');
    await act(async () => lexical.setEditorState(lexical.parseEditorState(json)));
    await expect.poll(() => pictures(editor).length).toBe(1);
    expect(field(editor).value).toBe("a :party: b");
  });

  it("keeps a plain selection's text offsets over a token, as the token's own text", async () => {
    const { editor } = await renderFocused(rich({ catalogue, defaultValue: "a :party: b" }));
    expect(field(editor).value).toBe("a :party: b");
    (editor as HTMLElement & { setSelectionRange: (s: number, e: number) => void }).setSelectionRange(0, 9);
    await expect.poll(() => (editor as HTMLElement & { selectionEnd: number }).selectionEnd).toBe(9);
  });
  it("draws each picture inline, undraggable, and keeps its tokens", async () => {
    const { editor } = await render(withCatalogue({ defaultValue: "a :party: b :wave: c" }));
    const [first, second] = pictures(editor) as HTMLImageElement[];
    expect(first!.draggable).toBe(false);
    expect(first!.className).toContain("inline-block");
    expect(second!.getAttribute("alt")).toBe("Waving hand");
    expect(field(editor).value).toBe("a :party: b :wave: c");
  });

  it("reads tokens among other colons and text, each one alone", async () => {
    const { editor } = await render(withCatalogue({ defaultValue: "at 10:30:45 :party::wave: x:y :nope here: :wave:" }));
    expect(pictures(editor).map((img) => img.getAttribute("alt"))).toEqual(["Party popper", "Waving hand", "Waving hand"]);
    expect(field(editor).value).toBe("at 10:30:45 :party::wave: x:y :nope here: :wave:");
  });

  it.each([
    [0, 0, "X:party: b"],
    [7, 7, ":party:X b"],
    [3, 0, "X:party: b"],
    [8, 8, ":party: Xb"],
  ])("puts the caret at %i before, after or over a picture by its token's Markdown offsets", async (at, expected, written) => {
    const { editor } = await renderFocused(withCatalogue({ defaultValue: ":party: b" }));
    const box = field(editor) as unknown as HTMLElement & { value: string; setSelectionRange: (s: number, e: number) => void; selectionStart: number; setRangeText: (t: string, s: number, e: number) => void };
    box.setSelectionRange(at, at);
    await expect.poll(() => box.selectionStart).toBe(expected);
    await act(async () => box.setRangeText("X", expected, expected));
    await expect.poll(() => box.value).toBe(written);
  });

  it("takes a catalogue that arrives after the first render", async () => {
    const view = await render(rich({ offsets: "markdown" }));
    await view.rerender(withCatalogue());
    const editor = view.editor;
    editor.focus();
    await act(async () => void editor.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText", data: "🎉", bubbles: true, cancelable: true })));
    await expect.poll(() => pictures(editor).length).toBe(1);
  });

  it("leaves typed text with no emoji, and a typed emoji with no catalogue, as text", async () => {
    const { editor } = await render(withCatalogue());
    editor.focus();
    await userEvent.keyboard("ab");
    expect(pictures(editor)).toEqual([]);
    expect(field(editor).value).toBe("ab");
    const bare = await render(rich());
    bare.editor.focus();
    await act(async () => void bare.editor.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText", data: "🎉", bubbles: true, cancelable: true })));
    await expect.poll(() => field(bare.editor).value).toBe("🎉");
  });

  it("inserts plain text as text when there is no catalogue, by paste and by the editorRef", async () => {
    const handle = createRef<ComposerEditor>();
    const { editor } = await render(rich({ editorRef: handle }));
    editor.focus();
    const data = new DataTransfer();
    data.setData("text/plain", "one :party:");
    await act(async () => void editor.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data })));
    await act(async () => handle.current!.insert(" two"));
    expect(field(editor).value).toBe("one :party: two");
  });
  it("marks a run that holds an emoji's picture, over the picture", async () => {
    const { host, editor } = await render(withCatalogue({ defaultValue: "go :party: now", highlights: [{ start: 3, end: 10, label: "a" }] }));
    await expect.poll(() => host.querySelectorAll("[data-ouro-highlight]").length).toBe(1);
    const picture = pictures(editor)[0]!.getBoundingClientRect();
    const box = host.querySelector("[data-ouro-highlight]")!.getBoundingClientRect();
    expect(Math.abs(box.left - picture.left)).toBeLessThan(3);
    expect(Math.abs(box.right - picture.right)).toBeLessThan(3);
  });
});

describe("Composer rich mode mentions", () => {
  const id = "8:orgid:00000000-0000-4000-8000-0000000000a1";
  const value = (editor: HTMLElement) => (editor as unknown as { value: string }).value;

  it("draws a mention written as @[Name](id) as the person's name, never a link, and writes it back as it came", async () => {
    const written = `@[Avery Kim](${id}), the plan for **Thursday** is ready`;
    const onValueChange = vi.fn();
    const { editor } = await render(rich({ defaultValue: written, offsets: "markdown", onValueChange }));
    const person = editor.querySelector<HTMLElement>("[data-ouro-mention]");
    expect(person?.textContent).toBe("Avery Kim");
    expect(person?.getAttribute("data-ouro-mention")).toBe("");
    expect(person?.isContentEditable).toBe(false);
    // Drawn as a sent message draws a mention, in its line's paragraph with the words around it.
    expect(getComputedStyle(person!).fontWeight).toBe("600");
    expect(person?.parentElement?.tagName).toBe("P");
    expect(editor.querySelector("a")).toBeNull();
    expect(value(editor)).toBe(written);
    editor.focus();
    await userEvent.keyboard("{Control>}{End}{/Control}!");
    await expect.poll(() => onValueChange.mock.lastCall?.[0]).toBe(`${written}!`);
  });

  it("stays the same person through the editor's own copies: its state saved and read back, and the node written to and redrawn", async () => {
    const written = `@[Avery Kim](${id}) hi`;
    const { editor } = await render(rich({ defaultValue: written, offsets: "markdown" }));
    type State = { toJSON(): unknown };
    const lexical = (editor as unknown as { __lexicalEditor: { getEditorState(): State; parseEditorState(json: unknown): State; setEditorState(state: State): void; update(fn: () => void, options: { discrete: boolean }): void } }).__lexicalEditor;
    await act(async () => lexical.setEditorState(lexical.parseEditorState(JSON.stringify(lexical.getEditorState().toJSON()))));
    expect(editor.querySelector("[data-ouro-mention]")?.textContent).toBe("Avery Kim");
    expect(value(editor)).toBe(written);
    await act(async () => lexical.update(() => { for (const node of ($getRoot().getFirstChildOrThrow() as ElementNode).getChildren()) if (node.getType() === "ouro-mention") node.markDirty(); }, { discrete: true }));
    expect(editor.querySelector("[data-ouro-mention]")?.textContent).toBe("Avery Kim");
    expect(value(editor)).toBe(written);
  });

  it("reads as @Name in the box's words where offsets are the words'", async () => {
    const { editor } = await render(rich({ defaultValue: `@[Avery Kim](${id}) hi` }));
    expect(value(editor)).toBe("@Avery Kim hi");
  });

  it("keeps an @ before a link to a web address an @ and a link", async () => {
    for (const address of ["https://example.com/docs", "http://example.com/docs", "mailto:docs@example.com"]) {
      const { editor } = await render(rich({ defaultValue: `@[the docs](${address})`, offsets: "markdown" }));
      expect(editor.querySelector("[data-ouro-mention]")).toBeNull();
      expect(editor.querySelector("a")?.getAttribute("href")).toBe(address);
      expect(value(editor)).toBe(`@[the docs](${address})`);
    }
  });
});

describe("Composer rich mode highlights", () => {
  const layer = (host: HTMLElement) => host.querySelector("[data-ouro-composer-marks]");
  const boxes = (host: HTMLElement) => [...(layer(host)?.children ?? [])] as HTMLElement[];
  const marked = [{ start: 8, end: 12, label: "Suggested" }];

  it("draws a box over the run the Markdown offsets name, on the formatted text and not on its marks", async () => {
    const { host, editor } = await render(rich({ defaultValue: "Hello **bold** world", highlights: marked }));
    await expect.poll(() => boxes(host).length).toBe(1);
    const bold = editor.querySelector("strong")!.getBoundingClientRect();
    const box = boxes(host)[0]!.getBoundingClientRect();
    expect(Math.abs(box.left - bold.left)).toBeLessThan(1.5);
    expect(Math.abs(box.width - bold.width)).toBeLessThan(1.5);
    expect(Math.abs(box.top - bold.top)).toBeLessThan(2);
    expect(layer(host)!.getAttribute("aria-hidden")).toBe("true");
    expect(getComputedStyle(layer(host)!).pointerEvents).toBe("none");
  });

  it("marks only the words a run covers, never a blank line or a list's empty space beside them", async () => {
    const text = "Hi **all**:\n\n- one\n- two\n\nDone.";
    const { host, editor } = await render(rich({ defaultValue: text, highlights: [{ start: 0, end: text.length, label: "Suggested" }] }));
    await expect.poll(() => boxes(host).length).toBeGreaterThan(0);
    const words: DOMRect[] = [];
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const range = document.createRange();
      range.selectNodeContents(node);
      words.push(...[...range.getClientRects()].filter((rect) => rect.width > 0));
    }
    const onWords = (box: DOMRect) => words.some((w) => w.top < box.bottom && box.top < w.bottom && w.left <= box.left + 0.5 && box.right <= w.right + 0.5);
    expect(boxes(host).map((box) => box.getBoundingClientRect()).filter((box) => !onWords(box))).toEqual([]);
    // And to the end of the last line's words.
    const done = words.at(-1)!;
    expect(boxes(host).some((box) => Math.abs(box.getBoundingClientRect().right - done.right) < 1)).toBe(true);
  });

  it("trims both ends of a highlight that crosses formatting partway through its first and last words", async () => {
    const { host, editor } = await render(rich({ defaultValue: "Hello **bold** world", highlights: [{ start: 2, end: 17, label: "Suggested" }] }));
    await expect.poll(() => boxes(host).length).toBe(3);
    const walker = document.createTreeWalker(editor, NodeFilter.SHOW_TEXT);
    const first = walker.nextNode()!;
    walker.nextNode();
    const last = walker.nextNode()!;
    const range = document.createRange();
    range.setStart(first, 2);
    range.setEnd(last, 3);
    const expected = [...range.getClientRects()].filter((rect) => rect.width > 0);
    const drawn = boxes(host).map((box) => box.getBoundingClientRect());
    expect(Math.abs(drawn[0]!.left - expected[0]!.left)).toBeLessThan(1);
    expect(Math.abs(drawn.at(-1)!.right - expected.at(-1)!.right)).toBeLessThan(1);
  });

  it("describes the marks to a screen reader, with their label and the words, beside the description the app gave", async () => {
    const { host, editor } = await render(rich({ defaultValue: "Hello **bold** world", highlights: marked, description: "Be kind" }));
    await expect.poll(() => boxes(host).length).toBe(1);
    const ids = editor.getAttribute("aria-describedby")!.split(" ");
    expect(ids).toHaveLength(2);
    expect(document.getElementById(ids[1]!)!.textContent).toBe("Suggested: “bold”.");
    expect(document.getElementById(ids[1]!)!.hidden).toBe(true);
    expect(document.getElementById(ids[0]!)!.textContent).toBe("Be kind");
  });

  it("draws a tone's own line, and an unknown tone as primary", async () => {
    const { host } = await render(rich({ defaultValue: "one two three", highlights: [{ start: 0, end: 3, label: "a", tone: "destructive" }, { start: 4, end: 7, label: "b", tone: "warning" }, { start: 8, end: 13, label: "c", tone: "nope" as "primary" }] }));
    await expect.poll(() => boxes(host).length).toBe(3);
    expect(boxes(host).map((box) => box.dataset.ouroHighlight)).toEqual(["destructive", "warning", "primary"]);
    expect(getComputedStyle(boxes(host)[0]!).borderBottomStyle).toBe("dashed");
    expect(getComputedStyle(boxes(host)[2]!).borderBottomStyle).toBe("dotted");
  });

  it("draws nothing, and describes nothing, with no marks or marks that cover nothing", async () => {
    const { host, editor, rerender } = await render(rich({ defaultValue: "Hello" }));
    expect(layer(host)).toBeNull();
    expect(editor.getAttribute("aria-describedby")).toBeNull();
    await rerender(rich({ defaultValue: "Hello", highlights: [{ start: 3, end: 3, label: "x" }, { start: 40, end: 50, label: "y" }] }));
    expect(layer(host)).toBeNull();
    expect(editor.getAttribute("aria-describedby")).toBeNull();
  });

  it("follows the marks the app gives, and takes them away", async () => {
    const { host, rerender } = await render(rich({ defaultValue: "Hello world", highlights: [{ start: 0, end: 5, label: "a" }] }));
    await expect.poll(() => boxes(host).length).toBe(1);
    const first = boxes(host)[0]!.getBoundingClientRect().left;
    await rerender(rich({ defaultValue: "Hello world", highlights: [{ start: 6, end: 11, label: "a" }] }));
    await expect.poll(() => boxes(host)[0]!.getBoundingClientRect().left).toBeGreaterThan(first + 10);
    await rerender(rich({ defaultValue: "Hello world", highlights: [] }));
    await expect.poll(() => layer(host)).toBeNull();
  });

  it("moves the marks with the text the person types, tells the app, and leaves what is typed unmarked", async () => {
    const changes = vi.fn();
    const { host, editor } = await renderFocused(rich({ defaultValue: "Hello world", highlights: [{ start: 6, end: 11, label: "a" }], onHighlightsChange: changes }));
    await expect.poll(() => boxes(host).length).toBe(1);
    const before = boxes(host)[0]!.getBoundingClientRect().left;
    editor.focus();
    await act(async () => (editor as unknown as { setSelectionRange: (a: number, b: number) => void }).setSelectionRange(0, 0));
    await userEvent.keyboard("ab");
    await expect.poll(() => editor.textContent).toBe("abHello world");
    await expect.poll(() => changes.mock.calls.at(-1)?.[0]).toEqual([{ start: 8, end: 13, label: "a" }]);
    await expect.poll(() => boxes(host)[0]!.getBoundingClientRect().left).toBeGreaterThan(before + 5);
    expect(boxes(host)).toHaveLength(1);
    expect(changes).toHaveBeenCalledTimes(2);
  });

  it("does not tell the app of marks an edit left where they were", async () => {
    const changes = vi.fn();
    const { host, editor } = await render(rich({ defaultValue: "Hello world", highlights: [{ start: 0, end: 5, label: "a" }], onHighlightsChange: changes }));
    await expect.poll(() => boxes(host).length).toBe(1);
    editor.focus();
    await userEvent.keyboard("{Control>}{End}{/Control}!");
    await expect.poll(() => editor.textContent).toBe("Hello world!");
    expect(changes).not.toHaveBeenCalled();
  });

  it("moves the marks when the app changes the value, and drops one whose text is gone", async () => {
    const changes = vi.fn();
    const props = { highlights: [{ start: 6, end: 11, label: "a" }], onHighlightsChange: changes };
    const { rerender, host } = await render(rich({ value: "Hello world", ...props }));
    await rerender(rich({ value: ">> Hello world", ...props }));
    await expect.poll(() => changes.mock.calls.at(-1)?.[0]).toEqual([{ start: 9, end: 14, label: "a" }]);
    await rerender(rich({ value: ">> Hello", ...props }));
    await expect.poll(() => changes.mock.calls.at(-1)?.[0]).toEqual([]);
    await expect.poll(() => layer(host)).toBeNull();
  });

  it("draws the marks again when the box is resized, and as its text scrolls", async () => {
    const lines = Array.from({ length: 12 }, (_, index) => `line ${index}`).join("\n\n");
    const { host, editor } = await render(rich({ defaultValue: lines, maxRows: 3, highlights: [{ start: 0, end: 6, label: "a" }] }));
    await expect.poll(() => boxes(host).length).toBe(1);
    const top = boxes(host)[0]!.getBoundingClientRect().top;
    editor.scrollTop = 40;
    await expect.poll(() => boxes(host)[0]!.getBoundingClientRect().top).toBeLessThan(top - 20);
    const wide = await render(rich({ defaultValue: "aaaa bbbb cccc dddd eeee ffff gggg hhhh iiii jjjj kkkk llll mmmm nnnn oooo pppp qqqq rrrr", highlights: [{ start: 80, end: 84, label: "a" }] }));
    await expect.poll(() => boxes(wide.host).length).toBe(1);
    const lower = boxes(wide.host)[0]!.getBoundingClientRect().top;
    wide.host.style.width = "900px";
    await expect.poll(() => boxes(wide.host)[0]!.getBoundingClientRect().top).toBeLessThan(lower);
    expect(host).toBeTruthy();
  });

  it("stops measuring once the marks are taken away", async () => {
    const { host, editor, rerender } = await render(rich({ defaultValue: "Hello world", highlights: [{ start: 6, end: 11, label: "a" }] }));
    await expect.poll(() => boxes(host).length).toBe(1);
    await rerender(rich({ defaultValue: "Hello world", highlights: [] }));
    await expect.poll(() => layer(host)).toBeNull();
    const measured = vi.spyOn(Range.prototype, "getClientRects");
    await act(async () => void editor.dispatchEvent(new Event("scroll")));
    host.style.width = "300px";
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await act(async () => void editor.focus());
    await userEvent.keyboard("!");
    await expect.poll(() => editor.textContent).toBe("Hello world!");
    expect(measured).not.toHaveBeenCalled();
  });

  it("draws one box for each different rectangle a run covers, and none for a rectangle seen again or with no width", async () => {
    const rect = (left: number, top: number, width: number) => new DOMRect(left, top, width, 10);
    vi.spyOn(Range.prototype, "getClientRects").mockReturnValue([rect(10, 10, 20), rect(10, 10, 20), rect(10, 30, 20), rect(50, 10, 0)] as unknown as DOMRectList);
    const { host } = await render(rich({ defaultValue: "Hello world", highlights: [{ start: 0, end: 5, label: "a" }] }));
    await expect.poll(() => boxes(host).length).toBe(2);
  });

  it("draws no layer for marks that measure to no rectangle", async () => {
    vi.spyOn(Range.prototype, "getClientRects").mockReturnValue([] as unknown as DOMRectList);
    const { host } = await render(rich({ defaultValue: "Hello world", highlights: [{ start: 0, end: 5, label: "a" }] }));
    await act(async () => void (await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))));
    expect(layer(host)).toBeNull();
  });

  it("moves the marks and tells the app on every edit, with the callback it gave last, and with none given", async () => {
    const first = vi.fn();
    const last = vi.fn();
    const marks = [{ start: 6, end: 11, label: "a" }];
    const { editor, rerender } = await renderFocused(rich({ defaultValue: "Hello world", highlights: marks, onHighlightsChange: first }));
    await rerender(rich({ defaultValue: "Hello world", highlights: marks, onHighlightsChange: last }));
    editor.focus();
    await act(async () => (editor as unknown as { setSelectionRange: (a: number, b: number) => void }).setSelectionRange(0, 0));
    await userEvent.keyboard("a");
    await expect.poll(() => last.mock.calls.at(-1)?.[0]).toEqual([{ start: 7, end: 12, label: "a" }]);
    await userEvent.keyboard("b");
    await expect.poll(() => last.mock.calls.at(-1)?.[0]).toEqual([{ start: 8, end: 13, label: "a" }]);
    expect(first).not.toHaveBeenCalled();
    await rerender(rich({ defaultValue: "Hello world", highlights: marks }));
    await userEvent.keyboard("c");
    await expect.poll(() => editor.textContent).toBe("abcHello world");
  });

  it("measures the marks again when the box scrolls", async () => {
    const { host, editor } = await render(rich({ defaultValue: "Hello world", highlights: [{ start: 6, end: 11, label: "a" }] }));
    await expect.poll(() => boxes(host).length).toBe(1);
    const measured = vi.spyOn(Range.prototype, "getClientRects");
    await act(async () => void editor.dispatchEvent(new Event("scroll")));
    expect(measured).toHaveBeenCalled();
  });

  it("marks over an emoji's picture and a list", async () => {
    const { host } = await render(rich({ defaultValue: "- one\n- two", highlights: [{ start: 8, end: 11, label: "a" }] }));
    await expect.poll(() => boxes(host).length).toBe(1);
    const item = host.querySelectorAll("li")[1]!.getBoundingClientRect();
    const box = boxes(host)[0]!.getBoundingClientRect();
    expect(box.top).toBeGreaterThan(item.top - 2);
    expect(box.bottom).toBeLessThan(item.bottom + 2);
  });

  it("marks a draft an agent sets from outside the editor, ending in a list's inline code, without throwing", async () => {
    const draft = "Thanks! **Rerun** the build after the [lint fixes](https://example.com/builds/4521/lint) land:\n\n- fix the two warnings\n- then `npm test`";
    function Agent() {
      const [value, setValue] = useState("");
      return (
        <>
          <Composer label="Message Mia" format="rich" offsets="markdown" value={value} onValueChange={setValue} highlights={value ? [{ start: 0, end: value.length, label: "Agent" }] : []} onSend={() => {}} />
          <button type="button" onClick={() => setValue(draft)}>
            Agent sets draft
          </button>
        </>
      );
    }
    const { host } = await render(<Agent />);
    await act(async () => void [...host.querySelectorAll("button")].at(-1)!.click());
    await expect.poll(() => boxes(host).length).toBeGreaterThan(0);
    expect(host.querySelector("code")!.textContent).toBe("npm test");
  });

  it("marks a draft an agent sets from outside the editor, ending in bold-and-code (a second wrapper level), without throwing", async () => {
    const draft = "Thanks! **Rerun** the build after the [lint fixes](https://example.com/builds/4521/lint) land:\n\n- fix the two warnings\n- then run **`npm test`**";
    function Agent() {
      const [value, setValue] = useState("");
      return (
        <>
          <Composer label="Message Mia" format="rich" offsets="markdown" value={value} onValueChange={setValue} highlights={value ? [{ start: 0, end: value.length, label: "Agent" }] : []} onSend={() => {}} />
          <button type="button" onClick={() => setValue(draft)}>
            Agent sets draft
          </button>
        </>
      );
    }
    const { host } = await render(<Agent />);
    await act(async () => void [...host.querySelectorAll("button")].at(-1)!.click());
    await expect.poll(() => boxes(host).length).toBeGreaterThan(0);
    const code = host.querySelector("code")!;
    expect(code.textContent).toBe("npm test");
    expect(code.querySelector("strong")!.textContent).toBe("npm test");
  });

  it("marks a draft an agent sets from outside the editor, ending in a link around bold-and-code (three nested elements), without throwing", async () => {
    const draft = "Thanks! **Rerun** the build after the [lint fixes](https://example.com/builds/4521/lint) land:\n\n- fix the two warnings\n- then run [**`npm test`**](https://example.com/builds/4521/log)";
    function Agent() {
      const [value, setValue] = useState("");
      return (
        <>
          <Composer label="Message Mia" format="rich" offsets="markdown" value={value} onValueChange={setValue} highlights={value ? [{ start: 0, end: value.length, label: "Agent" }] : []} onSend={() => {}} />
          <button type="button" onClick={() => setValue(draft)}>
            Agent sets draft
          </button>
        </>
      );
    }
    const { host } = await render(<Agent />);
    await act(async () => void [...host.querySelectorAll("button")].at(-1)!.click());
    await expect.poll(() => boxes(host).length).toBeGreaterThan(0);
    const code = host.querySelector("code")!;
    expect(code.textContent).toBe("npm test");
    expect(code.closest("a")).not.toBeNull();
  });

  it("draws a link in the theme's accent with a soft underline, not the browser's bare blue", async () => {
    const { editor } = await render(rich({ defaultValue: "see [the build](https://example.com/builds/4521)" }));
    const link = editor.querySelector("a")!;
    expect(link.textContent).toBe("the build");
    expect(link.className).toBe("text-primary underline decoration-current/40 decoration-1 underline-offset-4");
  });
});

describe("Composer rich mode Escape", () => {
  it("keeps focus in the editor when Escape closes nothing", async () => {
    const { editor } = await render(rich({ defaultValue: "hi" }));
    await act(async () => editor.focus());
    expect(document.activeElement).toBe(editor);
    await userEvent.keyboard("{Escape}");
    expect(document.activeElement).toBe(editor);
  });
});

describe("Composer rich mode pasteText", () => {
  const paste = (editor: HTMLElement, text: string, html = "") => {
    const data = new DataTransfer();
    data.setData("text/plain", text);
    if (html) data.setData("text/html", html);
    const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data });
    return act(async () => void editor.dispatchEvent(event)).then(() => event);
  };

  it("takes the Markdown the app returns in place of the clipboard's HTML, and puts it in as formatted text", async () => {
    const seen: string[] = [];
    const given = vi.fn((data: DataTransfer) => `**${data.getData("text/plain")}**`);
    const { editor } = await render(rich({ pasteText: given, onValueChange: (value) => void seen.push(value) }));
    editor.focus();
    const event = await paste(editor, "bold", "<i>bold</i><script>x</script>");
    await expect.poll(() => seen.at(-1)).toBe("**bold**");
    expect(editor.querySelector("strong")!.textContent).toBe("bold");
    expect(editor.querySelector("em")).toBeNull();
    expect(event.defaultPrevented).toBe(true);
    expect(given).toHaveBeenCalledTimes(1);
  });

  it("inserts the Markdown at the caret, among the text", async () => {
    const { editor } = await renderFocused(rich({ defaultValue: "ab", pasteText: (data) => data.getData("text/plain") }));
    editor.focus();
    await act(async () => (editor as unknown as { setSelectionRange: (a: number, b: number) => void }).setSelectionRange(1, 1));
    await paste(editor, " **x** ");
    await expect.poll(() => editor.textContent).toBe("a x b");
    expect(editor.querySelector("strong")!.textContent).toBe("x");
  });

  it("replaces the selected text with the Markdown, and leaves the caret after it", async () => {
    const { editor } = await renderFocused(rich({ defaultValue: "one two three", pasteText: () => "**2**" }));
    editor.focus();
    const field = editor as unknown as { setSelectionRange: (a: number, b: number) => void; selectionStart: number };
    await act(async () => field.setSelectionRange(4, 7));
    await paste(editor, "x");
    await expect.poll(() => editor.textContent).toBe("one 2 three");
    expect(field.selectionStart).toBe(5);
  });

  it("puts Markdown that holds blocks in as those blocks", async () => {
    const { editor } = await render(rich({ pasteText: (data) => data.getData("text/plain") }));
    editor.focus();
    await paste(editor, "- one\n- two");
    await expect.poll(() => editor.querySelectorAll("li").length).toBe(2);
  });

  it("leaves a paste to the allowlist when the app returns undefined", async () => {
    const { editor } = await render(rich({ pasteText: () => undefined }));
    editor.focus();
    await paste(editor, "plain", "<b>plain</b><script>x</script>");
    await expect.poll(() => editor.querySelector("strong")?.textContent).toBe("plain");
    expect(editor.querySelector("script")).toBeNull();
  });

  it("still sends a paste through the allowlist with no pasteText, and uses the callback of the last render", async () => {
    const first = vi.fn(() => "first");
    const second = vi.fn(() => "second");
    const { editor, rerender } = await render(rich({ pasteText: first }));
    await rerender(rich({ pasteText: second }));
    editor.focus();
    await paste(editor, "x");
    await expect.poll(() => editor.textContent).toBe("second");
    expect(first).not.toHaveBeenCalled();
  });

  it("draws the catalogue's emoji in the Markdown the app returns", async () => {
    const party: EmojiItem = { id: "party", name: "Party popper", shortcodes: ["party"], text: "🎉", src: "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1 1'/%3E" };
    const catalogue: EmojiCatalogue = { categories: [{ id: "people", label: "People", items: [party] }] };
    const { editor } = await render(rich({ catalogue, pasteText: () => "hi :party:" }));
    editor.focus();
    await paste(editor, "x");
    await expect.poll(() => editor.querySelectorAll("img:not([alt=''])").length).toBe(1);
  });

  it("carries the app's own id and data-/aria- attributes to the editor, as the plain box already does", async () => {
    const { editor } = await render(rich({ id: "mia-composer", "data-testid": "mia-composer", "aria-required": true } as Partial<React.ComponentProps<typeof Composer>>));
    expect(editor.id).toBe("mia-composer");
    expect(editor.getAttribute("data-testid")).toBe("mia-composer");
    expect(editor.getAttribute("aria-required")).toBe("true");
  });

  it("leaves off an attribute that is neither id nor data-/aria-, since it isn't a pass-through one", async () => {
    const { editor } = await render(rich({ title: "not forwarded" } as Partial<React.ComponentProps<typeof Composer>>));
    expect(editor.hasAttribute("title")).toBe(false);
  });

  it("survives React Activity hide and reveal when value changed while hidden", async () => {
    const onValueChange = vi.fn();
    function Harness({ mode, value }: { mode: "visible" | "hidden"; value: string }) {
      return (
        <Activity mode={mode}>
          {rich({ value, onValueChange })}
        </Activity>
      );
    }
    const { editor, rerender } = await render(<Harness mode="visible" value="first draft" />);
    await expect.poll(() => editor.textContent).toBe("first draft");
    await rerender(<Harness mode="hidden" value="first draft" />);
    await rerender(<Harness mode="visible" value="**second** draft" />);
    await expect.poll(() => editor.textContent).toBe("second draft");
    expect(editor.querySelector("strong")?.textContent).toBe("second");
    expect(onValueChange).not.toHaveBeenCalledWith("first draft");
  });
});

