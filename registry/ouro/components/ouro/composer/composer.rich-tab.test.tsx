import { type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

const roots: Root[] = [];
let mounted: HTMLElement[] = [];

async function render(node: ReactNode) {
  const host = document.createElement("div");
  host.style.width = "480px";
  const before = document.createElement("button");
  before.textContent = "Before";
  before.setAttribute("data-test-harness", "");
  host.append(before);
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host.appendChild(document.createElement("div")));
  roots.push(root);
  await act(async () => root.render(node));
  await act(async () => void host.querySelector('[data-ouro="composer"]')?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true })));
  const find = () => host.querySelector<HTMLElement>("[data-ouro-composer-editor][data-lexical-editor]");
  await expect.poll(find).not.toBeNull();
  return { editor: find()!, before, host };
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
const inEditor = (editor: HTMLElement) => editor.contains(document.activeElement);

describe("Composer rich Tab", () => {
  it("moves focus on with Tab and back with Shift+Tab in plain text, leaving the words as they were", async () => {
    const seen: string[] = [];
    const { editor, before, host } = await render(rich({ onValueChange: (value: string) => seen.push(value) }));
    editor.focus();
    await userEvent.keyboard("Plain words");
    await expect.poll(() => seen.at(-1)).toBe("Plain words");
    await pressTab();
    expect(inEditor(editor)).toBe(false);
    expect(host.contains(document.activeElement)).toBe(true);
    editor.focus();
    await pressTab({ shift: true });
    expect(document.activeElement).toBe(before);
    expect(seen.at(-1)).toBe("Plain words");
  });

  it("nests a list item under the one before it with Tab, keeping focus, and brings it back out with Shift+Tab", async () => {
    const seen: string[] = [];
    const { editor } = await render(rich({ sendOn: "mod-enter", onValueChange: (value: string) => seen.push(value) }));
    editor.focus();
    await userEvent.keyboard("- one{Enter}two");
    await expect.poll(() => editor.querySelectorAll("li").length).toBe(2);
    await pressTab();
    await expect.poll(() => editor.querySelectorAll("ul ul li").length).toBe(1);
    expect(inEditor(editor)).toBe(true);
    await expect.poll(() => seen.at(-1)).toMatch(/^- one\n {2,4}- two$/);
    await pressTab({ shift: true });
    await expect.poll(() => editor.querySelectorAll("ul ul li").length).toBe(0);
    expect(inEditor(editor)).toBe(true);
    await expect.poll(() => seen.at(-1)).toBe("- one\n- two");
  });

  it("moves focus on from a list item that has nothing to nest under, and back from one at the outer level", async () => {
    const { editor, before } = await render(rich());
    editor.focus();
    await userEvent.keyboard("- only");
    await expect.poll(() => editor.querySelectorAll("li").length).toBe(1);
    await pressTab();
    expect(inEditor(editor)).toBe(false);
    editor.focus();
    await pressTab({ shift: true });
    expect(document.activeElement).toBe(before);
    expect(editor.querySelectorAll("li")).toHaveLength(1);
  });

  it("after Escape, Tab moves focus on even where it would nest, and the next key gives Tab back to the list", async () => {
    const { editor, before } = await render(rich({ sendOn: "mod-enter" }));
    editor.focus();
    await userEvent.keyboard("- one{Enter}two");
    await expect.poll(() => editor.querySelectorAll("li").length).toBe(2);
    await userEvent.keyboard("{Escape}");
    await pressTab();
    expect(inEditor(editor)).toBe(false);
    expect(editor.querySelectorAll("ul ul li")).toHaveLength(0);
    editor.focus();
    await userEvent.keyboard("{Escape}{ArrowRight}");
    await pressTab();
    await expect.poll(() => editor.querySelectorAll("ul ul li").length).toBe(1);
    expect(inEditor(editor)).toBe(true);
    // Shift+Tab after Escape moves focus back, leaving the nested item where it is.
    await userEvent.keyboard("{Escape}");
    await pressTab({ shift: true });
    expect(document.activeElement).toBe(before);
    expect(editor.querySelectorAll("ul ul li")).toHaveLength(1);
  });

  it("takes Option+Tab as Tab, after Escape as before it, and leaves it to the system with Ctrl or Command", async () => {
    const { editor } = await render(rich({ sendOn: "mod-enter" }));
    editor.focus();
    await userEvent.keyboard("- one{Enter}two{Enter}three");
    await expect.poll(() => editor.querySelectorAll("li").length).toBe(3);
    const tab = async (init: KeyboardEventInit) => {
      const event = new KeyboardEvent("keydown", { key: "Tab", code: "Tab", bubbles: true, cancelable: true, ...init });
      await act(async () => void editor.dispatchEvent(event));
      return event.defaultPrevented;
    };
    expect(await tab({ altKey: true, ctrlKey: true })).toBe(false);
    expect(await tab({ altKey: true, metaKey: true })).toBe(false);
    expect(editor.querySelectorAll("ul ul li")).toHaveLength(0);
    expect(await tab({ altKey: true })).toBe(true);
    await expect.poll(() => editor.querySelectorAll("ul ul li").length).toBe(1);
    // Escape, then Option pressed on its own for the Tab: the Tab still moves focus.
    await userEvent.keyboard("{Escape}");
    await act(async () => void editor.dispatchEvent(new KeyboardEvent("keydown", { key: "Alt", code: "AltLeft", altKey: true, bubbles: true, cancelable: true })));
    expect(await tab({ altKey: true, shiftKey: true })).toBe(false);
    expect(editor.querySelectorAll("ul ul li")).toHaveLength(1);
  });

  it("indents a code line with Tab and takes the indent back off with Shift+Tab, then moves focus back once there is none", async () => {
    const seen: string[] = [];
    const { editor, before } = await render(rich({ sendOn: "mod-enter", onValueChange: (value: string) => seen.push(value) }));
    editor.focus();
    await userEvent.keyboard("``` ");
    await expect.poll(() => editor.querySelector("code")).not.toBeNull();
    await pressTab();
    await userEvent.keyboard("x");
    expect(inEditor(editor)).toBe(true);
    await expect.poll(() => seen.at(-1)).toBe("```\n\tx\n```");
    // From the end of the line, Shift+Tab takes the tab at its start back off, and the caret stays after the words.
    await pressTab({ shift: true });
    await expect.poll(() => seen.at(-1)).toBe("```\nx\n```");
    expect(inEditor(editor)).toBe(true);
    // On a second line, Shift+Tab takes that line's own tab off, from the end of the line, and not the first line's.
    await userEvent.keyboard("{Enter}");
    await pressTab();
    await userEvent.keyboard("y");
    await expect.poll(() => seen.at(-1)).toBe("```\nx\n\ty\n```");
    await pressTab({ shift: true });
    await expect.poll(() => seen.at(-1)).toBe("```\nx\ny\n```");
    expect(inEditor(editor)).toBe(true);
    // A line with no tab to take off lets Shift+Tab move focus back.
    await pressTab({ shift: true });
    expect(document.activeElement).toBe(before);
    // An empty code line has nothing to take off either.
    editor.focus();
    await userEvent.keyboard("{ArrowDown}{End}{Shift>}{Enter}{/Shift}");
    await pressTab({ shift: true });
    expect(document.activeElement).toBe(before);
  });

  it("adds no tab in code for a key other than Tab, Option held or not", async () => {
    const { editor } = await render(rich({ sendOn: "mod-enter", defaultValue: "```\nzz\n```" }));
    editor.focus();
    await expect.poll(() => editor.querySelector("code")?.textContent).toBe("zz");
    await userEvent.keyboard("{End}{ArrowLeft}{Alt>}{ArrowLeft}{/Alt}");
    expect(editor.querySelector("code")!.textContent).toBe("zz");
    expect(inEditor(editor)).toBe(true);
  });

  it("takes off a tab on a line below other lines of the Markdown's code", async () => {
    const seen: string[] = [];
    const { editor } = await render(rich({ sendOn: "mod-enter", defaultValue: "```\nx\ny\n\tz\n```", onValueChange: (value: string) => seen.push(value) }));
    editor.focus();
    await expect.poll(() => editor.querySelector("code")?.textContent).toBe("x\ny\n\tz");
    await pressTab({ shift: true });
    await expect.poll(() => seen.at(-1)).toBe("```\nx\ny\nz\n```");
    expect(inEditor(editor)).toBe(true);
  });

  it("leaves the tab on the line below an empty line, and moves focus from the empty line", async () => {
    const { editor, before } = await render(rich({ sendOn: "mod-enter", defaultValue: "```\nx\n\n\tz\n```" }));
    editor.focus();
    await expect.poll(() => editor.querySelector("code")?.textContent).toBe("x\n\n\tz");
    await userEvent.keyboard("{ArrowUp}");
    await pressTab({ shift: true });
    expect(document.activeElement).toBe(before);
    expect(editor.querySelector("code")!.textContent).toBe("x\n\n\tz");
  });

  it("takes off a tab that came in with the Markdown, and leaves the line above alone from an empty line below it", async () => {
    const seen: string[] = [];
    const { editor, before } = await render(rich({ sendOn: "mod-enter", defaultValue: "```\n\tzzz\n```", onValueChange: (value: string) => seen.push(value) }));
    editor.focus();
    await expect.poll(() => editor.querySelector("code")).not.toBeNull();
    await userEvent.keyboard("{Enter}");
    await pressTab({ shift: true });
    expect(document.activeElement).toBe(before);
    expect(seen.at(-1)).toMatch(/^```\n\tzzz\n/);
    editor.focus();
    await userEvent.keyboard("{ArrowUp}{End}");
    await pressTab({ shift: true });
    await expect.poll(() => seen.at(-1)).toMatch(/^```\nzzz\n/);
    expect(inEditor(editor)).toBe(true);
  });

  it("leaves Ctrl+Tab and Command+Tab to the browser and the system", async () => {
    const { editor } = await render(rich({ sendOn: "mod-enter" }));
    editor.focus();
    await userEvent.keyboard("- one{Enter}two");
    await expect.poll(() => editor.querySelectorAll("li").length).toBe(2);
    for (const modifier of ["Control", "Meta"]) {
      const event = new KeyboardEvent("keydown", { key: "Tab", code: "Tab", bubbles: true, cancelable: true, [modifier === "Control" ? "ctrlKey" : "metaKey"]: true });
      await act(async () => void editor.dispatchEvent(event));
      expect(event.defaultPrevented).toBe(false);
    }
    expect(editor.querySelectorAll("ul ul li")).toHaveLength(0);
  });
});
