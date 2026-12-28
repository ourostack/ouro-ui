import { writeFileSync } from "node:fs";
import { chromium, webkit, type Page } from "playwright";
import { findSquirclePaint, type PaintClip } from "../../registry/ouro/check/squircle-paint.ts";
import { launchBrowser } from "../chromium-launch.mjs";
async function bindCapture(tab: Page) {
  await tab.exposeBinding("__ouroPaintCapture", async ({ page: current }, clip: PaintClip) =>
    (await current.screenshot({ clip, scale: "device", animations: "disabled", caret: "initial" })).toString("base64"),
  );
}

const css = `
  body { margin: 0; }
  .scene { position: fixed; inset: 0; }
  .frame { position: absolute; left: 60px; top: 60px; width: 32px; height: 32px; border-radius: 44%; corner-shape: squircle; }
  .surface { position: absolute; inset: 0; border-radius: inherit; corner-shape: inherit; }
  .cut { clip-path: shape(nonzero from 0 0, hline to 100%, vline to 100%, hline to 0, close,
    move to calc(100% + 3.6px) calc(100% - 2.5px),
    arc to calc(100% - 8.6px) calc(100% - 2.5px) of 6.1px,
    arc to calc(100% + 3.6px) calc(100% - 2.5px) of 6.1px, close); }
  .badge { position: absolute; right: -2px; bottom: -2px; width: 9px; height: 9px; border-radius: 50%; corner-shape: round; background: #149b55; }
  .leak { position: absolute; }
`;
const surfaces = [["light on white", "#dce5ef", "#fff"], ["black on white", "#111", "#fff"], ["white on black", "#fff", "#111"], ["dark on dark", "#2a2f36", "#111"]] as const;
const leaks = {
  none: "",
  "faint under translucent": "right:-3px;bottom:-3px;width:12px;height:12px;background:rgba(180,73,57,.06)",
  "weak under translucent": "right:-3px;bottom:-3px;width:12px;height:12px;background:rgba(180,73,57,.2)",
  "opaque partly covered": "right:-3px;bottom:-3px;width:6px;height:6px;background:#b44939",
  "opaque covered": "right:-1px;bottom:-1px;width:3px;height:3px;background:#b44939",
} as const;
const out: unknown[] = [];
for (const engine of [chromium, webkit]) {
  const browser = await launchBrowser(engine, { headless: true });
  for (const dpr of [1, 2]) {
    const tab = await browser.newPage({ viewport: { width: 390, height: 300 }, deviceScaleFactor: dpr });
    await bindCapture(tab);
    for (const [surface, fill, back] of surfaces) for (const blur of [0, 1, 2, 4, 8]) for (const badge of ["none", "solid", "translucent"]) for (const [leak, style] of Object.entries(leaks)) {
      if (badge === "none" && leak !== "none") continue;
      const at = { engine: engine.name(), dpr, surface, blur, badge, leak };
      try {
        await tab.setContent(`<style>${css}</style><body style="background:${back}"><div class="scene" style="filter:blur(${blur}px)"><div class="frame"><div class="surface cut" style="background:${fill}"></div>${style ? `<div class="leak" style="${style}"></div>` : ""}${badge === "none" ? "" : `<span class="badge" style="${badge === "translucent" ? "background:rgba(20,155,85,.5)" : ""}"></span>`}</div></div></body>`);
        await tab.evaluate(() => { (globalThis as any).__dbg = []; });
        const found = await tab.evaluate(findSquirclePaint);
        const dbg = await tab.evaluate(() => (globalThis as any).__dbg) as { needs: boolean; ideal: number; delta: number; contrast: number }[];
        const needs = dbg.filter((d) => d.needs), other = dbg.filter((d) => !d.needs);
        const top = (list: typeof dbg, key: "ideal" | "delta") => list.length ? Math.max(...list.map((d) => d[key])) : 0;
        out.push({ ...at, found: found.length, needs: needs.length, ideal: top(needs, "ideal"), idealMin: needs.length ? Math.min(...needs.map((d) => d.ideal)) : 0, otherwise: other.length, otherDelta: top(other, "delta"), contrast: Math.max(0, ...dbg.map((d) => d.contrast)) });
      } catch (error) { out.push({ ...at, error: String(error).slice(0, 200) }); }
      writeFileSync(".tmp/measure.json", JSON.stringify(out));
    }
    await tab.close();
  }
  await browser.close();
}
