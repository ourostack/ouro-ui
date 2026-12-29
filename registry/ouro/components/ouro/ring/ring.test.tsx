import { useLayoutEffect, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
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
  const rerender = (next: ReactNode) => act(async () => root.render(next));
  return { host, rerender, slider: host.querySelector<HTMLElement>('[role="slider"]')! };
}

function ring(props: Partial<RingProps> = {}) {
  return <Ring label="Size" options={options} {...props} />;
}

/** Sends a pointer event at once, `ms` after the last one. */
function fire(target: HTMLElement, type: string, angle: number, ms = 16, from = 80): void {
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
  target.dispatchEvent(event);
}

async function pointer(...event: Parameters<typeof fire>): Promise<void> {
  await act(async () => fire(...event));
}

/** Presses a key at once, with no frame before what follows it. */
const key = (target: HTMLElement, name: string) => target.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }));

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
    const { slider, rerender } = await render(ring({ value: "medium" }));
    expect(turned(slider)).toBe(-90);
    await rerender(ring({ value: "medium", options: [{ value: "tiny", label: "Tiny" }, ...options] }));
    expect(slider).toHaveAttribute("aria-valuenow", "3");
    expect(turned(slider)).toBe(-144);
    expect(slider).not.toHaveAttribute("data-ouro-settling");
  });

  it("starts on the first option when its options load later", async () => {
    const onValueChange = vi.fn();
    const { slider, rerender } = await render(ring({ options: [], onValueChange }));
    await rerender(ring({ onValueChange }));
    expect(slider).toHaveAttribute("aria-valuetext", "Small");
    slider.focus();
    await userEvent.keyboard("{ArrowUp}");
    expect(onValueChange.mock.calls).toEqual([["medium"]]);
  });

  it("stays on the option it started on when more load before it", async () => {
    const { slider, rerender } = await render(ring({ options: [] }));
    await rerender(ring({ options: options.slice(1) }));
    await rerender(ring());
    expect(slider).toHaveAttribute("aria-valuetext", "Medium");
    expect(atTop(slider)).toBe("Medium");
  });

  it.each(["a tap", "a key"])("lets %s choose the first option while the value is none of them", async (way) => {
    const logged = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const onValueChange = vi.fn();
      // One option is a choice too, while it is not made.
      const { slider } = await render(ring({ value: "", options: way === "a key" ? options.slice(0, 1) : options, onValueChange }));
      expect(logged).toHaveBeenCalledWith(expect.stringContaining('value "" is not one of its options'));
      if (way === "a tap") {
        await pointer(slider, "pointerdown", 0);
        await pointer(slider, "pointermove", 15);
        await pointer(slider, "pointercancel", 15);
        await resting(slider);
        expect(onValueChange).not.toHaveBeenCalled();
        await pointer(slider, "pointerdown", 0);
        await pointer(slider, "pointerup", 0);
      } else {
        slider.focus();
        await userEvent.keyboard("{Home}");
      }
      await expect.poll(() => onValueChange.mock.calls).toEqual([["small"]]);
      await resting(slider);
      expect(turned(slider)).toBe(0);
    } finally {
      logged.mockRestore();
    }
  });

  it("reads the app's own words for how to choose", async () => {
    await render(ring({ instructionsLabel: "Choisissez avec les flèches haut et bas." }));
    await expect.element(page.getByRole("slider", { name: "Size" })).toHaveAccessibleDescription("Choisissez avec les flèches haut et bas.");
  });
});

