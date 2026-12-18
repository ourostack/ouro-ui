// Diagnostic for #6833: the QueueDock's InAConversation boot moved 5.39 px at about 308 ms in WebKit.
// Records, on the page's one performance.now() clock and per animation frame, the dock, the block before it, that block's parts,
// the spinner, every running animation, the panel's own height variable, and when each font face loaded.
// node feel/probe-6833.mts --out .tmp/feel/probe-6833 [--runs 12]
// It measures only and never retries. A missing frame, a setup error or a run that could not be measured is written down as such,
// the trace is kept whatever happens, and the exit code is 1 unless every run was measured and the dock never moved.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { launchBrowser } from "../scripts/chromium-launch.mjs";
import { buildAll, work } from "./engines.mts";
import { serveWithProbe } from "./service.mts";

const { values } = parseArgs({ options: { out: { type: "string", default: join(work, "probe-6833") }, runs: { type: "string", default: "12" }, story: { type: "string", default: "queue-dock/InAConversation" } } });
const runs = Number(values.runs);
if (!Number.isInteger(runs) || runs < 1 || runs > 50) throw new Error("--runs must be an integer from 1 to 50.");
const out = resolve(values.out);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

/** Installed before any page script: samples every animation frame from when the dock first exists until 2 s later. */
function recorder(): void {
  type Box = { x: number; y: number; w: number; h: number };
  const GAP_MS = 25;
  const log: Record<string, unknown> = { frames: [], fonts: [], fontEvents: [], notes: [] };
  (window as unknown as { __qd: unknown }).__qd = log;
  const box = (element: Element | null | undefined): Box | null => {
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    return { x: rect.x, y: rect.y, w: rect.width, h: rect.height };
  };
  const name = (element: Element): string => {
    const part = element.getAttribute("data-ouro-part");
    const ouro = element.getAttribute("data-ouro");
    return `${element.tagName.toLowerCase()}${ouro ? `[${ouro}]` : ""}${part ? `:${part}` : ""}${element.hasAttribute("data-ouro-collapsible-panel") ? "[panel]" : ""}`;
  };
  const faces = (): { family: string; status: string }[] => [...document.fonts].map((face) => ({ family: face.family, status: face.status }));
  const t0 = performance.now();
  log.timeOrigin = performance.timeOrigin;
  log.startedAt = t0;
  const fontsEvent = (type: string) => (event: Event) => log.fontEvents instanceof Array && log.fontEvents.push({ t: performance.now(), type, faces: (event as FontFaceSetLoadEvent).fontfaces?.map((face) => `${face.family}:${face.status}`) ?? [] });
  document.fonts.addEventListener("loading", fontsEvent("loading"));
  document.fonts.addEventListener("loadingdone", fontsEvent("loadingdone"));
  document.fonts.addEventListener("loadingerror", fontsEvent("loadingerror"));
  void document.fonts.ready.then(() => { log.fontsReadyAt = performance.now(); });
  let first: number | undefined;
  let last: number | undefined;
  const sample = (now: number) => {
    const dock = document.querySelector("[data-ouro='queue-dock']");
    if (dock && first === undefined) {
      first = now;
      log.firstDockAt = now;
      log.firstDockFonts = faces();
    }
    if (first !== undefined && now - first > 2000) {
      log.stoppedAt = now;
      return;
    }
    if (dock && first !== undefined) {
      const block = dock.previousElementSibling && dock.previousElementSibling.matches("[data-ouro='thinking-block']") ? dock.previousElementSibling : document.querySelector("[data-ouro='thinking-block']");
      const parts: Record<string, Box | null> = {};
      if (block) for (const element of [block, ...block.querySelectorAll("*")]) {
        const key = name(element);
        if (element === block || element.hasAttribute("data-ouro") || element.hasAttribute("data-ouro-part") || element.hasAttribute("data-ouro-collapsible-panel") || element.tagName === "P") parts[key + (parts[key] ? `#${[...(element.parentElement?.children ?? [])].indexOf(element)}` : "")] = box(element);
      }
      const panel = block?.querySelector("[data-ouro-collapsible-panel]") as HTMLElement | null | undefined;
      const spinner = block?.querySelector("[data-ouro='spinner']");
      const frame = {
        t: now,
        dtMs: last === undefined ? null : now - last,
        gap: last !== undefined && now - last > GAP_MS,
        dock: box(dock),
        composer: box(document.querySelector("[data-ouro='composer']")),
        block: parts,
        spinner: box(spinner),
        panelHeightVar: panel ? getComputedStyle(panel).getPropertyValue("--collapsible-panel-height") : null,
        panelStyleAttr: panel?.getAttribute("style") ?? null,
        panelHidden: panel?.hidden ?? null,
        animations: document.getAnimations().map((animation) => ({
          target: animation.effect instanceof KeyframeEffect && animation.effect.target ? name(animation.effect.target) : null,
          kind: (animation as CSSAnimation).animationName ?? (animation as CSSTransition).transitionProperty ?? animation.constructor.name,
          state: animation.playState,
          currentTime: animation.currentTime === null ? null : Number(animation.currentTime),
          pending: animation.pending,
        })),
        fonts: faces(),
      };
      (log.frames as unknown[]).push(frame);
      last = now;
    }
    requestAnimationFrame(sample);
  };
  requestAnimationFrame(sample);
}

