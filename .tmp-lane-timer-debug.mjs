import { chromium } from "playwright";

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
try {
  await page.setContent(`
    <button>Focus</button>
    <script>
      const saved = setTimeout;
      document.querySelector("button").addEventListener("focus", () => {
        const id = saved(() => { document.body.dataset.done = "yes"; }, 600);
        window.timerId = id;
      });
    </script>
  `);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Debugger.enable");
  for (const eventName of ["setTimeout", "clearTimeout", "setTimeout.callback"]) {
    try {
      await cdp.send("EventBreakpoints.setInstrumentationBreakpoint", { eventName });
      console.log("breakpoint", eventName);
    } catch (error) {
      console.log("breakpoint error", eventName, error.message);
    }
  }
  cdp.on("Debugger.paused", async (event) => {
    console.log("paused", JSON.stringify({
      reason: event.reason,
      data: event.data,
      frames: event.callFrames.slice(0, 3).map(({ functionName, location, scopeChain }) => ({
        functionName, location, scope: scopeChain.map(({ type }) => type),
      })),
    }));
    await cdp.send("Debugger.resume");
  });
  await page.locator("button").focus();
  await page.waitForFunction(() => document.body.dataset.done === "yes");
  console.log("timerId", await page.evaluate(() => window.timerId));
  await cdp.detach();
} finally {
  await browser.close();
}
