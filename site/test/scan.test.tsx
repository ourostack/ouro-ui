import axe from "axe-core";
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { cleanupPage, renderPage, scan } from "./render";

// A page scan must not start while the page still changes: on a phone the Navbar builds its menu's
// sheet once the page is idle, which adds a heading, and axe cannot place a heading added mid-scan
// (heading-order: "Unable to determine previous heading", #3282).

beforeAll(async () => {
  await import("../src/docs/call-demo");
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await cleanupPage();
});

it("starts axe only once the phone menu's sheet is built, so no heading arrives mid-scan", async () => {
  // As in Safari, which has no idle callback: the Navbar then builds the sheet half a second in, long after a scan would start.
  vi.stubGlobal("requestIdleCallback", undefined);
  await renderPage("/docs/call-demo/");
  const menu = document.querySelector<HTMLElement>("[data-ouro-navbar-menu]");
  // The site's tests run at a phone's width, where the menu button shows.
  expect(menu?.getClientRects().length).toBeGreaterThan(0);
  const sheetAtScan: boolean[] = [];
  const run = axe.run.bind(axe);
  vi.spyOn(axe, "run").mockImplementation(((...args: Parameters<typeof axe.run>) => {
    sheetAtScan.push(document.querySelector('[data-ouro="sheet"]') !== null);
    return run(...args);
  }) as typeof axe.run);
  await scan();
  expect(sheetAtScan.length).toBeGreaterThan(0);
  expect(sheetAtScan).not.toContain(false);
}, 30_000);

it("keeps each page's Tailwind stylesheet isolated so a docs render cannot override voyage responsive utilities", async () => {
  const previous = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(1280, 800);
  try {
    await renderPage("/docs/updating/");
    await renderPage("/nautilus/");
    const enabled = [...document.querySelectorAll<HTMLStyleElement>("style[data-vite-dev-id]")]
      .filter((style) => !style.sheet?.disabled)
      .map((style) => style.getAttribute("data-vite-dev-id") ?? "");
    expect(enabled.some((id) => /\/site\/src\/voyage\/voyage-tailwind\.css(?:$|\?)/.test(id))).toBe(true);
    expect(enabled.some((id) => /\/site\/src\/docs\/full\.css(?:$|\?)/.test(id))).toBe(false);
    expect(enabled.some((id) => /\/site\/src\/styles\.css(?:$|\?)/.test(id))).toBe(false);
    const figure = document.querySelector<HTMLElement>("figure");
    expect(figure).not.toBeNull();
    // On /nautilus/ at 1280px, lg:grid-cols-12 puts the chapters in an 8-column (~792px) track;
    // when docs/full.css leaks over voyage-tailwind.css, grid-cols-[minmax(0,1fr)] widens it past 1100px.
    expect(figure!.getBoundingClientRect().width).toBeLessThan(900);
  } finally {
    await page.viewport(previous.width, previous.height);
  }
}, 30_000);
