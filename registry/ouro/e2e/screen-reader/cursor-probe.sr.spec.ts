import type { Page } from "@playwright/test";
import { said, startReading, test, type ScreenReader } from "./screen-reader";
import { storyIds } from "./stories";

const where = (page: Page) =>
  page.evaluate(() => {
    const e = document.activeElement as HTMLElement | null;
    return e === null ? "null" : `${e.tagName.toLowerCase()}[${e.getAttribute("role") ?? ""}] "${(e.textContent ?? "").trim().slice(0, 24)}"`;
  });

const roles = (page: Page) =>
  page.evaluate(() => {
    const bar = document.querySelector<HTMLElement>("[data-probe-bar]")!;
    return `${bar.getAttribute("role") ?? "-"}/${[...bar.querySelectorAll("button")].map((e) => e.getAttribute("role") ?? "-").join(",")}`;
  });

async function step(sr: ScreenReader, page: Page, label: string, act: () => Promise<unknown>) {
  try {
    await act();
    await page.waitForTimeout(2500);
    console.log(`[probe] ${label} | item "${await sr.itemText().catch((e: unknown) => `failed: ${String(e).slice(0, 80)}`)}" | focus ${await where(page)} | menus ${await page.getByRole("menu").count()} | roles ${await roles(page)} | said "${(await sr.lastSpokenPhrase()).slice(0, 90)}"`);
  } catch (error) {
    console.log(`[probe] ${label} | threw ${String(error).slice(0, 200)}`);
  }
}

/** Builds the page round the bar: a control on each side, or a bar written by hand in Ouro's place. */
const build = (page: Page, around: boolean, plain: boolean) =>
  page.evaluate(({ around, plain }) => {
    let bar = document.querySelector<HTMLElement>('[role="menubar"]')!;
    if (plain) {
      const own = document.createElement("div");
      own.setAttribute("role", "menubar");
      own.setAttribute("aria-label", "Recipe editor");
      for (const name of ["File", "Edit", "View"]) {
        const item = document.createElement("button");
        item.setAttribute("role", "menuitem");
        item.textContent = name;
        own.append(item);
      }
      bar.after(own);
      bar.style.display = "none";
      bar = own;
    }
    bar.dataset["probeBar"] = "";
    bar.style.pointerEvents = "none";
    if (!around) return;
    const button = (name: string) => Object.assign(document.createElement("button"), { textContent: name });
    bar.before(button("Before the bar"));
    bar.after(button("After the bar"), button("Last"));
  }, { around, plain });

test.use({ storyId: storyIds.menuBar });
const variants: [name: string, around: boolean, plain: boolean, steps: string][] = [
  ["alone, not opened", false, false, "next next back"],
  ["around, not opened", true, false, "next next back back back"],
  ["around, not opened, into the bar", true, false, "in next next"],
  ["plain bar alone", false, true, "next next back"],
  ["plain bar around", true, true, "next next back back back"],
  ["around, Escape", true, false, "open escape next next back back back"],
  ["around, Save, Escape", true, false, "open next escape next next back back back"],
  ["around, Escape, into the bar", true, false, "open escape in next next"],
  ["alone, Escape, back", false, false, "open escape back back next"],
  ["alone, Save, Escape, into the bar", false, false, "open next escape in next next"],
];
for (const [name, around, plain, steps] of variants)
  test(`bar probe: ${name}`, async ({ page, sr }) => {
    test.setTimeout(300_000);
    try {
      await startReading(sr, page);
      await build(page, around, plain);
      const file = page.locator("[data-probe-bar] button").first();
      await said(sr, () => file.focus(), "focus to File");
      await step(sr, page, `${name}: on File`, async () => {});
      for (const [i, what] of steps.split(" ").entries())
        await step(sr, page, `${name}: ${i + 1} ${what}`, async () => {
          const act = sr as unknown as Record<string, (options: object) => Promise<void>>;
          if (what === "open") await page.keyboard.press("Enter");
          else if (what === "escape") await page.keyboard.press("Escape");
          else await act[{ next: "next", back: "previous", in: "interact" }[what]!]!({ capture: true });
        });
    } catch (error) {
      console.log(`[probe] ${name} stopped: ${String(error).slice(0, 300)}`);
    }
  });
