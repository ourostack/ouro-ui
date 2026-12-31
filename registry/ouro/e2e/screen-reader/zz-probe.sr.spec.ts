import { expect, type Page } from "@playwright/test";
import { cursorText, startReading, test, walk } from "./screen-reader";
import { storyIds } from "./stories";

test.use({ storyId: storyIds.menu });
test.setTimeout(100 * 60_000);

/** Candidate changes, in place before the menu opens, so a dropped attribute never reaches the page. */
async function apply(page: Page, variant: string): Promise<void> {
  await page.evaluate((v) => {
    const drop = new Set<string>();
    if (v === "noexpanded" || v === "bare") drop.add("aria-expanded");
    if (v === "nocontrols" || v === "bare") drop.add("aria-controls");
    if (v === "noowns" || v === "bare") drop.add("aria-owns");
    const set = Element.prototype.setAttribute;
    Element.prototype.setAttribute = function (name, value) {
      if (!drop.has(name)) set.call(this, name, value);
    };
    const css: string[] = [];
    if (v === "noguards" || v === "bare") css.push("[data-base-ui-focus-guard]{display:none!important}");
    if (v === "noanim") css.push("*,*::before,*::after{transition:none!important;animation:none!important}");
    const sheet = document.createElement("style");
    sheet.textContent = css.join("");
    document.head.append(sheet);
    const real = HTMLElement.prototype.focus;
    const seen = new WeakSet<Element>();
    HTMLElement.prototype.focus = function (o) {
      const menu = this.closest<HTMLElement>('[data-ouro="menu"]');
      if (!menu || seen.has(menu)) return real.call(this, o);
      seen.add(menu);
      if (v === "late150") {
        setTimeout(() => real.call(this, o), 150);
        return;
      }
      if (v === "viamenu") {
        real.call(menu, o);
        setTimeout(() => real.call(this, o), 150);
        return;
      }
      real.call(this, o);
      const again = () => {
        real.call(menu, o);
        real.call(this, o);
      };
      if (v === "again2f") requestAnimationFrame(() => requestAnimationFrame(again));
      if (v === "again600") setTimeout(again, 600);
    };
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
          await step(() => trigger.focus(), `${id} trigger`);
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
