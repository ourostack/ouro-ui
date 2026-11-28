import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import { findCornerIssues } from "../registry/ouro/check/corner-check.ts";
import { findDesignIssues } from "../registry/ouro/check/design-check.ts";
import { findImageFades } from "../registry/ouro/check/fade-check.ts";
import { decodeImages } from "../registry/ouro/check/in-page.ts";
import { findOverlaps } from "../registry/ouro/check/overlap-check.ts";
import { findSizeIssues } from "../registry/ouro/check/size-check.ts";
import { findSquirclePaint } from "../registry/ouro/check/squircle-paint.ts";
import { serve } from "../registry/ouro/check/serve.ts";

const server = await serve("site/dist");
const browser = await chromium.launch({ headless: true });
let reproduced = false;
try {
  await Promise.all(Array.from({ length: 4 }, async (_, worker) => {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: "dark", reducedMotion: "reduce" });
    const shots: { data: Buffer; state: unknown }[] = [];
    await page.exposeFunction("__ouroPaintCapture", async (clip: { x: number; y: number; width: number; height: number }) => {
      const state = await page.locator("code").evaluateAll((elements, clip) => elements.flatMap((element) => {
        const el = element as HTMLElement;
        if (el.style.getPropertyPriority("transition") !== "important" || !el.textContent?.includes('title="app.tsx"')) return [];
        return [{ text: el.textContent, style: el.getAttribute("style"), rect: el.getBoundingClientRect().toJSON(), fragments: [...el.getClientRects()].map((rect) => rect.toJSON()), clip }];
      }), clip);
      const data = await page.screenshot({ clip, scale: "device", animations: "disabled", caret: "initial" });
      if (state.length) shots.push({ data, state });
      return data.toString("base64");
    });
    for (let iteration = 0; iteration < 4 && !reproduced; iteration++) {
      shots.length = 0;
      await page.goto(`${server.origin}/docs/code-block/`, { waitUntil: "networkidle" });
      await page.evaluate(async () => {
        document.documentElement.classList.add("dark");
        await document.fonts.ready;
      });
      await page.evaluate(findOverlaps, {});
      await page.evaluate(decodeImages);
      await page.evaluate(findSizeIssues, {});
      await page.evaluate(findImageFades);
      await page.evaluate(findDesignIssues, { legacyCorners: false });
      await page.evaluate(findCornerIssues, {});
      const issues = await page.evaluate(findSquirclePaint);
      const target = issues.filter((issue) => issue.element.startsWith("code"));
      if (target.length) {
        reproduced = true;
        await mkdir(".tmp/inline-real-diagnostic", { recursive: true });
        await writeFile(`.tmp/inline-real-diagnostic/worker-${worker}.json`, JSON.stringify({ iteration, target, shots: shots.map((shot) => shot.state) }, null, 2));
        await Promise.all(shots.map((shot, index) => writeFile(`.tmp/inline-real-diagnostic/worker-${worker}-${index}.png`, shot.data)));
        console.log("REPRODUCED", JSON.stringify({ worker, iteration, target, captures: shots.length }));
      } else {
        console.log("CHECKED", worker, iteration);
      }
    }
    await page.close();
  }));
  if (reproduced) process.exitCode = 1;
} finally {
  await browser.close();
  await server.close();
}
