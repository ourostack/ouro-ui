/* global window, document, requestAnimationFrame, getComputedStyle */
import fs from "node:fs";
import { fileURLToPath, URL } from "node:url";
import { chromium, webkit } from "playwright";
import { feelProbeScript } from "./registry.mts";
import { launchBrowser } from "./chromium-launch.mjs";

// Diagnostic for #6833. Fixtures only. The unchanged layout sampler judges each fixture twice, in fresh pages: with no
// observation, and with a non-mutating observation read in the same synchronous step as every sampled frame. The observation
// reads the target's computed translation (one supported translation, on the target alone) and subtracts it from the signed
// fractional rect to give a layout position. It sets no style, never infers layout from a missing animation, and keeps every
// unsupported, incoherent or offset-only pair unknown. It changes no rule, threshold or gate, never fails, and reports to the
// step summary and an artifact. The watched (rebased) baseline is not exercised: this is boot-only.
const root = fileURLToPath(new URL("..", import.meta.url));
const out = process.env.WITNESS_OUT ?? ".tmp/probe6833t";
fs.mkdirSync(out, { recursive: true });

const PAIR = '<div id="t" style="height:20px;background:#ccc">q</div><div id="n" style="height:20px;background:#eee">n</div>';
const el = (id) => `document.getElementById('${id}')`;
const rise = (px, opts) => `${el("t")}.animate([{transform:'translateY(0)'},{transform:'translateY(${px}px)'}],${opts})`;
const fixtures = [
  { id: "static-rise-up", note: "discrete transform, upward, the original dock's sign", html: PAIR, act: `${el("t")}.style.transform='translateY(-5.392px)'`, expect: { lay: 0, tr: -5.392 } },
  { id: "static-drop-down", note: "discrete transform, downward", html: PAIR, act: `${el("t")}.style.transform='translateY(5.39px)'`, expect: { lay: 0, tr: 5.39 } },
  { id: "translate-property", note: "the individual translate property, upward", html: PAIR, act: `${el("t")}.style.translate='0 -5.392px'`, expect: { lay: 0, tr: -5.392 } },
  { id: "running-rise-up", note: "an upward transform animation that runs for several frames and then holds", html: PAIR, act: rise(-5.392, "{duration:200,easing:'linear',fill:'forwards'}"), expect: { lay: 0, tr: -5.392 } },
  { id: "finished-fill-up", note: "an upward transform animation that finishes at once and holds by fill", html: PAIR, act: rise(-5.392, "{duration:30,fill:'forwards'}"), expect: { lay: 0, tr: -5.392 } },
  { id: "finished-fill-then-layout", note: "a held fill, then a real layout move of 6px", html: PAIR, act: `const a=${rise(-5.392, "{duration:30,fill:'forwards'}")};a.finished.then(()=>{${el("t")}.style.marginTop='6px'})`, expect: { lay: 6, tr: -5.392 } },
  { id: "real-layout-up", note: "real layout, upward by 5.392", html: PAIR.replace('id="t" style="', 'id="t" style="margin-top:10px;'), act: `${el("t")}.style.marginTop='4.608px'`, expect: { lay: -5.392, tr: 0 } },
  { id: "real-layout-down", note: "real layout, downward", html: PAIR, act: `${el("t")}.style.marginTop='5.39px'`, expect: { lay: 5.39, tr: 0 } },
  { id: "mixed-fractional", note: "real layout 6.25 and a discrete translation of -2.75 in the same frame", html: PAIR, act: `${el("t")}.style.marginTop='6.25px';${el("t")}.style.transform='translateY(-2.75px)'`, expect: { lay: 6.25, tr: -2.75 } },
  { id: "running-plus-layout", note: "a running translation and a real 6px layout move on the same element", html: PAIR, act: `${rise(-5.392, "{duration:200,easing:'linear',fill:'forwards'}")};${el("t")}.style.marginTop='6px'`, expect: { lay: 6, tr: -5.392 } },
  { id: "moved-ancestor", note: "a real layout move of an untransformed ancestor", html: `<div id="a">${PAIR}</div>`, act: `${el("a")}.style.paddingTop='6px'`, expect: { lay: 6, tr: 0 } },
  { id: "partially-clipped-rise", note: "a target partly outside an overflow clip, upward transform", html: '<div id="c" style="height:30px;overflow:hidden"><div id="t" style="height:20px;margin-top:18px;background:#ccc">q</div></div><div id="n" style="height:20px;background:#eee">n</div>', act: `${el("t")}.style.transform='translateY(-5.392px)'`, expect: { lay: 0, tr: -5.392 } },
  { id: "partially-clipped-layout", note: "a target partly outside an overflow clip, real upward layout move", html: '<div id="c" style="height:30px;overflow:hidden"><div id="t" style="height:20px;margin-top:18px;background:#ccc">q</div></div><div id="n" style="height:20px;background:#eee">n</div>', act: `${el("t")}.style.marginTop='12.608px'`, expect: { lay: -5.392, tr: 0 } },
  { id: "decoy-identity", note: "two look-alike siblings; only #u moves, and the observation reads #u", html: '<div id="t" style="height:20px;background:#ccc">q</div><div id="u" style="height:20px;background:#ccc">q</div><div id="n" style="height:20px;background:#eee">n</div>', target: "u", act: `${el("u")}.style.transform='translateY(-5.392px)'`, expect: { lay: 0, tr: -5.392 } },
  { id: "unsupported-rotate", note: "a rotation is not a single translation", html: PAIR, act: `${el("t")}.style.transform='rotate(2deg)'`, expect: "unknown" },
  { id: "unsupported-two-translations", note: "transform and the translate property together", html: PAIR, act: `${el("t")}.style.transform='translateY(-5px)';${el("t")}.style.translate='0 -2px'`, expect: "unknown" },
  { id: "unsupported-ancestor-transform", note: "the transform sits on an ancestor, not the target", html: `<div id="a">${PAIR}</div>`, act: `${el("a")}.style.transform='translateY(-5.392px)'`, expect: "unknown" },
  { id: "incoherent-neighbour", note: "the target's translation says layout held while the untransformed neighbour moved", html: PAIR, act: `${el("t")}.style.transform='translateY(-5.392px)';${el("n")}.style.marginTop='6px'`, expect: "unknown" },
];

