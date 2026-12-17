import { useCallback, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal, flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { createRowLayer, useRowHover, type RowHover, type RowLayer, type RowMenuAt } from "@/registry/ouro/lib/ouro/row-hover";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
let mounted: Element[] = [];

afterEach(async () => {
  await userEvent.unhover(document.body);
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  for (const host of mounted) host.remove();
  mounted = [];
  getSelection()?.removeAllRanges();
});

async function render(node: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  mounted.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return { host, rerender: (next: ReactNode) => act(async () => root.render(next)) };
}

function Row({ id, layer, field = true }: { id: string; layer: RowLayer<string>; field?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const row = ref.current!;
    layer.set(row, id);
    return () => layer.delete(row);
  }, [id, layer]);
  return (
    <div ref={ref} id={id} tabIndex={-1} style={{ height: 40 }}>
      <span data-text="">{id}</span> <button type="button">Inside {id}</button> <a href={`#${id}`}>Link {id}</a> {field && <input aria-label={`Field ${id}`} />}
    </div>
  );
}

// What the hook last returned, for the tests to read and call.
const probe: { hover: RowHover } = { hover: undefined as unknown as RowHover };

/** A list of rows that take one layer, a row that does not, and the layer: a toolbar in the row it is on. */
function List({ count, menu, renders, fields = true }: { count: number; menu?: (row: HTMLElement, at: RowMenuAt) => boolean; renders?: () => void; fields?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [layer] = useState(() => createRowLayer<string>());
  const hover = useRowHover(ref, layer, { menu });
  useLayoutEffect(() => {
    probe.hover = hover;
  });
  renders?.();
  return (
    <div ref={ref} data-testid="list" style={{ height: 200, overflowY: "auto" }}>
      {Array.from({ length: count }, (_, index) => (
        <Row key={index} id={`r${index}`} layer={layer} field={fields} />
      ))}
      <div data-testid="plain" style={{ height: 40 }}>
        Not a row
      </div>
      {hover.row &&
        createPortal(
          <span role="toolbar" aria-label={`Layer on ${layer.get(hover.row)}`} data-ouro-row-layer="">
            <button type="button">Act</button>
          </span>,
          hover.row,
        )}
    </div>
  );
}

const row = (id: string) => document.getElementById(id)!;
const layers = () => [...document.querySelectorAll('[role="toolbar"]')];
const layerIn = (id: string) => row(id).querySelector('[role="toolbar"]');
const list = () => document.querySelector<HTMLElement>("[data-testid=list]")!;
/** Scrolls the list for real, by `by` pixels, and waits for the browser's scroll event. */
const scrollList = (by: number) =>
  act(async () => {
    const scrolled = new Promise((resolve) => list().addEventListener("scroll", resolve, { once: true }));
    list().scrollTop += by;
    await scrolled;
  });
const pointer = (target: Element, type: string, pointerType = "mouse", at?: { x: number; y: number }) =>
  target.dispatchEvent(new PointerEvent(type, { bubbles: type !== "pointerleave", pointerType, ...(at && { clientX: at.x, clientY: at.y }) }));
const key = (target: Element, init: KeyboardEventInit) => act(async () => void target.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, ...init })));

describe("createRowLayer", () => {
  it("holds each row's data, tells its listeners of each change, and runs onFirstRow once", () => {
    const first = vi.fn();
    const layer = createRowLayer<number>(first);
    const heard = vi.fn();
    const stop = layer.listen(heard);
    const [a, b] = [document.createElement("div"), document.createElement("div")];
    layer.set(a, 1);
    layer.set(b, 2);
    expect(first).toHaveBeenCalledOnce();
    expect([layer.get(a), layer.get(b)]).toEqual([1, 2]);
    layer.delete(a);
    expect(layer.get(a)).toBeUndefined();
    expect(heard.mock.calls).toEqual([[a], [b], [a]]);
    stop();
    layer.set(a, 3);
    expect(heard).toHaveBeenCalledTimes(3);
  });
});

