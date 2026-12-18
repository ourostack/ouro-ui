import { readFileSync, writeFileSync } from "node:fs";

const motion = "feel/probe/motion.ts";
const fixture = "feel/fixture/motion.tsx";
const list = "registry/ouro/components/ouro/message/message-list.tsx";
const insert = (path, needle, more) => {
  const source = readFileSync(path, "utf8");
  if (source.split(needle).length !== 2) throw Error(`${path}: expected one ${needle}`);
  writeFileSync(path, source.replace(needle, () => needle + "\n" + more));
};

insert(motion, "export function createMotionProbe(options: MotionOptions) {", `
  const trace = { counts: {}, events: [], judgments: [], endings: [] };
  globalThis.__induced = false;
  const starts = new WeakMap();
  const identify = e => {
    if (!(e instanceof Element)) return null;
    const c = e.closest("[data-ouro-control], [data-test-harness]") ?? e;
    return [c.closest("article")?.id, c.getAttribute("data-ouro-control"), c.getAttribute("data-ouro-part"), c.tagName, c.getAttribute("data-test-harness") !== null ? c.textContent : null].filter(Boolean).join(":");
  };
  globalThis.__scrollCount = key => { trace.counts[key] = (trace.counts[key] ?? 0) + 1; };
  globalThis.__scrollEvent = (what, element, fields) => {
    trace.events.push({ at: performance.now(), what, target: identify(element), ...fields });
  };
  const watch = event => globalThis.__scrollEvent(event.type, event.target,
    event.type === "keydown" ? { key: event.key } : event.type === "wheel" ? { y: event.deltaY } : {});
  const types = ["pointerdown","pointerover","click","keydown","focusin","wheel","scroll","scrollend"];
  for (const type of types) document.addEventListener(type, watch, {passive:true,capture:true});
`);
insert(motion, "settles.set(element, { last: box(element), steps: [], frames: 0, still: 0, released, carried: carried(element), leadMs: 0 });", `
      starts.set(element, { at: performance.now(), eventIndex: trace.events.length, focus: identify(document.activeElement), actionId, released });
`);
insert(motion, "const path = settle.steps.reduce((sum, step) => sum + step.px, 0);", `
    if (path >= 0.01) trace.endings.push({element:name(element),end,path,start:starts.get(element),at:performance.now(),endIndex:trace.events.length,steps:settle.steps});
`);
insert(motion, "const longFrame = settle.steps.some((step, index) => index > 0 && step.wait > SETTLE_LONG_FRAME_MS);", `
      trace.judgments.push({ element: name(element), path, largest, steps: settle.steps,
        start: starts.get(element), finish: performance.now(), endIndex: trace.events.length,
        longGap: largest.wait > SETTLE_LONG_FRAME_MS && largest.px / span(largest) / path >= SETTLE_JUMP_SHARE,
        share: largest.px / span(largest) / path, threshold: SETTLE_JUMP_SHARE });
`);
insert(motion, "marks?.disconnect();", `
      for (const type of types) document.removeEventListener(type, watch, true);
      globalThis.__switchTrace = trace;
`);
insert(fixture, 'const result = feel.stopMotion(running.length === 0 && settling.length === 0);', `
    result.trace = globalThis.__switchTrace;
`);
insert(fixture, 'element.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });', `
  globalThis.__scrollEvent?.("sweep-center", element);
`);
insert(fixture, 'if (focus) element.focus();', `
    if (focus) globalThis.__scrollEvent?.("sweep-focus", element);
`);
insert(fixture, 'async aim(target: string, x: number, y: number) {', `
    const control = find(target);
    const row = control?.closest("article")?.id;
    if (row === "theo-3" || row === "mara-3") {
      const following = document.getElementById(row.replace("-3", "-4"));
      if (following?.hasAttribute("data-ouro-settling")) {
        globalThis.__scrollEvent("controlled-press-after-settle", control);
        for (let i = 0; i < 90 && following.hasAttribute("data-ouro-settling"); i++) await frame();
        if (following.hasAttribute("data-ouro-settling")) throw Error("following row never rested");
        await frame();
        await frame();
        await frame();
      }
    }
`);
insert(list, "if (kick !== 0 || push !== 0) {", `
      globalThis.__scrollEvent?.("spring", document.activeElement, { kick, push, scrolled, elapsed, top, finger });
      if (kick === 198 && document.activeElement?.closest("article")?.id === "mara-2" && !globalThis.__induced) {
        globalThis.__induced = true;
        requestAnimationFrame(() => requestAnimationFrame(() => {
          globalThis.__scrollEvent("induced-start", document.activeElement);
          const end = performance.now() + 90;
          while (performance.now() < end) {}
          globalThis.__scrollEvent("induced-end", document.activeElement);
        }));
      }
`);
for (const [needle, purpose] of [
  ['const setTop = (top: number) => {', "setter"],
  ['const nearEnd = () => {', "nearCheck"],
  ['const pay = () => {', "pay"],
  ['const carry = (by: number) => {', "carry"],
  ['const applied = scrollOwn(Math.round(by));', "paid"],
  ['wheelStarts = true;', "wheel"],
  ['scrollAt = performance.now();', "scroll"],
]) insert(list, needle, `      globalThis.__scrollCount?.("${purpose}");`);
if (process.argv[2] === "recovery") {
  for (const [needle, purpose] of [
    ['const shrinking = Math.sign(carried) === -1;', "direction"],
    ['const onInput = () => {', "inputClear"],
    ['    const onFocus = () => {', "focusClear"],
    ['const absorbed = Math.min(slack, Math.max(0, by));', "slackCalculation"],
    ['if (absorbed) {', "slackWrite"],
    ['const sameWay = Math.sign(applied) === heading;', "armingDecision"],
    ['if (Math.abs(applied) >= minimum) {', "armed"],
    ['if (echo && position !== ownTop.current) {', "classify"],
    ['if (feedback === "echo") {', "corrected"],
  ]) insert(list, needle, `      globalThis.__scrollCount?.("${purpose}");`);
}
