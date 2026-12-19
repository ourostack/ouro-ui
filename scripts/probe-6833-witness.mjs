/* global window, document, requestAnimationFrame, getComputedStyle */
import fs from "node:fs";
import { fileURLToPath, URL } from "node:url";
import { chromium, webkit } from "playwright";
import { feelProbeScript } from "./registry.mts";
import { launchBrowser } from "./chromium-launch.mjs";

// Diagnostic for #6833. Fixtures only: the unchanged layout sampler judges each one, and beside it, in the same synchronous
// read of every sampled frame, an independent witness reads signed fractional geometry of the same element. It changes no
// rule, threshold or gate, never fails, and writes its verdict to the step summary and an artifact.
const root = fileURLToPath(new URL("..", import.meta.url));
const out = process.env.WITNESS_OUT ?? ".tmp/probe6833";
fs.mkdirSync(out, { recursive: true });

const fixtures = [
  { id: "negative-control-running-rise", note: "a transform-only animation; the sampler must stay suppressed", html: '<div id="t" style="height:20px;background:#ccc">q</div><div id="n" style="height:20px;background:#eee">n</div>', act: "document.getElementById('t').animate([{transform:'translateY(0)'},{transform:'translateY(5.39px)'}],{duration:120,easing:'linear'})" },
  { id: "late-static-transform", note: "no animation: a discrete transform arrives on a frame; the sampler counts it", html: '<div id="t" style="height:20px;background:#ccc">q</div><div id="n" style="height:20px;background:#eee">n</div>', act: "document.getElementById('t').style.transform='translateY(5.39px)'" },
  { id: "real-layout", note: "a real layout move of the element itself", html: '<div id="t" style="height:20px;background:#ccc">q</div><div id="n" style="height:20px;background:#eee">n</div>', act: "document.getElementById('t').style.marginTop='5.39px'" },
  { id: "moved-ancestor", note: "a real layout move of an ancestor, with the element unchanged", html: '<div id="a"><div id="t" style="height:20px;background:#ccc">q</div></div><div id="n" style="height:20px;background:#eee">n</div>', act: "document.getElementById('a').style.paddingTop='6px'" },
  { id: "mixed", note: "a real layout move and a discrete transform in the same frame", html: '<div id="t" style="height:20px;background:#ccc">q</div><div id="n" style="height:20px;background:#eee">n</div>', act: "document.getElementById('t').style.marginTop='6px';document.getElementById('t').style.transform='translateY(3px)'" },
  { id: "suppressed-real-layout", note: "a real layout move while another element runs a geometry animation: the sampler stays suppressed", html: '<div data-ouro="other" id="o" style="height:10px;width:10px;background:#9cf"></div><div id="t" style="height:20px;background:#ccc">q</div>', act: "document.getElementById('o').animate([{transform:'translateX(0)'},{transform:'translateX(30px)'}],{duration:400,easing:'linear'});document.getElementById('t').style.marginTop='6px'" },
  { id: "finished-fill-then-layout", note: "a finished fill-forwards animation still pins the transform; a real layout move follows", html: '<div id="t" style="height:20px;background:#ccc">q</div><div id="n" style="height:20px;background:#eee">n</div>', act: "const a=document.getElementById('t').animate([{transform:'translateY(0)'},{transform:'translateY(5.39px)'}],{duration:30,fill:'forwards'});a.finished.then(()=>{document.getElementById('t').style.marginTop='6px'})" },
  { id: "clipped-real-layout", note: "a real layout move inside an overflow clip; boot reads boxes, snaps read visibleBoxes", html: '<div id="c" style="height:30px;overflow:hidden"><div id="t" style="height:20px;background:#ccc">q</div></div><div id="n" style="height:20px;background:#eee">n</div>', act: "document.getElementById('t').style.marginTop='6px'" },
];

