import { webkit, chromium } from "playwright";
import sharp from "sharp";

const html = `<body style="margin:0;background:#fff"><div id="b" style="width:120px;height:24px;background:#000;clip-path:shape(from min(16px,50%) 0, line to 120px 0, line to 120px 24px, line to 0 24px, line to 0 min(16px,50%), close)"></div></body>`;
const out = {};
for (const [name, type] of [["webkit", webkit], ["chromium", chromium]]) {
  const browser = await type.launch();
  const page = await browser.newPage({ viewport: { width: 200, height: 60 } });
  await page.setContent(html);
  const png = { data: await sharp(await page.screenshot({ clip: { x: 0, y: 0, width: 120, height: 24 } })).ensureAlpha().raw().toBuffer() };
  const dark = (x, y) => png.data[(y * 120 + x) * 4] < 128;
  let rx = 0;
  while (!dark(rx, 0)) rx++;
  let ry = 0;
  while (!dark(0, ry)) ry++;
  out[name] = { cutAlongTop: rx, cutAlongLeft: ry };
  await browser.close();
}
console.log(JSON.stringify(out));
