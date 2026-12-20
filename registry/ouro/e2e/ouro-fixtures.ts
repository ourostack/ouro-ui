import { expect, test as base, type Page } from "@playwright/test";

// Ouro UI's specs (e2e/ouro) take test and expect from this file. It is yours: export your
// own fixtures here to run them with your setup. No Ouro UI item ships or overwrites it.
// This one fails a test on any uncaught page error and attaches each page's performance timeline
// (long tasks and animation frames, slow input events, layout shifts) to a failed test, beside
// its trace and screenshot.
export const test = base.extend<{ timeline: void }>({
  timeline: [
    async ({ context }, use, testInfo) => {
      const pageErrors: string[] = [];
      const watch = (page: Page) => {
        page.on("pageerror", (error) => {
          pageErrors.push(error.message || String(error));
        });
      };
      context.on("page", watch);
      for (const page of context.pages()) watch(page);
      await context.addInitScript(() => {
        const entries: Record<string, unknown>[] = [];
        (window as unknown as { __ouroTimeline: unknown }).__ouroTimeline = entries;
        for (const type of ["longtask", "long-animation-frame", "event", "layout-shift", "paint"]) {
          try {
            new PerformanceObserver((list) => {
              for (const entry of list.getEntries()) entries.push({ ...(entry.toJSON() as object), type });
            }).observe({ type, buffered: true, ...(type === "event" ? { durationThreshold: 16 } : {}) });
          } catch {
            // This browser does not report that kind of entry.
          }
        }
      });
      await use();
      const failed = testInfo.status !== testInfo.expectedStatus || pageErrors.length > 0;
      if (!failed) return;
      for (const [index, page] of context.pages().entries()) {
        const entries = await page.evaluate(() => (window as unknown as { __ouroTimeline?: unknown }).__ouroTimeline ?? []).catch(() => []);
        await testInfo.attach(`performance-timeline-${index}.json`, { body: JSON.stringify(entries, null, 1), contentType: "application/json" });
      }
      if (pageErrors.length > 0) throw new Error(`Uncaught page error(s):\n${pageErrors.join("\n")}`);
    },
    { auto: true },
  ],
});
export { expect };
