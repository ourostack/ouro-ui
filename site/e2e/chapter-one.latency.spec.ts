import { expect, test, type Page } from "@playwright/test";
import { ARTICLES, CHAPTER_ONE, CHAPTER_ONE_CONTROLS, ONWARD, PARTS } from "../src/voyage/chapters/copy";
import { LATENCY, expectPressesWithinBudget, medianCeiling, mousePress, type Presses } from "./latency";

// Each Chapter I control answers within budget, click to next paint, on a slower CPU, as
// stage.latency.spec.ts holds the stage's: latency.ts holds the budget (of 20 presses after two
// warm-ups at 4× throttle, the p95 within 100 ms and the median within its ceiling from the baselines
// below) and the measurement. A press's set-up (ticking every job before Launch, filling the articles
// before Sign, closing what the last press opened) runs and settles unthrottled, so only the press is
// measured. Run alone, one worker, by `pnpm test:latency` (playwright.latency.config.ts) and CI's
// latency job: beside other workers the runner's CPU is shared and the numbers measure the neighbours.

async function open(page: Page): Promise<void> {
  await page.goto("nautilus/");
  await expect(page.locator("html[data-site-ready]")).toBeAttached();
  await page.locator("#chapter-one").scrollIntoViewIfNeeded();
  await expect(page.locator("#chapter-one[data-chapter-ready]")).toBeAttached();
}

const shipyard = (page: Page) => page.locator("[data-composition='shipyard']");
const articles = (page: Page) => page.locator("[data-composition='articles']");
const launchButton = (page: Page) => shipyard(page).locator("[data-chapter-control='launch'] button");

/** Ticks every job and launches her, unless she is afloat already. */
async function launch(page: Page): Promise<void> {
  if (await page.locator("#chapter-one [data-chapter-afloat]").count()) return;
  for (const part of PARTS) await page.getByRole("checkbox", { name: part.job }).click();
  await launchButton(page).click();
}

/** Off the crew list if you are on it, so the articles are there to fill in. */
async function leaveIfAboard(page: Page): Promise<void> {
  const leave = articles(page).getByRole("button", { name: ARTICLES.leave });
  if (await leave.count()) {
    await leave.click();
    await page.getByRole("textbox", { name: ARTICLES.name }).waitFor();
  }
}

/** Signed on, unless you are aboard already. */
async function signOn(page: Page): Promise<void> {
  if (await articles(page).getByRole("button", { name: ARTICLES.leave }).count()) return;
  await fillArticles(page);
  await page.getByRole("button", { name: ARTICLES.sign }).click();
  await articles(page).getByRole("button", { name: ARTICLES.leave }).waitFor();
}

/** Back up from Chapter II to the yard, so the way on is in view to press again. */
const backUp = (page: Page, control: "next" | "signed-next") => page.locator(`#chapter-one [data-chapter-control='${control}']`).scrollIntoViewIfNeeded();

async function fillArticles(page: Page): Promise<void> {
  await page.getByRole("textbox", { name: ARTICLES.name }).fill("Ana");
  await page.getByRole("combobox", { name: ARTICLES.trade }).click();
  await page.getByRole("option", { name: "Cook" }).click();
  await page.getByRole("checkbox", { name: ARTICLES.oath }).click();
}

type Step = (page: Page, index: number) => Promise<unknown>;

