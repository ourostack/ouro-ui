import { chromium, webkit } from "playwright";

for (const [name, engine] of [["chromium", chromium], ["webkit", webkit]]) {
  const browser = await engine.launch({ headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
    await page.setContent(`<div id="popup" style="position:relative;width:400px;height:200px;anchor-scope:--pic,--viewport">
      <div id="head" style="position:absolute;position-anchor:--viewport;top:calc(anchor(--pic top) + 12px);inset-inline-end:calc(anchor(end) + (anchor-size(width) - anchor-size(--pic width)) / 2 + 12px);width:40px;height:20px;background:red"></div>
      <div id="scroll" style="margin-inline-start:20px;anchor-name:--viewport;overflow:auto;width:360px;height:180px">
        <div style="width:720px;height:180px;display:flex">
          <div style="width:360px;flex:none;display:flex;justify-content:center">
            <div id="pic" style="anchor-name:--pic;width:200px;height:120px;background:blue"></div>
          </div>
        </div>
      </div>
    </div>`);
    const measure = () => page.evaluate(() => {
      const pic = document.querySelector("#pic").getBoundingClientRect();
      const head = document.querySelector("#head").getBoundingClientRect();
      return {
        support: CSS.supports("position-anchor", "--pic") && CSS.supports("top", "anchor(top)"),
        pic: pic.toJSON(), head: head.toJSON(),
        topGap: head.top - pic.top,
        endGap: getComputedStyle(document.documentElement).direction === "rtl" ? head.left - pic.left : pic.right - head.right,
      };
    });
    const before = await measure();
    await page.locator("#scroll").evaluate((el) => { el.scrollLeft = 30; });
    const after = await measure();
    await page.locator("#scroll").evaluate((el) => { el.scrollLeft = 0; });
    await page.locator("#pic").evaluate((el) => { el.style.width = "240px"; });
    const resized = await measure();
    await page.evaluate(() => { document.documentElement.dir = "rtl"; });
    const rtl = await measure();
    console.log(JSON.stringify({ engine: name, before, after, resized, rtl }));
  } finally {
    await browser.close();
  }
}
