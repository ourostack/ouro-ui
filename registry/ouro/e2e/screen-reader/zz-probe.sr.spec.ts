import { expect, type Page } from "@playwright/test";
import { cursorText, startReading, test, walk } from "./screen-reader";
import { storyIds } from "./stories";

test.use({ storyId: storyIds.menu });
test.setTimeout(100 * 60_000);

/** Candidate changes, in place before the menu opens, so a dropped attribute never reaches the page. */
async function apply(page: Page, variant: string): Promise<void> {
  await page.evaluate((v) => {
    if (v.includes("slow")) {
      // Every frame's work comes 150 ms late, as on a busy machine.
      const raf = window.requestAnimationFrame.bind(window);
      const waiting = new Map<number, ReturnType<typeof setTimeout>>();
      let last = 0;
      window.requestAnimationFrame = (callback) => {
        const id = ++last;
        waiting.set(id, setTimeout(() => raf((now) => { if (waiting.delete(id)) callback(now); }), 150));
        return id;
      };
      window.cancelAnimationFrame = (id) => { clearTimeout(waiting.get(id)); waiting.delete(id); };
    }
    if (v.includes("menu") || v.includes("item")) {
      const seen = new WeakSet<Element>();
      new MutationObserver(() => {
        const menu = document.querySelector<HTMLElement>('[data-ouro="menu"]');
        if (!menu || seen.has(menu)) return;
        seen.add(menu);
        (v.includes("menu") ? menu : menu.querySelector<HTMLElement>("[role=menuitem]"))?.focus({ preventScroll: true });
      }).observe(document.body, { subtree: true, childList: true });
    }
  }, variant);
}

const variants = (process.env["VARIANTS"] ?? "base").split(" ");
test("probe", async ({ page, sr }) => {
  await startReading(sr, page);
  const trigger = page.getByRole("button", { name: "Actions" });
  const active = () => page.evaluate(() => `${document.activeElement?.getAttribute("role") ?? "none"}:${(document.activeElement?.textContent ?? "").slice(0, 9)}`);
  const side = (text: string, inside: RegExp) => (inside.test(text) ? "IN" : "OUT");
  for (let round = 1; round <= Number(process.env["ROUNDS"]); round++) {
    for (const variant of variants) {
      const id = `${variant}#${round}`;
      try {
        await page.reload();
        await expect(trigger).toBeVisible();
        await apply(page, variant);
        await walk(sr, async (step) => {
          if (variant.includes("fast")) await trigger.focus();
          else await step(() => trigger.focus(), `${id} trigger`);
          await step(async () => {
            await page.keyboard.press("Enter");
            await expect(page.getByRole("menuitem", { name: /^Edit/ })).toBeFocused();
          }, `${id} menu opens`);
          const parent = await cursorText();
          await step(() => page.getByRole("menuitem", { name: "Share" }).focus(), `${id} Share focused`);
          const atShare = await cursorText();
          await step(async () => {
            await page.keyboard.press("ArrowRight");
            await expect(page.getByRole("menuitem", { name: "Copy link" })).toBeFocused();
          }, `${id} Share opens`);
          const at = await cursorText();
          await step(() => sr.next({ capture: false }), `${id} next`);
          console.log(`[probe] ${id} menu ${side(parent, /^Edit/)} "${parent}" | share ${side(atShare, /^Share/)} "${atShare}" | sub ${side(at, /^Copy link/)} "${at}" | next "${await cursorText()}" focus ${await active()} menus ${await page.getByRole("menu").count()}`);
        });
      } catch (error) {
        console.log(`[probe] ${id} ERROR ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
      }
      await page.keyboard.press("Escape").catch(() => {});
      await page.keyboard.press("Escape").catch(() => {});
    }
  }
});
