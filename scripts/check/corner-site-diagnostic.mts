import { execFileSync } from "node:child_process";
import { stripTypeScriptTypes } from "node:module";
import { chromium } from "playwright";
import { serve } from "../../registry/ouro/check/serve.ts";
import { findSquirclePaint, type PaintClip } from "../../registry/ouro/check/squircle-paint.ts";

const [route, selector, y, width, height, theme, x] = process.argv.slice(2);
if (!route || !selector || !y || !width || !height || !theme) throw new Error("route, selector, y, width, height and theme are required");
const previous = execFileSync("git", ["show", "689079ac6:registry/ouro/check/squircle-paint.ts"], { encoding: "utf8" });
const previousJs = stripTypeScriptTypes(previous, { mode: "transform" }).replace(/^export \{ findSquirclePaint \};\s*/m, "");
const server = await serve("site/dist");
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({
  viewport: { width: Number(width), height: Number(height) },
  deviceScaleFactor: Number(width) >= 3072 ? 1 : 2,
  colorScheme: theme === "dark" ? "dark" : "light",
  reducedMotion: "reduce",
});
const page = await context.newPage();
try {
  await page.exposeBinding("__ouroPaintCapture", async ({ page: current }, clip: PaintClip) =>
    (await current.screenshot({ clip, scale: "device", animations: "disabled", caret: "initial" })).toString("base64"),
  );
  await page.goto(`${server.origin}${route}`, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  const found = await page.evaluate(({ selector: query, position, horizontal }) => {
    const candidates = [...document.querySelectorAll<HTMLElement>(query)]
      .map((el) => ({ el, top: el.getBoundingClientRect().top + scrollY, left: el.getBoundingClientRect().left + scrollX }))
      .sort((a, b) => Math.hypot(a.top - position, horizontal === null ? 0 : a.left - horizontal) -
        Math.hypot(b.top - position, horizontal === null ? 0 : b.left - horizontal));
    const target = candidates[0]?.el;
    if (!target) throw new Error(`no target for ${query}`);
    target.setAttribute("data-corner-probe", "");
    target.scrollIntoView({ block: "center", behavior: "instant" });
    return candidates.slice(0, 5).map(({ top, left, el }) => ({ top, left, text: el.textContent?.slice(0, 80) }));
  }, { selector, position: Number(y), horizontal: x ? Number(x) : null });
  const target = page.locator("[data-corner-probe]");
  if (selector === "[data-site-preview]") {
    await target.locator(":scope > *").first().waitFor({ state: "attached" });
  }
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const geometry = await target.evaluate((el) => {
    const details = (node: Element) => {
      const style = getComputedStyle(node);
      return {
        tag: node.tagName,
        className: node.getAttribute("class"),
        rect: node.getBoundingClientRect().toJSON(),
        fragments: [...node.getClientRects()].map((rect) => rect.toJSON()),
        background: style.backgroundColor,
        border: style.border,
        radius: style.borderRadius,
        cornerShape: style.getPropertyValue("corner-shape"),
        clip: style.clipPath,
        overflow: style.overflow,
        shadow: style.boxShadow,
        transform: style.transform,
        rotate: style.rotate,
        font: style.font,
        decoration: style.boxDecorationBreak,
        text: node.textContent?.slice(0, 100),
        before: getComputedStyle(node, "::before").content,
        after: getComputedStyle(node, "::after").content,
      };
    };
    return {
      target: details(el),
      parent: el.parentElement ? details(el.parentElement) : null,
      children: [...el.children].map(details),
      descendants: [...el.querySelectorAll("*")].slice(0, 20).map(details),
      dpr: devicePixelRatio,
      scrollY,
    };
  });
  await page.evaluate(() => {
    const target = document.querySelector<HTMLElement>("[data-corner-probe]")!;
    for (const el of document.body.querySelectorAll("*")) {
      if (!el.contains(target) && !target.contains(el)) {
        el.setAttribute("data-ouro-allow", "squircle-paint");
        el.setAttribute("data-ouro-allow-why", "isolate this diagnostic target");
      }
    }
  });
  await page.addScriptTag({ content: `${previousJs}\nwindow.__oldSquirclePaint = findSquirclePaint;` });
  let before: unknown;
  let after: unknown;
  try {
    before = await page.evaluate(() => (window as unknown as { __oldSquirclePaint: typeof findSquirclePaint }).__oldSquirclePaint());
  } catch (error) {
    before = { error: String(error) };
    process.exitCode = 1;
  }
  try {
    after = await page.evaluate(findSquirclePaint);
  } catch (error) {
    after = { error: String(error) };
    process.exitCode = 1;
  }
  const findings = await page.evaluate(() => (window as unknown as { __cornerDiagnosticFindings?: unknown[] }).__cornerDiagnosticFindings);
  console.log(JSON.stringify({ route, selector, found, geometry, before, after, findings }, null, 2));
} finally {
  await context.close();
  await browser.close();
  await server.close();
}
