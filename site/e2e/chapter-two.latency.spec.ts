import { expect, test, type Page } from "@playwright/test";
import { CATALOGUE, CHAPTER_TWO_CONTROLS, CHART_ROOM, RADIO } from "../src/voyage/chapters/chapter-two-copy";
import { CHAPTER_ONE } from "../src/voyage/chapters/copy";
import { LATENCY, expectPressesWithinBudget, medianCeiling, type Presses } from "./latency";

// Each Chapter II control answers within budget, click to next paint, on a slower CPU, as
// chapter-one.latency.spec.ts holds Chapter I's: latency.ts holds the budget and the measurement. A
// press's set-up (opening a handle's menu before a move, closing what the last press opened) runs
// and settles unthrottled, so only the press is measured. The map, the counter and the Chart follow
// a reorder a frame later (a deferred render), so a move answers before Recharts redraws.

async function open(page: Page): Promise<void> {
  await page.goto("nautilus/");
  await expect(page.locator("html[data-site-ready]")).toBeAttached();
  await page.locator("#chapter-two").scrollIntoViewIfNeeded();
  await expect(page.locator("#chapter-two[data-chapter-ready]")).toBeAttached();
}

const room = (page: Page) => page.locator("[data-composition='chart-room']");
const catalogue = (page: Page) => page.locator("[data-composition='catalogue']");
const radio = (page: Page) => page.locator("[data-composition='radio']");

type Step = (page: Page, index: number) => Promise<unknown>;

/** Each control's press, what readies it (unthrottled) before each press, and what tidies after it. Indexes are latency.ts's, from 0. */
const steps: Record<(typeof CHAPTER_TWO_CONTROLS)[number], { press: Step; before?: Step; after?: Step }> = {
  "chart-room-code": { press: (page) => room(page).getByRole("button", { name: CHAPTER_ONE.code }).click(), after: (page) => page.keyboard.press("Escape") },
  // The move itself: Crespo's menu opens unthrottled, then "Move to top" and "Move to bottom" take turns.
  ports: {
    before: (page) => page.getByRole("button", { name: /^Reorder Crespo Island/ }).click(),
    press: (page, index) => page.getByRole("menu", { name: "Reorder Crespo Island" }).getByRole("menuitem", { name: index % 2 ? "Move to bottom" : "Move to top" }).click(),
  },
  departure: {
    before: (page) => page.getByRole("textbox", { name: CHART_ROOM.departure }).focus(),
    press: (page, index) => page.keyboard.press(index % 2 ? "Backspace" : "7"),
  },
  // The plot takes focus unthrottled; each press walks the tooltip to the next leg or back.
  legs: {
    before: (page) => room(page).getByRole("application", { name: CHART_ROOM.legs }).focus(),
    press: (page, index) => page.keyboard.press(index % 2 ? "ArrowLeft" : "ArrowRight"),
  },
  "catalogue-code": { press: (page) => catalogue(page).getByRole("button", { name: CHAPTER_ONE.code }).click(), after: (page) => page.keyboard.press("Escape") },
  sort: { press: (page, index) => catalogue(page).getByRole("radio", { name: index % 2 ? "Name" : "Depth" }).click() },
  filter: { press: (page) => catalogue(page).getByRole("combobox", { name: CATALOGUE.filter }).click(), after: (page) => page.keyboard.press("Escape") },
  // Focus reaching a name: its note opens after the hover card's delay, so the press is the move of focus.
  notes: {
    before: (page) => catalogue(page).getByRole("radio", { name: "Name" }).focus(),
    press: (page) => page.keyboard.press("Tab"),
    after: (page) => page.keyboard.press("Escape"),
  },
  classify: { press: (page) => page.getByRole("combobox", { name: CATALOGUE.classify }).click(), after: (page) => page.keyboard.press("Escape") },
  museum: { press: (page) => catalogue(page).getByRole("button", { name: CATALOGUE.museum }).click(), after: (page) => page.keyboard.press("Escape") },
  "radio-code": { press: (page) => radio(page).getByRole("button", { name: CHAPTER_ONE.code }).click(), after: (page) => page.keyboard.press("Escape") },
  // Calling the captain, then the whole crew, in turn: the chat swaps to that conversation.
  // The crew's group chat names the captain too, so his own row is the one without the crew's title.
  channels: {
    press: (page, index) =>
      (index % 2 ? radio(page).getByRole("button", { name: new RegExp(RADIO.crew) }) : radio(page).getByRole("button", { name: new RegExp(RADIO.captain) }).filter({ hasNotText: RADIO.crew })).click(),
  },
  // The crew's member list, open and closed.
  members: { press: (page) => radio(page).getByRole("button", { name: "4 members" }).click(), after: (page) => page.keyboard.press("Escape") },
  compose: {
    before: (page) => radio(page).getByRole("textbox", { name: RADIO.compose }).focus(),
    press: (page, index) => page.keyboard.press(index % 2 ? "Backspace" : "a"),
  },
  // Your own reaction on the crew's newest line, on and off.
  react: { press: (page) => radio(page).locator("[data-chapter-control='react'] [data-ouro-part]").last().click() },
};

/**
 * Each control's baseline: the highest median, in ms, of CI runs of this spec (every run prints its
 * samples). Re-measure and update a control's line when a change makes it faster or knowingly slower.
 */
const BASELINE_MEDIAN: Record<(typeof CHAPTER_TWO_CONTROLS)[number], number> = {
  "chart-room-code": 64,
  ports: 72,
  departure: 32,
  legs: 32,
  "catalogue-code": 64,
  sort: 48,
  filter: 24,
  notes: 24,
  classify: 64,
  museum: 72,
  "radio-code": 64,
  channels: 64,
  members: 64,
  compose: 32,
  react: 48,
};

/**
 * What a press brings up after its own first paint, and its baseline. A Select paints its button pressed, then opens its
 * list a task later (#7100), and Event Timing ends at the first of those, so the list is timed on its own: from the press
 * to the end of the first frame that lays it out. This is a newer timer than the press's and reads higher: on main before
 * #7100 it read 70 to 92 ms on `trade` and 57 to 74 on `filter`. The baseline is chosen for a 100 ms ceiling on the median,
 * almost the p95's own, so it catches a much slower list, not a slightly slower one.
 */
const SHOWS: Partial<Record<(typeof CHAPTER_TWO_CONTROLS)[number], Presses["shows"]>> = {
  filter: { selector: '[data-ouro="select-popup"]', baseline: 50 },
};

function presses(page: Page, id: (typeof CHAPTER_TWO_CONTROLS)[number]): Presses {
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

test.describe("Chapter II interaction latency", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "CPU throttling is a Chromium DevTools feature");

  for (const id of CHAPTER_TWO_CONTROLS) {
    test(`${id} answers within ${LATENCY.p95} ms (p95 of ${LATENCY.samples} or ${LATENCY.samples + LATENCY.more}, median within ${medianCeiling(BASELINE_MEDIAN[id])} ms) on a ${LATENCY.throttle}× slower CPU`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await open(page);
      await expectPressesWithinBudget(page, id, presses(page, id), BASELINE_MEDIAN[id]);
    });
  }
});