describe("Ring layout", () => {
  const words = ["Vegetarian", "Extra large", "Medium", "Family", "Small", "Gluten free"].map((label) => ({ value: label, label }));

  it.each([
    { width: 288, root: "16px" },
    { width: 205, root: "16px" },
    { width: 288, root: "32px" },
  ])("keeps its labels clear of each other, the middle and the edge at $width px with a $root root", async ({ width, root }) => {
    document.documentElement.style.fontSize = root;
    try {
      for (const count of [4, 6]) {
        const { host, slider } = await render(ring({ options: words.slice(0, count) }));
        host.style.width = `${width}px`;
        const dial = slider.getBoundingClientRect();
        expect(dial.width).toBe(width);
        const center = slider.querySelector("[data-slot=ring-center]")!.getBoundingClientRect();
        for (let turn = 0; turn < 90; turn += 5) {
          slider.style.setProperty("--ouro-ring-turned", `${turn}deg`);
          const stops = [...slider.querySelectorAll("[data-slot=ring-stop]")].map((stop) => {
            const box = stop.getBoundingClientRect();
            const x = Math.abs(box.left + box.width / 2 - dial.left - dial.width / 2);
            const y = Math.abs(box.top + box.height / 2 - dial.top - dial.height / 2);
            // A label is a pill: a line with round ends.
            const end = Math.min(box.width, box.height) / 2;
            return { box, x, y, end, line: box.width / 2 - end, rise: box.height / 2 - end };
          });
          for (const [index, stop] of stops.entries()) {
            const about = `${words[index]!.label} of ${count} at ${turn}deg`;
            expect(Math.hypot(stop.x + stop.line, stop.y + stop.rise) + stop.end, `${about}, to the edge`).toBeLessThan(width / 2);
            const near = Math.hypot(Math.max(stop.x - stop.line, 0), Math.max(stop.y - stop.rise, 0)) - stop.end;
            expect(near, `${about}, to the middle`).toBeGreaterThan(center.width / 2);
            for (const other of stops.slice(index + 1)) {
              const apart = Math.max(stop.box.left - other.box.right, other.box.left - stop.box.right, stop.box.top - other.box.bottom, other.box.top - stop.box.bottom);
              expect(apart, `${about}, to the next`).toBeGreaterThan(0);
            }
          }
        }
      }
    } finally {
      document.documentElement.style.fontSize = "";
    }
  });

  it("keeps a ten-letter word on one line, on the ring and in the middle", async () => {
    const { host, slider } = await render(ring({ options: words }));
    host.style.width = "288px";
    for (const slot of ["ring-stop", "ring-center"]) {
      const range = document.createRange();
      range.selectNodeContents(slider.querySelector(`[data-slot=${slot}]`)!);
      expect(range.toString()).toBe("Vegetarian");
      expect(new Set([...range.getClientRects()].map((box) => box.top)).size, slot).toBe(1);
    }
  });
});

