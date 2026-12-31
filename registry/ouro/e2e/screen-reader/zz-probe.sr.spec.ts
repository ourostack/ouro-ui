import { expect, type Page } from "@playwright/test";
import { cursorText, startReading, test, walk } from "./screen-reader";
import { storyIds } from "./stories";

test.use({ storyId: storyIds.menu });
test.setTimeout(100 * 60_000);

/** Candidate changes, put into the live page. */
async function apply(page: Page, variant: string): Promise<void> {
  await page.evaluate((v) => {
    const w = window as unknown as { __undo?: () => void };
    w.__undo?.();
    const undo: (() => void)[] = [];
    w.__undo = () => undo.forEach((f) => f());
    const inSub = (e: Element) => e.closest('[data-ouro="menu"]') !== document.querySelector('[data-ouro="menu"]');
    if (v === "noowns" || v === "noexpanded") {
      const strip = () => {
        if (v === "noowns") for (const n of document.querySelectorAll("[role=menu] [aria-owns]")) { n.removeAttribute("aria-owns"); n.removeAttribute("role"); }
        else for (const n of document.querySelectorAll("[role=menuitem][aria-expanded]")) n.removeAttribute("aria-expanded");
      };
      const o = new MutationObserver(strip);
      o.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-owns", "aria-expanded"] });
      undo.push(() => o.disconnect());
    }
    if (v === "noanim") {
      const s = document.createElement("style");
      s.textContent = "*,*::before,*::after{transition:none!important;animation:none!important}";
      document.head.append(s);
      undo.push(() => s.remove());
    }
    if (v.startsWith("late")) {
      const ms = Number(v.slice(4));
      const real = HTMLElement.prototype.focus;
      const seen = new WeakSet<Element>();
      HTMLElement.prototype.focus = function (o) {
        const menu = this.closest('[data-ouro="menu"]');
        if (menu && inSub(this) && !seen.has(menu)) { seen.add(menu); setTimeout(() => real.call(this, o), ms); return; }
        real.call(this, o);
      };
      undo.push(() => { HTMLElement.prototype.focus = real; });
    }
  }, variant);
}

async function after(page: Page, variant: string): Promise<void> {
  if (!/^(refocus|viamenu)/.test(variant)) return;
  await page.evaluate(async (v) => {
    const item = document.activeElement as HTMLElement;
    const menu = item.closest<HTMLElement>('[data-ouro="menu"]')!;
    await new Promise((r) => setTimeout(r, Number(v.replace(/\D/g, ""))));
    if (v.startsWith("refocus")) { item.blur(); item.focus(); return; }
    menu.focus();
    await new Promise((r) => setTimeout(r, 100));
    item.focus();
  }, variant);
}

const variants = (process.env["VARIANTS"] ?? "base").split(" ");
test("probe", async ({ page, sr }) => {
  await startReading(sr, page);
  const trigger = page.getByRole("button", { name: "Actions" });
  const active = () => page.evaluate(() => { const a = document.activeElement as HTMLElement; return `${a.getAttribute("role") ?? a.tagName}:${(a.textContent ?? "").slice(0, 12)}`; });
  for (let round = 1; round <= Number(process.env["ROUNDS"]); round++) {
    for (const variant of variants) {
      const id = `${variant}#${round}`;
      try {
        await page.reload();
        await expect(trigger).toBeVisible();
        await apply(page, variant);
        await trigger.focus();
        await walk(sr, async (step) => {
          await step(async () => { await page.keyboard.press("Enter"); await expect(page.getByRole("menuitem", { name: /^Edit/ })).toBeFocused(); }, `${id} menu opens`);
          const share = page.getByRole("menuitem", { name: "Share" });
          await step(() => share.focus(), `${id} Share focused`);
          await step(async () => {
            await page.keyboard.press("ArrowRight");
            await expect(page.getByRole("menuitem", { name: "Copy link" })).toBeFocused();
            await after(page, variant);
          }, `${id} Share opens`);
          const at = await cursorText();
          const seen: string[] = [];
          for (let move = 1; move <= 4; move++) {
            await step(() => sr.next({ capture: false }), `${id} next ${move}`);
            seen.push(`${await cursorText()} / focus ${await active()} / menus ${await page.getByRole("menu").count()}`);
          }
          console.log(`[probe] ${id} opened: cursor "${at}" ${/^Copy link/.test(at) ? "IN" : "OUT"}; ${seen.map((s) => `[${s}]`).join(" ")}`);
        });
      } catch (error) {
        console.log(`[probe] ${id} ERROR ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`);
      }
      await page.keyboard.press("Escape").catch(() => {});
    }
  }
});
