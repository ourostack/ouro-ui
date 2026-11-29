import { chromium } from "playwright";
import { serve } from "../registry/ouro/check/serve.ts";
import { findSquirclePaint } from "../registry/ouro/check/squircle-paint.ts";

const server = await serve("site/dist");
const browser = await chromium.launch({ headless: true });
const cases = [
  { path: "/", width: 390, height: 844, dpr: 2, theme: "light", selector: "[data-ouro-segment-thumb]", y: 10239 },
  { path: "/docs/", width: 390, height: 844, dpr: 2, theme: "light", selector: "div.relative.flex.h-20", y: 15121 },
  { path: "/nautilus/", width: 3840, height: 2160, dpr: 1, theme: "dark", selector: "[data-ouro-segment-thumb]", y: 5215 },
] as const;
try {
  for (const test of cases) {
    const page = await browser.newPage({
      viewport: { width: test.width, height: test.height }, deviceScaleFactor: test.dpr,
      colorScheme: test.theme, reducedMotion: "reduce",
    });
    await page.goto(`${server.origin}${test.path}`, { waitUntil: "networkidle" });
    if (test.theme === "dark") await page.evaluate(() => document.documentElement.classList.add("dark"));
    await page.exposeBinding("__ouroPaintCapture", async ({ page }, clip) =>
      (await page.screenshot({ clip, scale: "device", animations: "disabled" })).toString("base64"));
    page.on("console", (message) => console.log("TRACE", message.text()));
    const options = await page.locator(test.selector).evaluateAll((nodes, y) => nodes.map((node) => {
      const rect = node.getBoundingClientRect();
      return { top: rect.top + scrollY, html: node.outerHTML.slice(0, 300) };
    }).sort((a, b) => Math.abs(a.top - y) - Math.abs(b.top - y)).slice(0, 3), test.y);
    console.log("CASE", JSON.stringify(test), "OPTIONS", JSON.stringify(options));
    for (const option of options.filter((option) => Math.abs(option.top - test.y) < 250)) {
      await page.locator(test.selector).evaluateAll((nodes, y) => {
        const [node] = nodes.sort((a, b) => Math.abs(a.getBoundingClientRect().top + scrollY - y) - Math.abs(b.getBoundingClientRect().top + scrollY - y));
        node?.setAttribute("data-corner-probe", "");
        node?.scrollIntoView({ block: "center", behavior: "instant" });
      }, option.top);
      await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
      console.log("TARGET", JSON.stringify(await page.locator("[data-corner-probe]").evaluate((node) => {
        const style = getComputedStyle(node);
        const pseudo = getComputedStyle(node, "::before");
        return {
          html: node.outerHTML.slice(0, 2000), parent: node.parentElement?.outerHTML.slice(0, 1000),
          rect: node.getBoundingClientRect().toJSON(), radius: style.borderRadius,
          shape: style.getPropertyValue("corner-shape"), tokens: ["--sq-tl", "--sq-tr", "--sq-br", "--sq-bl"].map((key) => style.getPropertyValue(key)),
          clip: style.clipPath, overflow: style.overflow, shadow: style.boxShadow,
          pseudo: { content: pseudo.content, radius: pseudo.borderRadius, shape: pseudo.getPropertyValue("corner-shape"), shadow: pseudo.boxShadow },
        };
      })));
      const source = findSquirclePaint.toString()
        .replace("for (const el of targets) {", 'for (const el of targets) { if (!el.hasAttribute("data-corner-probe")) continue;')
        .replace("if (delta >= 64 || (x > startX && row[x - 1]) || previous[x]) {", `
          if (delta >= 64 || (x > startX && row[x - 1]) || previous[x]) {
            console.log(JSON.stringify({px, py, relX:px-rect.left, relY:py-rect.top, cornerIndex, delta, behind, outsideCorner, native, clipped, clippedContents,
              actual:[...a.data.slice(index,index+4)], masked:[...b.data.slice(index,index+4)], hidden:[...c.data.slice(index,index+4)],
              own:own && [...own.data.slice(index,index+4)], noEffects:noEffects && [...noEffects.data.slice(index,index+4)],
              noNativePaint:noNativePaint && [...noNativePaint.data.slice(index,index+4)], roundedEffects, clippedEffects}));
        `);
      console.log("FINDINGS", JSON.stringify(await page.evaluate((code) => new Function(`return (${code})()`)(), source)));
      await page.locator("[data-corner-probe]").evaluate((node) => node.removeAttribute("data-corner-probe"));
    }
    await page.close();
  }
} finally {
  await browser.close();
  await server.close();
}
