import { type ReactNode } from "react";
import { createRoot, hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { Markdown } from "@/registry/ouro/components/ouro/markdown/markdown";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
let mounted: Element[] = [];

async function render(node: ReactNode, width = 560) {
  const host = document.createElement("div");
  host.style.width = `${width}px`;
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return {
    host,
    rerender: (next: ReactNode) => act(async () => root.render(next)),
    get root() {
      return host.querySelector<HTMLElement>('[data-ouro="markdown"]')!;
    },
    parts(name: string) {
      return [...host.querySelectorAll<HTMLElement>(`[data-slot="markdown-${name}"]`)];
    },
  };
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const node of mounted) node.remove();
  mounted = [];
});

const said = () => warn.mock.calls.map((call: unknown[]) => String(call[0]));

const reply = [
  "# Dinners",
  "",
  "Three, **all quick**, *two* in the ~~same~~ oven. Use `recipes list`.",
  "",
  "## Steps",
  "",
  "3. Chop",
  "4. Fry",
  "   - slowly",
  "",
  "> Skip mushrooms.",
  "",
  "---",
  "",
  "| Dinner | Time |",
  "|--|--:|",
  "| **Dal** | 30 min |",
  "",
  "```sh",
  "recipes scale dal",
  "```",
].join("\n");

