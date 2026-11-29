import { chromium, webkit } from "playwright";

for (const [name, engine] of Object.entries({ chromium, webkit })) {
  const browser = await engine.launch({ headless: true });
  const page = await browser.newPage();
  await page.setContent(`
    <style>
      @keyframes ouro-spin { to { transform: rotate(360deg); } }
      .spinner { display:block; width:20px; height:20px; animation:ouro-spin .8s linear infinite; }
      .transparent { opacity:0 }
    </style>
    <div id="visible"><svg class="spinner"></svg></div>
    <div id="display" style="display:none"><svg class="spinner"></svg></div>
    <div id="visibility" style="visibility:hidden"><svg class="spinner"></svg></div>
    <div id="opacity" class="transparent"><svg class="spinner"></svg></div>
    <details id="details"><summary>Closed</summary><svg class="spinner"></svg></details>
    <div id="hidden" hidden><svg class="spinner"></svg></div>
    <div id="inert" inert><svg class="spinner"></svg></div>
    <div id="zero"><svg class="spinner" style="width:0;height:0"></svg></div>
  `);
  await page.evaluate(() => Promise.all(globalThis.document.getAnimations().map((animation) => animation.ready)));
  const first = await page.evaluate(() => [...globalThis.document.querySelectorAll(".spinner")].map((el) => {
    const animation = el.getAnimations()[0];
    return { id: el.parentElement.id, visible: el.checkVisibility({ visibilityProperty: true, opacityProperty: true }), width: el.getBoundingClientRect().width, state: animation?.playState ?? "none", time: animation?.currentTime ?? null };
  }));
  await new Promise((resolve) => globalThis.setTimeout(resolve, 120));
  const second = await page.evaluate(() => [...globalThis.document.querySelectorAll(".spinner")].map((el) => el.getAnimations()[0]?.currentTime ?? null));
  console.log(name, browser.version(), first.map((row, i) => ({ ...row, advances: second[i] > row.time })));
  await browser.close();
}
