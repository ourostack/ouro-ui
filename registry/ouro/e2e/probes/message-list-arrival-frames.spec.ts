import type { Page } from "@playwright/test";
import { expect, test } from "../ouro-fixtures";
import { openStory } from "../ouro/story";

// The MessageList arrival probe (ourostack/ouro-ui#4792): repository-only, run by message-list-arrival-frames.yml by hand,
// never by CI's e2e shards (playwright.config.ts ignores probes/). While a message arrives every 400 ms, a person types
// into a textarea beside the list; the probe reports how long each typed key takes to paint (the event timing duration)
// and each frame's gap. Variants, none of which change the shipped source:
// - "shipped": the grow-in as it ships (a scale and opacity keyframe on the bubble).
// - "promoted": the same keyframe, with the bubble on its own compositing layer (`will-change: transform, opacity`).
// - "none": the keyframe turned off by a page style.
// It is a measurement only: it takes no side on which, if any, is the fix.

type Variant = "shipped" | "promoted" | "none";
const VARIANTS: Variant[] = ["shipped", "promoted", "none"];

const STYLE: Record<Variant, string> = {
  shipped: "",
  promoted: '[data-ouro="message"] [class*="ouro-message-"] { will-change: transform, opacity; }',
  none: '[data-ouro="message"] * { animation: none !important; }',
};

const percentile = (values: number[], p: number) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length === 0 ? 0 : sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]!;
};

async function measure(page: Page, variant: Variant) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await openStory(page, "chat-messagelist--live");
  if (STYLE[variant]) await page.addStyleTag({ content: STYLE[variant] });
  await page.evaluate(() => {
    const input = document.createElement("textarea");
    input.setAttribute("data-test-harness", "");
    input.id = "probe-input";
    input.style.cssText = "position:fixed;right:8px;top:8px;width:200px;z-index:9";
    document.body.append(input);
    input.focus();
    const w = window as unknown as { __gaps: number[]; __keys: number[]; __stop: boolean };
    Object.assign(w, { __gaps: [], __keys: [], __stop: false });
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) if (entry.name === "keydown") w.__keys.push(entry.duration);
    }).observe({ type: "event", durationThreshold: 16, buffered: false } as PerformanceObserverInit);
    let last = performance.now();
    const tick = (now: number) => {
      if (w.__stop) return;
      w.__gaps.push(now - last);
      last = now;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  const send = page.getByRole("button", { name: "Send next question" });
  for (let round = 0; round < 12; round++) {
    await send.click();
    await page.focus("#probe-input");
    for (let key = 0; key < 8; key++) {
      await page.keyboard.type("a");
      await new Promise((resolve) => setTimeout(resolve, 50)); // real clock: a person's typing pace
    }
  }
  return page.evaluate(() => {
    const w = window as unknown as { __gaps: number[]; __keys: number[]; __stop: boolean };
    w.__stop = true;
    return { gaps: w.__gaps.slice(1), keys: w.__keys };
  });
}

test("reports key-to-paint and frame gaps per grow-in variant while messages arrive and keys are typed", async ({ page, context }) => {
  test.setTimeout(20 * 60_000);
  const runs = Number(process.env["OURO_PROBE_RUNS"] ?? 5);
  const summary: Record<string, { gapP95: number[]; keyP95: number[]; keysOver33: number[] }> = {};
  for (const variant of VARIANTS) {
    summary[variant] = { gapP95: [], keyP95: [], keysOver33: [] };
    for (let run = 0; run < runs; run++) {
      const own = run === 0 && variant === VARIANTS[0] ? page : await context.newPage();
      const { gaps, keys } = await measure(own, variant);
      if (own !== page) await own.close();
      const entry = summary[variant]!;
      entry.gapP95.push(Math.round(percentile(gaps, 0.95)));
      entry.keyP95.push(Math.round(percentile(keys, 0.95)));
      entry.keysOver33.push(keys.filter((duration) => duration > 33).length);
      console.log(`MessageList arrival: variant=${variant} run=${run} frames=${gaps.length} keys=${keys.length} gapP95=${entry.gapP95[run]} keyP95=${entry.keyP95[run]} keysOver33=${entry.keysOver33[run]}`);
    }
  }
  console.log(`MessageList arrival summary: ${JSON.stringify(summary)}`);
  for (const variant of VARIANTS) expect(summary[variant]!.gapP95.length, `${variant} measured no runs`).toBe(runs);
});
