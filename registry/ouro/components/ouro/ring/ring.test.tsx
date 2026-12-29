import { useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { Ring, type RingProps } from "@/registry/ouro/components/ouro/ring/ring";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { onTop, nearestStop } from "@/registry/ouro/lib/ouro/turn";
import { expectGestureSettle, expectNoMotion } from "@/registry/ouro/lib/ouro/testing/motion";

const options = [
  { value: "small", label: "Small" },
  { value: "medium", label: "Medium" },
  { value: "large", label: "Large" },
  { value: "family", label: "Family" },
];

const roots: Root[] = [];
const hosts: HTMLElement[] = [];
let clock = 1000;

/** How far the ring has turned, in degrees. */
const turned = (slider: HTMLElement) => Number.parseFloat(slider.style.getPropertyValue("--ouro-ring-turned"));

/** The label of the choice drawn at the top. */
const atTop = (slider: HTMLElement) => options[onTop(turned(slider), options.length)]!.label;

const resting = (slider: HTMLElement) => expect.poll(() => slider.hasAttribute("data-ouro-settling")).toBe(false);

/** A ring whose value the app keeps, as most apps do. */
function Kept({ told, take = () => true }: { told?: (value: string) => void; take?: (value: string) => boolean }) {
  const [value, setValue] = useState("small");
  return (
    <>
      <Ring
        label="Size"
        options={options}
        value={value}
        onValueChange={(next) => {
          told?.(next);
          if (take(next)) setValue(next);
        }}
      />
      <button type="button" onClick={() => setValue("large")}>
        Choose large
      </button>
    </>
  );
}

async function render(node: ReactNode) {
  const host = document.createElement("div");
  host.style.width = "256px";
  host.style.margin = "24px";
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return { host, slider: host.querySelector<HTMLElement>('[role="slider"]')! };
}

function ring(props: Partial<RingProps> = {}) {
  return <Ring label="Size" options={options} {...props} />;
}

async function pointer(target: HTMLElement, type: string, angle: number, ms = 16, from = 80): Promise<void> {
  const box = target.getBoundingClientRect();
  const radians = (angle * Math.PI) / 180;
  clock += ms;
  const event = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    pointerId: 1,
    pointerType: "touch",
    isPrimary: true,
    button: 0,
    buttons: type === "pointerup" ? 0 : 1,
    clientX: box.left + box.width / 2 + Math.sin(radians) * from,
    clientY: box.top + box.height / 2 - Math.cos(radians) * from,
  });
  Object.defineProperty(event, "timeStamp", { value: clock });
  await act(async () => target.dispatchEvent(event));
}

beforeEach(async () => {
  clock = 1000;
  await commands.emulateMedia({ reducedMotion: "no-preference" });
});

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  for (const host of hosts.splice(0)) host.remove();
  await commands.emulateMedia({ reducedMotion: "no-preference" });
});

