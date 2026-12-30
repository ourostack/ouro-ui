import { createRef, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { Autocomplete } from "@/registry/ouro/components/ouro/autocomplete/autocomplete";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Composer, type ComposerEditor } from "@/registry/ouro/components/ouro/composer/composer";
import { formatEdit, preloadRichEditor } from "@/registry/ouro/components/ouro/composer/composer-styles";
import { Markdown } from "@/registry/ouro/components/ouro/markdown/markdown";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const views: { root: Root; host: HTMLElement }[] = [];

afterEach(async () => {
  await act(async () => views.splice(0).forEach(({ root, host }) => {
    root.unmount();
    host.remove();
  }));
  delete (navigator as { userAgentData?: unknown }).userAgentData;
  delete (navigator as { platform?: unknown }).platform;
});

async function render(node: ReactNode, width = 480) {
  const host = document.body.appendChild(document.createElement("div"));
  host.style.width = `${width}px`;
  host.style.padding = "24px";
  const root = createRoot(host);
  views.push({ root, host });
  await act(async () => root.render(node));
  return {
    host,
    get editor() { return host.querySelector<HTMLElement>("textarea, [data-ouro-composer-editor][data-lexical-editor]")!; },
    get send() { return host.querySelector<HTMLButtonElement>('[data-ouro-part="send"]')!; },
    get frame() { return host.querySelector<HTMLElement>("[data-ouro-composer-frame]")!; },
  };
}

