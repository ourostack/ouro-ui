import { chromium, webkit } from "playwright";
import { preview } from "vite";

const server = await preview({
  configFile: ".tmp/agent-change-fixture/vite.config.ts",
  preview: { host: "127.0.0.1", port: 46175, strictPort: true },
});
try {
  for (const [engine, browserType] of [["chromium", chromium], ["webkit", webkit]]) {
    const browser = await browserType.launch({ headless: true });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, forcedColors: "active" });
    await page.goto("http://127.0.0.1:46175/?story=proposed", { waitUntil: "networkidle" });
    for (const dark of [false, true]) {
      await page.evaluate((value) => document.documentElement.classList.toggle("dark", value), dark);
      const actual = await page.evaluate(() => {
        const colors = {};
        for (const name of ["Canvas", "CanvasText", "ButtonText", "Highlight", "HighlightText"]) {
          const probe = document.createElement("span");
          probe.style.color = name;
          document.body.append(probe);
          colors[name] = getComputedStyle(probe).color;
          probe.remove();
        }
        const switches = [...document.querySelectorAll('[role="switch"]')].map((track) => ({
          checked: track.getAttribute("aria-checked"),
          track: getComputedStyle(track).backgroundColor,
          thumb: getComputedStyle(track.querySelector("[data-ouro-switch-thumb]")).backgroundColor,
        }));
        return { forced: matchMedia("(forced-colors: active)").matches, colors, switches };
      });
      console.log(JSON.stringify({ engine, dark, ...actual }));
    }
    await browser.close();
  }
} finally {
  await new Promise((resolve, reject) => server.httpServer.close((error) => error ? reject(error) : resolve()));
}