async function runOne(browser, fixture, observe) {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  try {
    await page.setContent(`<body style="margin:0;font:14px sans-serif">${fixture.html}</body>`);
    await page.addScriptTag({ content: feelProbeScript(root) });
    return await page.evaluate(async ({ act, target, observe }) => {
      const rectOf = (node) => {
        const r = node.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      };
      const near = (a, b) => Math.abs(a - b) < 1e-6;
      const parseTranslation = (style) => {
        // The one supported shape: exactly one of `transform` and `translate`, a pure 2D translation.
        const { transform, translate, scale, rotate } = style;
        if (scale !== "none" || rotate !== "none") return { why: "scale or rotate is set" };
        const hasTransform = transform !== "none";
        const hasTranslate = translate !== "none";
        if (hasTransform && hasTranslate) return { why: "transform and translate are both set" };
        if (hasTranslate) {
          const parts = translate.split(/\s+/).map(parseFloat);
          if (parts.length > 2 && parts[2] !== 0) return { why: "translate has a z component" };
          return { tx: parts[0] || 0, ty: parts[1] || 0 };
        }
        if (!hasTransform) return { tx: 0, ty: 0 };
        const m = /^matrix\((.+)\)$/.exec(transform);
        if (m) {
          const v = m[1].split(",").map(parseFloat);
          return near(v[0], 1) && near(v[1], 0) && near(v[2], 0) && near(v[3], 1) ? { tx: v[4], ty: v[5] } : { why: "transform is not a pure translation" };
        }
        const m3 = /^matrix3d\((.+)\)$/.exec(transform);
        if (m3) {
          const v = m3[1].split(",").map(parseFloat);
          const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
          return identity.every((w, i) => near(v[i], w)) && near(v[11], 0) && near(v[15], 1) && near(v[14], 0) ? { tx: v[12], ty: v[13] } : { why: "transform is not a pure translation" };
        }
        return { why: "transform is not a matrix" };
      };
      const read = () => {
        const node = document.getElementById(target);
        if (!node) return { missing: true };
        const rect = rectOf(node);
        const witness = { rect, tx: null, ty: null, why: "", animations: node.getAnimations().length };
        for (let a = node.parentElement; a && a !== document.documentElement; a = a.parentElement) {
          const s = getComputedStyle(a);
          if (s.transform !== "none" || s.translate !== "none" || s.scale !== "none" || s.rotate !== "none" || s.perspective !== "none") {
            witness.why = "an ancestor has a transform: not a single translation on the target";
            break;
          }
        }
        if (!witness.why) {
          const parsed = parseTranslation(getComputedStyle(node));
          if (parsed.why) witness.why = parsed.why;
          else {
            witness.tx = parsed.tx;
            witness.ty = parsed.ty;
          }
        }
        let offsetY = 0;
        for (let n = node; n; n = n.offsetParent) offsetY += n.offsetTop;
        witness.offsetY = offsetY;
        const neighbour = document.getElementById("n");
        witness.neighbourY = neighbour && target !== "n" ? rectOf(neighbour).y : null;
        const decoy = document.getElementById("t");
        witness.decoyY = decoy && target !== "t" ? rectOf(decoy).y : null;
        return witness;
      };
      const frames = [];
      const watch = window.ouroFeelLayoutStability({
        painted: () => new Promise((resolve) => requestAnimationFrame(() => resolve())),
        quietly: (fn) => {
          const value = fn();
          if (observe) frames.push(read());
          return value;
        },
      });
      await watch.ready();
      const wait = async (n) => { for (let i = 0; i < n; i++) await new Promise((r) => requestAnimationFrame(r)); };
      await wait(4);
      // eslint-disable-next-line no-new-func
      new Function(act)();
      await wait(20);
      const result = watch.stop();
      return { frames, result };
    }, { act: fixture.act, target: fixture.target ?? "t", observe });
  } finally {
    await page.close();
  }
}

