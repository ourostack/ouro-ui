import { expect, test, type Page } from "@playwright/test";
import { parseSnapshot } from "./same-tree-snapshot.ts";
import { SAME_TREE_SETTINGS, sameTreeProblems, type TreeNode, type TreeReadings } from "../../test/fixtures/same-tree/ouro-same-tree.mts";

// A theme, light or dark, or increased contrast never changes what a page says to assistive technology: each page
// below reads the same roles, names, states and focus order under all 14 settings of core's `theme.same-tree`.

const PAGES = ["/", "/docs/button/", "/docs/dialog/", "/docs/select/", "/docs/tabs/", "/docs/text-field/"];

/** What a page's keyboard reaches, in order, as the nodes of one flat group. */
async function focusOrder(page: Page): Promise<TreeNode[]> {
  const names = await page.evaluate(() => {
    const visible = (el: HTMLElement) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
    return [...document.querySelectorAll<HTMLElement>("a[href], button, input, select, textarea, [tabindex]")]
      .filter((el) => el.tabIndex >= 0 && !(el as HTMLButtonElement).disabled && visible(el))
      .map((el) => (el.getAttribute("aria-label") || el.textContent || el.getAttribute("name") || "").trim().replace(/\s+/g, " ").slice(0, 60));
  });
  return names.map((name, i) => ({ role: "focusable", name, focus: i + 1 }));
}

async function setting(page: Page, name: string): Promise<void> {
  const [theme, mode, contrast] = name.split("-");
  await page.emulateMedia(contrast ? { contrast: "more", forcedColors: "active" } : { contrast: "no-preference", forcedColors: "none" });
  await page.evaluate(([t, m]) => {
    document.documentElement.setAttribute("data-theme", t!);
    document.documentElement.classList.toggle("dark", m === "dark");
  }, [theme, mode]);
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
}

/** True when two reads of the page's tree, a moment apart, agree: lazy islands have mounted. */
async function settled(page: Page): Promise<boolean> {
  const first = await page.locator("body").ariaSnapshot();
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  return first === (await page.locator("body").ariaSnapshot());
}

test.describe("theme.same-tree", () => {
  for (const path of PAGES) {
    test(`${path} reads the same accessibility tree under all ${SAME_TREE_SETTINGS.length} settings`, async ({ page, context }) => {
      await context.addInitScript(() => localStorage.setItem("ouro-site-theme", JSON.stringify({ preset: "pearl", mode: "light" })));
      await page.goto(path);
      await expect(page.locator("main, body").first()).toBeVisible();
      await page.waitForLoadState("networkidle");
      await expect.poll(async () => settled(page), { message: "the page's tree stops changing once it has hydrated" }).toBe(true);
      // The site's own look switchers and their readout of the look chosen follow the theme by design.
      await page.evaluate(() => document.querySelectorAll('[data-ouro="theme-picker"], [data-site-demo-looks], [data-site-theme-readout]').forEach((node) => node.remove()));
      const readings: Record<string, readonly TreeNode[]> = {};
      for (const name of SAME_TREE_SETTINGS) {
        await setting(page, name);
        readings[name] = [...parseSnapshot(await page.locator("body").ariaSnapshot()), ...(await focusOrder(page))];
      }
      expect(sameTreeProblems(readings as TreeReadings)).toEqual([]);
    });
  }
});
