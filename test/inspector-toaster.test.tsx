import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Inspector } from "@/registry/ouro/components/ouro/inspector/inspector";
import { Toaster } from "@/registry/ouro/components/ouro/toast/toaster";
import { toast } from "@/registry/ouro/lib/ouro/toast";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

let root: Root | null = null;
let host: HTMLElement | null = null;

afterEach(async () => {
  await act(async () => {
    toast.dismiss();
    root?.unmount();
  });
  host?.remove();
});

const outlines = () => [...document.querySelectorAll<HTMLElement>("[data-ouro-inspector-outline]")];
const names = () => outlines().map((outline) => outline.querySelector('[data-ouro-part="tag"]')!.textContent);
const toasts = () => [...document.querySelectorAll('[data-ouro="toast"]')];

/** The box the toasts fill together on the screen, whole pixels. */
function stack() {
  const boxes = toasts().map((item) => item.getBoundingClientRect());
  const left = Math.min(...boxes.map((box) => box.left));
  const top = Math.min(...boxes.map((box) => box.top));
  return [left, top, Math.max(...boxes.map((box) => box.right)) - left, Math.max(...boxes.map((box) => box.bottom)) - top].map(Math.round);
}

describe("Inspector over a Toaster", () => {
  it("settles with a kept-clear Toaster and an obstruction", async () => {
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
    await act(async () =>
      root!.render(
        <>
          <button data-obstruction="" style={{ position: "fixed", bottom: 16, right: 16, width: 140, height: 44 }}>Join</button>
          <Toaster avoid="[data-obstruction]" />
          <Inspector open onOpenChange={() => {}} />
        </>,
      ),
    );
    await act(async () => {
      toast("Recipe saved", { duration: Infinity });
    });
    await expect.poll(() => document.querySelector<HTMLElement>('[data-ouro="toaster"]')?.style.bottom || "").not.toBe("");
    await expect.poll(names).toContain("toaster");
    const inspector = document.querySelector<HTMLElement>('[data-ouro="inspector"]')!;
    await expect.poll(() => inspector.hasAttribute("data-ouro-settling")).toBe(false);
    const toaster = document.querySelector<HTMLElement>('[data-ouro="toaster"]')!;
    const mutations: MutationRecord[] = [];
    const observer = new MutationObserver((records) => mutations.push(...records));
    observer.observe(toaster, { attributes: true, attributeFilter: ["style"] });
    try {
      document.querySelector("[data-obstruction]")!.setAttribute("data-changed", "");
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      await expect.poll(() => inspector.hasAttribute("data-ouro-settling")).toBe(false);
      expect(mutations).toHaveLength(0);
    } finally {
      observer.disconnect();
    }
  });

  it("outlines a Toaster only while it shows a toast, around its toasts", async () => {
    host = document.body.appendChild(document.createElement("div"));
    root = createRoot(host);
    await act(async () =>
      root!.render(
        <>
          <Button>Save recipe</Button>
          <Toaster />
          <Inspector open onOpenChange={() => {}} />
        </>,
      ),
    );
    // The Toaster's region is in the page from the start, with no toast in it.
    expect(document.querySelector('[data-ouro="toaster"]')).not.toBeNull();
    await expect.poll(names).toEqual(["button"]);
    // Two toasts that stay until dismissed: the newest in front, the older one peeking out above it, smaller.
    await act(async () => {
      toast("Recipe saved", { duration: Infinity });
      toast("Shopping list shared", { duration: Infinity });
    });
    await expect.poll(names).toEqual(["button", "toaster"]);
    // A toast's entry transition starts only once data-starting-style is gone, and until then
    // getAnimations() has nothing running, so wait for both before reading where the toasts are.
    await expect.poll(() => toasts().filter((item) => item.hasAttribute("data-starting-style")).length).toBe(0);
    await expect.poll(() => document.getAnimations().filter((animation) => animation.playState === "running").length).toBe(0);
    // The outline and the toasts are read together in each poll, so neither is a snapshot taken before the other settled.
    await expect
      .poll(() => {
        const { left, top, width, height } = outlines()[1]!.getBoundingClientRect();
        return { outline: [left, top, width, height].map(Math.round), around: stack() };
      })
      .toSatisfy(({ outline, around }) => outline.join() === around.join());
    await act(async () => {
      toast.dismiss();
    });
    await expect.poll(names).toEqual(["button"]);
  });
});
