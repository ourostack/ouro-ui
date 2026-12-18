/* global document, ouroFeel, PointerEvent, requestAnimationFrame, setTimeout */
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { chromium, webkit } from "playwright";
import { feelProbeScript } from "./registry.mts";
import { launchBrowser } from "./chromium-launch.mjs";

// A switch in a plain wrapper, as a settings pane draws one. Its thumb slides slowly when the switch turns on (at the fast
// token's length once it is `quick`), and grows slowly when a hover makes it (`hoverable`); a popup shows slowly when the page
// adds one.
const fixture = `<style>
:root { --ouro-duration-fast: 150ms; --ouro-ease-out: cubic-bezier(0.23, 1, 0.32, 1) }
#wrapper { padding: 40px; width: 200px; }
#track { display: inline-block; width: 60px; height: 30px; border: 0; padding: 0; background: #ccc; }
#thumb { display: block; width: 30px; height: 30px; background: #333; transition: translate 400ms var(--ouro-ease-out), scale 400ms var(--ouro-ease-out); }
#track[data-checked] #thumb { translate: 30px; }
#track.hoverable:hover #thumb { scale: 1.2; }
#track.quick #thumb { transition-duration: 150ms; }
.popup { width: 40px; height: 40px; background: #999; }
</style>
<div id="wrapper"><div data-ouro="switch"><button id="track" data-ouro-control="switch"><span id="thumb"></span></button></div></div>
<div id="away" style="height: 200px"></div>`;

const browsers = {};
before(async () => {
  browsers.chromium = await launchBrowser(chromium);
  browsers.webkit = await launchBrowser(webkit);
});
after(async () => { await Promise.all(Object.values(browsers).map((browser) => browser.close())); });

const frames = (page, count) => page.evaluate(async (count) => {
  for (let i = 0; i < count; i++) await new Promise((done) => requestAnimationFrame(done));
}, count);

/** One frequent watch: `act` moves the pointer and starts what the case starts; the result is what the watch counted. */
async function frequent(page, act) {
  await page.mouse.move(5, 380);
  await frames(page, 30);
  await page.evaluate(() => {
    const track = document.getElementById("track");
    track.removeAttribute("data-checked");
    track.classList.remove("hoverable", "quick");
    for (const popup of document.querySelectorAll(".popup")) popup.remove();
  });
  await frames(page, 40);
  await page.evaluate(() => ouroFeel.watchMotion({ case: "hover-cause", frequent: true }));
  await act();
  await frames(page, 45);
  return page.evaluate(() => ouroFeel.stopMotion(true));
}

async function inEngines(t, check) {
  for (const engine of ["chromium", "webkit"]) {
    const page = await browsers[engine].newPage({ viewport: { width: 400, height: 400 } });
    try {
      await page.setContent(fixture);
      await page.addScriptTag({ content: feelProbeScript(process.cwd()) });
      await page.evaluate(() => ouroFeel.watchTimers?.());
      const box = async (id) => {
        const rect = await page.locator(`#${id}`).boundingBox();
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
      };
      const results = await check(page, box);
      t.diagnostic(`${engine}: ${JSON.stringify(Object.fromEntries(Object.entries(results).map(([key, result]) => [key, { frequent: result.measures.motionFrequent, unmeasured: result.unmeasured.motionFrequent, details: result.motionDetails.filter((d) => d.measure === "motionFrequent").map((d) => d.element) }])))}`);
      await check.assert(results, engine);
    } finally { await page.close(); }
  }
}

describe("Feel motion's hover attribution", () => {
  test("counts a slow response a hover starts, and not a timed change that lands while the pointer rests there, in Chromium and WebKit", async (t) => {
    const check = async (page, box) => {
      const track = await box("track");
      // Scheduled before the hover: the page turns the switch on by itself, 600 ms later.
      const replay = () => page.evaluate(() => setTimeout(() => document.getElementById("track").setAttribute("data-checked", ""), 600));
      return {
        // The pointer comes to rest on the switch, then the page's own timer turns it on.
        replayOnSwitch: await frequent(page, async () => {
          await replay();
          await page.mouse.move(track.x, track.y);
          await frames(page, 50);
        }),
        // The pointer rests on the plain wrapper around the switch.
        replayOnWrapper: await frequent(page, async () => {
          await replay();
          await page.mouse.move(track.x - 50, track.y);
          await frames(page, 50);
        }),
        // No hover at all.
        replayAlone: await frequent(page, async () => {
          await replay();
          await frames(page, 50);
        }),
        // The hover itself grows the thumb, slowly: the CSS :hover rule.
        hoverItself: await frequent(page, async () => {
          await page.evaluate(() => document.getElementById("track").classList.add("hoverable"));
          await page.mouse.move(track.x, track.y);
        }),
        // A handler answers the hover a frame later, by turning the switch on.
        hoverHandler: await frequent(page, async () => {
          await page.evaluate(() => document.getElementById("track").addEventListener("pointerenter", (event) => {
            requestAnimationFrame(() => event.target.setAttribute("data-checked", ""));
          }, { once: true }));
          await page.mouse.move(track.x, track.y);
        }),
        // The page's own timer, set just before the hover, turns the switch on as the hover lands: either could have started it.
        timerAsHover: await frequent(page, () => page.evaluate(() => {
          const track = document.getElementById("track");
          setTimeout(() => track.setAttribute("data-checked", ""), 20);
          track.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
        })),
        // The same, but the thumb slides at the fast token's length: whichever started it, it is clean.
        fastTimerAsHover: await frequent(page, () => page.evaluate(() => {
          const track = document.getElementById("track");
          track.classList.add("quick");
          setTimeout(() => track.setAttribute("data-checked", ""), 20);
          track.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
        })),
        // A popup the hover opens after its delay, in a portal at the end of the page.
        delayedPortal: await frequent(page, async () => {
          await page.evaluate(() => document.getElementById("track").addEventListener("pointerenter", () => {
            setTimeout(() => {
              const popup = document.createElement("div");
              popup.className = "popup";
              document.body.append(popup);
              popup.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
            }, 300);
          }, { once: true }));
          await page.mouse.move(track.x, track.y);
          await frames(page, 30);
        }),
      };
    };
    check.assert = (results, engine) => {
      const counts = Object.fromEntries(Object.entries(results).map(([key, result]) => [key, result.measures.motionFrequent]));
      assert.deepEqual(counts, { replayOnSwitch: 0, replayOnWrapper: 0, replayAlone: 0, hoverItself: 1, hoverHandler: 1, timerAsHover: undefined, fastTimerAsHover: 0, delayedPortal: 1 }, engine);
      assert.match(results.timerAsHover.unmeasured.motionFrequent, /a timer the page set before the hover on button#track fired as span#thumb began to move/, engine);
      for (const key of ["replayOnSwitch", "replayOnWrapper", "hoverItself", "hoverHandler", "fastTimerAsHover", "delayedPortal"]) assert.equal(results[key].unmeasured.motionFrequent, undefined, `${engine} ${key}`);
    };
    await inEngines(t, check);
  });
});
