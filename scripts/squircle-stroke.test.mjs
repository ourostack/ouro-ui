import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import test from "node:test";
import postcss from "postcss";
import { chromium, webkit } from "playwright";
import { squircleCorners } from "../registry/ouro/lib/ouro/squircle-corners.ts";

test("squircle strokes preserve their painted contours", { timeout: 120_000 }, async () => {
  mkdirSync("stroke-probe", { recursive: true });
  const failures = [];
  const corners = ["tl", "tr", "br", "bl"];
  const sides = ["top", "right", "bottom", "left"];
  const cases = [
    { name: "default", radii: [16, 16, 16, 16] },
    { name: "bottom", radii: [16, 16, 16, 16], widths: [1, 1, 2, 1] },
    { name: "top", radii: [16, 16, 16, 16], widths: [2, 1, 1, 1] },
    { name: "both", radii: [16, 16, 16, 16], widths: [2, 1, 2, 1] },
    { name: "unequal", radii: [16, 12, 8, 4], widths: [2, 1, 3, 2] },
    { name: "oversize", radii: [16, 16, 16, 16], widths: [100, 100, 100, 100] },
    { name: "negative", radii: [16, 16, 16, 16], widths: [-1, -1, -1, -1] },
    { name: "unset" },
    { name: "circle-control", radii: [16, 16, 16, 16], control: "16px" },
    { name: "square-control", radii: [16, 16, 16, 16], control: "0" },
  ];
  for (const engine of [chromium, webkit]) {
    const browser = await engine.launch({ headless: true });
    try {
      const page = await browser.newPage({ viewport: { width: 100, height: 80 }, deviceScaleFactor: 2 });
      for (const sample of cases) {
        const variables = [
          ...(sample.radii ?? []).map((r, i) => `--sq-${corners[i]}:${r}px`),
          ...(sample.widths ?? []).map((w, i) => `--ouro-squircle-stroke-${sides[i]}:${w}px`),
        ].join(";");
        const css = (await postcss([squircleCorners()]).process(
          `.stroke{${variables};width:80px;height:64px;background:#ff4400;clip-path:squircle-stroke()}`,
          { from: undefined },
        )).css;
        const control = sample.control ? `.stroke{clip-path:none;border:1px solid #ff4400;border-radius:${sample.control};box-sizing:border-box;background:white}` : "";
        await page.setContent(`<style>html{background:white}body{margin:0}${css}${control}</style><div class="stroke"></div>`);
        const clipPath = await page.locator(".stroke").evaluate((e) => globalThis.getComputedStyle(e).clipPath);
        const png = (await page.screenshot({ path: `stroke-probe/${engine.name()}-${sample.name}.png` })).toString("base64");
        const result = await page.evaluate(async ({ png, radii, widths }) => {
          const image = new globalThis.Image();
          image.src = `data:image/png;base64,${png}`;
          await image.decode();
          const canvas = globalThis.document.createElement("canvas");
          canvas.width = image.naturalWidth;
          canvas.height = image.naturalHeight;
          const context = canvas.getContext("2d");
          context.drawImage(image, 0, 0);
          const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
          const scale = canvas.width / 100;
          const inset = widths.map((w, i) => Math.max(0, Math.min(w, (i % 2 ? 80 : 64) / 2)));
          const inside = (x, y, edges) => {
            const [t, r, b, l] = edges;
            if (l + r >= 80 || t + b >= 64 || x < l || x > 80 - r || y < t || y > 64 - b) return false;
            const right = x >= 40, bottom = y >= 32;
            const radius = radii[right ? bottom ? 2 : 1 : bottom ? 3 : 0];
            const rx = Math.max(0, radius - (right ? r : l));
            const ry = Math.max(0, radius - (bottom ? b : t));
            if (!rx || !ry) return true;
            return (Math.max(0, radius - (right ? 80 - x : x)) / rx) ** 4
              + (Math.max(0, radius - (bottom ? 64 - y : y)) / ry) ** 4 <= 1;
          };
          const faults = [];
          const guardedFaults = [];
          let painted = 0;
          for (let py = 0; py < canvas.height; py++) for (let px = 0; px < canvas.width; px++) {
            const points = [0, 1].flatMap((dx) => [0, 1].map((dy) => [(px + dx) / scale, (py + dy) / scale]));
            const stroke = points.every(([x, y]) => inside(x, y, [0, 0, 0, 0]) && !inside(x, y, inset));
            const guardedStroke = points.every(([x, y]) => inside(x, y, [0, 0, 0, 0])
              && [-.25, .25].every(dx => [-.25, .25].every(dy => !inside(x + dx / scale, y + dy / scale, inset))));
            const blank = points.every(([x, y]) => !inside(x, y, [0, 0, 0, 0]) || inside(x, y, inset));
            const offset = (py * canvas.width + px) * 4;
            const ink = [255, 68, 0].every((v, i) => Math.abs(data[offset + i] - v) <= 4);
            if (stroke) painted++;
            if ((stroke && !ink) || (blank && ink)) faults.push({
              px, py, stroke, blank, rgba: [...data.slice(offset, offset + 4)],
              points: points.map(([x, y]) => ({ x, y, outer: inside(x, y, [0, 0, 0, 0]), inner: inside(x, y, inset) })),
            });
            if ((guardedStroke && !ink) || (blank && ink)) guardedFaults.push([px, py]);
          }
          canvas.width = canvas.height = 0;
          return { faults: faults.slice(0, 12), count: faults.length, painted, guardedFaults: guardedFaults.slice(0, 12), guardedCount: guardedFaults.length };
        }, { png, radii: sample.radii ?? [0, 0, 0, 0], widths: sample.widths ?? [1, 1, 1, 1] });
        const evidence = { engine: engine.name(), version: browser.version(), sample, ...result, clipPath };
        writeFileSync(`stroke-probe/${engine.name()}-${sample.name}.json`, JSON.stringify(evidence, null, 2));
        console.info("STROKE_RASTER", JSON.stringify({ ...evidence, clipPath: clipPath === "none" ? "none" : "parsed" }));
        if (sample.control ? result.guardedCount === 0 : result.faults.length || clipPath === "none" || (result.painted > 0) !== (sample.name !== "negative")) failures.push(evidence);
      }
      const variables = radius => corners.map(corner => `--sq-${corner}:${radius}px`).join(";");
      const reference = (await postcss([squircleCorners()]).process(
        `.reference{position:relative;width:80px;height:64px;background:#ff4400;${variables(16)};clip-path:squircle()}.reference::before{content:"";position:absolute;inset:1px;background:white;${variables(15)};clip-path:squircle()}`,
        { from: undefined },
      )).css;
      await page.setContent(`<style>html{background:white}body{margin:0}${reference}</style><div class="reference"></div>`);
      const png = (await page.screenshot({ path: `stroke-probe/${engine.name()}-legacy-reference.png` })).toString("base64");
      const pixels = await page.evaluate(async png => {
        const image = new globalThis.Image();
        image.src = `data:image/png;base64,${png}`;
        await image.decode();
        const canvas = globalThis.document.createElement("canvas");
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext("2d");
        context.drawImage(image, 0, 0);
        const pixels = [25, 26].map(y => [...context.getImageData(1, y, 1, 1).data]);
        canvas.width = canvas.height = 0;
        return pixels;
      }, png);
      writeFileSync(`stroke-probe/${engine.name()}-legacy-reference.json`, JSON.stringify({ engine: engine.name(), pixels }));
      console.info("LEGACY_REFERENCE", JSON.stringify({ engine: engine.name(), pixels }));
      const analytical = (radius, width, height, inset) => {
        const quarter = Array.from({ length: 257 }, (_, i) => {
          const angle = i * Math.PI / 512;
          return [radius * (1 - Math.sqrt(Math.max(0, Math.cos(angle)))), radius * (1 - Math.sqrt(Math.max(0, Math.sin(angle))))];
        });
        const points = [
          ...quarter,
          ...quarter.map(([u, v]) => [width - v, u]),
          ...quarter.map(([u, v]) => [width - u, height - v]),
          ...quarter.map(([u, v]) => [v, height - u]),
        ];
        return points.map(([x, y], i) => `${i ? "L" : "M"}${x + inset} ${y + inset}`).join(" ") + "Z";
      };
      const path = analytical(16, 80, 64, 0) + analytical(15, 78, 62, 1);
      await page.setContent(`<style>html{background:white}body{margin:0}svg{display:block}</style><svg width="80" height="64"><defs><clipPath id="ring"><path d="${path}" clip-rule="evenodd"/></clipPath></defs><rect width="80" height="64" fill="#ff4400" clip-path="url(#ring)"/></svg>`);
      const analyticalPng = (await page.screenshot({ path: `stroke-probe/${engine.name()}-analytical-reference.png` })).toString("base64");
      const analyticalPixels = await page.evaluate(async png => {
        const image = new globalThis.Image();
        image.src = `data:image/png;base64,${png}`;
        await image.decode();
        const canvas = globalThis.document.createElement("canvas");
        canvas.width = image.naturalWidth;
        canvas.height = image.naturalHeight;
        const context = canvas.getContext("2d");
        context.drawImage(image, 0, 0);
        const pixels = [23, 24, 25, 26].map(y => [...context.getImageData(1, y, 1, 1).data]);
        canvas.width = canvas.height = 0;
        return pixels;
      }, analyticalPng);
      writeFileSync(`stroke-probe/${engine.name()}-analytical-reference.json`, JSON.stringify({ engine: engine.name(), pixels: analyticalPixels }));
      console.info("ANALYTICAL_REFERENCE", JSON.stringify({ engine: engine.name(), pixels: analyticalPixels }));
    } finally {
      await browser.close();
    }
  }
  assert.deepEqual(failures, [], "every compiler paint case must preserve its strict contour");
});
