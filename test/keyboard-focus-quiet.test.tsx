import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { ToggleGroup } from "@/registry/ouro/components/ouro/toggle/toggle-group";
import { Toolbar } from "@/registry/ouro/components/ouro/toolbar/toolbar";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

let root: Root | undefined;
let host: HTMLElement | undefined;
afterEach(async () => {
  await act(() => root?.unmount());
  host?.remove();
  root = host = undefined;
});

async function mount(node: React.ReactNode) {
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(() => root!.render(node));
  return host;
}

const quiet = (el: Element) => {
  const style = getComputedStyle(el);
  return style.transitionDuration.split(",").every((d) => Number.parseFloat(d) === 0);
};

describe("keyboard focus changes state at once", () => {
  it("leaves a Button focused by Tab with no transition", async () => {
    const page = await mount(<Button>Save</Button>);
    const button = page.querySelector("button")!;
    expect(quiet(button)).toBe(false);
    await pressTab();
    expect(document.activeElement).toBe(button);
    expect(quiet(button)).toBe(true);
  });

  it("leaves the toggles of a ToggleGroup and a Toolbar focused by Tab with no transition", async () => {
    const page = await mount(
      <>
        <ToggleGroup label="Style" hideLabel items={[{ value: "a", label: "Alpha" }, { value: "b", label: "Beta" }]} value={[]} onValueChange={() => {}} multiple />
        <Toolbar label="Edit" items={[{ type: "button", label: "Copy", onClick: () => {} }]} />
      </>,
    );
    for (const control of page.querySelectorAll<HTMLElement>('[data-ouro-control]:is(button, [role="button"], [role="radio"], [role="checkbox"])')) {
      control.focus();
      expect(control.matches(":focus-visible")).toBe(true);
      expect(quiet(control)).toBe(true);
    }
  });

  it("keeps the transitions of a Button a pointer pressed", async () => {
    const page = await mount(<Button>Save</Button>);
    const button = page.querySelector("button")!;
    await userEvent.click(button);
    expect(button.hasAttribute("data-ouro-pressed-focus")).toBe(true);
    expect(quiet(button)).toBe(false);
  });

  it("keeps the animation of a container and a slider that hold keyboard focus", async () => {
    const page = await mount(
      <>
        <div role="dialog" aria-label="Sheet" data-ouro="dialog" tabIndex={0} style={{ transition: "opacity 300ms" }} />
        <div role="slider" aria-label="Level" aria-valuenow={1} data-ouro="slider" tabIndex={0} style={{ transition: "transform 150ms" }} />
        <div data-ouro-composer-frame data-ouro="composer" tabIndex={0} style={{ transition: "height 200ms" }} />
      </>,
    );
    for (const el of page.querySelectorAll<HTMLElement>("[tabindex]")) {
      await pressTab();
      expect(document.activeElement).toBe(el);
      expect(el.matches(":focus-visible")).toBe(true);
      expect(quiet(el)).toBe(false);
    }
  });
});
