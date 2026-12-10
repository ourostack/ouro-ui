import { writeFileSync } from "node:fs";
import playwright from "playwright";

const steps = [-0.5, -0.375, -0.25, -0.125, 0, 0.125, 0.25, 0.375, 0.5, 0.75, 1];
const html = (kind, d) =>
  kind === "badge"
    ? `<body style="margin:0;background:#fff"><span style="position:absolute;left:10px;top:10px;display:inline-flex;align-items:center;justify-content:center;height:16px;min-width:16px;padding:0 3px;box-sizing:border-box;border-radius:9999px;background:#c50f1f;color:#fff;font:600 10px/1 system-ui,sans-serif;font-variant-numeric:tabular-nums"><span style="text-box:trim-both cap alphabetic;position:relative;top:${d}px">12</span></span></body>`
    : `<body style="margin:0;background:#fff;font:500 14px/20px system-ui,sans-serif;color:#111"><p style="margin:0;position:absolute;left:10px;top:${10 + d}px">Research helper Find three weeknight dinners</p></body>`;

const out = { versions: {}, cases: [] };
for (const name of ["chromium", "webkit"]) {
  const browser = await playwright[name].launch();
  out.versions[name] = browser.version();
  for (const dpr of [1, 2]) {
    for (const kind of ["badge", "text"]) {
      const ctx = await browser.newContext({ deviceScaleFactor: dpr, viewport: { width: 400, height: 80 } });
      const page = await ctx.newPage();
      const shots = [];
      for (const d of steps) {
        await page.setContent(html(kind, d));
        await page.evaluate(() => document.fonts.ready);
        const png = await page.screenshot({ clip: { x: 0, y: 0, width: 400, height: 60 } });
        shots.push(png.toString("base64"));
      }
      const diffs = await page.evaluate(async ({ shots, steps }) => {
        const load = async (b64) => {
          const img = new Image();
          img.src = `data:image/png;base64,${b64}`;
          await img.decode();
          const c = document.createElement("canvas");
          c.width = img.width;
          c.height = img.height;
          const x = c.getContext("2d");
          x.drawImage(img, 0, 0);
          return x.getImageData(0, 0, c.width, c.height).data;
        };
        const data = await Promise.all(shots.map(load));
        const base = data[steps.indexOf(0)];
        return data.map((d) => {
          let n = 0;
          for (let i = 0; i < d.length; i += 4) if (d[i] !== base[i] || d[i + 1] !== base[i + 1] || d[i + 2] !== base[i + 2]) n++;
          return n;
        });
      }, { shots, steps });
      out.cases.push({ engine: name, dpr, kind, differingPixelsVsOffset0: Object.fromEntries(steps.map((s, i) => [s, diffs[i]])) });
      await ctx.close();
    }
  }
  await browser.close();
}
const text = JSON.stringify(out, null, 2);
writeFileSync("glyph-snap.json", text);
console.log(text);
