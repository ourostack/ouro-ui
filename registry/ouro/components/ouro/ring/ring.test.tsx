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

async function render(node: ReactNode) {
  const host = document.createElement("div");
  host.style.width = "256px";
  host.style.margin = "24px";
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return { host, slider: host.querySelector<HTMLElement>('[role="slider"]')!, rotor: host.querySelector<HTMLElement>('[data-ouro-part="ring"]')! };
}

function ring(props: Partial<RingProps> = {}) {
  return <Ring label="Size" options={options} {...props} />;
}

async function pointer(target: HTMLElement, type: string, angle: number, ms = 16): Promise<void> {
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
    clientX: box.left + box.width / 2 + Math.sin(radians) * 80,
    clientY: box.top + box.height / 2 - Math.cos(radians) * 80,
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
    const { slider, rotor } = await render(ring({ onValueChange }));

    await pointer(slider, "pointerdown", 180);
    await pointer(slider, "pointerup", 180);
    expect(slider).toHaveAttribute("aria-valuetext", "Large");
    expect(onValueChange).toHaveBeenLastCalledWith("large");
    expect(onTop(Number.parseFloat(rotor.style.getPropertyValue("--ouro-ring-rotation")), options.length)).toBe(2);

    await pointer(slider, "pointerdown", 0);
    await pointer(slider, "pointermove", 90);
    await pointer(slider, "pointerup", 90);
    expect(slider).toHaveAttribute("aria-valuetext", "Medium");
    expect(onValueChange).toHaveBeenLastCalledWith("medium");
    expect(onTop(Number.parseFloat(rotor.style.getPropertyValue("--ouro-ring-rotation")), options.length)).toBe(1);
  });

  it("follows a controlled value", async () => {
    function Controlled() {
      const [value, setValue] = useState("small");
      return (
        <>
          <Ring label="Size" options={options} value={value} onValueChange={setValue} />
          <output>{value}</output>
        </>
      );
    }
    const { slider, host } = await render(<Controlled />);
    slider.focus();
    await userEvent.keyboard("{ArrowUp}");
    expect(host.querySelector("output")!.textContent).toBe("medium");
  });
});

describe("Ring motion", () => {
  it("follows the finger and settles to a stop using Turn, and with reduced motion snaps without coasting", async () => {
    const { slider, rotor } = await render(ring());
    await pointer(slider, "pointerdown", 0);
    await pointer(slider, "pointermove", 75);
    expect(rotor).toHaveAttribute("data-dragging", "");
    await expectNoMotion(rotor, { stem: "ring", state: "data-dragging", reduced: false });
    await pointer(slider, "pointerup", 75);
    const released = Number.parseFloat(rotor.style.getPropertyValue("--ouro-ring-rotation"));
    await expect.poll(() => rotor.hasAttribute("data-ouro-settling")).toBe(true);
    await expectGestureSettle(rotor, { stem: "ring", gesture: "turn" });
    expect(Number.parseFloat(rotor.style.getPropertyValue("--ouro-ring-rotation"))).not.toBe(released);
    const settled = Number.parseFloat(rotor.style.getPropertyValue("--ouro-ring-rotation"));
    expect(settled).toBeCloseTo(nearestStop(settled, options.length), 6);
    expect(onTop(settled, options.length)).toBe(Number(slider.getAttribute("aria-valuenow")) - 1);

    await commands.emulateMedia({ reducedMotion: "reduce" });
    await pointer(slider, "pointerdown", 0);
    await pointer(slider, "pointermove", 70);
    const beforeRelease = Number.parseFloat(rotor.style.getPropertyValue("--ouro-ring-rotation"));
    await pointer(slider, "pointerup", 70);
    const reducedStop = Number.parseFloat(rotor.style.getPropertyValue("--ouro-ring-rotation"));
    expect(reducedStop).toBeCloseTo(nearestStop(beforeRelease, options.length), 6);
    expect(rotor).not.toHaveAttribute("data-dragging");
  });
});
