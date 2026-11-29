import { test, type Page } from "@playwright/test";
import { LATENCY } from "./latency";

// Probe for #4148, never merged: what in the shown sheet costs the press frame its forced style and layout. Each
// variant hides one subtree with CSS, then presses Menu 12 times on a throttled phone and prints each press's
// duration and the long animation frame's forced style and layout time.
const PHONE = { width: 390, height: 844 };
const VARIANTS: Record<string, string> = {
  baseline: "",
  nav: "[role='dialog'] nav{display:none!important}",
  search: "[role='dialog'] input,[role='dialog'] [role='search'],[role='dialog'] [role='combobox']{display:none!important}",
  backdrop: "[data-ouro-part='backdrop'],[data-ouro='sheet'] ~ *{display:none!important}",
  blur: "*{backdrop-filter:none!important;-webkit-backdrop-filter:none!important}",
  shadow: "*{box-shadow:none!important}",
  hiddenpane: "[data-site-pane][inert]{content-visibility:hidden!important}",
  docsauto: "[data-site-menu-group]:not(:first-child){content-visibility:auto!important;contain-intrinsic-size:auto 600px!important}",
  bothfix: "[data-site-pane][inert]{content-visibility:hidden!important}[data-site-menu-group]:not(:first-child){content-visibility:auto!important;contain-intrinsic-size:auto 600px!important}",
  keptlaid: "[data-ouro='sheet'][hidden]{display:revert!important;visibility:hidden!important;pointer-events:none!important}",
  keptlaidfix: "[data-ouro='sheet'][hidden]{display:revert!important;visibility:hidden!important;pointer-events:none!important}[data-site-pane][inert]{content-visibility:hidden!important}[data-site-menu-group]:not(:first-child){content-visibility:auto!important;contain-intrinsic-size:auto 600px!important}",
  containall: "[data-site-pane][inert]{content-visibility:hidden!important}[data-site-menu-group]:not(:first-child){content-visibility:auto!important;contain-intrinsic-size:auto 600px!important}[data-site-menu-group]{contain:layout style!important}[data-site-pane]{contain:layout style!important}",
  lisauto: "[data-site-pane][inert]{content-visibility:hidden!important}[data-site-menu-group]:not(:first-child){content-visibility:auto!important;contain-intrinsic-size:auto 600px!important} [data-ouro-sheet] li,[data-ouro='sheet'] li{content-visibility:auto!important;contain-intrinsic-size:auto 40px!important}",
  paneauto: "[data-site-pane][inert]{content-visibility:hidden!important}[data-site-menu-group]:not(:first-child){content-visibility:auto!important;contain-intrinsic-size:auto 600px!important}[data-site-pane]:not([inert]){content-visibility:auto!important;contain-intrinsic-size:auto 700px!important}",
  prelocked: "html{overflow:hidden!important}body{overflow:hidden!important}",
  prelockedgutter: "html{overflow:hidden!important;scrollbar-gutter:auto!important}body{overflow:hidden!important;position:relative!important}",
};

async function run(page: Page, css: string) {
  await page.setViewportSize(PHONE);
  await page.goto("docs/button/");
  await page.locator('[data-ouro="sheet"][hidden]').waitFor({ state: "attached" });
  if (css) await page.addStyleTag({ content: css });
  await page.evaluate(() => {
    const store: { dur: number; forced: number }[] = [];
    (window as unknown as { __p: typeof store }).__p = store;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as PerformanceEventTiming[]) if (e.interactionId) store.push({ dur: e.duration, forced: 0 });
    }).observe({ type: "event", durationThreshold: 16 } as PerformanceObserverInit);
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as unknown as { scripts: { forcedStyleAndLayoutDuration: number }[] }[]) {
        const forced = e.scripts.reduce((a, s) => a + s.forcedStyleAndLayoutDuration, 0);
        if (store.length) store[store.length - 1]!.forced = Math.max(store[store.length - 1]!.forced, forced);
      }
    }).observe({ type: "long-animation-frame", buffered: false });
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: LATENCY.throttle });
  const menu = page.getByRole("banner").getByRole("button", { name: "Menu", exact: true });
  for (let i = 0; i < 12; i++) {
    console.log(`SHEETCOST step ${i} start`);
    await menu.click();
    await page.locator("[role='dialog']").first().waitFor({ timeout: 10_000 });
    await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 50)))));
    await page.keyboard.press("Escape");
    await page.locator("[role='dialog']").first().waitFor({ state: "hidden", timeout: 10_000 });
  }
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  return page.evaluate(() => (window as unknown as { __p: { dur: number; forced: number }[] }).__p);
}

test.describe("sheet cost probe", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "CPU throttling is a Chromium DevTools feature");
  for (const [name, css] of Object.entries(VARIANTS).filter(([n]) => ["baseline", "nav", "hiddenpane", "docsauto", "bothfix", "containall", "lisauto", "paneauto"].includes(n))) {
    test(`sheet cost probe: ${name}`, async ({ page }) => {
      test.setTimeout(600_000);
      console.log(`SHEETCOST ${name}: start`);
      const rows = await run(page, css).catch((e) => { console.log(`SHEETCOST ${name}: FAILED ${String(e).slice(0, 400)}`); throw e; });
      console.log(`SHEETCOST ${name}: end`);
      const med = (k: "dur" | "forced") => [...rows.map((r) => r[k])].sort((a, b) => a - b)[Math.floor(rows.length / 2)];
      console.log(`SHEETCOST ${name}: n=${rows.length} medianPress=${med("dur")} medianForced=${med("forced")} press=${rows.map((r) => r.dur).join(",")} forced=${rows.map((r) => r.forced.toFixed(1)).join(",")}`);
    });
  }
});
