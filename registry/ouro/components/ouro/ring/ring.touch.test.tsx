import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { commands } from "vitest/browser";
import { Ring, type RingProps } from "@/registry/ouro/components/ouro/ring/ring";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

// Runs in the `touch` project: Chromium as a 390x844 phone with a coarse pointer, and a real finger.

const options = ["Small", "Medium", "Large", "Family"].map((label) => ({ value: label.toLowerCase(), label }));

let root: Root | undefined;
let host: HTMLElement | undefined;

afterEach(async () => {
  await commands.touchStep({ type: "touchEnd" });
  await act(async () => root?.unmount());
  host?.remove();
  scrollTo(0, 0);
});

/** A ring part of the way down a page that scrolls. */
async function renderInPage(props: Partial<RingProps> = {}, around: Record<string, string> = {}) {
  host = document.createElement("div");
  for (const [name, value] of Object.entries(around)) host.setAttribute(name, value);
  document.body.append(host);
  root = createRoot(host);
  const onValueChange = vi.fn();
  await act(async () =>
    root!.render(
      <div style={{ padding: "300px 40px 1600px" }}>
        <Ring label="Size" options={options} onValueChange={onValueChange} {...props} />
      </div>,
    ),
  );
  const slider = host.querySelector<HTMLElement>("[role=slider]")!;
  const box = slider.getBoundingClientRect();
  /** A point on the page, as a share of the ring's width from its middle. */
  const at = (x: number, y: number): [number, number] => [box.left + box.width * (0.5 + x), box.top + box.height * (0.5 + y)];
  return { slider, at, onValueChange };
}

it.each<{ inside: string; around: Record<string, string> }>([
  { inside: "a page", around: {} },
  { inside: "a group that is disabled", around: { "aria-disabled": "true" } },
])("turns with a finger in $inside, and holds the page still", async ({ around }) => {
  const { slider, at, onValueChange } = await renderInPage({}, around);
  // Up its right-hand side turns it back, and the slow end leaves nothing to coast on.
  await commands.touchDrag({ from: at(0.35, 0.3), to: at(0.35, -0.3), steps: 20, durationMs: 1500 });
  await expect.poll(() => onValueChange.mock.calls.length).toBeGreaterThan(0);
  await expect.poll(() => slider.hasAttribute("data-ouro-settling")).toBe(false);
  expect(onValueChange.mock.calls[0]).toEqual(["medium"]);
  expect(scrollY).toBe(0);
});

it.each([
  { from: "a ring that is disabled", x: 0.35, props: { disabled: true } },
  { from: "the middle", x: 0, props: {} },
])("lets a swipe that starts on $from scroll the page", async ({ x, props }) => {
  const { at, onValueChange } = await renderInPage(props);
  await commands.touchDrag({ from: at(x, 0.1), to: at(x, -0.7), steps: 12, durationMs: 300 });
  await expect.poll(() => scrollY).toBeGreaterThan(50);
  expect(onValueChange).not.toHaveBeenCalled();
});

it("leaves the corners outside the circle to the page", async () => {
  const { slider, at } = await renderInPage();
  expect(slider.contains(document.elementFromPoint(...at(0.46, 0.46)))).toBe(false);
  expect(slider.contains(document.elementFromPoint(...at(0.33, 0.33)))).toBe(true);
});
