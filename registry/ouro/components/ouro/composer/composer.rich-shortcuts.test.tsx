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

describe("Composer rich shortcuts", () => {
  it("turns '- ' into a list, and writes it back out as Markdown", async () => {
    const seen: string[] = [];
    const editor = await render(rich({ onValueChange: (value: string) => seen.push(value) }));
    editor.focus();
    await userEvent.keyboard("- one");
    await expect.poll(() => editor.querySelector("ul > li")?.textContent).toBe("one");
    await expect.poll(() => seen.at(-1)).toBe("- one");
  });

  it("turns a numbered start into an ordered list", async () => {
    const editor = await render(rich());
    editor.focus();
    await userEvent.keyboard("1. first");
    await expect.poll(() => editor.querySelector("ol > li")?.textContent).toBe("first");
  });

  it("turns '> ' into a quote", async () => {
    const editor = await render(rich());
    editor.focus();
    await userEvent.keyboard("> said");
    await expect.poll(() => editor.querySelector("blockquote")?.textContent).toBe("said");
  });

  it("turns a fence and a space into a code block", async () => {
    const editor = await render(rich());
    editor.focus();
    await userEvent.keyboard("``` x");
    await expect.poll(() => editor.querySelector("code")).not.toBeNull();
  });

  it("turns **bold** and _italic_ typed out into formatting", async () => {
    const editor = await render(rich());
    editor.focus();
    await userEvent.keyboard("**bold** and _it_");
    await expect.poll(() => editor.querySelector("strong")?.textContent).toBe("bold");
    await expect.poll(() => editor.querySelector("em")?.textContent).toBe("it");
    await userEvent.keyboard(" ");
    await expect.poll(() => editor.textContent?.endsWith("it ")).toBe(true);
    expect(editor.querySelector("em")?.textContent).toBe("it");
  });

  // Lexical keeps the plain caret a closed **bold** leaves only for a selectionchange within 200 ms; a loaded page can report the caret later than that (ourostack/ouro-ui#6054). One stamped a second later stands for it.
  it("keeps typing plain after a typed-out **bold** when the page reports the caret late", async () => {
    const editor = await render(rich());
    editor.focus();
    await userEvent.keyboard("**bold**");
    await expect.poll(() => editor.querySelector("strong")?.textContent).toBe("bold");
    const late = new Event("selectionchange");
    Object.defineProperty(late, "timeStamp", { value: performance.now() + 1000 });
    await act(async () => void document.dispatchEvent(late));
    await userEvent.keyboard(" and");
    await expect.poll(() => editor.textContent).toBe("bold and");
    expect(editor.querySelector("strong")?.textContent).toBe("bold");
  });

  it("types in bold once the caret moves back into a typed-out bold word", async () => {
    const editor = await render(rich());
    editor.focus();
    await userEvent.keyboard("**bold**");
    await expect.poll(() => editor.querySelector("strong")?.textContent).toBe("bold");
    // The page's own report of the move can come after the next key, which then keeps the old format; this one comes at once.
    await act(async () => {
      document.getSelection()!.collapse(editor.querySelector("strong")!.firstChild, 3);
      document.dispatchEvent(new Event("selectionchange"));
    });
    await userEvent.keyboard("x");
    await expect.poll(() => editor.querySelector("strong")?.textContent).toBe("bolxd");
  });

  it("leaves a dash alone mid-line", async () => {
    const editor = await render(rich());
    editor.focus();
    await userEvent.keyboard("a - b");
    await expect.poll(() => editor.textContent).toBe("a - b");
    expect(editor.querySelector("ul")).toBeNull();
  });

  it("keeps the caret in the code when a fence and a space are typed in front of words, and reports each key once", async () => {
    const seen: string[] = [];
    const inputs: boolean[] = [];
    const editor = await render(rich({ defaultValue: "one\ntwo", onValueChange: (value: string) => seen.push(value) }));
    editor.addEventListener("input", () => inputs.push(editor.querySelector("code") !== null));
    editor.focus();
    await act(async () => {});
    await act(async () => (editor as HTMLElement & { setSelectionRange: (start: number, end: number) => void }).setSelectionRange(0, 0));
    // A backtick may end a shortcut, so the box waits to see; these end none, and each is still reported, with one input event.
    await userEvent.keyboard("``");
    await expect.poll(() => seen).toEqual(["\\`one\ntwo", "\\`\\`one\ntwo"]);
    expect(inputs).toEqual([false, false]);
    await userEvent.keyboard("` ");
    await expect.poll(() => seen.slice(2)).toEqual(["\\`\\`\\`one\ntwo", "```\none\n```\n\ntwo"]);
    // The code block came after the browser's event for the space, so the page hears of it too.
    expect(inputs.at(-1)).toBe(true);
    await userEvent.keyboard("X");
    await expect.poll(() => seen.at(-1)).toBe("```\nXone\n```\n\ntwo");
  });

  it("tells the page once of each key when a list shortcut leaves the Markdown as typed", async () => {
    const seen: string[] = [];
    let inputs = 0;
    const editor = await render(rich({ defaultValue: "one", onValueChange: (value: string) => seen.push(value) }));
    editor.addEventListener("input", () => (inputs += 1));
    editor.focus();
    await act(async () => {});
    await act(async () => (editor as HTMLElement & { setSelectionRange: (start: number, end: number) => void }).setSelectionRange(0, 0));
    await userEvent.keyboard("- ");
    await expect.poll(() => editor.querySelector("ul > li")?.textContent).toBe("one");
    await expect.poll(() => seen.at(-1)).toBe("- one");
    expect(seen.filter((value) => value === "- one")).toHaveLength(1);
    expect(inputs).toBe(2);
  });

  it("reports and sends the closing colon of a token when there is no emoji catalogue", async () => {
    const seen: string[] = [];
    const sent: string[] = [];
    const editor = await render(rich({ onValueChange: (value: string) => void seen.push(value), onSend: (text: string) => void sent.push(text) }));
    editor.focus();
    await userEvent.keyboard(":nope:");
    await expect.poll(() => seen).toEqual([":", ":n", ":no", ":nop", ":nope", ":nope:"]);
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => sent).toEqual([":nope:"]);
  });

  it("reports nothing when the app's own value ends in a character that can end a shortcut", async () => {
    const seen: string[] = [];
    const props = { onValueChange: (value: string) => void seen.push(value) };
    const editor = await render(rich({ ...props, value: "x" }));
    editor.focus();
    await act(async () => {});
    await act(async () => roots[0].render(rich({ ...props, value: "x_" })));
    await expect.poll(() => editor.textContent).toBe("x_");
    await act(async () => {});
    expect(seen).toEqual([]);
  });
});