describe("Ring", () => {
  it("is a named slider whose value text is the chosen option", async () => {
    const { slider } = await render(ring({ defaultValue: "medium" }));
    await expect.element(page.getByRole("slider", { name: "Size" })).toHaveAttribute("aria-valuetext", "Medium");
    expect(slider).toHaveAttribute("aria-valuenow", "2");
    await expect.element(page.getByRole("slider", { name: "Size" })).toHaveAccessibleDescription("Use the up and down arrow keys to choose.");
  });

  it("moves to the next or previous option with ArrowUp and ArrowDown", async () => {
    const onValueChange = vi.fn();
    const { slider } = await render(ring({ onValueChange }));
    slider.focus();
    await userEvent.keyboard("{ArrowUp}");
    expect(slider).toHaveAttribute("aria-valuetext", "Medium");
    expect(onValueChange).toHaveBeenLastCalledWith("medium");
    await userEvent.keyboard("{ArrowDown}");
    expect(slider).toHaveAttribute("aria-valuetext", "Small");
    expect(onValueChange).toHaveBeenLastCalledWith("small");
  });

  it("chooses the first and last options with Home and End", async () => {
    const { slider } = await render(ring({ defaultValue: "medium" }));
    slider.focus();
    await userEvent.keyboard("{Home}");
    expect(slider).toHaveAttribute("aria-valuetext", "Small");
    await userEvent.keyboard("{End}");
    expect(slider).toHaveAttribute("aria-valuetext", "Family");
    await userEvent.keyboard("{Home}");
    expect(slider).toHaveAttribute("aria-valuetext", "Small");
  });

  it("settles the selected option at the top after a drag or tap", async () => {
    await commands.emulateMedia({ reducedMotion: "reduce" });
    const onValueChange = vi.fn();
    const { slider } = await render(ring({ onValueChange }));

    await pointer(slider, "pointerdown", 180);
    await pointer(slider, "pointerup", 180);
    expect(slider).toHaveAttribute("aria-valuetext", "Large");
    expect(onValueChange).toHaveBeenLastCalledWith("large");
    expect(atTop(slider)).toBe("Large");

    await pointer(slider, "pointerdown", 0);
    await pointer(slider, "pointermove", 90);
    await pointer(slider, "pointerup", 90);
    expect(slider).toHaveAttribute("aria-valuetext", "Medium");
    expect(onValueChange).toHaveBeenLastCalledWith("medium");
    expect(atTop(slider)).toBe("Medium");
  });

  it("leaves an arrow with a modifier to the browser", async () => {
    const { slider } = await render(ring());
    const pressed = (init: KeyboardEventInit) => {
      const event = new KeyboardEvent("keydown", { key: "ArrowLeft", bubbles: true, cancelable: true, ...init });
      slider.dispatchEvent(event);
      return event.defaultPrevented;
    };
    await act(async () => {
      expect([pressed({ altKey: true }), pressed({ ctrlKey: true }), pressed({ metaKey: true })]).toEqual([false, false, false]);
    });
    expect(slider).toHaveAttribute("aria-valuetext", "Small");
    await act(async () => expect(pressed({})).toBe(true));
    expect(slider).toHaveAttribute("aria-valuetext", "Family");
  });

  it("leaves other keys alone, and tells the app nothing for the choice it has", async () => {
    const onValueChange = vi.fn();
    const { slider } = await render(ring({ onValueChange }));
    slider.focus();
    await userEvent.keyboard("a{Home}");
    expect(onValueChange).not.toHaveBeenCalled();
  });

  it("goes round from the last option to the first with ArrowRight, and back with ArrowLeft", async () => {
    const { slider } = await render(ring({ defaultValue: "family" }));
    slider.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(slider).toHaveAttribute("aria-valuetext", "Small");
    await userEvent.keyboard("{ArrowLeft}");
    expect(slider).toHaveAttribute("aria-valuetext", "Family");
  });

  it("does nothing for a finger or a key while disabled", async () => {
    const onValueChange = vi.fn();
    const { slider } = await render(ring({ disabled: true, onValueChange }));
    expect(slider).toHaveAttribute("aria-disabled", "true");
    slider.focus();
    await userEvent.keyboard("{ArrowUp}");
    await pointer(slider, "pointerdown", 180);
    await pointer(slider, "pointerup", 180);
    await pointer(slider, "pointerdown", 0);
    await pointer(slider, "pointermove", 90);
    await pointer(slider, "pointerup", 90);
    expect(onValueChange).not.toHaveBeenCalled();
    expect(turned(slider)).toBe(0);
  });

  it("takes no tap or drag that starts in the middle", async () => {
    const onValueChange = vi.fn();
    const { slider } = await render(ring({ onValueChange }));
    await pointer(slider, "pointerdown", 180, 16, 50);
    await pointer(slider, "pointerup", 180, 16, 50);
    await pointer(slider, "pointerdown", 180, 16, 50);
    await pointer(slider, "pointermove", 90, 16, 50);
    await pointer(slider, "pointerup", 90, 16, 50);
    expect(onValueChange).not.toHaveBeenCalled();
    expect(turned(slider)).toBe(0);
  });

  it("shows no choice and takes no input with no options", async () => {
    const { slider } = await render(ring({ options: [] }));
    expect(slider).toHaveAttribute("aria-disabled", "true");
    expect(slider).toHaveAttribute("aria-valuenow", "0");
    await pointer(slider, "pointerdown", 90);
    await pointer(slider, "pointerup", 90);
    slider.focus();
    await userEvent.keyboard("{ArrowUp}");
    expect(turned(slider)).toBe(0);
  });

  it("shows the kept choice at the top when the options change", async () => {
    let change = () => {};
    function Changing() {
      const [some, setSome] = useState(options);
      change = () => setSome([{ value: "tiny", label: "Tiny" }, ...options]);
      return <Ring label="Size" options={some} value="medium" />;
    }
    const { slider } = await render(<Changing />);
    expect(turned(slider)).toBe(-90);
    await act(async () => change());
    expect(slider).toHaveAttribute("aria-valuenow", "3");
    expect(turned(slider)).toBe(-144);
    expect(slider).not.toHaveAttribute("data-ouro-settling");
  });
});