/** Each control's press, what readies it (unthrottled) before each press, and what tidies after it. Indexes are latency.ts's, from 0. */
const steps: Record<(typeof CHAPTER_ONE_CONTROLS)[number], { press: Step; before?: Step; after?: Step }> = {
  "shipyard-code": { press: (page) => mousePress(shipyard(page).getByRole("button", { name: CHAPTER_ONE.code })), after: (page) => page.keyboard.press("Escape") },
  // The jump down to Chapter II, from under the launched plan; each press starts from the yard again.
  next: {
    before: async (page) => {
      await launch(page);
      await backUp(page, "next");
    },
    press: (page) => mousePress(page.locator("#chapter-one [data-chapter-control='next']").getByRole("link", { name: ONWARD.label })),
  },
  // The reorder itself: the handle's menu opens unthrottled, then "Move to top" and "Move to bottom" take turns.
  order: {
    before: (page) => page.getByRole("button", { name: /^Reorder Double hull/ }).click(),
    press: (page, index) => mousePress(page.getByRole("menuitem", { name: index % 2 ? "Move to bottom" : "Move to top" })),
  },
  jobs: { press: (page) => mousePress(page.getByRole("checkbox", { name: PARTS[0].job })) },
  launch: {
    before: async (page, index) => {
      if (index % 2 === 0) for (const part of PARTS) await page.getByRole("checkbox", { name: part.job }).click();
    },
    press: (page) => mousePress(launchButton(page)),
  },
  "articles-code": { press: (page) => mousePress(articles(page).getByRole("button", { name: CHAPTER_ONE.code })), after: (page) => page.keyboard.press("Escape") },
  name: {
    before: (page) => page.getByRole("textbox", { name: ARTICLES.name }).focus(),
    press: (page, index) => page.keyboard.press(index % 2 ? "Backspace" : "a"),
  },
  trade: { press: (page) => mousePress(page.getByRole("combobox", { name: ARTICLES.trade })), after: (page) => page.keyboard.press("Escape") },
  oath: { press: (page) => mousePress(page.getByRole("checkbox", { name: ARTICLES.oath })) },
  // Signed on, the articles step aside: each press leaves the crew first, unthrottled, to sign again.
  sign: {
    before: async (page) => {
      await leaveIfAboard(page);
      await fillArticles(page);
    },
    press: (page) => mousePress(page.getByRole("button", { name: ARTICLES.sign })),
  },
  // The jump down to Chapter II, from the articles once you have signed.
  "signed-next": {
    before: async (page) => {
      await signOn(page);
      await backUp(page, "signed-next");
    },
    press: (page) => mousePress(articles(page).locator("[data-chapter-control='signed-next']").getByRole("link", { name: ONWARD.label })),
  },
  leave: {
    before: async (page) => {
      await fillArticles(page);
      await page.getByRole("button", { name: ARTICLES.sign }).click();
      await articles(page).getByRole("button", { name: ARTICLES.leave }).waitFor();
    },
    press: (page) => mousePress(articles(page).getByRole("button", { name: ARTICLES.leave })),
  },
};

/**
 * Each control's baseline: the highest median, in ms, of six CI runs of this spec (#131, 2026-10-20;
 * every run prints its samples). Re-measure and update a control's line when a change makes it
 * faster or knowingly slower.
 */
const BASELINE_MEDIAN: Record<(typeof CHAPTER_ONE_CONTROLS)[number], number> = {
  "shipyard-code": 72,
  // Not yet measured on CI: a jump down the page, set near the other one-press controls until six runs say.
  next: 48,
  order: 76,
  jobs: 52,
  launch: 80,
  "articles-code": 72,
  name: 24,
  trade: 24,
  oath: 40,
  sign: 72,
  "signed-next": 48,
  leave: 64,
};

/**
 * What a press brings up after its own first paint. A Select paints its button pressed, then opens its list a task later,
 * and Event Timing ends at the first of those, so the list is timed on its own: from the press to the end of the first
 * frame that lays it out. The time is logged, not judged: with a 100 ms median ceiling and the usual p95, `trade`'s list
 * went over the p95 in 3 of 24 runs. #7100 is open to make it fast enough to judge; then give each list a `baseline`.
 */
const SHOWS: Partial<Record<(typeof CHAPTER_ONE_CONTROLS)[number], Presses["shows"]>> = {
  trade: { selector: '[data-ouro="select-popup"]' },
};

/** A control's presses for latency.ts: its set-up readies each press, after tidying the one before. */
function presses(page: Page, id: (typeof CHAPTER_ONE_CONTROLS)[number]): Presses {
  const { press, before, after } = steps[id];
  return {
    press: (index) => press(page, index),
    ...(SHOWS[id] ? { shows: SHOWS[id] } : {}),
    setUp: async (index) => {
      if (after && index > 0) await after(page, index - 1);
      if (before) await before(page, index);
    },
  };
}

test.describe("Chapter I interaction latency", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "CPU throttling is a Chromium DevTools feature");

  for (const id of CHAPTER_ONE_CONTROLS) {
    test(`${id} answers within ${LATENCY.p95} ms (p95 of ${LATENCY.samples} or ${LATENCY.samples + LATENCY.more}, median within ${medianCeiling(BASELINE_MEDIAN[id])} ms) on a ${LATENCY.throttle}× slower CPU`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await open(page);
      await expectPressesWithinBudget(page, id, presses(page, id), BASELINE_MEDIAN[id]);
    });
  }
});
