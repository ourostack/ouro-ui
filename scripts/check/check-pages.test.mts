import assert from "node:assert/strict";
import { copyFileSync, cpSync, existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";

import { join } from "node:path";
import { describe, test } from "node:test";

import { chromium, type BrowserContext, type Page } from "playwright";
import { check, dealUnits, group, imagesReport, merge, pageClock, pageDeadlineOf, PAUSE_PAINT_ANIMATIONS, placeOf, RESUME_PAINT_ANIMATIONS, settle, turnsOf, UNSETTLED, type Finding, type Gate, type Report } from "../../registry/ouro/check/run.ts";

import { serve } from "../../registry/ouro/check/serve.ts";
import { axe, browser, dir, fixtures, page, quiet, run, scratch, site, two } from "./kit.mts";
import { launchBrowser } from "../chromium-launch.mjs";

// Part of Ouro check's Node side tests; scripts/check.test.mjs runs every file here under Node's coverage.

describe("Ouro check", () => {
  test("dealUnits gives each unit exactly one shard, heaviest first to the lightest, so no shard is more than one page over the mean", () => {
    const weights: Record<string, number> = { "/a": 471, "/b": 382, "/c": 379, "/d": 120, "/e": 100, "/f": 60, "/g": 30, "/h": 10, "/i": 5 };
    const units = Object.keys(weights).flatMap((page) => [1, 2, 3, 4].map(() => ({ page })));
    const dealt = dealUnits(units, weights, 5);
    assert.equal(dealt.length, units.length);
    assert.ok(dealt.every((shard) => Number.isInteger(shard) && shard >= 0 && shard < 5));
    const load = [0, 0, 0, 0, 0];
    units.forEach((unit, i) => (load[dealt[i]!]! += weights[unit.page]!));
    const mean = load.reduce((a, b) => a + b) / 5;
    assert.ok(Math.max(...load) - mean <= Math.max(...Object.values(weights)), `shard loads ${load}`);
    assert.deepEqual(dealUnits(units, weights, 5), dealt);
  });

  test("dealUnits weighs a page it has no time for at the median of those it has, and with no times at all deals by count", () => {
    const known = dealUnits([{ page: "/x" }, { page: "/new" }, { page: "/y" }], { "/x": 10, "/y": 30 }, 2);
    assert.deepEqual(known, [0, 0, 1]);
    const unknown = dealUnits([1, 2, 3, 4].map(() => ({ page: "/p" })), {}, 2);
    assert.deepEqual(unknown, [0, 1, 0, 1]);
  });

  test("dealUnits scales a unit by its own weight, so heavy inpAt visits spread across even shard counts instead of landing on one parity", async () => {
    const units = ["/a", "/b", "/c", "/d"].flatMap((page) => [{ page, weight: 5 }, { page, weight: 1 }]);
    const dealt = dealUnits(units, { "/a": 10, "/b": 10, "/c": 10, "/d": 10 }, 2);
    const heavyPerShard = [0, 0];
    units.forEach((unit, i) => {
      if (unit.weight === 5) heavyPerShard[dealt[i]!]! += 1;
    });
    assert.deepEqual(heavyPerShard, [2, 2]);
    // End-to-end in check(): two equal-weight pages at the inpAt size across 2 shards give each shard one light (inpAt) and one dark visit,
    // and one page across two sizes isolates its heavy inpAt visit (1440x900 light) from the three lighter visits.
    const folder = site("inp-balance", { "a.html": page("<h1>A</h1>"), "b.html": page("<h1>B</h1>") });
    const options = { targets: [folder], sizes: [[1440, 900]] as [number, number][], themes: ["light", "dark"], config: { pageWeights: { "/a.html": 10, "/b.html": 10 } }, chromium, log: quiet };
    const reports = await Promise.all([1, 2].map((k) => check({ ...options, out: dir(`inp-balance-${k}`), shard: [k, 2] })));
    assert.deepEqual(reports.map((report) => report.shots.map((shot) => shot.theme).sort()), [["dark", "light"], ["dark", "light"]]);
    const single = { targets: [folder], pages: "/a.html", sizes: [[390, 844], [1440, 900]] as [number, number][], themes: ["light", "dark"], config: { pageWeights: { "/a.html": 10 } }, chromium, log: quiet };
    const split = await Promise.all([1, 2].map((k) => check({ ...single, out: dir(`inp-solo-${k}`), shard: [k, 2] })));
    assert.deepEqual(split.map((report) => report.shots.map((shot) => `${shot.width}x${shot.height} ${shot.theme}`).sort()), [["1440x900 light"], ["1440x900 dark", "390x844 dark", "390x844 light"]]);
  });
  test("finds nothing on the pages a new site starts from, on a phone upright and on its side, a tablet and a laptop", async () => {
    const folder = join(scratch, "start");
    cpSync("site/start/public", folder, { recursive: true });
    cpSync("site/public/css", join(folder, "ouro"), { recursive: true });
    const result = await check({ targets: [folder], out: dir("start"), sizes: [[390, 844], [844, 390], [768, 1024], [1440, 900]], themes: ["light", "dark"], chromium, axe, log: quiet });
    assert.equal(result.pages.length, 3);
    assert.deepEqual(result.findings.map((f) => `${f.rule} ${f.page} ${f.width} ${f.theme}: ${f.element}: ${f.detail}`), []);
  });
  test("names a page by site and path across several sites, a URL by its host and path, and the home page home", async () => {
    const server = await serve(fixtures);
    try {
      const first = site("first", { "index.html": page("<h1>Home</h1>"), "x.html": page("<h1>X</h1>") });
      const other = site("other", { "index.html": page("<h1>Home</h1>") });
      const url = `${server.origin}/overlap-pass.html?x=1#y`;
      const out = dir("sites");
      const result = await check({ targets: [first, other, url], out, sizes: [[390, 844]], themes: ["light"], chromium, log: quiet });
      assert.deepEqual(
        result.pages.map((p) => [p.site, p.page, p.name]),
        [
          ["first", "/", "first"],
          ["first", "/x.html", "first-x"],
          ["other", "/", "other"],
          [new URL(server.origin).host, "/overlap-pass.html?x=1#y", `${new URL(server.origin).host}-overlap-pass-html-x-1-y`.replace(/\W+/g, "-")],
        ],
      );
      const home = site("one", { "index.html": page("<h1>Home</h1>") });
      const alone = await check({ targets: [home], out: dir("home"), sizes: [[390, 844]], themes: ["light"], chromium, log: quiet });
      assert.equal(alone.pages[0]!.name, "home");
      // A URL with a long query, as an app's route can be: its start and a hash, short enough for a file name, and apart.
      const long = (n: number) => `${server.origin}/overlap-pass.html#/meeting?link=${encodeURIComponent(`https://example.test/l/meetup-join/${"a".repeat(300)}${n}`)}`;
      const named = await check({ targets: [long(1), long(2)], out: dir("long"), sizes: [[390, 844]], themes: ["light"], chromium, log: quiet });
      const names = named.pages.map((p) => p.name);
      assert.ok(names.every((name) => /^overlap-pass-html-meeting-link-https-3A-2F-2Fexample-test-2F-[0-9a-f]{8}$/.test(name)), names.join(" "));
      assert.notEqual(names[0], names[1]);
      assert.equal(named.shots.length, 2);
      // The same page twice, the second by a route in its hash, a same-document move from the first: each loads afresh.
      const routes = await check({ targets: [`${server.origin}/overlap-pass.html`, `${server.origin}/overlap-pass.html#/route`], out: dir("routes"), sizes: [[390, 844]], themes: ["light"], chromium, log: quiet });
      assert.deepEqual(routes.findings, []);
      assert.equal(routes.shots.length, 2);
    } finally {
      await server.close();
    }
  });

  test("fails a page that never finishes by name within its deadline, closes its context and goes on to the next page", async () => {
    const open: import("node:http").ServerResponse[] = [];
    const server = createServer((request, response) => {
      if (request.url === "/hang") {
        // Never answered: the page's navigation cannot reach load.
        open.push(response);
        return;
      }
      response.setHeader("content-type", "text/html");
      response.end(page("<h1>Fine</h1>"));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${(server.address() as import("node:net").AddressInfo).port}`;
    const lines: string[] = [];
    try {
      const result = await check({ targets: [`${origin}/hang`, `${origin}/fine`], out: dir("hung"), sizes: [[390, 844]], themes: ["light"], pageDeadline: 5000, chromium, log: (line) => lines.push(line) });
      const hung = result.findings.filter((f) => f.page === "/hang");
      assert.deepEqual(hung.map((f) => [f.rule, f.detail, f.timedOut]), [["not-ready", "did not finish its checks in 5 s, in opening the page", true]]);
      assert.ok(lines.some((l) => l.startsWith("→") && l.includes("/hang")), lines.join("\n"));
      const failed = lines.findIndex((l) => l.startsWith("✗") && l.endsWith("/hang: 1"));
      assert.equal(lines[failed + 1], "  ✗ not-ready · the page · did not finish its checks in 5 s, in opening the page", lines.join("\n"));
      assert.ok(lines.some((l) => l.startsWith("→") && l.includes("/fine")), "the next page started");
      assert.ok(lines.some((l) => l.startsWith("✓") && l.includes("/fine")), lines.join("\n"));
      assert.deepEqual(result.findings.filter((f) => f.page === "/hang").length, 1);
    } finally {
      for (const response of open) response.destroy();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  // /stuck runs `script` while it is stuck; `recovers` lets it load once the check says it is running it again, and `hangs` never answers it then.
  const checkStuck = async (name: string, script: string, recovers: boolean, { onRerun, hangs, head = "", ...options }: { head?: string; chromium?: typeof chromium; measured?: boolean; hangs?: boolean; paintSlice?: number; frozenAfter?: number; pageDeadline?: number; onRerun?: () => void } = {}) => {
    const open: import("node:http").ServerResponse[] = [];
    let stuck = true;
    let hanging = false;
    const server = createServer((request, response) => {
      if (request.url === "/never" || hanging) {
        open.push(response);
        return;
      }
      response.setHeader("content-type", "text/html");
      response.end(page(`<h1>Stuck</h1><img src="data:," alt="Gone" width="20" height="20">${stuck ? `<script>${script}</script>` : ""}`, stuck ? head : ""));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const lines: string[] = [];
    try {
      const result = await check({
        targets: [`http://127.0.0.1:${(server.address() as import("node:net").AddressInfo).port}/stuck`],
        out: dir(name),
        sizes: [[390, 844]],
        themes: ["light"],
        axe: false,
        measured: false,
        // Long enough for the second visit to finish on a busy machine.
        pageDeadline: recovers ? 15_000 : 5000,
        // A busy machine would leave the page unjudged, which its own tests cover.
        calibration: { baselineMs: 1_000_000, factor: 1 },
        chromium,
        ...options,
        log: (line) => {
          lines.push(line);
          if (!line.includes("running it again in a new context")) return;
          hanging = hangs === true;
          if (!recovers) return;
          stuck = false;
          onRerun?.();
        },
      });
      return { result, lines, reruns: lines.filter((line) => line.includes("running it again in a new context")).length, notReady: result.findings.filter((f) => f.rule === "not-ready"), others: result.findings.filter((f) => f.rule === "broken-image") };
    } finally {
      for (const response of open) response.destroy();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  };
  // Blocks the page's main thread without using CPU, as a frozen browser does.
  const blocked = `const r = new XMLHttpRequest(); r.open("GET", "/never", false); r.send();`;

  test("runs a page out of time once more when its tab answers nothing and its own process uses no CPU", async () => {
    const { lines, reruns, notReady, others } = await checkStuck("out-of-time-idle", blocked, true);
    assert.equal(reruns, 1, lines.join("\n"));
    assert.ok(lines.some((l) => /\/stuck: out of time in .+ \(eval=unanswered.*, its own process used 0\.0\d s of CPU in 0\.5 s\), with \d+ MB of memory free$/.test(l)), lines.join("\n"));
    assert.deepEqual(notReady, []);
    assert.equal(others.length, 1, "the second visit was judged");
  });

  test("fails a page out of time the first time when its own script loops, and logs the CPU it used", async () => {
    const { lines, reruns, notReady } = await checkStuck("out-of-time-loop", "for (;;);", false);
    assert.equal(reruns, 0, lines.join("\n"));
    assert.ok(lines.some((l) => /\/stuck: out of time in .+ \(eval=unanswered.*, its own process used \d\.\d\d s of CPU in 0\.5 s\)/.test(l)), lines.join("\n"));
    assert.deepEqual(notReady.map((f) => [f.gated, f.timedOut]), [[true, true]]);
  });

  test("fails a page that is out of time and frozen on its second visit too", async () => {
    const { lines, reruns, notReady } = await checkStuck("out-of-time-twice", blocked, false);
    assert.equal(reruns, 1, lines.join("\n"));
    assert.deepEqual(notReady.map((f) => [f.detail.startsWith("did not finish its checks in 5 s, in "), f.gated, f.timedOut]), [[true, true, true]]);
  });

  // Chromium that answers `step`, a function Ouro check runs in the page, with `answer`, and never answers `never`. Each new context waits for `opens`: they count from 1, after the one that reads the config's selectors. `opened` is handed each one.
  const neverAnswering = (step: string, answer: (arg: unknown, first: boolean, context: number, tab: Page) => Promise<unknown> | undefined, never?: string, opens: (context: number) => Promise<void> | void = () => {}, opened: (context: BrowserContext, nth: number) => Promise<unknown> | void = () => {}) =>
    Object.create(chromium, {
      launch: {
        value: async (opts: Parameters<typeof chromium.launch>[0]) => {
          const launched = await launchBrowser(chromium, opts);
          const newContext = launched.newContext.bind(launched);
          let visits = 0;
          let contexts = -1;
          launched.newContext = (async (...args: Parameters<typeof launched.newContext>) => {
            const nth = ++contexts;
            await opens(nth);
            const context = await newContext(...args);
            await opened(context, nth);
            const newPage = context.newPage.bind(context);
            context.newPage = async () => {
              const tab = await newPage();
              const evaluate = tab.evaluate.bind(tab) as (fn: unknown, arg?: unknown) => Promise<unknown>;
              tab.evaluate = ((fn: unknown, arg?: unknown) => (typeof fn !== "function" ? undefined : fn.name === never ? new Promise(() => {}) : fn.name === step ? answer(arg, visits++ === 0, nth, tab) : undefined) ?? evaluate(fn, arg)) as typeof tab.evaluate;
              return tab;
            };
            return context;
          }) as typeof launched.newContext;
          return launched;
        },
      },
    }) as typeof chromium;
  const noFrames = "window.requestAnimationFrame = () => 0;";

  test("runs a page out of time once more when its tab still answers but gets no frame, and drops what the first visit found", async () => {
    // boxOf measures a finding for its picture once it's recorded, so the first visit has found the broken picture by then.
    const stalled = neverAnswering("boxOf", (_arg, first) => (first ? new Promise(() => {}) : undefined));
    const { lines, reruns, notReady, others } = await checkStuck("out-of-time-no-frame", `setTimeout(() => { ${noFrames} }, 0);`, true, { chromium: stalled });
    assert.equal(reruns, 1, lines.join("\n"));
    assert.ok(lines.some((l) => l.includes("out of time in boxOf (eval=no-frame")), lines.join("\n"));
    assert.deepEqual(notReady, []);
    assert.equal(others.length, 1, "the picture is found once, not once a visit");
  });

  test("closes the paint scan's own tabs before it runs a page again, so a late answer in one adds no finding", async () => {
    let rerun = () => {};
    const again = new Promise<void>((done) => (rerun = done));
    let scans = 0;
    const late = neverAnswering("findSquirclePaint", (arg) => {
      const { slice } = arg as { slice?: number[] };
      if (!slice) return Promise.resolve([{ detail: "2" }]);
      // The first visit's two slices: one never answers, the other only once the page is being run again.
      if (++scans > 2) return Promise.resolve([]);
      return slice[0] === 0 ? new Promise(() => {}) : again.then(() => [{ ref: "", rule: "squircle-paint", element: "page", detail: "a late answer" }]);
    });
    const { lines, reruns, result } = await checkStuck("out-of-time-slices", `setTimeout(() => { ${noFrames} }, 0);`, true, { chromium: late, paintSlice: 1, onRerun: () => rerun() });
    assert.equal(reruns, 1, lines.join("\n"));
    assert.deepEqual(result.findings.filter((f) => f.rule === "squircle-paint"), []);
  });

  test("a visit that ran out of time opens no tab and adds no finding once its page is run again", async () => {
    let rerun = () => {};
    const again = new Promise<void>((done) => (rerun = done));
    let scanned = false;
    // The first visit's page and its two slices are contexts 1 to 3, and the third opens only once the page is being run again.
    const late = neverAnswering("findSquirclePaint", (arg, _first, context) => {
      if (!(arg as { slice?: number[] }).slice) return Promise.resolve([{ detail: "2" }]);
      if (context === 2) return new Promise(() => {});
      if (context !== 3) return Promise.resolve([]);
      scanned = true;
      return Promise.resolve([{ ref: "", rule: "squircle-paint", element: "page", detail: "a late answer" }]);
    }, undefined, (context) => (context === 3 ? again : undefined));
    const { lines, reruns, result } = await checkStuck("out-of-time-opening", `setTimeout(() => { ${noFrames} }, 0);`, true, { chromium: late, paintSlice: 1, onRerun: () => rerun() });
    assert.equal(reruns, 1, lines.join("\n"));
    assert.equal(scanned, false);
    assert.deepEqual(result.findings.filter((f) => f.rule === "squircle-paint"), []);
  });

  test("keeps a frozen tab open while it is being read, though its visit gives up on it meanwhile", async () => {
    // The first visit's slice (context 2) freezes on the step after its scan, which fails once the reading asks for its process: the visit then closes the tab.
    const givesUp = neverAnswering("findSquirclePaint", (arg, _first, context, tab) => {
      if (!(arg as { slice?: number[] }).slice) return Promise.resolve([{ detail: "2" }]);
      if (context !== 2) return Promise.resolve([]);
      const evaluate = tab.evaluate.bind(tab) as (fn: unknown, arg?: unknown) => Promise<unknown>;
      let giveUp: (problem: Error) => void = () => {};
      tab.evaluate = ((fn: unknown, given?: unknown) => {
        if (fn === "1") giveUp(new Error("the step gave up"));
        if (typeof fn !== "function" || fn.name !== "behindModal") return evaluate(fn, given);
        evaluate(blocked).catch(() => {});
        return new Promise((_done, fail) => (giveUp = fail));
      }) as typeof tab.evaluate;
      return Promise.resolve([]);
    });
    const { lines, reruns, notReady } = await checkStuck("out-of-time-closing", "", true, { chromium: givesUp, paintSlice: 1 });
    assert.equal(reruns, 1, lines.join("\n"));
    assert.ok(lines.some((l) => /its own process used 0\.0\d s of CPU in 0\.5 s\)/.test(l)), lines.join("\n"));
    assert.deepEqual(notReady, []);
  });

  test("a page that stops loading before its time is out is run again when it froze, and fails the first time when its script loops", async () => {
    const impatient = Object.create(chromium, {
      launch: {
        value: async (opts: Parameters<typeof chromium.launch>[0]) => {
          const launched = await launchBrowser(chromium, opts);
          const newContext = launched.newContext.bind(launched);
          launched.newContext = (async (...args: Parameters<typeof launched.newContext>) => {
            const context = await newContext(...args);
            context.setDefaultNavigationTimeout(8000);
            return context;
          }) as typeof launched.newContext;
          return launched;
        },
      },
    }) as typeof chromium;
    const froze = await checkStuck("stopped-loading-blocked", blocked, true, { chromium: impatient, pageDeadline: 60_000 });
    assert.equal(froze.reruns, 1, froze.lines.join("\n"));
    assert.deepEqual(froze.notReady, []);
    const loops = await checkStuck("stopped-loading-loops", "for (;;);", false, { chromium: impatient, pageDeadline: 60_000 });
    assert.equal(loops.reruns, 0, loops.lines.join("\n"));
    assert.match(loops.notReady[0]!.detail, /^stopped in opening the page: page\.goto: Timeout/);
  });

  test("runs a page again when a tab of its paint scan froze while loading, though the scan closes that tab on its way out", async () => {
    const slow = neverAnswering("findSquirclePaint", (arg) => Promise.resolve((arg as { slice?: number[] }).slice ? [] : [{ detail: "2" }]), undefined, undefined, (context, nth) => {
      context.setDefaultNavigationTimeout(8000);
      // The first visit's page is context 1, and context 2 is its first slice.
      return nth === 2 ? context.addInitScript(`if (location.protocol === "http:") { ${blocked} }`) : undefined;
    });
    const { lines, reruns, notReady } = await checkStuck("slice-stopped-loading", "", true, { chromium: slow, paintSlice: 1, pageDeadline: 60_000 });
    assert.equal(reruns, 1, lines.join("\n"));
    assert.deepEqual(notReady, []);
  });

  test("fails a page the first time when it draws nothing because its stylesheet never arrives", async () => {
    const impatient = neverAnswering("", () => undefined, undefined, undefined, (context) => context.setDefaultNavigationTimeout(8000));
    const { lines, reruns, notReady } = await checkStuck("stylesheet-never", "", false, { chromium: impatient, head: `<link rel="stylesheet" href="/never">`, pageDeadline: 60_000 });
    assert.ok(lines.some((l) => /\(eval=no-frame.*, readyState=(loading|interactive)\)/.test(l)), lines.join("\n"));
    assert.equal(reruns, 0, lines.join("\n"));
    assert.equal(notReady.length, 1);
  });

  test("counts a page once when its first visit finishes while its freeze is being read", async () => {
    let first = true;
    const finishing = Object.create(chromium, {
      launch: {
        value: async (opts: Parameters<typeof chromium.launch>[0]) => {
          const launched = await launchBrowser(chromium, opts);
          const newContext = launched.newContext.bind(launched);
          launched.newContext = (async (...args: Parameters<typeof launched.newContext>) => {
            const context = await newContext(...args);
            const newPage = context.newPage.bind(context);
            context.newPage = async () => {
              const tab = await newPage();
              let asked = () => {};
              const reading = new Promise<void>((done) => (asked = done));
              const evaluate = tab.evaluate.bind(tab) as (fn: unknown, arg?: unknown) => Promise<unknown>;
              tab.evaluate = ((fn: unknown, arg?: unknown) => {
                if (typeof fn === "string" && fn.includes("no-frame")) asked();
                return evaluate(fn, arg);
              }) as typeof tab.evaluate;
              const screenshot = tab.screenshot.bind(tab);
              tab.screenshot = async (shot) => {
                const taken = await screenshot(shot);
                if (shot?.type !== "jpeg" || !first) return taken;
                first = false;
                await reading;
                return taken;
              };
              return tab;
            };
            return context;
          }) as typeof launched.newContext;
          return launched;
        },
      },
    }) as typeof chromium;
    const { lines, reruns, result } = await checkStuck("out-of-time-finishing", `setTimeout(() => { ${noFrames} }, 0);`, true, { chromium: finishing });
    assert.equal(reruns, 1, lines.join("\n"));
    assert.equal(result.shots.length, 1);
    assert.equal(lines.filter((l) => /^[✓✗] .+\/stuck/.test(l)).length, 1, lines.join("\n"));
  });

  test("reads the tab that is stuck when it isn't the page's own: a walk whose press blocks is run again, and one whose press loops fails", async () => {
    const button = (press: string) => `if (matchMedia("(prefers-reduced-motion: no-preference)").matches) document.write('<button type="button" aria-expanded="false">Open</button>'), document.querySelector("button").onclick = () => { ${press} };`;
    const blocks = await checkStuck("out-of-time-walk-blocked", button(blocked), true, { measured: true });
    assert.equal(blocks.reruns, 1, blocks.lines.join("\n"));
    assert.ok(blocks.lines.some((l) => /out of time in .+ \(eval=unanswered.*, its own process used 0\.0\d s/.test(l)), blocks.lines.join("\n"));
    assert.deepEqual(blocks.notReady, []);
    const loops = await checkStuck("out-of-time-walk-loops", button("for (;;);"), false, { measured: true, pageDeadline: 15_000 });
    assert.equal(loops.reruns, 0, loops.lines.join("\n"));
    assert.ok(loops.lines.some((l) => /out of time in .+ \(eval=unanswered/.test(l)), loops.lines.join("\n"));
    assert.equal(loops.notReady.length, 1);
  });

  test("a page that hangs on its second visit is reported without the first visit's place in the paint scan", async () => {
    const { lines, reruns, notReady } = await checkStuck("out-of-time-marks", `setTimeout(() => { ${noFrames} }, 0);`, false, { chromium: neverAnswering("findSquirclePaint", (arg) => ((arg as { slice?: number[] }).slice ? new Promise(() => {}) : Promise.resolve([{ detail: "1" }]))), hangs: true });
    assert.equal(reruns, 1, lines.join("\n"));
    assert.ok(lines.some((l) => l.includes("slice 1 starts")), lines.join("\n"));
    assert.deepEqual(notReady.map((f) => f.detail), ["did not finish its checks in 5 s, in opening the page"]);
  });

  test("asks the tab that replaced a frozen one, not the closed one, when a page runs out of time", async () => {
    let scans = 0;
    const replaced = neverAnswering("findSquirclePaint", (arg) => {
      if (!(arg as { slice?: number[] }).slice) return Promise.resolve([{ detail: "1" }]);
      return ++scans === 1 ? new Promise(() => {}) : Promise.resolve([]);
    }, "findTextIssues");
    const { lines, reruns, notReady } = await checkStuck("out-of-time-replaced", "", false, { chromium: replaced, frozenAfter: 1000, pageDeadline: 15_000 });
    assert.equal(reruns, 0, lines.join("\n"));
    assert.ok(lines.some((l) => l.includes("out of time in findTextIssues (eval=frame")), lines.join("\n"));
    assert.equal(notReady.length, 1);
  });

  test("an unjudged page still says what it had found before its time ran out", async () => {
    const folder = site("starved-found", { "index.html": page(`<h1>Stuck</h1><img src="/gone.png" alt="Gone" width="20" height="20"><button type="button" aria-expanded="false" onclick="for (;;);">Open</button>`) });
    const lines: string[] = [];
    const result = await check({ targets: [folder], out: dir("starved-found-out"), sizes: [[390, 844]], themes: ["light"], axe: false, pageDeadline: 15_000, calibration: { baselineMs: 0.0001, factor: 1 }, chromium, log: (line) => lines.push(line) });
    assert.match(result.unjudged ?? "", /^runner slow/);
    const at = lines.findIndex((l) => l.startsWith("?") && l.includes("unjudged"));
    assert.ok(at >= 0 && lines.slice(at + 1).some((l) => /^ {2}✗ broken-image · .+ · .+/.test(l)), lines.join("\n"));
  });

  test("a page that hangs on a starved runner is unjudged, not a not-ready finding", async () => {
    const open: import("node:http").ServerResponse[] = [];
    const server = createServer((_request, response) => {
      open.push(response);
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${(server.address() as import("node:net").AddressInfo).port}`;
    const lines: string[] = [];
    try {
      const result = await check({ targets: [`${origin}/hang`], out: dir("hung-starved"), sizes: [[390, 844]], themes: ["light"], pageDeadline: 3000, calibration: { baselineMs: 0.0001, factor: 1 }, chromium, log: (line) => lines.push(line) });
      assert.deepEqual(result.findings.filter((f) => f.rule === "not-ready"), []);
      assert.match(result.unjudged ?? "", /^runner slow \(calibration \d+ ms vs baseline 0\.0001 ms\)$/);
      assert.ok(lines.some((l) => l.startsWith("?") && l.includes("unjudged")), lines.join("\n"));
      assert.ok(lines.some((l) => l.includes("/hang: out of time in opening the page (eval=frame")), lines.join("\n"));
    } finally {
      for (const response of open) response.destroy();
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    }
  });

  test("records a page whose screenshot times out as a named not-ready finding with diagnosis and goes on to the next page", async () => {
    const folder = site("stalled-shot", { "stalled.html": page("<h1>Stalled</h1>"), "fine.html": page("<h1>Fine</h1>") });
    const stalledChromium = Object.create(chromium, {
      launch: {
        value: async (opts: Parameters<typeof chromium.launch>[0]) => {
          const launched = await launchBrowser(chromium, opts);
          const realNewContext = launched.newContext.bind(launched);
          launched.newContext = (async (...args: Parameters<typeof launched.newContext>) => {
            const ctx = await realNewContext(...args);
            const realNewPage = ctx.newPage.bind(ctx);
            ctx.newPage = (async (...pageArgs: Parameters<typeof ctx.newPage>) => {
              const tab = await realNewPage(...pageArgs);
              const realShot = tab.screenshot.bind(tab);
              tab.screenshot = (async (shotOpts?: Parameters<typeof tab.screenshot>[0]) => {
                if (tab.url().includes("/stalled.html") && shotOpts?.type === "jpeg") {
                  throw Object.assign(
                    new Error("page.screenshot: Timeout 30000ms exceeded.\nCall log:\n  - taking page screenshot\n  - waiting for fonts to load...\n  - fonts loaded"),
                    { name: "TimeoutError" },
                  );
                }
                return realShot(shotOpts);
              }) as typeof tab.screenshot;
              return tab;
            }) as typeof ctx.newPage;
            return ctx;
          }) as typeof launched.newContext;
          return launched;
        },
      },
    }) as typeof chromium;
    const out = dir("stalled-shot-out");
    const lines: string[] = [];
    const result = await check({ targets: [folder], out, sizes: [[390, 844]], themes: ["light"], chromium: stalledChromium, log: (line) => lines.push(line) });
    assert.ok(existsSync(join(out, "report.json")), "report.json was written");
    const stalled = result.findings.filter((f) => f.page === "/stalled.html");
    assert.deepEqual(stalled.map((f) => [f.rule, f.gated]), [["not-ready", true]]);
    assert.match(
      stalled[0]!.detail,
      /^stopped in taking a screenshot: page\.screenshot: Timeout 30000ms exceeded\. The page had \d+ running: .*\(eval=frame, cpu=\[[^\]]*renderer:.*, \d+ MB of memory free\)\.$/,
    );
    assert.ok(lines.some((l) => l.startsWith("✓") && l.includes("/fine.html")), lines.join("\n"));
    assert.ok(result.shots.some((s) => s.page === "/fine.html"), "fine page completed and recorded its shot");
  });

  test("draws a screen wider than 3072px at density 1, holds its pictures to that, and records the density of each finding", async () => {
    const wide = site("wide", { "page.html": page('<h1>Wide</h1><img src="picture-960.png" alt="A picture" style="width:900px;height:auto">') });
    copyFileSync(join(fixtures, "picture-960.png"), join(wide, "picture-960.png"));
    const result = await check({ targets: [wide], out: dir("wide"), sizes: [[3072, 1728], [3200, 1800]], themes: ["light"], chromium, log: quiet });
    assert.deepEqual(result.findings.map((f) => [f.rule, f.width, f.dpr]), [["blurry-image", 3072, 2]]);
  });

  test("never waives a blurry picture, and lists each one, with the file it needs, in the images report", async () => {
    const art = site("art", {
      "page.html": page('<h1>Art</h1><img src="picture-160.png" alt="A picture" style="width:320px;height:auto"><img src="picture-960.png" alt="A sharp picture" style="width:320px;height:auto">'),
      "other.html": page('<h1>Other</h1><p data-ouro-allow="blurry-image" data-ouro-allow-why="soft on purpose">Words</p>'),
    });
    for (const file of ["picture-160.png", "picture-960.png"]) copyFileSync(join(fixtures, file), join(art, file));
    const cwd = dir("art-cwd");
    writeFileSync(join(cwd, "ouro-check.json"), JSON.stringify({ waive: { "**": { "*": "everything on purpose" } }, usability: [{ task: "Read the art page", outcome: "What is the picture of?", observe: "Where they squint" }] }));
    const result = await run([art, "--sizes", "390x844,1440x900", "--themes", "light", "--no-axe", "--no-measured", "--out", "first", "--images-report", "reports/images.json", "--handoff"], { cwd, env: { BROWSER_EXECUTABLE: browser } });
    assert.equal(result.code, 3, result.out + result.err);
    assert.match(result.out, /Images report: 1 picture\(s\) too small for where they are drawn, in reports\/images\.json/);
    assert.match(result.out, /Handoff: first\/handoff\.md/);
    assert.match(readFileSync(join(cwd, "first", "handoff.md"), "utf8"), /Read the art page/);
    const { images } = JSON.parse(readFileSync(join(cwd, "reports", "images.json"), "utf8")) as { images: Record<string, unknown>[] };
    assert.deepEqual(images, [
      {
        url: "/page.html",
        site: "art",
        page: "/page.html",
        selector: "body > main > img:nth-of-type(1)",
        element: "picture-160.png",
        currentSrc: images[0]!.currentSrc,
        naturalWidth: 160,
        naturalHeight: 90,
        renderedWidth: 320,
        dpr: 2,
        requiredWidth: 640,
        file: join(realpathSync(art), "picture-160.png"),
        sizes: ["390x844@2x light", "1440x900@2x light"],
      },
    ]);
    assert.match(String(images[0]!.currentSrc), /^http:\/\/[^/]+\/picture-160\.png$/);
    const report = JSON.parse(readFileSync(join(cwd, "first", "report.json"), "utf8")) as Report;
    // The waiver attempt is a finding of its own, and the config's "*" covers every rule but this one.
    assert.deepEqual(group(report.findings.filter((f) => f.gated)).map((g) => [g.page, g.rule, g.element]), [
      ["/other.html", "blurry-image", 'p "Words" [data-ouro-allow="blurry-image"]'],
      ["/page.html", "blurry-image", "picture-160.png"],
    ]);
    const merged = await run(["merge", "first", "--out", "merged", "--images-report", "merged.json", "--handoff"], { cwd });
    assert.equal(merged.code, 3, merged.err);
    assert.match(readFileSync(join(cwd, "merged", "handoff.md"), "utf8"), /Read the art page/);
    assert.deepEqual(JSON.parse(readFileSync(join(cwd, "merged.json"), "utf8")), { images });
  });

  test("names a picture's file only when the check served it from a built folder, and keeps the largest need for each", () => {
    const at = { site: "s", page: "/a.html", name: "a" };
    assert.deepEqual(placeOf({ ...at, url: "https://site.test/a.html" }, "https://site.test/p.png"), { url: "https://site.test/a.html" });
    const served = { ...at, url: "http://127.0.0.1:5000/a.html", root: "/built" };
    assert.deepEqual(placeOf(served, "http://127.0.0.1:5000/art/my%20scene.png"), { url: "/a.html", file: join("/built", "art/my scene.png") });
    assert.deepEqual(placeOf(served, "https://cdn.test/p.png"), { url: "/a.html" });
    assert.deepEqual(placeOf(served, "blob:http://127.0.0.1:5000/1234"), { url: "/a.html" });
    assert.deepEqual(placeOf(served, "data:image/png;base64,AAAA"), { url: "/a.html" });
    const image = { selector: "img", src: "p.png", naturalWidth: 100, naturalHeight: 50, renderedWidth: 100, renderedHeight: 50, density: 2, requiredWidth: 200 };
    const finding = (over: Partial<Finding>, size: Partial<typeof image>): Finding => ({ site: "s", page: "/a.html", width: 390, height: 844, theme: "light", rule: "blurry-image", element: "p.png", detail: "", gated: true, ...over, image: { ...image, ...size } });
    assert.deepEqual(
      imagesReport([
        finding({ rule: "overlap" }, {}),
        finding({ width: 1440, height: 900 }, { renderedWidth: 300, requiredWidth: 600 }),
        finding({ theme: "dark" }, { renderedWidth: 400, requiredWidth: 400 }),
        finding({ width: 3840, height: 2160 }, { renderedWidth: 200, density: 1, requiredWidth: 700 }),
        finding({ page: "/b.html" }, { selector: "div", src: "q.png" }),
        finding({ site: "r" }, { renderedWidth: 120, requiredWidth: 240 }),
        finding({ site: "s", page: "/a.html" }, { selector: "p", src: "r.png", requiredWidth: 900 }),
      ].map((f, i) => (i === 0 ? { ...f, image: undefined } : i === 5 ? { ...f, image: { ...f.image!, url: "https://r.test/a.html", file: "/r/p.png" } } : f)) as Finding[]),
      [
        { url: "https://r.test/a.html", site: "r", page: "/a.html", selector: "img", element: "p.png", currentSrc: "p.png", naturalWidth: 100, naturalHeight: 50, renderedWidth: 120, dpr: 2, requiredWidth: 240, file: "/r/p.png", sizes: ["390x844@2x light"] },
        { url: "/a.html", site: "s", page: "/a.html", selector: "p", element: "p.png", currentSrc: "r.png", naturalWidth: 100, naturalHeight: 50, renderedWidth: 100, dpr: 2, requiredWidth: 900, file: null, sizes: ["390x844@2x light"] },
        { url: "/a.html", site: "s", page: "/a.html", selector: "img", element: "p.png", currentSrc: "p.png", naturalWidth: 100, naturalHeight: 50, renderedWidth: 400, dpr: 1, requiredWidth: 700, file: null, sizes: ["1440x900@2x light", "390x844@2x dark", "3840x2160@1x light"] },
        { url: "/b.html", site: "s", page: "/b.html", selector: "div", element: "p.png", currentSrc: "q.png", naturalWidth: 100, naturalHeight: 50, renderedWidth: 100, dpr: 2, requiredWidth: 200, file: null, sizes: ["390x844@2x light"] },
      ],
    );
  });

  // How many pure blue pixels a picture has, read in the browser.
  const bluePixels = async (file: string) => {
    const reader = await launchBrowser(chromium, { executablePath: browser });
    try {
      const tab = await reader.newPage();
      return await tab.evaluate(async (src) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const canvas = document.createElement("canvas");
        [canvas.width, canvas.height] = [img.naturalWidth, img.naturalHeight];
        const pen = canvas.getContext("2d")!;
        pen.drawImage(img, 0, 0);
        const data = pen.getImageData(0, 0, canvas.width, canvas.height).data;
        let blue = 0;
        for (let i = 0; i < data.length; i += 4) if (data[i]! < 40 && data[i + 1]! < 40 && data[i + 2]! > 215) blue++;
        return blue;
      }, `data:image/png;base64,${readFileSync(file).toString("base64")}`);
    } finally {
      await reader.close();
    }
  };

  test("dark-art: finds a dark page that shows the light run's picture, and passes night art, a light page and a dark run first", async () => {
    const night = "@media (prefers-color-scheme: dark) { body { background: #111; color: #eee } }";
    const art = readFileSync(join(fixtures, "picture-960.png"));
    const folder = site("night", {
      "same.html": page('<h1>Same art</h1><img src="/art.png" width="480" height="270" alt="A meadow">', `<style>${night}</style>`),
      "twins.html": page('<h1>Night art</h1><picture><source media="(prefers-color-scheme: dark)" srcset="/night.png"><img src="/art.png" width="480" height="270" alt="A meadow"></picture>', `<style>${night}</style>`),
      "light.html": page('<h1>Light page</h1><img src="/art.png" width="480" height="270" alt="A meadow">'),
    });
    for (const file of ["art.png", "night.png"]) writeFileSync(join(folder, file), art);
    const dark = (findings: Finding[]) => findings.filter((f) => f.rule === "dark-art").map((f) => [f.page, f.theme, f.element, f.detail]);
    const result = await check({ targets: [folder], out: dir("night"), sizes: [[1440, 900]], themes: ["light", "dark"], config: { walk: false }, chromium, log: quiet });
    assert.deepEqual(dark(result.findings), [["/same.html", "dark", 'img "A meadow"', "the dark theme shows the light theme's picture, art.png"]]);
    // The dark run takes longer, so its light twin, which starts beside it, has its picture first.
    writeFileSync(join(folder, "same.html"), readFileSync(join(folder, "same.html"), "utf8").replace("</style>", "@media (prefers-color-scheme: dark) { h1 { animation: hold 1.5s linear } } @keyframes hold { from { opacity: .9 } to { opacity: 1 } }</style>"));
    const darkFirst = await check({ targets: [folder], pages: "same.html", out: dir("night"), sizes: [[1440, 900]], themes: ["dark", "light"], config: { walk: false }, chromium, log: quiet });
    assert.deepEqual(dark(darkFirst.findings), []);
  });

  test("judges a page once its animations have run, as a person sees it after a moment", async () => {
    // A label that slides over the words in a second and a half: still on its way when the page has loaded.
    const sliding = site("sliding", {
      "page.html": page('<h1>Sliding</h1><section style="position:relative"><p style="margin:0">Words under a label</p><p style="position:absolute;top:0;left:0;margin:0;animation:in 1.5s ease-out">A label</p></section>', "<style>@keyframes in { from { transform: translateY(600px) } }</style>"),
    });
    const result = await check({ targets: [sliding], out: dir("sliding"), sizes: [[390, 844]], themes: ["light"], config: { walk: false }, chromium, log: quiet });
    assert.deepEqual(result.findings.map((f) => [f.rule, f.element]), [["overlap", 'p "Words under a label" × p "A label"']]);
  });

  test("settle skips paused and scroll-driven animations without burning the 2 s cap", async () => {
    const launched = await chromium.launch({ headless: true, executablePath: browser, args: ["--use-mock-keychain", "--password-store=basic"] });
    try {
      const tab = await launched.newPage({ viewport: { width: 400, height: 300 } });
      await tab.setContent(`
        <style>
          @keyframes fade { from { opacity: 0 } to { opacity: 1 } }
          .scroller { overflow: auto; height: 40px; scroll-timeline: --s y; }
          .paused { animation: fade 1s linear; animation-play-state: paused; }
          .scroll { animation: fade 1s linear; animation-timeline: --s; }
        </style>
        <div class="scroller"><div style="height:200px"></div></div>
        <p class="paused">Paused</p>
        <p class="scroll">Scroll-driven</p>
      `);
      const count = await tab.evaluate(() => document.getAnimations().length);
      assert.ok(count >= 2, `expected paused and scroll-driven animations, got ${count}`);
      const started = performance.now();
      await settle(tab);
      assert.ok(performance.now() - started < 500, "settle waited for paused or scroll-driven animations");
    } finally {
      await launched.close();
    }
  });

  test("schedules multiple sizes across the shared worker pool while keeping light before dark for dark-art", async () => {
    const night = "@media (prefers-color-scheme: dark) { body { background: #111; color: #eee } }";
    const art = readFileSync(join(fixtures, "picture-960.png"));
    const folder = site("pool-order", {
      "a-slow.html": page('<h1>Slow</h1><p style="animation:hold 800ms linear">Hold</p><img src="/art.png" width="480" height="270" alt="A meadow">', `<style>${night}@keyframes hold { from { opacity: 0.9 } to { opacity: 1 } }</style>`),
      "b-fast.html": page('<h1>Fast</h1><img src="/art.png" width="480" height="270" alt="A meadow">', `<style>${night}</style>`),
    });
    writeFileSync(join(folder, "art.png"), art);
    const events: string[] = [];
    const result = await check({
      targets: [folder],
      out: dir("pool-order"),
      sizes: [[390, 844], [1440, 900]],
      themes: ["light", "dark"],
      config: { walk: false },
      chromium,
      log: (line) => events.push(line),
    });
    assert.deepEqual(
      result.findings.filter((f) => f.rule === "dark-art").map((f) => `${f.page}@${f.width}`),
      ["/a-slow.html@390", "/b-fast.html@390", "/a-slow.html@1440", "/b-fast.html@1440"],
    );
    // b-fast starts its next theme/size before a-slow finishes 390 light: no per-size barrier.
    const slow390LightDone = events.findIndex((line) => /^[✓✗]\s+390×844\s+light.*a-slow\.html/.test(line));
    const fastNextStart = events.findIndex((line) => /^→\s+(?:390×844\s+dark|1440×900).*b-fast\.html/.test(line));
    assert.ok(fastNextStart >= 0 && fastNextStart < slow390LightDone, `expected b-fast to advance across barriers before a-slow finished 390 light:\n${events.join("\n")}`);
  });

  test("visits one page's sizes side by side, and still photographs a repeated finding at the first", async () => {
    const prose = "Words that run on and on across the whole width of a wide screen, far past a hundred characters a line, and on.";
    const folder = site("side-by-side", {
      "index.html": page(`<p>${prose} ${prose}</p>`, "<style>main{max-width:none}@media (min-width:1400px){p{animation:hold 1.5s linear}}@keyframes hold{from{opacity:.9}to{opacity:1}}</style>"),
    });
    const events: string[] = [];
    const out = dir("side-by-side");
    const result = await check({ targets: [folder], out, sizes: [[1440, 900], [1280, 800]], themes: ["light"], config: { walk: false, measure: { "/**": "100 chars" } }, chromium, log: (line) => events.push(line) });
    const at = (mark: string, size: string) => events.findIndex((line) => line.startsWith(mark) && line.includes(size));
    assert.ok(at("→", "1280×800") >= 0 && at("→", "1280×800") < at("✗", "1440×900"), events.join("\n"));
    const long = result.findings.filter((f) => f.rule === "long-lines");
    assert.deepEqual(long.map((f) => [f.width, !!f.closeUp]), [[1440, true], [1280, false]]);
    // The 1280 visit ends first and photographs it too: only the first in the report's order stays, under its own name.
    assert.match(long[0]!.closeUp!, /^findings\/home-\d+\.png$/);
    assert.deepEqual(readdirSync(join(out, "findings")).filter((file) => file.startsWith(".")), []);
  });

  test("finishes when a size is listed twice", async () => {
    const folder = site("size-twice", { "index.html": page('<p style="width:60px;overflow:hidden;white-space:nowrap">A line cut off by its box</p>') });
    const result = await check({ targets: [folder], out: dir("size-twice"), sizes: [[390, 844], [390, 844]], themes: ["light", "dark"], config: { walk: false }, chromium, log: quiet });
    assert.equal(result.findings.filter((f) => f.rule === "clipped-text" && f.closeUp).length, 1);
  });

  test("leaves the page behind an open modal to the page's own run, and checks the modal", async () => {
    // An app's two cases: a conversation's preview cut off by its box behind an open
    // sheet, and a heading close under a picture behind an open dialog. A line cut off inside the modal is still found.
    const behind =
      '<h1>Behind</h1><p style="width:60px;overflow:hidden;white-space:nowrap">A preview cut off by its box, behind the sheet</p>' +
      '<section><img src="picture-960.png" width="960" height="540" alt="" style="display:block;width:100%;height:200px;object-fit:cover"><h2 style="font-size:40px;line-height:1.1;margin:6px 0 0">Settings</h2><p>Under the dialog.</p></section>';
    const modal =
      '<div role="dialog" aria-modal="true" aria-label="Why" style="position:fixed;inset:auto 0 0 0;padding:16px;background:#fff">' +
      '<h2 style="margin:0 0 12px">Why</h2><p id="in" style="width:60px;overflow:hidden;white-space:nowrap">A line cut off inside the sheet</p></div>';
    const app = site("modal", { "page.html": page(behind + modal), "plain.html": page(behind) });
    copyFileSync(join(fixtures, "picture-960.png"), join(app, "picture-960.png"));
    const result = await check({ targets: [app], out: dir("modal"), sizes: [[390, 844]], themes: ["light"], config: { walk: false }, chromium, log: quiet });
    const of = (path: string) => result.findings.filter((f) => f.page === path && ["clipped-text", "cramped-heading"].includes(f.rule)).map((f) => [f.rule, f.element]);
    // Without the modal, both of the page's own findings.
    assert.deepEqual(of("/plain.html").map(([rule]) => rule).sort(), ["clipped-text", "cramped-heading"]);
    // With it open, only the modal's.
    assert.deepEqual(of("/page.html"), [["clipped-text", 'p#in "A line cut off inside the sheet"']]);
  });

  test("reads an open tooltip as covering the heading under it, but still catches a plain box drawn the same way", async () => {
    // A tooltip beside a nav rail, small and opaque like Ouro's own popup, drawn directly over a section heading: this
    // covers the heading rather than colliding with it. The same box with no data-ouro=tooltip is a real overlap.
    const covering = (markup: string) => `<section style="position:relative"><h2 style="margin:0">Section heading</h2>${markup}</section>`;
    const box = 'style="position:absolute;top:0;left:0;width:59px;height:16px;margin:0;background:#111;color:#fff"';
    const app = site("tooltip", {
      "tooltip.html": page(covering(`<div data-ouro="tooltip" ${box}>Tip</div>`)),
      "plain.html": page(covering(`<div ${box}>Tip</div>`)),
    });
    const result = await check({ targets: [app], out: dir("tooltip"), sizes: [[390, 844]], themes: ["light"], config: { walk: false }, chromium, log: quiet });
    const overlaps = (path: string) => result.findings.filter((f) => f.page === path && f.rule === "overlap");
    assert.deepEqual(overlaps("/tooltip.html"), []);
    assert.deepEqual(overlaps("/plain.html").map((f) => f.rule), ["overlap"]);
  });

  test("checks a state a page reaches by presses as a page of its own, and fails one whose press finds nothing", async () => {
    // A view with no address: the cut-off text is there only once Open is pressed.
    const app = site("states", {
      "page.html": page('<h1>States</h1><button onclick="document.getElementById(\'view\').hidden=false">Open</button><p id="view" hidden style="width:60px;overflow:hidden;white-space:nowrap">Text cut off by its box, in a view</p>'),
    });
    const config: Gate = { walk: false, states: { "/page.html": { "a view open": ["text=Open"], missing: ["text=Nowhere"] }, "/other.html": { never: ["text=Open"] } } };
    const result = await check({ targets: [app], out: dir("states"), sizes: [[390, 844]], themes: ["light"], config, chromium, log: quiet });
    assert.deepEqual(
      result.pages.map((p) => [p.page, p.name]),
      [
        ["/page.html", "page"],
        ["/page.html (a view open)", "page-a-view-open"],
        ["/page.html (missing)", "page-missing"],
      ],
    );
    assert.deepEqual(
      result.findings.map((f) => [f.page, f.rule]),
      [
        ["/page.html (a view open)", "clipped-text"],
        ["/page.html (missing)", "http-error"],
      ],
    );
    assert.match(result.findings[1]!.detail, /^the state's press "text=Nowhere" found nothing to press \(/);
    // An app that opens on the view it last showed: each state starts from the page as a new visitor sees it, the last
    // one too, which starts once an earlier one has saved its view.
    const remembering = site("remembering", {
      "page.html": page(
        '<h1>Views</h1><button id="cal">Calendar</button><div id="chat" style="margin-top:24px"><button>Open row</button></div><div id="calendar" hidden>Days</div><script>const show = (v) => { chat.hidden = v !== "chat"; calendar.hidden = v !== "calendar"; }; show(localStorage.getItem("view") ?? "chat"); cal.onclick = () => { localStorage.setItem("view", "calendar"); show("calendar"); };</script>',
      ),
    });
    const views = await check({ targets: [remembering], out: dir("remembering"), sizes: [[390, 844], [1440, 900]], themes: ["light", "dark"], config: { walk: false, states: { "/page.html": { calendar: ["text=Calendar"], "calendar again": ["text=Calendar"], "calendar a third time": ["text=Calendar"], "calendar a fourth time": ["text=Calendar"], "a row open": ["text=Open row"] } } }, chromium, log: quiet });
    assert.deepEqual(views.findings, []);
  });

  test("the command stays on a small page long enough to find a modal that slow data opens, and passes the page whose button a person pressed", async () => {
    const modal = (script: string) =>
      page(`<h1>Kitchen</h1><p>Your recipes.</p><button id="ask">What's new</button><dialog aria-label="What's new"><p>Search is faster.</p><button>Got it</button></dialog>`, `<script>addEventListener("load", () => { const open = () => document.querySelector("dialog").showModal(); ask.onclick = open; ${script} });</script>`);
    const folder = site("slow-modal", { "news.json": "{}", "slow.html": modal(`setTimeout(() => fetch("news.json").then(open), 3000);`), "asked.html": modal("") });
    const config = join(scratch, "slow-modal.json");
    writeFileSync(config, JSON.stringify({ states: { "/asked.html": { "news open": ["text=What's new"] } } }));
    const out = dir("slow-modal-out");
    await run([folder, "--out", out, "--config", config, "--sizes", "390x844", "--themes", "light", "--no-axe"]);
    const report = JSON.parse(readFileSync(join(out, "report.json"), "utf8")) as Report;
    assert.deepEqual(report.pages.map((p) => p.page).sort(), ["/asked.html", "/asked.html (news open)", "/slow.html"]);
    assert.deepEqual(report.findings.filter((f) => f.rule === "opens-unasked").map((f) => [f.page, f.element]), [["/slow.html", `dialog "What's new"`]]);
  });

  test("a page that goes elsewhere before the last look for a modal is not judged on where it went, and one that breaks then still fails", async () => {
    const news = page(`<h1>News</h1><p>What changed.</p><dialog aria-label="What's new"><p>Search is faster.</p><button>Got it</button></dialog>`, `<script>addEventListener("load", () => document.querySelector("dialog").showModal());</script>`);
    const home = page("<h1>Kitchen</h1><p>Your recipes.</p>");
    const folder = site("gone-elsewhere", { "news.html": news, "moved.html": home, "torn.html": home, "broken.html": home });
    const acted: string[] = [];
    const acting = Object.create(chromium, {
      launch: {
        value: async (opts: Parameters<typeof chromium.launch>[0]) => {
          const launched = await launchBrowser(chromium, opts);
          const realNewContext = launched.newContext.bind(launched);
          launched.newContext = (async (options: Parameters<typeof launched.newContext>[0]) => {
            const ctx = await realNewContext(options);
            const realNewPage = ctx.newPage.bind(ctx);
            ctx.newPage = (async () => {
              const tab = await realNewPage();
              const realEval = tab.evaluate.bind(tab) as (fn: unknown, arg?: unknown) => Promise<unknown>;
              const name = /([a-z]+)\.html$/;
              let looks = 0;
              tab.evaluate = (async (fn: unknown, arg?: unknown) => {
                const at = name.exec(tab.url())?.[1] ?? "";
                // The first look reads the page; the second is the look for what opened since.
                if (typeof fn === "function" && fn.name === "findFirstRunIssues" && ++looks === 2 && at !== "news") {
                  acted.push(at);
                  if (at !== "broken") await tab.goto(tab.url().replace(name, "news.html"));
                  if (at === "torn") throw new Error("Execution context was destroyed, most likely because of a navigation");
                  if (at === "broken") throw new Error("the look broke");
                }
                return realEval(fn, arg);
              }) as typeof tab.evaluate;
              return tab;
            }) as typeof ctx.newPage;
            return ctx;
          }) as typeof launched.newContext;
          return launched;
        },
      },
    }) as typeof chromium;
    const result = await check({ targets: [folder], out: dir("gone-elsewhere-out"), sizes: [[390, 844]], themes: ["light"], chromium: acting, log: quiet });
    assert.deepEqual(acted.sort(), ["broken", "moved", "torn"]);
    assert.deepEqual(result.findings.filter((f) => f.rule === "opens-unasked").map((f) => f.page), ["/news.html"]);
    const failed = result.findings.filter((f) => f.page !== "/news.html" && /look broke|context was destroyed/.test(f.detail));
    assert.deepEqual(failed.map((f) => f.page), ["/broken.html"]);
  });

  test("finds a modal that opens by itself after the rules have read the page, and passes the same modal a person opens by click, tap or key press", async () => {
    // One page a case, all the same but for what opens the modal: data that arrives, a script's click, or a person.
    const modal = page(
      `<h1>Kitchen</h1><p>Your recipes.</p><button id="ask">What's new</button><p><iframe title="Offers" style="width:200px;height:80px" src="data:text/html,<button onclick='parent.postMessage(1,&quot;*&quot;)'>Offers</button>"></iframe></p><dialog aria-label="What's new"><p>Search is faster.</p><button>Got it</button></dialog>`,
      `<script>addEventListener("DOMContentLoaded", () => { const open = () => fetch("news.json").then(() => document.querySelector("dialog").showModal()); ask.onclick = open; onmessage = (event) => event.data === 1 && open(); addEventListener("news", open); });</script>`,
    );
    const arrives = (tab: Page) => tab.evaluate(`dispatchEvent(new Event("news"))`);
    const cases: Record<string, (tab: Page) => Promise<unknown>> = {
      data: arrives,
      script: (tab) => tab.evaluate(`document.getElementById("ask").click()`),
      click: (tab) => tab.mouse.move(0, 0).then(() => tab.locator("#ask").click()),
      tap: (tab) => tab.locator("#ask").tap(),
      enter: (tab) => tab.locator("#ask").press("Enter"),
      space: (tab) => tab.locator("#ask").press("Space"),
      frame: (tab) => tab.frameLocator("iframe").locator("button").click(),
      walk: arrives,
      // A frame in the modal that takes the focus by itself is no press.
      embed: arrives,
      // One modal is one finding, though the words that name it change between looks.
      countdown: arrives,
      // So is one the page draws afresh between looks.
      redrawn: arrives,
    };
    const folder = site("late-modal", { "news.json": "{}", ...Object.fromEntries(Object.keys(cases).map((name) => [`${name}.html`, modal])),
      "embed.html": modal.replace("<p>Search is faster.</p>", `<iframe title="Sign up" srcdoc="<input aria-label='Email'><script>document.querySelector('input').focus()</script>"></iframe>`),
      "countdown.html": modal.replace(`<dialog aria-label="What's new"><p>Search is faster.</p>`, `<dialog><p>Offer ends in <b id="left">900</b></p>`).replace("</script>", "setInterval(() => (left.textContent = Number(left.textContent) - 1), 100);</script>"),
    });
    const opened: string[] = [];
    // Opens the modal just after the first look, or for "walk" while the page's walk runs in another tab.
    const acting = Object.create(chromium, {
      launch: {
        value: async (opts: Parameters<typeof chromium.launch>[0]) => {
          const launched = await launchBrowser(chromium, opts);
          const realNewContext = launched.newContext.bind(launched);
          const visits = new Map<string, Page>();
          launched.newContext = (async (options: Parameters<typeof launched.newContext>[0]) => {
            const ctx = await realNewContext({ ...options, hasTouch: true });
            const realNewPage = ctx.newPage.bind(ctx);
            ctx.newPage = (async () => {
              const tab = await realNewPage();
              const realEval = tab.evaluate.bind(tab) as (fn: unknown, arg?: unknown) => Promise<unknown>;
              tab.evaluate = (async (fn: unknown, arg?: unknown) => {
                const step = typeof fn === "function" ? fn.name : "";
                const name = /([a-z]+)\.html$/.exec(tab.url())?.[1] ?? "";
                if (step === "findEyeIssues") visits.set(name, tab);
                if (step === (name === "walk" ? "markReveals" : "findEyeIssues")) {
                  const visit = visits.get(name)!;
                  assert.equal(await visit.locator("dialog[open]").count(), 0, `${name}: nothing is open at the first look`);
                  await cases[name]!(visit);
                  await visit.locator("dialog[open]").waitFor();
                  opened.push(name);
                }
                if (step === "markReveals" && name === "redrawn")
                  await visits.get(name)!.evaluate(`(() => { const old = document.querySelector("dialog"); const next = old.cloneNode(true); next.removeAttribute("open"); next.removeAttribute("data-ouro-check-ref"); old.replaceWith(next); next.showModal(); })()`);
                return realEval(fn, arg);
              }) as typeof tab.evaluate;
              return tab;
            }) as typeof ctx.newPage;
            return ctx;
          }) as typeof launched.newContext;
          return launched;
        },
      },
    }) as typeof chromium;
    const result = await check({ targets: [folder], out: dir("late-modal-out"), sizes: [[1280, 800]], themes: ["light"], chromium: acting, log: quiet });
    assert.deepEqual(opened.sort(), Object.keys(cases).sort());
    const unasked = result.findings.filter((f) => f.rule === "opens-unasked");
    assert.deepEqual(unasked.map((f) => f.page).sort(), ["/countdown.html", "/data.html", "/embed.html", "/redrawn.html", "/script.html", "/walk.html"]);
    for (const f of unasked) {
      assert.match(f.element, f.page === "/countdown.html" ? /^dialog "Offer ends in/ : /^dialog "What's new"$/);
      assert.equal(f.gated, true);
      assert.ok(f.closeUp, `${f.page} is photographed`);
    }
  });

  test("photographs a finding on the screen, wherever on or off the page it sits", async () => {
    // Clipped sideways by the root, so a full-page shot ends at the screen's right edge; the screen scrolls to it.
    const right = site("right", { "page.html": page('<h1>Right</h1><p style="position:absolute;left:1500px;top:20px;width:60px;overflow:hidden;white-space:nowrap">Text cut off by its box, off to the right</p>', "<style>html{overflow-x:clip}</style>") });
    const rightOut = dir("right");
    const shot = await check({ targets: [right], out: rightOut, sizes: [[390, 844]], themes: ["light"], chromium, log: quiet });
    const far = shot.findings.find((f) => f.rule === "clipped-text")!;
    assert.ok(far.box!.x > 1000 && existsSync(join(rightOut, far.closeUp!)), JSON.stringify(far.box));
    const off = site("off", { "page.html": page('<h1>Off</h1><p style="position:absolute;left:-400px;top:-300px;width:60px;overflow:hidden;white-space:nowrap">Text cut off by its box, out of sight</p>') });
    const out = dir("off");
    const result = await check({ targets: [off], out, sizes: [[390, 844]], themes: ["light"], chromium, log: quiet });
    const cut = result.findings.find((f) => f.rule === "clipped-text")!;
    assert.deepEqual([cut.box!.x, cut.box!.y], [0, 0]);
    assert.ok(existsSync(join(out, cut.closeUp!)));
    // Far down a page with a bar stuck to the top of the screen: the close-up is of the text, not the bar over it.
    const barred = site("barred", {
      "page.html": page('<h1>Barred</h1><div style="height:3000px"></div><p style="width:60px;overflow:hidden;white-space:nowrap">Text cut off by its box, far down</p><div style="height:3000px"></div>').replace("<main>", '<div style="position:sticky;top:0;z-index:1"><header style="height:120px;background:#00f"></header></div><main>'),
    });
    const barredOut = dir("barred");
    const down = await check({ targets: [barred], out: barredOut, sizes: [[390, 844]], themes: ["light"], chromium, log: quiet });
    const deep = down.findings.find((f) => f.rule === "clipped-text")!;
    assert.ok(deep.box!.y > 3000 && deep.box!.height > 10, JSON.stringify(deep.box));
    assert.equal(await bluePixels(join(barredOut, deep.closeUp!.replace(/\.png$/, "-raw.png"))), 0);
  });

  test("finds a request to the page's own origin that gets no answer, once, by its path without the server's address or its query", async () => {
    // The server hangs up on /data.json without a word, as a crashed handler does.
    const server = createServer((request, response) => {
      if (request.url!.startsWith("/data.json")) return request.socket.destroy();
      response.writeHead(200, { "content-type": "text/html" }).end('<!doctype html><html lang="en"><title>Drop</title><main><h1>Drop</h1><p>Asks for data.</p></main><script>for (const n of [1, 2, 3]) fetch(`/data.json?try=${n}`).catch(() => undefined)</script>');
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const { port } = server.address() as { port: number };
    try {
      const result = await check({ targets: [`http://127.0.0.1:${port}/page`], out: dir("drop"), sizes: [[390, 844], [1440, 900]], themes: ["light"], measured: false, chromium, log: quiet });
      const failed = result.findings.filter((f) => f.rule === "failed-request");
      assert.deepEqual(failed.map((f) => [f.element, f.width]), [["GET /data.json", 390], ["GET /data.json", 1440]]);
      assert.match(failed[0]!.detail, /^no answer \(net::ERR_[A-Z_]+\)$/);
    } finally {
      await new Promise((done) => server.close(done));
    }
  });

  test("counts a press that starts a navigation as leaving the page before the address changes, and presses that control no more", async () => {
    // Each press starts a navigation to a new ?slow address that the server answers with no page (204), so the address
    // never changes. A press that starts one must still end that control's presses.
    let slowRequests = 0;
    const html = page(`<h1>Leaves</h1><p>The button leaves the page.</p><button type="button" data-ouro-check-press id="leave">Leave</button><script>let presses = 0; document.getElementById("leave").addEventListener("click", () => (location.search = "?slow=" + ++presses));</script>`);
    const server = createServer((request, response) => {
      if (!request.url!.startsWith("/?slow=")) return response.writeHead(200, { "content-type": "text/html" }).end(html);
      slowRequests++;
      response.writeHead(204).end();
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const { port } = server.address() as { port: number };
    try {
      await check({ targets: [`http://127.0.0.1:${port}/`], out: dir("leave"), sizes: [[1440, 900]], themes: ["light"], chromium, log: quiet });
      assert.equal(slowRequests, 1);
    } finally {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
    }
  });

  test("checks a site's own 404 page like any other once its http-error is waived", async () => {
    const server = createServer((_, response) => {
      response.writeHead(404, { "content-type": "text/html" }).end(page('<h1 style="margin:0 -16px">Page not found</h1>'));
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const { port } = server.address() as { port: number };
    const out = dir("own-404");
    const at = (config: Gate) => check({ targets: [`http://127.0.0.1:${port}/nope`], out, sizes: [[390, 844]], themes: ["light"], config, measured: false, chromium, log: quiet });
    try {
      assert.deepEqual((await at({})).findings.map((f) => f.rule), ["http-error"]);
      const waived = await at({ waive: { "/nope": { "http-error": "Asked for on purpose, to check the site's own 404 page." } } });
      assert.deepEqual(waived.gated.map((f) => f.rule), ["edge-gutter"]);
      const reason = "Asked for on purpose, to check the site's own 404 page.";
      assert.deepEqual(waived.waivers, [{ pages: "/nope", rule: "http-error", reason }]);
      const known = { known: { "early-break": ["a"], overlap: ["a", "b"] } };
      assert.deepEqual((await merge({ dirs: [out, out], out: dir("own-404-merged"), chromium })).waivers, waived.waivers);
      assert.deepEqual((await merge({ dirs: [out], out: dir("own-404-known"), config: known, chromium })).waivers, [
        { pages: "**", rule: "early-break", reason: "1 known finding still to fix" },
        { pages: "**", rule: "overlap", reason: "2 known findings still to fix" },
      ]);
      const older = JSON.parse(readFileSync(join(out, "report.json"), "utf8")) as Report;
      delete older.waivers;
      writeFileSync(join(out, "report.json"), JSON.stringify(older));
      assert.deepEqual((await merge({ dirs: [out], out: dir("own-404-older"), chromium })).waivers, []);
    } finally {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
    }
  });

  test("fails a page that answers an error or does not answer, and checks nothing else on it", async () => {
    const server = await serve(fixtures);
    const closed = await serve(fixtures);
    const refused = `${closed.origin}/overlap-fail.html`;
    await closed.close();
    try {
      const result = await check({ targets: [`${server.origin}/nope.html`, refused], out: dir("http"), sizes: [[390, 844]], themes: ["light"], chromium, log: quiet });
      // The two pages load side by side, so in either order.
      const gated = [...result.gated].sort((x, y) => x.detail.localeCompare(y.detail));
      assert.deepEqual(gated.map((f) => [f.rule, f.element]), [["http-error", "the page"], ["http-error", "the page"]]);
      assert.equal(gated[0]!.detail, "answered 404");
      assert.match(gated[1]!.detail, /^no answer: Error: connect ECONNREFUSED/);
    } finally {
      await server.close();
    }
  });

  test("records each opt-out once a page with its reason, plain aliases included, and keeps them through a merge", async () => {
    const opted = site("opted", {
      "page.html": page(
        '<h1>Opted</h1><div data-scroll-x="a timeline people pan sideways" style="overflow-x:auto"><div style="width:2000px;height:8px"></div></div><p data-clip-ok="">An alias without a reason counts for nothing</p><p data-ouro-allow="long-lines" data-ouro-allow-why="a ticker">Ticker</p>',
      ),
    });
    const out = dir("opted");
    const result = await check({ targets: [opted], out, sizes: two, themes: ["light", "dark"], chromium, log: quiet });
    const expected = [
      { site: "opted", page: "/page.html", rules: "long-lines", element: 'p "Ticker"', reason: "a ticker" },
      { site: "opted", page: "/page.html", rules: "sideways-scroll", element: "div [data-scroll-x]", reason: "a timeline people pan sideways" },
    ];
    assert.deepEqual(result.allowances, expected);
    assert.deepEqual(result.gated, []);
    assert.deepEqual((JSON.parse(readFileSync(join(out, "report.json"), "utf8")) as Report).allowances, expected);
    assert.deepEqual((await merge({ dirs: [out, out], out: dir("opted-merged"), chromium })).allowances, expected);
  });

  test("checks long lines only against a measure the project declares: none without one, a page glob's prose, or a selector's elements", async () => {
    const options = { targets: [fixtures], pages: "long-lines-*", sizes: [[1440, 900]] as [number, number][], themes: ["light"], chromium, log: quiet };
    const none = await check({ ...options, out: dir("measure-none") });
    assert.deepEqual(none.findings.filter((f) => f.rule === "long-lines"), []);
    const everywhere = await check({ ...options, out: dir("measure-all"), config: { measure: { "**": "100 chars" } } });
    assert.deepEqual(
      everywhere.findings.filter((f) => f.rule === "long-lines").map((f) => [f.page, f.detail.replace(/\d+ characters/, "N characters")]),
      [["/long-lines-fail.html", "about N characters a line (keep to 100)"]],
    );
    const elsewhere = await check({ ...options, out: dir("measure-glob"), config: { measure: { "/docs/**": "100 chars" } } });
    assert.deepEqual(elsewhere.findings.filter((f) => f.rule === "long-lines"), []);
    // A selector may hold a "/" of its own; only a leading "/" or a key of stars makes a page glob.
    const selected = await check({ ...options, out: dir("measure-selector"), config: { measure: { 'main p:not([data-x="/"])': "800px" } } });
    assert.deepEqual(selected.findings.filter((f) => f.rule === "long-lines").map((f) => f.page), ["/long-lines-fail.html"]);
    assert.match(selected.findings.find((f) => f.rule === "long-lines")!.detail, /^lines up to \d+px wide \(measure 800px\)$/);
  });

  test("flags narrow text held under three quarters of its column at 1440, naming the cap, and passes it under a declared measure", async () => {
    const options = { targets: [fixtures], pages: "narrow-text-*", sizes: [[1440, 900]] as [number, number][], themes: ["light"], chromium, log: quiet };
    const found = await check({ ...options, out: dir("narrow-text") });
    const narrow = found.findings.filter((f) => f.rule === "narrow-text");
    assert.deepEqual(narrow.map((f) => [f.page, f.element.split(" ")[0]]), [["/narrow-text-fail.html", "p"]]);
    assert.match(narrow[0]!.detail, /^This paragraph wraps at \d+px in a 1200px column, leaving the rest empty\. Let it use the width it has: remove `\.about p \{ max-width: 46rem \}`\. If the design sets a measure on purpose, declare it at 40ch or wider: read the max-width from a --measure-\* token, add data-ouro-measure to the text, or set "measure" in ouro-check\.json\.$/);
    const declared = await check({ ...options, out: dir("narrow-text-declared"), config: { measure: { "**": "72ch" } } });
    assert.deepEqual(declared.findings.filter((f) => f.rule === "narrow-text"), []);
  });

  test("names an axe finding the same at every size, whatever the other rules marked on the page", async () => {
    const faint = '<p style="width:60px;overflow:hidden;white-space:nowrap;color:#999;background:#aaa">Faint text cut off by its box</p>';
    const folder = site("faint", { "page.html": page(`<h1>Faint</h1>${faint}${faint}`) });
    const result = await check({ targets: [folder], out: dir("faint"), sizes: two, themes: ["light"], axe, chromium, log: quiet });
    const named = result.findings.filter((f) => f.rule === "axe");
    assert.deepEqual(named.map((f) => f.width).sort(), [1440, 390]);
    assert.equal(new Set(named.map((f) => f.element)).size, 1, named.map((f) => f.element).join(" | "));
    assert.doesNotMatch(named[0]!.element, /data-ouro-check-ref/);
    assert.ok(result.findings.some((f) => f.rule === "clipped-text"));
  });

  test("checks a page that never settles once its waits run out", async () => {
    const busy = site("busy", { "index.html": page("<p>Still loading.</p>", '<script type="module">setInterval(() => fetch(`/index.html?${Math.random()}`), 100);</script>') });
    // axe runs at the narrowest and widest of sizes without the phone and laptop ones.
    const result = await check({ targets: [busy], out: dir("busy"), sizes: [[400, 800]], themes: ["light"], readyTimeout: 200, readyEvents: ["app:drawn"], axe, chromium, log: quiet });
    assert.equal(result.shots.length, 1);
    // Checked as it is, but never a pass.
    assert.deepEqual(result.gated.map((f) => [f.rule, f.element]), [["not-ready", "the page"]]);
    assert.match(result.gated[0]!.detail, /^no ready signal in 0\.2 s/);
    // A page that never reaches first content is still counted in scanned.visits, not left out of it: zero findings
    // on an empty report and a page the sweep never reached would otherwise look the same (#3864).
    assert.equal(result.shots[0]!.ready, false);
    assert.equal(result.scanned!.visits, 1);
    assert.equal(result.scanned!.ready, 0);
  });

  test("stops its servers and says why when the browser does not start", async () => {
    const missing = join(scratch, "no-browser");
    await assert.rejects(check({ targets: [fixtures], out: dir("no-browser"), sizes: [[390, 844]], themes: ["light"], chromium, executablePath: missing, log: quiet }), /no-browser/);
  });

  test("takes at most 40 close-ups a page, the first of each finding, in a run and in a merge", async () => {
    const prose = "Words that run on and on across the whole width of a wide screen, far past a hundred characters a line, and on.";
    const many = site("many", { "page.html": page(Array.from({ length: 45 }, (_, i) => `<p id="p${i}">${prose} ${prose}</p>`).join(""), "<style>main{max-width:none}</style>") });
    const out = dir("many");
    const result = await check({ targets: [many], out, sizes: [[1440, 900]], themes: ["light", "dark"], config: { measure: { "/**": "100 chars" } }, chromium, log: quiet });
    assert.equal(result.findings.length, 90);
    assert.equal(result.findings.filter((f) => f.closeUp).length, 40);
    const merged = await merge({ dirs: [out], out: dir("many-merged"), chromium });
    assert.equal(merged.findings.filter((f) => f.closeUp).length, 40);
    assert.equal(merged.findings.filter((f) => f.box).length, 40);
  });

  test("UNSETTLED and PAUSE_PAINT_ANIMATIONS ignore CSS scroll-driven animations while handling time-driven ones", async () => {
    const html = page(
      `<div class="frame"><div class="scroller"><div style="width:900px;height:20px">wide</div></div></div><div class="spin"></div>`,
      `<style>
        @keyframes shade { to { opacity: 1; } }
        @keyframes spin { to { transform: rotate(360deg); } }
        .frame { position: relative; width: 200px; timeline-scope: --x; }
        .scroller { overflow-x: auto; scroll-timeline: --x x; }
        .frame::before { content: ""; position: absolute; inset: 0; opacity: 0; animation: shade linear both; animation-timeline: --x; }
        .spin { width: 12px; height: 12px; animation: spin 60s linear infinite; }
      </style>`,
    );
    const launched = await launchBrowser(chromium);
    try {
      const tab = await launched.newPage({ viewport: { width: 400, height: 300 } });
      await tab.setContent(html);
      const states = () => tab.evaluate(() => document.getAnimations().map((a) => [(a as CSSAnimation).animationName, a.playState, a.timeline === document.timeline]));
      assert.deepEqual(await states(), [
        ["shade", "running", false],
        ["spin", "running", true],
      ]);
      const unsettled = (await tab.evaluate(UNSETTLED)) as string;
      assert.match(unsettled, /^1 running: spin on div\.spin$/);
      await tab.evaluate(PAUSE_PAINT_ANIMATIONS);
      // Scroll-driven animation stays running untouched; infinite time-driven animation is cancelled until resume.
      assert.deepEqual(await states(), [["shade", "running", false]]);
      await tab.evaluate(RESUME_PAINT_ANIMATIONS);
      assert.deepEqual(await states(), [
        ["shade", "running", false],
        ["spin", "running", true],
      ]);
    } finally {
      await launched.close();
    }
  });

  test("retries a page once in a fresh context when a screenshot freezes with eval=no-frame, rolling back partial findings cleanly", async () => {
    const prose = "Words that run on and on across the whole width of a wide screen, far past a hundred characters a line, and on.";
    const folder = site("froze-shot-once", {
      "other.html": page(`<p id="other">${prose} ${prose}</p>`, "<style>main{max-width:none}</style>"),
      "frozen.html": page(`<p id="p1">${prose} ${prose}</p><p id="p2">${prose} ${prose}</p>`, "<style>main{max-width:none}</style>"),
    });
    let frozenShots = 0;
    let frozenTabs = 0;
    const freezingChromium = Object.create(chromium, {
      launch: {
        value: async (opts: Parameters<typeof chromium.launch>[0]) => {
          const launched = await launchBrowser(chromium, opts);
          const realNewContext = launched.newContext.bind(launched);
          launched.newContext = (async (...args: Parameters<typeof launched.newContext>) => {
            const ctx = await realNewContext(...args);
            const realNewPage = ctx.newPage.bind(ctx);
            ctx.newPage = (async (...pageArgs: Parameters<typeof ctx.newPage>) => {
              const tab = await realNewPage(...pageArgs);
              const realShot = tab.screenshot.bind(tab);
              const realEval = tab.evaluate.bind(tab) as (fn: unknown, arg?: unknown) => Promise<unknown>;
              let dead = false;
              tab.screenshot = (async (shotOpts?: Parameters<typeof tab.screenshot>[0]) => {
                if (tab.url().startsWith("http://") && tab.url().includes("/frozen.html") && shotOpts?.clip) {
                  frozenShots++;
                  // First close-up succeeds (leaving a finding with closeUp in `findings`), second freezes with eval=no-frame.
                  if (frozenShots === 2) {
                    dead = true;
                    throw Object.assign(new Error("page.screenshot: Timeout 30000ms exceeded.\nCall log:\n  - taking page screenshot"), { name: "TimeoutError" });
                  }
                }
                return realShot(shotOpts);
              }) as typeof tab.screenshot;
              tab.evaluate = ((fn: unknown, arg?: unknown) => {
                if (dead && typeof fn === "string" && fn.includes("no-frame")) return Promise.resolve("no-frame");
                return realEval(fn, arg);
              }) as typeof tab.evaluate;
              const realGoto = tab.goto.bind(tab);
              tab.goto = (async (url: string, gotoOpts?: Parameters<typeof tab.goto>[1]) => {
                if (url.startsWith("http://") && url.includes("/frozen.html")) frozenTabs++;
                return realGoto(url, gotoOpts);
              }) as typeof tab.goto;
              return tab;
            }) as typeof ctx.newPage;
            return ctx;
          }) as typeof launched.newContext;
          return launched;
        },
      },
    }) as typeof chromium;
    const out = dir("froze-shot-once-out");
    const lines: string[] = [];
    const result = await check({
      targets: [folder],
      out,
      sizes: [[1440, 900]],
      themes: ["light"],
      config: { measure: { "/**": "100 chars" }, skipPaint: { "/other.html": "test", "/frozen.html": "test" } },
      measured: false,
      chromium: freezingChromium,
      log: (line) => lines.push(line),
    });
    assert.equal(frozenTabs, 2, "frozen page ran once more in a fresh context");
    assert.ok(lines.some((line) => line.includes("/frozen.html") && line.includes("compositor froze") && line.includes("eval=no-frame")), lines.join("\n"));
    assert.equal(result.findings.filter((f) => f.rule === "not-ready").length, 0);
    const frozenFindings = result.findings.filter((f) => f.page === "/frozen.html");
    assert.equal(frozenFindings.length, 2, "partial attempt-1 findings were rolled back before attempt 2");
    assert.deepEqual(
      frozenFindings.map((f) => f.closeUp),
      ["findings/frozen-1.png", "findings/frozen-2.png"],
    );
    for (const f of frozenFindings) {
      assert.ok(f.box && existsSync(join(out, f.closeUp!)), `close-up ${f.closeUp} exists`);
    }
    assert.equal(result.findings.filter((f) => f.page === "/other.html" && f.rule === "long-lines").length, 1, "sibling page's finding stays intact");
  });

  test("fails a page whose screenshot freezes with eval=no-frame a second time, leaving no dangling closeUp", async () => {
    const prose = "Words that run on and on across the whole width of a wide screen, far past a hundred characters a line, and on.";
    const folder = site("froze-shot-twice", {
      "stuck.html": page(`<p id="p1">${prose} ${prose}</p>`, "<style>main{max-width:none}</style>"),
    });
    let stuckTabs = 0;
    const stuckChromium = Object.create(chromium, {
      launch: {
        value: async (opts: Parameters<typeof chromium.launch>[0]) => {
          const launched = await launchBrowser(chromium, opts);
          const realNewContext = launched.newContext.bind(launched);
          launched.newContext = (async (...args: Parameters<typeof launched.newContext>) => {
            const ctx = await realNewContext(...args);
            const realNewPage = ctx.newPage.bind(ctx);
            ctx.newPage = (async (...pageArgs: Parameters<typeof ctx.newPage>) => {
              const tab = await realNewPage(...pageArgs);
              const realShot = tab.screenshot.bind(tab);
              const realEval = tab.evaluate.bind(tab) as (fn: unknown, arg?: unknown) => Promise<unknown>;
              tab.screenshot = (async (shotOpts?: Parameters<typeof tab.screenshot>[0]) => {
                if (tab.url().startsWith("http://") && tab.url().includes("/stuck.html") && shotOpts?.clip) {
                  throw Object.assign(new Error("page.screenshot: Timeout 30000ms exceeded."), { name: "TimeoutError" });
                }
                return realShot(shotOpts);
              }) as typeof tab.screenshot;
              tab.evaluate = ((fn: unknown, arg?: unknown) => {
                if (typeof fn === "string" && fn.includes("no-frame")) return Promise.resolve("no-frame");
                return realEval(fn, arg);
              }) as typeof tab.evaluate;
              const realGoto = tab.goto.bind(tab);
              tab.goto = (async (url: string, gotoOpts?: Parameters<typeof tab.goto>[1]) => {
                if (url.startsWith("http://") && url.includes("/stuck.html")) stuckTabs++;
                return realGoto(url, gotoOpts);
              }) as typeof tab.goto;
              return tab;
            }) as typeof ctx.newPage;
            return ctx;
          }) as typeof launched.newContext;
          return launched;
        },
      },
    }) as typeof chromium;
    const out = dir("froze-shot-twice-out");
    const result = await check({
      targets: [folder],
      out,
      sizes: [[1440, 900]],
      themes: ["light"],
      config: { measure: { "/**": "100 chars" }, skipPaint: { "/stuck.html": "test" } },
      measured: false,
      chromium: stuckChromium,
      log: quiet,
    });
    assert.equal(stuckTabs, 2, "retried once and stopped on second freeze");
    const notReady = result.findings.filter((f) => f.rule === "not-ready");
    assert.equal(notReady.length, 1);
    assert.equal(notReady[0]!.gated, true);
    assert.match(notReady[0]!.detail, /stopped in taking a screenshot: .*eval=no-frame/);
    const longLines = result.findings.filter((f) => f.rule === "long-lines");
    assert.equal(longLines.length, 1);
    assert.equal(longLines[0]!.closeUp, undefined, "failed shoot() leaves no dangling closeUp pointing to a missing PNG");
  });
});

test("a page's deadline does not count the time its scans wait for a slot behind other pages", async () => {
  let release!: () => void;
  const blocker = new Promise<void>((resolve) => (release = resolve));
  let open = false;
  const turns = async <T,>(work: () => Promise<T>): Promise<T> => {
    if (!open) await blocker;
    return work();
  };
  const clock = pageClock(turns);
  const ran = clock.turn(async () => "scanned");
  const timers: NodeJS.Timeout[] = [];
  const hung = Symbol("hung");
  const state = { done: false };
  const deadline = pageDeadlineOf(clock, 200, hung, (timer) => timers.push(timer)).then((value) => ((state.done = true), value));
  await new Promise((resolve) => setTimeout(resolve, 450));
  assert.equal(state.done, false, "waiting for a slot spends none of the deadline");
  assert.ok(clock.idled() >= 400);
  open = true;
  release();
  assert.equal(await ran, "scanned");
  assert.equal(await deadline, hung, "once the scan has its slot, the page's own time runs out");
  const idle = clock.idled();
  await new Promise((resolve) => setTimeout(resolve, 30));
  assert.equal(clock.idled(), idle, "nothing counts as idle while no scan waits");
  timers.forEach(clearTimeout);
});

test("scans past the slots wait their turn, one at a time, and a failed scan still frees its slot", async () => {
  const turns = turnsOf(1);
  const order: string[] = [];
  const hold: Array<() => void> = [];
  const first = turns(() => new Promise<void>((resolve) => { order.push("first"); hold.push(resolve); }));
  const second = turns(async () => { order.push("second"); throw new Error("boom"); });
  const third = turns(async () => { order.push("third"); });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(order, ["first"]);
  hold[0]!();
  await first;
  await assert.rejects(second, /boom/);
  await third;
  assert.deepEqual(order, ["first", "second", "third"]);
  await turns(async () => { order.push("fourth"); });
  assert.equal(order.at(-1), "fourth");
});

test("judges a panel once it has finished sliding in, however long that takes", async () => {
  const folder = site("slow-panel", {
    "index.html": page(`<h1>Slow panel</h1>
<style>
  .sheet { position: fixed; inset: auto 0 0; padding: 16px; background: #fff; color: #111; transform: translateY(100%); visibility: hidden; transition: transform 1.2s linear; }
  .sheet[data-open] { transform: none; visibility: visible; }
</style>
<button type="button" aria-haspopup="dialog" aria-expanded="false" aria-controls="sheet" style="min-height: 44px">Look</button>
<div class="sheet" id="sheet" role="dialog" aria-label="Look"><button type="button" style="height: 300px">Light</button></div>
<script>
  const opener = document.querySelector("[aria-haspopup]"), sheet = document.getElementById("sheet");
  const set = (open) => { sheet.toggleAttribute("data-open", open); opener.setAttribute("aria-expanded", String(open)); };
  opener.addEventListener("click", () => set(true));
  addEventListener("keydown", (event) => { if (event.key === "Escape") set(false); });
</script>`),
  });
  const report = await check({ targets: [folder], out: dir("slow-panel"), sizes: [[390, 844]], themes: ["light"], chromium, log: quiet });
  assert.deepEqual(report.findings.filter((finding) => finding.rule === "panel-off-screen").map((finding) => finding.shots.map((shot) => shot.detail)), []);
});