const eps = 0.02;
function judge(frames) {
  const pairs = [];
  for (let i = 1; i < frames.length; i++) {
    const [a, b] = [frames[i - 1], frames[i]];
    if (a.missing || b.missing) continue;
    const dRect = b.rect.y - a.rect.y;
    const dOffset = b.offsetY - a.offsetY;
    const dNeighbour = a.neighbourY === null ? null : b.neighbourY - a.neighbourY;
    let dT = null, dLay = null, verdict;
    if (a.ty === null || b.ty === null) verdict = `unknown: ${a.why || b.why}`;
    else {
      dT = b.ty - a.ty;
      dLay = dRect - dT;
      if (Math.abs(dLay - dOffset) > 1.0 + eps) verdict = "unknown: incoherent, the whole-pixel offset chain disagrees with the layout position";
      else if (dNeighbour !== null && Math.abs(dLay - dNeighbour) > 0.05) verdict = "unknown: incoherent, the untransformed neighbour moved differently";
      else if (Math.abs(dLay) < eps && Math.abs(dT) < eps) verdict = "none: neither moved";
      else if (Math.abs(dLay) < eps) verdict = "pure-rise: the translation moved and the layout position did not";
      else if (Math.abs(dT) < eps) verdict = "real-layout: the layout position moved and the translation did not";
      else verdict = "mixed: the layout position and the translation both moved";
    }
    if (Math.abs(dRect) < eps && Math.abs(dLay ?? 0) < eps && Math.abs(dT ?? 0) < eps && !verdict.startsWith("unknown")) continue;
    if (Math.abs(dRect) < eps && verdict.startsWith("unknown") && Math.abs(dOffset) < 1) continue;
    pairs.push({ frame: i + 1, dRect, dT, dLay, dOffset, dNeighbour, animations: [a.animations, b.animations], verdict });
  }
  const first = frames.find((f) => !f.missing && f.ty !== null);
  const last = [...frames].reverse().find((f) => !f.missing && f.ty !== null);
  const net = first && last ? { lay: last.rect.y - last.ty - (first.rect.y - first.ty), tr: last.ty - first.ty } : null;
  return { pairs, net };
}

