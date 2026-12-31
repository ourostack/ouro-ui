import { expect, test, type Page } from "@playwright/test";
import { STAGE_CONTROLS, STAGE_COPY, TANKS } from "../src/voyage/stage/copy";
import { LATENCY, expectPressesWithinBudget, medianCeiling, mousePress, type Presses } from "./latency";

// Each stage control answers within budget, click to next paint, on a slower CPU: latency.ts holds
// the budget (of 20 presses after two warm-ups at 4× throttle, the p95 within 100 ms and the median
// within its ceiling from the baselines below) and the measurement. Run
// alone, one worker, by `pnpm test:latency` (playwright.latency.config.ts) and CI's latency job:
// beside other workers the runner's CPU is shared and the numbers measure the neighbours.

async function open(page: Page): Promise<void> {
  await page.goto("./");
  await expect(page.locator("html[data-site-ready]")).toBeAttached();
  // The page opens in Ouro's meadow under the family bar and the header, the porthole below them; the stage judges the
  // screen only once it is on it, so bring it up.
  await page.evaluate(() => document.querySelector("[data-stage]")!.scrollIntoView({ block: "center", behavior: "instant" }));
  // Measured with the fish swimming: the stage has judged the screen fast enough for them.
  // real clock: the stage judges the screen on its real frames, a beat and then a second of them.
  await expect(page.locator("[data-stage]")).toHaveAttribute("data-paced", "");
  await expect(page.locator(".stage-scene")).toHaveAttribute("data-speed", "half");
}

const tank = (page: Page, name: string) => page.getByRole("switch", { name, exact: true });
const diveButton = (page: Page) => page.getByRole("button", { name: STAGE_COPY.dive, exact: true });

async function fillTanks(page: Page): Promise<void> {
  for (const { name } of TANKS) await tank(page, name).click();
}

/**
 * Each control's baseline: the highest median, in ms, of six CI runs of this spec (#134, 2026-10-20, and lowered with mousePress on 2026-12-31;
 * every run prints its samples). Re-measure and update a control's line when a change makes it
 * faster or knowingly slower.
 */
const BASELINE_MEDIAN: Record<(typeof STAGE_CONTROLS)[number], number> = {
  xray: 48,
  depth: 72,
  speed: 48,
  "tank-fore": 56,
  "tank-middle": 56,
  "tank-aft": 56,
  dive: 56,
  lights: 56,
  log: 48,
  bell: 40,
};

test.describe("interaction latency", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "CPU throttling is a Chromium DevTools feature");

  /** Each control's presses, repeatable as many times in a row as the budget measures. */
  const controls: Record<(typeof STAGE_CONTROLS)[number], (page: Page) => Presses> = {
    // X-ray's press turns it on; switching it off again is set-up.
    xray: (page) => ({
      press: () => mousePress(page.locator("[data-stage-control='xray']").getByRole("button", { name: STAGE_COPY.xray })),
      setUp: async (index) => {
        if (index > 0) await page.getByRole("switch", { name: "X-ray" }).click();
      },
    }),
    depth: (page) => ({
      press: async (index) => {
        await page.getByRole("slider", { name: STAGE_COPY.depth }).focus();
        await page.keyboard.press(index % 2 ? "ArrowLeft" : "ArrowRight");
      },
    }),
    "tank-fore": (page) => ({ press: () => mousePress(tank(page, TANKS[0].name)) }),
    "tank-middle": (page) => ({ press: () => mousePress(tank(page, TANKS[1].name)) }),
    "tank-aft": (page) => ({ press: () => mousePress(tank(page, TANKS[2].name)) }),
    // Dive, then Surface (which empties the tanks), so each Dive needs the tanks filled first.
    dive: (page) => ({
      press: (index) => mousePress(index % 2 === 0 ? diveButton(page) : page.getByRole("button", { name: STAGE_COPY.surface, exact: true })),
      setUp: async (index) => {
        if (index % 2 === 0) await fillTanks(page);
      },
    }),
    speed: (page) => ({ press: (index) => mousePress(page.getByRole("radio", { name: index % 2 ? "Half" : "Full" })) }),
    lights: (page) => ({ press: () => mousePress(page.getByRole("switch", { name: STAGE_COPY.lights })) }),
    // The fold holds lines once something has happened.
    log: (page) => ({
      prepare: () => page.getByRole("radio", { name: "Full" }).click(),
      press: () => mousePress(page.getByRole("button", { name: /^Ship's log \(/ })),
    }),
    bell: (page) => ({ press: () => mousePress(page.getByRole("button", { name: STAGE_COPY.bell })) }),
  };

  for (const id of STAGE_CONTROLS) {
    test(`${id} answers within ${LATENCY.p95} ms (p95 of ${LATENCY.samples} or ${LATENCY.samples + LATENCY.more}, median within ${medianCeiling(BASELINE_MEDIAN[id])} ms) on a ${LATENCY.throttle}× slower CPU`, async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await open(page);
      await expectPressesWithinBudget(page, id, controls[id](page), BASELINE_MEDIAN[id]);
    });
  }
});
