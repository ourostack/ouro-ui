import { mkdir, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import { findSquirclePaint } from "../registry/ouro/check/squircle-paint.ts";

const browser = await chromium.launch({ headless: true });
let reproduced = false;
try {
  await Promise.all(Array.from({ length: 4 }, async (_, worker) => {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, colorScheme: "dark", reducedMotion: "reduce" });
    const shots: { data: Buffer; state: unknown }[] = [];
    await page.exposeFunction("__ouroPaintCapture", async (clip: { x: number; y: number; width: number; height: number }) => {
      const state = await page.locator("#subject").evaluate((el) => ({ style: el.getAttribute("style"), rect: el.getBoundingClientRect().toJSON() }));
      const data = await page.screenshot({ clip, scale: "device", animations: "disabled", caret: "initial" });
      shots.push({ data, state });
      return data.toString("base64");
    });
    let cases = 0;
    for (const width of [260, 275, 290, 305, 320, 335]) {
      for (const gap of [0, 4, 8, 12]) {
        for (const shift of [0, 0.25, 0.5, 0.75]) {
          if (reproduced) break;
          await page.setContent(`<style>
            html,body { margin:0; background:#141416; color:#f5f5f7; }
            .line { width:${width}px; margin:200px 36px 0; transform:translate(${shift}px,${shift}px); font:16px/24px system-ui; }
            code { font:14px/24px monospace; font-size-adjust:.46; background:#1c1c1e; color:#f5f5f7;
              border-radius:4.806px; corner-shape:squircle; padding:.1em .3em; overflow-wrap:anywhere; }
          </style><div class="line"><code>label</code><span style="display:inline-block;width:${gap}px"></span><code id="subject">&lt;Panel data={source} title="sample.txt" /&gt;</code></div>`);
          const fragments = await page.locator("#subject").evaluate((el) => [...el.getClientRects()].map((rect) => rect.toJSON()));
          if (fragments.length !== 2) continue;
          cases++;
          shots.length = 0;
          const issues = await page.evaluate(findSquirclePaint);
          if (issues.some((issue) => issue.element.includes("#subject"))) {
            reproduced = true;
            await mkdir("inline-diagnostic", { recursive: true });
            await writeFile(`inline-diagnostic/worker-${worker}.json`, JSON.stringify({ width, gap, shift, fragments, issues, states: shots.map((shot) => shot.state) }, null, 2));
            await Promise.all(shots.map((shot, index) => writeFile(`inline-diagnostic/worker-${worker}-${index}.png`, shot.data)));
            console.log("REPRODUCED", JSON.stringify({ worker, width, gap, shift, fragments, issues }));
          }
        }
      }
    }
    console.log("WORKER CASES", worker, cases);
    await page.close();
  }));
  if (reproduced) process.exitCode = 1;
} finally {
  await browser.close();
}
