/* global window, document, performance */
import { fileURLToPath, URL } from "node:url";
import { execFileSync } from "node:child_process";
import { webkit, chromium } from "playwright";
import { feelProbeScript } from "./registry.mts";
import { launchBrowser } from "./chromium-launch.mjs";
const root = fileURLToPath(new URL("..", import.meta.url));
const fixed = feelProbeScript(root);
execFileSync("git", ["checkout", process.env.BASE, "--", "feel/layout-stability.ts"], { cwd: root });
const base = execFileSync("node", ["--input-type=module", "-e", `import { feelProbeScript } from "./scripts/registry.mts"; process.stdout.write(feelProbeScript(process.cwd()));`], { cwd: root, maxBuffer: 1e8 }).toString();
execFileSync("git", ["checkout", "HEAD", "--", "feel/layout-stability.ts"], { cwd: root });
console.log("scripts differ", base !== fixed);
const html = `<style>body{margin:0}#wrap{padding:20px}#box{width:260px;height:48px;box-sizing:border-box;border:1px solid #a1a1aa;background:#fff;transition:opacity 120ms linear;opacity:.5}#sib{width:260px;height:24px;background:#f4f4f5}</style><div id="wrap"><div id="box">Box</div><div id="sib">Sibling</div></div>`;
const N = Number(process.env.N ?? 150);
const stalls = { none: [0, 0], "after first frame 130": [0, 130], "after first frame 300": [0, 300], "before first frame 130": [130, 0], "before first frame 300": [300, 0] };
for (const engine of [webkit, chromium]) {
  const browser = await launchBrowser(engine);
  const page = await browser.newPage({ viewport: { width: 600, height: 400 } });
  for (const [stall, [early, late]] of Object.entries(stalls)) for (const [which, script] of [["base", base], ["fixed", fixed]]) {
    const n = stall === "none" ? N : 10;
    const misses = []; let gapMax = 0;
    for (let i = 0; i < n; i++) {
      await page.setContent(html);
      await page.addScriptTag({ content: script });
      const r = await page.evaluate(async ([early, late]) => {
        const log = [];
        const frames = async (count) => { for (let i = 0; i < count; i++) { await window.ouroFeel.painted(); log.push([Math.round(performance.now()), document.getAnimations().map((a) => a.playState).join()]); } };
        const busy = (ms) => { const until = performance.now() + ms; while (performance.now() < until); };
        const watch = window.ouroFeel.layoutStability();
        await watch.ready(); await frames(2);
        const box = document.getElementById("box");
        box.style.opacity = "1";
        if (early) busy(early);
        await frames(1);
        if (late) busy(late);
        await Promise.all(box.getAnimations().map((a) => a.finished));
        log.push([Math.round(performance.now()), "FIN"]);
        box.style.width = "272px";
        await frames(3); await frames(3);
        const s = watch.stop();
        return { log, snaps: s.details.filter((d) => d.measure === "postSettleSnaps").length, jump: s.details.find((d) => d.measure === "bootGeometryJumps") };
      }, [early, late]);
      const gaps = r.log.slice(1).map((x, j) => x[0] - r.log[j][0]);
      gapMax = Math.max(gapMax, ...gaps);
      if (!r.snaps) misses.push(JSON.stringify([r.log, r.jump?.frame, r.jump?.atMs]));
    }
    console.log(`RESULT ${engine.name()} stall=${stall} probe=${which} missed ${misses.length}/${n} longest wait ${gapMax}ms`);
    for (const m of misses.slice(0, 4)) console.log("   ", m);
  }
  await browser.close();
}
