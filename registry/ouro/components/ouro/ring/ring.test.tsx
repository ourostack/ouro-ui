import { Suspense, use, useLayoutEffect, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { Ring, type RingProps } from "@/registry/ouro/components/ouro/ring/ring";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { holdFrames, type HeldFrames } from "@/registry/ouro/lib/ouro/testing/frames";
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

/** A ring whose app is one choice behind: it takes each choice only when the next is made. */
function Late({ told }: { told: (value: string) => void }) {
  const [chosen, setChosen] = useState(["small"]);
  return (
    <Ring
      label="Size"
      options={options}
      value={chosen.at(-2) ?? "small"}
      onValueChange={(next) => {
        told(next);
        setChosen((before) => [...before, next]);
      }}
    />
  );
}

/** Every angle the ring is drawn at from now on. */
function drawn(slider: HTMLElement): number[] {
  const seen: number[] = [];
  const watch = new MutationObserver(() => seen.push(turned(slider)));
  watch.observe(slider, { attributes: true, attributeFilter: ["style"] });
  onTestFinished(() => watch.disconnect());
  return seen;
}

/** An app that has only Large left, and says so at once. */
function SoldOut({ told }: { told: (value: string) => void }) {
  const [value, setValue] = useState("small");
  return (
    <Ring
      label="Size"
      options={options}
      value={value}
      onValueChange={(next) => {
        told(next);
        flushSync(() => setValue("large"));
      }}
    />
  );
}

/** Runs held frames, each with what it renders, until the ring rests. */
async function untilRest(frames: HeldFrames, slider: HTMLElement): Promise<void> {
  for (let count = 0; count < 2000 && slider.hasAttribute("data-ouro-settling"); count++) await act(async () => frames.step());
  frames.release();
}

/** Turns the ring to 95 degrees and lets go while it is still moving. */
async function flick(slider: HTMLElement): Promise<void> {
  await pointer(slider, "pointerdown", 0);
  for (const angle of [20, 45, 70, 95]) await pointer(slider, "pointermove", angle);
  await pointer(slider, "pointerup", 95);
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
    expect(slider).toHaveAttribute("aria-valuemin", "1");
    expect(slider).toHaveAttribute("aria-valuemax", "4");
    expect(slider).not.toHaveAttribute("aria-disabled");
    expect(slider).not.toHaveAttribute("data-disabled");
    const marked = [...slider.querySelectorAll('[data-selected=""]')].map((stop) => stop.textContent);
    expect(marked).toEqual(["Medium"]);
    expect(slider.querySelectorAll("[data-selected]")).toHaveLength(1);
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
    await commands.emulateMedia({ reducedMotion: "reduce" });
    const onValueChange = vi.fn();
    const { slider } = await render(ring({ disabled: true, onValueChange }));
    expect(slider).toHaveAttribute("aria-disabled", "true");
    expect(slider).toHaveAttribute("data-disabled", "");
    await pointer(slider, "pointerdown", 180);
    expect(slider).not.toHaveFocus();
    await pointer(slider, "pointerup", 180);
    slider.focus();
    await userEvent.keyboard("{ArrowUp}");
    await pointer(slider, "pointerdown", 0);
    await pointer(slider, "pointermove", 90);
    await pointer(slider, "pointerup", 90);
    expect(onValueChange).not.toHaveBeenCalled();
    expect(turned(slider)).toBe(0);
  });

  it("takes no tap or drag that starts in the middle", async () => {
    await commands.emulateMedia({ reducedMotion: "reduce" });
    const onValueChange = vi.fn();
    const { slider } = await render(ring({ onValueChange }));
    await pointer(slider, "pointerdown", 180, 16, 50);
    expect(slider).not.toHaveFocus();
    await pointer(slider, "pointerup", 180, 16, 50);
    await pointer(slider, "pointerdown", 180, 16, 50);
    await pointer(slider, "pointermove", 90, 16, 50);
    await pointer(slider, "pointerup", 90, 16, 50);
    expect(onValueChange).not.toHaveBeenCalled();
    expect(turned(slider)).toBe(0);
  });

  it("takes a tap on the very edge of its middle", async () => {
    const { host, slider } = await render(ring());
    host.style.width = "200px";
    await pointer(slider, "pointerdown", 90, 16, 42);
    await pointer(slider, "pointerup", 90, 16, 42);
    await expect.poll(() => slider.getAttribute("aria-valuetext")).toBe("Medium");
  });

  it.each([
    { angle: 90, label: "Medium" },
    { angle: 180, label: "Large" },
  ])("finds a tap at $angle degrees wherever the ring is on the page", async ({ angle, label }) => {
    await commands.emulateMedia({ reducedMotion: "reduce" });
    const { host, slider } = await render(ring());
    host.style.margin = "200px 0 0 300px";
    await pointer(slider, "pointerdown", angle);
    await pointer(slider, "pointerup", angle);
    expect(slider).toHaveAttribute("aria-valuetext", label);
  });

  it("takes the focus from a press without scrolling the page to it", async () => {
    const { slider } = await render(ring());
    const focus = vi.spyOn(slider, "focus");
    await pointer(slider, "pointerdown", 180);
    expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
    expect(slider).toHaveFocus();
    await pointer(slider, "pointercancel", 180);
  });

  it("takes a press that replaces one that never lifted", async () => {
    const { slider } = await render(ring());
    await pointer(slider, "pointerdown", 90);
    await pointer(slider, "pointerdown", 180);
    await pointer(slider, "pointerup", 180);
    await expect.poll(() => slider.getAttribute("aria-valuetext")).toBe("Large");
  });

  it.each([
    { given: "one option", some: options.slice(0, 1), rests: 0 },
    { given: "two options", some: options.slice(0, 2), rests: 180 },
  ])("turns with a finger only when there is something to turn to, with $given", async ({ some, rests }) => {
    const { slider } = await render(ring({ options: some }));
    await pointer(slider, "pointerdown", 0);
    await pointer(slider, "pointermove", 100);
    expect(slider.hasAttribute("data-dragging")).toBe(some.length > 1);
    await pointer(slider, "pointerup", 100, 200);
    await resting(slider);
    expect(turned(slider)).toBe(rests);
  });

  it("shows no choice and takes no input with no options", async () => {
    // As an app without types can leave them out.
    const { slider } = await render(<Ring label="Size" {...({} as Pick<RingProps, "options">)} />);
    expect(slider).toHaveAttribute("aria-disabled", "true");
    expect(slider).toHaveAttribute("aria-valuemin", "0");
    expect(slider).toHaveAttribute("aria-valuenow", "0");
    expect(slider).toHaveAttribute("aria-valuemax", "1");
    await pointer(slider, "pointerdown", 90);
    expect(slider).not.toHaveFocus();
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

  it("shows the kept choice at the top at once when the options change places, even while it turns", async () => {
    const { slider, rerender } = await render(ring({ value: "medium" }));
    await rerender(ring({ value: "medium", options: options.toReversed() }));
    expect(slider).not.toHaveAttribute("data-ouro-settling");
    expect(turned(slider)).toBe(-180);
    const frames = holdFrames();
    await rerender(ring({ value: "small", options: options.toReversed() }));
    expect(slider).toHaveAttribute("data-ouro-settling", "");
    await rerender(ring({ value: "small" }));
    frames.release();
    expect(slider).not.toHaveAttribute("data-ouro-settling");
    expect(onTop(turned(slider), 4)).toBe(0);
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

  it("chooses nothing for the app when its value stops being an option", async () => {
    const logged = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const onValueChange = vi.fn();
      const { slider, rerender } = await render(ring({ value: "large", onValueChange }));
      await rerender(ring({ value: "", onValueChange }));
      await resting(slider);
      expect(atTop(slider)).toBe("Small");
      expect(onValueChange).not.toHaveBeenCalled();
      expect(logged).toHaveBeenCalled();
    } finally {
      logged.mockRestore();
    }
  });

  it.each<{ given: string; props: object; says: string }>([
    { given: "a value it has no option for", props: { value: "huge" }, says: 'value "huge" is not one of its options. Fix: <Ring value="small">.' },
    { given: "items", props: { items: options }, says: 'items is not a prop; pass options. Fix: <Ring label="Size" options={[{ value: "small", label: "Small" }]} />.' },
    { given: "onChange", props: { onChange: () => {} }, says: "onChange is not a prop; use onValueChange. Fix: <Ring onValueChange={(value) => setSize(value)} />." },
    { given: "selected", props: { selected: "small" }, says: "selected is not a prop; use value. Fix: <Ring value={size} onValueChange={setSize} />." },
  ])("tells a developer what to write instead of $given", async ({ props, says }) => {
    const logged = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await render(ring(props));
      expect(logged.mock.calls).toEqual([[`[ouro-ui] Ring: ${says}`]]);
    } finally {
      logged.mockRestore();
    }
  });

  it("tells a developer to leave its appearance alone, and nothing about a layout class", async () => {
    const logged = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await render(ring({ className: "mt-4" }));
      expect(logged).not.toHaveBeenCalled();
      await render(ring({ className: "bg-red-500" }));
      expect(logged).toHaveBeenCalledTimes(1);
      expect(logged.mock.calls[0]![0]).toMatch(/^\[ouro-ui\] Ring: .*bg-red-500.* Fix: remove the appearance class; Ring owns its appearance\.$/);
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

  it("keeps its words whole in a parent that fits its content, and narrows to a grid column", async () => {
    const { host, slider } = await render(ring({ defaultValue: "medium" }));
    host.style.width = "max-content";
    const label = slider.querySelector("[data-slot=ring-stop][data-selected]")!;
    const range = document.createRange();
    range.selectNodeContents(label);
    expect(range.toString()).toBe("Medium");
    expect(new Set([...range.getClientRects()].map((box) => box.top)).size).toBe(1);
    host.style.display = "grid";
    host.style.width = "180px";
    expect(slider.getBoundingClientRect().width).toBe(180);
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

  it("goes on turning while the app is a choice behind, under a finger", async () => {
    const told = vi.fn();
    const { slider } = await render(<Late told={told} />);
    await pointer(slider, "pointerdown", 0);
    for (const angle of [60, 140, 230]) await pointer(slider, "pointermove", angle);
    expect(told.mock.calls).toEqual([["family"], ["large"], ["medium"]]);
    expect(slider).toHaveAttribute("data-dragging", "");
    expect(turned(slider)).toBeCloseTo(230, 6);
    await pointer(slider, "pointercancel", 230);
  });

  it.each([
    { way: "coasts", go: flick, passes: 270 },
    {
      way: "settles",
      go: async (slider: HTMLElement) => {
        await pointer(slider, "pointerdown", 180);
        await pointer(slider, "pointerup", 180);
      },
      passes: 180,
    },
  ])("goes on turning while the app is a choice behind, as it $way", async ({ go, passes }) => {
    const told = vi.fn();
    const { slider } = await render(<Late told={told} />);
    const seen = drawn(slider);
    const frames = holdFrames();
    await go(slider);
    await untilRest(frames, slider);
    expect(told.mock.calls.length).toBeGreaterThan(1);
    expect(Math.max(...seen.map(Math.abs))).toBeGreaterThanOrEqual(passes);
  });

  it("turns to a choice the app goes back to after taking it, and takes the finger off", async () => {
    const { slider, rerender } = await render(ring({ value: "small" }));
    await pointer(slider, "pointerdown", 0);
    await pointer(slider, "pointermove", 60);
    await rerender(ring({ value: "family" }));
    await pointer(slider, "pointermove", 140);
    await rerender(ring({ value: "large" }));
    expect(slider).toHaveAttribute("data-dragging", "");
    await rerender(ring({ value: "family" }));
    expect(slider).not.toHaveAttribute("data-dragging");
    await pointer(slider, "pointerup", 140);
    await resting(slider);
    expect(atTop(slider)).toBe("Family");
  });

  it("keeps a choice a key makes in the moment the ring comes to rest", async () => {
    const told = vi.fn();
    const { slider } = await render(ring({ value: "small", onValueChange: told }));
    const seen = drawn(slider);
    // As its turn ends, before React hears of it.
    const watch = new MutationObserver(() => {
      if (slider.hasAttribute("data-ouro-settling")) return;
      watch.disconnect();
      key(slider, "ArrowUp");
    });
    watch.observe(slider, { attributes: true, attributeFilter: ["data-ouro-settling"] });
    key(slider, "ArrowUp");
    await expect.poll(() => told.mock.calls).toEqual([["medium"], ["large"]]);
    await expect.poll(() => Math.min(...seen)).toBeLessThanOrEqual(-180);
  });

  it("stops where it is when a finger catches it coasting", async () => {
    const { slider } = await render(<Kept />);
    const frames = holdFrames();
    await flick(slider);
    frames.step(100);
    const caught = turned(slider);
    expect(caught).toBeGreaterThan(95);
    await pointer(slider, "pointerdown", 0);
    expect(slider).not.toHaveAttribute("data-ouro-settling");
    frames.step(100);
    expect(turned(slider)).toBe(caught);
    frames.release();
    await pointer(slider, "pointercancel", 0);
    await resting(slider);
  });

  it("makes the choice a flick was going to even when no frame came on the way", async () => {
    const told = vi.fn();
    const { slider } = await render(<Kept told={told} />);
    const frames = holdFrames();
    await pointer(slider, "pointerdown", 0);
    for (const angle of [20, 45, 70]) await pointer(slider, "pointermove", angle);
    await pointer(slider, "pointerup", 70);
    expect(told.mock.calls).toEqual([["family"]]);
    await act(async () => frames.step(60_000));
    await untilRest(frames, slider);
    expect(told.mock.calls.length).toBeGreaterThan(1);
    expect(slider).toHaveAttribute("aria-valuetext", atTop(slider));
    expect(turned(slider)).toBeGreaterThanOrEqual(270);
  });

  it("chooses nothing past where it stops, as it swings there", async () => {
    const told = vi.fn();
    const hours = Array.from({ length: 12 }, (_, hour) => ({ value: `${hour}`, label: `${hour}` }));
    const { slider } = await render(ring({ options: hours, onValueChange: told }));
    const frames = holdFrames();
    const seen = drawn(slider);
    await pointer(slider, "pointerdown", 180);
    await pointer(slider, "pointerup", 180);
    await untilRest(frames, slider);
    expect(told.mock.calls.map(([value]) => value as string)).toEqual(["11", "10", "9", "8", "7", "6"]);
    expect(Math.max(...seen)).toBeGreaterThan(180);
  });

  it("chooses only where it stops when one long frame takes it there and past", async () => {
    const told = vi.fn();
    const hours = Array.from({ length: 12 }, (_, hour) => ({ value: `${hour}`, label: `${hour}` }));
    const { slider } = await render(ring({ options: hours, onValueChange: told }));
    const frames = holdFrames();
    await pointer(slider, "pointerdown", 180);
    await pointer(slider, "pointerup", 180);
    await act(async () => frames.step(228));
    expect(told.mock.calls).toEqual([["6"]]);
    await untilRest(frames, slider);
    expect(told).toHaveBeenCalledTimes(1);
    expect(turned(slider)).toBe(180);
  });

  it("chooses what a tap passes when it turns the other way", async () => {
    const told = vi.fn();
    const hours = Array.from({ length: 12 }, (_, hour) => ({ value: `${hour}`, label: `${hour}` }));
    const { slider } = await render(ring({ options: hours, onValueChange: told }));
    const frames = holdFrames();
    await pointer(slider, "pointerdown", 90);
    await pointer(slider, "pointerup", 90);
    await untilRest(frames, slider);
    expect(told.mock.calls).toEqual([["1"], ["2"], ["3"]]);
    expect(turned(slider)).toBe(-90);
  });

  it("stays with a finger that takes it in the moment a refused choice comes to rest", async () => {
    const { slider } = await render(ring({ value: "small" }));
    const frames = holdFrames();
    await pointer(slider, "pointerdown", 180);
    await pointer(slider, "pointerup", 180);
    await act(async () => {
      frames.step(5000);
      fire(slider, "pointerdown", 0);
      fire(slider, "pointermove", 30);
    });
    expect(slider).toHaveAttribute("data-dragging", "");
    await pointer(slider, "pointercancel", 30);
    await untilRest(frames, slider);
    expect(atTop(slider)).toBe("Small");
  });

  it("still answers a finger when the app chooses another as a long frame ends the turn", async () => {
    const told = vi.fn();
    const { slider } = await render(<SoldOut told={told} />);
    const frames = holdFrames();
    await pointer(slider, "pointerdown", 90);
    await pointer(slider, "pointerup", 90);
    await act(async () => frames.step(5000));
    expect(told).toHaveBeenCalledTimes(1);
    await act(async () => frames.step(50));
    await pointer(slider, "pointerdown", 0);
    const held = turned(slider);
    expect(held % 90).not.toBe(0);
    await act(async () => {
      for (let step = 0; step < 20; step++) frames.step(16);
    });
    expect(turned(slider)).toBe(held);
    await pointer(slider, "pointercancel", 0);
    await untilRest(frames, slider);
    expect(atTop(slider)).toBe("Large");
  });

  it("goes on to a tap's choice when a key was turning it the same way", async () => {
    const told = vi.fn();
    const { slider } = await render(ring({ onValueChange: told }));
    const frames = holdFrames();
    await pointer(slider, "pointerdown", 180);
    await act(async () => key(slider, "ArrowUp"));
    await pointer(slider, "pointerup", 180);
    await untilRest(frames, slider);
    expect(told.mock.calls).toEqual([["medium"], ["large"]]);
    expect(atTop(slider)).toBe("Large");
  });

  it.each(["a key", "a finger as it lifts", "a flick as it lifts"])("rests on the choice the app makes instead, at once, of the one %s made", async (way) => {
    const told = vi.fn();
    const { slider } = await render(<SoldOut told={told} />);
    const frames = holdFrames();
    if (way === "a key") await act(async () => key(slider, "ArrowUp"));
    else {
      await pointer(slider, "pointerdown", 0);
      await pointer(slider, "pointermove", 40);
      await pointer(slider, "pointerup", 60, way === "a flick as it lifts" ? 16 : 1000);
    }
    await untilRest(frames, slider);
    expect(told.mock.calls).toEqual([[way === "a key" ? "medium" : "family"]]);
    expect(slider).toHaveAttribute("aria-valuetext", "Large");
    expect(atTop(slider)).toBe("Large");
    expect(slider).not.toHaveAttribute("data-dragging");
  });

  it.each(["settles", "holds a finger", "holds a finger that has turned it"])("rests on its choice when its page hides it for a while as it %s", async (when) => {
    const told = vi.fn();
    const failed = vi.fn((event: ErrorEvent) => event.preventDefault());
    addEventListener("error", failed);
    onTestFinished(() => removeEventListener("error", failed));
    const never = new Promise<void>(() => {});
    function Wait({ on }: { on: boolean }) {
      if (on) use(never);
      return null;
    }
    const page = (hidden: boolean) => (
      <Suspense fallback={null}>
        {ring({ onValueChange: told })}
        <Wait on={hidden} />
      </Suspense>
    );
    const { slider, rerender } = await render(page(false));
    const frames = holdFrames();
    await pointer(slider, "pointerdown", 180);
    if (when === "settles") {
      await pointer(slider, "pointerup", 180);
      await act(async () => frames.step(100));
    } else if (when === "holds a finger that has turned it") {
      await pointer(slider, "pointermove", 210);
    }
    const calls = told.mock.calls.length;
    await rerender(page(true));
    expect(slider).not.toBeVisible();
    await act(async () => {
      for (let step = 0; step < 100; step++) frames.step(16);
      key(slider, "ArrowUp");
      if (when !== "settles") {
        fire(slider, "pointermove", 90);
        fire(slider, "pointerup", 90);
      }
    });
    // A press that is only lifted, too.
    if (when === "holds a finger") {
      await rerender(page(false));
      await pointer(slider, "pointerdown", 180);
      await rerender(page(true));
      await pointer(slider, "pointerup", 180);
    }
    await rerender(page(false));
    frames.release();
    expect(failed).not.toHaveBeenCalled();
    expect(told).toHaveBeenCalledTimes(calls);
    expect(slider).toBeVisible();
    expect(slider).not.toHaveAttribute("data-dragging");
    expect(turned(slider)).toBe(nearestStop(turned(slider), options.length));
    expect(slider).toHaveAttribute("aria-valuetext", atTop(slider));
  });

  it("does not coast when the finger turned it slowly", async () => {
    const { slider } = await render(ring());
    await pointer(slider, "pointerdown", 0);
    await pointer(slider, "pointermove", 60, 2000);
    await pointer(slider, "pointerup", 60);
    await resting(slider);
    expect(turned(slider)).toBe(90);
  });

  it("counts how far the finger goes as it lifts", async () => {
    const { slider } = await render(ring());
    await pointer(slider, "pointerdown", 0);
    await pointer(slider, "pointermove", 40);
    await act(async () => {
      fire(slider, "pointerup", 60, 200);
      expect(turned(slider)).toBeCloseTo(60, 6);
    });
    await resting(slider);
    expect(turned(slider)).toBe(90);
    expect(slider).toHaveAttribute("aria-valuetext", "Family");
  });

  it("does not coast when the finger rested before it lifted in the same place", async () => {
    const { slider } = await render(ring());
    await pointer(slider, "pointerdown", 0);
    for (const angle of [25, 50, 75, 100, 125]) await pointer(slider, "pointermove", angle);
    await pointer(slider, "pointerup", 125, 90);
    await resting(slider);
    expect(turned(slider)).toBe(90);
  });

  it("turns with a finger that first moves out from the middle", async () => {
    const { slider } = await render(ring());
    await pointer(slider, "pointerdown", 0, 16, 80);
    await pointer(slider, "pointermove", 0, 16, 95);
    await pointer(slider, "pointermove", 40, 16, 95);
    expect(turned(slider)).toBeCloseTo(40, 6);
    await pointer(slider, "pointercancel", 40);
  });

  it("follows the finger, not a turn a key began under it", async () => {
    const { slider } = await render(ring());
    await act(async () => {
      fire(slider, "pointerdown", 0);
      key(slider, "ArrowUp");
      fire(slider, "pointermove", 30);
      expect(slider).toHaveAttribute("data-dragging", "");
      expect(slider).not.toHaveAttribute("data-ouro-settling");
    });
    await pointer(slider, "pointercancel", 30);
    await resting(slider);
  });

  it("makes a choice once when a finger finishes the turn a key began", async () => {
    const told = vi.fn();
    const { slider } = await render(<Kept told={told} />);
    await act(async () => {
      key(slider, "ArrowUp");
      fire(slider, "pointerdown", 0);
    });
    await pointer(slider, "pointermove", -60);
    await pointer(slider, "pointerup", -60, 200);
    await resting(slider);
    expect(told.mock.calls).toEqual([["medium"]]);
    expect(turned(slider)).toBe(-90);
  });

  it("turns back for a key that keeps its choice, and tells the app nothing", async () => {
    const told = vi.fn();
    const { slider } = await render(<Kept told={told} />);
    await pointer(slider, "pointerdown", 90);
    await act(async () => {
      fire(slider, "pointerup", 90);
      key(slider, "Home");
    });
    await resting(slider);
    expect(told).not.toHaveBeenCalled();
    expect(turned(slider)).toBe(0);
  });

  it("keeps its speed when a key follows another", async () => {
    const { slider } = await render(ring());
    const frames = holdFrames();
    await act(async () => key(slider, "ArrowUp"));
    frames.step(1);
    // From rest it hardly moves in a millisecond.
    expect(turned(slider)).toBeGreaterThan(-0.1);
    frames.step(100);
    const before = turned(slider);
    await act(async () => key(slider, "ArrowUp"));
    frames.step(1);
    expect(turned(slider)).toBeLessThan(before - 0.2);
    await untilRest(frames, slider);
    expect(turned(slider)).toBe(-180);
  });

  it.each(["for that choice", "while it turns"])("chooses nothing more once the app takes it off the page %s", async (when) => {
    const told = vi.fn();
    function Page() {
      const [open, setOpen] = useState(true);
      const close = () => flushSync(() => setOpen(false));
      return (
        <>
          {open && (
            <Ring
              label="Size"
              options={options}
              onValueChange={(value) => {
                told(value);
                if (when === "for that choice") close();
              }}
            />
          )}
          <button type="button" onClick={close}>
            Close
          </button>
        </>
      );
    }
    const { host, slider } = await render(<Page />);
    const frames = holdFrames();
    await pointer(slider, "pointerdown", 0);
    // A press's own listeners hear the rest of it, wherever the ring is.
    await act(async () => {
      fire(slider, "pointermove", 40);
      fire(slider, "pointerup", 60);
    });
    host.querySelector("button")!.click();
    expect(host.querySelector("[role=slider]")).toBeNull();
    for (let step = 0; step < 100; step++) frames.step(16);
    frames.release();
    expect(told.mock.calls).toEqual([["family"]]);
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

  it("stays where it is when it is disabled at rest", async () => {
    const frames = holdFrames();
    const { slider, rerender } = await render(ring());
    expect(slider).not.toHaveAttribute("data-ouro-settling");
    await rerender(ring({ disabled: true }));
    expect(slider).not.toHaveAttribute("data-ouro-settling");
    frames.release();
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
    const frames = holdFrames();
    const flick = await flickOf();
    const tap = await render(<Kept />);
    await pointer(tap.slider, "pointerdown", 180);
    await pointer(tap.slider, "pointerup", 180);
    await commands.emulateMedia({ reducedMotion: "reduce" });
    await expect.poll(() => [flick, tap].map(({ slider }) => slider.hasAttribute("data-ouro-settling"))).toEqual([false, false]);
    frames.release();
    for (const { slider } of [flick, tap]) {
      expect(turned(slider)).toBeCloseTo(nearestStop(turned(slider), options.length), 6);
      await expect.poll(() => slider.getAttribute("aria-valuetext")).toBe(atTop(slider));
    }
    // Each goes where it was going.
    expect(atTop(flick.slider)).toBe(atTop(full.slider));
    expect(atTop(tap.slider)).toBe("Large");
  });

  it("stays with the finger when reduced motion is turned on under it, and stops a key's turn where it was going", async () => {
    const drag = await render(ring());
    await pointer(drag.slider, "pointerdown", 0);
    await pointer(drag.slider, "pointermove", 30);
    const pressed = await render(ring());
    const frames = holdFrames();
    await act(async () => key(pressed.slider, "ArrowUp"));
    expect(pressed.slider).toHaveAttribute("data-ouro-settling", "");
    await act(async () => {
      await commands.emulateMedia({ reducedMotion: "reduce" });
    });
    await expect.poll(() => pressed.slider.hasAttribute("data-ouro-settling")).toBe(false);
    frames.release();
    expect(turned(pressed.slider)).toBe(-90);
    expect(drag.slider).toHaveAttribute("data-dragging", "");
    expect(turned(drag.slider)).toBeCloseTo(30, 6);
    await pointer(drag.slider, "pointercancel", 30);
  });

  it("turns back at once with reduced motion when the app refuses a choice, every time", async () => {
    await commands.emulateMedia({ reducedMotion: "reduce" });
    const told = vi.fn();
    const { slider } = await render(<Kept told={told} take={() => false} />);
    for (const times of [1, 2]) {
      await pointer(slider, "pointerdown", 90);
      await pointer(slider, "pointerup", 90);
      expect(told).toHaveBeenCalledTimes(times);
      expect(turned(slider)).toBe(0);
    }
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
    const frames = holdFrames();
    await act(async () => host.querySelector("button")!.click());
    expect(slider).not.toHaveAttribute("data-dragging");
    expect(slider).toHaveAttribute("data-ouro-settling", "");
    frames.release();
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

  it("turns to a tap in a browser that has no vibration", async () => {
    Object.defineProperty(navigator, "vibrate", { configurable: true, value: undefined });
    onTestFinished(() => void Reflect.deleteProperty(navigator, "vibrate"));
    const { slider } = await render(<Kept />);
    const frames = holdFrames();
    await pointer(slider, "pointerdown", 180);
    await pointer(slider, "pointerup", 180);
    await untilRest(frames, slider);
    expect(slider).toHaveAttribute("aria-valuetext", "Large");
    expect(atTop(slider)).toBe("Large");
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
