import { useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { forgetRichEditor } from "@/registry/ouro/components/ouro/composer/composer-styles";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

type Control = HTMLElement & { value: string };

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
  return find()!;
}

function Held({ start, clear }: { start: string; clear: boolean }) {
  const [value, setValue] = useState(start);
  return (
    <>
      <button type="button" data-clear onClick={() => setValue("")} hidden={!clear} />
      <Composer label="Message" format="rich" value={value} onValueChange={setValue} onSend={() => {}} />
    </>
  );
}

describe("Composer rich editor clearing", () => {
  it("clears a typed line and keeps typing in the same place", async () => {
    const editor = await render(<Held start="" clear />);
    editor.focus();
    await userEvent.keyboard("hello");
    await expect.poll(() => editor.value).toBe("hello");
    const button = document.querySelector<HTMLButtonElement>("[data-clear]")!;
    await act(async () => button.click());
    await expect.poll(() => editor.value).toBe("");
    editor.focus();
    await userEvent.keyboard("again");
    await expect.poll(() => editor.value).toBe("again");
  });

  it("clears a line that holds a mark and a line break", async () => {
    const editor = await render(<Held start={"**bold** one\ntwo"} clear />);
    editor.focus();
    await act(async () => document.querySelector<HTMLButtonElement>("[data-clear]")!.click());
    await expect.poll(() => editor.value).toBe("");
  });
});