describe("useRowHover", () => {
  it("adds the same listeners for a thousand rows as for one", async () => {
    // Rows without fields, whose own listeners React adds to each.
    const listened = async (count: number) => {
      const add = vi.spyOn(EventTarget.prototype, "addEventListener");
      await render(<List count={count} fields={false} />);
      const calls = add.mock.calls.length;
      add.mockRestore();
      await act(async () => roots.pop()!.unmount());
      return calls;
    };
    // The page's first render listens once more, for the page.
    await listened(1);
    expect(await listened(1000)).toBe(await listened(1));
  });

  it("holds the element the pointer moved onto weakly, so a row removed while hovered can be collected", async () => {
    await render(<List count={2} />);
    const made: Element[] = [];
    const Real = globalThis.WeakRef;
    vi.stubGlobal(
      "WeakRef",
      class<T extends WeakKey> extends Real<T> {
        constructor(target: T) {
          super(target);
          if (target instanceof Element) made.push(target);
        }
      },
    );
    try {
      const target = row("r1").querySelector("[data-text]")!;
      await act(async () => void pointer(target, "pointermove", "mouse", { x: 5, y: 5 }));
      expect(made).toContain(target);
      made.length = 0;
      await act(async () => void pointer(target, "pointerdown", "mouse", { x: 5, y: 5 }));
      expect(made).toContain(target);
      made.length = 0;
      await act(async () => void pointer(document as unknown as Element, "pointerdown", "mouse", { x: 5, y: 5 }));
      expect(made).toHaveLength(0);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("follows the pointer from row to row, on one row at a time, and hides when it leaves a row or the list", async () => {
    await render(<List count={4} />);
    await userEvent.hover(row("r1").querySelector("[data-text]")!);
    expect(layers()).toHaveLength(1);
    expect(layerIn("r1")).not.toBeNull();
    expect(probe.hover.via).toBe("pointer");
    await userEvent.hover(page.getByRole("button", { name: "Act" }));
    expect(layerIn("r1")).not.toBeNull();
    await userEvent.hover(row("r2").querySelector("[data-text]")!);
    expect(layers()).toHaveLength(1);
    expect(layerIn("r2")).not.toBeNull();
    await userEvent.hover(page.getByText("Not a row"));
    expect(layers()).toHaveLength(0);
    await userEvent.hover(row("r3").querySelector("[data-text]")!);
    expect(layerIn("r3")).not.toBeNull();
    await userEvent.unhover(document.body);
    expect(layers()).toHaveLength(0);
    expect(probe.hover.via).toBeNull();
    // A finger's pointerover and pointerleave are a tap's, not a hover's.
    await act(async () => void pointer(row("r0"), "pointerover", "touch"));
    expect(layers()).toHaveLength(0);
    await userEvent.hover(row("r1").querySelector("[data-text]")!);
    expect(layerIn("r1")).not.toBeNull();
    await act(async () => void pointer(list(), "pointerleave", "touch"));
    expect(layerIn("r1")).not.toBeNull();
    // The mouse leaving the list takes away what it showed.
    await act(async () => void pointer(list(), "pointerleave"));
    expect(layers()).toHaveLength(0);
  });

  it("shows the layer within the pointer's own event, before the next frame", async () => {
    let renders = 0;
    await render(<List count={2} renders={() => renders++} />);
    const before = renders;
    pointer(row("r0"), "pointerover");
    expect(layerIn("r0")).not.toBeNull();
    expect(renders).toBe(before + 1);
    // The same row again renders nothing.
    pointer(row("r0").querySelector("button")!, "pointerover");
    expect(renders).toBe(before + 1);
  });

  it("shows on keyboard focus, not on a click's, and Escape hides it with focus back on the row", async () => {
    await render(
      <>
        <button type="button">Before</button>
        <List count={3} />
        <button type="button">After</button>
      </>,
    );
    await userEvent.click(row("r0").querySelector("input")!);
    await userEvent.unhover(document.body);
    expect(layers()).toHaveLength(0);
    // A row's own focus, landing there by neither the pointer nor a keyboard press since (the last input
    // is still the click above), shows nothing: only a keyboard-driven focus does.
    await act(async () => row("r1").focus());
    expect(layers()).toHaveLength(0);
    // A key press makes the next focus a keyboard one.
    await userEvent.keyboard("{Shift}");
    expect(layers()).toHaveLength(0);
    await act(async () => row("r1").blur());
    await act(async () => row("r1").focus());
    expect(layerIn("r1")).not.toBeNull();
    expect(probe.hover.via).toBe("focus");
    // Into the layer, and back out with Escape: focus goes to the row as the layer goes, by a call that
    // tells the browser not to scroll for it (the layer is already in view; this is a refocus, not a nav).
    await act(async () => page.getByRole("button", { name: "Act" }).element().focus());
    expect(layerIn("r1")).not.toBeNull();
    const focusSpy = vi.spyOn(row("r1"), "focus");
    const escaped = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    await act(async () => void document.activeElement!.dispatchEvent(escaped));
    expect(escaped.defaultPrevented).toBe(true);
    expect(focusSpy).toHaveBeenCalledWith({ preventScroll: true });
    focusSpy.mockRestore();
    expect(layers()).toHaveLength(0);
    expect(document.activeElement).toBe(row("r1"));
    // Another key on the focused row brings it back, before the list's own handler sees the key.
    await key(row("r1"), { key: "ArrowRight" });
    expect(layerIn("r1")).not.toBeNull();
    await act(async () => row("r2").focus());
    expect(layerIn("r2")).not.toBeNull();
    // Focus on something in the list that is not a row, and focus leaving the list, both hide it.
    await act(async () => page.getByText("Not a row").element().setAttribute("tabindex", "-1"));
    await act(async () => (page.getByText("Not a row").element() as HTMLElement).focus());
    expect(layers()).toHaveLength(0);
    await act(async () => row("r2").focus());
    await act(async () => page.getByRole("button", { name: "After" }).element().focus());
    expect(layers()).toHaveLength(0);
    // An Escape in a field in the row is the field's: never taken, and the layer stays.
    await act(async () => row("r2").focus());
    await act(async () => row("r2").querySelector("input")!.focus());
    expect(layerIn("r2")).not.toBeNull();
    const escape = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    await act(async () => void row("r2").querySelector("input")!.dispatchEvent(escape));
    expect(escape.defaultPrevented).toBe(false);
    expect(layerIn("r2")).not.toBeNull();
    // An Escape the app took first is the app's.
    await act(async () => row("r2").focus());
    const taken = (event: KeyboardEvent) => event.preventDefault();
    row("r2").addEventListener("keydown", taken);
    await key(row("r2"), { key: "Escape" });
    row("r2").removeEventListener("keydown", taken);
    expect(layerIn("r2")).not.toBeNull();
  });

  it("shows on a tap until a press lands elsewhere, and a tap on a control is the control's", async () => {
    await render(<List count={3} />);
    await act(async () => void pointer(row("r0").querySelector("button")!, "pointerup", "touch"));
    expect(layers()).toHaveLength(0);
    await act(async () => void pointer(row("r0").querySelector("[data-text]")!, "pointerup", "touch"));
    expect(layerIn("r0")).not.toBeNull();
    expect(probe.hover.via).toBe("touch");
    // A mouse's press is not a tap; a press in the row keeps it.
    await act(async () => void pointer(row("r1"), "pointerup"));
    await act(async () => void pointer(row("r0"), "pointerdown", "touch"));
    expect(layerIn("r0")).not.toBeNull();
    await act(async () => void pointer(document.body, "pointerdown", "touch"));
    expect(layers()).toHaveLength(0);
    await act(async () => void pointer(row("r2"), "pointerup", "touch"));
    expect(layerIn("r2")).not.toBeNull();
    // The pointer leaving after a tap leaves it.
    await act(async () => void pointer(list(), "pointerleave"));
    expect(layerIn("r2")).not.toBeNull();
    // A press elsewhere hides it even when a control along the way stops the press from bubbling
    // out to the document (this listener holds the capture phase, which runs ahead of that).
    const stopper = (event: Event) => event.stopPropagation();
    const button = row("r1").querySelector("button")!;
    button.addEventListener("pointerdown", stopper);
    await act(async () => void pointer(button, "pointerdown", "touch"));
    button.removeEventListener("pointerdown", stopper);
    expect(layers()).toHaveLength(0);
  });

  it("a tap's pointerup landing outside any row does nothing: hiding a stray touch elsewhere is the pointerdown handler's job, not this one's", async () => {
    await render(<List count={2} />);
    await act(async () => void pointer(row("r0").querySelector("[data-text]")!, "pointerup", "touch"));
    expect(layerIn("r0")).not.toBeNull();
    await act(async () => void pointer(page.getByText("Not a row").element(), "pointerup", "touch"));
    expect(layerIn("r0")).not.toBeNull();
  });

  it("a tap on the row its own layer is already shown on does not refocus the row: focus already in its toolbar stays there", async () => {
    await render(<List count={1} />);
    await userEvent.hover(row("r0").querySelector("[data-text]")!);
    expect(layerIn("r0")).not.toBeNull();
    await act(async () => void page.getByRole("button", { name: "Act" }).element().focus());
    expect(document.activeElement).toBe(page.getByRole("button", { name: "Act" }).element());
    // The same row, now tapped: its via changes, but it is still the row already shown, so there
    // is nothing to move focus back to before a swap. Focus stays on the toolbar's own button.
    await act(async () => void pointer(row("r0").querySelector("[data-text]")!, "pointerup", "touch"));
    expect(probe.hover.via).toBe("touch");
    expect(document.activeElement).toBe(page.getByRole("button", { name: "Act" }).element());
  });

  it("hides on a scroll until the pointer moves again, on the window's blur and when the row goes", async () => {
    const { rerender } = await render(<List count={10} />);
    // Dispatched, so the real mouse stays off the frame: a real scroll would send its hover to the row under it.
    await act(async () => void pointer(row("r2").querySelector("[data-text]")!, "pointerover", "mouse", { x: 11, y: 13 }));
    expect(layerIn("r2")).not.toBeNull();
    await scrollList(40);
    expect(layers()).toHaveLength(0);
    // Nothing comes back until the pointer moves; then on the row it is over.
    await act(async () => void pointer(row("r3"), "pointermove"));
    expect(layerIn("r3")).not.toBeNull();
    // A scroll under a row shown by a tap hides it too, not only one shown by the pointer.
    await act(async () => void pointer(row("r3"), "pointerup", "touch"));
    expect(probe.hover.via).toBe("touch");
    await scrollList(40);
    expect(layers()).toHaveLength(0);
    // A real coordinate, not the bare default (0, 0): the previous move already left the page's last
    // pointer position at (0, 0), so a second bare dispatch would read as the same resting pointer.
    await act(async () => void pointer(row("r3"), "pointermove", "mouse", { x: 20, y: 20 }));
    expect(layerIn("r3")).not.toBeNull();
    // Scrolling with keyboard focus keeps it: the layer moves with its row.
    await userEvent.unhover(document.body);
    await userEvent.keyboard("{Shift}");
    await act(async () => row("r4").focus());
    await act(async () => void list().dispatchEvent(new Event("scroll")));
    expect(layerIn("r4")).not.toBeNull();
    await act(async () => void window.dispatchEvent(new Event("blur")));
    expect(layers()).toHaveLength(0);
    await act(async () => row("r9").focus());
    expect(layerIn("r9")).not.toBeNull();
    await rerender(<List count={9} />);
    expect(layers()).toHaveLength(0);
    expect(probe.hover.row).toBeNull();
  });

  it("opens the menu on right-click, Shift+F10 and the context-menu key, and leaves fields, links and selected text to the browser", async () => {
    const menu = vi.fn((target: HTMLElement) => target.id !== "r2");
    const { rerender } = await render(<List count={3} menu={menu} />);
    const text = row("r0").querySelector("[data-text]")!;
    await userEvent.hover(text);
    const right = (target: Element) => {
      const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 12, clientY: 34 });
      target.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(layerIn("r0")).not.toBeNull();
    expect(right(text)).toBe(true);
    expect(layers()).toHaveLength(0);
    expect(menu).toHaveBeenLastCalledWith(row("r0"), { x: 12, y: 34 });
    // A row whose app has no menu for it, a field and selected text keep the browser's menu.
    expect(right(row("r2"))).toBe(false);
    menu.mockClear();
    expect(right(row("r0").querySelector("input")!)).toBe(false);
    expect(right(row("r0").querySelector("a")!)).toBe(false);
    expect(right(page.getByText("Not a row").element())).toBe(false);
    getSelection()!.selectAllChildren(text);
    expect(right(text)).toBe(false);
    getSelection()!.removeAllRanges();
    expect(menu).not.toHaveBeenCalled();
    // From the keyboard, at the row.
    await key(row("r1"), { key: "F10", shiftKey: true });
    expect(menu).toHaveBeenLastCalledWith(row("r1"), null);
    await key(row("r1"), { key: "ContextMenu" });
    expect(menu).toHaveBeenCalledTimes(2);
    await key(row("r1"), { key: "F10" });
    await key(row("r1").querySelector("input")!, { key: "ContextMenu" });
    expect(menu).toHaveBeenCalledTimes(2);
    await userEvent.keyboard("{Shift}");
    expect(right(row("r1"))).toBe(true);
    expect(menu).toHaveBeenLastCalledWith(row("r1"), null);
    // A new `menu` prop on a re-render is the one a later right-click uses: the effect that keeps
    // the ref in sync with it runs on every render, not just the first. `menu` opened for r1; menu2
    // never does, so a stale ref calling the old one would still show true here.
    const menu2 = vi.fn(() => false);
    await rerender(<List count={3} menu={menu2} />);
    expect(right(row("r1"))).toBe(false);
    expect(menu2).toHaveBeenCalled();
  });

  it("leaves Shift+F10 and the context-menu key to the browser off a row: nothing to open for what the keydown did not land on", async () => {
    const menu = vi.fn(() => true);
    await render(<List count={2} menu={menu} />);
    const plain = page.getByText("Not a row").element() as HTMLElement;
    await key(plain, { key: "F10", shiftKey: true });
    expect(menu).not.toHaveBeenCalled();
    await key(plain, { key: "ContextMenu" });
    expect(menu).not.toHaveBeenCalled();
  });

  it("leaves a right-click on a row to the browser's own menu when the app gave none", async () => {
    await render(<List count={2} />);
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true });
    row("r0").dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it("leaves Shift+F10 and the context-menu key to the browser too when the app gave no menu", async () => {
    await render(<List count={2} />);
    const f10 = new KeyboardEvent("keydown", { key: "F10", shiftKey: true, bubbles: true, cancelable: true });
    await act(async () => void row("r0").dispatchEvent(f10));
    expect(f10.defaultPrevented).toBe(false);
    const contextMenuKey = new KeyboardEvent("keydown", { key: "ContextMenu", bubbles: true, cancelable: true });
    await act(async () => void row("r0").dispatchEvent(contextMenuKey));
    expect(contextMenuKey.defaultPrevented).toBe(false);
  });

  it("a caret inside a row's text (no real selection, just where it last clicked) does not block its own right-click menu", async () => {
    const menu = vi.fn(() => true);
    await render(<List count={2} menu={menu} />);
    const text = row("r0").querySelector("[data-text]")!;
    getSelection()!.collapse(text.firstChild!, 0);
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 1, clientY: 1 });
    row("r0").dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(menu).toHaveBeenCalledWith(row("r0"), expect.anything());
    getSelection()!.removeAllRanges();
  });

  it("a right-click opens the row menu even where the browser selects the word under the pointer first: only a selection held at the press keeps the browser's menu", async () => {
    const menu = vi.fn(() => true);
    await render(<List count={2} menu={menu} />);
    const text = row("r0").querySelector("[data-text]")!;
    const press = (init: MouseEventInit) => text.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, ...init }));
    const right = () => {
      const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 1, clientY: 1 });
      text.dispatchEvent(event);
      return event.defaultPrevented;
    };
    // Selected by the press itself, after it went down.
    press({ button: 2 });
    getSelection()!.selectAllChildren(text);
    expect(right()).toBe(true);
    // Already selected when it went down, by a secondary button or a control-click.
    press({ button: 2 });
    expect(right()).toBe(false);
    press({ button: 0, ctrlKey: true });
    expect(right()).toBe(false);
    // A selection in another row, or a plain left press, does not hold this row's menu.
    getSelection()!.selectAllChildren(row("r1").querySelector("[data-text]")!);
    press({ button: 2 });
    expect(right()).toBe(true);
    getSelection()!.selectAllChildren(text);
    press({ button: 0 });
    expect(right()).toBe(false);
    press({ button: 1 });
    expect(right()).toBe(false);
    // Text selected inside a row: the range's container is a text node, whose element is the row's text.
    const range = document.createRange();
    range.setStart(text.firstChild!, 0);
    range.setEnd(text.firstChild!, 2);
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(range);
    press({ button: 2 });
    expect(right()).toBe(false);
    // A plain press that held nothing does not stand for a later menu from elsewhere, and a child stopping the press does not hide it.
    getSelection()!.removeAllRanges();
    press({ button: 0 });
    getSelection()!.selectAllChildren(text);
    expect(right()).toBe(false);
    getSelection()!.removeAllRanges();
    text.addEventListener("mousedown", (event) => event.stopPropagation());
    getSelection()!.selectAllChildren(text);
    press({ button: 2 });
    expect(right()).toBe(false);
    // Nothing held at a press a child stops: a selection made afterwards does not keep the browser's menu.
    getSelection()!.removeAllRanges();
    press({ button: 2 });
    getSelection()!.selectAllChildren(text);
    expect(right()).toBe(true);
    getSelection()!.selectAllChildren(text);
    press({ button: 2 });
    expect(right()).toBe(false);
    // A control-click holding nothing opens the row menu; a control-click of another button is not a menu press.
    getSelection()!.removeAllRanges();
    press({ button: 0, ctrlKey: true });
    getSelection()!.selectAllChildren(text);
    expect(right()).toBe(true);
    getSelection()!.removeAllRanges();
    press({ button: 1, ctrlKey: true });
    getSelection()!.selectAllChildren(text);
    expect(right()).toBe(false);
    // The press is spent by the event it belongs to.
    press({ button: 2 });
    expect(right()).toBe(false);
    getSelection()!.removeAllRanges();
    expect(right()).toBe(true);
  });

  it("a key that finds the row already shown leaves how it got there alone: a pointer's hover is not retagged as a keyboard focus", async () => {
    await render(<List count={2} />);
    await userEvent.hover(row("r0").querySelector("[data-text]")!);
    expect(probe.hover.via).toBe("pointer");
    // Focus arrives on the row itself, but the last input was still the hover above, not a key:
    // keyboard focus does not retag an already-shown pointer hover.
    await act(async () => row("r0").focus());
    expect(probe.hover.via).toBe("pointer");
    // A key lands on the row itself, which is already the one shown; nothing about how it is shown changes.
    await key(row("r0"), { key: "ArrowRight" });
    expect(probe.hover.via).toBe("pointer");
  });

  it("a focus event on the row already shown does not retag a pointer's hover as a keyboard focus either, even right after a key press", async () => {
    await render(<List count={2} />);
    await userEvent.hover(row("r0").querySelector("[data-text]")!);
    expect(probe.hover.via).toBe("pointer");
    // A key press makes the next focus a keyboard one, but this focus event lands on the row
    // that is already shown: the early return above takes it before that matters.
    await userEvent.keyboard("{Shift}");
    await act(async () => row("r0").focus());
    expect(probe.hover.via).toBe("pointer");
  });

  it("losing focus out of the list does not hide a row shown by the pointer: that blur handling is the keyboard focus's own", async () => {
    await render(<List count={2} />);
    await userEvent.hover(row("r0").querySelector("[data-text]")!);
    expect(probe.hover.via).toBe("pointer");
    const outside = document.createElement("button");
    document.body.append(outside);
    await act(async () => void list().dispatchEvent(new FocusEvent("focusout", { relatedTarget: outside })));
    expect(probe.hover.via).toBe("pointer");
    outside.remove();
  });

  it("keyboard focus landing in the list but not on a row does not clear a layer the pointer is already showing: that is the keyboard-focus branch's own case, not a plain blur", async () => {
    await render(<List count={2} />);
    await userEvent.hover(row("r0").querySelector("[data-text]")!);
    expect(probe.hover.via).toBe("pointer");
    await userEvent.keyboard("{Shift}");
    await act(async () => void page.getByText("Not a row").element().setAttribute("tabindex", "-1"));
    await act(async () => (page.getByText("Not a row").element() as HTMLElement).focus());
    expect(probe.hover.via).toBe("pointer");
  });

  it("a row that goes while focus is in its layer does not take focus back during the unmount: that would hide the layer from inside React's own commit", async () => {
    const { rerender } = await render(<List count={10} />);
    await userEvent.keyboard("{Shift}");
    await act(async () => row("r9").focus());
    expect(layerIn("r9")).not.toBeNull();
    await act(async () => layerIn("r9")!.querySelector("button")!.focus());
    const focusedRow = vi.fn();
    row("r9").addEventListener("focusin", (event) => event.target === row("r9") && focusedRow());
    await rerender(<List count={9} />);
    expect(focusedRow).not.toHaveBeenCalled();
    expect(layers()).toHaveLength(0);
  });

  it("moving the layer to a different row does not steal focus from a field inside the row it is leaving: only focus that was in the floating layer goes back to the row", async () => {
    await render(<List count={3} />);
    await userEvent.hover(row("r0").querySelector("[data-text]")!);
    await act(async () => row("r0").querySelector("input")!.focus());
    expect(document.activeElement).toBe(row("r0").querySelector("input"));
    await userEvent.hover(row("r1").querySelector("[data-text]")!);
    expect(document.activeElement).toBe(row("r0").querySelector("input"));
  });

  it("a key on a row's own field, not the row itself, leaves the row's hidden state alone: the field keeps its own key handling", async () => {
    await render(<List count={2} />);
    await act(async () => row("r0").querySelector("input")!.focus());
    expect(layers()).toHaveLength(0);
    await key(row("r0").querySelector("input")!, { key: "ArrowRight" });
    expect(layers()).toHaveLength(0);
  });

  it("a modifier key or a shortcut on a focused row shows nothing, and a plain key still does", async () => {
    await render(<List count={2} />);
    await act(async () => row("r0").focus());
    for (const init of [{ key: "Meta" }, { key: "Control" }, { key: "Alt" }, { key: "Shift" }, { key: "e", metaKey: true }, { key: "e", ctrlKey: true }, { key: "e", altKey: true }]) {
      await key(row("r0"), init);
      expect(layers()).toHaveLength(0);
    }
    const taken = new KeyboardEvent("keydown", { key: "e", bubbles: true, cancelable: true });
    row("r0").addEventListener("keydown", (event) => event.preventDefault(), { once: true });
    await act(async () => void row("r0").dispatchEvent(taken));
    expect(layers()).toHaveLength(0);
    await key(row("r0"), { key: "ArrowRight" });
    expect(layerIn("r0")).not.toBeNull();
    // A layer shown by a key is owned by focus, so leaving the list hides it.
    await act(async () => row("r0").blur());
    expect(layers()).toHaveLength(0);
  });

  it("hides on focus leaving the list in a later update, not inside the focus event", async () => {
    await render(<List count={2} />);
    await userEvent.keyboard("{Shift}");
    await act(async () => row("r0").focus());
    expect(layerIn("r0")).not.toBeNull();
    const outside = document.createElement("button");
    document.body.append(outside);
    let during = -1;
    await act(async () => {
      list().dispatchEvent(new FocusEvent("focusout", { bubbles: true, relatedTarget: outside }));
      during = layers().length;
    });
    expect(during).toBe(1);
    expect(layers()).toHaveLength(0);
    outside.remove();
  });

  it("an Escape landing directly on a row that is not yet shown does not summon it", async () => {
    await render(<List count={2} />);
    await key(row("r0"), { key: "Escape" });
    expect(layers()).toHaveLength(0);
  });

  it("stays hidden while held, as while a row's menu is open, and from hide until the pointer next arrives", async () => {
    await render(<List count={3} />);
    await userEvent.hover(row("r0").querySelector("[data-text]")!);
    await act(async () => probe.hover.hold(true));
    expect(layers()).toHaveLength(0);
    await userEvent.hover(row("r1").querySelector("[data-text]")!);
    await act(async () => void pointer(row("r1"), "pointerup", "touch"));
    await userEvent.keyboard("{Shift}");
    await act(async () => row("r2").focus());
    await key(row("r2"), { key: "ArrowDown" });
    expect(layers()).toHaveLength(0);
    await act(async () => probe.hover.hold(false));
    await userEvent.hover(row("r0").querySelector("[data-text]")!);
    expect(layerIn("r0")).not.toBeNull();
    await act(async () => probe.hover.hide());
    expect(layers()).toHaveLength(0);
  });

  it("holds and opens its own menu together: the layer goes and the menu comes in the one commit a menu's own flushSync forces, never a frame with neither", async () => {
    let renders = 0;
    const layer = createRowLayer<string>();
    function Harness() {
      renders++;
      const ref = useRef<HTMLDivElement>(null);
      const rowRef = useRef<HTMLDivElement>(null);
      const [menuOpen, setMenuOpen] = useState(false);
      const hover = useRowHover(ref, layer);
      useLayoutEffect(() => {
        probe.hover = hover;
      });
      useLayoutEffect(() => {
        layer.set(rowRef.current!, "r0");
      }, []);
      return (
        <div ref={ref} data-testid="list" style={{ height: 200 }}>
          <div ref={rowRef} id="r0" style={{ height: 40 }}>
            <span data-text="">Row</span>
          </div>
          {hover.row && createPortal(<span role="toolbar" aria-label="Layer on r0" />, hover.row)}
          {menuOpen && <span role="menu">Menu</span>}
          <button
            type="button"
            // The real menu's own open path (message-parts.tsx's MessageBarLayer): hold and the
            // menu's own state both inside one flushSync, so they draw together or not at all.
            onClick={() =>
              flushSync(() => {
                hover.hold(true);
                setMenuOpen(true);
              })
            }
          >
            Open menu
          </button>
        </div>
      );
    }
    await render(<Harness />);
    await userEvent.hover(row("r0").querySelector("[data-text]")!);
    expect(layerIn("r0")).not.toBeNull();
    const before = renders;
    await act(async () => (page.getByRole("button", { name: "Open menu" }).element() as HTMLElement).click());
    expect(layerIn("r0")).toBeNull();
    expect(page.getByRole("menu").element()).not.toBeNull();
    // One more render, not two: hold's own update never forced a commit of its own ahead of the
    // menu's, which would draw a frame with the layer already gone and the menu not yet there.
    expect(renders).toBe(before + 1);
  });

  it("opening a row's menu does not first pull focus back to the row: that refocus is only for a normal hide", async () => {
    await render(<List count={2} />);
    await userEvent.hover(row("r0").querySelector("[data-text]")!);
    await act(async () => page.getByRole("button", { name: "Act" }).element().focus());
    expect(document.activeElement).not.toBe(row("r0"));
    await act(async () => probe.hover.hold(true));
    // The toolbar unmounted with focus still inside it; the browser dropped focus to the page,
    // not to the row, because hold's close does not try to refocus the row the way hide does.
    expect(document.activeElement).not.toBe(row("r0"));
  });

  it("arrives in the same update as a new ref to its list's element, and works", async () => {
    const layer = createRowLayer<string>();
    function Hooked({ container }: { container: RefObject<HTMLElement | null> }) {
      const hover = useRowHover(container, layer);
      useLayoutEffect(() => {
        probe.hover = hover;
      });
      return null;
    }
    // Its ref is a new function in the update the layer arrives in: React detaches the old one, mounts the layer, and
    // only then attaches the new one.
    function Host({ on }: { on: boolean }) {
      const ref = useRef<HTMLElement | null>(null);
      const attach = useCallback(
        (element: HTMLDivElement | null) => {
          ref.current = element;
          return () => void (ref.current = null);
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps -- a new ref function when the layer arrives, on purpose
        [on],
      );
      const rowRef = useRef<HTMLDivElement>(null);
      useLayoutEffect(() => layer.set(rowRef.current!, "r0"), []);
      return (
        <div ref={attach}>
          <div ref={rowRef} id="r0" style={{ height: 40 }}>
            Row
          </div>
          {on ? <Hooked container={ref} /> : null}
        </div>
      );
    }
    const { rerender } = await render(<Host on={false} />);
    await rerender(<Host on />);
    pointer(row("r0"), "pointerover");
    await expect.poll(() => probe.hover.row).toBe(row("r0"));
  });

  it("takes nothing from a pointer that has not moved: the page changing under it neither moves nor hides the layer, until it moves", async () => {
    await render(<List count={3} fields={false} />);
    // The pointer rests over r1's empty end, on a cover over the page, and the layer is on r0 from the keyboard.
    const cover = document.createElement("div");
    cover.setAttribute("style", "position:fixed;inset:0");
    document.body.append(cover);
    const box = row("r1").getBoundingClientRect();
    const at = { x: box.right - 4, y: box.top + 20 };
    await userEvent.hover(cover, { position: at });
    await userEvent.keyboard("{Shift}");
    await act(async () => row("r0").focus());
    expect(layerIn("r0")).not.toBeNull();
    // The cover goes, and r1 is under the pointer: the browser says so with a pointerover where the pointer already was.
    // Chromium sends it from a timer of its own after the layout changes, which a loaded runner can hold past any poll
    // (#842), so unless it has come already the test sends the same event, at the same point, from the element under
    // it: the hook reads where the event is, not who sent it, and the browser's own, arriving later, reads the same.
    let resent = false;
    document.addEventListener("pointerover", () => (resent = true), { once: true });
    await act(async () => cover.remove());
    if (!resent) {
      const under = document.elementFromPoint(at.x, at.y)!;
      await act(async () => void under.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, clientX: at.x, clientY: at.y, pointerType: "mouse" })));
    }
    expect(resent).toBe(true);
    for (let frame = 0; frame < 3; frame++) await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(layerIn("r0")).not.toBeNull();
    expect(probe.hover.via).toBe("focus");
    // Moving, even within r1, which sends no pointerover, brings it there.
    await userEvent.hover(row("r1"), { position: { x: box.width - 8, y: 20 } });
    expect(layerIn("r1")).not.toBeNull();
    expect(probe.hover.via).toBe("pointer");
  });

  it("takes an armed, resting listener out with the layer whose effect armed it: a later layer never hears it", async () => {
    // A layer of its own per render, kept (not swapped out) on the row, so a stale listener from the first layer's
    // effect, were the cleanup not to remove it, would still find the row and could still show it.
    function Harness({ layer }: { layer: RowLayer<string> }) {
      const ref = useRef<HTMLDivElement>(null);
      const rowRef = useRef<HTMLDivElement>(null);
      const hover = useRowHover(ref, layer);
      useLayoutEffect(() => {
        probe.hover = hover;
      });
      useLayoutEffect(() => {
        layer.set(rowRef.current!, "r0");
      }, [layer]);
      return (
        <div ref={ref} data-testid="list" style={{ height: 200 }}>
          <div ref={rowRef} id="r0" style={{ height: 40 }}>
            <span data-text="">Row</span>
          </div>
          {hover.row && createPortal(<span role="toolbar" aria-label="Layer on r0" />, hover.row)}
        </div>
      );
    }
    const { rerender } = await render(<Harness layer={createRowLayer<string>()} />);
    const target = row("r0");
    // Off-screen, so the new effect's own arrival check (what the pointer already rests on) can never find r0 here:
    // only a stale listener from the torn-down effect could show it from here on.
    await act(async () => {
      pointer(target, "pointermove", "mouse", { x: -1000, y: -1000 });
      // A pointerover at the same spot as the last pointermove is a resting one: it shows nothing, but arms the
      // effect's `over` to listen for the next pointermove instead.
      pointer(target, "pointerover", "mouse", { x: -1000, y: -1000 });
    });
    expect(layerIn("r0")).toBeNull();
    // A new layer: the old effect tears down, and its armed pointermove listener should go with it.
    await rerender(<Harness layer={createRowLayer<string>()} />);
    // No pointerover first this time: only the old effect's stale, still-armed listener would show the row now.
    await act(async () => void pointer(target, "pointermove", "mouse", { x: 40, y: 60 }));
    expect(layerIn("r0")).toBeNull();
    expect(probe.hover.row).toBeNull();
  });

  it("takes its own armed, resting listener out once a real move answers it: a later, unrelated move does not reach it twice", async () => {
    await render(<List count={2} />);
    const target = row("r0");
    // Resting, off the layout entirely, so only an armed `over`, still listening for the next
    // pointermove, could explain anything that follows.
    await act(async () => {
      pointer(target, "pointermove", "mouse", { x: -2000, y: -2000 });
      pointer(target, "pointerover", "mouse", { x: -2000, y: -2000 });
    });
    expect(layerIn("r0")).toBeNull();
    // A real move answers it: the layer shows, and `over` should stop listening for every move again.
    await act(async () => void pointer(target, "pointermove", "mouse", { x: 10, y: 10 }));
    expect(layerIn("r0")).not.toBeNull();
    // A later, unrelated move on a different row, with no pointerover of its own: only a leftover
    // listener from the first move would still catch this and move the layer from a bare move.
    await act(async () => void pointer(row("r1"), "pointermove", "mouse", { x: 20, y: 20 }));
    expect(layerIn("r0")).not.toBeNull();
  });

  it("keeps the layer through a scroll that leaves its row where it was, and hides it once a scroll moves the row", async () => {
    await render(<List count={10} />);
    await scrollList(list().scrollHeight);
    await act(async () => void pointer(row("r9").querySelector("[data-text]")!, "pointerover", "mouse", { x: 11, y: 13 }));
    expect(layerIn("r9")).not.toBeNull();
    const top = row("r9").getBoundingClientRect().top;
    // The content above shrinks while the list is at its end: the browser moves the scroll position, and the row stays put.
    await act(async () => {
      const scrolled = new Promise((resolve) => list().addEventListener("scroll", resolve, { once: true }));
      row("r0").style.height = "0px";
      await scrolled;
    });
    expect(row("r9").getBoundingClientRect().top).toBe(top);
    expect(layerIn("r9")).not.toBeNull();
    // A shift under a pixel, as a list rounding its place to the pixel grid makes, keeps it too.
    await act(async () => {
      row("r1").style.height = "40.4px";
      list().dispatchEvent(new Event("scroll"));
    });
    expect(Math.abs(row("r9").getBoundingClientRect().top - top)).toBeGreaterThan(0);
    expect(layerIn("r9")).not.toBeNull();
    await scrollList(-40);
    expect(layers()).toHaveLength(0);
  });

  it("takes the scroll listener out with the layer whose effect added it: scrolling after a layer swap never hides from the old one", async () => {
    function Harness({ layer }: { layer: RowLayer<string> }) {
      const ref = useRef<HTMLDivElement>(null);
      const rowRef = useRef<HTMLDivElement>(null);
      const hover = useRowHover(ref, layer);
      useLayoutEffect(() => {
        probe.hover = hover;
      });
      useLayoutEffect(() => {
        layer.set(rowRef.current!, "r0");
      }, [layer]);
      return (
        <div ref={ref} data-testid="list" style={{ height: 200, overflowY: "auto" }}>
          <div ref={rowRef} id="r0" style={{ height: 40 }}>
            <span data-text="">Row</span>
          </div>
          <div style={{ height: 400 }} />
          {hover.row && createPortal(<span role="toolbar" aria-label="Layer on r0" />, hover.row)}
        </div>
      );
    }
    const { rerender } = await render(<Harness layer={createRowLayer<string>()} />);
    const target = row("r0");
    // A plain pointerover, not a resting one: it shows the row right away, so this effect's `via` is "pointer".
    await act(async () => {
      pointer(target, "pointermove", "mouse", { x: -500, y: -500 });
      pointer(target, "pointerover", "mouse", { x: 10, y: 10 });
    });
    expect(layerIn("r0")).not.toBeNull();
    expect(probe.hover.via).toBe("pointer");
    // A new layer: the old effect tears down, and its scroll listener (always on from mount, not armed like
    // pointermove) should go with it. The new effect's own `via` starts null, so its own scroll handler no-ops.
    await rerender(<Harness layer={createRowLayer<string>()} />);
    await scrollList(20);
    expect(layerIn("r0")).not.toBeNull();
    expect(probe.hover.via).toBe("pointer");
  });

  it("takes the tap listener out with the layer whose effect added it: a touch tap on the row after a layer swap never shows through the old one", async () => {
    // Only the old layer ever gets the row: a new layer's own tap handler, with the row unregistered
    // in it, finds nothing there, so only a stale listener from the torn-down effect could still
    // show it from a touch alone.
    const oldLayer = createRowLayer<string>();
    function Harness({ layer }: { layer: RowLayer<string> }) {
      const ref = useRef<HTMLDivElement>(null);
      const rowRef = useRef<HTMLDivElement>(null);
      const hover = useRowHover(ref, layer);
      useLayoutEffect(() => {
        probe.hover = hover;
      });
      useLayoutEffect(() => {
        oldLayer.set(rowRef.current!, "r0");
      }, []);
      return (
        <div ref={ref} data-testid="list" style={{ height: 200 }}>
          <div ref={rowRef} id="r0" style={{ height: 40 }}>
            <span data-text="">Row</span>
          </div>
          {hover.row && createPortal(<span role="toolbar" aria-label="Layer on r0" />, hover.row)}
        </div>
      );
    }
    const { rerender } = await render(<Harness layer={oldLayer} />);
    const target = row("r0");
    await act(async () => {
      pointer(target, "pointermove", "mouse", { x: -500, y: -500 });
      pointer(target, "pointerover", "mouse", { x: 10, y: 10 });
    });
    expect(layerIn("r0")).not.toBeNull();
    expect(probe.hover.via).toBe("pointer");
    // A new, empty layer: the old effect tears down, and its tap listener should go with it.
    await rerender(<Harness layer={createRowLayer<string>()} />);
    await act(async () => void pointer(target, "pointerup", "touch"));
    expect(probe.hover.via).toBe("pointer");
  });

  it("takes the pointerover listener out with the layer whose effect added it: the pointer coming onto a row after a layer swap never shows it from the old one", async () => {
    // Only the old layer ever gets the row, so the new effect's own pointerover finds no row to show.
    const oldLayer = createRowLayer<string>();
    function Harness({ layer, menu }: { layer: RowLayer<string>; menu?: (row: HTMLElement, at: RowMenuAt) => boolean }) {
      const ref = useRef<HTMLDivElement>(null);
      const rowRef = useRef<HTMLDivElement>(null);
      const hover = useRowHover(ref, layer, { menu });
      useLayoutEffect(() => {
        probe.hover = hover;
      });
      useLayoutEffect(() => {
        oldLayer.set(rowRef.current!, "r0");
      }, []);
      return (
        <div ref={ref} data-testid="list" style={{ height: 200 }}>
          <div ref={rowRef} id="r0" style={{ height: 40 }}>
            <span data-text="">Row</span>
          </div>
          {hover.row && createPortal(<span role="toolbar" aria-label="Layer on r0" />, hover.row)}
        </div>
      );
    }
    const { rerender } = await render(<Harness layer={oldLayer} />);
    await rerender(<Harness layer={createRowLayer<string>()} />);
    const target = row("r0");
    await act(async () => {
      pointer(target, "pointermove", "mouse", { x: -500, y: -500 });
      pointer(target, "pointerover", "mouse", { x: 10, y: 10 });
    });
    expect(layerIn("r0")).toBeNull();
    expect(probe.hover.row).toBeNull();
  });

  it("takes the contextmenu listener out with the layer whose effect added it: a right-click after a layer swap never opens the old one's menu", async () => {
    const oldLayer = createRowLayer<string>();
    function Harness({ layer, menu }: { layer: RowLayer<string>; menu?: (row: HTMLElement, at: RowMenuAt) => boolean }) {
      const ref = useRef<HTMLDivElement>(null);
      const rowRef = useRef<HTMLDivElement>(null);
      const hover = useRowHover(ref, layer, { menu });
      useLayoutEffect(() => {
        probe.hover = hover;
      });
      useLayoutEffect(() => {
        oldLayer.set(rowRef.current!, "r0");
      }, []);
      return (
        <div ref={ref} data-testid="list" style={{ height: 200 }}>
          <div ref={rowRef} id="r0" style={{ height: 40 }}>
            <span data-text="">Row</span>
          </div>
          {hover.row && createPortal(<span role="toolbar" aria-label="Layer on r0" />, hover.row)}
        </div>
      );
    }
    const opened: HTMLElement[] = [];
    const menu = (at: HTMLElement) => (opened.push(at), true);
    const { rerender } = await render(<Harness layer={oldLayer} menu={menu} />);
    await rerender(<Harness layer={createRowLayer<string>()} menu={menu} />);
    const event = new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 12, clientY: 12 });
    await act(async () => void row("r0").querySelector("[data-text]")!.dispatchEvent(event));
    expect(opened).toEqual([]);
    expect(event.defaultPrevented).toBe(false);
  });

  it("takes the focusin listener out with the layer whose effect added it: keyboard focus coming into a row after a layer swap never shows it from the old one", async () => {
    // Only the old layer ever gets the row, so the new effect's own focusin finds no row to show;
    // only a stale listener from the torn-down effect could still show it.
    const oldLayer = createRowLayer<string>();
    function Harness({ layer }: { layer: RowLayer<string> }) {
      const ref = useRef<HTMLDivElement>(null);
      const rowRef = useRef<HTMLDivElement>(null);
      const hover = useRowHover(ref, layer);
      useLayoutEffect(() => {
        probe.hover = hover;
      });
      useLayoutEffect(() => {
        oldLayer.set(rowRef.current!, "r0");
      }, []);
      return (
        <div ref={ref} data-testid="list" style={{ height: 200 }}>
          <div ref={rowRef} id="r0" tabIndex={-1} style={{ height: 40 }}>
            <span data-text="">Row</span>
          </div>
          {hover.row && createPortal(<span role="toolbar" aria-label="Layer on r0" />, hover.row)}
        </div>
      );
    }
    const { rerender } = await render(<Harness layer={oldLayer} />);
    expect(probe.hover.row).toBeNull();
    // A new, empty layer: the old effect tears down, and its focusin listener should go with it.
    await rerender(<Harness layer={createRowLayer<string>()} />);
    await userEvent.keyboard("{Shift}");
    await act(async () => row("r0").focus());
    expect(layerIn("r0")).toBeNull();
    expect(probe.hover.row).toBeNull();
  });

  it("takes the focusout listener out with the layer whose effect added it: focus leaving the list after a layer swap never hides from the old one", async () => {
    // Only the old layer ever gets the row: a new layer's own mount-time arrival check, with the
    // row unregistered in it, finds nothing focused there, so its own via never becomes "focus"
    // and its own focusout handler stays a no-op; only a stale listener from the torn-down effect
    // could still hide from this one's focus alone.
    const oldLayer = createRowLayer<string>();
    function Harness({ layer }: { layer: RowLayer<string> }) {
      const ref = useRef<HTMLDivElement>(null);
      const rowRef = useRef<HTMLDivElement>(null);
      const hover = useRowHover(ref, layer);
      useLayoutEffect(() => {
        probe.hover = hover;
      });
      useLayoutEffect(() => {
        oldLayer.set(rowRef.current!, "r0");
      }, []);
      return (
        <div ref={ref} data-testid="list" style={{ height: 200 }}>
          <div ref={rowRef} id="r0" tabIndex={-1} style={{ height: 40 }}>
            <span data-text="">Row</span>
          </div>
          {hover.row && createPortal(<span role="toolbar" aria-label="Layer on r0" />, hover.row)}
        </div>
      );
    }
    const { rerender } = await render(<Harness layer={oldLayer} />);
    const target = row("r0");
    await userEvent.keyboard("{Shift}");
    await act(async () => target.focus());
    expect(layerIn("r0")).not.toBeNull();
    expect(probe.hover.via).toBe("focus");
    // A new, empty layer: the old effect tears down, and its focusout listener should go with it.
    await rerender(<Harness layer={createRowLayer<string>()} />);
    const outside = document.createElement("button");
    document.body.append(outside);
    await act(async () => void list().dispatchEvent(new FocusEvent("focusout", { relatedTarget: outside })));
    expect(layerIn("r0")).not.toBeNull();
    expect(probe.hover.via).toBe("focus");
    outside.remove();
  });

  it("takes the pointerleave listener out with the layer whose effect added it: the pointer leaving after a layer swap never hides from the old one", async () => {
    function Harness({ layer }: { layer: RowLayer<string> }) {
      const ref = useRef<HTMLDivElement>(null);
      const rowRef = useRef<HTMLDivElement>(null);
      const hover = useRowHover(ref, layer);
      useLayoutEffect(() => {
        probe.hover = hover;
      });
      useLayoutEffect(() => {
        layer.set(rowRef.current!, "r0");
      }, [layer]);
      return (
        <div ref={ref} data-testid="list" style={{ height: 200 }}>
          <div ref={rowRef} id="r0" style={{ height: 40 }}>
            <span data-text="">Row</span>
          </div>
          {hover.row && createPortal(<span role="toolbar" aria-label="Layer on r0" />, hover.row)}
        </div>
      );
    }
    const { rerender } = await render(<Harness layer={createRowLayer<string>()} />);
    const target = row("r0");
    await act(async () => {
      pointer(target, "pointermove", "mouse", { x: -500, y: -500 });
      pointer(target, "pointerover", "mouse", { x: 10, y: 10 });
    });
    expect(layerIn("r0")).not.toBeNull();
    expect(probe.hover.via).toBe("pointer");
    // A new layer: the old effect tears down, and its pointerleave listener should go with it. The
    // new effect's own `via` starts null, so its own pointerleave handler no-ops.
    await rerender(<Harness layer={createRowLayer<string>()} />);
    await act(async () => void pointer(list(), "pointerleave"));
    expect(layerIn("r0")).not.toBeNull();
    expect(probe.hover.via).toBe("pointer");
  });

  it("takes the window blur listener out with the layer whose effect added it: the window losing focus after a layer swap never hides from the old one", async () => {
    // Only the old layer ever gets the row: a new layer's own mount-time arrival check, with the
    // row unregistered in it, finds nothing focused or pointed at there, so its own via stays null
    // and its own blur handler no-ops; only a stale listener from the torn-down effect could still
    // hide from a window blur with the old row and via it closed over.
    const oldLayer = createRowLayer<string>();
    function Harness({ layer }: { layer: RowLayer<string> }) {
      const ref = useRef<HTMLDivElement>(null);
      const rowRef = useRef<HTMLDivElement>(null);
      const hover = useRowHover(ref, layer);
      useLayoutEffect(() => {
        probe.hover = hover;
      });
      useLayoutEffect(() => {
        oldLayer.set(rowRef.current!, "r0");
      }, []);
      return (
        <div ref={ref} data-testid="list" style={{ height: 200 }}>
          <div ref={rowRef} id="r0" style={{ height: 40 }}>
            <span data-text="">Row</span>
          </div>
          {hover.row && createPortal(<span role="toolbar" aria-label="Layer on r0" />, hover.row)}
        </div>
      );
    }
    const { rerender } = await render(<Harness layer={oldLayer} />);
    const target = row("r0");
    await act(async () => {
      pointer(target, "pointermove", "mouse", { x: -500, y: -500 });
      pointer(target, "pointerover", "mouse", { x: 10, y: 10 });
    });
    expect(layerIn("r0")).not.toBeNull();
    expect(probe.hover.via).toBe("pointer");
    // A new, empty layer: the old effect tears down, and its window blur listener should go with it.
    await rerender(<Harness layer={createRowLayer<string>()} />);
    await act(async () => void window.dispatchEvent(new Event("blur")));
    expect(layerIn("r0")).not.toBeNull();
    expect(probe.hover.via).toBe("pointer");
  });

  it("takes the keydown listener out with the layer whose effect added it: a key on the row after a layer swap never shows through the old one", async () => {
    // Only the old layer ever gets the row: a new layer's own keydown handler, with the row
    // unregistered in it, finds nothing there, so it never shows; only a stale listener from the
    // torn-down effect could still show it from a key alone.
    const oldLayer = createRowLayer<string>();
    function Harness({ layer }: { layer: RowLayer<string> }) {
      const ref = useRef<HTMLDivElement>(null);
      const rowRef = useRef<HTMLDivElement>(null);
      const hover = useRowHover(ref, layer);
      useLayoutEffect(() => {
        probe.hover = hover;
      });
      useLayoutEffect(() => {
        oldLayer.set(rowRef.current!, "r0");
      }, []);
      return (
        <div ref={ref} data-testid="list" style={{ height: 200 }}>
          <div ref={rowRef} id="r0" tabIndex={-1} style={{ height: 40 }}>
            <span data-text="">Row</span>
          </div>
          {hover.row && createPortal(<span role="toolbar" aria-label="Layer on r0" />, hover.row)}
        </div>
      );
    }
    const { rerender } = await render(<Harness layer={oldLayer} />);
    // A new, empty layer: the old effect tears down before focus or a key ever lands in the row.
    await rerender(<Harness layer={createRowLayer<string>()} />);
    await act(async () => row("r0").focus());
    expect(layerIn("r0")).toBeNull();
    await key(row("r0"), { key: "a" });
    expect(layerIn("r0")).toBeNull();
  });

  it("takes the pointerdown listener out with the layer whose effect added it: a pointerdown elsewhere after a layer swap never hides a touch-shown row from the old one", async () => {
    // Only the old layer ever gets the row: a new layer's own mount-time arrival check, with the
    // row unregistered in it, finds nothing there, so its own via stays null and its own
    // pointerdown handler no-ops; only a stale listener from the torn-down effect could still hide
    // it, from a touch it alone showed.
    const oldLayer = createRowLayer<string>();
    function Harness({ layer }: { layer: RowLayer<string> }) {
      const ref = useRef<HTMLDivElement>(null);
      const rowRef = useRef<HTMLDivElement>(null);
      const hover = useRowHover(ref, layer);
      useLayoutEffect(() => {
        probe.hover = hover;
      });
      useLayoutEffect(() => {
        oldLayer.set(rowRef.current!, "r0");
      }, []);
      return (
        <div ref={ref} data-testid="list" style={{ height: 200 }}>
          <div ref={rowRef} id="r0" style={{ height: 40 }}>
            <span data-text="">Row</span>
          </div>
          {hover.row && createPortal(<span role="toolbar" aria-label="Layer on r0" />, hover.row)}
        </div>
      );
    }
    const { rerender } = await render(<Harness layer={oldLayer} />);
    await act(async () => void pointer(row("r0"), "pointerup", "touch"));
    expect(layerIn("r0")).not.toBeNull();
    expect(probe.hover.via).toBe("touch");
    // A new, empty layer: the old effect tears down, and its pointerdown listener should go with it.
    await rerender(<Harness layer={createRowLayer<string>()} />);
    await act(async () => void document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerType: "touch" })));
    expect(layerIn("r0")).not.toBeNull();
    expect(probe.hover.via).toBe("touch");
  });

  it("takes the layer's own change listener out with the effect that added it: the old layer's data changing after a layer swap renders nothing", async () => {
    let renders = 0;
    function Harness({ layer }: { layer: RowLayer<string> }) {
      renders++;
      const ref = useRef<HTMLDivElement>(null);
      const rowRef = useRef<HTMLDivElement>(null);
      const hover = useRowHover(ref, layer);
      useLayoutEffect(() => {
        probe.hover = hover;
      });
      useLayoutEffect(() => {
        layer.set(rowRef.current!, "r0");
      }, [layer]);
      return (
        <div ref={ref} data-testid="list" style={{ height: 200 }}>
          <div ref={rowRef} id="r0" style={{ height: 40 }}>
            <span data-text="">Row</span>
          </div>
          {hover.row && createPortal(<span role="toolbar" aria-label="Layer on r0" />, hover.row)}
        </div>
      );
    }
    const oldLayer = createRowLayer<string>();
    const { rerender } = await render(<Harness layer={oldLayer} />);
    await userEvent.hover(row("r0").querySelector("[data-text]")!);
    expect(layerIn("r0")).not.toBeNull();
    // A new layer: the old effect tears down, unsubscribing from the old layer's own changes. The
    // old layer's data changing afterward should no longer reach into a (gone) effect's setState.
    await rerender(<Harness layer={createRowLayer<string>()} />);
    const before = renders;
    await act(async () => void oldLayer.set(row("r0"), "r0-updated"));
    expect(renders).toBe(before);
  });

  it("shows on a row focused from the keyboard, or the pointer rests on, before the layer arrived", async () => {
    function Late() {
      const [shown, setShown] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setShown(true)}>
            Show
          </button>
          {shown ? <List count={2} /> : null}
        </>
      );
    }
    await render(<Late />);
    await act(async () => (page.getByRole("button", { name: "Show" }).element() as HTMLElement).click());
    expect(layers()).toHaveLength(0);
    await act(async () => roots.pop()!.unmount());
    // Focus in a row as the layer's hook first runs.
    const layer = createRowLayer<string>();
    function Focused({ ready }: { ready: boolean }) {
      const ref = useRef<HTMLDivElement>(null);
      useLayoutEffect(() => {
        layer.set(ref.current!, "r0");
        ref.current!.focus();
      }, []);
      return (
        <div>
          <div ref={ref} id="r0" tabIndex={-1}>
            Row
          </div>
          {ready ? <Layer /> : null}
        </div>
      );
    }
    function Layer() {
      const ref = useRef<HTMLElement | null>(null);
      useLayoutEffect(() => {
        ref.current = document.getElementById("r0")!.parentElement;
      });
      const hover = useRowHover(ref, layer);
      useLayoutEffect(() => {
        probe.hover = hover;
      });
      return null;
    }
    await userEvent.keyboard("{Shift}");
    const { rerender } = await render(<Focused ready={false} />);
    await rerender(<Focused ready />);
    expect(probe.hover.row).toBe(row("r0"));
    expect(probe.hover.via).toBe("focus");
    await act(async () => roots.pop()!.unmount());
    // The pointer resting on a row as the layer's hook first runs, with nothing focused in it.
    function Rested({ ready }: { ready: boolean }) {
      const ref = useRef<HTMLDivElement>(null);
      useLayoutEffect(() => {
        layer.set(ref.current!, "r0");
      }, []);
      return (
        <div>
          <div ref={ref} id="r0" style={{ height: 40 }}>
            Row
          </div>
          {ready ? <Layer /> : null}
        </div>
      );
    }
    const rested = await render(<Rested ready={false} />);
    await userEvent.hover(row("r0"));
    await rested.rerender(<Rested ready />);
    expect(probe.hover.row).toBe(row("r0"));
    expect(probe.hover.via).toBe("pointer");
  });

  it.each([
    ["shows nothing on a row drawn under a pointer that has not moved since, until it moves: the page moved, not the person", false],
    ["shows nothing on a row drawn under a pointer whose last press landed on the document, until it moves", true],
  ])("%s", async (_name, pressedOnDocument) => {
    const layer = createRowLayer<string>();
    // A row the pointer went to, then another drawn in its place under the pointer, which stays still (a thread opened by a
    // press, drawn where the pointer pressed), then the layer's code arriving.
    function Swapped({ id, ready }: { id: string; ready: boolean }) {
      const ref = useRef<HTMLDivElement>(null);
      useLayoutEffect(() => {
        const el = ref.current!;
        layer.set(el, id);
        return () => layer.delete(el);
      }, [id]);
      return (
        <div>
          <div ref={ref} key={id} id={id} style={{ height: 40 }}>
            Row {id}
          </div>
          {ready ? <Layer id={id} /> : null}
        </div>
      );
    }
    function Layer({ id }: { id: string }) {
      const ref = useRef<HTMLElement | null>(null);
      useLayoutEffect(() => {
        ref.current = document.getElementById(id)!.parentElement;
      });
      const hover = useRowHover(ref, layer);
      useLayoutEffect(() => {
        probe.hover = hover;
      });
      return null;
    }
    const swapped = await render(<Swapped id="r0" ready={false} />);
    await userEvent.hover(row("r0"));
    if (pressedOnDocument) await act(async () => void document.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse" })));
    await swapped.rerender(<Swapped id="r1" ready={false} />);
    // The browser hit-tests the still pointer again: the new row is under it, and :hover says so.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    await swapped.rerender(<Swapped id="r1" ready />);
    expect(probe.hover.row).toBeNull();
    // Its first move, still on the row, shows it there.
    const box = row("r1").getBoundingClientRect();
    await userEvent.hover(row("r1"), { position: { x: Math.round(box.width / 2) + 3, y: Math.round(box.height / 2) } });
    expect(probe.hover.row).toBe(row("r1"));
    expect(probe.hover.via).toBe("pointer");
  });

  it("a press on a row drawn under a pointer that has not moved is the person's, even on a control in it that keeps the press to itself", async () => {
    const layer = createRowLayer<string>();
    function Swapped({ id, ready }: { id: string; ready: boolean }) {
      const ref = useRef<HTMLDivElement>(null);
      useLayoutEffect(() => {
        const el = ref.current!;
        layer.set(el, id);
        return () => layer.delete(el);
      }, [id]);
      return (
        <div>
          <div ref={ref} key={id} id={id} style={{ height: 40 }}>
            <button type="button" style={{ width: "100%", height: "100%" }} onPointerDown={(event) => event.stopPropagation()}>
              Row {id}
            </button>
          </div>
          {ready ? <Layer id={id} /> : null}
        </div>
      );
    }
    function Layer({ id }: { id: string }) {
      const ref = useRef<HTMLElement | null>(null);
      useLayoutEffect(() => {
        ref.current = document.getElementById(id)!.parentElement;
      });
      const hover = useRowHover(ref, layer);
      useLayoutEffect(() => {
        probe.hover = hover;
      });
      return null;
    }
    const swapped = await render(<Swapped id="r0" ready={false} />);
    await userEvent.hover(row("r0"));
    await swapped.rerender(<Swapped id="r1" ready={false} />);
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    // Pressed where the pointer already was: the row's control stops the press before it bubbles to the page.
    await userEvent.click(row("r1").querySelector("button")!);
    await swapped.rerender(<Swapped id="r1" ready />);
    expect(probe.hover.row).toBe(row("r1"));
    expect(probe.hover.via).toBe("pointer");
  });

  it("forgets where the pointer was once it leaves the page, and only then: a layer arriving later shows on no row under that spot", async () => {
    const layer = createRowLayer<string>();
    function Left({ ready }: { ready: boolean }) {
      const ref = useRef<HTMLDivElement>(null);
      useLayoutEffect(() => {
        layer.set(ref.current!, "r0");
      }, []);
      return (
        <div>
          <div ref={ref} id="r0" style={{ height: 40 }}>
            Row
          </div>
          {ready ? <Layer /> : null}
        </div>
      );
    }
    function Layer() {
      const ref = useRef<HTMLElement | null>(null);
      useLayoutEffect(() => {
        ref.current = document.getElementById("r0")!.parentElement;
      });
      const hover = useRowHover(ref, layer);
      useLayoutEffect(() => {
        probe.hover = hover;
      });
      return null;
    }
    // A pointerout to another element in the page is no leaving: the layer still arrives under the pointer.
    const stayed = await render(<Left ready={false} />);
    await userEvent.hover(row("r0"));
    row("r0").dispatchEvent(new PointerEvent("pointerout", { bubbles: true, pointerType: "mouse", relatedTarget: row("r0").parentElement }));
    await stayed.rerender(<Left ready />);
    expect(probe.hover.row).toBe(row("r0"));
    await act(async () => roots.pop()!.unmount());
    const left = await render(<Left ready={false} />);
    await userEvent.hover(row("r0"));
    // The mouse leaves the page: nothing is under it there any more, though its last move was over the row.
    await userEvent.hover(document.documentElement, { position: { x: -8, y: -8 }, force: true });
    await left.rerender(<Left ready />);
    expect(probe.hover.row).toBeNull();
    expect(probe.hover.via).toBeNull();
  });

  it("takes a pointer that comes back into the page where it left as the person's move: the row it comes back onto shows at once", async () => {
    await render(<List count={2} />);
    const text = row("r0").querySelector("[data-text]")!;
    await userEvent.hover(text);
    expect(layerIn("r0")).not.toBeNull();
    await userEvent.hover(document.documentElement, { position: { x: -8, y: -8 }, force: true });
    expect(layers()).toHaveLength(0);
    // Back to the very spot it left from: the same place, but the person moved there.
    await userEvent.hover(text);
    expect(layerIn("r0")).not.toBeNull();
    expect(probe.hover.via).toBe("pointer");
  });

  it("a last-seen pointer spot on a row the pointer moved onto, then left with no event the page could see, shows on no row there", async () => {
    const layer = createRowLayer<string>();
    function Stale({ ready }: { ready: boolean }) {
      const ref = useRef<HTMLDivElement>(null);
      useLayoutEffect(() => {
        layer.set(ref.current!, "r0");
      }, []);
      return (
        <div>
          <div ref={ref} id="r0" style={{ height: 40 }}>
            Row
          </div>
          <div id="away" style={{ height: 40 }}>
            Away
          </div>
          {ready ? <Layer /> : null}
        </div>
      );
    }
    function Layer() {
      const ref = useRef<HTMLElement | null>(null);
      useLayoutEffect(() => {
        ref.current = document.getElementById("r0")!.parentElement;
      });
      const hover = useRowHover(ref, layer);
      useLayoutEffect(() => {
        probe.hover = hover;
      });
      return null;
    }
    const stale = await render(<Stale ready={false} />);
    await userEvent.hover(document.getElementById("away")!);
    // The last move the page saw was onto the row, but the pointer is elsewhere now (a tab or window switch took it
    // away unseen): the page's own :hover says so.
    const box = row("r0").getBoundingClientRect();
    row("r0").dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse", clientX: box.x + 4, clientY: box.y + 4 }));
    await stale.rerender(<Stale ready />);
    expect(probe.hover.row).toBeNull();
  });

  it("a stale last-seen pointer spot that no longer matches the page's own hover state shows on no row there (ourostack/ouro-ui#3617)", async () => {
    // A pointer tracked at a coordinate, left there with no event the page could see when it moved
    // away (parked off the viewport between tests; a real tab or window switch), must count for
    // nothing once a row arrives there: the browser's own live :hover state at that spot, never the
    // tracked coordinate alone, says whether the pointer is really there.
    const layer = createRowLayer<string>();
    function List() {
      const ref = useRef<HTMLDivElement | null>(null);
      const r0 = useRef<HTMLDivElement>(null);
      useLayoutEffect(() => {
        layer.set(r0.current!, "r0");
      }, []);
      const hover = useRowHover(ref, layer);
      useLayoutEffect(() => {
        probe.hover = hover;
      });
      return (
        <div ref={ref}>
          <div ref={r0} id="r0" style={{ position: "fixed", top: 0, left: 0, height: 40, width: 200 }}>
            Row
          </div>
        </div>
      );
    }
    // The real, automated pointer never rests here: only a synthetic move the test dispatches
    // directly sets the tracked coordinate, as a document-level listener sees a stray move reaching
    // no component of this page yet mounted.
    document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse", clientX: 4, clientY: 4 }));
    await render(<List />);
    expect(probe.hover.row).toBeNull();
    expect(probe.hover.via).toBeNull();
  });

  it("finds no row for a document with nothing of its own focused as the layer mounts (document.activeElement itself null)", async () => {
    // A live, attached document's own activeElement is an Element even with nothing deliberately
    // focused (the spec falls back to <body>), so no real page ever reaches rowOf with a target
    // that is neither an Element nor null's own counted case. A document that is not fully active
    // (a detached iframe's) is the one place the spec allows null itself; stub it rather than detach
    // a real iframe, which no test here can do without flaking the host page around it.
    const layer = createRowLayer<string>();
    function List() {
      const ref = useRef<HTMLDivElement | null>(null);
      const r0 = useRef<HTMLDivElement>(null);
      useLayoutEffect(() => {
        layer.set(r0.current!, "r0");
      }, []);
      const hover = useRowHover(ref, layer);
      useLayoutEffect(() => {
        probe.hover = hover;
      });
      return (
        <div ref={ref}>
          <div ref={r0} id="r0" style={{ height: 40 }}>
            Row
          </div>
        </div>
      );
    }
    const activeElement = vi.spyOn(document, "activeElement", "get").mockReturnValue(null);
    try {
      await render(<List />);
      expect(probe.hover.row).toBeNull();
      expect(probe.hover.via).toBeNull();
    } finally {
      activeElement.mockRestore();
    }
  });

  it("shows on a row focused from the keyboard, or the pointer rests on, in the commit a layer arriving after its list mounts in", async () => {
    const layer = createRowLayer<string>();
    // What the layer's first commit leaves committed before anything else can run: nothing paints between a task and
    // its microtasks, so a row shown by then is in the frame the layer arrives in.
    const first: { row?: HTMLElement | null; via?: string | null } = {};
    function Layer({ list }: { list: RefObject<HTMLDivElement | null> }) {
      const hover = useRowHover(list, layer);
      const committed = useRef<{ row: HTMLElement | null; via: string | null }>({ row: null, via: null });
      useLayoutEffect(() => {
        committed.current = { row: hover.row, via: hover.via };
        probe.hover = hover;
      });
      useLayoutEffect(() => {
        queueMicrotask(() => Object.assign(first, committed.current));
      }, []);
      return null;
    }
    function Rows({ ready, focus }: { ready: boolean; focus: boolean }) {
      const list = useRef<HTMLDivElement>(null);
      const ref = useRef<HTMLDivElement>(null);
      const other = useRef<HTMLDivElement>(null);
      useLayoutEffect(() => {
        layer.set(ref.current!, "r0");
        layer.set(other.current!, "r1");
        if (focus) ref.current!.focus();
      }, [focus]);
      return (
        <div ref={list}>
          <div ref={ref} id="r0" tabIndex={-1} style={{ height: 40 }}>
            Row
          </div>
          <div ref={other} id="r1" tabIndex={-1} style={{ height: 40 }}>
            Other row
          </div>
          {ready ? <Layer list={list} /> : null}
        </div>
      );
    }
    const arrive = async (focus: boolean) => {
      for (const key of Object.keys(first)) delete first[key as keyof typeof first];
      flushSync(() => roots.at(-1)!.render(<Rows ready focus={focus} />));
      await act(async () => {});
    };
    // Focus already in a row, from the keyboard.
    await userEvent.keyboard("{Shift}");
    await render(<Rows ready={false} focus />);
    await arrive(true);
    expect(first).toEqual({ row: row("r0"), via: "focus" });
    // Another row leaving the layer leaves it where it is.
    await act(async () => layer.delete(row("r1")));
    expect(probe.hover.row).toBe(row("r0"));
    await act(async () => roots.pop()!.unmount());
    // The pointer resting on a row, nothing focused.
    await render(<Rows ready={false} focus={false} />);
    await userEvent.hover(row("r0"));
    await arrive(false);
    expect(first).toEqual({ row: row("r0"), via: "pointer" });
    await act(async () => roots.pop()!.unmount());
    // Focus in a row from a click: the pointer's, not the keyboard's, so it shows for the pointer resting there.
    await render(<Rows ready={false} focus={false} />);
    await userEvent.click(row("r0"));
    expect(document.activeElement).toBe(row("r0"));
    await arrive(false);
    expect(first).toEqual({ row: row("r0"), via: "pointer" });
  });

  it("a list inside a row stops looking for a row at its own root: it never reaches past it to an ancestor row of the same shared layer", async () => {
    const layer = createRowLayer<string>();
    function Inner({ container }: { container: RefObject<HTMLDivElement | null> }) {
      const hover = useRowHover(container, layer);
      useLayoutEffect(() => {
        probe.hover = hover;
      });
      return null;
    }
    function Outer() {
      const outerRef = useRef<HTMLDivElement>(null);
      const innerRef = useRef<HTMLDivElement>(null);
      useRowHover(outerRef, layer);
      useLayoutEffect(() => {
        layer.set(outerRef.current!, "outer");
      }, []);
      return (
        <div ref={outerRef} data-testid="list">
          <div ref={innerRef}>
            <span data-text="">Plain</span>
          </div>
          <Inner container={innerRef} />
        </div>
      );
    }
    const { host } = await render(<Outer />);
    await userEvent.hover(host.querySelector("[data-text]")!);
    // The inner list's own root holds nothing of its own here; an outer row that happens to share
    // its layer is still not the inner list's to claim.
    expect(probe.hover.row).toBeNull();
  });

  it("a shown row's own data changing reaches the layer too, even though the row it is shown on does not", async () => {
    const layer = createRowLayer<string>();
    function Harness() {
      const ref = useRef<HTMLDivElement>(null);
      const rowRef = useRef<HTMLDivElement>(null);
      const hover = useRowHover(ref, layer);
      useLayoutEffect(() => {
        probe.hover = hover;
      });
      useLayoutEffect(() => {
        layer.set(rowRef.current!, "v1");
      }, []);
      return (
        <div ref={ref} data-testid="list" style={{ height: 200 }}>
          <div ref={rowRef} id="r0" style={{ height: 40 }}>
            <span data-text="">Row</span>
          </div>
          {hover.row && createPortal(<span role="toolbar" aria-label={`Layer shows ${layer.get(hover.row)}`} />, hover.row)}
        </div>
      );
    }
    await render(<Harness />);
    await userEvent.hover(row("r0").querySelector("[data-text]")!);
    expect(layers()[0]?.getAttribute("aria-label")).toBe("Layer shows v1");
    // The row stays the one shown; only its data changes. The list's own re-render (not a new
    // show()) is what carries the new data to the layer.
    await act(async () => void layer.set(row("r0"), "v2"));
    expect(layers()[0]?.getAttribute("aria-label")).toBe("Layer shows v2");
  });

  it("calling hide or hold before the layer's own effect has set up its api is a no-op, not a crash", async () => {
    function Harness() {
      const ref = useRef<HTMLDivElement>(null);
      const [layer] = useState(() => createRowLayer<string>());
      const hover = useRowHover(ref, layer);
      // This layout effect runs before the hook's own useEffect (every useLayoutEffect in the
      // commit runs before any useEffect), so api.current is still null here.
      useLayoutEffect(() => {
        hover.hide();
        hover.hold(true);
      });
      useLayoutEffect(() => {
        probe.hover = hover;
      });
      return <div ref={ref} data-testid="list" />;
    }
    await render(<Harness />);
    expect(probe.hover.row).toBeNull();
  });

  it("skips elementFromPoint on mount when the pointer is outside the list or keyboard focus already owns a row", async () => {
    const outside = document.createElement("button");
    outside.textContent = "Sidebar";
    outside.style.cssText = "position:fixed;top:0;left:0;width:80px;height:40px";
    document.body.append(outside);
    try {
      await userEvent.hover(outside);
      const hitTest = vi.spyOn(document, "elementFromPoint");
      try {
        await render(
          <div style={{ marginLeft: 120 }}>
            <List count={2} />
          </div>,
        );
        expect(hitTest).not.toHaveBeenCalled();
        expect(probe.hover.row).toBeNull();
      } finally {
        hitTest.mockRestore();
      }
      await act(async () => roots.pop()!.unmount());

      // Keyboard focus on a row as the layer arrives skips elementFromPoint even while the pointer rests over the list.
      const layer = createRowLayer<string>();
      function FocusedWithPointer({ ready }: { ready: boolean }) {
        const listRef = useRef<HTMLDivElement>(null);
        const rowRef = useRef<HTMLDivElement>(null);
        useLayoutEffect(() => {
          layer.set(rowRef.current!, "r0");
        }, []);
        return (
          <div ref={listRef} style={{ marginTop: 60 }}>
            <div ref={rowRef} id="r0" tabIndex={-1} style={{ height: 40 }}>
              Row
            </div>
            {ready ? <Layer list={listRef} /> : null}
          </div>
        );
      }
      function Layer({ list: listRef }: { list: RefObject<HTMLDivElement | null> }) {
        const hover = useRowHover(listRef, layer);
        useLayoutEffect(() => {
          probe.hover = hover;
        });
        return null;
      }
      const view = await render(<FocusedWithPointer ready={false} />);
      await userEvent.hover(row("r0"));
      await userEvent.keyboard("{Shift}");
      await act(async () => row("r0").focus());
      const keyboardHitTest = vi.spyOn(document, "elementFromPoint");
      try {
        await view.rerender(<FocusedWithPointer ready />);
        expect(keyboardHitTest).not.toHaveBeenCalled();
        expect(probe.hover.row).toBe(row("r0"));
        expect(probe.hover.via).toBe("focus");
      } finally {
        keyboardHitTest.mockRestore();
      }
      await act(async () => roots.pop()!.unmount());

      // When root is physically hovered but pointerAt is off-screen, elementFromPoint returns null cleanly without throwing.
      const offscreen = await render(<FocusedWithPointer ready={false} />);
      await userEvent.hover(row("r0"));
      document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "mouse", clientX: -1000, clientY: -1000 }));
      await offscreen.rerender(<FocusedWithPointer ready />);
      expect(probe.hover.row).toBeNull();
      await act(async () => roots.pop()!.unmount());

      // When root matches :hover but pointerAt was cleared to null (e.g. after touch), mount skips elementFromPoint instead of dereferencing null.
      const touchCleared = await render(<FocusedWithPointer ready={false} />);
      await userEvent.hover(row("r0"));
      document.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerType: "touch", clientX: 1, clientY: 1 }));
      const touchHitTest = vi.spyOn(document, "elementFromPoint");
      try {
        await touchCleared.rerender(<FocusedWithPointer ready />);
        expect(touchHitTest).not.toHaveBeenCalled();
        expect(probe.hover.row).toBeNull();
      } finally {
        touchHitTest.mockRestore();
      }
    } finally {
      outside.remove();
    }
  });

  it("keeps and restores the layer while the pointer rests on a portaled tooltip owned by a row, and hides it once the pointer leaves the tooltip", async () => {
    const tooltip = document.createElement("div");
    tooltip.setAttribute("data-ouro", "tooltip");
    const tipText = document.createElement("span");
    tipText.textContent = "Reply";
    tooltip.append(tipText);
    const outside = document.createElement("div");
    outside.textContent = "Outside";
    document.body.append(tooltip, outside);
    try {
      await render(<List count={2} />);
      const trigger = row("r0").querySelector("button")!;
      trigger.setAttribute("data-base-ui-tooltip-trigger", "");
      trigger.setAttribute("data-popup-open", "");
      await userEvent.hover(row("r0").querySelector("[data-text]")!);
      expect(layerIn("r0")).not.toBeNull();
      // Moving straight from the list onto the portaled tooltip keeps the layer open.
      await act(async () => void list().dispatchEvent(new PointerEvent("pointerleave", { bubbles: false, pointerType: "mouse", relatedTarget: tipText })));
      expect(layerIn("r0")).not.toBeNull();
      // Leaving the tooltip for something outside the list hides the layer, even while the trigger still carries data-popup-open.
      await act(async () => {
        pointer(outside, "pointermove", "mouse", { x: 1, y: 1 });
        pointer(outside, "pointerover", "mouse", { x: 2, y: 2 });
      });
      expect(layers()).toHaveLength(0);
      // Returning from outside onto the portaled tooltip restores the row's layer.
      await act(async () => {
        pointer(tipText, "pointermove", "mouse", { x: 10, y: 10 });
        pointer(tipText, "pointerover", "mouse", { x: 12, y: 12 });
      });
      expect(layerIn("r0")).not.toBeNull();
      expect(probe.hover.via).toBe("pointer");
      // A touch pointerover or resting pointerover over the tooltip, or a held layer, never shows it.
      await act(async () => probe.hover.hide());
      await act(async () => void pointer(tipText, "pointerover", "touch", { x: 14, y: 14 }));
      expect(layers()).toHaveLength(0);
      await act(async () => {
        pointer(tipText, "pointermove", "mouse", { x: 20, y: 20 });
        pointer(tipText, "pointerover", "mouse", { x: 20, y: 20 });
      });
      expect(layers()).toHaveLength(0);
      await act(async () => probe.hover.hold(true));
      await act(async () => {
        pointer(tipText, "pointermove", "mouse", { x: 22, y: 22 });
        pointer(tipText, "pointerover", "mouse", { x: 24, y: 24 });
      });
      expect(layers()).toHaveLength(0);
      await act(async () => probe.hover.hold(false));
      // A pointer moving outside the list never hides a keyboard-shown layer.
      await userEvent.keyboard("{Shift}");
      await act(async () => row("r0").focus());
      expect(probe.hover.via).toBe("focus");
      await act(async () => {
        pointer(outside, "pointermove", "mouse", { x: 30, y: 30 });
        pointer(outside, "pointerover", "mouse", { x: 32, y: 32 });
      });
      expect(layerIn("r0")).not.toBeNull();
      expect(probe.hover.via).toBe("focus");
      // Leaving the list for a tooltip owned by no trigger inside it still hides the layer.
      trigger.removeAttribute("data-popup-open");
      await userEvent.hover(row("r1").querySelector("[data-text]")!);
      expect(probe.hover.via).toBe("pointer");
      await act(async () => void list().dispatchEvent(new PointerEvent("pointerleave", { bubbles: false, pointerType: "mouse", relatedTarget: tipText })));
      expect(layers()).toHaveLength(0);
    } finally {
      tooltip.remove();
      outside.remove();
    }
  });

  it("takes the document pointerover listener out with the layer whose effect added it: hovering outside after a layer swap never hides from the old one", async () => {
    const oldLayer = createRowLayer<string>();
    const outside = document.createElement("div");
    document.body.append(outside);
    function Harness({ layer }: { layer: RowLayer<string> }) {
      const ref = useRef<HTMLDivElement>(null);
      const rowRef = useRef<HTMLDivElement>(null);
      const hover = useRowHover(ref, layer);
      useLayoutEffect(() => {
        probe.hover = hover;
      });
      useLayoutEffect(() => {
        oldLayer.set(rowRef.current!, "r0");
      }, []);
      return (
        <div ref={ref} data-testid="list" style={{ height: 200 }}>
          <div ref={rowRef} id="r0" style={{ height: 40 }}>
            <span data-text="">Row</span>
          </div>
          {hover.row && createPortal(<span role="toolbar" aria-label="Layer on r0" />, hover.row)}
        </div>
      );
    }
    try {
      const { rerender } = await render(<Harness layer={oldLayer} />);
      await act(async () => {
        pointer(row("r0"), "pointermove", "mouse", { x: -500, y: -500 });
        pointer(row("r0"), "pointerover", "mouse", { x: 10, y: 10 });
      });
      expect(layerIn("r0")).not.toBeNull();
      await rerender(<Harness layer={createRowLayer<string>()} />);
      await act(async () => {
        pointer(outside, "pointermove", "mouse", { x: 40, y: 40 });
        pointer(outside, "pointerover", "mouse", { x: 42, y: 42 });
      });
      expect(layerIn("r0")).not.toBeNull();
      expect(probe.hover.via).toBe("pointer");
    } finally {
      outside.remove();
    }
  });
});
