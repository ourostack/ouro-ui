import { type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { forgetRichEditor } from "@/registry/ouro/components/ouro/composer/composer-styles";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// A file of its own: it counts the page's caret measurements, which every other test would add to.
type Control = HTMLElement & { value: string; selectionStart: number; selectionEnd: number };

const roots: Root[] = [];
const hosts: HTMLElement[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  forgetRichEditor();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const host of hosts.splice(0)) host.remove();
});

async function render(node: ReactNode) {
  const host = document.createElement("div");
  host.style.width = "480px";
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  await act(async () => void host.querySelector('[data-ouro="composer"]')?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true })));
  const find = () => host.querySelector<Control>("[data-ouro-composer-editor][data-lexical-editor]");
  await expect.poll(find).not.toBeNull();
  return { editor: find()!, rerender: (next: ReactNode) => act(async () => root.render(next)) };
}

const markdown = (props: Partial<React.ComponentProps<typeof Composer>> = {}) => <Composer label="Message" format="rich" offsets="markdown" onSend={() => {}} {...props} />;

describe("Composer rich editor input", () => {
  it("reports each typed letter once, and the first letter does not measure the caret to scroll it", async () => {
    const { editor } = await render(markdown());
    let inputs = 0;
    let measures = 0;
    editor.addEventListener("input", () => (inputs += 1));
    const measure = Range.prototype.getBoundingClientRect;
    vi.spyOn(Range.prototype, "getBoundingClientRect").mockImplementation(function (this: Range) {
      if (this.collapsed && editor.contains(this.startContainer)) measures += 1;
      return measure.call(this);
    });
    editor.focus();
    await userEvent.keyboard("h");
    await expect.poll(() => editor.value).toBe("h");
    expect(measures).toBe(0);
    await userEvent.keyboard("ello");
    await expect.poll(() => editor.value).toBe("hello");
    expect(inputs).toBe(5);
  });

  it("measures the caret to scroll it for a letter that follows text, and for a longer insertion", async () => {
    const { editor } = await render(markdown());
    let measures = 0;
    const measure = Range.prototype.getBoundingClientRect;
    vi.spyOn(Range.prototype, "getBoundingClientRect").mockImplementation(function (this: Range) {
      if (this.collapsed && editor.contains(this.startContainer)) measures += 1;
      return measure.call(this);
    });
    editor.focus();
    editor.dispatchEvent(new InputEvent("beforeinput", { inputType: "insertText", data: "ab", bubbles: true, cancelable: true }));
    await expect.poll(() => editor.value).toBe("ab");
    await expect.poll(() => measures).toBeGreaterThan(0);
    measures = 0;
    await userEvent.keyboard("c");
    await expect.poll(() => editor.value).toBe("abc");
    await expect.poll(() => measures).toBeGreaterThan(0);
  });
});
