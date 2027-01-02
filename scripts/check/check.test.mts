import assert from "node:assert/strict";
import { copyFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";

import { join } from "node:path";
import { describe, test } from "node:test";

import { chromium, webkit } from "playwright";
import { BUDGETS, check, knownKey, merge, RULES, type Finding, type Gate, type Report } from "../../registry/ouro/check/run.ts";
import { fragmentFocusScript } from "../../registry/ouro/lib/ouro/fragment-focus-script.ts";


import { axe, browser, dir, fixtures, page, quiet, run, site, spots, steady, two } from "./kit.mts";

// Part of Ouro check's Node side tests; scripts/check.test.mjs runs every file here under Node's coverage.

describe("Ouro check", () => {
  test("reports readiness phrases without gating, and passes live-sourced and unrelated uses", async () => {
    const result = await check({ targets: [fixtures], pages: "for-now-phrases-*.html", out: dir("for-now-phrases"), sizes: [[1440, 900]], themes: ["light"], measured: false, chromium, executablePath: browser, log: quiet });
    const found = result.findings.filter((f) => f.rule === "for-now");
    assert.deepEqual(found.map((f) => [f.page, f.detail, f.gated]).sort(), [
      ["/for-now-phrases-fail.html", 'says a test stage: "Experimental"', false],
      ["/for-now-phrases-fail.html", `says what isn't ready: "Not open yet"`, false],
      ["/for-now-phrases-fail.html", `says what isn't ready: "hasn't been proven in daily use yet"`, false],
      ["/for-now-phrases-fail.html", `says what isn't ready: "no native Codex plugin yet"`, false],
      ["/for-now-phrases-fail.html", `says what isn't ready: "not open for sign-ups yet"`, false],
    ]);
    const { code, err } = await run([fixtures, "--pages", "for-now-phrases-*.html", "--sizes", "1440x900", "--themes", "light", "--out", dir("for-now-phrases-exit")]);
    assert.equal(code, 0, err);
  });

  test("finds hidden animations in reduced and normal motion without repeating a target", async () => {
    const result = await check({ targets: [fixtures], pages: "hidden-animation-*.html", out: dir("hidden-animation"), sizes: two, themes: ["light"], chromium, log: quiet });
    const hidden = result.findings.filter(({ rule }) => rule === "hidden-animation");
    assert.deepEqual(hidden.map(({ page, width, element }) => [page, width, element]), [
      ["/hidden-animation-fail.html", 390, "div#hidden > div:nth-child(1)"],
      ["/hidden-animation-fail.html", 1440, "div#hidden > div:nth-child(1)"],
      ["/hidden-animation-fail.html", 1440, "div#hidden > div:nth-child(2)"],
    ]);
    assert.equal(new Set(hidden.map(({ page, width, theme, element }) => JSON.stringify([page, width, theme, element]))).size, hidden.length);
    assert.deepEqual(result.findings.filter(({ page }) => page === "/hidden-animation-pass.html"), []);
  });
  test("finds a wheel turning off its pivot once a size, in reduced and normal motion", async () => {
    const result = await check({ targets: [fixtures], pages: "off-pivot-*.html", out: dir("off-pivot"), sizes: two, themes: ["light"], chromium, log: quiet });
    assert.deepEqual(result.findings.filter(({ rule }) => rule === "off-pivot").map(({ page, width, element }) => [page, width, element]), [
      ["/off-pivot-fail.html", 390, "g#wheel"],
      ["/off-pivot-fail.html", 1440, "g#wheel"],
    ]);
    assert.deepEqual(result.findings.filter(({ page }) => page === "/off-pivot-pass.html"), []);
  });

  test("finds what a page throws or logs while the walk opens its popups, but not again what it said as it loaded", async () => {
    const folder = site("walk-errors", {
      "index.html": page(
        `<h1>Walked</h1><button aria-haspopup="menu" onclick="console.error('the menu could not open'); throw new Error('no items to show')">Menu</button>` +
          `<script>console.error("said as it loaded");</script>`,
      ),
    });
    const result = await check({ targets: [folder], out: dir("walk-errors"), sizes: [[1440, 900]], themes: ["light"], chromium, log: quiet });
    assert.deepEqual(result.findings.filter(({ rule }) => rule === "console-error").map(({ element }) => element).sort(), [
      "console.error: said as it loaded",
      "console.error: the menu could not open",
      "uncaught Error: no items to show",
    ]);
  });

  test("judges a carousel's clipped edge by its surface, not by its role", async () => {
    const carousel = (surface: string) => page(
      `<div style="width:200px;overflow:hidden"><div role="region" aria-roledescription="carousel" aria-label="Featured" tabindex="0" style="display:flex;gap:12px;width:200px;overflow-x:auto;background:${surface}">` +
      `<div style="flex:0 0 180px"><p>A slide with words at its edge.</p></div><div style="flex:0 0 180px"><p>Another slide.</p></div></div></div>`,
    );
    const folder = site("carousel-edges", { "same.html": carousel("white"), "step.html": carousel("#e8e9df") });
    const result = await check({ targets: [folder], out: dir("carousel-edges"), sizes: two, themes: ["light"], measured: false, chromium, log: quiet });
    assert.deepEqual(result.findings.filter((f) => f.rule === "cut-off-edge").map((f) => f.page), ["/same.html", "/same.html"]);
  });

  test("reads a scroller at its start, not where a script left it", async () => {
    const folder = site("scroll-state", {
      "scrolled.html": page(
        `<div id="list" style="width:200px;height:50px;overflow-y:auto;background:white"><div style="height:40px"></div><p style="height:30px;margin:0">A row of words.</p></div>` +
        `<script>document.getElementById("list").scrollTop = 20;</script>`,
      ),
    });
    const result = await check({ targets: [folder], out: dir("scroll-state"), sizes: two, themes: ["light"], measured: false, chromium, log: quiet });
    assert.ok(result.findings.some((f) => f.rule === "cut-off-edge"));
  });

  test("the clipped-text pass fixture gives its carousel a distinct surface", async () => {
    const result = await check({ targets: [fixtures], pages: "clipped-text-pass.html", out: dir("clipped-text-edge"), sizes: two, themes: ["light"], measured: false, chromium, log: quiet });
    assert.deepEqual(result.findings.filter((f) => f.rule === "cut-off-edge"), []);
  });

  test("the jank pass fixture gives its horizontal scroller a distinct surface", async () => {
    const result = await check({ targets: [fixtures], pages: "jank-pass.html", out: dir("jank-edge"), sizes: two, themes: ["light"], measured: false, chromium, log: quiet });
    assert.deepEqual(result.findings.filter((f) => f.rule === "cut-off-edge"), []);
  });

  test("the off-screen pass fixture gives its horizontal scroller a distinct surface", async () => {
    const result = await check({ targets: [fixtures], pages: "off-screen-pass.html", out: dir("off-screen-edge"), sizes: two, themes: ["light"], measured: false, chromium, log: quiet });
    assert.deepEqual(result.findings.filter((f) => f.rule === "cut-off-edge"), []);
  });

  test("edge-gutter gives a page that asks for the whole screen a phone's side insets when it is on its side, and no other page", async () => {
    const at = (fit: string) => page("<main style=\"padding:20px\"><h1>Beside the notch</h1></main>").replace("initial-scale=1", `initial-scale=1${fit}`);
    const folder = site("side-insets", { "cover.html": at(", viewport-fit=cover"), "plain.html": at("") });
    const result = await check({ targets: [folder], out: dir("side-insets"), sizes: [[844, 390], [390, 844]], themes: ["light"], measured: false, chromium, log: quiet });
    assert.deepEqual(result.findings.filter((f) => f.rule === "edge-gutter").map((f) => [f.page, f.width, f.detail]), [
      ["/cover.html", 844, 'h1 "Beside the notch": 36px from the left edge of a 844px screen, under the 59px margin'],
    ]);
  });

  test("a page laid out inside a phone's side insets reads as still, since it has them from its first frame", async () => {
    const folder = site("side-insets-still", { "index.html": page('<main style="padding:20px max(20px, env(safe-area-inset-right)) 20px max(20px, env(safe-area-inset-left))"><h1 style="font-size:120px;line-height:1">Beside the notch</h1></main>').replace("initial-scale=1", "initial-scale=1, viewport-fit=cover") });
    const result = await check({ targets: [folder], out: dir("side-insets-still"), sizes: [[844, 390]], themes: ["light"], chromium, log: quiet });
    assert.deepEqual(result.findings.filter((f) => ["layout-shift", "edge-gutter"].includes(f.rule)), []);
  });

  test("a page opened again inside a phone's side insets is reported by its second answer, and a page opened once by its only one", async () => {
    // The cookie tells the second visit apart. Node's HEAD request carries none, so it always succeeds.
    const press = '<button type="button" style="min-height:44px" onclick="navigator.sendBeacon(\'/pressed\')">Open</button>';
    let pressed = 0;
    const server = createServer((request, response) => {
      const again = /seen=1/.test(request.headers.cookie ?? "");
      if (request.url === "/pressed") pressed++;
      const failing = again && request.url !== "/unready";
      const words = !again ? `<h1>The first answer</h1>${press}` : failing ? `<h1>The second answer</h1>${press}` : '<p data-app-ready="false">Still on its way</p>';
      const html = page(words);
      response.writeHead(failing ? 503 : 200, { "content-type": "text/html", "set-cookie": "seen=1" }).end(request.url === "/once" ? html : html.replace("initial-scale=1", "initial-scale=1, viewport-fit=cover"));
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    try {
      const { port } = server.address() as { port: number };
      const result = await check({
        targets: ["/fails", "/unready", "/waived", "/once"].map((path) => `http://127.0.0.1:${port}${path}`),
        out: dir("second-answer"),
        sizes: [[844, 390]],
        themes: ["light"],
        measured: false,
        readyTimeout: 2000,
        config: { states: { "/fails": { open: ["text=Open"] } }, waive: { "/waived": { "http-error": "Asked for on purpose, to check the error page." } } },
        chromium,
        log: quiet,
      });
      assert.deepEqual(result.findings.filter((f) => ["http-error", "not-ready"].includes(f.rule)).map((f) => [f.page, f.rule, f.detail, f.gated]).sort(), [
        ["/fails (open)", "http-error", "answered 503", true],
        ["/fails", "http-error", "answered 503", true],
        ["/unready", "not-ready", "no ready signal in 2 s (ouro:ready, data-app-ready or a drawn h1)", true],
        ["/waived", "http-error", "answered 503", false],
      ]);
      assert.equal(pressed, 0, "no state is pressed on a page that failed");
    } finally {
      server.close();
    }
  });

  test("fragment-focus passes fragmentFocusScript as the item ships it, first in <body>, and names a copy a script adds to <head> as the page streams", async () => {
    // The pass page carries the item's own script, so the rule is tested against what apps install.
    assert.ok(readFileSync(join(fixtures, "fragment-focus-pass.html"), "utf8").includes(`<script>${fragmentFocusScript()}</script>`));
    const head = `<!doctype html><html lang="en"><meta charset="utf-8"><title>Fragment focus</title><link rel="stylesheet" href="data:text/css,p%7Bmargin:0%7D">`;
    const folder = site("fragment-focus", {
      "injected.html": `${head}<body><main data-app-ready="true"><h1>Fragment focus</h1><p>A script adds the copy as the page streams.</p></main><script type="text/plain" id="copy">${fragmentFocusScript()}</script><script>const copy = document.createElement("script"); copy.text = document.getElementById("copy").text; document.head.append(copy);</script><p>More of the page.</p></body>`,
    });
    const result = await check({ targets: [folder], out: dir("fragment-focus"), sizes: [[1440, 900]], themes: ["light"], measured: false, chromium, log: quiet });
    assert.deepEqual(
      result.findings.filter((f) => f.rule === "fragment-focus").map((f) => f.detail),
      ["fragmentFocusScript ran after the page was parsed, too late to hold it: render it as a plain inline <script>, not one a script adds"],
    );
  });

  test("finds each rule on its fail page and nothing on any pass page, with a report, a contact sheet and close-ups", async () => {
    const out = dir("rules");
    // long-lines is checked only against a declared measure, on main's paragraphs; "**" would also declare a measure on every
    // page's prose, which holds narrow-text off everywhere.
    const result = await check({ targets: [fixtures], out, sizes: two, themes: ["light"], axe, config: { measure: { "main p": "100 chars" } }, chromium, log: quiet });
    // http-error and not-ready are about the page, not its content, https about a site on the web, and dark-art compares
    // a light run with a dark one, text-size-unapplied needs the larger-text pass, and decision and hard-corner run only where the config declares them: each has tests of its own.
    // The wrap rules read where a font broke a page's lines, and the system font the other fixtures' words are set in breaks
    // them differently on a Mac and on CI's Linux: each wrap rule is held to its own pages, set in monospace. Near-miss reads the gaps the other rules' pages leave between their demo controls,
    // so it too is held to its own pages.
    const wrap = new Set(["early-break", "tall-heading", "one-word-line", "narrow-heading", "near-miss"]);
    for (const rule of RULES.filter((r) => r !== "http-error" && r !== "not-ready" && r !== "https" && r !== "no-duo-layout" && r !== "no-feel-look" && r !== "no-walk" && r !== "dark-art" && r !== "text-size-unapplied" && r !== "squircle-missing" && r !== "decision" && r !== "hard-corner")) {
      assert.ok(result.findings.some((f) => f.page === `/${rule}-fail.html` && f.rule === rule), `${rule} fires on its fail page`);
      const pass = result.findings.filter((f) => f.page === `/${rule}-pass.html` && (f.rule === rule || !wrap.has(f.rule)));
      assert.deepEqual(pass, [], `nothing fires on the ${rule} pass page`);
    }
    // What a card reveals is read hovered and then focused, and the finding says which showed it.
    const revealed = result.findings.filter((f) => f.page === "/clearance-fail.html" && f.rule === "clearance");
    assert.deepEqual(revealed.map((f) => [f.element, /^with (the pointer over|keyboard focus in) /.exec(f.detail)?.[1]]), [
      ['span "10:42 in the morning"', "the pointer over"],
      ['span "Enter opens this message"', "keyboard focus in"],
    ]);
    // axe runs only at the phone and laptop sizes.
    assert.ok(result.findings.some((f) => f.rule === "axe" && f.width === 390) && result.findings.some((f) => f.rule === "axe" && f.width === 1440));
    assert.deepEqual(result.findings.filter((f) => !f.gated).map((f) => f.rule).filter((rule) => rule !== "for-now"), [], "only for-now is reported without failing");
    assert.ok(result.gated.every((f) => f.rule !== "for-now"));
    // An update records a new rule's findings by the widths its run finished, so a finding goes by one name at both widths, less its size there.
    const fresh = new Set((JSON.parse(readFileSync(new URL("../../registry/ouro/check/new-rules.json", import.meta.url), "utf8")) as { rule: string }[]).map(({ rule }) => rule));
    const name = ({ knownAs = "", width }: Finding) => knownAs.replace(new RegExp(` \\([\\d.]+ at ${width}px\\)$`), "");
    const namesAt = (at: number, f: Finding) => result.findings.filter((g) => g.width === at && g.page === f.page && g.rule === f.rule && g.element === f.element).map(name);
    const renamed = result.findings.filter((f) => fresh.has(f.rule) && namesAt(f.width === 390 ? 1440 : 390, f).length > 0 && !namesAt(f.width === 390 ? 1440 : 390, f).includes(name(f)));
    assert.deepEqual(renamed.map((f) => `${f.rule} at ${f.width}: ${f.element}: ${f.detail}`), []);
    // A swap's finding carries its two controls' HTML, first drawn and at rest, so it explains itself.
    const swap = result.findings.find((f) => f.rule === "first-paint-swap")!.swap!;
    assert.match(swap.gone.first, /^<(button|a)\b/);
    assert.match(swap.taker.first, /^<(button|a)\b/);
    assert.match(swap.taker.rest, /^<(button|a)\b/);
    assert.ok(swap.gone.rest === null || /^<(button|a)\b/.test(swap.gone.rest));
    const fixturePages = readdirSync(fixtures, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith(".html"))
      .map((entry) => `/${entry.name}`)
      .sort();
    assert.equal(result.shots.length, fixturePages.length * two.length);
    const report = JSON.parse(readFileSync(join(out, "report.json"), "utf8")) as Report;
    assert.deepEqual(report.pages.map(({ page }) => page).sort(), fixturePages);
    // report.json says what it scanned, so a run that reached nothing reads differently from one with no findings
    // (#3864): every page, size and theme the sweep swept, with the elements and rules each visit read.
    assert.deepEqual(report.scanned, { pages: fixturePages.length, sizes: two.length, themes: 1, visits: fixturePages.length * two.length, ready: fixturePages.length * two.length, elements: report.shots.reduce((sum, s) => sum + s.elements, 0), rules: report.shots.reduce((sum, s) => sum + s.rules, 0) });
    assert.ok(report.scanned!.elements > 0 && report.scanned!.rules > 0);
    assert.ok(readFileSync(join(out, "summary.md"), "utf8").includes(`### Ouro check: ${fixturePages.length} pages at ${two.length} sizes, light, density 2 (1 above 3072px wide)\n`));
    for (const ref of report.pages) assert.ok(existsSync(join(out, "sheets", `${ref.name}.png`)), ref.name);
    for (const f of result.findings.filter((f) => f.closeUp)) {
      assert.ok(existsSync(join(out, f.closeUp!)) && existsSync(join(out, f.closeUp!.replace(/\.png$/, "-raw.png"))), f.closeUp);
      assert.ok(f.box && f.box.width > 0);
    }
    assert.deepEqual(readdirSync(join(out, "findings")).filter((file) => file.endsWith(".html")), [], "the composites' pages are removed");
  });

  test("a finding inside a [data-ouro-veil] layer is skipped, and the same page unveiled still fails", async () => {
    const fail = readFileSync(join(fixtures, "overlap-fail.html"), "utf8");
    const folder = site("veil", { "open.html": fail, "veiled.html": fail.replace("<section>", '<section data-ouro-veil="not designed">') });
    const result = await check({ targets: [folder], out: dir("veil"), sizes: [[1440, 900]], themes: ["light"], measured: false, chromium, log: quiet });
    assert.ok(result.findings.some((f) => f.page === "/open.html" && f.rule === "overlap"));
    assert.deepEqual(result.findings.filter((f) => f.page === "/veiled.html" && f.rule === "overlap"), []);
  });

  test("a title raised onto its own glass band over a picture, with data-ouro-allow, reads even when the band falls a few px short of the title", async () => {
    // Models Card's rise/glass band: title text stacked in the same grid cell as an (intentionally undersized, by a
    // few px, as a Linux font fallback's metrics can render it, #3575) glass layer over a picture. Without the
    // opt-out the geometric backing check can miss by that much and still fire; the opt-out reads regardless of the
    // glass's measured bounds, since the pattern is by design.
    const band = (allow: boolean) =>
      page(
        `<div style="display:grid;width:320px;overflow:hidden">` +
          `<img style="grid-area:1/1;width:320px;height:180px;object-fit:cover" src="data:image/gif;base64,R0lGODlhAQABAIAAAHd3dwAAACH5BAAAAAAALAAAAAABAAEAAAICRAEAOw==" alt="">` +
          `<div ${allow ? 'data-ouro-allow="overlap" data-ouro-allow-why="the title rises onto its own glass band over the media"' : ""} style="grid-area:1/1;align-self:end;display:grid">` +
          `<div style="grid-area:1/1;height:28px;align-self:end;background:rgba(255,255,255,0.95)"></div>` +
          `<div style="grid-area:1/1;align-self:end;padding:12px 0 12px 12px"><h3 style="margin:0">A risen title</h3></div>` +
          `</div>` +
          `</div>`,
      );
    const folder = site("rise-band", { "unmarked.html": band(false), "marked.html": band(true) });
    const result = await check({ targets: [folder], out: dir("rise-band"), sizes: [[1440, 900]], themes: ["light"], measured: false, chromium, log: quiet });
    assert.ok(result.findings.some((f) => f.page === "/unmarked.html" && f.rule === "overlap"));
    assert.deepEqual(result.findings.filter((f) => f.page === "/marked.html" && f.rule === "overlap"), []);
  });

  test("a decision in the config is a check: it fails where its expectation, count or only breaks, and holds where the page, width or a veil leaves it out", async () => {
    const folder = site("decisions", {
      "page.html": page(
        `<h1>People</h1><ul id="bar"><li class="act" style="border-radius:50%;width:40px;height:40px;display:block">A</li><li class="act" style="border-radius:8px;width:40px;height:40px;display:block">B</li><li class="other">C</li></ul>` +
          `<div class="place"><i class="label">one</i><i class="label">two</i></div><div class="place"><i class="label">three</i></div><div data-ouro-veil><b class="act" style="border-radius:50%">V</b></div><div hidden><b class="act"></b></div>`,
      ),
      "other.html": page(`<h1>Other</h1><p class="act">x</p>`),
    });
    const run = (decisions: Gate["decisions"]) => check({ targets: [folder], out: dir("decisions"), sizes: [[1440, 900], [390, 844]], themes: ["light"], measured: false, config: { decisions }, chromium, log: quiet });
    const found = async (decisions: Gate["decisions"]) => (await run(decisions)).findings.filter((f) => f.rule === "decision");
    const details = async (decisions: Gate["decisions"]) => [...new Set((await found(decisions)).map((f) => f.detail))];
    assert.deepEqual(await details([{ name: "ok", selector: "li.act", expect: { "border-radius": { match: "px" }, "@width": 40 } }]), ['"ok": border-radius is 50%, which does not match px']);
    assert.deepEqual(await details([{ name: "size", selector: "li.act", expect: { "@height": { min: 41 }, "@x": { max: 1 }, "@y": { not: 0 } } }]), ['"size": @height is 40, under 41', '"size": @x is 56, over 1']);
    assert.deepEqual(await details([{ name: "sq", selector: "li.act", expect: { "border-radius": { not: "50%" } } }]), ['"sq": border-radius is 50%, which it must not be']);
    assert.deepEqual(await details([{ name: "bar", selector: "#bar li", only: ".act" }]), ['"bar": li.other is not .act']);
    const counts = (await found([{ name: "one label", selector: ".label", within: ".place", count: { max: 1 } }, { name: "two acts", selector: "li.act", count: 2, pages: "/page.html", width: { min: 1000 } }, { name: "some", selector: ".none", count: { min: 1 } }, { name: "exact", selector: ".none", count: 1 }])).filter((f) => f.width === 1440);
    assert.deepEqual([...new Set(counts.map((f) => f.detail))].sort(), ['"exact": 0 found, 1 of .none wanted', '"one label": in div.place 2 found, 0 to 1 of .label wanted', '"some": 0 found, at least 1 of .none wanted']);
    // Outside its page glob or width, a decision is not judged.
    assert.deepEqual([...new Set((await found([{ name: "p", selector: ".none", count: 1, pages: "other.html" }])).map((f) => f.page))], ["/other.html"]);
    assert.deepEqual([...new Set((await found([{ name: "w", selector: ".none", count: 1, width: { max: 400 } }])).map((f) => f.width))], [390]);
    assert.deepEqual(await details([{ name: "bad", selector: "[", count: 1 }, { name: "bad within", selector: "li", within: "[", count: 1 }]), ['"bad": [ is not a CSS selector', '"bad within": [ is not a CSS selector']);
  });

  test("squircle-missing fires in WebKit without corner-shape, on its fail page only, and never in Chromium, which draws it", async () => {
    const options = { targets: [fixtures], pages: "squircle-missing-*.html", sizes: two, themes: ["light"] as string[], log: quiet };
    const seen = await check({ ...options, out: dir("wkwebview"), engine: "wkwebview", chromium: webkit });
    assert.deepEqual([...new Set(seen.findings.filter((f) => f.rule === "squircle-missing").map((f) => f.page))], ["/squircle-missing-fail.html"]);
    const native = await check({ ...options, out: dir("native"), chromium });
    assert.deepEqual(native.findings.filter((f) => f.rule === "squircle-missing"), []);
  });

  test("a finding inside a [data-ouro-veil] layer is skipped, and the same page unveiled still fails", async () => {
    const fail = readFileSync(join(fixtures, "overlap-fail.html"), "utf8");
    const folder = site("veil", { "open.html": fail, "veiled.html": fail.replace("<section>", '<section data-ouro-veil="not designed">') });
    const result = await check({ targets: [folder], out: dir("veil"), sizes: [[1440, 900]], themes: ["light"], measured: false, chromium, log: quiet });
    assert.ok(result.findings.some((f) => f.page === "/open.html" && f.rule === "overlap"));
    assert.deepEqual(result.findings.filter((f) => f.page === "/veiled.html" && f.rule === "overlap"), []);
  });

  test("a sharded run, merged, finds what one run does, with every shot, and a config gates the merge again", async () => {
    const sizes: [number, number][] = [[320, 640], [390, 844], [1440, 900]];
    const options = { targets: [fixtures], pages: "*-fail.html", sizes, themes: ["light", "dark"], axe, config: { measure: { "**": "100 chars" } }, chromium, log: quiet };
    const shards = [dir("shard"), dir("shard"), dir("shard")];
    // The whole run and the three shards are independent, so they run side by side.
    const [whole, ...parts] = await Promise.all([
      check({ ...options, out: dir("whole") }),
      ...shards.map((out, i) => check({ ...options, out, shard: [i + 1, 3] })),
    ]);
    assert.ok(parts.every((part) => part.shard && part.findings.length < whole.findings.length));
    assert.match(readFileSync(join(shards[0]!, "summary.md"), "utf8"), /, shard 1\/3$/m);
    const merged = await merge({ dirs: shards, out: dir("merged"), chromium });
    // dropped-frames reads real frame timing: four check() runs sharing this runner on purpose can still read one
    // extra or missing sample from run to run even once serialized (#3503), so it's left out of this merge-equals-
    // whole comparison the way the measured-rules test above already leaves it out of its own (#3836).
    assert.deepEqual(spots(steady(merged.findings)), spots(steady(whole.findings)));
    assert.equal(merged.cornerChecks, true);
    assert.equal(merged.shots.length, whole.shots.length);
    const failPages = readdirSync(fixtures, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith("-fail.html"))
      .map((entry) => `/${entry.name}`)
      .sort();
    assert.deepEqual(merged.pages.map(({ page }) => page).sort(), failPages);
    assert.deepEqual(whole.pages.map(({ page }) => page).sort(), failPages);
    // A merge sums the shards' own coverage rather than reading one shard's, so scanned.visits is every shard's
    // shots added together, the same total a single whole run reads from its own.
    assert.deepEqual(merged.scanned, whole.scanned);
    assert.ok(merged.scanned!.visits > 0 && merged.scanned!.ready > 0 && merged.scanned!.elements > 0 && merged.scanned!.rules > 0);
    assert.equal(steady(merged.findings).filter((f) => f.closeUp).length, steady(whole.findings).filter((f) => f.closeUp).length);
    assert.deepEqual(merged.gated, merged.findings.filter((f) => f.rule !== "for-now"));
    const waived = await merge({ dirs: shards, out: dir("merged"), config: { waive: { "axe-*": { "*": "an axe fixture" }, "/overlap-fail.html": { overlap: "an overlap fixture" } } }, chromium, executablePath: browser });
    assert.ok(waived.gated.length > 0 && waived.gated.every((f) => !f.page.startsWith("/axe-") && !(f.page === "/overlap-fail.html" && f.rule === "overlap")));
    assert.ok(waived.findings.some((f) => !f.gated && f.rule === "overlap"));
  });

  test("a shard count that shares a factor with the page stride still gives every page and size to one shard", async () => {
    const options = { targets: [fixtures], pages: "axe-fail.html", sizes: [[390, 844]] as [number, number][], themes: ["light"], axe, chromium, log: quiet };
    const reports = await Promise.all([1, 2, 3, 4, 5, 6, 7].map((k) => check({ ...options, out: dir("stride"), shard: [k, 7] })));
    assert.deepEqual(reports.map((report) => report.pages.length), [1, 0, 0, 0, 0, 0, 0]);
  });

  test("a page's two themes go to different shards, and each shard shots only its theme", async () => {
    const options = { targets: [fixtures], pages: "axe-fail.html", sizes: [[390, 844]] as [number, number][], themes: ["light", "dark"], axe, chromium, log: quiet };
    const reports = await Promise.all([1, 2].map((k) => check({ ...options, out: dir("themes"), shard: [k, 2] })));
    assert.deepEqual(reports.map((report) => [...new Set(report.shots.map((shot) => shot.theme))]), [["light"], ["dark"]]);
  });

  test("with pageWeights, a page's two themes are dealt by weight to different shards, each shotting only its theme", async () => {
    const options = { targets: [fixtures], pages: "axe-fail.html", sizes: [[390, 844]] as [number, number][], themes: ["light", "dark"], axe, config: { pageWeights: { "/axe-fail.html": 5 } }, chromium, log: quiet };
    const reports = await Promise.all([1, 2].map((k) => check({ ...options, out: dir("weighted"), shard: [k, 2] })));
    assert.deepEqual(reports.map((report) => [...new Set(report.shots.map((shot) => shot.theme))]), [["light"], ["dark"]]);
  });

  test("steady drops only dropped-frames, which four racing check() runs can read once more or less on either side (#3836)", () => {
    const base = (rule: string, theme = "light"): Finding => ({ site: "fixtures", page: "/jump-fail.html", width: 1440, height: 900, theme, rule, element: 'pressing button "Lobby": the page', detail: "", gated: true });
    const whole = [base("jump"), base("dropped-frames")];
    // An extra dropped-frames finding, as a shard reading a longer frame gap than the whole run did (or the reverse)
    // would add: not a real difference, so steady drops it from both sides before they're compared.
    const merged = [...whole, base("dropped-frames", "dark")];
    assert.deepEqual(spots(steady(merged)), spots(steady(whole)));
    // An extra finding of any other rule is still a real difference: steady must not hide it too.
    const otherRule = [...whole, base("jump", "dark")];
    assert.notDeepEqual(spots(steady(otherRule)), spots(steady(whole)));
  });

  test("passes a finding ouro-check.json knows, as an update seeds it for a rule it brings, and still fails another of that rule", async () => {
    const folder = site("known", { "off-theme-fail.html": readFileSync(join(fixtures, "off-theme-fail.html"), "utf8") });
    const options = { targets: [folder], sizes: [[1440, 900]] as [number, number][], themes: ["light"], chromium, log: quiet };
    const first = await check({ ...options, out: dir("known") });
    const [kept, ...rest] = first.findings.filter((f) => f.rule === "off-theme");
    assert.ok(kept && rest.length > 0);
    const again = await check({ ...options, out: dir("known"), config: { known: { "off-theme": [knownKey(kept)] } } });
    assert.deepEqual(again.findings.filter((f) => !f.gated).map((f) => f.detail), [kept.detail]);
    assert.equal(again.gated.length, first.gated.length - 1);
    // Every finding of a page is reported, past the 40 a page's other rules stop at, so a record of them is complete.
    const rules = Array.from({ length: 45 }, (_, i) => `.k${i} { padding: ${17 + i * 4}px; }`).join("\n");
    const many = site("known-many", { "index.html": `<!doctype html><html lang="en"><title>Many</title><style>:root { --spacing: 0.25rem; } ${rules}</style><main>${Array.from({ length: 45 }, (_, i) => `<p class="k${i}">Line ${i}</p>`).join("")}</main></html>` });
    const all = await check({ ...options, targets: [many], out: dir("known") });
    assert.equal(all.findings.filter((f) => f.rule === "off-scale").length, 45);
  });

  test("--rename-known writes a new build's component ids into the known findings, once, and leaves that run failing", async () => {
    const built = (id: string) => site("built", { "index.html": `<!doctype html><html lang="en"><title>Built</title><style>:root { --spacing: 0.25rem; } .does[data-astro-cid-${id}] { padding: 17px; }</style><main><p class="does" data-astro-cid-${id}>Line</p></main></html>` });
    const cwd = dir("rename");
    const file = join(cwd, "ouro-check.json");
    const flags = ["--sizes", "1440x900", "--themes", "light", "--no-axe", "--no-measured", "--config", "ouro-check.json"];
    const gated = () => (JSON.parse(readFileSync(join(cwd, "ouro-check/report.json"), "utf8")) as Report).findings.filter((f) => f.rule === "off-scale" && f.gated).length;
    const known = (id: string) => `{ "known": { "off-scale": [".does[data-astro-cid-${id}] sets padding: 17px, a fixed spacing", ".gone[data-astro-cid-c9d8e7f6] sets gap: 3px, a fixed spacing"] } }\n`;
    writeFileSync(file, known("lo5sges7"));
    const rebuilt = built("xx5lwln7");
    assert.match((await run([rebuilt, ...flags], { cwd })).out, /1 component\(s\) have the known findings of one that is gone.*--rename-known/);
    assert.equal(readFileSync(file, "utf8"), known("lo5sges7"));
    assert.match((await run(["merge", "ouro-check", "--out", "ouro-check", "--rename-known"], { cwd })).out, /Renamed 1 component id\(s\) in ouro-check\.json's known findings\. Review.*\n· data-astro-cid-lo5sges7 → data-astro-cid-xx5lwln7/);
    assert.equal(readFileSync(file, "utf8"), known("xx5lwln7"));
    assert.equal(gated(), 1);
    assert.match((await run([rebuilt, ...flags, "--rename-known"], { cwd })).out, /Renamed 0 component id\(s\) in ouro-check\.json's known findings\./);
    assert.equal(gated(), 0);
    for (const part of [["--pages", "/"], ["--shard", "1/2"]]) assert.match((await run([rebuilt, ...part, "--rename-known"], { cwd })).err, /reads the whole site/);
    await run([rebuilt, ...flags, "--shard", "1/2", "--out", "half"], { cwd });
    assert.match((await run(["merge", "half", "--rename-known"], { cwd })).err, /reads the whole site/);
    writeFileSync(file, known("lo5sges7").replace("17px", "18px"));
    assert.match((await run([rebuilt, ...flags, "--rename-known"], { cwd })).out, /read theirs yourself: data-astro-cid-xx5lwln7/);
  });

  test("a finding recorded at one width is known at every other width, and still says the size it is drawn at", async () => {
    const heavy = readFileSync(join(fixtures, "heavy-image-fail.html"), "utf8");
    const html = heavy.replace('width="200" height="150"', 'style="width:25vw"').replace("</main>", `<ul style="list-style:none;padding:0"><li style="height:10vw"></li><li>Rye</li></ul></main>`);
    const folder = site("known-widths", { "index.html": html });
    const options = { targets: [folder], themes: ["light"], measured: false, chromium, log: quiet };
    const of = (report: Report, rule: string) => report.findings.filter((f) => f.rule === rule);
    const phone = await check({ ...options, sizes: [[390, 844]] as [number, number][], out: dir("known-widths") });
    for (const rule of ["heavy-image", "blank-row"]) {
      const [first] = of(phone, rule);
      assert.ok(first?.gated, rule);
      const others = await check({ ...options, sizes: [[320, 568], [768, 1024]] as [number, number][], out: dir("known-widths"), config: { known: { [rule]: [first.knownAs!] } } });
      const again = of(others, rule);
      assert.deepEqual(again.map((f) => [f.width, f.gated]), [[320, false], [768, false]], rule);
      assert.equal(new Set([first, ...again].map((f) => f.detail)).size, 3, `${rule} says its size at each width`);
      // What an earlier version recorded, the words with one width's numbers, still passes at that width.
      const old = await check({ ...options, sizes: [[390, 844]] as [number, number][], out: dir("known-widths"), config: { known: { [rule]: [first.detail] } } });
      assert.deepEqual(of(old, rule).map((f) => f.gated), [false], rule);
    }
  });

  test("knownKey keeps one page-wide finding from passing every page, and one picture from passing another", () => {
    const key = (rule: string, element: string, detail: string) => knownKey({ rule, element, detail });
    assert.equal(key("near-miss", "div.a and div.b", "3.4px apart: more than 0"), "div.a and div.b");
    assert.equal(key("squircle-paint", "page", "could not run at 390×844"), "could not run at 390×844");
    assert.equal(key("giant-text", "the page's running text", "most of it is drawn at 32px (410 characters); keep"), "most of it is drawn at 32px; keep");
    assert.notEqual(key("heavy-image", "img", "a 345 KB file of 3164×2828 drawn at 604×540: offer"), key("heavy-image", "img", "a 346 KB file of 3164×2828 drawn at 604×540: offer"));
    assert.equal(key("off-theme", "p", "#777 is off the theme; use var(--muted)"), "#777 is off the theme");
  });

  test("reads the first-run rules in the app's own words from ouro-check.json's firstRun", async () => {
    const page = `<!doctype html><html lang="en"><title>Signed out</title><main data-ouro-session="signed-out"><h1>Feed</h1><p>Zilch to show</p><button>Join in</button></main></html>`;
    const folder = site("first-run-words", { "index.html": page });
    const options = { targets: [folder], sizes: [[1440, 900]] as [number, number][], themes: ["light"], measured: false, chromium, log: quiet };
    const plain = await check({ ...options, out: dir("first-run-words") });
    assert.deepEqual(plain.findings.filter((f) => f.rule === "signed-out-empty"), []);
    const own = await check({ ...options, out: dir("first-run-words"), config: { firstRun: { empty: "^zilch\\b" } } });
    assert.deepEqual(own.findings.filter((f) => f.rule === "signed-out-empty").map((f) => f.element), ['p "Zilch to show"']);
    const card = `<!doctype html><html lang="es"><title>Cocina</title><main><h1>Cocina</h1><p>Tus recetas.</p></main><div style="position:fixed;bottom:20px;width:300px"><p>Instala la app</p><button>Ahora no</button></div></html>`;
    const cards = { ...options, targets: [site("put-away-words", { "index.html": card })] };
    const unasked = async (config?: Gate) => (await check({ ...cards, out: dir("put-away-words"), ...(config ? { config } : {}) })).findings.filter((f) => f.rule === "opens-unasked").length;
    assert.deepEqual([await unasked(), await unasked({ firstRun: { putAway: "^ahora no$" } })], [0, 1]);
  });

  // Each page asks for the same thing in another shape. The late one closes when the page Ari lost did (ouro-ui-core#245),
  // the hidden input is the one Base UI draws beside a radio, and the redrawn one is a framework's new element for the same question.
  // next.html asks its own questions with the same answers, as the next page of a survey does.
  test("picks an answer where more is asked, and finds a dialog or page that closes or moves on, not one that stays or asks one question", async () => {
    const radios = (name: string, press = "") => `<fieldset><legend>${name}</legend><label><input type="radio" name="${name}" ${press}> One</label><label><input type="radio" name="${name}"> Two</label></fieldset>`;
    const note = `<label>Note <textarea></textarea></label>`;
    const html = (body: string) => `<!doctype html><html lang="en"><title>Asks</title><main><h1>Asks</h1>${body}</main></html>`;
    const dialog = (body: string) => html(`<button aria-haspopup="dialog" onclick="d.showModal()">Open</button><dialog id="d" aria-label="Form">${body}<button onclick="d.close()">Send</button></dialog>`);
    const aria = (name: string, press = "") => `<div role="radiogroup" aria-label="${name}"><button role="radio" aria-checked="false" onclick="${press}">One</button><input type="radio" name="${name}" aria-hidden="true" tabindex="-1" style="position:absolute;width:1px;height:1px"></div>`;
    const folder = site("closes-on-answer", {
      "fails-late.html": dialog(radios("size", `onchange="setTimeout(() => d.close(), 700)"`) + note),
      "fails-second-group.html": dialog(aria("Size", "d.close()") + aria("Colour")),
      "fails-page-moves-on.html": html(`<form>${radios("size", `onchange="location.href='next.html'"`)}${note}</form>`),
      "fails-behind-a-notice.html": html(`<form>${radios("size", `onchange="location.href='next.html'"`)}${note}</form><div role="dialog" aria-label="Cookies">Cookies<button>Fine</button></div>`),
      "fails-hidden-radio.html": html(`<button aria-haspopup="dialog" onclick="d.showModal()">Open</button><dialog id="d" aria-label="Form"><label><input type="radio" name="s" onchange="d.close()" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)"> Small</label>${note}</dialog><div role="dialog" aria-label="Cookies">Cookies<button>Fine</button></div>`),
      "fails-same-elements.html": html(`<form><fieldset><legend id="q">Size</legend><label><input type="radio" name="a" onchange="q.textContent='Colour';n.textContent='Address';this.checked=false"> One</label></fieldset><label for="t" id="n">Note</label><textarea id="t"></textarea></form>`),
      "fails-already-open.html": html(`<button aria-expanded="false" onclick="m.hidden = false">Menu</button><p id="m" hidden>Links</p><div role="dialog" id="s" aria-label="Survey">${radios("size", `onchange="s.remove()"`)}${note}</div>`),
      "next.html": html(`<form><fieldset><legend>Later</legend><label><input type="radio" name="later" checked> One</label></fieldset></form>`),
      "stays.html": dialog(radios("size") + note),
      "stays-redrawn.html": dialog(`<div id="r">${radios("size", `onchange="r.innerHTML = R"`)}${note}</div><script>const R = r.innerHTML</script>`),
      "stays-without-a-field.html": html(`<form>${radios("contact", `onchange="m.hidden = true"`)}<label id="m">Address <input type="email"></label></form>`),
      "never-picked.html": dialog(`<div data-ouro-check-no-press>${radios("size", `onchange="d.close()"`)}</div>${note}`),
      "one-question.html": dialog(`<input type="search" aria-label="Find">${aria("Size", "d.close()")}`),
      "one-question-filter.html": dialog(`<input placeholder="Search sizes">${radios("size", `onchange="d.close()"`)}`),
      "one-question-page.html": html(`<form>${radios("size", `onchange="location.href='next.html'"`)}</form><form><label>Email <input type="email"></label></form>`),
      "one-question-no-form.html": html(`${radios("size", `onchange="location.href='next.html'"`)}<label>Email <input type="email"></label>`),
      "allowed.html": dialog(`<div data-ouro-allow="closes-on-answer" data-ouro-allow-why="a test">${radios("size", `onchange="d.close()"`)}</div>${note}`),
    });
    const result = await check({ targets: [folder], out: dir("closes-on-answer"), sizes: [[390, 844], [1440, 900]], themes: ["light"], chromium, log: quiet });
    const found = result.findings.filter((f) => f.rule === "closes-on-answer").map((f) => `${f.page} ${f.width} ${f.element}: ${f.detail.split(" closed")[0]}`);
    const at = (page: string, rest: string) => [390, 1440].map((width) => `/${page}.html ${width} ${rest}`);
    assert.deepEqual(found.sort(), [
      ...at("fails-already-open", 'answering "One": the dialog'),
      ...at("fails-behind-a-notice", 'answering "One": the page'),
      ...at("fails-hidden-radio", 'opening button "Open": answering "Small": the dialog'),
      ...at("fails-late", 'opening button "Open": answering "One": the dialog'),
      ...at("fails-page-moves-on", 'answering "One": the page'),
      ...at("fails-same-elements", 'answering "One": the page'),
      ...at("fails-second-group", 'opening button "Open": answering "One": the dialog'),
    ].sort());
  });

  test("measures layout shift, first content and each press against their budgets, presses at one size and theme, and records each number", async () => {
    const out = dir("measured");
    const sizes: [number, number][] = [[390, 844], [1280, 800]];
    const pages = ["inp", "layout-shift", "first-content"].flatMap((rule) => ["fail", "pass"].map((kind) => `${rule}-${kind}.html`));
    const folder = site("measured", Object.fromEntries(pages.map((file) => [file, readFileSync(join(fixtures, file), "utf8")])));
    const result = await check({ targets: [folder], out, sizes, themes: ["dark", "light"], chromium, log: quiet });
    const measured = result.findings.filter((f) => f.rule === "inp" || f.rule === "layout-shift" || f.rule === "first-content");
    assert.deepEqual(new Set(measured.map((f) => f.page)), new Set(["/inp-fail.html", "/layout-shift-fail.html", "/first-content-fail.html"]));
    // Pressed at the widest size given, without 1440×900, in the first theme only.
    const pressed = measured.filter((f) => f.rule === "inp");
    assert.deepEqual(pressed.map((f) => `${f.width}x${f.height} ${f.theme} ${f.element}`), ['1280x800 dark button#slow "Save"']);
    assert.ok(pressed[0]!.value! >= 400 && pressed[0]!.budget === BUDGETS.inp && pressed[0]!.unit === "ms", pressed[0]!.detail);
    assert.match(pressed[0]!.detail, /^\d+ ms from the press to its paint at the 75th percentile of 5 presses, over the budget of 200 ms$/);
    // Pressed five times, and gated on the 75th percentile of the five.
    const samples = pressed[0]!.samples!;
    assert.equal(samples.length, 5);
    assert.equal(pressed[0]!.value, [...samples].sort((a, b) => a - b)[3]);
    const shifted = measured.find((f) => f.rule === "layout-shift")!;
    assert.ok(shifted.value! > BUDGETS["layout-shift"] && shifted.budget === BUDGETS["layout-shift"] && shifted.unit === "", shifted.detail);
    assert.equal(shifted.element, "div#board");
    const late = measured.find((f) => f.rule === "first-content")!;
    assert.ok(late.value! >= 3000 && late.unit === "ms" && late.element.startsWith('p#late "This paragraph'), late.detail);
    // Over budget on the second load too, so each is reported once, at the lower of its two loads.
    for (const f of measured.filter((f) => f.rule === "first-content")) {
      assert.equal(f.samples?.length, 2, f.detail);
      assert.ok(f.samples!.every((s) => s > BUDGETS["first-content"]), f.detail);
      assert.equal(f.value, Math.min(...f.samples!));
      assert.match(f.detail, /^\d+ ms to its largest content at best of two loads \(\d+ ms, then \d+ ms\), over the budget of 2500 ms$/);
    }
    for (const f of measured.filter((f) => f.closeUp)) assert.ok(existsSync(join(out, f.closeUp!)), f.closeUp);
    const report = JSON.parse(readFileSync(join(out, "report.json"), "utf8")) as Report;
    assert.ok(report.findings.some((f) => f.rule === "inp" && f.value === pressed[0]!.value && f.budget === 200 && f.unit === "ms" && f.samples!.length === 5));
    assert.ok(report.findings.filter((f) => f.rule !== "inp" && f.rule !== "first-content").every((f) => !("samples" in f)));
    assert.ok(report.findings.filter((f) => f.rule === "overlap" || f.rule === "axe").every((f) => !("value" in f)));
    assert.ok(result.shots.some((s) => s.page === "/inp-fail.html" && s.width === 1280 && s.theme === "dark" && s.count === 1));

    // First content is what the page drew on arrival, read before any rule scrolls it: this page draws a large block
    // whenever it scrolls, which the corner rule does to reach the rounded picture far down, once the page has settled
    // (a 1.6 s fade holds it). A script's scroll doesn't end largest-contentful-paint as a person's does.
    const below = site("below", {
      "below.html": page(`<h1>Arrived</h1><p style="animation:fade 1.6s">Here at once.</p><style>@keyframes fade{from{opacity:.5}}</style><div style="height:3000px"></div><div style="border-radius:16px;overflow:hidden"><img src="picture-960.png" alt="A wide field" width="960" height="540" style="display:block;width:100%;height:auto"></div><script>addEventListener("scroll", () => { if (document.getElementById("late")) return; const p = document.createElement("p"); p.id = "late"; p.style.cssText = "position:fixed;inset:20px;margin:0;font-size:48px;background:#fff"; p.textContent = "Drawn on a scroll. ".repeat(40); document.body.append(p); }, { once: true });</script>`),
    });
    copyFileSync(join(fixtures, "picture-960.png"), join(below, "picture-960.png"));
    const quick = await check({ targets: [below], out: dir("below"), sizes: [[1440, 900]], themes: ["light"], config: { budgets: { "first-content": 1500 } }, chromium, log: quiet });
    assert.deepEqual(quick.findings.filter((f) => f.rule === "first-content").map((f) => f.element), []);

    // Budgets from the config, and none with the measured rules off.
    const config = { budgets: { inp: 5000, "layout-shift": 5, "first-content": 60000 } };
    const relaxed = await check({ targets: [folder], out: dir("measured"), pages: "*-fail.html", sizes: [[1440, 900]], themes: ["light"], config, chromium, log: quiet });
    assert.deepEqual(relaxed.findings.filter((f) => f.value !== undefined && f.rule !== "dropped-frames"), []);
    const off = await check({ targets: [folder], out: dir("measured"), pages: "*-fail.html", sizes: [[1440, 900]], themes: ["light"], measured: false, chromium, log: quiet });
    assert.deepEqual(off.findings, []);
  });

  test("drops a first content over budget when its second load is within budget, since one slow response is the runner", async () => {
    const picture = readFileSync(join(fixtures, "picture-960.png"));
    const held: string[] = [];
    const server = createServer((request, response) => {
      if (request.url !== "/slow.png") {
        return response.writeHead(200, { "content-type": "text/html" }).end('<!doctype html><html lang="en"><meta charset="utf-8"><title>Slow picture</title><main><h1>Slow picture</h1><img src="/slow.png" width="960" height="540" alt="A wide field" style="display:block;width:100%;height:auto"></main>');
      }
      // Held for three seconds on the first request only, as a busy runner holds one load.
      held.push(request.url);
      const send = () => response.writeHead(200, { "content-type": "image/png" }).end(picture);
      if (held.length === 1) setTimeout(send, 3000);
      else send();
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const { port } = server.address() as { port: number };
    try {
      const result = await check({ targets: [`http://127.0.0.1:${port}/`], out: dir("second-load"), sizes: [[390, 844]], themes: ["light"], config: { walk: false }, chromium, log: quiet });
      assert.deepEqual(result.findings.filter((f) => f.rule === "first-content"), []);
      assert.equal(held.length, 2);
    } finally {
      await new Promise((done) => server.close(done));
    }
  });

  test("keeps a first content over budget when its second load does not reach the page", async () => {
    // The first load's two requests for the page (the check's HEAD and the browser's GET) answer; each later one fails.
    let asked = 0;
    const server = createServer((request, response) => {
      if (request.url !== "/") return response.writeHead(404).end();
      asked++;
      if (asked > 2) return response.writeHead(500).end("gone");
      response.writeHead(200, { "content-type": "text/html" }).end(readFileSync(join(fixtures, "first-content-fail.html")));
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    const { port } = server.address() as { port: number };
    try {
      const result = await check({ targets: [`http://127.0.0.1:${port}/`], out: dir("second-fails"), sizes: [[390, 844]], themes: ["light"], chromium, log: quiet });
      const found = result.findings.filter((f) => f.rule === "first-content");
      assert.equal(found.length, 1);
      assert.ok(found[0]!.value! >= 3000 && found[0]!.samples === undefined, found[0]!.detail);
    } finally {
      await new Promise((done) => server.close(done));
    }
  });

  test("presses only what a page or the config lists, never a destructive control, as often as the config says", async () => {
    const slow = '<script>for (const b of document.querySelectorAll("button")) b.addEventListener("click", () => { const t = performance.now(); while (performance.now() - t < 400); });</script>';
    const folder = site("opt-in", {
      "page.html": page(`<h1>Opt in</h1><button id="save" type="button">Save</button><button id="delete" type="button" class="bg-destructive">Delete</button><button id="buy" type="button" data-ouro-check-no-press>Buy</button>${slow}`),
    });
    const run = (config: Gate) => check({ targets: [folder], out: dir("opt-in"), sizes: [[1440, 900]], themes: ["light"], config, chromium, log: quiet });
    const inp = (result: { findings: Finding[] }) => result.findings.filter((f) => f.rule === "inp");
    // Nothing is listed: nothing is pressed.
    assert.deepEqual(inp(await run({})), []);
    // A listed control is pressed, as often as pressRepeat says.
    const listed = inp(await run({ press: ["#save"], pressRepeat: 3 }));
    assert.deepEqual(listed.map((f) => f.element), ['button#save "Save"']);
    assert.equal(listed[0]!.samples!.length, 3);
    // A destructive or opted-out control is never pressed, even when listed.
    assert.deepEqual(inp(await run({ press: ["#delete", "#buy", ".bg-destructive"] })), []);
    await assert.rejects(run({ press: ["[unclosed"] }), /ouro-check.json's "press" has a selector the browser refuses: /);
  });

  test("pressAll presses each Ouro button, switch, checkbox, tab and menu item by name, with the page opened again after each, and never a link, a submit, a destructive or an opted-out one", async () => {
    // Each control is slow; the first, once pressed, removes the second from the page, which a later control must not see.
    const slow = '<script>for (const el of document.querySelectorAll("[data-ouro-control], #plain")) el.addEventListener("click", () => { const t = performance.now(); while (performance.now() - t < 400); });</script>';
    const gone = '<script>document.getElementById("first").addEventListener("click", () => document.getElementById("second")?.remove());</script>';
    const folder = site("press-all", {
      "page.html": page(
        `<h1>All</h1><button id="first" type="button" data-ouro-control="button">First</button><button id="second" type="button" data-ouro-control="button">Second</button>` +
          `<div role="switch" aria-checked="false" tabindex="0" data-ouro-control="switch">Wi-Fi</div><div role="tab" tabindex="0" data-ouro-control="tabs">Inbox</div>` +
          `<a href="#x" role="button" data-ouro-control="button">Away</a><form><button data-ouro-control="button">Send</button></form>` +
          `<button type="button" data-ouro-control="button" class="bg-destructive">Delete</button>` +
          `<button type="button" data-ouro-control="button" data-ouro-allow="inp" data-ouro-allow-why="opens a native picker">Pick</button>` +
          `<button id="plain" type="button">Plain</button>${slow}${gone}`,
      ),
    });
    const run = (config: Gate) => check({ targets: [folder], out: dir("press-all"), sizes: [[1440, 900]], themes: ["light"], config, chromium, log: quiet });
    const inp = (result: { findings: Finding[] }) => result.findings.filter((f) => f.rule === "inp");
    // Off unless set.
    assert.deepEqual(inp(await run({})), []);
    const all = inp(await run({ pressAll: true, pressRepeat: 2 }));
    assert.deepEqual(all.map((f) => f.element), ['button#first "First"', 'button#second "Second"', 'div "Wi-Fi"', 'div "Inbox"']);
    assert.ok(all.every((f) => f.samples!.length === 2 && f.budget === BUDGETS.inp && f.unit === "ms"));
    // A cap on the controls a page presses.
    assert.deepEqual(inp(await run({ pressAll: true, pressRepeat: 1, pressLimit: 1 })).map((f) => f.element), ['button#first "First"']);
  });

  test("presses in a context of its own, so what a press saves reaches no other page", async () => {
    // The pages after the pressed one load slowly, so the tab that pressed takes the last page next.
    const slow = page("<h1>Slow</h1>", '<script>document.documentElement.setAttribute("data-app-ready", "false"); setTimeout(() => document.documentElement.setAttribute("data-app-ready", "true"), 2500);</script>');
    const folder = site("pressed", {
      "a-press.html": page('<h1>Press</h1><button type="button" data-ouro-check-press onclick="localStorage.setItem(\'pressed\', \'1\')">Remember</button>'),
      "b-slow.html": slow,
      "c-slow.html": slow,
      "d-slow.html": slow,
      "e-reads.html": page('<h1>Reads</h1><div id="wide" style="height:8px"></div>', '<script>addEventListener("DOMContentLoaded", () => { if (localStorage.getItem("pressed")) document.getElementById("wide").style.width = "3000px"; });</script>'),
    });
    const result = await check({ targets: [folder], out: dir("pressed"), sizes: [[1440, 900]], themes: ["light"], chromium, log: quiet });
    assert.deepEqual(result.findings, []);
    assert.equal(result.shots.length, 5);
  });

  test("gives a finding gone since --before a captioned before and after, and none to one still there at another size", async () => {
    const wide = (width: number) => `<h1>Fixes</h1><div id="w" style="width:${width}px;height:8px"></div>`;
    const overlap = '<section style="position:relative"><p>Text under a label.</p><p class="tag" style="position:absolute;top:0;left:0;margin:0">A label</p></section>';
    const folder = site("fixes", { "page.html": page(`${wide(2000)}${overlap}`) });
    const first = dir("before");
    const before = await check({ targets: [folder], out: first, sizes: two, themes: ["light"], axe: false, chromium, log: quiet });
    assert.ok(before.findings.some((f) => f.rule === "overlap") && before.findings.filter((f) => f.rule === "sideways-scroll").length === 2);
    writeFileSync(join(folder, "page.html"), page(wide(1000)));
    const logged: string[] = [];
    const [overlap390, sideways390] = ["overlap", "sideways-scroll"].map((rule) => before.findings.find((f) => f.rule === rule && f.width === 390)!);
    const extra: Finding[] = [
      // Pictured at 390 only; at 1440 it would be fixed, but it still sticks out at 390.
      { ...sideways390!, width: 1440, height: 900 },
      // Gone, from a place the page no longer reaches: its after picture is kept inside the page.
      { ...sideways390!, width: 1440, height: 900, element: "div#gone", box: { x: 5000, y: 9000, width: 300, height: 200 } },
      { ...overlap390!, page: "/gone.html" },
      { ...overlap390!, width: 999 },
      { ...overlap390!, theme: "dark" },
      { ...overlap390!, closeUp: undefined } as unknown as Finding,
      { ...overlap390!, box: undefined } as unknown as Finding,
    ];
    // Into the earlier report's own folder, whose close-ups this run's take the names of.
    const out = first;
    const original = readFileSync(join(first, overlap390!.closeUp!.replace(/\.png$/, "-raw.png")));
    const after = await check({ targets: [folder], out, sizes: two, themes: ["light"], before: [...before.findings, ...extra], beforeDir: first, chromium, executablePath: browser, log: (line) => logged.push(line) });
    assert.deepEqual(after.fixed.map((f) => f.element).sort(), ["div#gone", overlap390!.element].sort());
    for (const f of after.fixed) assert.ok(existsSync(join(out, f.pair!)), f.pair);
    assert.deepEqual(readFileSync(join(out, after.candidates.find((c) => c.rule === "overlap")!.before)), original);
    // The strip still sticks out at 390, so its candidate at 1440 is not fixed.
    assert.ok(after.candidates.some((c) => c.element === "div#w") && !after.fixed.some((f) => f.element === "div#w"));
    assert.match(readFileSync(join(out, "summary.md"), "utf8"), /Fixed since the earlier report: \d+, each with a before and after in `pairs\/`\./);
    assert.ok(logged.some((line) => line.startsWith("✓ 1440×900  light fixes /page.html")));
    const joined = await merge({ dirs: [out], out: dir("joined"), chromium });
    assert.deepEqual(joined.fixed.map((f) => f.rule), after.fixed.map((f) => f.rule));

    // A shard sweeps only its share of the earlier findings, and an earlier finding without its close-up gets no pair.
    const sharded = await check({ targets: [folder], out: dir("after"), sizes: two, themes: ["light"], shard: [2, 2], before: [...before.findings, { ...overlap390!, width: 1440, height: 900 }], chromium, log: (line) => logged.push(line) });
    assert.deepEqual(sharded.candidates, []);
    assert.ok(logged.some((line) => line.startsWith("No close-up for ") && line.includes("1440×900")));
    assert.ok(!logged.some((line) => line.startsWith("No close-up for ") && line.includes("390×844")));
  });

});
