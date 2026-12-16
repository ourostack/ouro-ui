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

  it("does not set the page's selection again when it clears a typed line", async () => {
    const editor = await render(<Held start="" clear />);
    editor.focus();
    await userEvent.keyboard("hello");
    await expect.poll(() => editor.value).toBe("hello");
    let sets = 0;
    const spies = (["setBaseAndExtent", "collapse", "addRange", "setPosition"] as const).map((name) => {
      const set = Selection.prototype[name] as (...args: unknown[]) => void;
      return vi.spyOn(Selection.prototype, name).mockImplementation(function (this: Selection, ...args: unknown[]) {
        sets += 1;
        return set.apply(this, args);
      } as never);
    });
    await act(async () => document.querySelector<HTMLButtonElement>("[data-clear]")!.click());
    await expect.poll(() => editor.value).toBe("");
    spies.forEach((spy) => spy.mockRestore());
    expect(sets).toBe(0);
  });

  describe("sets the page's selection again for a line the quick path leaves alone", () => {
    const setsDuring = async (type: () => Promise<void>) => {
      const editor = await render(<Held start="" clear />);
      editor.focus();
      await type();
      let sets = 0;
      const spies = (["setBaseAndExtent", "collapse", "addRange", "setPosition"] as const).map((name) => {
        const set = Selection.prototype[name] as (...args: unknown[]) => void;
        return vi.spyOn(Selection.prototype, name).mockImplementation(function (this: Selection, ...args: unknown[]) {
          sets += 1;
          return set.apply(this, args);
        } as never);
      });
      await act(async () => document.querySelector<HTMLButtonElement>("[data-clear]")!.click());
      await expect.poll(() => editor.value).toBe("");
      spies.forEach((spy) => spy.mockRestore());
      return sets;
    };

    it.each([
      ["a line break", async () => void (await userEvent.keyboard("a{Shift>}{Enter}{/Shift}b"))],
      ["a mark under the caret", async () => void (await userEvent.keyboard("{Control>}b{/Control}a"))],
      ["text in several marks", async () => void (await userEvent.keyboard("{Control>}b{/Control}a{Control>}b{/Control}c"))],
      ["a range of text", async () => void (await userEvent.keyboard("abc{Shift>}{ArrowLeft}{/Shift}"))],
    ])("with %s", async (_name, type) => {
      expect(await setsDuring(type)).toBeGreaterThan(0);
    });
  });

  it("sets the page's selection again when a clear comes with a change of conversation", async () => {
    function Switching() {
      const [state, setState] = useState({ conversation: "a", value: "" });
      return (
        <>
          <button type="button" data-switch onClick={() => setState({ conversation: "b", value: "" })} />
          <Composer label="Message" format="rich" conversation={state.conversation} value={state.value} onValueChange={(value) => setState((now) => ({ ...now, value }))} onSend={() => {}} />
        </>
      );
    }
    const editor = await render(<Switching />);
    editor.focus();
    await userEvent.keyboard("hello");
    await expect.poll(() => editor.value).toBe("hello");
    let sets = 0;
    const spies = (["setBaseAndExtent", "collapse", "addRange", "setPosition"] as const).map((name) => {
      const set = Selection.prototype[name] as (...args: unknown[]) => void;
      return vi.spyOn(Selection.prototype, name).mockImplementation(function (this: Selection, ...args: unknown[]) {
        sets += 1;
        return set.apply(this, args);
      } as never);
    });
    await act(async () => document.querySelector<HTMLButtonElement>("[data-switch]")!.click());
    await expect.poll(() => editor.value).toBe("");
    spies.forEach((spy) => spy.mockRestore());
    expect(sets).toBeGreaterThan(0);
  });
});
