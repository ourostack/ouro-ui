import { expect, type Page } from "@playwright/test";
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

/** Changes one suspect in how the focus goes back to File. */
const change = (page: Page, suspect: string) =>
  page.evaluate((suspect) => {
    const bar = document.querySelector<HTMLElement>('[role="menubar"]')!;
    bar.dataset["probeBar"] = "";
    bar.style.pointerEvents = "none";
    const items = [...bar.querySelectorAll<HTMLElement>("button")];
    const file = items[0]!;
    const barOff = () => bar.setAttribute("role", "group");
    const itemsOff = () => items.forEach((e) => e.removeAttribute("role"));
    const on = () => { bar.setAttribute("role", "menubar"); items.forEach((e) => e.setAttribute("role", "menuitem")); };
    if (suspect === "bar role off" || suspect === "both roles off") barOff();
    if (suspect === "item roles off" || suspect === "both roles off") itemsOff();
    if (suspect.startsWith("handoff"))
      document.addEventListener("keydown", (event) => {
        if (event.key !== "Escape") return;
        if (suspect !== "handoff: items") barOff();
        if (suspect !== "handoff: bar") itemsOff();
        setTimeout(on, suspect === "handoff: both, short" ? 300 : 1500);
      }, true);
    if (suspect === "hop" || suspect === "refocus") {
      const other = document.createElement("button");
      other.textContent = "Elsewhere";
      document.body.append(other);
      document.addEventListener("keydown", (event) => {
        if (event.key !== "Escape") return;
        setTimeout(() => {
          if (suspect === "hop") other.focus();
          else file.blur();
          setTimeout(() => file.focus(), 1000);
        }, 700);
      }, true);
    }
  }, suspect);

test.use({ storyId: storyIds.menuBar });
for (const suspect of ["nothing", "bar role off", "item roles off", "both roles off", "handoff: both", "handoff: both, short", "handoff: bar", "handoff: items", "hop", "refocus"])
  test(`escape probe: ${suspect}`, async ({ page, sr }) => {
    test.setTimeout(300_000);
    try {
      await startReading(sr, page);
      await change(page, suspect);
      const file = page.locator("[data-probe-bar] button").first();
      await said(sr, () => file.focus(), "focus to File");
      console.log(`[probe] ${suspect}: on File | item "${await sr.itemText()}"`);
      await said(sr, async () => {
        await page.keyboard.press("Enter");
        await expect(page.getByRole("menuitem", { name: /^New recipe/ })).toBeFocused();
      }, "it opens");
      await step(sr, page, `${suspect}: opened`, async () => {});
      await step(sr, page, `${suspect}: Escape`, () => page.keyboard.press("Escape"));
      await step(sr, page, `${suspect}: cursor on 1`, () => sr.next({ capture: true } as never));
      await step(sr, page, `${suspect}: cursor on 2`, () => sr.next({ capture: true } as never));
      await step(sr, page, `${suspect}: right arrow`, () => page.keyboard.press("ArrowRight"));
      await step(sr, page, `${suspect}: cursor on 3`, () => sr.next({ capture: true } as never));
    } catch (error) {
      console.log(`[probe] ${suspect} stopped: ${String(error).slice(0, 300)}`);
    }
  });