async function runEngine(name, type) {
  const browser = await launchBrowser(type);
  const results = [];
  try {
    for (const fixture of fixtures) {
      const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
      await page.setContent(`<body style="margin:0;font:14px sans-serif">${fixture.html}</body>`);
      await page.addScriptTag({ content: feelProbeScript(root) });
      const run = await page.evaluate(async ({ act }) => {
        const target = () => document.getElementById("t");
        const rectOf = (element) => {
          const r = element.getBoundingClientRect();
          return { x: r.x, y: r.y, width: r.width, height: r.height };
        };
        const chain = () => {
          const nodes = [];
          for (let node = target(); node && node !== document.documentElement; node = node.parentElement) nodes.push(node);
          return nodes;
        };
        const visibleOf = (rect) => {
          let [l, t, r, b] = [0, 0, window.innerWidth, window.innerHeight];
          for (let node = target().parentElement; node; node = node.parentElement) {
            const style = getComputedStyle(node);
            if (style.overflowX === "visible" && style.overflowY === "visible") continue;
            const box = node.getBoundingClientRect();
            [l, t, r, b] = [Math.max(l, box.left), Math.max(t, box.top), Math.min(r, box.right), Math.min(b, box.bottom)];
          }
          const x0 = Math.max(rect.x, l), y0 = Math.max(rect.y, t), x1 = Math.min(rect.x + rect.width, r), y1 = Math.min(rect.y + rect.height, b);
          return { x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0) };
        };
        const read = () => {
          const element = target();
          if (!element) return { missing: true };
          const rect = rectOf(element);
          const nodes = chain();
          const transformed = nodes.filter((node) => {
            const s = getComputedStyle(node);
            return s.transform !== "none" || s.translate !== "none" || s.scale !== "none" || s.rotate !== "none";
          });
          const animations = nodes.reduce((sum, node) => sum + node.getAnimations().length, 0);
          let offsetY = 0, offsetX = 0;
          for (let node = element; node; node = node.offsetParent) {
            offsetY += node.offsetTop;
            offsetX += node.offsetLeft;
          }
          const neighbour = document.getElementById("n");
          const witness = { rect, visible: visibleOf(rect), animations, transformedNodes: transformed.length, offsetX, offsetY, neighbourY: neighbour ? rectOf(neighbour).y : null, neutral: null, neutralWhy: "" };
          if (transformed.length === 0) {
            witness.neutral = rect;
            witness.neutralWhy = "no transform in the chain: the rect is the layout box";
          } else if (animations > 0) {
            witness.neutralWhy = "an animation is attached to the chain, so an inline override cannot undo it: no independent fractional layout witness";
          } else {
            const saved = transformed.map((node) => node.getAttribute("style"));
            for (const node of transformed) node.style.cssText += ";transform:none!important;translate:none!important;scale:none!important;rotate:none!important";
            const still = nodes.some((node) => {
              const s = getComputedStyle(node);
              return s.transform !== "none" || s.translate !== "none" || s.scale !== "none" || s.rotate !== "none";
            });
            const neutral = rectOf(element);
            transformed.forEach((node, i) => (saved[i] === null ? node.removeAttribute("style") : node.setAttribute("style", saved[i])));
            if (still) witness.neutralWhy = "the override did not take effect: unknown";
            else {
              witness.neutral = neutral;
              witness.neutralWhy = "transforms neutralised inline for one synchronous read, then restored";
            }
          }
          return witness;
        };
        const frames = [];
        const watch = window.ouroFeelLayoutStability({
          painted: () => new Promise((resolve) => requestAnimationFrame(() => resolve())),
          quietly: (fn) => {
            const value = fn();
            frames.push(read());
            return value;
          },
        });
        await watch.ready();
        const wait = async (n) => { for (let i = 0; i < n; i++) await new Promise((r) => requestAnimationFrame(r)); };
        await wait(4);
        const actedAfterFrame = frames.length;
        // eslint-disable-next-line no-new-func
        new Function(act)();
        await wait(14);
        const result = watch.stop();
        return { frames, actedAfterFrame, result };
      }, { act: fixture.act });
      await page.close();

      const eps = 0.02;
      const pairs = [];
      for (let i = 1; i < run.frames.length; i++) {
        const [a, b] = [run.frames[i - 1], run.frames[i]];
        if (a.missing || b.missing) continue;
        const dRect = b.rect.y - a.rect.y;
        const dVisible = b.visible.y - a.visible.y;
        const dOffset = b.offsetY - a.offsetY;
        const dNeighbour = a.neighbourY === null ? null : b.neighbourY - a.neighbourY;
        const dNeutral = a.neutral && b.neutral ? b.neutral.y - a.neutral.y : null;
        if (Math.abs(dRect) < eps && Math.abs(dVisible) < eps && Math.abs(dOffset) < 1 && !(dNeutral && Math.abs(dNeutral) >= eps)) continue;
        let cause;
        if (dNeutral !== null) {
          if (Math.abs(dNeutral) < eps) cause = "pure-rise: the layout box did not move";
          else if (Math.abs(dNeutral - dRect) < eps) cause = "real-layout: the layout box moved by the rect's amount";
          else cause = "mixed: the layout box and the rect both moved, by different amounts";
        } else if (Math.abs(dOffset) >= 1 && Math.abs(dOffset - dRect) < 1) cause = "real-layout (coarse, whole pixels): offset geometry moved with the rect; fractional witness unavailable";
        else if (Math.abs(dRect) >= 2 && dOffset === 0) cause = "unknown: offset geometry (whole pixels) did not move, but a fraction of layout motion cannot be excluded";
        else cause = "unknown: no independent layout witness for this pair";
        pairs.push({ frame: i + 1, dRect, dVisible, dOffset, dNeighbour, dNeutral, animations: [a.animations, b.animations], neutralWhy: [a.neutralWhy, b.neutralWhy], cause });
      }
      const boot = run.result.details.filter((d) => d.measure === "bootGeometryJumps" || d.measure === "postSettleSnaps");
      results.push({
        engine: name,
        fixture: fixture.id,
        note: fixture.note,
        actedAfterFrame: run.actedAfterFrame,
        measures: run.result.measures,
        unmeasured: run.result.unmeasured ?? null,
        samplerFindings: run.result.details.map((d) => ({ measure: d.measure, element: d.element, frame: d.frame, valuePx: d.valuePx, before: d.before, after: d.after })),
        samplerBootFindings: boot.length,
        samplerBoxesMatchWitness: boot.map((d) => {
          const [a, b] = [run.frames[d.frame - 2], run.frames[d.frame - 1]];
          const same = (box, w) => !!box && !!w && ["x", "y", "width", "height"].every((k) => Math.abs(box[k] - w.rect[k]) < 0.01);
          return { measure: d.measure, element: d.element, before: same(d.before, a), after: same(d.after, b) };
        }),
        pairs,
        frames: run.frames,
      });
    }
  } finally {
    await browser.close();
  }
  return results;
}

