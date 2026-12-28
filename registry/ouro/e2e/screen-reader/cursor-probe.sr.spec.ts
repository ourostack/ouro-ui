import { expect, type Page } from "@playwright/test";
import { pressTab } from "../ouro/story";
import { startReading, test, type ScreenReader } from "./screen-reader";
import { storyIds } from "./stories";

type VO = ScreenReader & { stopInteracting(o?: unknown): Promise<void>; interact(o?: unknown): Promise<void> };

const where = (page: Page) =>
  page.evaluate(() => {
    const e = document.activeElement as HTMLElement | null;
    return e === null ? "null" : `${e.tagName.toLowerCase()}[${e.getAttribute("role") ?? ""}] "${(e.textContent ?? "").trim().slice(0, 24)}"${e.hasAttribute("data-base-ui-focus-guard") ? " GUARD" : ""}`;
  });

async function step(sr: ScreenReader, page: Page, label: string, act: () => Promise<unknown>) {
  try {
    await act();
    const phrase = await sr.lastSpokenPhrase();
    const item = await sr.itemText().catch((e: unknown) => `failed: ${String(e).slice(0, 80)}`);
    console.log(`[probe] ${label} | said "${phrase}" | item "${item}" | focus ${await where(page)} | menus ${await page.getByRole("menu").count()}`);
  } catch (error) {
    console.log(`[probe] ${label} | threw ${String(error).slice(0, 200)}`);
  }
}

async function walk(sr: ScreenReader, page: Page, name: string, moves: string) {
  const vo = sr as VO;
  let n = 0;
  for (const move of moves) {
    const label = `${name} ${++n}${move}`;
    if (move === ">") await step(sr, page, label, () => vo.next({ capture: true } as never));
    if (move === "<") await step(sr, page, label, () => vo.previous({ capture: true } as never));
    if (move === "v") await step(sr, page, label, () => vo.interact({ capture: true }));
    if (move === "^") await step(sr, page, label, () => vo.stopInteracting({ capture: true }));
  }
}

const walks = ["<<<<>>>>>>", ">>>>>>", "^<<>>v>>>", "^^<>v>v>>"];

test.describe("bar", () => {
  test.use({ storyId: storyIds.menuBar });
  for (const [i, moves] of walks.entries())
    test(`cursor probe bar ${i}`, async ({ page, sr }) => {
      test.setTimeout(420_000);
      await startReading(sr, page);
      await page.getByRole("menubar").evaluate((bar) => {
        const before = document.createElement("button");
        before.textContent = "Before the bar";
        bar.before(before);
      });
      await page.getByRole("button", { name: "Before the bar" }).focus();
      await step(sr, page, `bar${i} tab`, () => pressTab(page));
      await step(sr, page, `bar${i} open`, async () => {
        await page.keyboard.press("Enter");
        await expect(page.getByRole("menuitem", { name: /^New recipe/ })).toBeFocused();
      });
      await page.waitForTimeout(1500);
      await walk(sr, page, `bar${i}`, moves);
    });
});

test.describe("sub", () => {
  test.use({ storyId: storyIds.menu });
  for (const [i, moves] of walks.entries())
    test(`cursor probe sub ${i}`, async ({ page, sr }) => {
      test.setTimeout(420_000);
      await startReading(sr, page);
      await page.getByRole("button", { name: "Actions" }).focus();
      await step(sr, page, `sub${i} open`, async () => {
        await page.keyboard.press("Enter");
        await expect(page.getByRole("menuitem", { name: /^Edit/ })).toBeFocused();
      });
      await page.waitForTimeout(1500);
      await page.getByRole("menuitem", { name: "Share" }).focus();
      await step(sr, page, `sub${i} share`, async () => {
        await page.keyboard.press("ArrowRight");
        await expect(page.getByRole("menuitem", { name: "Copy link" })).toBeFocused();
      });
      await page.waitForTimeout(1500);
      await walk(sr, page, `sub${i}`, moves);
    });
});
