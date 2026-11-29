import { chromium, webkit } from "playwright";

for (const [name, engine] of [["chromium", chromium], ["webkit", webkit]]) {
  const browser = await engine.launch({ headless: true });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  for (const sticky of [false, true]) {
    for (const padding of [0, 12]) {
      for (const pitch of [80, 100, 110, 125]) {
        for (const block of ["nearest", "center"]) {
          for (const paddingMode of ["original", "temporary", "held"]) {
          await page.setContent(`
            <style>
              body { margin: 0 }
              #scroller { width: 326px; height: 160px; overflow-y: auto;
                scroll-snap-type: y mandatory; scroll-padding-block-start: ${padding}px;
                scroll-padding-block-end: 24px; }
              #receipt { height: 44px; position: sticky; top: 0; background: white; z-index: 1 }
              .row { height: ${pitch - 16}px; margin-bottom: 16px; scroll-snap-align: start }
              #target { height: 48px; outline: 8px solid red }
              #tail { height: 160px }
            </style>
            <div id="scroller">
              ${sticky ? '<div id="receipt">Receipt</div>' : ""}
              <div class="row">One</div><div class="row">Two</div>
              <div class="row"><div id="target">Changed setting</div></div>
              <div class="row">Four</div><div id="tail"></div>
            </div>
          `);
          const result = await page.evaluate(async ({ block, paddingMode }) => {
            const scroller = document.querySelector("#scroller");
            const target = document.querySelector("#target");
            const receipt = document.querySelector("#receipt");
            const previousPadding = scroller.style.scrollPaddingBlockStart;
            const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            target.style.scrollMarginBlockStart = `${(receipt?.offsetHeight ?? 0) + 8}px`;
            target.style.scrollMarginBlockEnd = "8px";
            if (paddingMode !== "original") scroller.style.scrollPaddingBlockStart = `${Math.max(parseFloat(getComputedStyle(scroller).scrollPaddingBlockStart), (receipt?.offsetHeight ?? 0) + 8)}px`;
            target.scrollIntoView({ block, inline: "nearest", behavior: "instant" });
            target.style.scrollMarginBlockStart = "";
            target.style.scrollMarginBlockEnd = "";
            if (paddingMode === "temporary") scroller.style.scrollPaddingBlockStart = previousPadding;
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
          }, { block, paddingMode });
          console.log(JSON.stringify({ browser: name, sticky, padding, pitch, block, paddingMode, ...result }));
          }
        }
      }
    }
  }
  await browser.close();
}