describe("Composer shipping writing modes", () => {
  it.each(["macOS", "Windows"] as const)("names both writing keys and the app's send action on %s", async (platform) => {
    Object.defineProperty(navigator, "userAgentData", { configurable: true, value: { platform } });
    Object.defineProperty(navigator, "platform", { configurable: true, value: platform === "macOS" ? "MacIntel" : "Win32" });
    const view = await render(<Composer label="Reply" defaultExpanded sendLabel="Preview invitation" onSend={() => {}} />);
    const hint = () => view.host.querySelector<HTMLElement>("[data-ouro-composer-send-hint]");
    expect(hint()).not.toBeNull();
    expect(hint()!.textContent).toContain(platform === "macOS" ? "Command" : "Ctrl");
    expect(hint()!.textContent).toContain(platform === "macOS" ? "Return" : "Enter");
    expect(hint()!.textContent).toContain("Preview invitation");
    expect(hint()!.textContent).toContain("New line");
    expect(view.frame.contains(hint())).toBe(false);
    expect(view.editor.getAttribute("aria-describedby")?.split(" ")).toContain(hint()!.id);
    await userEvent.click(view.host.querySelector<HTMLButtonElement>('[data-ouro-part="expand"]')!);
    expect(hint()!.textContent).toContain("Shift");
    expect(hint()!.textContent).not.toContain(platform === "macOS" ? "Command" : "Ctrl");
    expect(hint()!.textContent).toContain("Preview invitation");
    expect(view.editor.getAttribute("aria-describedby")?.split(" ")).toContain(hint()!.id);
  });

  it("names the writing keys in the app's own language", async () => {
    const view = await render(<Composer label="Antwort" sendLabel="Senden" newLineLabel="Neue Zeile" defaultExpanded onSend={() => {}} />);
    const words = [...view.host.querySelectorAll("[data-ouro-composer-send-hint] > span:not([aria-hidden])")].map((word) => word.textContent);
    expect(words).toEqual(["Senden", "Neue Zeile"]);
  });

  it.each([320, 390])("gives long text room to read beside an app's buttons, %i px wide", async (width) => {
    // A set width, since an app's font makes the words wider or narrower. On the wider phone it leaves the text more than 4rem and less than 12rem.
    const actions = <><Button variant="plain" className="w-16 shrink-0 px-0">Attach</Button><Button variant="plain" className="w-16 shrink-0 px-0">Emoji</Button></>;
    const view = await render(<Composer label="Reply" actions={actions} defaultExpanded={false} onSend={() => {}} />, width);
    const row = view.host.querySelector<HTMLElement>('[data-ouro-part="text-row"]')!;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const apart = () => view.send.getBoundingClientRect().top - row.getBoundingClientRect().bottom;
    if (width === 390) await expect.poll(apart).toBeLessThan(0);
    await userEvent.fill(view.editor, "A long, wrapped reply. ".repeat(6));
    await expect.poll(() => row.getBoundingClientRect().width).toBeGreaterThanOrEqual(12 * rem - 1);
    expect(apart()).toBeGreaterThanOrEqual(0);
    await userEvent.fill(view.editor, "");
    // Two worded buttons leave a word's room beside them on the wider phone only.
    if (width === 390) await expect.poll(apart).toBeLessThan(0);
    else await expect.poll(() => row.getBoundingClientRect().width).toBeGreaterThanOrEqual(12 * rem - 1);
  });

  it("keeps an empty reply on one row beside touch-size icon buttons on a small phone", async () => {
    const icon = <span style={{ display: "inline-block", width: 44, height: 44 }} />;
    const view = await render(<Composer label="Reply" actions={<>{icon}{icon}</>} defaultExpanded={false} onSend={() => {}} />, 336);
    for (const button of view.host.querySelectorAll<HTMLElement>("button")) Object.assign(button.style, { width: "44px", height: "44px", flexShrink: "0" });
    expect(view.frame.getBoundingClientRect().width).toBeCloseTo(288, 0);
    const row = view.host.querySelector<HTMLElement>('[data-ouro-part="text-row"]')!;
    const oneRow = () => view.send.getBoundingClientRect().top < row.getBoundingClientRect().bottom;
    await expect.poll(oneRow).toBe(true);
    await userEvent.fill(view.editor, "A long, wrapped reply. ".repeat(6));
    await expect.poll(oneRow).toBe(false);
    expect(row.scrollWidth).toBeLessThanOrEqual(view.frame.clientWidth);
    await userEvent.fill(view.editor, "");
    await expect.poll(oneRow).toBe(true);
  });

  it("keeps an explicit description alongside the writing keys", async () => {
    const view = await render(<Composer label="Reply" defaultExpanded description="Replies go to the thread" onSend={() => {}} />);
    const descriptions = view.editor.getAttribute("aria-describedby")!.split(" ").map((id) => document.getElementById(id)!.textContent);
    expect(descriptions).toContain("Replies go to the thread");
    expect(descriptions.some((text) => text!.includes("New line"))).toBe(true);
  });

  it("aligns the shortcut keys and hint text on one baseline in both writing modes", async () => {
    Object.defineProperty(navigator, "userAgentData", { configurable: true, value: { platform: "Windows" } });
    Object.defineProperty(navigator, "platform", { configurable: true, value: "Win32" });
    const view = await render(<Composer label="Reply" defaultExpanded onSend={() => {}} />, 600);
    const hint = view.host.querySelector<HTMLElement>("[data-ouro-composer-send-hint]")!;
    const canvas = document.createElement("canvas").getContext("2d")!;
    const baseline = (element: Element) => {
      const style = getComputedStyle(element);
      canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const range = document.createRange();
      range.selectNodeContents(element);
      return range.getBoundingClientRect().top + canvas.measureText(element.textContent!).fontBoundingBoxAscent;
    };
    const check = () => {
      const labels = [...hint.querySelectorAll<HTMLElement>(":scope > span, :scope > kbd > kbd")];
      const positions = labels.map(baseline);
      expect(Math.max(...positions) - Math.min(...positions)).toBeLessThanOrEqual(0.75);
      expect(getComputedStyle(hint).alignItems).toBe("baseline");
    };
    check();
    await userEvent.click(view.host.querySelector<HTMLButtonElement>('[data-ouro-part="expand"]')!);
    check();
  });

  it("uses modifier-send keys in a folded composer configured that way", async () => {
    const view = await render(<Composer label="Reply" defaultExpanded={false} sendOn="mod-enter" onSend={() => {}} />);
    const hint = view.host.querySelector<HTMLElement>("[data-ouro-composer-send-hint]");
    expect(hint).not.toBeNull();
    expect(hint!.textContent).toMatch(/Ctrl|Command/);
    expect(hint!.textContent).not.toContain("Shift");
  });

  it.each(["plain", "rich"] as const)("keeps an empty %s quick reply and its actions on one phone row", async (format) => {
    if (format === "rich") await preloadRichEditor();
    const view = await render(<Composer label="Reply" format={format} defaultExpanded={false} onSend={() => {}} />, 320);
    if (format === "rich") await expect.poll(() => view.host.querySelector("[data-lexical-editor]")).not.toBeNull();
    await expect.poll(() => {
      const text = view.editor.getBoundingClientRect();
      const send = view.send.getBoundingClientRect();
      return Math.abs(text.top + text.height / 2 - send.top - send.height / 2);
    }).toBeLessThanOrEqual(2);
  });

  it.each(["plain", "rich"] as const)("gives a line-broken %s draft its own row without replacing the caret", async (format) => {
    if (format === "rich") await preloadRichEditor();
    const view = await render(<Composer label="Reply" format={format} defaultExpanded={false} onSend={() => {}} />, 480);
    if (format === "rich") await expect.poll(() => view.host.querySelector("[data-lexical-editor]")).not.toBeNull();
    const editor = view.editor;
    await userEvent.click(editor);
    await userEvent.keyboard("One{Shift>}{Enter}{/Shift}Two");
    await expect.poll(() => view.send.getBoundingClientRect().top - editor.getBoundingClientRect().bottom).toBeGreaterThanOrEqual(0);
    expect(view.editor).toBe(editor);
    expect(document.activeElement).toBe(editor);
    await userEvent.keyboard("!");
    expect(format === "plain" ? (editor as HTMLTextAreaElement).value : editor.textContent).toBe(format === "plain" ? "One\nTwo!" : "OneTwo!");
    await userEvent.fill(editor, "One");
    await expect.poll(() => view.send.getBoundingClientRect().top - editor.getBoundingClientRect().bottom).toBeLessThan(0);
    await userEvent.fill(editor, "A long, wrapped reply. ".repeat(12));
    await expect.poll(() => view.send.getBoundingClientRect().top - editor.getBoundingClientRect().bottom).toBeLessThan(0);
  });

  it("keeps main's visible send label and icon without an extra tooltip", async () => {
    const view = await render(<Composer label="Reply" showSendLabel sendLabel="Preview invitation" defaultValue="Draft" onSend={() => {}} />);
    expect(view.send.textContent).toBe("Preview invitation");
    expect(view.send.querySelector("svg")).not.toBeNull();
    await userEvent.hover(view.send);
    expect(document.querySelector('[data-ouro="tooltip"]')).toBeNull();
  });

  it("formats a plain link's selected words and inserts Markdown literally", async () => {
    const handle = createRef<ComposerEditor>();
    const view = await render(<Composer label="Reply" editorRef={handle} defaultValue="A little light" onSend={() => {}} />);
    const editor = view.editor as HTMLTextAreaElement;
    editor.focus();
    editor.setSelectionRange(2, 8);
    await act(async () => handle.current!.format("link"));
    expect(editor.value).toBe("A [little](https://) light");
    expect(editor.value.slice(editor.selectionStart, editor.selectionEnd)).toBe("https://");
    await act(async () => handle.current!.insert("https://example.test", { format: "markdown" }));
    expect(editor.value).toBe("A [little](https://example.test) light");
  });

  it.each([
    ["Open] guide", "Open\\] guide"],
    ["[Open", "\\[Open"],
    ["A\\", "A\\\\"],
  ])("escapes a plain link label's delimiters: %s", async (label, escaped) => {
    const handle = createRef<ComposerEditor>();
    const view = await render(<Composer label="Reply" editorRef={handle} defaultValue={`A ${label} light`} onSend={() => {}} />);
    const editor = view.editor as HTMLTextAreaElement;
    editor.focus();
    editor.setSelectionRange(2, 2 + label.length);
    await act(async () => handle.current!.format("link"));
    expect(editor.value).toBe(`A [${escaped}](https://) light`);
    expect(editor.value.slice(editor.selectionStart, editor.selectionEnd)).toBe("https://");
  });
});

