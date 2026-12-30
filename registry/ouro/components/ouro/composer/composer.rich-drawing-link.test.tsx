import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
const hosts: HTMLElement[] = [];

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const host of hosts.splice(0)) host.remove();
});

async function renderDraft(draft: string, onValueChange = vi.fn()) {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(<Composer label="Message" format="rich" defaultValue={draft} onValueChange={onValueChange} onSend={() => {}} />));
  await act(async () => void host.querySelector('[data-ouro="composer"]')?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true })));
  const find = () => host.querySelector<HTMLElement>("[data-ouro-composer-editor][data-lexical-editor]");
  await expect.poll(find).not.toBeNull();
  return { editor: find()!, onValueChange };
}

describe("Composer rich drawing and links", () => {
  it("draws loaded bold italic text in italic", async () => {
    const { editor } = await renderDraft("**_ab_**");
    const text = editor.querySelector("strong");
    expect(text?.textContent).toBe("ab");
    expect(getComputedStyle(text!).fontStyle).toBe("italic");
  });

  it("keeps a link ending in a backslash when typing after it", async () => {
    const draft = String.raw`[c\\](https://x.test/)`;
    const { editor, onValueChange } = await renderDraft(draft);
    expect(editor.querySelector("a")?.textContent).toBe("c\\");
    editor.focus();
    await userEvent.keyboard("{End}!");
    await expect.poll(() => onValueChange.mock.lastCall?.[0]).toBe(`${draft}!`);
    const reopened = await renderDraft(onValueChange.mock.lastCall![0]);
    expect(reopened.editor.querySelector("a")?.textContent).toBe("c\\");
  });

  it.each([
    ["ordinary text", "[words](https://x.test/)", "words"],
    ["two backslashes and a title", String.raw`[c\\\\](https://x.test/ "title")`, "c\\\\"],
  ])("keeps a link with %s when typing after it", async (_name, draft, label) => {
    const { editor, onValueChange } = await renderDraft(draft);
    expect(editor.querySelector("a")?.textContent).toBe(label);
    editor.focus();
    await userEvent.keyboard("{End}!");
    await expect.poll(() => onValueChange.mock.lastCall?.[0]).toBe(`${draft}!`);
  });
});
