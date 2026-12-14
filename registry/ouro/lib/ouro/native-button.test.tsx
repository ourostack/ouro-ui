import type { ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { NativeButton } from "@/registry/ouro/lib/ouro/native-button";

const roots: Root[] = [];
const hosts: HTMLElement[] = [];

async function render(node: ReactNode) {
  const container = document.createElement("div");
  document.body.append(container);
  hosts.push(container);
  const root = createRoot(container);
  roots.push(root);
  await act(async () => root.render(node));
  return { container };
}

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const host of hosts.splice(0)) host.remove();
});

const press = (el: Element, type: string, init: object = {}) => {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.assign(event, init);
  el.dispatchEvent(event);
  return event;
};

describe("NativeButton", () => {
  it("renders a button of type button that runs its handlers", async () => {
    const onClick = vi.fn();
    const onMouseDown = vi.fn();
    const onPointerDown = vi.fn();
    const onKeyDown = vi.fn();
    const onKeyUp = vi.fn();
    const { container } = await render(
      <NativeButton onClick={onClick} onMouseDown={onMouseDown} onPointerDown={onPointerDown} onKeyDown={onKeyDown} onKeyUp={onKeyUp}>
        Save
      </NativeButton>,
    );
    const button = container.querySelector("button")!;
    expect(button.getAttribute("type")).toBe("button");
    expect(button.hasAttribute("disabled")).toBe(false);
    expect(button.hasAttribute("aria-disabled")).toBe(false);
    expect(button.hasAttribute("data-disabled")).toBe(false);
    expect(button.hasAttribute("tabindex")).toBe(false);
    button.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    expect(press(button, "keydown", { key: "Enter" }).defaultPrevented).toBe(false);
    press(button, "keyup", { key: "Enter" });
    button.click();
    for (const fn of [onClick, onMouseDown, onPointerDown, onKeyDown, onKeyUp]) expect(fn).toHaveBeenCalledTimes(1);
  });

  it("passes a type, a ref and its other props through", async () => {
    let held: HTMLButtonElement | null = null;
    const { container } = await render(
      <NativeButton type="submit" ref={(el: HTMLButtonElement | null) => { held = el; }} aria-label="Go" tabIndex={-1}>
        Go
      </NativeButton>,
    );
    const button = container.querySelector("button")!;
    expect(button.getAttribute("type")).toBe("submit");
    expect(held).toBe(button);
    expect(button.getAttribute("aria-label")).toBe("Go");
    expect(button.getAttribute("tabindex")).toBe("-1");
  });

  it("keeps an app's own aria-disabled when it is not disabled", async () => {
    const { container } = await render(<NativeButton aria-disabled="true">Save</NativeButton>);
    expect(container.querySelector("button")!.getAttribute("aria-disabled")).toBe("true");
  });

  it("keeps an app's own data-disabled when it is not disabled", async () => {
    const { container } = await render(<NativeButton data-disabled="">Save</NativeButton>);
    expect(container.querySelector("button")!.hasAttribute("data-disabled")).toBe(true);
  });

  it("disables the element and silences every handler when disabled", async () => {
    const onClick = vi.fn();
    const onMouseDown = vi.fn();
    const onPointerDown = vi.fn();
    const onKeyDown = vi.fn();
    const onKeyUp = vi.fn();
    const { container } = await render(
      <NativeButton disabled onClick={onClick} onMouseDown={onMouseDown} onPointerDown={onPointerDown} onKeyDown={onKeyDown} onKeyUp={onKeyUp}>
        Save
      </NativeButton>,
    );
    const button = container.querySelector("button")!;
    expect(button.disabled).toBe(true);
    expect(button.hasAttribute("aria-disabled")).toBe(false);
    expect(button.getAttribute("data-disabled")).toBe("");
    // A disabled button gets no events from the browser, so they are sent straight to React's listeners.
    for (const type of ["click", "mousedown", "pointerdown", "keydown", "keyup"]) press(button, type);
    for (const fn of [onClick, onMouseDown, onPointerDown, onKeyDown, onKeyUp]) expect(fn).not.toHaveBeenCalled();
  });

  it("stays focusable with aria-disabled, blocks its handlers and the keys but Tab", async () => {
    const onClick = vi.fn();
    const onMouseDown = vi.fn();
    const onPointerDown = vi.fn();
    const onKeyDown = vi.fn();
    const onKeyUp = vi.fn();
    const { container } = await render(
      <NativeButton disabled focusableWhenDisabled onClick={onClick} onMouseDown={onMouseDown} onPointerDown={onPointerDown} onKeyDown={onKeyDown} onKeyUp={onKeyUp}>
        Save
      </NativeButton>,
    );
    const button = container.querySelector("button")!;
    expect(button.hasAttribute("disabled")).toBe(false);
    expect(button.getAttribute("aria-disabled")).toBe("true");
    expect(button.getAttribute("data-disabled")).toBe("");
    button.focus();
    expect(document.activeElement).toBe(button);
    expect(press(button, "click").defaultPrevented).toBe(true);
    expect(press(button, "pointerdown").defaultPrevented).toBe(true);
    expect(press(button, "mousedown").defaultPrevented).toBe(false);
    expect(press(button, "keydown", { key: "Enter" }).defaultPrevented).toBe(true);
    expect(press(button, "keydown", { key: "Tab" }).defaultPrevented).toBe(false);
    press(button, "keyup", { key: "Enter" });
    for (const fn of [onClick, onMouseDown, onPointerDown, onKeyDown, onKeyUp]) expect(fn).not.toHaveBeenCalled();
  });

  it("is not focusable-when-disabled just by being enabled", async () => {
    const onKeyDown = vi.fn();
    const { container } = await render(
      <NativeButton focusableWhenDisabled onKeyDown={onKeyDown}>
        Save
      </NativeButton>,
    );
    const button = container.querySelector("button")!;
    expect(button.hasAttribute("aria-disabled")).toBe(false);
    expect(press(button, "keydown", { key: "Enter" }).defaultPrevented).toBe(false);
    expect(onKeyDown).toHaveBeenCalledTimes(1);
  });
});
