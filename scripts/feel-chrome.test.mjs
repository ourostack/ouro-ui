import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "playwright";
import { html, judge, markdown } from "../feel/report.ts";
import { feelProbeScript } from "./registry.mts";
import { launchBrowser } from "./chromium-launch.mjs";

const probe = feelProbeScript(fileURLToPath(new globalThis.URL("..", import.meta.url)));
const sheet = `<style>
  * { box-sizing: border-box } body { margin: 0 }
  #pane { position: relative; width: 300px; height: 400px; overflow: auto }
  .row { height: 40px; margin: 0; font: 16px/20px sans-serif }
  #chrome { position: sticky; top: 0; height: 40px; background: white; z-index: 2 }
</style>`;
const rows = `<div style="height:600px">${Array.from({ length: 10 }, () => '<p class="row">Readable message</p>').join("")}</div>`;

test("Ouro Feel chrome details survive judging and all report formats with their run number", () => {
  const chrome = [{ measure: "chromeOcclusion", pane: "div:nth-of-type(1)", element: "header:nth-of-type(1)", content: "p:nth-of-type(1)", paneHeightPx: 400, overlapWidthPx: 80, overlapHeightPx: 0.25 }];
  const evidence = { agentPresence: [{ element: "span", bounds: { x: 1, y: 2, width: 10, height: 10 }, measurements: {} }] };
  const run = { settled: true, measures: { chromeBudgetOver: 0, chromeOcclusion: 1, agentPresence: 1 }, chrome, evidence, evidenceOmitted: { agentPresence: 0 }, userAgent: "test", engineVersion: "1", os: "test", shot: "/out/test.png" };
  const entry = judge({ name: "chrome", component: "message-list", limits: { chromeBudgetOver: 0, chromeOcclusion: 0 } }, "chromium", [run]);
  assert.equal(entry.pass, false);
  assert.deepEqual(entry.chrome, [{ ...chrome[0], run: 1 }]);
  assert.deepEqual(entry.evidence, [evidence]);
  assert.equal(entry.measures.agentPresence.runs[0], 1);
  assert.match(markdown([entry]), /Run 1, chromeOcclusion:.*overlap 80 × 0.25px/);
  assert.match(html([entry]), /Run 1, chromeOcclusion:.*overlap 80 × 0.25px/);
});

