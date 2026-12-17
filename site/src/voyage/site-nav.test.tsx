import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { VoyageHeader } from "./header";
import { docsPanelLoaded, NavLink, navPanelsLoaded } from "./site-nav";

const roots: Root[] = [];
const desktopBar = "(min-width: 64rem)";

// page.viewport() resolves once the runner has asked for the frame's new size, which can be before this frame has taken it
// (vitest's setIframeViewport sets the size as CSS on the page around the frame), so a header mounted at once could still
// read the old width: wait for the frame's own media query to agree (#6663).
async function viewport(width: number, height: number) {
  await page.viewport(width, height);
  await expect.poll(() => window.matchMedia(desktopBar).matches).toBe(width >= 1024);
}
let hosts: Element[] = [];

afterEach(async () => {
  vi.unstubAllGlobals();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  hosts.forEach((host) => host.remove());
  hosts = [];
});

describe("NavLink", () => {
  it("uses the site's small text size for a navigation hint", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => root.render(<NavLink page={{ path: "/proof/", label: "Proof", hint: "See the evidence" }} current="/" />));
    const hint = host.querySelector<HTMLElement>("[aria-hidden='true'][id]")!;
    const reference = document.createElement("span");
    reference.className = "text-sm";
    host.append(reference);
    expect(getComputedStyle(hint).fontSize).toBe(getComputedStyle(reference).fontSize);
  });

  it("balances a name that wraps, so a column never ends its last line on one word", async () => {
    const host = document.createElement("div");
    host.style.width = "170px";
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => root.render(<NavLink page={{ path: "/docs/ax-adopt/", label: "Make your CLI conformant" }} current="/" hint={false} />));
    const label = host.querySelector("a span span") as HTMLElement;
    expect(getComputedStyle(label).textWrapStyle).toBe("balance");
    const range = document.createRange();
    range.selectNodeContents(label.firstChild as Text);
    const lines = new Set([...range.getClientRects()].map((rect) => Math.round(rect.top)));
    expect(lines.size).toBeGreaterThan(1);
    const last = [...range.getClientRects()].filter((rect) => Math.round(rect.top) === Math.max(...lines));
    expect(last.reduce((sum, rect) => sum + rect.width, 0)).toBeGreaterThan(70);
  });

  it("skips eager post-mount nav panel preloading on narrow viewports where the desktop NavigationMenu is hidden (#6648)", async () => {
    const { innerWidth, innerHeight } = window;
    await viewport(390, 844);
    try {
      vi.stubGlobal("requestIdleCallback", () => 0);
      const host = document.createElement("div");
      document.body.append(host);
      hosts.push(host);
      const root = createRoot(host);
      roots.push(root);
      expect(navPanelsLoaded()).toBe(false);
      expect(docsPanelLoaded()).toBe(false);
      await act(async () => root.render(<VoyageHeader path="/" gutters="voyage" />));
      await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
      expect(navPanelsLoaded()).toBe(false);
      expect(docsPanelLoaded()).toBe(false);
    } finally {
      await page.viewport(innerWidth, innerHeight);
    }
  });

  it("preloads the header's nav panels on the frame after mount without waiting for requestIdleCallback (#5428)", async () => {
    const { innerWidth, innerHeight } = window;
    await viewport(1280, 800);
    try {
      const idle = vi.fn(() => 0);
      vi.stubGlobal("requestIdleCallback", idle);
      const host = document.createElement("div");
      document.body.append(host);
      hosts.push(host);
      const root = createRoot(host);
      roots.push(root);
      expect(navPanelsLoaded()).toBe(false);
      expect(docsPanelLoaded()).toBe(false);
      await act(async () => root.render(<VoyageHeader path="/docs/host-proxy/" gutters="docs" />));
      expect(idle).not.toHaveBeenCalledWith(expect.any(Function), { timeout: 1000 });
      // Wait for the post-mount requestAnimationFrame preload itself to resolve instead of assuming two frames suffice under load.
      await expect.poll(navPanelsLoaded).toBe(true);
      await expect.poll(docsPanelLoaded).toBe(true);
      const trigger = [...host.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Platforms")!;
      await act(async () => trigger.click());
      await expect.poll(() => document.querySelector('[data-ouro="navigation-menu-popup"]')).not.toBeNull();
    } finally {
      await page.viewport(innerWidth, innerHeight);
    }
    expect(document.querySelector("[data-nav-pending]")).toBeNull();
    expect(document.querySelector('[data-ouro="navigation-menu-popup"]')?.textContent).toContain("Apple");
  });
});