/** A change from formatEdit, applied, with the selection between ‹ and ›. */
const linked = (value: string, start: number, end: number) => {
  const change = formatEdit(value, start, end, "link");
  const next = value.slice(0, change.from) + change.text + value.slice(change.to);
  return `${next.slice(0, change.start)}‹${next.slice(change.start, change.end)}›${next.slice(change.end)}`;
};

describe("Composer shipping plain links", () => {
  it.each([
    ["words, selecting the address to write over", "A ‹little› light", "A [little](‹https://›) light"],
    ["the caret, leaving it where the words go", "A ‹›light", "A [‹›](https://)light"],
    ["an address, to itself", "See ‹https://example.test/a› now", "See [‹https://example.test/a›](https://example.test/a) now"],
    ["an address with brackets", "‹HTTP://example.test/a_(b)›", "[‹HTTP://example.test/a_(b)›](HTTP://example.test/a_%28b%29)"],
    ["an email address", "‹mailto:a@example.test›", "[‹mailto:a@example.test›](mailto:a@example.test)"],
    ["words that start with an address", "‹https://example.test now›", "[https://example.test now](‹https://›)"],
    ["words that end with an address", "‹at https://example.test›", "[at https://example.test](‹https://›)"],
    ["words before a link", "‹A›[b](https://b.test)", "[A](‹https://›)[b](https://b.test)"],
    ["words after a link", "[b](https://b.test)‹A›", "[b](https://b.test)[A](‹https://›)"],
    ["words with a space before them", "A‹ little› light", "A [little](‹https://›) light"],
    ["bold words", "‹**A**› light", "[**A**](‹https://›) light"],
    ["words after an address", "See https://a.test/ and ‹this›", "See https://a.test/ and [this](‹https://›)"],
    ["the caret before an address, under it so the address still works", "‹›https://a.test", "https://a.test\n\n[‹›](https://)"],
    ["a table's first rows, under the table and before its empty lines", "‹| a |\n| - |›\n| b |\n\n", "| a |\n| - |\n| b |\n\n[‹›](https://)\n\n\n"],
    ["words after an escaped bracket", "\\[‹b›](c)", "\\[[b](‹https://›)](c)"],
  ])("links %s", (_, before, after) => {
    const start = before.indexOf("‹");
    expect(linked(before.replace(/[‹›]/g, ""), start, before.indexOf("›") - 1)).toBe(after);
  });

  it.each([
    ["words are selected", "A [‹b›](https://b.test) c"],
    ["caret is among its words", "A [b‹›](https://b.test) c"],
    ["whole is selected", "A ‹[b](https://b.test)› c"],
    ["address is partly selected from its start", "A [b](‹https›://b.test) c"],
    ["address is partly selected to its end", "A [b](https://‹b.test›) c"],
    ["neighbours are selected too", "‹A [b](https://b.test) c›"],
  ])("selects a link's address when its %s, then takes the link off", (_, before) => {
    const start = before.indexOf("‹");
    const value = before.replace(/[‹›]/g, "");
    expect(linked(value, start, before.indexOf("›") - 1)).toBe("A [b](‹https://b.test›) c");
    expect(linked(value, 6, 20)).toBe("A ‹b› c");
  });

  it.each([
    ["a mention among other words", "Ask ‹@[Noor](noor) to› look", "Ask @[Noor](noor) to[‹›](https://) look", "Ask @[Noor](noor) to[](‹https://›) look"],
    ["part of a mention", "Ask @[No‹or](no›or) to look", "Ask @[Noor](noor)[‹›](https://) to look", "Ask @[Noor](noor)[](‹https://›) to look"],
    ["a caret in a picture", "![c‹›at](https://a.test/c_(b).png)", "![cat](https://a.test/c_(b).png)[‹›](https://)", "![cat](https://a.test/c_(b).png)[](‹https://›)"],
    ["two paragraphs", "‹one\n\ntwo\n›three", "one\n\ntwo[‹›](https://)\nthree", "one\n\ntwo[](‹https://›)\nthree"],
    ["two list items", "‹- one\n- two›", "- one\n- two[‹›](https://)", "- one\n- two[](‹https://›)"],
    ["part of some code, taking all of it", "a `b‹c›]` d", "a [`bc]`](‹https://›) d", "a ‹`bc]`› d"],
    ["a link with brackets in its words", "‹[a [b [c]] d](https://b.test)›", "[a [b [c]] d](‹https://b.test›)", "‹a [b [c]] d›"],
    ["a link with a bracket in code in its words", "‹[a `]` c](https://b.test)›", "[a `]` c](‹https://b.test›)", "‹a `]` c›"],
    ["words on two lines", "‹one\ntwo›", "[one\ntwo](‹https://›)", "‹one\ntwo›"],
    ["words with brackets", "‹a [b] \\›", "[a \\[b\\] \\\\](‹https://›)", "‹a [b] \\›"],
    ["a link with a title", '‹[b](https://b.test "Home")›', '[b](‹https://b.test› "Home")', "‹b›"],
    ["a link with a title in single quotes", "‹[b]( https://b.test 'Home' )›", "[b]( ‹https://b.test› 'Home' )", "‹b›"],
    ["a link whose address has brackets", "[‹b›](https://a.test/a_(b))", "[b](‹https://a.test/a_(b)›)", "‹b›"],
    ["a link whose words are its address", "‹[https://a.test](https://a.test)›", "[https://a.test](‹https://a.test›)", "‹https://a.test›"],
    ["a link whose words end with its address", "[ho‹›me](me)", "[home](‹me›)", "‹home›"],
    ["a link after an @ that is no mention", "@[‹b›](https://b.test)", "@[b](‹https://b.test›)", "@‹b›"],
    ["a link after an escaped exclamation mark", "\\![‹b›](https://b.test)", "\\![b](‹https://b.test›)", "\\!‹b›"],
  ])("changes %s once, then moves on with a second press", (_, before, once, twice) => {
    const press = (marked: string) => linked(marked.replace(/[‹›]/g, ""), marked.indexOf("‹"), marked.indexOf("›") - 1);
    expect(press(before)).toBe(once);
    expect(press(once)).toBe(twice);
  });

  it.each([
    ["a mention", "Ask @[Noor](noor)"],
    ["a picture", "![cat](https://a.test/c.png)"],
    ["two paragraphs", "one\n\ntwo"],
    ["two list items", "- one\n- two"],
    ["a link with brackets in its words", "[a [b] c](https://b.test)"],
    ["code with a bracket", "a `]` b"],
    ["part of a heading and the line after it", "# Ti‹tle\nbody›"],
    ["a heading and the line after it", "# Title\nbody"],
    ["words and the code block after them", "one\n```\ntwo\n```"],
    ["words around a rule", "one\n---\ntwo"],
    ["words and a quote with no space after its mark", "one\n>two"],
    ["a list item with its marker", "- one"],
    ["words inside a heading", "# A ‹title›"],
    ["words and a code block", "one\n\n```\ntwo\n```"],
    ["words and a code block with more under it", "‹one\n\n```\ntwo\n```›\nthree"],
    ["words to just after a list marker", "‹one\n- ›two"],
    ["words to just after a number", "‹one\n1. ›two\n2. three"],
    ["words to just after a heading's mark", "‹one\n# ›two"],
    ["words and a rule", "one\n\n---"],
    ["a table", "| a | b |\n| - | - |\n| c | d |"],
    ["the caret before a list marker", "‹›- one"],
    ["words in a code block", "```\n‹one›\ntwo\n```\nthree"],
    ["code in one list item of two", "- one\n\n  ```\n  ‹two›\n  ```\n- three"],
    ["an escaped star", "2 \\* 3"],
    ["an escaped bracket", "2 \\[ 3"],
    ["code between two backticks", "``a `] b``"],
    ["part of some bold words", "**a ‹b** c›"],
    ["the caret in an address", "https://a.‹›test/ now"],
    ["words with an address in them", "see https://a.test/ now"],
    ["the caret in a code block's title", '```js title="a.js"‹›\nlet a;\n```\nSee this'],
    ["a word in a code block's title", "```js ‹title›\nlet a;\n```"],
    ["the caret in the title of a quote's code", "> a\n> ```js x‹›"],
    ["a word in a cell its table has no column for", "| a |\n| - |\n| b | ‹c› |"],
  ])("sends %s as it read before, with a link in it", async (_, marked) => {
    const before = marked.replace(/[‹›]/g, "");
    const start = marked.includes("‹") ? marked.indexOf("‹") : 0;
    const end = marked.includes("›") ? marked.indexOf("›") - 1 : before.length;
    const { from, to, text } = formatEdit(before, start, end, "link");
    const after = (before.slice(0, from) + text + before.slice(to)).replace("[](https://)", "[∎](https://c.test/)").replace("(https://)", "(https://c.test/)");
    const { host } = await render(<><div><Markdown>{before}</Markdown></div><div><Markdown>{after}</Markdown></div></>);
    // Each block's kind and words, without what a link adds for screen readers and before its icon, and the new link's own words.
    const [was, is] = [...host.children].map((sent) =>
      [...sent.querySelectorAll("h1, h2, h3, h4, h5, h6, p, li, blockquote, pre, hr, th, td")]
        .map((block) => `${block.tagName} ${block.textContent!.replaceAll(" (opens in a new tab)", "").replaceAll("\u2060", "").replace("∎", "").trim()}`)
        .filter((block) => block !== "P "),
    );
    expect(is).toEqual(was);
    expect(host.lastElementChild!.querySelector('a[href^="https://b.test"], a[href="https://c.test/"]')).not.toBeNull();
  });

  it.each([
    ["words and a code block", "‹one\n\n```\ntwo\n```›"],
    ["a code block with a line under it", "‹```\ntwo\n```›\nthree"],
    ["a code block with an empty line under it", "‹```\ntwo\n```›\n\nthree"],
    ["words in a code block", "```\n‹one›\ntwo\n```\nthree"],
    ["words to just after a list marker", "‹one\n- ›two"],
    ["a rule", "‹---›"],
    ["a table and an empty line", "‹| a |\n| - |\n| b |›\n"],
    ["an escaped star", "‹2 \\* 3›"],
    ["a backslash among words", "‹A\\B›"],
    ["code between two backticks", "‹``a `] b``›"],
    ["words with a space after them", "‹one ›two"],
  ])("gives back %s on the third press at most", (_, marked) => {
    const before = marked.replace(/[‹›]/g, "");
    let now = marked;
    const press = () => (now = linked(now.replace(/[‹›]/g, ""), now.indexOf("‹"), now.indexOf("›") - 1));
    expect(press()).toContain("](");
    expect(press().replace(/[‹›]/g, "").replace("[](https://)", "").trim()).not.toBe("");
    if (now.includes("](")) press();
    expect(now.replace(/[‹›]/g, "")).toBe(before);
  });

  it("keeps an empty line a person wrote around an empty link", () => {
    expect(linked("one\n\n[](https://)\n\ntwo", 8, 16)).toBe("one\n\n‹›\n\ntwo");
  });

  it("takes out an empty link above a code block that never closes, and keeps the lines around it", () => {
    expect(linked("one\n\n[](https://)\n```\ncode", 8, 16)).toBe("one\n\n‹›\n```\ncode");
    // With the link and its lines gone, only the open code block is left, so no place takes a link.
    expect(linked("\n\n[](https://)\n```\ncode", 5, 13)).toBe("\n\n‹›\n```\ncode");
  });

  it("keeps a link's words, and the empty line over them, once it is gone", () => {
    expect(linked("```\ntwo\n```\n\n[b](https://b.test)", 17, 31)).toBe("```\ntwo\n```\n\n‹b›");
  });

  it("keeps the escapes a link's words need once it is gone", () => {
    expect(linked("[\\\\*a*](https://a.test)", 8, 22)).toBe("‹\\\\*a*›");
    expect(linked("[\\[a\\]](https://a.test)(b)", 8, 22)).toBe("‹\\[a\\]›(b)");
  });

  it("changes nothing in a code block that never closes, where no link works", () => {
    expect(linked("```\none two", 4, 7)).toBe("```\n‹one› two");
    expect(linked("```\na[0](b)", 8, 8)).toBe("```\na[0]‹›(b)");
  });

  it.each([
    ["the caret in a template string", "```js\nconst url = `/users/${‹›id}`;"],
    ["the caret in a mention", "```\n@[No‹›or](noor)"],
    ["the caret after its language", "Use this:\n```sh ‹›"],
    ["the caret in a picture", "```\n![c‹›at](https://a.test/c.png)"],
    ["a selection that ends in a line break", "```\n‹one\n›two"],
    ["a selection with spaces at its ends", "```\none‹ two ›three"],
  ])("keeps the selection where no link works, with %s", (_, marked) => {
    expect(linked(marked.replace(/[‹›]/g, ""), marked.indexOf("‹"), marked.indexOf("›") - 1)).toBe(marked);
  });

  it.each([
    ["a code block and the line under it", "```js\nconst tags = [\n```\nThe docs‹›](https://d.test) say so", "```js\nconst tags = [\n```\nThe docs[‹›](https://)](https://d.test) say so"],
    ["two paragraphs", "[one\n\ntwo‹›](https://b.test)", "[one\n\ntwo[‹›](https://)](https://b.test)"],
  ])("takes no bracket or address away when brackets pair across %s", (_, before, once) => {
    const press = (marked: string) => linked(marked.replace(/[‹›]/g, ""), marked.indexOf("‹"), marked.indexOf("›") - 1);
    expect(press(before)).toBe(once);
    expect(press(once)).toBe(once.replace("‹›", "").replace("(https://)", "(‹https://›)"));
    expect(press(press(once))).toBe(before);
  });

  it("edits a real link between brackets that pair across blocks", () => {
    expect(linked("```\n[\n```\n[a](https://a.test) b](https://b.test)", 11, 11)).toBe("```\n[\n```\n[a](‹https://a.test›) b](https://b.test)");
  });

  it("adds no step to Undo, keeps Redo and reports no input when it only selects a link's address", async () => {
    const handle = createRef<ComposerEditor>();
    const draft = "[a](https://a.test) b";
    const view = await render(<><Composer label="Reply" editorRef={handle} defaultValue={draft} onSend={() => {}} /><button type="button">Elsewhere</button></>);
    const editor = view.editor as HTMLTextAreaElement;
    const selectAddress = async () => {
      editor.setSelectionRange(2, 2);
      view.host.querySelector<HTMLButtonElement>(":scope > button")!.focus();
      await act(async () => handle.current!.format("link"));
      expect(document.activeElement).toBe(editor);
      expect(editor.value.slice(editor.selectionStart, editor.selectionEnd)).toBe("https://a.test");
    };
    await act(async () => editor.focus());
    editor.setSelectionRange(draft.length, draft.length);
    await act(async () => handle.current!.insert(" more"));
    let inputs = 0;
    editor.addEventListener("input", () => (inputs += 1));
    await selectAddress();
    expect(inputs).toBe(0);
    await act(async () => void document.execCommand("undo"));
    expect(editor.value).toBe(draft);
    await selectAddress();
    await act(async () => void document.execCommand("redo"));
    expect(editor.value).toBe(`${draft} more`);
  });

  it("leaves the page where it is when it only selects a link's address", async () => {
    const handle = createRef<ComposerEditor>();
    const view = await render(<><Composer label="Reply" editorRef={handle} defaultValue="[a](https://a.test) b" onSend={() => {}} /><div style={{ height: "4000px" }} /><button type="button">Elsewhere</button></>);
    const editor = view.editor as HTMLTextAreaElement;
    editor.setSelectionRange(2, 2);
    view.host.querySelector<HTMLButtonElement>(":scope > button")!.focus({ preventScroll: true });
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" });
    await expect.poll(() => editor.getBoundingClientRect().bottom).toBeLessThan(0);
    const scrolled = window.scrollY;
    await act(async () => handle.current!.format("link"));
    expect(document.activeElement).toBe(editor);
    expect(window.scrollY).toBe(scrolled);
  });

  it.each([
    ["the caret in a call", "```js\nhandlers[0]‹›(event);\n```\nCheck this?", "```js\nhandlers[0](event);\n```\n\n[‹›](https://)\n\nCheck this?"],
    ["a selected Markdown link", "~~~\n‹[docs](https://d.test)›\n~~~", "~~~\n[docs](https://d.test)\n~~~\n\n[‹›](https://)"],
    ["a selected link in a block with words under it", "~~~\n‹[docs](https://d.test)›\n~~~\nthree", "~~~\n[docs](https://d.test)\n~~~\n\n[‹›](https://)\n\nthree"],
    ["the caret in code whose last line ends in spaces", "```\na[0]‹›(b)\n```  \nthree", "```\na[0](b)\n```  \n\n[‹›](https://)\n\nthree"],
    ["the caret in a quote's code", "> ```\n> a[0]‹›(b)\n> ```\nthree", "> ```\n> a[0](b)\n> ```\n\n[‹›](https://)\n\nthree"],
    ["a link under it whose words are a private-use character", "```\na[‹›0](b)\n```\n[\uE000](https://d.test)", "```\na[0](b)\n```\n\n[‹›](https://)\n\n[\uE000](https://d.test)"],
    ["a whole block with a link in it", "‹~~~\n[docs](https://d.test)\n~~~›", "~~~\n[docs](https://d.test)\n~~~\n\n[‹›](https://)"],
    ["the caret in inline code", "``a ` [b‹›](https://b.test)`` c", "``a ` [b](https://b.test)`` c[‹›](https://)"],
    ["a mention in code", "```\n@[No‹›or](noor)\n```", "```\n@[Noor](noor)\n```\n\n[‹›](https://)"],
  ])("leaves code that looks like a link as it is, with %s, and puts the link after it", (_, before, once) => {
    const press = (marked: string) => linked(marked.replace(/[‹›]/g, ""), marked.indexOf("‹"), marked.indexOf("›") - 1);
    expect(press(before)).toBe(once);
    expect(press(once)).toBe(once.replace("‹›", "").replace(/\(https:\/\/\)(?!.*\(https:\/\/\))/, "(‹https://›)"));
    expect(press(press(once)).replace(/[‹›]/g, "")).toBe(before.replace(/[‹›]/g, ""));
  });

  it("edits a real link beside code that looks like one", () => {
    expect(linked("```\na[0](b)\n```\n[c](https://c.test)", 0, 35)).toBe("```\na[0](b)\n```\n[c](‹https://c.test›)");
    expect(linked("```\na[0](b)\n```\n[c](https://c.test)", 20, 34)).toBe("```\na[0](b)\n```\n‹c›");
  });

  it("edits the link the selection is in, and takes the escapes off its words", () => {
    const value = "[a](https://a.test) [b\\]\\\\](https://b.test)";
    const address = value.indexOf("https://b.test");
    expect(linked(value, address - 3, address - 3)).toBe("[a](https://a.test) [b\\]\\\\](‹https://b.test›)");
    expect(linked(value, address, address + 14)).toBe("[a](https://a.test) ‹b]\\›");
  });
});

