import type { Page } from "@playwright/test";
import { inOneSentence } from "./phrases";
import { pressTab } from "../ouro/story";
import { heard, startReading, test } from "./screen-reader";
import { storyIds } from "./stories";

test.use({ storyId: storyIds.menuBar });

const insert = (page: Page, tag: "button" | "a") =>
  page.getByRole("menubar").or(page.locator("[data-probe-bar]")).first().evaluate((bar, name) => {
    const before = document.createElement(name);
    before.textContent = "Before the bar";
    before.id = "before";
    if (name === "a") before.setAttribute("href", "#before");
    bar.before(before);
  }, tag);

/** Swaps the React bar for its own markup with no React behind it; `roles: false` leaves plain buttons in a div. */
const makeStatic = (page: Page, roles: boolean) =>
  page.getByRole("menubar").evaluate((bar, keep) => {
    const copy = bar.cloneNode(true) as HTMLElement;
    copy.dataset["probeBar"] = "";
    if (!keep) for (const element of [copy, ...copy.querySelectorAll("*")]) for (const name of ["role", "aria-haspopup", "aria-expanded", "aria-orientation", "aria-label"]) element.removeAttribute(name);
    bar.replaceWith(copy);
  }, roles);

const arms: Record<string, { before?: (page: Page) => Promise<unknown>; tag?: "button" | "a"; early?: boolean; hearBefore?: boolean }> = {
  now: {},
  link: { tag: "a" },
  early: { early: true },
  hearBefore: { hearBefore: true },
  static: { before: (page) => makeStatic(page, true) },
  noRoles: { before: (page) => makeStatic(page, false) },
};

for (const rep of [1, 2, 3])
  for (const [arm, { before, tag = "button", early = false, hearBefore = false }] of Object.entries(arms))
    test(`probe ${arm} ${rep}`, async ({ page, sr }) => {
      await before?.(page);
      if (early) await insert(page, tag);
      await startReading(sr, page);
      if (!early) await insert(page, tag);
      for (const turn of [1, 2, 3, 4]) {
        const focus = () => page.locator("#before").focus();
        const step = async (what: string, action: () => Promise<unknown>, word: RegExp) => {
          try {
            const phrase = await heard(sr, action, (said) => inOneSentence(said, word), what, 5_000);
            console.log(`[probe] arm=${arm} rep=${rep} turn=${turn} ${what} HEARD "${phrase}"`);
          } catch (error) {
            console.log(`[probe] arm=${arm} rep=${rep} turn=${turn} ${what} MISSED ${(error as Error).message}`);
          }
        };
        if (hearBefore) await step("before", focus, /\bbefore the bar\b/i);
        else await focus();
        await step("file", () => pressTab(page), /\bfile\b/i);
      }
    });