describe("Ring motion", () => {
  it("coasts after a flick and settles on a stop, while the app keeps the value", async () => {
    const told = vi.fn();
    const { slider } = await render(<Kept told={told} />);
    await pointer(slider, "pointerdown", 0);
    for (const angle of [20, 45, 70, 95]) await pointer(slider, "pointermove", angle);
    await pointer(slider, "pointerup", 95);
    const released = turned(slider);
    expect(released).toBeCloseTo(95, 6);
    expect(slider).not.toHaveAttribute("data-dragging");
    expect(slider).toHaveAttribute("data-ouro-settling", "");
    await expectGestureSettle(slider, { stem: "ring", gesture: "turn" });
    expect(turned(slider) - released).toBeGreaterThan(180);
    expect(turned(slider)).toBeCloseTo(nearestStop(turned(slider), options.length), 6);
    expect(slider).toHaveAttribute("aria-valuetext", atTop(slider));
    expect(told.mock.calls.length).toBeGreaterThan(2);
  });

  it("goes only to the nearest stop when the finger rested before it lifted", async () => {
    const { slider } = await render(<Kept />);
    await pointer(slider, "pointerdown", 0);
    for (const angle of [20, 45, 70, 95]) await pointer(slider, "pointermove", angle);
    await pointer(slider, "pointerup", 95, 200);
    await resting(slider);
    expect(turned(slider)).toBe(90);
    expect(slider).toHaveAttribute("aria-valuetext", "Family");
  });

  it("starts the settle from rest, however fast the finger went", async () => {
    const { slider } = await render(<Kept />);
    await pointer(slider, "pointerdown", 0);
    for (const angle of [20, 45, 70, 100]) await pointer(slider, "pointermove", angle);
    const seen: number[] = [];
    const watch = new MutationObserver(() => seen.push(turned(slider)));
    watch.observe(slider, { attributes: true, attributeFilter: ["style"] });
    await pointer(slider, "pointerup", 100, 200);
    await resting(slider);
    watch.disconnect();
    expect(Math.max(...seen)).toBeLessThanOrEqual(100);
  });

  it.each(["pointercancel", "pointerup"])("settles on the nearest stop when a drag ends with %s after a rest", async (ends) => {
    const { slider } = await render(ring());
    await pointer(slider, "pointerdown", 0);
    await pointer(slider, "pointermove", 60);
    await pointer(slider, ends, 60, 200);
    await resting(slider);
    expect(turned(slider)).toBe(90);
  });

  it("settles again when a press that stopped it is cancelled", async () => {
    const { slider } = await render(ring());
    await pointer(slider, "pointerdown", 180);
    await pointer(slider, "pointerup", 180);
    await expect.poll(() => Math.abs(turned(slider))).toBeGreaterThan(5);
    await pointer(slider, "pointerdown", 0);
    expect(slider).not.toHaveAttribute("data-ouro-settling");
    await pointer(slider, "pointercancel", 0);
    await resting(slider);
    expect(turned(slider)).toBeCloseTo(nearestStop(turned(slider), options.length), 6);
    expect(slider).toHaveAttribute("aria-valuetext", atTop(slider));
  });

  it("turns back to the kept value when the app refuses a choice", async () => {
    const told = vi.fn();
    const { slider } = await render(<Kept told={told} take={() => false} />);
    await pointer(slider, "pointerdown", 90);
    await pointer(slider, "pointerup", 90);
    await expect.poll(() => told.mock.calls).toEqual([["medium"]]);
    await expect.poll(() => turned(slider)).toBe(0);
    expect(slider).toHaveAttribute("aria-valuetext", "Small");
    expect(told).toHaveBeenCalledTimes(1);
  });

  it("turns to a choice the app makes, and takes it from the finger", async () => {
    const told = vi.fn();
    const { slider, host } = await render(<Kept told={told} />);
    await pointer(slider, "pointerdown", 0);
    await pointer(slider, "pointermove", 30);
    expect(slider).toHaveAttribute("data-dragging", "");
    await act(async () => host.querySelector("button")!.click());
    expect(slider).not.toHaveAttribute("data-dragging");
    expect(slider).toHaveAttribute("data-ouro-settling", "");
    await pointer(slider, "pointermove", 60);
    await pointer(slider, "pointerup", 60);
    await resting(slider);
    expect(atTop(slider)).toBe("Large");
    expect(slider).toHaveAttribute("aria-valuetext", "Large");
    expect(told).not.toHaveBeenCalled();
  });

  it("counts every quick press of a key, and turns on the same way", async () => {
    const { slider } = await render(<Kept />);
    slider.focus();
    await userEvent.keyboard("{ArrowUp}{ArrowUp}{ArrowUp}");
    expect(slider).toHaveAttribute("aria-valuetext", "Family");
    await resting(slider);
    expect(turned(slider)).toBe(-270);
  });

  it("leaves the ring to the finger while a key is pressed", async () => {
    const { slider } = await render(ring());
    await pointer(slider, "pointerdown", 0);
    await pointer(slider, "pointermove", 30);
    await userEvent.keyboard("{ArrowUp}");
    expect(turned(slider)).toBeCloseTo(30, 6);
    expect(slider).toHaveAttribute("aria-valuetext", "Small");
    await pointer(slider, "pointerup", 30, 200);
  });

  it("settles when it is disabled under a finger", async () => {
    let disable = () => {};
    function Disabling() {
      const [disabled, setDisabled] = useState(false);
      disable = () => setDisabled(true);
      return <Ring label="Size" options={options} disabled={disabled} />;
    }
    const { slider } = await render(<Disabling />);
    await pointer(slider, "pointerdown", 0);
    await pointer(slider, "pointermove", 30);
    await act(async () => disable());
    await pointer(slider, "pointermove", 80);
    await resting(slider);
    expect(turned(slider)).toBe(0);
    await pointer(slider, "pointerup", 80);
  });

  it("ticks once for each choice that reaches the top, and not for one the app makes", async () => {
    const vibrate = vi.spyOn(navigator, "vibrate").mockReturnValue(true);
    try {
      const { slider, host } = await render(<Kept />);
      await pointer(slider, "pointerdown", 0);
      await pointer(slider, "pointermove", 60);
      await pointer(slider, "pointermove", 80);
      expect(vibrate.mock.calls).toEqual([[10]]);
      await pointer(slider, "pointerup", 80, 200);
      await resting(slider);
      await act(async () => host.querySelector("button")!.click());
      await resting(slider);
      expect(vibrate).toHaveBeenCalledTimes(1);
    } finally {
      vibrate.mockRestore();
    }
  });

  it("settles at once with reduced motion, without coasting", async () => {
    await commands.emulateMedia({ reducedMotion: "reduce" });
    const { slider } = await render(<Kept />);
    await pointer(slider, "pointerdown", 0);
    for (const angle of [20, 45, 70, 95]) await pointer(slider, "pointermove", angle);
    await pointer(slider, "pointerup", 95);
    expect(turned(slider)).toBe(90);
    expect(slider).not.toHaveAttribute("data-ouro-settling");
    expect(slider).not.toHaveAttribute("data-dragging");
    slider.focus();
    await userEvent.keyboard("{ArrowUp}");
    expect(turned(slider)).toBe(0);
  });

  it("follows the finger with no transition of its own, with any motion setting", async () => {
    for (const reduced of [false, true]) {
      await commands.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
      const { slider } = await render(ring());
      await pointer(slider, "pointerdown", 0);
      await pointer(slider, "pointermove", 75);
      expect(turned(slider)).toBeCloseTo(75, 6);
      await expectNoMotion(slider, { stem: "ring", state: "data-dragging", reduced });
      await pointer(slider, "pointerup", 75, 200);
      await resting(slider);
    }
  });

  it("stays still while disabled, with any motion setting", async () => {
    for (const reduced of [false, true]) {
      await commands.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
      const { slider } = await render(ring({ disabled: true }));
      await expectNoMotion(slider, { stem: "ring", state: "data-disabled", reduced });
    }
  });
});
