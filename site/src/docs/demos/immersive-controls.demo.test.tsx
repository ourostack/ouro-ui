import { createRoot } from "react-dom/client";
import { describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import ImmersiveControlsDemo from "./immersive-controls.demo";

describe("ImmersiveControlsDemo", () => {
  it("makes favouriting visible without changing the button's label or width", async () => {
    const host = document.createElement("div");
    host.style.width = "390px";
    document.body.append(host);
    const reference = document.createElement("div");
    reference.style.backgroundColor = "var(--primary)";
    host.append(reference);
    const primary = getComputedStyle(reference).backgroundColor;
    reference.remove();
    const root = createRoot(host);
    try {
      await act(async () => root.render(<ImmersiveControlsDemo />));
      const favourite = host.querySelector<HTMLButtonElement>("[aria-pressed]")!;
      const width = favourite.getBoundingClientRect().width;
      const glass = getComputedStyle(favourite).backgroundColor;
      await userEvent.click(favourite);
      expect(favourite.getAttribute("aria-pressed")).toBe("true");
      expect(favourite.textContent).toBe("Favourite");
      await expect.poll(() => getComputedStyle(favourite).backgroundColor).toBe(primary);
      await expect.poll(() => favourite.getBoundingClientRect().width).toBeCloseTo(width, 1);
      await userEvent.click(favourite);
      expect(favourite.getAttribute("aria-pressed")).toBe("false");
      await expect.poll(() => getComputedStyle(favourite).backgroundColor).toBe(glass);
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });
});
