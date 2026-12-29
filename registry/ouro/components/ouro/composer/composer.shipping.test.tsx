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
    const actions = <><Button variant="plain">Attach</Button><Button variant="plain">Emoji</Button></>;
    const view = await render(<Composer label="Reply" actions={actions} defaultExpanded={false} onSend={() => {}} />, width);
    const row = view.host.querySelector<HTMLElement>('[data-ouro-part="text-row"]')!;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const apart = () => view.send.getBoundingClientRect().top - row.getBoundingClientRect().bottom;
    await userEvent.fill(view.editor, "A long, wrapped reply. ".repeat(6));
    await expect.poll(() => row.getBoundingClientRect().width).toBeGreaterThanOrEqual(12 * rem - 1);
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
    ["A\\B", "A\\\\B"],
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
  ])("sends %s as it read before, with a link in it", async (_, before) => {
    const { from, to, text } = formatEdit(before, 0, before.length, "link");
    const linkedText = (before.slice(0, from) + text + before.slice(to)).replace("[](https://)", "[more](https://c.test)").replace("(https://)", "(https://c.test)");
    const { host } = await render(<><div><Markdown>{before}</Markdown></div><div><Markdown>{linkedText}</Markdown></div></>);
    const [was, is] = [...host.children].map((sent) => sent.textContent!.trim());
    expect(is!.replace(/more$/, "")).toBe(was);
    expect(host.lastElementChild!.querySelector("a")).not.toBeNull();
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
