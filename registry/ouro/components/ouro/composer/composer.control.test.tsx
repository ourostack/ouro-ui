import { type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { Composer } from "@/registry/ouro/components/ouro/composer/composer";
import { bindRichControl, forgetRichEditor, type RichControl } from "@/registry/ouro/components/ouro/composer/composer-styles";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// Runs in Chromium and WebKit.

const roots: Root[] = [];
const hosts: HTMLElement[] = [];
afterEach(async () => {
  forgetRichEditor();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const host of hosts.splice(0)) host.remove();
});

const names = ["value", "selectionStart", "selectionEnd", "setSelectionRange", "setRangeText"];

describe("a rich composer's value and selection", () => {
  it("leave the box with it, so one that has gone holds nothing of its own", async () => {
    const host = document.createElement("div");
    host.style.width = "480px";
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    const draw = (node: ReactNode) => act(async () => root.render(node));
    await draw(<Composer label="Message" onSend={() => {}} format="rich" value="Hello" onValueChange={() => {}} />);
    await act(async () => void host.querySelector('[data-ouro="composer"]')?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true })));
    await expect.poll(() => host.querySelector("[data-ouro-composer-editor][data-lexical-editor]")).not.toBeNull();
    const box = host.querySelector<HTMLElement & { value: string }>("[data-ouro-composer-editor][data-lexical-editor]")!;
    expect(box.value).toBe("Hello");
    expect(names.every((name) => Object.hasOwn(box, name))).toBe(true);
    await draw(null);
    expect(names.filter((name) => Object.hasOwn(box, name))).toEqual([]);
  });

  it("are one set of functions for every box, answering from the last control bound, and give way to the one beneath it", () => {
    const control = (text: string): RichControl => ({
      readValue: () => text,
      readSelection: () => ({ start: 1, end: 2 }),
      setSelectionRange: () => {},
      setRangeText: () => {},
    });
    const [first, second] = [document.createElement("div"), document.createElement("div")];
    const [unbindFirst, unbindPlain] = [bindRichControl(first, control("a")), bindRichControl(second, control("plain"))];
    const unbindEditor = bindRichControl(second, control("editor"));
    expect(Object.getOwnPropertyDescriptor(first, "value")!.get).toBe(Object.getOwnPropertyDescriptor(second, "value")!.get);
    expect((first as unknown as { setRangeText: unknown }).setRangeText).toBe((second as unknown as { setRangeText: unknown }).setRangeText);
    expect((second as unknown as { value: string }).value).toBe("editor");
    unbindEditor();
    unbindEditor();
    expect((second as unknown as { value: string }).value).toBe("plain");
    expect((second as unknown as { selectionEnd: number }).selectionEnd).toBe(2);
    unbindPlain();
    unbindFirst();
    expect(names.filter((name) => Object.hasOwn(first, name) || Object.hasOwn(second, name))).toEqual([]);
  });

  it("answer empty and do nothing when kept and called on a box that has gone, instead of throwing", () => {
    const box = document.createElement("div");
    const unbind = bindRichControl(box, { readValue: () => "kept", readSelection: () => ({ start: 1, end: 3 }), setSelectionRange: () => {}, setRangeText: () => {} });
    const read = (name: string) => Object.getOwnPropertyDescriptor(box, name)!.get!;
    const [value, selectionStart, selectionEnd] = [read("value"), read("selectionStart"), read("selectionEnd")];
    const { setSelectionRange, setRangeText } = box as unknown as Record<"setSelectionRange" | "setRangeText", (...args: unknown[]) => void>;
    unbind();
    // An app's task that took these before the box went still holds them; with nothing bound they read as an empty textarea.
    expect(value.call(box)).toBe("");
    expect(selectionStart.call(box)).toBe(0);
    expect(selectionEnd.call(box)).toBe(0);
    expect(() => setSelectionRange.call(box, 0, 1)).not.toThrow();
    expect(() => setRangeText.call(box, "x", 0, 0)).not.toThrow();
  });
});
