import { expect, test } from "@playwright/test";
import { LATENCY, takeThrottle } from "./latency";
import { ORIGIN, TABS, buildSurface, readSwitch, serveSurface, watchSwitches } from "./tabs-surface";

// How long a tab switch takes to show the new panel whole, on a surface shaped like a CIT one: six tabs, each panel 120
// rows. A switch is timed from its input (a pointer press, or an arrow key) to the frame that draws the panel, and to the
// frame after which it is fully opaque. A fade on the panel (ourostack/ouro-ui#5066) left the second 150 ms after the
// first, so a pointer switch looked that much slower than a key's; the panel is now whole in the frame it is drawn, so the
// two are the same frame. Chromium runs under the CPU throttle; WebKit, where the harness cannot throttle, runs as it is,
// as stage-switch.latency.spec.ts does. The gap is held rather than a time, so a slow runner cannot fail it.

const SWITCHES = { warmUps: 2, samples: 12 };
/** The most the panel may take to be whole after the frame that drew it, in ms: one frame or two, where a fade took 150. */
const WHOLE_WITHIN = 40;

const median = (values: number[]): number => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;

for (const input of ["pointer", "key"] as const) {
  test(`a ${input} tab switch draws the panel whole in the frame it first appears`, async ({ page, browserName }) => {
    await serveSurface(page, await buildSurface());
    await page.goto(ORIGIN);
    await expect(page.getByRole("tab", { name: TABS[0] })).toBeVisible();
    await watchSwitches(page);
    const cdp = browserName === "chromium" ? await takeThrottle(page, LATENCY.throttle, `tabs ${input}`) : undefined;
    const gaps: number[] = [];
    await page.getByRole("tab", { name: TABS[0] }).focus();
    for (let i = 0; i < SWITCHES.warmUps + SWITCHES.samples; i++) {
      if (input === "pointer") await page.getByRole("tab", { name: TABS[(i + 1) % TABS.length]! }).click();
      else await page.keyboard.press("ArrowRight");
      const { first, settled } = await readSwitch(page);
      expect(first, "the panel was drawn").toBeGreaterThan(0);
      expect(settled, "the panel became fully opaque").toBeGreaterThan(0);
      if (i >= SWITCHES.warmUps) gaps.push(settled - first);
      await page.waitForTimeout(300);
    }
    await cdp?.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    console.log(`TABS ${browserName} ${input} gap median=${median(gaps).toFixed(0)}ms max=${Math.max(...gaps).toFixed(0)}ms`);
    expect(median(gaps)).toBeLessThanOrEqual(WHOLE_WITHIN);
  });
}
