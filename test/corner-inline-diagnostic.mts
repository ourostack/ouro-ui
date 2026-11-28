import { chromium } from "playwright";
import { findSquirclePaint } from "../registry/ouro/check/squircle-paint.ts";
import { serve } from "../registry/ouro/check/serve.ts";

const server = await serve("site/dist");
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    colorScheme: "dark",
    reducedMotion: "reduce",
  });
  await page.goto(`${server.origin}/docs/code-block/`, { waitUntil: "networkidle" });
  await page.evaluate(async () => {
    document.documentElement.classList.add("dark");
    await document.fonts.ready;
  });
  await page.exposeFunction("__ouroPaintCapture", async (clip: { x: number; y: number; width: number; height: number }) =>
    (await page.screenshot({ clip, animations: "disabled" })).toString("base64"),
  );
  const issues = await page.evaluate(findSquirclePaint);
  console.log("CODE ELEMENTS", JSON.stringify(await page.locator("code").evaluateAll((elements) =>
    elements.map((el) => {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return {
        text: el.textContent?.slice(0, 120), x: rect.x, y: rect.y + scrollY, width: rect.width, height: rect.height,
        fragments: [...el.getClientRects()].map((fragment) => fragment.toJSON()),
        color: style.color, background: style.backgroundColor, font: style.font,
        radius: style.borderRadius, shape: style.getPropertyValue("corner-shape"),
      };
    }).filter((el) => el.y > 5500 && el.y < 6000),
  )));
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
