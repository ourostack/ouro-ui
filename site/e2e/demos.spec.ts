import { expect, test } from "@playwright/test";

// The docs' live demos on a phone: what a press shows stays inside the page.

test.describe("on a phone", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });

  test("the MCP app demo's line about a link the host opens wraps, and the page never scrolls sideways", async ({ page }) => {
    await page.goto("docs/ouro-mcp-app/");
    await expect(page.locator("[data-site-demo-ready]")).toBeAttached();
    await page.locator("[data-site-demo]").getByRole("button", { name: /Order ingredients/ }).tap();
    await expect(page.locator("[data-site-demo]").getByText(/The host opens https:/)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
  });

  for (const [height, action] of [
    [500, "Dismiss"], [500, "Undo"], [844, "Dismiss"], [844, "Undo"],
  ] as const) {
    test(`the AgentChange demo at ${height}px leaves visible settings clear of the scroll edges after replay and ${action}`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height });
      await page.goto("docs/agent-change/");
      const demo = page.locator("[data-site-demo]");
      await expect(demo).toHaveAttribute("data-site-demo-ready", "");
      await demo.getByRole("button", { name: "Replay change" }).tap();
      const setting = demo.getByRole("switch", { name: "Task alerts" });
      await expect(setting).toBeChecked();
      const highlight = demo.locator('[data-ouro-part="highlight"]');
      await expect.poll(() => highlight.evaluate((element) => getComputedStyle(element).opacity)).toBe("0");

      const scroller = demo.getByRole("region", { name: "Settings options" });
      const clippedRows = () => scroller.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        const top = bounds.top + element.clientTop;
        const bottom = top + element.clientHeight;
        return [...element.querySelectorAll<HTMLElement>('[data-ouro="switch"]')].flatMap((row) => {
          const rect = row.getBoundingClientRect();
          const visible = Math.min(rect.bottom, bottom) - Math.max(rect.top, top);
          if (visible <= 1 || (rect.top >= top + 4 && rect.bottom <= bottom - 4)) return [];
          return [{
            row: row.textContent?.trim() ?? "unnamed",
            topInset: Math.round(rect.top - top),
            bottomInset: Math.round(bottom - rect.bottom),
          }];
        });
      });
      await expect.poll(clippedRows).toEqual([]);
      await demo.getByRole("button", { name: action }).tap();
      if (action === "Dismiss") await expect(setting).toBeChecked();
      else await expect(setting).not.toBeChecked();
      await expect.poll(clippedRows).toEqual([]);
    });
  }
});
