import { expect, test } from "@playwright/test";
import { pressTab } from "../../registry/ouro/e2e/ouro/story";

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
});

for (const [width, height, touch] of [[320, 568, true], [390, 500, true], [390, 500, false], [390, 844, true], [390, 844, false], [1280, 800, false]] as const) {
  test.describe(`at ${width}x${height} with ${touch ? "touch" : "a fine pointer"}`, () => {
    test.use({ hasTouch: touch, viewport: { width, height } });

    for (const action of ["Dismiss", "Undo"] as const) {
      test(`the AgentChange demo leaves visible settings clear of the scroll edges after a request and ${action}`, async ({ page }) => {
        await page.goto("docs/agent-change/");
        const demo = page.locator("[data-site-demo]");
        await expect(demo).toHaveAttribute("data-site-demo-ready", "");
        const message = demo.getByRole("textbox", { name: "Message" });
        await message.fill("Turn task alerts on");
        await message.press("Enter");
        await expect(message).toBeFocused();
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
        await expect.poll(() => scroller.evaluate((element) => {
          const viewport = element.getBoundingClientRect();
          const receipt = element.querySelector('[data-ouro-part="dismiss"]')?.closest(".sticky")?.getBoundingClientRect();
          return Boolean(receipt && receipt.top >= viewport.top && receipt.bottom <= viewport.bottom);
        })).toBe(true);
        const receiptAction = demo.getByRole("button", { name: action });
        await expect(message).toBeInViewport({ ratio: 1 });
        await expect(setting).toBeInViewport({ ratio: 1 });
        await expect(receiptAction).toBeInViewport({ ratio: 1 });
        if (touch) await receiptAction.tap();
        else await receiptAction.click();
        if (action === "Dismiss") {
          await expect(scroller).toHaveCount(0);
          await expect(message).toBeFocused();
          await expect(demo.getByText("Task alerts are on.")).toBeVisible();
          await message.fill("Turn task alerts on");
          await message.press("Enter");
          await expect(demo.getByText("Task alerts are already on.")).toBeVisible();
          await message.fill("Show task alerts");
          await message.press("Enter");
          await expect(setting).toBeChecked();
          await expect(demo.getByRole("button", { name: "Close" })).toBeVisible();
          await expect(demo.getByRole("button", { name: "Dismiss" })).toHaveCount(0);
          await expect(message).toBeFocused();
          await expect(message).toBeInViewport({ ratio: 1 });
          await expect(setting).toBeInViewport({ ratio: 1 });
          await expect.poll(clippedRows).toEqual([]);
        } else {
          await expect(setting).not.toBeChecked();
          await expect(demo.getByText("Undid: task alerts are off.")).toBeVisible();
          await expect.poll(clippedRows).toEqual([]);
        }
      });
    }

    test.describe("AgentChange keyboard", () => {
      test("the AgentChange demo keeps the changed setting visible when keyboard focus reaches Dismiss", async ({ page }) => {
        await page.goto("docs/agent-change/");
        const demo = page.locator("[data-site-demo]");
        await expect(demo).toHaveAttribute("data-site-demo-ready", "");
        const message = demo.getByRole("textbox", { name: "Message" });
        await message.fill("Turn task alerts on");
        await message.press("Enter");
        const setting = demo.getByRole("switch", { name: "Task alerts" });
        await expect(setting).toBeChecked();
        await expect(demo.locator('[data-ouro-part="dismiss"]').locator("..").locator("..")).toContainText("Task alerts: off to on");
        await expect(message).toBeFocused();
        const dismiss = demo.getByRole("button", { name: "Dismiss" });
        for (let count = 0; count < 12 && !(await dismiss.evaluate((element) => document.activeElement === element)); count++) {
          await pressTab(page);
        }
        await expect(dismiss).toBeFocused();

        const scroller = demo.getByRole("region", { name: "Settings options" });
        const visibleRows = () => scroller.evaluate((element) => {
          const bounds = element.getBoundingClientRect();
          const top = bounds.top + element.clientTop;
          const bottom = top + element.clientHeight;
          const receipt = element.querySelector('[data-ouro-part="dismiss"]')?.closest(".sticky")?.getBoundingClientRect();
          const rows = [...element.querySelectorAll<HTMLElement>('[data-ouro="switch"]')];
          const target = rows.find((row) => {
            const control = row.querySelector('[role="switch"]');
            return document.getElementById(control?.getAttribute("aria-labelledby") ?? "")?.textContent?.trim() === "Task alerts";
          })?.getBoundingClientRect();
          const clipped = rows.flatMap((row) => {
            const rect = row.getBoundingClientRect();
            const visible = Math.min(rect.bottom, bottom) - Math.max(rect.top, top);
            const partial = visible > 1 && (rect.top < top + 4 || rect.bottom > bottom - 4);
            const covered = receipt && rect.top < receipt.bottom - 1 && rect.bottom > receipt.bottom + 1;
            if (!partial && !covered) return [];
            return [row.textContent?.trim() ?? "unnamed"];
          });
          return {
            clipped,
            targetVisible: Boolean(target && target.top >= top && target.bottom <= bottom && (!receipt || target.top >= receipt.bottom)),
          };
        });
        await expect.poll(visibleRows).toEqual({ clipped: [], targetVisible: true });
        await page.keyboard.press("Enter");
        await expect(scroller).toHaveCount(0);
        await expect(message).toBeFocused();
        const composerFrame = message.locator("xpath=ancestor::*[@data-ouro-composer-frame][1]");
        await expect(composerFrame).toHaveCSS("outline-style", "solid");
        await expect(composerFrame).toHaveCSS("outline-width", "2px");
        await expect(composerFrame).toBeInViewport({ ratio: 1 });
      });
    });
  });
}