describe("Markdown", () => {
  it("draws headings, paragraphs, lists, quotes, rules, a table and code with Ouro's parts", async () => {
    const view = await render(<Markdown>{reply}</Markdown>);
    const [h1, h2] = view.parts("heading");
    expect([h1!.tagName, h1!.getAttribute("data-ouro"), h1!.textContent]).toEqual(["H3", "heading", "Dinners"]);
    expect([h2!.tagName, h2!.textContent]).toEqual(["H4", "Steps"]);
    // `#` is a step above the text; deeper headings are the text's size.
    expect(Number.parseFloat(getComputedStyle(h1!).fontSize)).toBeGreaterThan(Number.parseFloat(getComputedStyle(h2!).fontSize));
    const paragraph = view.parts("paragraph")[0]!;
    expect(paragraph.querySelector("br")).toBeNull();
    expect(paragraph.textContent).toBe("Three, all quick, two in the same oven. Use recipes list.");
    expect(view.parts("strong")[0]!.tagName).toBe("STRONG");
    expect(getComputedStyle(view.parts("strong")[0]!).fontWeight).toBe("600");
    expect(getComputedStyle(view.parts("em")[0]!).fontStyle).toBe("italic");
    expect(getComputedStyle(view.parts("del")[0]!).textDecorationLine).toBe("line-through");
    expect(getComputedStyle(view.parts("code-span")[0]!).fontFamily).toBe(getComputedStyle(view.parts("code")[0]!.querySelector("code, pre")!).fontFamily);
    const [ordered, nested] = view.parts("list");
    expect([ordered!.tagName, ordered!.getAttribute("start"), getComputedStyle(ordered!).listStyleType]).toEqual(["OL", "3", "decimal"]);
    expect(view.root.querySelectorAll("ol[start]")).toHaveLength(1);
    expect([nested!.tagName, getComputedStyle(nested!).listStyleType, nested!.parentElement!.getAttribute("data-slot")]).toEqual(["UL", "disc", "markdown-item"]);
    expect(view.parts("item").map((item) => item.firstElementChild!.textContent)).toEqual(["Chop", "Fry", "slowly"]);
    // Each item draws its number or bullet.
    for (const item of view.parts("item")) expect(getComputedStyle(item).display).toBe("list-item");
    expect(getComputedStyle(view.parts("item")[0]!, "::marker").content).not.toBe("none");
    // An item's second block sits half a line below its first.
    const fry = view.parts("item")[1]!;
    expect(Number.parseFloat(getComputedStyle(fry.children[1]!).marginTop)).toBeCloseTo(Number.parseFloat(getComputedStyle(fry).fontSize) * 0.5, 0);
    expect(view.parts("quote")[0]!.tagName).toBe("BLOCKQUOTE");
    expect(view.parts("rule")[0]!.tagName).toBe("HR");
    // The table is Ouro's Table, named by its headers, with each cell's marks.
    await expect.element(page.getByRole("table", { name: "Dinner, Time" })).toBeVisible();
    expect(view.parts("table")).toHaveLength(1);
    // Its first column names each row, as Table's does.
    expect(page.getByRole("rowheader", { name: "Dal" }).element().querySelector("strong")).not.toBeNull();
    // Code is a CodeBlock with Copy.
    const code = view.parts("code")[0]!;
    expect(code.getAttribute("data-ouro")).toBe("code-block");
    expect(code.getAttribute("data-language")).toBe("sh");
    expect(code.textContent).toContain("recipes scale dal");
    expect(code.querySelector("button")).not.toBeNull();
    // A list from 1 needs no start; a table's headers name it by their words alone.
    await view.rerender(<Markdown>{"1. a\n2. b\n\n| `x` | **y** z |\n|--|--|\n| 1 | 2 |"}</Markdown>);
    expect(view.parts("list")[0]!.hasAttribute("start")).toBe(false);
    await expect.element(page.getByRole("table", { name: "x, y z" })).toBeInTheDocument();
    // A `#` is one below the section: headingLevel sets it, and depth never passes 6.
    await view.rerender(<Markdown headingLevel={5}>{"# One\n\n## Two\n\n### Three"}</Markdown>);
    expect(view.parts("heading").map((heading) => heading.tagName)).toEqual(["H5", "H6", "H6"]);
    // Code with no language is plain code.
    await view.rerender(<Markdown>{"```\nplain\n```"}</Markdown>);
    expect(view.parts("code")[0]!.textContent).toContain("plain");
    expect(view.parts("code")[0]!.getAttribute("data-language")).toBeNull();
    // A line break in a paragraph stays a line break.
    await view.rerender(<Markdown>{"Line one\nline two"}</Markdown>);
    expect(view.parts("paragraph")[0]!.innerHTML).toBe("Line one<br>line two");
    await view.rerender(<Markdown>{"plain words"}</Markdown>);
    expect(view.root.childElementCount).toBe(1);
  });

  it("opens a link in a new tab, a mail link in place, and shows links as words with links off", async () => {
    const view = await render(<Markdown>{"See [the recipe](https://example.com/dal), https://example.com/x and [mail](mailto:ana@example.com)."}</Markdown>);
    const [recipe, bare, mail] = view.parts("link");
    expect(recipe!.getAttribute("href")).toBe("https://example.com/dal");
    expect(recipe!.getAttribute("target")).toBe("_blank");
    expect(recipe!.getAttribute("rel")).toContain("noopener");
    expect(recipe!.getAttribute("data-ouro-control")).toBe("markdown");
    expect(recipe!.getAttribute("data-ouro-part")).toBe("link");
    expect(bare!.getAttribute("href")).toBe("https://example.com/x");
    expect([mail!.getAttribute("href"), mail!.getAttribute("target")]).toEqual(["mailto:ana@example.com", null]);
    await view.rerender(<Markdown links={false}>{"See [the recipe](https://example.com/dal) and https://example.com/x."}</Markdown>);
    expect(view.root.querySelector("a")).toBeNull();
    expect(view.parts("paragraph")[0]!.textContent).toBe("See the recipe and https://example.com/x.");
  });

  it("hands a clicked link to onLinkClick and cancels the navigation", async () => {
    const opened: string[] = [];
    const view = await render(<Markdown onLinkClick={(href) => opened.push(href)}>{"See [the recipe](https://example.com/dal)."}</Markdown>);
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    view.parts("link")[0]!.dispatchEvent(click);
    expect(opened).toEqual(["https://example.com/dal"]);
    expect(click.defaultPrevented).toBe(true);
  });

  it("shows raw HTML, unsafe links and images as words, and fetches nothing", async () => {
    const fetched: string[] = [];
    const observer = new PerformanceObserver((list) => fetched.push(...list.getEntries().map((entry) => entry.name)));
    observer.observe({ type: "resource", buffered: false });
    try {
      const view = await render(
        <Markdown>{'<img src="https://example.com/a.png"> <script>window.ran = 1</script> [go](javascript:window.ran=2) ![a dal](https://example.com/dal.png)'}</Markdown>,
      );
      expect(view.root.querySelector("img, script, iframe")).toBeNull();
      const words = view.parts("paragraph")[0]!.cloneNode(true) as HTMLElement;
      for (const link of words.querySelectorAll("a")) link.remove();
      expect(words.textContent).toBe('<img src="https://example.com/a.png"> <script>window.ran = 1</script> go ');
      expect((window as { ran?: number }).ran).toBeUndefined();
      const links = view.parts("link");
      expect(links.map((link) => [link.querySelector('[data-slot="link-text"]')!.firstChild!.textContent, link.getAttribute("href")])).toEqual([["a dal", "https://example.com/dal.png"]]);
      await act(async () => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))));
      expect(fetched.filter((name) => name.includes("example.com"))).toEqual([]);
    } finally {
      observer.disconnect();
    }
  });

  it("stays steady while it streams, and gives code its Copy once the fence closes", async () => {
    const view = await render(<Markdown streaming>{"Three **quick"}</Markdown>);
    expect(view.root.getAttribute("aria-busy")).toBe("true");
    // The open mark stays out of the words until it closes, so they are already where the bold ones will be.
    expect(view.parts("paragraph")[0]!.textContent).toBe("Three quick");
    expect(view.parts("strong")).toEqual([]);
    await view.rerender(<Markdown streaming>{"Three **quick** ones:\n\n```sh\nrecipes sc"}</Markdown>);
    expect(view.parts("strong")[0]!.textContent).toBe("quick");
    const code = view.parts("code")[0]!;
    expect(code.textContent).toContain("recipes sc");
    expect(code.querySelector("button")).toBeNull();
    await view.rerender(<Markdown streaming>{"Three **quick** ones:\n\n```sh\nrecipes scale dal\n```\n"}</Markdown>);
    expect(view.parts("code")[0]!.querySelector("button")).not.toBeNull();
    // The same element carries on as more arrives, so the reader's place holds.
    const first = view.parts("paragraph")[0];
    await view.rerender(<Markdown>{"Three **quick** ones:\n\n```sh\nrecipes scale dal\n```\n\nDone."}</Markdown>);
    expect(view.parts("paragraph")[0]).toBe(first);
    expect(view.root.hasAttribute("aria-busy")).toBe(false);
    // An open fence when the reply ends still has its Copy.
    await view.rerender(<Markdown>{"```sh\nrecipes"}</Markdown>);
    expect(view.parts("code")[0]!.querySelector("button")).not.toBeNull();
  });

  it("keeps a streaming code block's code where it is when the copy button arrives", async () => {
    const view = await render(<Markdown streaming>{"```sh\nrecipes"}</Markdown>);
    const code = () => view.parts("code")[0]!.querySelector("pre")!;
    const open = code().getBoundingClientRect().top;
    expect(view.parts("code")[0]!.querySelector("button")).toBeNull();
    await view.rerender(<Markdown streaming>{"```sh\nrecipes\n```\n"}</Markdown>);
    expect(view.parts("code")[0]!.querySelector("button")).not.toBeNull();
    expect(code().getBoundingClientRect().top).toBe(open);
  });

  it("shows a streaming table's rows as they arrive without moving its header, and keeps its columns once the reply ends", async () => {
    const reply = "Three dinners:\n\n| Dinner | Time | Oven |\n|:--|--:|:-:|\n| Roast squash with feta and thyme | 35 min | 200°C |\n| Dal | 30 min | no |\n\nDone.";
    const from = reply.indexOf("| Roast");
    // Wide enough that a table laid out from its rows would share out the room by what each column holds.
    const view = await render(<Markdown streaming>{reply.slice(0, from)}</Markdown>, 900);
    const headerAt = () => [...view.host.querySelectorAll("thead th")].map((cell) => JSON.stringify(cell.getBoundingClientRect()));
    const header = headerAt();
    expect(header).toHaveLength(3);
    let rowsWhileStreaming = 0;
    for (let length = from + 4; length < reply.length; length += 4) {
      await view.rerender(<Markdown streaming>{reply.slice(0, length)}</Markdown>);
      expect(headerAt(), reply.slice(0, length)).toEqual(header);
      rowsWhileStreaming = Math.max(rowsWhileStreaming, view.host.querySelectorAll("tbody tr").length);
    }
    expect(rowsWhileStreaming).toBe(2);
    await view.rerender(<Markdown>{reply}</Markdown>);
    expect(headerAt()).toEqual(header);
    // On a narrow reply its columns keep their least width, 6rem each, and the table scrolls sideways.
    const narrow = await render(<Markdown streaming>{reply.slice(0, from)}</Markdown>, 200);
    expect(narrow.host.querySelector("table")!.getBoundingClientRect().width).toBeGreaterThanOrEqual(3 * 96 - 1);
    // A table in a reply that did not stream when it first drew keeps its own layout.
    const finished = await render(<Markdown>{reply}</Markdown>);
    expect(getComputedStyle(finished.host.querySelector("table")!).tableLayout).toBe("auto");
  });

  it("keeps a link's words where they are while its address arrives", async () => {
    /** Where `words` start on screen, in whichever text node of `paragraph` holds them. */
    const leftOf = (paragraph: Element, words: string) => {
      const walker = document.createTreeWalker(paragraph, NodeFilter.SHOW_TEXT);
      let node = walker.nextNode();
      while (node !== null && !node.textContent!.includes(words)) node = walker.nextNode();
      const range = document.createRange();
      range.setStart(node!, node!.textContent!.indexOf(words));
      range.setEnd(node!, node!.textContent!.indexOf(words) + words.length);
      return range.getBoundingClientRect().left;
    };
    const view = await render(<Markdown streaming>{"Leek tart, from the [recipe you sa"}</Markdown>);
    expect(view.parts("paragraph")[0]!.textContent).toBe("Leek tart, from the recipe you sa");
    const left = leftOf(view.parts("paragraph")[0]!, "recipe");
    await view.rerender(<Markdown streaming>{"Leek tart, from the [recipe you saved](https://example.com/rec"}</Markdown>);
    expect(view.parts("paragraph")[0]!.textContent).toBe("Leek tart, from the recipe you saved");
    expect(view.root.querySelectorAll("a")).toHaveLength(0);
    await view.rerender(<Markdown streaming>{"Leek tart, from the [recipe you saved](https://example.com/recipes)"}</Markdown>);
    expect(view.root.querySelector("a")!.getAttribute("href")).toBe("https://example.com/recipes");
    expect(Math.abs(leftOf(view.root.querySelector("a")!, "recipe") - left)).toBeLessThan(1);
  });

  it("takes the size of the text around it", async () => {
    const view = await render(
      <div style={{ fontSize: "19px" }}>
        <Markdown>{"Words and `code`.\n\n- an item"}</Markdown>
      </div>,
    );
    expect(getComputedStyle(view.parts("paragraph")[0]!).fontSize).toBe("19px");
    expect(getComputedStyle(view.parts("item")[0]!).fontSize).toBe("19px");
    expect(Number.parseFloat(getComputedStyle(view.parts("code-span")[0]!).fontSize)).toBeCloseTo(19 * 0.875, 1);
  });

  it("spaces a list item's blocks by position, so its first block touches the item and a later one sits half a line below", async () => {
    const view = await render(<Markdown>{"- first block\n\n  second block\n\n  - nested"}</Markdown>);
    const [first, second] = [...view.parts("item")[0]!.children] as HTMLElement[];
    expect(getComputedStyle(first!).marginTop).toBe("0px");
    expect(Number.parseFloat(getComputedStyle(second!).marginTop)).toBeGreaterThan(0);
  });

  it("wraps only a table column whose text runs long, so a short table takes only the width it needs", async () => {
    const view = await render(<Markdown>{`| Dinner | Notes |\n|--|--|\n| Dal | ${"Rinse the lentils first, then cook them slowly with the onions."} |`}</Markdown>, 480);
    const [dinner, notes] = [...view.root.querySelectorAll("tbody tr:first-child > *")] as HTMLElement[];
    expect(getComputedStyle(dinner!).whiteSpace).toBe("nowrap");
    expect(getComputedStyle(notes!).whiteSpace).toBe("normal");
    const scroller = view.root.querySelector("table")!.parentElement!;
    expect(scroller.scrollWidth).toBeLessThanOrEqual(scroller.clientWidth);
    // Over 32 characters is long.
    await view.rerender(<Markdown>{`| A | B |\n|--|--|\n| ${"x".repeat(32)} | ${"y".repeat(33)} |\n| x | y |`}</Markdown>);
    const [short, long] = [...view.root.querySelectorAll("tbody tr:first-child > *")] as HTMLElement[];
    expect([getComputedStyle(short!).whiteSpace, getComputedStyle(long!).whiteSpace]).toEqual(["nowrap", "normal"]);
  });

  it("keeps a long word and a wide table inside its width", async () => {
    const view = await render(
      <Markdown>{`${"a".repeat(200)} https://example.com/${"b".repeat(150)}\n\n| ${Array.from({ length: 8 }, (_, i) => `Column ${i}`).join(" | ")} |\n|${"--|".repeat(8)}\n| ${Array.from({ length: 8 }, () => "some words here").join(" | ")} |`}</Markdown>,
      320,
    );
    expect(view.root.getBoundingClientRect().width).toBeLessThanOrEqual(320);
    expect(view.parts("paragraph")[0]!.scrollWidth).toBeLessThanOrEqual(view.parts("paragraph")[0]!.clientWidth + 1);
    expect(view.host.scrollWidth).toBeLessThanOrEqual(321);
  });

  it("wraps inline code after slashes and hyphens, and breaks mid-word only when a single token exceeds the line", async () => {
    const linesOf = (code: Element) => {
      const out: string[] = [];
      let line = "";
      let top: number | null = null;
      for (const node of [...code.childNodes].filter((child) => child.nodeType === Node.TEXT_NODE)) {
        const text = node.textContent!;
        for (let i = 0; i < text.length; i++) {
          const range = document.createRange();
          range.setStart(node, i);
          range.setEnd(node, i + 1);
          const y = Math.round(range.getBoundingClientRect().top);
          if (top !== null && Math.abs(y - top) > 2) {
            out.push(line);
            line = "";
          }
          top = y;
          line += text[i];
        }
      }
      return [...out, line];
    };

    // Forward-slash path wraps at slashes instead of breaking inside folder or file names; copying keeps only the text.
    const posix = "planning/quarterlybudgets/northwind/q3plan.md";
    const view = await render(<Markdown>{`See \`${posix}\`.`}</Markdown>, 200);
    const posixCode = view.parts("code-span")[0]!;
    expect(posixCode.textContent).toBe(posix);
    const posixLines = linesOf(posixCode);
    expect(posixLines.join("")).toBe(posix);
    expect(posixLines.length).toBeGreaterThan(1);
    expect(posixLines.slice(0, -1).every((line) => line.endsWith("/"))).toBe(true);
    expect(getComputedStyle(posixCode).overflowWrap).toBe("break-word");

    // Backslash path wraps after backslashes the same way.
    const win = "C:\\planning\\quarterlybudgets\\northwind\\q3plan.md";
    await view.rerender(<Markdown>{`See \`${win}\`.`}</Markdown>);
    const winCode = view.parts("code-span")[0]!;
    expect(winCode.textContent).toBe(win);
    const winLines = linesOf(winCode);
    expect(winLines.join("")).toBe(win);
    expect(winLines.length).toBeGreaterThan(1);
    expect(winLines.slice(0, -1).every((line) => line.endsWith("\\"))).toBe(true);

    // Hyphenated tokens wrap after hyphens and keep their intrinsic minimum width intact (unlike overflow-wrap: anywhere).
    const hyphen = "quarterly-budget-review-checklist";
    await view.rerender(<Markdown>{`See \`${hyphen}\`.`}</Markdown>);
    const hyphenCode = view.parts("code-span")[0]!;
    const hyphenLines = linesOf(hyphenCode);
    expect(hyphenLines.join("")).toBe(hyphen);
    expect(hyphenLines.length).toBeGreaterThan(1);
    expect(hyphenLines.slice(0, -1).every((line) => line.endsWith("-"))).toBe(true);
    const tight = await render(<Markdown>{"`alpha-beta`"}</Markdown>);
    tight.parts("paragraph")[0]!.style.width = "min-content";
    expect(linesOf(tight.parts("code-span")[0]!)).toEqual(["alpha-", "beta"]);

    // A single unbroken token wider than the line still wraps mid-word without overflowing.
    const token = "a".repeat(48);
    await view.rerender(<Markdown>{`\`${token}\``}</Markdown>);
    const tokenCode = view.parts("code-span")[0]!;
    expect(linesOf(tokenCode).length).toBeGreaterThan(1);
    expect(view.parts("paragraph")[0]!.scrollWidth).toBeLessThanOrEqual(view.parts("paragraph")[0]!.clientWidth + 1);

    // Plain text and trailing slashes gain no extra <wbr> elements.
    await view.rerender(<Markdown>{"`recipes list` `recipes/` `recipes/dal/`"}</Markdown>);
    const [plain, trailing, nested] = view.parts("code-span");
    expect(plain!.querySelectorAll("wbr")).toHaveLength(0);
    expect(trailing!.querySelectorAll("wbr")).toHaveLength(0);
    expect(nested!.innerHTML).toBe("recipes/<wbr>dal/");
  });

  it("says nothing in development with only its own props", async () => {
    await render(<Markdown links={false} streaming headingLevel={2} className="mt-2">{reply}</Markdown>);
    expect(warn).not.toHaveBeenCalled();
  });

  it("renders in server HTML and hydrates without a mismatch", async () => {
    const node = <Markdown>{reply}</Markdown>;
    const html = renderToString(node);
    expect(html).toContain('data-ouro="markdown"');
    expect(html).toContain("Skip mushrooms.");
    const host = document.createElement("div");
    host.innerHTML = html;
    document.body.append(host);
    mounted.push(host);
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    await act(async () => {
      roots.push(hydrateRoot(host, node));
    });
    expect(errors).not.toHaveBeenCalled();
  });

  it("names the fix for a guessed prop or children that aren't text in development", async () => {
    // @ts-expect-error text is not a prop.
    await render(<Markdown text="hi">{""}</Markdown>);
    // @ts-expect-error content is not a prop.
    await render(<Markdown content="hi">{""}</Markdown>);
    // @ts-expect-error source is not a prop.
    await render(<Markdown source="hi">{""}</Markdown>);
    // @ts-expect-error allowHtml is not a prop.
    await render(<Markdown allowHtml>{""}</Markdown>);
    // oxlint-disable react/no-danger-with-children -- the guessed prop is the point of this test
    // @ts-expect-error dangerouslySetInnerHTML is not a prop.
    await render(<Markdown dangerouslySetInnerHTML={{ __html: "<b>hi</b>" }}>{""}</Markdown>);
    // oxlint-enable react/no-danger-with-children
    // @ts-expect-error children must be a string.
    const view = await render(<Markdown><b>hi</b></Markdown>);
    expect(view.root.childElementCount).toBe(0);
    expect(said()).toEqual(
      expect.arrayContaining([
        "[ouro-ui] Markdown: text is not a prop; the Markdown is the children. Fix: <Markdown>{reply}</Markdown>.",
        "[ouro-ui] Markdown: content is not a prop; the Markdown is the children. Fix: <Markdown>{reply}</Markdown>.",
        "[ouro-ui] Markdown: source is not a prop; the Markdown is the children. Fix: <Markdown>{reply}</Markdown>.",
        "[ouro-ui] Markdown: allowHtml is not a prop; Markdown never renders HTML. Fix: <Markdown>{reply}</Markdown>.",
        "[ouro-ui] Markdown: dangerouslySetInnerHTML is not a prop; Markdown never renders HTML. Fix: <Markdown>{reply}</Markdown>.",
        "[ouro-ui] Markdown: children must be the Markdown text, a string. Fix: <Markdown>{reply}</Markdown>.",
      ]),
    );
  });

  it("names the fix for an appearance class, and leaves a layout class alone", async () => {
    await render(<Markdown className="mt-2 text-lg">{"hi"}</Markdown>);
    expect(said().some((line: string) => line.startsWith("[ouro-ui] Markdown: ") && line.includes('remove "text-lg"; Markdown sets its own look from the theme'))).toBe(true);
    expect(said().some((line: string) => line.includes("mt-2"))).toBe(false);
  });
});
