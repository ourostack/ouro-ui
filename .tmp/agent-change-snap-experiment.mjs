import { chromium, webkit } from "playwright";

for (const [name, engine] of [["chromium", chromium], ["webkit", webkit]]) {
  const browser = await engine.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  for (const sticky of [false, true]) {
    for (const padding of [0, 12]) {
      for (const pitch of [80, 100, 110, 125]) {
        for (const snapMode of ["original", "temporary", "held"]) {
          for (const paddingMode of ["original", "held"]) {
          await page.setContent(`
            <style>
              body { margin: 0 }
              #scroller { width: 326px; height: 160px; overflow-y: auto;
                scroll-snap-type: y mandatory; scroll-padding-block-start: ${padding}px;
                scroll-padding-block-end: 24px; }
              #receipt { height: 44px; position: sticky; top: 0; background: white; z-index: 1 }
              .row { height: ${pitch - 16}px; margin-bottom: 16px; scroll-snap-align: start }
              #target { position: relative; height: 48px; outline: 8px solid red }
              #anchor { position: absolute; inset: 0 }
              #tail { height: 160px }
            </style>
            <div id="scroller">
              ${sticky ? '<div id="receipt">Receipt</div>' : ""}
              <div class="row">One</div><div class="row">Two</div>
              <div class="row"><div id="target"><div id="anchor"></div>Changed setting</div></div>
              <div class="row">Four</div><div id="tail"></div>
            </div>
          `);
          const result = await page.evaluate(async ({ snapMode, paddingMode }) => {
            const scroller = document.querySelector("#scroller");
            const target = document.querySelector("#target");
            const anchor = document.querySelector("#anchor");
            const receipt = document.querySelector("#receipt");
            const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            target.style.scrollMarginBlockStart = `${(receipt?.offsetHeight ?? 0) + 8}px`;
            target.style.scrollMarginBlockEnd = "8px";
            if (snapMode !== "original") {
              anchor.style.scrollSnapAlign = "center none";
              anchor.style.scrollMarginBlockStart = target.style.scrollMarginBlockStart;
              anchor.style.scrollMarginBlockEnd = target.style.scrollMarginBlockEnd;
            }
            if (paddingMode !== "original") scroller.style.scrollPaddingBlockStart = `${Math.max(parseFloat(getComputedStyle(scroller).scrollPaddingBlockStart), (receipt?.offsetHeight ?? 0) + 8)}px`;
            target.scrollIntoView({ block: "center", inline: "nearest", behavior: "instant" });
            if (snapMode !== "held") {
              target.style.scrollMarginBlockStart = "";
              target.style.scrollMarginBlockEnd = "";
              anchor.style.scrollSnapAlign = "";
              anchor.style.scrollMarginBlockStart = "";
              anchor.style.scrollMarginBlockEnd = "";
            }
            await frame();
            const viewport = scroller.getBoundingClientRect();
            const bounds = target.getBoundingClientRect();
            const receiptBottom = receipt?.getBoundingClientRect().bottom ?? viewport.top;
            return {
              top: bounds.top - viewport.top,
              bottom: bounds.bottom - viewport.bottom,
              receiptBottom: receiptBottom - viewport.top,
              scrollTop: scroller.scrollTop,
              targetVisible: bounds.top >= Math.max(viewport.top, receiptBottom) && bounds.bottom <= viewport.bottom,
              outsetVisible: bounds.top - 8 >= Math.max(viewport.top, receiptBottom) && bounds.bottom + 8 <= viewport.bottom,
            };
          }, { snapMode, paddingMode });
          console.log(JSON.stringify({ browser: name, sticky, padding, pitch, snapMode, paddingMode, ...result }));
          }
        }
      }
    }
  }
  await browser.close();
}