async function runEngine(name, type) {
  const browser = await launchBrowser(type);
  const results = [];
  try {
    for (const fixture of fixtures) {
      const off = await runOne(browser, fixture, false);
      const on = await runOne(browser, fixture, true);
      const key = (d) => `${d.measure}|${d.element}`;
      const exact = (d) => `${key(d)}|${d.frame}|${d.valuePx}`;
      const offKeys = off.result.details.map(key).sort();
      const onKeys = on.result.details.map(key).sort();
      const { pairs, net } = judge(on.frames);
      const tid = fixture.target ?? "t";
      let expectationHeld;
      if (fixture.expect === "unknown") expectationHeld = pairs.length > 0 && pairs.every((p) => p.verdict.startsWith("unknown")) && !pairs.some((p) => p.verdict.startsWith("pure") || p.verdict.startsWith("real") || p.verdict.startsWith("mixed"));
      else expectationHeld = !!net && Math.abs(net.lay - fixture.expect.lay) < 0.05 && Math.abs(net.tr - fixture.expect.tr) < 0.05 && !pairs.some((p) => p.verdict.startsWith("unknown"));
      const boot = on.result.details.filter((d) => d.measure === "bootGeometryJumps");
      results.push({
        engine: name,
        fixture: fixture.id,
        note: fixture.note,
        expect: fixture.expect,
        net,
        expectationHeld,
        samplerOff: { measures: off.result.measures, findings: off.result.details.map((d) => ({ measure: d.measure, element: d.element, frame: d.frame, valuePx: d.valuePx })) },
        samplerOn: { measures: on.result.measures, findings: on.result.details.map((d) => ({ measure: d.measure, element: d.element, frame: d.frame, valuePx: d.valuePx })) },
        samplerSameMeasures: JSON.stringify(off.result.measures) === JSON.stringify(on.result.measures),
        samplerSameFindingsIgnoringFrame: JSON.stringify(offKeys) === JSON.stringify(onKeys),
        samplerSameFindingsExact: JSON.stringify(off.result.details.map(exact).sort()) === JSON.stringify(on.result.details.map(exact).sort()),
        targetFindingElements: boot.map((d) => d.element),
        boxMatchesTarget: boot.map((d) => {
          const [a, b] = [on.frames[d.frame - 2], on.frames[d.frame - 1]];
          const same = (box, w) => !!box && !!w && !w.missing && ["x", "y", "width", "height"].every((k) => Math.abs(box[k] - w.rect[k]) < 0.01);
          return { element: d.element, isTarget: d.element.includes(`#${tid}:`) || d.element.endsWith(`#${tid}`), before: same(d.before, a), after: same(d.after, b) };
        }),
        pairs,
        frames: on.frames,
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
fs.writeFileSync(`${out}/translation.json`, JSON.stringify(all, null, 1));
const f = (v) => (v === null || v === undefined ? "n/a" : v.toFixed(3));
const lines = ["# #6833 translation witness probe", "", "Boot only: no watched (rebased) baseline was exercised.", ""];
for (const r of all) {
  if (r.error) { lines.push(`## ${r.engine}: ERROR ${r.error}`, ""); continue; }
  lines.push(`## ${r.engine} / ${r.fixture}`, r.note,
    `- expectation ${JSON.stringify(r.expect)} held: ${r.expectationHeld}; net layout ${f(r.net?.lay)}, net translation ${f(r.net?.tr)}`,
    `- sampler off vs on: same measures ${r.samplerSameMeasures}, same findings ignoring frame ${r.samplerSameFindingsIgnoringFrame}, exact ${r.samplerSameFindingsExact}; off ${JSON.stringify(r.samplerOff.measures)}; on ${JSON.stringify(r.samplerOn.measures)}`,
    `- sampler finding elements (on): ${JSON.stringify(r.targetFindingElements)}; boxes vs observed target rect: ${JSON.stringify(r.boxMatchesTarget)}`);
  for (const p of r.pairs) lines.push(`- frame ${p.frame}: dRect ${f(p.dRect)} dTranslation ${f(p.dT)} dLayout ${f(p.dLay)} dOffset ${p.dOffset} dNeighbour ${f(p.dNeighbour)} anim ${p.animations} => ${p.verdict}`);
  lines.push("");
}
fs.writeFileSync(`${out}/summary.md`, lines.join("\n"));
console.log(lines.join("\n"));
if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
