import { createServer } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { chromium } from "playwright";
import { fileURLToPath } from "node:url";

const server = await createServer({
  configFile: false,
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  server: { host: "127.0.0.1", port: 0 },
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 580, height: 420 }, deviceScaleFactor: 1 });
  await page.goto(`${server.resolvedUrls.local[0]}.tmp-lane-rail-proof.html`, { waitUntil: "networkidle" });
  await page.getByRole("button", { name: /Activity/ }).hover();
  await page.screenshot({ path: ".tmp-lane-rail-after.png" });
  console.log(await page.evaluate(() => {
    const rail = document.querySelector('[data-ouro="navigation-rail"]');
    const item = [...rail.querySelectorAll("button")].find((button) => button.textContent.includes("Activity"));
    const hover = item.querySelector("[data-ouro-navigation-rail-hover]");
    const r = rail.getBoundingClientRect();
    const h = hover.getBoundingClientRect();
    return { rail: r.toJSON(), hover: h.toJSON(), leftGap: h.left - r.left, rightGap: r.right - h.right, hoverOpacity: getComputedStyle(hover).opacity };
  }));
} finally {
  await browser?.close();
  await server.close();
}
