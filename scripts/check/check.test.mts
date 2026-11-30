import assert from "node:assert/strict";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";

import { basename, join } from "node:path";
import { describe, test } from "node:test";

import { chromium, webkit } from "playwright";
import { BUDGETS, check, knownKey, merge, RULES, shardPlan, type Finding, type Gate, type Report } from "../../registry/ouro/check/run.ts";
import { fragmentFocusScript } from "../../registry/ouro/lib/ouro/fragment-focus-script.ts";
import { verifyDesignStateReports } from "../check-state-shards.mts";


import { axe, browser, dir, fixtures, page, quiet, site, spots, steady, two } from "./kit.mts";

// Part of Ouro check's Node side tests; scripts/check.test.mjs runs every file here under Node's coverage.

describe("Ouro check", () => {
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

  test("the jank pass fixture's open menu covers the ordinary page content behind it", async () => {
    const result = await check({ targets: [fixtures], pages: "jank-pass.html", out: dir("jank-menu"), sizes: [[1440, 900]], themes: ["light"], chromium, log: quiet });
    assert.deepEqual(result.findings.filter((f) => f.rule === "overlap" || f.rule === "clearance"), []);
  });

  test("the off-screen pass fixture gives its horizontal scroller a distinct surface", async () => {
    const result = await check({ targets: [fixtures], pages: "off-screen-pass.html", out: dir("off-screen-edge"), sizes: two, themes: ["light"], measured: false, chromium, log: quiet });
    assert.deepEqual(result.findings.filter((f) => f.rule === "cut-off-edge"), []);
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
    const result = await check({ targets: [fixtures], out, sizes: two, themes: ["light"], axe, config: { cornerChecks: true, measure: { "main p": "100 chars" } }, chromium, log: quiet });
    // http-error and not-ready are about the page, not its content, https about a site on the web, and dark-art compares
    // a light run with a dark one, and decision runs only what the config declares: each has tests of its own.
    // The wrap rules read where a font broke a page's lines, and the system font the other fixtures' words are set in breaks
    // them differently on a Mac and on CI's Linux: each wrap rule is held to its own pages, set in monospace. Near-miss reads the gaps the other rules' pages leave between their demo controls,
    // so it too is held to its own pages.
    const wrap = new Set(["lone-word", "tall-heading", "one-word-line", "narrow-heading", "near-miss"]);
    const unexpectedPass: Finding[] = [];
    for (const rule of RULES.filter((r) => r !== "http-error" && r !== "not-ready" && r !== "https" && r !== "dark-art" && r !== "squircle-missing" && r !== "decision")) {
      assert.ok(result.findings.some((f) => f.page === `/${rule}-fail.html` && f.rule === rule), `${rule} fires on its fail page`);
      unexpectedPass.push(...result.findings.filter((f) => f.page === `/${rule}-pass.html` && (f.rule === rule || !wrap.has(f.rule))));
    }
    assert.deepEqual(unexpectedPass, [], "nothing fires on a rule's pass page");
    // axe runs only at the phone and laptop sizes.
    assert.ok(result.findings.some((f) => f.rule === "axe" && f.width === 390) && result.findings.some((f) => f.rule === "axe" && f.width === 1440));
    assert.equal(result.gated.length, result.findings.length);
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
    const options = { targets: [fixtures], pages: "*-fail.html", sizes, themes: ["light", "dark"], axe, config: { cornerChecks: true as const, measure: { "**": "100 chars" } }, chromium, log: quiet };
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
    assert.equal(merged.gated.length, merged.findings.length);
    const waived = await merge({ dirs: shards, out: dir("merged"), config: { waive: { "axe-*": { "*": "an axe fixture" }, "/overlap-fail.html": { overlap: "an overlap fixture" } } }, chromium, executablePath: browser });
    assert.ok(waived.gated.length > 0 && waived.gated.every((f) => !f.page.startsWith("/axe-") && !(f.page === "/overlap-fail.html" && f.rule === "overlap")));
    assert.ok(waived.findings.some((f) => !f.gated && f.rule === "overlap"));
  });

  test("plans every page and size with a complete share of states, including uneven shard counts", () => {
    for (const count of [1, 2, 3, 4, 5, 7, 9, 12, 24, 256]) {
      const plans = Array.from({ length: count }, (_, index) => shardPlan([index + 1, count], 3));
      for (let page = 0; page < 4; page++) for (let size = 0; size < 3; size++) {
        const parts = plans.filter((plan) => plan.includes(size, page)).map((plan) => plan.partition ?? { index: 0, count: 1 });
        const expected = parts[0]!.count;
        assert.ok(parts.every((part) => part.count === expected));
        assert.deepEqual(parts.map((part) => part.index).sort((a, b) => a - b), Array.from({ length: expected }, (_, index) => index));
      }
    }
    assert.throws(() => shardPlan([3, 2], 1), /invalid shard/);
    assert.throws(() => shardPlan([1, 1], 0), /invalid shard/);
    assert.throws(() => shardPlan([1, Number.MAX_SAFE_INTEGER + 1], 1), /invalid shard/);
  });

  test("shards one page's hover and focus states without losing either theme or duplicating rest findings", async () => {
    const options = {
      targets: [fixtures], pages: "clearance-fail.html", sizes: [[390, 844]] as [number, number][],
      themes: ["light", "dark"], config: { walk: false }, measured: false, chromium, log: quiet,
    };
    const wholeOut = dir("state-whole");
    const whole = await check({ ...options, out: wholeOut });
    const earlier = whole.findings.find((finding) => finding.rule === "clearance" && finding.state && finding.closeUp);
    assert.ok(earlier, "a state finding has a before picture");
    const dirs = Array.from({ length: 4 }, () => dir("state-shard"));
    const parts = [];
    for (const [index, out] of dirs.entries()) {
      parts.push(await check({ ...options, out, shard: [index + 1, dirs.length], before: [earlier], beforeDir: wholeOut }));
    }
    assert.ok(parts.every((part) => part.shots.length === 2), "each state shard visits the page in both themes");
    assert.ok(parts.every((part) => part.fixed.length === 0), "a partial state sweep does not say a finding is fixed");
    assert.match(readFileSync(join(dirs[0]!, "summary.md"), "utf8"), /partial state sweep/);
    const rows = (findings: Finding[]) => findings.filter(({ rule }) => rule === "clearance")
      .map(({ theme, state, element, detail }) => JSON.stringify([theme, state, element, detail])).sort();
    for (const theme of options.themes) for (const state of ["hover", "focus"]) {
      assert.ok(whole.findings.some((finding) => finding.rule === "clearance" && finding.theme === theme && finding.state?.startsWith(state)));
    }
    const merged = await merge({ dirs, out: dir("state-merged"), chromium });
    assert.deepEqual(rows(merged.findings), rows(whole.findings));
    assert.deepEqual(merged.fixed, [], "a finding owned by another state shard is not fixed");
    assert.equal(merged.shots.length, whole.shots.length);
    assert.deepEqual(merged.scanned, whole.scanned);
    await assert.rejects(merge({ dirs: dirs.slice(1), out: dir("state-incomplete"), chromium }), /missing.*state shard/i);
    await assert.rejects(merge({ dirs: [...dirs.slice(0, 3), dirs[0]!], out: dir("state-duplicate"), chromium }), /repeated state shard/i);

    const artifacts = dir("design-state-reports");
    for (const [index, directory] of dirs.entries()) {
      if (index === dirs.length - 1) continue;
      const target = join(artifacts, `report-design-check-${index + 1}-of-${dirs.length}`);
      mkdirSync(target);
      copyFileSync(join(directory, "report.json"), join(target, "report.json"));
    }
    await assert.rejects(verifyDesignStateReports(artifacts, dirs.length), /ENOENT/);
    const last = join(artifacts, `report-design-check-${dirs.length}-of-${dirs.length}`);
    mkdirSync(last);
    copyFileSync(join(dirs.at(-1)!, "report.json"), join(last, "report.json"));
    await verifyDesignStateReports(artifacts, dirs.length);

    const reportFile = join(dirs[0]!, "report.json");
    const original = readFileSync(reportFile, "utf8");
    const report = JSON.parse(original) as Report;
    assert.equal(report.stateProofs?.length, 2, "each theme records its state ownership");
    const proofs = report.stateProofs!;
    writeFileSync(reportFile, JSON.stringify({ ...report, stateProofs: undefined }));
    await assert.rejects(merge({ dirs, out: dir("state-no-proof"), chromium }), /missing.*state.*evidence/i);
    writeFileSync(reportFile, JSON.stringify({ ...report, stateProofs: proofs.slice(1) }));
    await assert.rejects(merge({ dirs, out: dir("state-no-visit"), chromium }), /missing.*state.*evidence/i);
    writeFileSync(reportFile, JSON.stringify({ ...report, stateProofs: [...proofs, proofs[0]] }));
    await assert.rejects(merge({ dirs, out: dir("state-repeat-visit"), chromium }), /repeated.*state.*evidence/i);
    writeFileSync(reportFile, JSON.stringify({
      ...report, stateProofs: [{ ...proofs[0], proof: { ...proofs[0]!.proof, targets: ["a different target"] } }, ...proofs.slice(1)],
    }));
    await assert.rejects(merge({ dirs, out: dir("state-different-targets"), chromium }), /different initial targets.*unsharded/i);
    writeFileSync(reportFile, JSON.stringify({ ...report, targets: report.targets.map((target) => `/another-runner/${basename(target)}`) }));
    const otherRunner = await merge({ dirs, out: dir("state-other-runner"), chromium });
    assert.deepEqual(rows(otherRunner.findings), rows(whole.findings), "a different checkout path is still the same sweep");
    writeFileSync(reportFile, JSON.stringify({ ...report, sweepKey: "different" }));
    await assert.rejects(merge({ dirs, out: dir("state-different"), chromium }), /same run/i);
    writeFileSync(reportFile, JSON.stringify({ ...report, stateShard: undefined }));
    await assert.rejects(merge({ dirs, out: dir("state-no-metadata"), chromium }), /missing state shard metadata/i);
    writeFileSync(reportFile, original);
    const originals = dirs.map((directory) => readFileSync(join(directory, "report.json"), "utf8"));
    for (const [index, directory] of dirs.entries()) {
      writeFileSync(join(directory, "report.json"), JSON.stringify({ ...JSON.parse(originals[index]!), stateShard: undefined }));
    }
    await assert.rejects(merge({ dirs, out: dir("state-all-no-metadata"), chromium }), /missing state shard metadata/i);
    for (const [index, directory] of dirs.entries()) writeFileSync(join(directory, "report.json"), originals[index]!);
    for (const [index, directory] of dirs.entries()) {
      const current = JSON.parse(originals[index]!) as Report;
      writeFileSync(join(directory, "report.json"), JSON.stringify({
        ...current,
        shots: current.shots.filter((shot) => shot.theme !== "dark"),
        stateProofs: current.stateProofs!.filter((entry) => entry.theme !== "dark"),
      }));
    }
    await assert.rejects(merge({ dirs, out: dir("state-missing-visit"), chromium }), /missing.*page visit/i);
    for (const [index, directory] of dirs.entries()) writeFileSync(join(directory, "report.json"), originals[index]!);
  });

  test("requires every state share of an opened panel before merging", async () => {
    const folder = site("panel-shares", {
      "page.html": page(`
        <h1>Panel shares</h1>
        <button id="open" aria-haspopup="dialog">Open</button>
        <div id="panel" role="dialog" aria-label="Panel" hidden><button>Close</button></div>
        <script>
          const panel = document.getElementById("panel");
          document.getElementById("open").onclick = () => { panel.hidden = false };
          document.addEventListener("keydown", event => { if (event.key === "Escape") panel.hidden = true });
        </script>
      `),
    });
    const dirs = Array.from({ length: 4 }, () => dir("panel-share"));
    for (const [index, out] of dirs.entries()) {
      await check({ targets: [folder], out, sizes: [[390, 844]], themes: ["light"], shard: [index + 1, dirs.length], chromium, log: quiet });
    }
    const file = join(dirs[0]!, "report.json");
    const report = JSON.parse(readFileSync(file, "utf8")) as Report;
    assert.equal(report.stateProofs?.filter((entry) => entry.opening).length, 1);
    await merge({ dirs, out: dir("panel-complete"), chromium });
    writeFileSync(file, JSON.stringify({ ...report, stateProofs: report.stateProofs!.filter((entry) => !entry.opening) }));
    await assert.rejects(merge({ dirs, out: dir("panel-incomplete"), chromium }), /missing state partition/i);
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
    const again = await check({ ...options, out: dir("known"), config: { known: { "off-theme": [knownKey(kept.detail)] } } });
    assert.deepEqual(again.findings.filter((f) => !f.gated).map((f) => f.detail), [kept.detail]);
    assert.equal(again.gated.length, first.gated.length - 1);
    // Every finding of a page is reported, past the 40 a page's other rules stop at, so a record of them is complete.
    const rules = Array.from({ length: 45 }, (_, i) => `.k${i} { padding: ${17 + i * 4}px; }`).join("\n");
    const many = site("known-many", { "index.html": `<!doctype html><html lang="en"><title>Many</title><style>:root { --spacing: 0.25rem; } ${rules}</style><main>${Array.from({ length: 45 }, (_, i) => `<p class="k${i}">Line ${i}</p>`).join("")}</main></html>` });
    const all = await check({ ...options, targets: [many], out: dir("known") });
    assert.equal(all.findings.filter((f) => f.rule === "off-scale").length, 45);
  });

  test("reads the first-run rules in the app's own words from ouro-check.json's firstRun", async () => {
    const page = `<!doctype html><html lang="en"><title>Signed out</title><main data-ouro-session="signed-out"><h1>Feed</h1><p>Zilch to show</p><button>Join in</button></main></html>`;
    const folder = site("first-run-words", { "index.html": page });
    const options = { targets: [folder], sizes: [[1440, 900]] as [number, number][], themes: ["light"], measured: false, chromium, log: quiet };
    const plain = await check({ ...options, out: dir("first-run-words") });
    assert.deepEqual(plain.findings.filter((f) => f.rule === "signed-out-empty"), []);
    const own = await check({ ...options, out: dir("first-run-words"), config: { firstRun: { empty: "^zilch\\b" } } });
    assert.deepEqual(own.findings.filter((f) => f.rule === "signed-out-empty").map((f) => f.element), ['p "Zilch to show"']);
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
    assert.deepEqual(after.fixed.map((f) => [f.rule, f.element]).sort(), [
      ["clearance", overlap390!.element],
      ["overlap", overlap390!.element],
      ["sideways-scroll", "div#gone"],
    ].sort());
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