const all = [];
for (const [name, type] of [["chromium", chromium], ["webkit", webkit]]) {
  try {
    all.push(...(await runEngine(name, type)));
  } catch (error) {
    all.push({ engine: name, error: String(error?.stack ?? error) });
  }
}
fs.writeFileSync(`${out}/witness.json`, JSON.stringify(all, null, 1));
const lines = ["# #6833 witness probe", ""];
for (const r of all) {
  if (r.error) { lines.push(`## ${r.engine}: ERROR ${r.error}`, ""); continue; }
  lines.push(`## ${r.engine} / ${r.fixture}`, r.note, `- sampler boot/snap findings: ${r.samplerBootFindings}; measures: ${JSON.stringify(r.measures)}`, `- sampler boxes equal the witness rect at the same frames: ${JSON.stringify(r.samplerBoxesMatchWitness)}`);
  for (const p of r.pairs) lines.push(`- frame ${p.frame}: dRect ${p.dRect.toFixed(3)} dVisible ${p.dVisible.toFixed(3)} dOffset ${p.dOffset} dNeutral ${p.dNeutral === null ? "n/a" : p.dNeutral.toFixed(3)} dNeighbour ${p.dNeighbour === null ? "n/a" : p.dNeighbour.toFixed(3)} anim ${p.animations} => ${p.cause}`);
  lines.push("");
}
fs.writeFileSync(`${out}/summary.md`, lines.join("\n"));
console.log(lines.join("\n"));
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