describe("Composer shipping resize and suggestions", () => {
  it("names the resize action on hover without covering a toolbar control", async () => {
    const view = await render(<Composer label="Reply" resizable resizeLabel="Resize the reply box" defaultExpanded toolbar={<Button variant="plain">Bold</Button>} onSend={() => {}} />);
    const button = view.host.querySelector<HTMLButtonElement>("[data-ouro-composer-toolbar] button")!;
    const rect = button.getBoundingClientRect();
    expect(document.elementFromPoint(rect.left + rect.width / 2, rect.top + 1)?.closest("button")).toBe(button);
    const grip = view.host.querySelector<HTMLElement>('[data-slot="composer-resize-grip"]')!;
    expect(grip.getBoundingClientRect().width).toBeGreaterThan(0);
    expect(getComputedStyle(grip).pointerEvents).toBe("none");
    await userEvent.hover(view.host.querySelector<HTMLElement>('[data-ouro-part="resize-edge"]')!);
    await expect.poll(() => document.querySelector('[data-ouro="tooltip"]')?.textContent).toBe("Resize the reply box");
    await expect.poll(() => {
      const tip = document.querySelector('[data-ouro="tooltip"]')!.getBoundingClientRect();
      return tip.height > 0 && (tip.bottom <= rect.top || tip.top >= rect.bottom || tip.right <= rect.left || tip.left >= rect.right);
    }).toBe(true);
  });

  it("keeps main's whole-frame ceiling with the toolbar and action row included", async () => {
    const view = await render(<Composer label="Reply" resizable defaultExpanded expandedRows={2} context="Draft invitation" toolbar={<Button variant="plain">Bold</Button>} tallest={() => 320} onSend={() => {}} />);
    view.host.querySelector<HTMLElement>('[data-ouro-part="resize-edge"]')!.focus();
    await userEvent.keyboard("{End}");
    await expect.poll(() => view.frame.getBoundingClientRect().height).toBeLessThanOrEqual(320);
    expect(view.frame.getBoundingClientRect().height).toBeGreaterThan(320 - parseFloat(getComputedStyle(view.editor).lineHeight) - 1);
  });

  it.each(["plain", "rich"] as const)("keeps short suggestions beside the caret in a narrow %s reply without a nested frame", async (format) => {
    if (format === "rich") await preloadRichEditor();
    const view = await render(
      <Autocomplete triggers={[{ char: "@", label: "People", items: [{ value: "peer", label: "Peer" }] }]}>
        <Composer label="Reply" format={format} defaultExpanded={false} onSend={() => {}} />
      </Autocomplete>,
      320,
    );
    if (format === "rich") await expect.poll(() => view.host.querySelector("[data-lexical-editor]")).not.toBeNull();
    await userEvent.click(view.editor);
    await userEvent.keyboard("Hello @pe");
    await expect.poll(() => document.querySelector('[data-ouro="autocomplete"] [role="option"]')?.textContent).toContain("Peer");
    const popup = document.querySelector<HTMLElement>('[data-ouro="autocomplete"]')!;
    const caret = () => {
      const style = getComputedStyle(view.editor);
      const canvas = document.createElement("canvas").getContext("2d")!;
      canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const box = view.editor.getBoundingClientRect();
      const middle = box.top + box.height / 2;
      const half = parseFloat(style.lineHeight) / 2;
      return { x: box.left + parseFloat(style.paddingLeft) + canvas.measureText("Hello @pe").width, top: middle - half, bottom: middle + half };
    };
    await expect.poll(() => {
      const at = popup.getBoundingClientRect();
      const { x, top, bottom } = caret();
      return at.left <= x && at.right >= x && Math.max(at.top - bottom, top - at.bottom) <= 24;
    }).toBe(true);
    const { left } = popup.getBoundingClientRect();
    await userEvent.keyboard("{Backspace>9/}@pe");
    // The list moves back with the trigger, so it follows the caret and not the frame.
    await expect.poll(() => left - (document.querySelector('[data-ouro="autocomplete"]')?.getBoundingClientRect().left ?? left)).toBeGreaterThan(20);
    expect(document.querySelector('[data-ouro="autocomplete"]')!.getBoundingClientRect().width).toBeLessThanOrEqual(view.frame.getBoundingClientRect().width);
    expect(getComputedStyle(view.editor).borderTopWidth).toBe("0px");
    expect(view.host.querySelectorAll("[data-ouro-composer-frame]")).toHaveLength(1);
    expect(document.activeElement).toBe(view.editor);
  });
});
