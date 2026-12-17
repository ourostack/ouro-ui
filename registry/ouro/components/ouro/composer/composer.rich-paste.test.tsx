import { type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
let mounted: HTMLElement[] = [];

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
  return find()!;
}

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted) node.remove();
  mounted = [];
});

const rich = (props: Partial<React.ComponentProps<typeof Composer>> = {}) => <Composer label="Message Mia" format="rich" onSend={() => {}} {...props} />;

async function paste(editor: HTMLElement, parts: Record<string, string>) {
  const data = new DataTransfer();
  for (const [type, value] of Object.entries(parts)) data.setData(type, value);
  const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data });
  await act(async () => void editor.dispatchEvent(event));
  return event;
}

async function key(editor: HTMLElement, init: KeyboardEventInit) {
  await act(async () => void editor.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })));
}

async function selectAll(editor: HTMLElement) {
  editor.focus();
  await userEvent.keyboard("{ControlOrMeta>}a{/ControlOrMeta}");
}

describe("Composer rich paste", () => {
  it.each([
    ["⌘⇧V", { key: "v", metaKey: true, shiftKey: true }, "x"],
    ["Ctrl⇧V", { key: "V", ctrlKey: true, shiftKey: true }, "x"],
    ["⌘V", { key: "v", metaKey: true }, "**x**"],
    ["⌘⌥⇧V", { key: "v", metaKey: true, shiftKey: true, altKey: true }, "**x**"],
    ["⇧V", { key: "V", shiftKey: true }, "**x**"],
    ["⌘⇧X", { key: "x", metaKey: true, shiftKey: true }, "**x**"],
    ["a key", { key: "a" }, "**x**"],
  ])("takes %s for a plain paste only when it is ⌘⇧V", async (_name, init, expected) => {
    const seen: string[] = [];
    const editor = await render(rich({ onValueChange: (value: string) => void seen.push(value) }));
    editor.focus();
    await key(editor, init);
    await paste(editor, { "text/plain": "x", "text/html": "<b>x</b>" });
    await expect.poll(() => seen.at(-1)).toBe(expected);
  });

  it("keeps ⌘K from reaching the browser", async () => {
    const editor = await render(rich({ defaultValue: "words" }));
    await selectAll(editor);
    const event = new KeyboardEvent("keydown", { key: "k", metaKey: true, bubbles: true, cancelable: true });
    await act(async () => void editor.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(true);
  });

  const linkForm = () => document.querySelector<HTMLFormElement>("[data-ouro-composer-link]");
  const addressField = () => linkForm()!.querySelector<HTMLInputElement>("input[type=url]")!;
  const textField = () => linkForm()!.querySelector<HTMLInputElement>("input:not([type=url])")!;
  // Disabled, the button also holds its hidden disabledReason text, so the match only starts with the label.
  const addButton = () => [...linkForm()!.querySelectorAll("button")].find((button) => button.textContent?.startsWith("Add link"))!;

  it("takes a link off a selection that holds one, and makes a selected address a link to itself, asking nothing", async () => {
    const seen: string[] = [];
    const prompt = vi.spyOn(window, "prompt");
    const editor = await render(rich({ onValueChange: (value: string) => void seen.push(value) }));
    editor.focus();
    await paste(editor, { "text/html": 'a <a href="https://x.test/">b</a> c' });
    await expect.poll(() => seen.at(-1)).toBe("a [b](https://x.test/) c");
    await selectAll(editor);
    await key(editor, { key: "k", metaKey: true });
    await expect.poll(linkForm).not.toBeNull();
    expect(textField().value).toBe("b");
    expect(addressField().value).toBe("https://x.test/");
    await userEvent.keyboard("{Escape}");
    await expect.poll(linkForm).toBeNull();
    expect(seen.at(-1)).toBe("a [b](https://x.test/) c");
    await selectAll(editor);
    await key(editor, { key: "k", metaKey: true });
    await expect.poll(linkForm).not.toBeNull();
    await userEvent.click([...linkForm()!.querySelectorAll("button")].find((button) => button.textContent === "Unlink")!);
    await expect.poll(() => seen.at(-1)).toBe("a b c");
    await selectAll(editor);
    // Typing over the selection, not pasting, puts the address in as plain text: a paste here would link
    // the still-selected "a b c" to the pasted address instead (ourostack/ouro-ui#3538's other paste test).
    await userEvent.keyboard("https://y.test/");
    await expect.poll(() => seen.at(-1)).toBe("https://y.test/");
    await selectAll(editor);
    await key(editor, { key: "k", metaKey: true });
    await expect.poll(() => seen.at(-1)).toBe("[https://y.test/](https://y.test/)");
    expect(linkForm()).toBeNull();
    expect(prompt).not.toHaveBeenCalled();
  });

  it("edits a link's words and address from inside it", async () => {
    const seen: string[] = [];
    const editor = await render(rich({ defaultValue: "see [**the** plan](https://x.test/a) now", onValueChange: (value: string) => void seen.push(value) }));
    await selectAll(editor);
    await key(editor, { key: "k", metaKey: true });
    await expect.poll(linkForm).not.toBeNull();
    await userEvent.clear(textField());
    await userEvent.type(textField(), "the schedule");
    await userEvent.clear(addressField());
    await userEvent.type(addressField(), "https://x.test/b");
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => seen.at(-1)).toBe("see [**the schedule**](https://x.test/b) now");
  });

  it("keeps a link's words when its Text field is emptied", async () => {
    const seen: string[] = [];
    const editor = await render(rich({ defaultValue: "see [the plan](https://x.test/a) now", onValueChange: (value: string) => void seen.push(value) }));
    await selectAll(editor);
    await key(editor, { key: "k", metaKey: true });
    await expect.poll(linkForm).not.toBeNull();
    await userEvent.clear(textField());
    await userEvent.clear(addressField());
    await userEvent.type(addressField(), "https://x.test/b");
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => seen.at(-1)).toBe("see [the plan](https://x.test/b) now");
  });

  it("keeps a link's words and their formatting when only its address changes, or its words come back the same", async () => {
    const seen: string[] = [];
    const editor = await render(rich({ defaultValue: "see [the **plan**](https://x.test/a) now", onValueChange: (value: string) => void seen.push(value) }));
    await selectAll(editor);
    await key(editor, { key: "k", metaKey: true });
    await expect.poll(linkForm).not.toBeNull();
    expect(document.querySelector("[data-ouro-popover-title]")?.textContent).toBe("Edit link");
    await userEvent.clear(addressField());
    await userEvent.type(addressField(), "https://x.test/b");
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => seen.at(-1)).toBe("see [the **plan**](https://x.test/b) now");
    await selectAll(editor);
    await key(editor, { key: "k", metaKey: true });
    await expect.poll(linkForm).not.toBeNull();
    await userEvent.clear(textField());
    await userEvent.type(textField(), "the plan ");
    await userEvent.clear(addressField());
    await userEvent.type(addressField(), "https://x.test/c");
    await userEvent.click([...linkForm()!.querySelectorAll("button")].find((button) => button.textContent === "Save")!);
    await expect.poll(() => seen.at(-1)).toBe("see [the **plan**](https://x.test/c) now");
  });

  it("asks for an address in its own popover, never the browser's prompt, and links the words it was asked over", async () => {
    const seen: string[] = [];
    const prompt = vi.spyOn(window, "prompt");
    const editor = await render(rich({ defaultValue: "read this", onValueChange: (value: string) => void seen.push(value) }));
    await selectAll(editor);
    await key(editor, { key: "k", ctrlKey: true });
    await expect.poll(linkForm).not.toBeNull();
    expect(prompt).not.toHaveBeenCalled();
    await expect.poll(() => document.activeElement).toBe(addressField());
    expect(addButton().getAttribute("aria-disabled")).toBe("true");
    await userEvent.type(addressField(), "https://z.test/");
    await expect.poll(() => addButton().getAttribute("aria-disabled")).toBeNull();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => seen.at(-1)).toBe("[read this](https://z.test/)");
    await expect.poll(linkForm).toBeNull();
    expect(document.activeElement).toBe(editor);
  });

  it("links picked words as the Text field reads them once it changes", async () => {
    const seen: string[] = [];
    const editor = await render(rich({ defaultValue: "read this", onValueChange: (value: string) => void seen.push(value) }));
    await selectAll(editor);
    await key(editor, { key: "k", metaKey: true });
    await expect.poll(linkForm).not.toBeNull();
    expect(textField().value).toBe("read this");
    await userEvent.clear(textField());
    await userEvent.type(textField(), "that page");
    await userEvent.type(addressField(), "https://z.test/");
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => seen.at(-1)).toBe("[that page](https://z.test/)");
  });

  it("keeps picked words and their formatting when the Text field comes back to the same words", async () => {
    const seen: string[] = [];
    const editor = await render(rich({ defaultValue: "read **this**", onValueChange: (value: string) => void seen.push(value) }));
    await selectAll(editor);
    await key(editor, { key: "k", metaKey: true });
    await expect.poll(linkForm).not.toBeNull();
    await userEvent.clear(textField());
    await userEvent.type(textField(), "read this ");
    await userEvent.type(addressField(), "https://z.test/");
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => seen.at(-1)).toBe("[read **this**](https://z.test/)");
  });

  it("keeps the space at the edge of picked words when the Text field is left alone", async () => {
    const editor = await render(rich({ defaultValue: "see plan now" }));
    await selectAll(editor);
    await userEvent.keyboard("{ArrowRight}{Shift>}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{/Shift}");
    await key(editor, { key: "k", metaKey: true });
    await expect.poll(linkForm).not.toBeNull();
    expect(textField().value).toBe(" now");
    await userEvent.type(addressField(), "https://z.test/");
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => editor.querySelector("a")?.textContent).toBe(" now");
    expect(editor.textContent).toBe("see plan now");
  });

  it("adds nothing for words that aren't an address, and Escape leaves the words as they were, back in the box", async () => {
    const seen: string[] = [];
    const editor = await render(rich({ defaultValue: "read this", onValueChange: (value: string) => void seen.push(value) }));
    await selectAll(editor);
    await key(editor, { key: "k", metaKey: true });
    await expect.poll(linkForm).not.toBeNull();
    await userEvent.type(addressField(), "not an address");
    await act(async () => void linkForm()!.requestSubmit());
    expect(linkForm()).not.toBeNull();
    await userEvent.keyboard("{Escape}");
    await expect.poll(linkForm).toBeNull();
    expect(seen).toEqual([]);
    expect(document.activeElement).toBe(editor);
  });

  it("asks for a link with just the caret too, the typed address becoming the new link's own text", async () => {
    const seen: string[] = [];
    const editor = await render(rich({ onValueChange: (value: string) => void seen.push(value) }));
    editor.focus();
    await key(editor, { key: "k", metaKey: true });
    await expect.poll(linkForm).not.toBeNull();
    await userEvent.type(addressField(), "https://w.test/");
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => seen.at(-1)).toBe("[https://w.test/](https://w.test/)");
    await expect.poll(linkForm).toBeNull();
  });

  it("asks nothing in a read-only box, caret alone or with a selection", async () => {
    const fixed = await render(rich({ defaultValue: "read this", readOnly: true }));
    fixed.focus();
    await key(fixed, { key: "k", metaKey: true });
    expect(linkForm()).toBeNull();
    await selectAll(fixed);
    await key(fixed, { key: "k", metaKey: true });
    expect(linkForm()).toBeNull();
  });

  it.each(["script", "style", "noscript", "iframe", "object", "noembed", "noframes", "title", "svg"])("drops <%s> with its text", async (tag) => {
    const seen: string[] = [];
    const editor = await render(rich({ onValueChange: (value: string) => void seen.push(value) }));
    editor.focus();
    await paste(editor, { "text/html": `a<${tag}>hidden</${tag}>b` });
    await expect.poll(() => seen.at(-1)).toBe("ab");
  });

  it("collapses runs of whitespace, in a block too, and trims a line's ends", async () => {
    const seen: string[] = [];
    const editor = await render(rich({ onValueChange: (value: string) => void seen.push(value) }));
    editor.focus();
    await paste(editor, { "text/html": "a  \n  b<p>  c   d  </p><p> </p><p>e</p>" });
    await expect.poll(() => seen.at(-1)).toBe("a b\nc d\ne");
  });

  it("keeps an empty line made of a line break, and trims only the ends of a line that ends in a link", async () => {
    const seen: string[] = [];
    const editor = await render(rich({ onValueChange: (value: string) => void seen.push(value) }));
    editor.focus();
    await paste(editor, { "text/html": '<p> a <a href="https://x.test/">b</a> </p><p><br></p>' });
    await expect.poll(() => seen.at(-1)).toContain("a [b](https://x.test/)");
    expect(seen.at(-1)).not.toMatch(/^ /);
  });

  it("pastes a formatted line inside a line, not as a paragraph of its own", async () => {
    const seen: string[] = [];
    const editor = await render(rich({ defaultValue: "ab", onValueChange: (value: string) => void seen.push(value) }));
    editor.focus();
    await userEvent.keyboard("{ArrowLeft}");
    await paste(editor, { "text/html": "<b>x</b>" });
    await expect.poll(() => seen.at(-1)).toBe("a**x**b");
  });

  it("pastes one formatted line inside a code block as plain text, staying in it", async () => {
    const seen: string[] = [];
    const editor = await render(rich({ defaultValue: "```\nab\n```", onValueChange: (v: string) => void seen.push(v) }));
    editor.focus();
    await userEvent.keyboard("{ControlOrMeta>}{ArrowRight}{/ControlOrMeta}");
    await userEvent.keyboard("{ArrowLeft}");
    await paste(editor, { "text/html": "<b>x</b>" });
    await expect.poll(() => seen.at(-1)).toBe("```\naxb\n```");
  });

  it("makes a link of a web address with spaces or a line break around it, over a selection", async () => {
    const seen: string[] = [];
    const editor = await render(rich({ defaultValue: "docs", onValueChange: (value: string) => void seen.push(value) }));
    await selectAll(editor);
    await paste(editor, { "text/plain": " http://x.test/a \n" });
    await expect.poll(() => seen.at(-1)).toBe("[docs](http://x.test/a)");
  });

  it.each([
    ["strong", "<strong>x</strong>", "**x**"],
    ["em", "<em>x</em>", "_x_"],
    ["i", "<i>x</i>", "_x_"],
    ["b", "<b>x</b>", "**x**"],
    ["del", "<del>x</del>", "~~x~~"],
    ["strike", "<strike>x</strike>", "~~x~~"],
    ["s", "<s>x</s>", "~~x~~"],
    ["u", "<u>x</u>", "++x++"],
  ])("keeps the formatting of <%s>", async (_tag, html, markdown) => {
    const seen: string[] = [];
    const editor = await render(rich({ onValueChange: (value: string) => void seen.push(value) }));
    editor.focus();
    await paste(editor, { "text/html": html });
    await expect.poll(() => seen.at(-1)).toBe(markdown);
  });

  it.each(["div", "blockquote", "pre", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol"])("starts a new line at <%s>", async (tag) => {
    const seen: string[] = [];
    const editor = await render(rich({ onValueChange: (value: string) => void seen.push(value) }));
    editor.focus();
    await paste(editor, { "text/html": `one<${tag}>two</${tag}>three` });
    await expect.poll(() => seen.at(-1)?.split("\n").filter(Boolean).length).toBe(3);
  });

  it("puts each table row on its own line", async () => {
    const seen: string[] = [];
    const editor = await render(rich({ onValueChange: (value: string) => void seen.push(value) }));
    editor.focus();
    await paste(editor, { "text/html": "<table><tr><td>a</td><td>b</td></tr><tr><td>c</td></tr></table>" });
    await expect.poll(() => seen.at(-1)).toBe("ab\nc");
  });

  it("starts a new line after a block, and makes a link of an anchor only", async () => {
    const seen: string[] = [];
    const editor = await render(rich({ onValueChange: (value: string) => void seen.push(value) }));
    editor.focus();
    await paste(editor, { "text/html": '<p>one</p>two <span href="https://x.test/">three</span>' });
    await expect.poll(() => seen.at(-1)).toBe("one\ntwo three");
    expect(editor.querySelector("a")).toBeNull();
  });

  it("keeps the formatting the allowlist names: bold, italic, code, strikethrough and a web link", async () => {
    const seen: string[] = [];
    const editor = await render(rich({ onValueChange: (value: string) => void seen.push(value) }));
    editor.focus();
    await paste(editor, { "text/plain": "x", "text/html": '<p>a <b>bold</b> <em>it</em> <code>c</code> <s>gone</s> <a href="https://x.test/">link</a></p>' });
    await expect.poll(() => seen.at(-1)).toBe("a **bold** _it_ `c` ~~gone~~ [link](https://x.test/)");
    expect(editor.querySelector("a")!.getAttribute("href")).toBe("https://x.test/");
  });

  it("drops scripts, styles, event handlers and addresses that are not web links, and keeps their text", async () => {
    const seen: string[] = [];
    const editor = await render(rich({ onValueChange: (value: string) => void seen.push(value) }));
    editor.focus();
    await paste(editor, { "text/html": '<style>p{color:red}</style><a name="top">anchor</a><!-- note --> <p style="color:red" onclick="x()"><span>one</span> <a href="javascript:alert(1)">two</a> <script>alert(1)</script><img src="x" onerror="y()"><font color="red">three</font></p>' });
    await expect.poll(() => seen.at(-1)).toBe("anchor\none two three");
    expect(editor.querySelector("a, script, style, img, font, [style], [onclick]")).toBeNull();
  });

  it("brings paragraphs, line breaks, list items and quotes in as lines", async () => {
    const seen: string[] = [];
    const editor = await render(rich({ onValueChange: (value: string) => void seen.push(value) }));
    editor.focus();
    await paste(editor, { "text/html": "<p>first<br>second</p><ul><li>a</li><li>b</li></ul><ol><li>c</li></ol><blockquote>q</blockquote><pre>x  y\nz</pre><ul><li><p>wrapped</p></li></ul><blockquote><p>quoted</p></blockquote>" });
    await expect.poll(() => seen.at(-1)).toBe("first\nsecond\n\n- a\n- b\n1. c\n\n> q\n\nx  y\nz\n\n- wrapped\n\n> quoted");
  });

  it("keeps the formatting inside a link, and one formatting tag nested in itself once", async () => {
    const seen: string[] = [];
    const editor = await render(rich({ onValueChange: (value: string) => void seen.push(value) }));
    editor.focus();
    await paste(editor, { "text/html": '<a href="mailto:a@b.test"><b><strong>mail</strong></b></a>' });
    await expect.poll(() => seen.at(-1)).toBe("[**mail**](mailto:a@b.test)");
  });

  it("lets an ordinary paste keep its formatting after a ⌘⇧V that pasted nothing", async () => {
    const seen: string[] = [];
    const editor = await render(rich({ onValueChange: (value: string) => void seen.push(value) }));
    await key(editor, { key: "v", metaKey: true, shiftKey: true });
    await paste(editor, { "text/html": "<b>no caret</b>" });
    editor.focus();
    await paste(editor, { "text/html": "<b>bold</b>" });
    await expect.poll(() => seen.at(-1)).toBe("**bold**");
  });

  it("pastes plain text for a clipboard with no HTML, and for ⌘⇧V, once", async () => {
    const seen: string[] = [];
    const editor = await render(rich({ onValueChange: (value: string) => void seen.push(value) }));
    editor.focus();
    await paste(editor, { "text/plain": "plain" });
    await expect.poll(() => seen.at(-1)).toBe("plain");
    await key(editor, { key: "v", metaKey: true, shiftKey: true });
    await paste(editor, { "text/plain": " raw", "text/html": "<b> raw</b>" });
    await expect.poll(() => seen.at(-1)).toBe("plain raw");
    expect(editor.querySelector("strong, b")).toBeNull();
    await paste(editor, { "text/plain": "x", "text/html": "<b>bold</b>" });
    await expect.poll(() => seen.at(-1)).toBe("plain raw**bold**");
  });

  it("makes a web address pasted over a selection a link to it, and pastes it as text with no selection", async () => {
    const seen: string[] = [];
    const editor = await render(rich({ defaultValue: "docs", onValueChange: (value: string) => void seen.push(value) }));
    await selectAll(editor);
    await paste(editor, { "text/plain": "https://x.test/a" });
    await expect.poll(() => seen.at(-1)).toBe("[docs](https://x.test/a)");
    editor.focus();
    await userEvent.keyboard("{ArrowRight}");
    await paste(editor, { "text/plain": "https://x.test/b" });
    await expect.poll(() => seen.at(-1)).toContain("https://x.test/b");
  });

  it("pastes text, not a link, for words over a selection and for an address that is not a web one", async () => {
    const seen: string[] = [];
    const editor = await render(rich({ defaultValue: "docs", onValueChange: (value: string) => void seen.push(value) }));
    await selectAll(editor);
    await paste(editor, { "text/plain": "javascript:alert(1)" });
    await expect.poll(() => seen.at(-1)).toBe("javascript:alert(1)");
    expect(editor.querySelector("a")).toBeNull();
    await selectAll(editor);
    await paste(editor, { "text/plain": "https://x.test/ two" });
    await expect.poll(() => seen.at(-1)).toBe("https://x.test/ two");
    expect(editor.querySelector("a")).toBeNull();
  });

  it("⌘K links a selected address to itself, takes a link off, and asks for the address otherwise", async () => {
    const seen: string[] = [];
    const prompt = vi.spyOn(window, "prompt");
    const editor = await render(rich({ defaultValue: "https://x.test/", onValueChange: (value: string) => void seen.push(value) }));
    await selectAll(editor);
    await key(editor, { key: "k", metaKey: true });
    await expect.poll(() => seen.at(-1)).toBe("[https://x.test/](https://x.test/)");
    expect(prompt).not.toHaveBeenCalled();
    await selectAll(editor);
    await key(editor, { key: "k", ctrlKey: true });
    await expect.poll(linkForm).not.toBeNull();
    await userEvent.click([...linkForm()!.querySelectorAll("button")].find((button) => button.textContent === "Unlink")!);
    await expect.poll(() => seen.at(-1)).toBe("https://x.test/");
    expect(editor.querySelector("a")).toBeNull();
    const words = await render(rich({ defaultValue: "words", onValueChange: (value: string) => void seen.push(value) }));
    await selectAll(words);
    await key(words, { key: "k", metaKey: true });
    await expect.poll(linkForm).not.toBeNull();
    expect(prompt).not.toHaveBeenCalled();
    await userEvent.type(addressField(), "https://y.test/");
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => seen.at(-1)).toBe("[words](https://y.test/)");
  });

  it("leaves the text alone when ⌘K has no answer or an unsafe one, and in a read-only box", async () => {
    const editor = await render(rich({ defaultValue: "words" }));
    editor.focus();
    await selectAll(editor);
    // Shift or Alt held with the mod key is not the shortcut, so it opens no popover.
    await key(editor, { key: "k", metaKey: true, shiftKey: true });
    await key(editor, { key: "k", metaKey: true, altKey: true });
    expect(linkForm()).toBeNull();
    await key(editor, { key: "k", metaKey: true });
    await expect.poll(linkForm).not.toBeNull();
    await userEvent.type(addressField(), "javascript:alert(1)");
    await act(async () => void linkForm()!.requestSubmit());
    expect(linkForm()).not.toBeNull();
    await userEvent.keyboard("{Escape}");
    await expect.poll(linkForm).toBeNull();
    expect(editor.querySelector("a")).toBeNull();
    const locked = await render(rich({ defaultValue: "words", readOnly: true }));
    await selectAll(locked);
    await key(locked, { key: "k", metaKey: true });
    expect(linkForm()).toBeNull();
  });

  it("keeps multiline breaks when pasting unformatted or white-space pre HTML, CR/U+2028 text, and skips pasteText on ⌘⇧V", async () => {
    const seen: string[] = [];
    const editor = await render(rich({ onValueChange: (value: string) => void seen.push(value) }));
    editor.focus();
    // Unformatted pre-wrap HTML + text/plain keeps exact line breaks and blank lines.
    await paste(editor, { "text/plain": "line 1\nline 2\n\nline 3", "text/html": '<span style="white-space: pre-wrap">line 1\nline 2\n\nline 3</span>' });
    await expect.poll(() => seen.at(-1)).toBe("line 1\nline 2\n\nline 3");
    // HTML-only CSS white-space modes: pre-wrap, pre, pre-line, break-spaces, and reset to normal.
    await selectAll(editor);
    await paste(editor, { "text/html": '<div style="white-space: pre-wrap"><b>bold</b>\n<span style="white-space: normal">c\nd</span></div>' });
    await expect.poll(() => seen.at(-1)).toBe("**bold**\nc d");
    await selectAll(editor);
    await paste(editor, { "text/html": '<div style="white-space: pre-line">a   b\n  c</div>' });
    await expect.poll(() => seen.at(-1)).toBe("a b\n c");
    await selectAll(editor);
    await paste(editor, { "text/html": '<div style="white-space: break-spaces">x\ry</div>' });
    await expect.poll(() => seen.at(-1)).toBe("x\ny");
    await selectAll(editor);
    await paste(editor, { "text/html": '<div style="white-space: pre">p\nq</div>' });
    await expect.poll(() => seen.at(-1)).toBe("p\nq");
    await selectAll(editor);
    await paste(editor, { "text/html": '<div style="white-space: pre-wrap"><span style="white-space: inherit">e\nf</span> <span style="white-space: nowrap">g\nh</span> <span style="white-space: collapse">i\nj</span></div>' });
    await expect.poll(() => seen.at(-1)).toBe("e\nf g h i j");
    // Unformatted HTML with script/bare anchor/unsafe anchor yields to text/plain, while a valid link or list stays rich.
    await selectAll(editor);
    await paste(editor, { "text/plain": "P\nQ", "text/html": '<div style="white-space:pre"><b>x</b><span style="white-space:collapse">a\n  b</span></div>' });
    await expect.poll(() => seen.at(-1)).toBe("**x**a b");
    await selectAll(editor);
    await paste(editor, { "text/plain": "P\nQ", "text/html": "<b>x</b>a\n   b" });
    await expect.poll(() => seen.at(-1)).toBe("**x**a b");
    for (const style of ["color:red; white-space: pre-wrap", "white-space : pre-wrap", "white-space:pre-wrap"]) {
      await selectAll(editor);
      await paste(editor, { "text/html": `<span style="${style}">a\n  b</span>` });
      await expect.poll(() => seen.at(-1)).toBe("a\n  b");
    }
    await selectAll(editor);
    await paste(editor, { "text/plain": "r1\nr2", "text/html": '<script>x</script><a>bare</a><a href="javascript:alert(1)">r1</a><span>r2</span>' });
    await expect.poll(() => seen.at(-1)).toBe("r1\nr2");
    await selectAll(editor);
    await paste(editor, { "text/plain": "site", "text/html": '<a href="https://x.test/">site</a>' });
    await expect.poll(() => seen.at(-1)).toBe("[site](https://x.test/)");
    await selectAll(editor);
    await paste(editor, { "text/plain": "item", "text/html": "<ul><li>item</li></ul>" });
    await expect.poll(() => seen.at(-1)).toBe("- item");
    // Bare CR and Unicode line/paragraph separators normalize to \n.
    await selectAll(editor);
    await paste(editor, { "text/plain": "u1\ru2\u2028u3\u2029u4" });
    await expect.poll(() => seen.at(-1)).toBe("u1\nu2\nu3\nu4");
    // ⌘⇧V skips pasteText too, pasting plain text alone.
    const withPasteText = await render(rich({ pasteText: () => "**from-pasteText**", onValueChange: (value: string) => void seen.push(value) }));
    withPasteText.focus();
    await key(withPasteText, { key: "v", metaKey: true, shiftKey: true });
    await paste(withPasteText, { "text/plain": "plain 1\nplain 2", "text/html": "<b>plain</b>" });
    await expect.poll(() => seen.at(-1)).toBe("plain 1\nplain 2");
  });

  it("keeps what a list, quote or preformatted block holds as rich, and what only a skipped tag holds as plain text", async () => {
    const seen: string[] = [];
    const editor = await render(rich({ onValueChange: (value: string) => void seen.push(value) }));
    editor.focus();
    const cases: [string, string][] = [
      ["<ul><span>t</span></ul>", "t"],
      ["<ol><span>t</span></ol>", "t"],
      ["<li><span>t</span></li>", "- t"],
      ["<blockquote><span>t</span></blockquote>", "> t"],
      ["<pre><span>t</span></pre>", "t"],
      ["<pre>a\nb</pre>", "a\nb"],
    ];
    for (const [html, expected] of cases) {
      await selectAll(editor);
      await paste(editor, { "text/plain": "PLAIN\nTEXT", "text/html": html });
      await expect.poll(() => seen.at(-1)).toBe(expected);
    }
    await selectAll(editor);
    await paste(editor, { "text/plain": "r1\nr2", "text/html": "<object><b>x</b></object><span>r2</span>" });
    await expect.poll(() => seen.at(-1)).toBe("r1\nr2");
  });
});
