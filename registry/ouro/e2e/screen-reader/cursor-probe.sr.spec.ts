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


/** Logs each focus move and each menu that opens or closes, guards named by where they sit, so a stop's cause shows. */
const record = (page: Page) =>
  page.evaluate(() => {
    const log: string[] = ((window as never as { probeLog: string[] }).probeLog = []);
    const name = (e: Element) => {
      const guard = e.hasAttribute("data-base-ui-focus-guard");
      if (!guard) return `${e.tagName.toLowerCase()}[${e.getAttribute("role") ?? ""}]"${(e.getAttribute("aria-label") ?? e.textContent ?? "").trim().slice(0, 14)}"`;
      const beside = (e.previousElementSibling ?? e.nextElementSibling)?.getAttribute("role") ?? "?";
      return `GUARD(role=${e.getAttribute("role")},hidden=${e.getAttribute("aria-hidden")},type=${e.getAttribute("data-type")},beside=${beside})`;
    };
    document.addEventListener("focusin", (event) => log.push(`in ${name(event.target as Element)}`), true);
    let menus = document.querySelectorAll('[role="menu"]').length;
    new MutationObserver(() => {
      const now = document.querySelectorAll('[role="menu"]').length;
      if (now !== menus) log.push(`menus ${menus}->${(menus = now)}`);
    }).observe(document.body, { childList: true, subtree: true });
  });
const events = (page: Page) => page.evaluate(() => (window as never as { probeLog: string[] }).probeLog.splice(0).join("; "));

/** Hides every guard as it mounts, to compare with the page as shipped. */
const hideGuards = (page: Page) =>
  page.evaluate(() => {
    const hide = () => {
      for (const guard of document.querySelectorAll('[data-base-ui-focus-guard][role]')) {
        guard.removeAttribute("role");
        guard.setAttribute("aria-hidden", "true");
      }
    };
    new MutationObserver(hide).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["role"] });
    hide();
  });

async function run(sr: ScreenReader, page: Page, name: string, moves: string) {
  await page.waitForTimeout(2000);
  console.log(`[probe] ${name} start | item "${await sr.itemText().catch(() => "failed")}" | focus ${await where(page)} | ${await events(page)}`);
  for (const [n, move] of [...moves].entries()) {
    await walk(sr, page, `${name} ${n + 1}`, move);
    await page.waitForTimeout(700);
    console.log(`[probe] ${name} ${n + 1} events | ${await events(page)}`);
  }
}

test.describe("bar", () => {
  test.use({ storyId: storyIds.menuBar });
  for (const round of [0, 1])
    for (const hidden of [false, true])
      for (const moves of [">>>>>", "v>>>>>"]) {
        const tag = `${hidden ? "hidden" : "shipped"}${round}`;
        test(`cursor probe bar ${tag} ${moves}`, async ({ page, sr }) => {
          test.setTimeout(420_000);
          await page.getByRole("menubar").evaluate((bar) => {
            const before = document.createElement("button");
            before.textContent = "Before the bar";
            bar.before(before);
          });
          await startReading(sr, page);
          if (hidden) await hideGuards(page);
          await record(page);
          await page.getByRole("button", { name: "Before the bar" }).focus();
          await page.waitForTimeout(1500);
          await pressTab(page);
          await page.waitForTimeout(2500);
          console.log(`[probe] bar-${tag}[${moves}] on File | item "${await sr.itemText().catch(() => "failed")}" | said "${await sr.lastSpokenPhrase()}"`);
          await page.keyboard.press("Enter");
          await expect(page.getByRole("menuitem", { name: /^New recipe/ })).toBeFocused();
          await run(sr, page, `bar-${tag}[${moves}]`, moves);
        });
      }
});