describe("Ring motion", () => {
  it("coasts after a flick and settles on a stop, while the app keeps the value", async () => {
    const told = vi.fn();
    const { slider } = await render(<Kept told={told} />);
    await pointer(slider, "pointerdown", 0);
    for (const angle of [20, 45, 70, 95]) await pointer(slider, "pointermove", angle);
    await pointer(slider, "pointerup", 95);
    // It may have coasted a frame already.
    expect(turned(slider)).toBeGreaterThan(94.99);
    expect(slider).not.toHaveAttribute("data-dragging");
    expect(slider).toHaveAttribute("data-ouro-settling", "");
    await expectGestureSettle(slider, { stem: "ring", gesture: "turn" });
    expect(turned(slider) - 95).toBeGreaterThan(180);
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

  it.each(["a key", "the app"])("keeps a choice %s made when a touch that stopped the turn is cancelled", async (who) => {
    const told = vi.fn();
    const { slider, host } = await render(<Kept told={told} />);
    if (who === "a key") {
      await act(async () => {
        key(slider, "ArrowUp");
        fire(slider, "pointerdown", 0);
      });
      // A finger that moves before it is cut off, and turns nothing else to the top, chooses nothing either.
      await pointer(slider, "pointermove", 15);
      expect(slider).toHaveAttribute("data-dragging", "");
      await pointer(slider, "pointercancel", 15);
    } else {
      await act(async () => host.querySelector("button")!.click());
      await pointer(slider, "pointerdown", 0);
      await pointer(slider, "pointercancel", 0);
    }
    await resting(slider);
    expect(told.mock.calls).toEqual(who === "a key" ? [["medium"]] : []);
    expect(atTop(slider)).toBe(who === "a key" ? "Medium" : "Large");
    expect(slider).toHaveAttribute("aria-valuetext", atTop(slider));
  });

  it("tells the app the choices a finger turns past, in order", async () => {
    const told = vi.fn();
    const { slider } = await render(<Kept told={told} />);
    await pointer(slider, "pointerdown", 0);
    for (const angle of [30, 60, 90, 120, 150, 180]) await pointer(slider, "pointermove", angle);
    await pointer(slider, "pointerup", 180, 200);
    await resting(slider);
    expect(told.mock.calls).toEqual([["family"], ["large"]]);
  });

  it("makes a choice a finger caught on its way, once the finger lets go of it", async () => {
    const told = vi.fn();
    const { slider } = await render(<Kept told={told} />);
    await act(async () => {
      key(slider, "ArrowUp");
      fire(slider, "pointerdown", 0);
    });
    await pointer(slider, "pointermove", 15);
    await pointer(slider, "pointerup", 15, 200);
    await resting(slider);
    expect(told.mock.calls).toEqual([["medium"], ["small"]]);
    expect(turned(slider)).toBe(0);
    expect(slider).toHaveAttribute("aria-valuetext", "Small");
  });

  it("makes no choice from the moment it is disabled, before the page draws again", async () => {
    const told = vi.fn();
    function Page({ off }: { off: boolean }) {
      useLayoutEffect(() => {
        if (off) fire(document.querySelector<HTMLElement>('[role="slider"]')!, "pointermove", 80);
      }, [off]);
      return ring({ disabled: off, onValueChange: told });
    }
    const { slider, rerender } = await render(<Page off={false} />);
    await pointer(slider, "pointerdown", 0);
    await pointer(slider, "pointermove", 30);
    await rerender(<Page off />);
    await resting(slider);
    expect(told).not.toHaveBeenCalled();
    expect(turned(slider)).toBe(0);
    await pointer(slider, "pointerup", 80);
  });

  it("goes back to its choice when it is disabled while it coasts", async () => {
    const told = vi.fn();
    const { slider, rerender } = await render(ring({ onValueChange: told }));
    await pointer(slider, "pointerdown", 0);
    for (const angle of [20, 45, 70, 95]) await pointer(slider, "pointermove", angle);
    await pointer(slider, "pointerup", 95);
    await rerender(ring({ onValueChange: told, disabled: true }));
    const calls = told.mock.calls.length;
    await resting(slider);
    expect(told).toHaveBeenCalledTimes(calls);
    expect(slider).toHaveAttribute("aria-valuetext", atTop(slider));
  });

  it.each(["a tap", "a drag"])("makes no more choices once the app disables it for the first one %s makes", async (way) => {
    const told = vi.fn();
    function Saving() {
      const [saving, setSaving] = useState(false);
      return (
        <Ring
          label="Size"
          options={options}
          disabled={saving}
          onValueChange={(value) => {
            told(value);
            // At once, before the ring goes on.
            flushSync(() => setSaving(true));
          }}
        />
      );
    }
    const { slider } = await render(<Saving />);
    if (way === "a tap") {
      await pointer(slider, "pointerdown", 180);
      await pointer(slider, "pointerup", 180);
    } else {
      await pointer(slider, "pointerdown", 0);
      await pointer(slider, "pointermove", 40);
      await pointer(slider, "pointerup", 60);
    }
    await expect.poll(() => told.mock.calls.length).toBeGreaterThan(0);
    await resting(slider);
    expect(told).toHaveBeenCalledTimes(1);
    expect(slider).toHaveAttribute("aria-valuetext", atTop(slider));
  });

  it("goes on from where a tap is taking it when a key follows", async () => {
    const { slider } = await render(<Kept />);
    await pointer(slider, "pointerdown", 180);
    await act(async () => {
      fire(slider, "pointerup", 180);
      key(slider, "ArrowUp");
    });
    await resting(slider);
    expect(slider).toHaveAttribute("aria-valuetext", "Family");
    expect(turned(slider)).toBe(90);
  });

  it("stops at once when reduced motion is turned on, whether it coasts or settles", async () => {
    const flickOf = async () => {
      const { slider } = await render(<Kept />);
      await pointer(slider, "pointerdown", 0);
      for (const angle of [20, 45, 70, 95]) await pointer(slider, "pointermove", angle);
      await pointer(slider, "pointerup", 95);
      return { slider };
    };
    const full = await flickOf();
    await resting(full.slider);
    const flick = await flickOf();
    const tap = await render(<Kept />);
    await pointer(tap.slider, "pointerdown", 180);
    await pointer(tap.slider, "pointerup", 180);
    await commands.emulateMedia({ reducedMotion: "reduce" });
    // One frame for React to hear of it, and one for it to draw.
    await act(async () => {
      for (let frame = 0; frame < 2; frame++) await new Promise((done) => requestAnimationFrame(done));
    });
    expect([flick, tap].map(({ slider }) => slider.hasAttribute("data-ouro-settling"))).toEqual([false, false]);
    for (const { slider } of [flick, tap]) {
      expect(turned(slider)).toBeCloseTo(nearestStop(turned(slider), options.length), 6);
      expect(slider).toHaveAttribute("aria-valuetext", atTop(slider));
    }
    // Each goes where it was going.
    expect(atTop(flick.slider)).toBe(atTop(full.slider));
    expect(atTop(tap.slider)).toBe("Large");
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
    const { slider, rerender } = await render(ring());
    await pointer(slider, "pointerdown", 0);
    await pointer(slider, "pointermove", 30);
    await rerender(ring({ disabled: true }));
    await pointer(slider, "pointermove", 80);
    await resting(slider);
    expect(turned(slider)).toBe(0);
    await pointer(slider, "pointerup", 80);
  });

  it("ticks once for each choice that reaches the top, and not for one the app makes", async () => {
    // WebKit has no vibrate, so the page gets one of its own for this test.
    const vibrate = vi.fn(() => true);
    Object.defineProperty(navigator, "vibrate", { configurable: true, value: vibrate });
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
      Reflect.deleteProperty(navigator, "vibrate");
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