type Frame = { t: number; gap: boolean; dock: { y: number } | null };
type PageLog = { frames: Frame[]; firstDockAt?: number; stoppedAt?: number; fontEvents: unknown[]; fonts: unknown[]; fontsReadyAt?: number };
interface Entry { run: number; measured: boolean; setupError?: string; engineVersion?: string; boot?: unknown; page?: PageLog; frameCount: number; gaps: number; dockMoves: { atMs: number; from: number; to: number }[]; }

const entries: Entry[] = [];
const probe = await buildAll();
const playwright = await import("playwright");
let setupError: string | undefined;
let version = "";
try {
  for (let run = 1; run <= runs; run++) {
    const entry: Entry = { run, measured: false, frameCount: 0, gaps: 0, dockMoves: [] };
    entries.push(entry);
    let browser: Awaited<ReturnType<typeof launchBrowser>> | undefined;
    const service = await serveWithProbe(join(work, "page"), probe);
    try {
      browser = await launchBrowser(playwright.webkit);
      entry.engineVersion = version = browser.version();
      const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
      await page.addInitScript(recorder);
      await Promise.all([service.hello(), page.goto(`${service.url}stability.html`)]);
      const reply = await service.send({ type: "call", name: "boot", args: [values.story] });
      if (!reply.ok) throw new Error(`boot: ${reply.error}`);
      entry.boot = reply.value;
      let truncated: string | undefined;
      await page.waitForFunction(() => (window as unknown as { __qd: { stoppedAt?: number } }).__qd.stoppedAt !== undefined, undefined, { timeout: 8000 }).catch((error) => {
        truncated = `The recorder's stop marker never arrived: ${String(error).split("\n")[0]}`;
      });
      const log = (await page.evaluate(() => (window as unknown as { __qd: unknown }).__qd)) as PageLog;
      entry.page = log;
      entry.frameCount = log.frames.length;
      entry.gaps = log.frames.filter((frame) => frame.gap).length;
      for (let i = 1; i < log.frames.length; i++) {
        const from = log.frames[i - 1]!.dock?.y;
        const to = log.frames[i]!.dock?.y;
        if (from !== undefined && to !== undefined && Math.abs(to - from) > 0.01) entry.dockMoves.push({ atMs: log.frames[i]!.t - (log.firstDockAt ?? 0), from, to });
      }
      const withoutBlock = log.frames.filter((frame) => Object.keys((frame as unknown as { block: object }).block).length === 0).length;
      const problems = [
        truncated,
        log.firstDockAt === undefined ? "The dock never appeared." : undefined,
        log.frames.length < 2 ? `Only ${log.frames.length} frame(s) were recorded with the dock present.` : undefined,
        log.frames.length > 0 && withoutBlock === log.frames.length ? "No ThinkingBlock was found in any frame." : undefined,
        withoutBlock > 0 && withoutBlock < log.frames.length ? `${withoutBlock} frame(s) had no ThinkingBlock.` : undefined,
      ].filter((problem) => problem !== undefined);
      entry.measured = problems.length === 0;
      if (!entry.measured) entry.setupError = problems.join(" ");
    } catch (error) {
      entry.setupError = String(error);
    } finally {
      service.close();
      await browser?.close().catch(() => undefined);
    }
    writeFileSync(join(out, `run-${String(run).padStart(2, "0")}.json`), `${JSON.stringify(entry, null, 2)}\n`);
  }
} catch (error) {
  setupError = String(error);
}

const moved = entries.filter((entry) => entry.dockMoves.length > 0);
const unmeasured = entries.filter((entry) => !entry.measured);
const pass = setupError === undefined && entries.length === runs && unmeasured.length === 0 && moved.length === 0;
const md = [
  `## #6833 QueueDock probe (WebKit ${version || "unknown"}, ${values.story}): ${pass ? "no dock move recorded" : "not clean"}`,
  "",
  `${entries.length} of ${runs} runs started, ${entries.length - unmeasured.length} measured, ${unmeasured.length} unmeasured, ${moved.length} with the dock moving after its first frame.`,
  ...(setupError ? [`- Setup error: ${setupError}`] : []),
  ...unmeasured.map((entry) => `- Run ${entry.run} unmeasured: ${entry.setupError ?? "no reason recorded"}`),
  ...entries.filter((entry) => entry.gaps > 0).map((entry) => `- Run ${entry.run}: ${entry.gaps} frame gap(s) over 25 ms among ${entry.frameCount} frames.`),
  ...moved.flatMap((entry) => entry.dockMoves.map((move) => `- Run ${entry.run}: dock y ${move.from} to ${move.to} at ${move.atMs.toFixed(0)} ms after it first existed.`)),
  "",
  "Per-frame dock, block parts, spinner, animations, panel height variable and font events are in run-NN.json on the same performance.now() clock.",
].join("\n");
writeFileSync(join(out, "probe-6833.md"), `${md}\n`);
writeFileSync(join(out, "probe-6833.json"), `${JSON.stringify({ pass, setupError, runs, entries: entries.map(({ page, boot, ...rest }) => rest) }, null, 2)}\n`);
if (process.env.GITHUB_STEP_SUMMARY) writeFileSync(process.env.GITHUB_STEP_SUMMARY, `${md}\n`, { flag: "a" });
console.log(md);
process.exitCode = pass ? 0 : 1;