for (const [engine, browserType] of [["chromium", chromium], ["webkit", webkit]]) {
  test(`Ouro Feel chrome fixtures in ${engine}: budget, sliced content and a clean pane`, async () => {
    const browser = await launchBrowser(browserType);
    async function measure(markup, prepare) {
      const page = await browser.newPage({ viewport: { width: 400, height: 600 } });
      try {
        await page.setContent("<!doctype html>" + sheet + markup);
        await page.addScriptTag({ content: probe });
        if (prepare) await page.evaluate(prepare);
        return await page.evaluate(async () => {
          const feel = globalThis.ouroFeel;
          feel.watch({ case: "chrome-fixture", scroller: "#pane", rows: ".row" });
          await feel.rest(2);
          return feel.stop(true);
        });
      } finally {
        await page.close();
      }
    }
    try {
      const budget = await measure(`<div id="pane"><header id="chrome" style="height:101px">Meeting</header>${rows}</div>`);
      assert.equal(budget.measures.chromeBudgetOver, 1);
      assert.equal(budget.measures.chromeOcclusion, 0, "flow reserves space for the header");
      for (const name of ["paneEdgeMismatch", "nestedSurface", "labelGrouping", "elevationMismatch", "textOffCenter", "agentPresence", "opaqueScrollShelf", "ghostAvatarGutter", "floatingPlaneTangent"]) {
        assert.equal(typeof budget.measures[name], "number", `${name} remains registered alongside reading-pane measures`);
        assert.ok(Array.isArray(budget.evidence[name]));
      }
      assert.equal(budget.chrome[0].paneHeightPx, 400);
      assert.equal(budget.chrome[0].chromeHeightPx, 101);
      assert.equal(budget.chrome[0].share, 101 / 400);
      assert.match(budget.chrome[0].element, /header/);

      const both = await measure(`<div id="pane"><header id="chrome" style="height:101px">Meeting</header>${rows}</div>
        <span data-ouro="avatar" data-shape="agent" data-presence="busy"></span>`);
      assert.equal(both.measures.chromeBudgetOver, 1);
      assert.equal(both.measures.agentPresence, 1);
      assert.equal(both.evidence.agentPresence.length, 1);
      assert.ok(both.chrome.some((finding) => finding.measure === "chromeBudgetOver"));

      const clean = await measure(`<div id="pane"><header id="chrome" style="height:100px">Meeting</header>${rows}</div>`);
      assert.equal(clean.measures.chromeBudgetOver, 0, "exactly 25% passes");
      assert.equal(clean.measures.chromeOcclusion, 0);
      assert.deepEqual(clean.chrome, []);

      const sliced = await measure(`<div style="position:relative">
        <div id="pane">${rows}</div>
        <div id="chrome" style="position:absolute;top:17.75px;height:1px;width:180px;pointer-events:none">Jump</div>
      </div>`);
      assert.equal(sliced.measures.chromeBudgetOver, 0);
      assert.ok(sliced.measures.chromeOcclusion > 0, "even a subpixel slice from sibling chrome counts");
      assert.ok(sliced.chrome.some((finding) => finding.overlapHeightPx > 0 && finding.content.includes("p:")));
      assert.ok(!JSON.stringify(sliced.chrome).includes("Readable message"), "details contain paths and geometry, never page text");

      const hidden = await measure(`<div id="pane">${rows}<div id="chrome" style="position:absolute;top:0;visibility:hidden;height:200px">Hidden</div></div>`);
      assert.deepEqual([hidden.measures.chromeBudgetOver, hidden.measures.chromeOcclusion], [0, 0]);

      const behind = await measure(`<div id="pane"><div id="chrome" style="position:absolute;z-index:-1;height:200px">Behind</div>${rows}</div>`);
      assert.equal(behind.measures.chromeOcclusion, 0, "a box behind the text does not cover it");

      const scrolled = await measure(`<div id="pane"><header id="chrome" style="width:100px">Date</header>${rows}</div>`, () => {
        globalThis.document.querySelector("#pane").scrollTop = 55;
      });
      assert.ok(scrolled.measures.chromeOcclusion > 0, "a narrow date pill is not a full-width reading edge");

      const stickyTable = `<style>table { width:100%; border-spacing:0 } th { position:sticky; top:0; background:white; z-index:2 }
        td, th { height:40px } </style><div id="pane"><table><thead><tr><th>One</th><th>Two</th></tr></thead>
        <tbody>${Array.from({ length: 20 }, (_, i) => `<tr><td>Row ${i}</td><td>Value ${i}</td></tr>`).join("")}</tbody></table></div>`;
      const tableMiddle = await measure(stickyTable, () => {
        const pane = globalThis.document.querySelector("#pane");
        pane.scrollTop = 0.5 * (pane.scrollHeight - pane.clientHeight);
      });
      assert.equal(tableMiddle.measures.chromeOcclusion, 0, "reachable rows under a full-width sticky header in the middle");
      const tableEnd = await measure(stickyTable, () => {
        const pane = globalThis.document.querySelector("#pane");
        pane.scrollTop = pane.scrollHeight - pane.clientHeight;
      });
      assert.equal(tableEnd.measures.chromeOcclusion, 0, "reachable rows under a full-width sticky header at the end");

      const tallTable = await measure(stickyTable.replace("height:40px }", "height:120px }"), () => {
        globalThis.document.querySelector("#pane").scrollTop = 500;
      });
      assert.equal(tallTable.measures.chromeBudgetOver, 1, "an edge header still spends the chrome budget");

      const trapped = await measure(`<div id="pane"><div style="position:sticky;top:0;width:100%;height:40px;margin-bottom:-40px;background:white;z-index:2"></div>${rows}</div>`);
      assert.ok(trapped.measures.chromeOcclusion > 0, "the first line cannot scroll out from under the header");

      const wrapper = (height) => `<div id="pane"><div style="position:sticky;top:0;width:100%;height:40px;background:white;z-index:2"></div>
        <div style="height:${height}px;overflow:hidden"><p class="row">Readable message</p></div><div style="height:600px"></div></div>`;
      const reachableWrapper = await measure(wrapper(120), () => { globalThis.document.querySelector("#pane").scrollTop = 55; });
      assert.equal(reachableWrapper.measures.chromeOcclusion, 0, "a moving clip that contains the whole line leaves it reachable");
      const clippedWrapper = await measure(wrapper(10), () => { globalThis.document.querySelector("#pane").scrollTop = 35; });
      assert.ok(clippedWrapper.measures.chromeOcclusion > 0, "a line clipped by its own wrapper is not assumed reachable");

      const gap = await measure(`<div style="position:relative;width:300px;height:400px"><div id="pane">${rows}</div>
        <span style="position:absolute;left:0;top:0;width:149px;height:40px;background:white"></span>
        <span style="position:absolute;left:150px;top:0;width:150px;height:40px;background:white"></span>
        </div>`, () => { globalThis.document.querySelector("#pane").scrollTop = 55; });
      assert.ok(gap.measures.chromeOcclusion > 0, "a gap in the edge band does not hide a floating overlap");

      const unevenTop = await measure(`<div style="position:relative;width:300px;height:400px"><div id="pane">
        <div style="height:60px"></div><p class="row">Readable message</p><div style="height:500px"></div></div>
        <span style="position:absolute;left:0;top:0;width:150px;height:40px;background:white"></span>
        <span style="position:absolute;left:150px;top:0;width:150px;height:80px;background:white"></span>
        </div>`, () => { globalThis.document.querySelector("#pane").scrollTop = 40; });
      assert.ok(unevenTop.measures.chromeOcclusion > 0, "a line must clear the deepest part of an uneven top band");

      const unevenBottom = await measure(`<div style="position:relative;width:300px;height:400px"><div id="pane">
        <div style="height:510px"></div><p class="row">Readable message</p><div style="height:50px"></div></div>
        <span style="position:absolute;left:0;bottom:0;width:150px;height:50px;background:white"></span>
        <span style="position:absolute;left:150px;bottom:0;width:150px;height:100px;background:white"></span>
        </div>`, () => { globalThis.document.querySelector("#pane").scrollTop = 170; });
      assert.ok(unevenBottom.measures.chromeOcclusion > 0, "a line must clear the deepest part of an uneven bottom band");

      const movingCover = await measure(`<div id="pane">${rows}
        <div style="position:absolute;top:50px;width:100%;height:40px;background:white;z-index:2">Moving cover</div></div>`, () => {
        globalThis.document.querySelector("#pane").scrollTop = 50;
      });
      assert.ok(movingCover.measures.chromeOcclusion > 0, "an overlay moving with the content is not a pinned edge");

      const pinnedContent = await measure(`<div id="pane"><div style="position:sticky;top:0;width:100%;height:40px;background:white;z-index:2"></div>
        <div style="position:relative;height:600px"><p data-message-id="1" class="row" style="position:absolute;top:35px">Positioned content</p></div></div>`, () => {
        globalThis.document.querySelector("#pane").scrollTop = 55;
      });
      assert.ok(pinnedContent.measures.chromeOcclusion > 0, "positioned content is not assumed to move with the pane");

      const footerRows = Array.from({ length: 15 }, () => '<p class="row">Readable message</p>').join("");
      const footer = (padding) => `<div style="position:relative;width:300px;height:400px">
        <div id="pane">${footerRows}<div style="height:${padding}px"></div></div>
        <footer style="position:absolute;bottom:0;height:40px;width:100%;background:white">Toolbar</footer></div>`;
      const clearFooter = await measure(footer(40), () => { globalThis.document.querySelector("#pane").scrollTop = 200; });
      assert.equal(clearFooter.measures.chromeOcclusion, 0, "a bottom edge with room to scroll leaves the last line reachable");
      const trappedFooter = await measure(footer(0), () => { globalThis.document.querySelector("#pane").scrollTop = 200; });
      assert.ok(trappedFooter.measures.chromeOcclusion > 0, "the last line cannot scroll out from under the footer");

      const avatar = await measure(`<div style="position:relative"><div id="pane">
        <div class="row"><svg role="img" width="32" height="32"><circle cx="16" cy="16" r="16"/></svg></div>${rows}
        </div><div id="chrome" style="position:absolute;top:0;height:1px;width:20px">Toolbar</div></div>`);
      assert.ok(avatar.chrome.some((finding) => finding.content?.includes("svg:")), "an avatar box counts without text");

      const union = await measure(`<div id="pane"><div id="chrome" style="height:80px">
        <button style="position:absolute;top:0;height:80px">Nested</button></div>${rows}</div>`);
      assert.equal(union.measures.chromeBudgetOver, 0, "nested chrome is not counted twice");

      const combined = await measure(`<div style="position:relative"><div id="pane">${rows}</div>
        <header id="chrome" style="position:absolute;height:60px">Meeting</header>
        <footer style="position:absolute;bottom:0;width:300px;height:60px;background:white">Composer</footer>
        </div>`);
      // Both controls share the pane; no independent allowance for a meeting card and composer.
      assert.equal(combined.measures.chromeBudgetOver, 1);
      assert.equal(combined.chrome.find((finding) => finding.measure === "chromeBudgetOver").chromeHeightPx, 120);

      const clipped = await measure(`<div style="height:100px;overflow:hidden">
        <div id="pane"><header id="chrome" style="height:30px">Header</header>${rows}</div></div>`);
      assert.equal(clipped.measures.chromeBudgetOver, 1);
      assert.equal(clipped.chrome[0].paneHeightPx, 100, "the budget uses the clipped pane, not its offscreen height");

      const translucent = await measure(`<div style="position:relative"><div id="pane">${rows}</div>
        <header id="chrome" style="position:absolute;height:20px;background:rgb(255 255 255 / 10%)">Header</header></div>`);
      assert.ok(translucent.measures.chromeOcclusion > 0, "alpha alone does not establish readable underlap");

      const before = await measure(`<div style="position:relative">
        <div id="chrome" style="position:absolute;z-index:auto;height:20px;width:180px;pointer-events:none">Pinned</div>
        <div id="pane" style="position:static">${rows}</div></div>`);
      assert.ok(before.measures.chromeOcclusion > 0, "positioned chrome paints above static text even earlier in the DOM");

      const laterLayer = await measure(`<div style="position:relative">
        <div id="chrome" style="position:absolute;z-index:auto;height:20px;width:180px;pointer-events:none">Behind</div>
        <div id="pane" style="background:white">${rows}</div></div>`);
      assert.equal(laterLayer.measures.chromeOcclusion, 0, "a later positioned pane paints above earlier auto-z chrome");

      const decorativeAvatar = await measure(`<div style="position:relative"><div id="pane">
        <div data-ouro="avatar" aria-hidden="true" style="width:32px;height:32px;background:gray"></div>${rows}</div>
        <header id="chrome" style="position:absolute;height:20px">Header</header></div>`);
      assert.ok(decorativeAvatar.chrome.some((finding) => finding.content?.includes("div:nth-of-type(1) > div:nth-of-type(1)")), "a visually present avatar counts even when hidden from assistive technology");

      const documentPane = await measure(`<div id="pane" style="height:1200px;overflow:visible">${rows}</div>
        <header id="chrome" style="position:fixed;top:0;width:180px;height:20px">Pinned</header>`);
      assert.ok(documentPane.chrome.some((finding) => finding.pane === "html"), "the scrolling document has a usable structural path");

      const menu = await measure(`<div id="pane">${rows}</div>
        <div id="chrome" role="menu" style="position:fixed;top:0;width:180px;height:120px"><button role="menuitem">Choose</button></div>`);
      assert.deepEqual([menu.measures.chromeBudgetOver, menu.measures.chromeOcclusion], [0, 0], "an explicitly opened task surface is not persistent reading chrome");

      const modal = await measure(`<div data-base-ui-inert=""><div id="pane">${rows}</div></div>
        <div data-ouro="sheet-backdrop" style="position:fixed;inset:0"></div>
        <div role="dialog" style="position:fixed;inset:0"><p>Dialog</p></div>`);
      assert.deepEqual([modal.measures.chromeBudgetOver, modal.measures.chromeOcclusion], [0, 0], "modal backdrops and inert background panes are not reading chrome");

      const skipLink = await measure(`<div id="pane"><a style="position:absolute;clip-path:inset(50%);width:1px;height:1px">Skip</a>${rows}</div>`);
      assert.deepEqual([skipLink.measures.chromeBudgetOver, skipLink.measures.chromeOcclusion], [0, 0], "clipped screen-reader text is not visible chrome");

      const hitArea = await measure(`<div style="position:relative;width:300px;height:400px">
        <div id="pane">${rows}</div>
        <div role="separator"><span aria-hidden="true" style="position:absolute;inset:0"></span></div>
        </div>`);
      assert.deepEqual([hitArea.measures.chromeBudgetOver, hitArea.measures.chromeOcclusion], [0, 0], "an unpainted splitter hit area is not chrome");

      const filledHitArea = await measure(`<div style="position:relative;width:300px;height:400px">
        <div id="pane">${rows}</div>
        <div role="separator"><span aria-hidden="true" style="position:absolute;inset:0;background:rgba(255,255,255,.5)"></span></div>
        </div>`);
      assert.equal(filledHitArea.measures.chromeBudgetOver, 1, "a filled hit area still spends the pane");
      assert.ok(filledHitArea.measures.chromeOcclusion > 0, "a filled hit area still covers text");

      const pseudoHitArea = await measure(`<style>.hit::before { content:""; position:absolute; inset:0; background:white }</style>
        <div style="position:relative;width:300px;height:400px"><div id="pane">${rows}</div>
        <div role="separator"><span class="hit" aria-hidden="true" style="position:absolute;inset:0"></span></div></div>`);
      assert.equal(pseudoHitArea.measures.chromeBudgetOver, 1, "a hit area with a painted pseudo-element still spends the pane");
      assert.ok(pseudoHitArea.measures.chromeOcclusion > 0, "a hit area with a painted pseudo-element still covers text");

      const virtual = await measure(`<div id="pane"><div style="height:1000px">
        ${Array.from({ length: 20 }, (_, i) => `<p class="row" data-message-id="${i}" style="position:absolute;top:${i * 40}px">Virtual message</p>`).join("")}
        </div></div>`);
      assert.deepEqual([virtual.measures.chromeBudgetOver, virtual.measures.chromeOcclusion], [0, 0], "absolutely positioned reading rows are content");

      const insideText = await measure(`<div id="pane"><p class="row" style="position:relative">Readable message
        <button style="position:absolute;top:0;left:0;height:20px;z-index:3">Badge</button></p>${rows}</div>`);
      assert.ok(insideText.measures.chromeOcclusion > 0, "chrome inside the element owning the text still overlaps that text");

      const extended = await measure(`<div id="pane"><header id="chrome" style="height:20px">
        <button style="position:absolute;top:20px;left:0;height:100px;z-index:3">Toolbar</button></header>${rows}</div>`);
      assert.equal(extended.measures.chromeBudgetOver, 1, "chrome extending past a parent spends its own interval");
      assert.ok(extended.measures.chromeOcclusion > 0);

      const opaqueShelf = await measure(`<div style="display:flex;flex-direction:column;width:300px;height:400px;background:white">
        <div style="height:48px;flex:0 0 auto;background:white"><button>Sidebar</button></div>
        <div id="pane" style="flex:1;min-height:0;height:auto;background:white">${rows}</div>
      </div>`);
      assert.equal(opaqueShelf.measures.opaqueScrollShelf, 1, "an opaque same-color shelf with no separator above a scrollport fails");
      assert.equal(opaqueShelf.evidence.opaqueScrollShelf[0].measurements.opaqueShelf, 1);

      const pushedPills = await measure(`<div style="display:flex;flex-direction:column;width:300px;height:400px;background:white">
        <div style="height:48px;flex:0 0 auto;background:white"><button>Sidebar</button></div>
        <div style="position:relative;flex:1;min-height:0">
          <header style="position:absolute;inset:0 0 auto 0;display:flex;justify-content:space-between;padding:12px;z-index:2">
            <div style="height:44px;padding:0 16px;border-radius:9999px;backdrop-filter:blur(24px);-webkit-backdrop-filter:blur(24px);background:rgba(255,255,255,.72)">Room</div>
          </header>
          <div id="pane" style="height:100%;background:white">${rows}</div>
        </div>
      </div>`);
      assert.equal(pushedPills.measures.opaqueScrollShelf, 1, "a shelf pushing floating glass pills down merges both signatures into one finding");
      assert.equal(pushedPills.evidence.opaqueScrollShelf[0].measurements.opaqueShelf, 1);
      assert.equal(pushedPills.evidence.opaqueScrollShelf[0].measurements.pushedFloatingPills, 1);

      const borderedShelf = await measure(`<div style="display:flex;flex-direction:column;width:300px;height:400px;background:white">
        <div style="height:48px;flex:0 0 auto;background:white;border-bottom:1px solid #d4d4d8"><button>Toolbar</button></div>
        <div id="pane" style="flex:1;min-height:0;height:auto;background:white">${rows}</div>
      </div>`);
      assert.equal(borderedShelf.measures.opaqueScrollShelf, 0, "a bordered toolbar above a scrollport passes");

      const floatingOverPane = await measure(`<div style="position:relative;width:300px;height:400px;background:white">
        <header style="position:absolute;inset:0 0 auto 0;display:flex;justify-content:space-between;padding:12px;z-index:2">
          <div style="height:44px;padding:0 16px;border-radius:9999px;backdrop-filter:blur(24px);-webkit-backdrop-filter:blur(24px);background:rgba(255,255,255,.72)">Room</div>
        </header>
        <div id="pane" style="height:100%;background:white">${rows}</div>
      </div>`);
      assert.equal(floatingOverPane.measures.opaqueScrollShelf, 0, "floating glass pills directly over a full-bleed scrollport pass");

      const ghostGutter = await measure(`<div data-ouro="message-list" style="width:360px;height:300px">
        <div id="pane" data-ouro-message-list-scroller="" style="width:100%;height:100%">
          <div data-ouro-message-list-content="" style="padding:16px;display:flex;flex-direction:column;gap:12px">
            <article class="row" data-ouro="message" data-role="assistant" data-variant="chat" style="display:flex;gap:8px;height:auto">
              <span data-ouro-message-gutter="" style="display:flex;width:32px;flex-shrink:0"></span>
              <div data-ouro-message-content="" style="padding:8px 12px;background:#eee">Incoming</div>
            </article>
            <article class="row" data-ouro="message" data-role="user" data-variant="chat" style="display:flex;flex-direction:row-reverse;height:auto">
              <div data-ouro-message-content="" style="padding:8px 12px;background:#06c;color:#fff">Outgoing</div>
            </article>
          </div>
        </div>
      </div>`);
      assert.equal(ghostGutter.measures.ghostAvatarGutter, 1, "an empty avatar gutter in an avatarless list fails");
      assert.equal(ghostGutter.evidence.ghostAvatarGutter[0].measurements.asymmetryPx, 40);

      const tangentComposer = await measure(`<div style="position:relative;width:360px;height:300px">
        <div data-ouro="message-list" style="height:100%">
          <div id="pane" data-ouro-message-list-scroller="" style="width:100%;height:100%">
            <div data-ouro-message-list-content="" style="padding:16px 16px 88px;display:flex;flex-direction:column;gap:12px">
              <article class="row" data-ouro="message" data-role="assistant" data-variant="chat" style="display:flex;height:auto">
                <div data-ouro-message-content="" style="padding:8px 12px;background:#eee">Incoming</div>
              </article>
              <article class="row" data-ouro="message" data-role="user" data-variant="chat" style="display:flex;flex-direction:row-reverse;height:auto">
                <div data-ouro-message-content="" style="padding:8px 12px;background:#06c;color:#fff">Outgoing</div>
              </article>
            </div>
          </div>
        </div>
        <div style="position:absolute;left:16px;right:16px;bottom:12px">
          <div data-ouro-composer-frame="" style="height:44px;border:1px solid #ccc;border-radius:16px;background:white"></div>
        </div>
      </div>`);
      assert.equal(tangentComposer.measures.floatingPlaneTangent, 1, "a floating composer flush with painted bubbles fails");
      assert.equal(tangentComposer.evidence.floatingPlaneTangent[0].measurements.tangentOrWider, 1);

      const insetComposer = await measure(`<div style="position:relative;width:360px;height:300px">
        <div data-ouro="message-list" style="height:100%">
          <div id="pane" data-ouro-message-list-scroller="" style="width:100%;height:100%">
            <div data-ouro-message-list-content="" style="padding:16px 16px 88px;display:flex;flex-direction:column;gap:12px">
              <article class="row" data-ouro="message" data-role="assistant" data-variant="chat" style="display:flex;height:auto">
                <div data-ouro-message-content="" style="padding:8px 12px;background:#eee">Incoming</div>
              </article>
              <article class="row" data-ouro="message" data-role="user" data-variant="chat" style="display:flex;flex-direction:row-reverse;height:auto">
                <div data-ouro-message-content="" style="padding:8px 12px;background:#06c;color:#fff">Outgoing</div>
              </article>
            </div>
          </div>
        </div>
        <div style="position:absolute;left:32px;right:32px;bottom:12px">
          <div data-ouro-composer-frame="" style="height:44px;border:1px solid #ccc;border-radius:16px;background:white"></div>
        </div>
      </div>`);
      assert.equal(insetComposer.measures.ghostAvatarGutter, 0, "an avatarless list without empty gutters passes");
      assert.equal(insetComposer.measures.floatingPlaneTangent, 0, "a symmetrically inset floating composer passes");
    } finally {
      await browser.close();
    }
  });
}
