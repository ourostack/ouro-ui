import { chromium } from "playwright";
import { findSquirclePaint } from "../registry/ouro/check/squircle-paint.ts";
import { serve } from "../registry/ouro/check/serve.ts";

const server = await serve("site/dist");
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await page.goto(`${server.origin}/docs/code-block/`, { waitUntil: "networkidle" });
  await page.evaluate(async () => {
    document.documentElement.classList.add("dark");
    await document.fonts.ready;
  });
  await page.exposeFunction("__ouroPaintCapture", async (clip: { x: number; y: number; width: number; height: number }) =>
    (await page.screenshot({ clip, animations: "disabled" })).toString("base64"),
  );
  const issues = await page.evaluate(findSquirclePaint);
  for (const issue of issues) {
    const element = await page.locator(`[data-ouro-check-ref~="${issue.ref}"]`).first().evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        text: el.textContent,
        html: el.outerHTML,
        rect: el.getBoundingClientRect().toJSON(),
        fragments: [...el.getClientRects()].map((rect) => rect.toJSON()),
        style: Object.fromEntries(["display", "font", "lineHeight", "padding", "borderRadius", "cornerShape", "backgroundColor", "boxDecorationBreak", "clipPath"].map((key) => [key, style[key as keyof CSSStyleDeclaration]])),
      };
    });
    console.log(JSON.stringify({ issue, element }));
  }
} finally {
  await browser.close();
  await server.close();
}
