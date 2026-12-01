import assert from "node:assert/strict";
import { chromium } from "playwright";

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  await page.setContent(`<button id="delayed">Delayed</button><button id="cancelled">Cancelled</button><script>
    const savedSet = setTimeout.bind(window);
    const savedClear = clearTimeout.bind(window);
    window.nativeSet = setTimeout;
    let first, second;
    delayed.onfocus = () => {
      first = savedSet(() => {
        document.body.dataset.first = "yes";
        second = savedSet(() => { document.body.dataset.second = "yes"; }, 80);
      }, 100);
    };
    delayed.onblur = () => { savedClear(first); savedClear(second); };
    cancelled.onfocus = () => {
      const id = savedSet(() => { document.body.dataset.cancelled = "ran"; }, 10000);
      savedClear(id);
    };
  </script>`);
  const session = await page.context().newCDPSession(page);
  const { frameTree } = await session.send("Page.getFrameTree");
  const frame = frameTree.frame.id;
  const { executionContextId } = await session.send("Page.createIsolatedWorld", {
    frameId: frame,
    worldName: "ouro-timer-replay-proof",
  });
  const trace = await browser.newBrowserCDPSession();
  const records = [];
  trace.on("Tracing.dataCollected", (event) => records.push(...event.value));
  const marker = (text) => session.send("Runtime.evaluate", {
    contextId: executionContextId,
    expression: `console.timeStamp(${JSON.stringify(`ouro-replay:${text}`)})`,
  });
  const expectations = new Map();
  const snapshots = [];
  for (let pass = 0; pass < 3; pass++) {
    await trace.send("Tracing.start", { categories: "devtools.timeline" });
    for (const id of ["delayed", "cancelled"]) {
      await marker(`${id}:start`);
      await page.locator(`#${id}`).focus();
      const delay = expectations.get(id) ?? 0;
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
      await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      snapshots.push({ pass, id, first: await page.evaluate(() => document.body.dataset.first), second: await page.evaluate(() => document.body.dataset.second) });
      await marker(`${id}:end`);
      await page.locator(`#${id}`).blur();
    }
    const done = new Promise((resolve) => trace.once("Tracing.tracingComplete", resolve));
    await trace.send("Tracing.end");
    const result = await done;
    assert.notEqual(result.dataLossOccurred, true);
    const events = records.splice(0).filter(({ name }) => ["TimeStamp", "TimerInstall", "TimerRemove"].includes(name))
      .sort((a, b) => a.ts - b.ts);
    let current;
    const pending = new Map();
    for (const event of events) {
      const data = event.args?.data;
      if (event.name === "TimeStamp" && data?.message?.startsWith("ouro-replay:")) {
        const [id, phase] = data.message.slice("ouro-replay:".length).split(":");
        current = phase === "start" ? { id, started: event.ts } : undefined;
      } else if (current && data?.frame === frame && event.name === "TimerInstall") {
        pending.set(`${current.id}:${data.timerId}`, {
          id: current.id,
          due: Math.max(0, (event.ts - current.started) / 1000) + data.timeout,
        });
      } else if (current && data?.frame === frame && event.name === "TimerRemove") {
        pending.delete(`${current.id}:${data.timerId}`);
      }
    }
    for (const { id, due } of pending.values()) expectations.set(id, Math.max(expectations.get(id) ?? 0, Math.ceil(due)));
    await page.evaluate(() => {
      delete document.body.dataset.first;
      delete document.body.dataset.second;
    });
  }
  assert.ok(expectations.has("delayed"));
  assert.equal(snapshots.find(({ pass, id }) => pass === 1 && id === "delayed").first, "yes");
  assert.equal(snapshots.find(({ pass, id }) => pass === 2 && id === "delayed").second, "yes");
  assert.equal(expectations.has("cancelled"), false);
  assert.equal(await page.evaluate(() => window.setTimeout === window.nativeSet), true);
  console.log("native timer replay observes chained delays and synchronous cancellation:", { expectations: [...expectations], snapshots });
} finally {
  await browser.close();
}
