import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { forgetRichEditor } from "@/registry/ouro/components/ouro/composer/composer-styles";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
const hosts: Element[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  forgetRichEditor();
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  for (const host of hosts.splice(0)) host.remove();
});

async function box() {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(<Composer label="Message" format="rich" onSend={() => {}} />));
  return host.querySelector<HTMLElement & { value: string }>("[data-ouro-composer-editor]:not([data-lexical-editor])")!;
}

describe("Composer reading its box", () => {
  it("reads an empty box, a bare run, and one plain paragraph without walking them, and reads the same text as a walk would", async () => {
    const editor = await box();
    // A walk reads each element child's dataset for a picture's Markdown; the quick read checks the attribute instead.
    const walk = vi.spyOn(HTMLElement.prototype, "dataset", "get");
    const shapes: [string, string][] = [
      ["", ""],
      ["bare", "bare"],
      ["<p></p>", ""],
      ["<p><br></p>", ""],
      ["<p>one line</p>", "one line"],
    ];
    for (const [html, text] of shapes) {
      editor.innerHTML = html;
      expect(editor.value, html).toBe(text);
    }
    expect(walk).not.toHaveBeenCalled();
  });

  it("still reads lines, line breaks and pictures the box holds more than one of", async () => {
    const editor = await box();
    editor.innerHTML = '<p>a<br>b</p><p>c</p><p><span data-ouro-markdown="![x](y)"></span>d</p>';
    expect(editor.value).toBe("a\nb\nc\n![x](y)d");
    // A paragraph that carries its own Markdown reads as that Markdown, not as the text it draws.
    editor.innerHTML = '<p data-ouro-markdown="![x](y)">x</p>';
    expect(editor.value).toBe("![x](y)");
    // Two plain paragraphs are two lines, not the first one alone.
    editor.innerHTML = "<p>a</p><p>b</p>";
    expect(editor.value).toBe("a\nb");
    // A lone node that isn't an element, such as a comment, holds no text and has no attributes to read.
    editor.innerHTML = "<!--x-->";
    expect(editor.value).toBe("");
  });
});
