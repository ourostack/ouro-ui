import { afterEach, describe, expect, it, vi } from "vitest";
import { guardDialogFocusListeners } from "@/registry/ouro/components/ouro/dialog/dialog-styles";

let popup: HTMLDivElement;
const fresh = () => {
  popup = document.createElement("div");
  document.body.append(popup);
  return popup;
};
afterEach(() => popup.remove());

describe("guardDialogFocusListeners", () => {
  it("never attaches a bubbling focusin listener, and removing it is harmless", () => {
    const listener = vi.fn();
    guardDialogFocusListeners(fresh());
    popup.addEventListener("focusin", listener);
    popup.dispatchEvent(new FocusEvent("focusin"));
    popup.removeEventListener("focusin", listener);
    expect(listener).not.toHaveBeenCalled();
  });

  it("keeps capture listeners and other event types", () => {
    const capture = vi.fn();
    const click = vi.fn();
    guardDialogFocusListeners(fresh());
    const object = vi.fn();
    popup.addEventListener("focusin", capture, true);
    popup.addEventListener("focusin", object, { capture: true });
    popup.addEventListener("click", click);
    popup.dispatchEvent(new FocusEvent("focusin"));
    popup.click();
    expect(capture).toHaveBeenCalledTimes(1);
    expect(object).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);
    popup.removeEventListener("focusin", capture, true);
    popup.removeEventListener("click", click);
    popup.click();
    expect(click).toHaveBeenCalledTimes(1);
  });

  it("runs a focusout listener while open, and skips it once closed or ending", () => {
    const fn = vi.fn();
    const object = { handleEvent: vi.fn() };
    guardDialogFocusListeners(fresh());
    popup.addEventListener("focusout", fn);
    popup.addEventListener("focusout", object);
    popup.dispatchEvent(new FocusEvent("focusout"));
    expect(fn).toHaveBeenCalledTimes(1);
    expect(object.handleEvent).toHaveBeenCalledTimes(1);
    popup.setAttribute("data-closed", "");
    popup.dispatchEvent(new FocusEvent("focusout"));
    popup.removeAttribute("data-closed");
    popup.setAttribute("data-ending-style", "");
    popup.dispatchEvent(new FocusEvent("focusout"));
    expect(fn).toHaveBeenCalledTimes(1);
    popup.removeAttribute("data-ending-style");
    popup.removeEventListener("focusout", fn);
    popup.dispatchEvent(new FocusEvent("focusout"));
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("calls a focusout listener on the popup, once for a repeated add, and ignores a null listener", () => {
    const spy = vi.fn();
    guardDialogFocusListeners(fresh());
    popup.addEventListener("focusout", spy);
    popup.addEventListener("focusout", spy);
    popup.addEventListener("focusout", null);
    popup.removeEventListener("focusout", null);
    popup.dispatchEvent(new FocusEvent("focusout"));
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.contexts[0]).toBe(popup);
  });

  it("puts the popup's own methods back, whether or not it had its own", () => {
    const bare = fresh();
    const undo = guardDialogFocusListeners(bare);
    expect(Object.getOwnPropertyDescriptor(bare, "addEventListener")).toBeDefined();
    undo();
    expect(Object.getOwnPropertyDescriptor(bare, "addEventListener")).toBeUndefined();
    expect(Object.getOwnPropertyDescriptor(bare, "removeEventListener")).toBeUndefined();

    const own = fresh();
    const add = vi.fn();
    const remove = vi.fn();
    Object.defineProperty(own, "addEventListener", { value: add, configurable: true, writable: true });
    Object.defineProperty(own, "removeEventListener", { value: remove, configurable: true, writable: true });
    guardDialogFocusListeners(own)();
    expect(own.addEventListener).toBe(add);
    expect(own.removeEventListener).toBe(remove);
  });
});
