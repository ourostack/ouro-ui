import assert from "node:assert/strict";
import { once } from "node:events";
import { copyFileSync, readFileSync } from "node:fs";
import { createServer, type ServerResponse } from "node:http";


import { join } from "node:path";
import { describe, test } from "node:test";

import { chromium, webkit } from "playwright";
import { blank, BUDGETS, caption, check, goTo, merge, summary, transportIssues, verifyReportShares, type Report } from "../../registry/ouro/check/run.ts";
import { walkStates } from "../../registry/ouro/check/state-check.ts";
import { stateGroupCount } from "../../registry/ouro/check/state-proof.ts";

import { globToRegExp, listPages, serve } from "../../registry/ouro/check/serve.ts";
import { dir, fixtures, page, quiet, site, two } from "./kit.mts";

// Part of Ouro check's Node side tests; scripts/check.test.mjs runs every file here under Node's coverage.

describe("Ouro check going to a page", () => {
  // A page whose goto loses to an about:blank navigation still landing, for the first `lost` tries.
  const late = (lost: number, message = 'page.goto: Navigation to "http://127.0.0.1/inp-pass.html" is interrupted by another navigation to "about:blank"', quiet = false) => {
    const calls: string[] = [];
    return {
      calls,
      page: {
        goto: async (url: string) => {
          calls.push(`goto ${url}`);
          if (calls.filter((call) => call.startsWith("goto")).length <= lost) throw new Error(message);
          return "answer";
        },
        waitForEvent: async (event: string) => {
          calls.push(`wait ${event}`);
          if (quiet) throw new Error("page.waitForEvent: Timeout 5000ms exceeded while waiting for event \"load\"");
        },
      },
    };
  };

  test("lets an about:blank navigation still landing finish, then goes to the page again", async () => {
    const { page, calls } = late(2);
    assert.equal(await goTo(page as never, "/inp-pass.html"), "answer");
    assert.deepEqual(calls, ["goto /inp-pass.html", "wait load", "goto /inp-pass.html", "wait load", "goto /inp-pass.html"]);
  });

  test("lets a navigation to the same page that a press set off finish, then asks for the page again (#1595)", async () => {
    const same = late(1, 'page.goto: Navigation to "/inp-pass.html" is interrupted by another navigation to "/inp-pass.html"');
    assert.equal(await goTo(same.page as never, "/inp-pass.html"), "answer");
    assert.deepEqual(same.calls, ["goto /inp-pass.html", "wait load", "goto /inp-pass.html"]);
  });

  test("waits for the load of the navigation that won, not the page it replaced, and goes on when that load came first (#1641)", async () => {
    const message = 'page.goto: Navigation to "/inp-pass.html" is interrupted by another navigation to "/inp-pass.html"';
    const loaded = late(2, message);
    assert.equal(await goTo(loaded.page as never, "/inp-pass.html"), "answer");
    assert.deepEqual(loaded.calls, ["goto /inp-pass.html", "wait load", "goto /inp-pass.html", "wait load", "goto /inp-pass.html"]);
    const early = late(1, message, true);
    assert.equal(await goTo(early.page as never, "/inp-pass.html"), "answer");
    assert.deepEqual(early.calls, ["goto /inp-pass.html", "wait load", "goto /inp-pass.html"]);
  });

  test("gives up after its last try, and passes any other failure on at once", async () => {
    const lost = late(3);
    await assert.rejects(goTo(lost.page as never, "/inp-pass.html"), /is interrupted by another navigation to "about:blank"/);
    assert.equal(lost.calls.filter((call) => call.startsWith("goto")).length, 3);
    const other = late(1, 'page.goto: Navigation to "http://127.0.0.1/inp-pass.html" is interrupted by another navigation to "http://127.0.0.1/elsewhere.html"');
    await assert.rejects(goTo(other.page as never, "/inp-pass.html"), /elsewhere\.html/);
    assert.deepEqual(other.calls, ["goto /inp-pass.html"]);
  });
});

describe("Ouro check's blank page", () => {
  // A page whose goto fails as Playwright's does when a navigation the page started itself wins, for the first `lost` tries.
  const racing = (lost: number, message = 'page.goto: Navigation to "about:blank" is interrupted by another navigation to "http://127.0.0.1/inp-pass.html?moved"', at = "http://127.0.0.1/inp-pass.html?moved") => {
    const calls: string[] = [];
    return {
      calls,
      page: {
        goto: async (url: string) => {
          calls.push(`goto ${url}`);
          if (calls.filter((call) => call.startsWith("goto")).length <= lost) throw new Error(message);
          return null;
        },
        waitForLoadState: async (state?: string) => void calls.push(`wait ${state}`),
        url: () => at,
      },
    };
  };

  test("lets a navigation the page started itself finish, then opens the blank page again", async () => {
    const { page, calls } = racing(2);
    await blank(page as never);
    assert.deepEqual(calls, ["goto about:blank", "wait load", "goto about:blank", "wait load", "goto about:blank"]);
  });

  test("gives up on the blank page after its last try, and passes any other failure on at once", async () => {
    const lost = racing(3);
    await assert.rejects(blank(lost.page as never), /is interrupted by another navigation/);
    assert.equal(lost.calls.filter((call) => call.startsWith("goto")).length, 3);
    const other = racing(1, "page.goto: Target page, context or browser has been closed");
    await assert.rejects(blank(other.page as never), /has been closed/);
    assert.deepEqual(other.calls, ["goto about:blank"]);
  });

  test("is done when the navigation that wins is to about:blank too, once the page has loaded it", async () => {
    const toBlank = 'page.goto: Navigation to "about:blank" is interrupted by another navigation to "about:blank"';
    const won = racing(3, toBlank, "about:blank");
    await blank(won.page as never);
    assert.deepEqual(won.calls, ["goto about:blank", "wait load"]);
    // Still somewhere else once that has loaded, it tries again, and gives up after its last try.
    const elsewhere = racing(3, toBlank);
    await assert.rejects(blank(elsewhere.page as never), /is interrupted by another navigation to "about:blank"/);
    assert.deepEqual(elsewhere.calls, ["goto about:blank", "wait load", "goto about:blank", "wait load", "goto about:blank", "wait load"]);
  });
});

describe("Ouro check's server", () => {
  test("serves a built folder as a host would, and nothing outside it", async () => {
    const folder = site("served", { "index.html": "<h1>Home</h1>", "docs/index.html": "<h1>Docs</h1>", "data.bin": "x", "style.CSS": "p{}" });
    const server = await serve(folder);
    try {
      const get = async (path: string) => {
        const response = await fetch(`${server.origin}${path}`);
        return [response.status, response.headers.get("content-type"), await response.text()];
      };
      assert.deepEqual(await get("/"), [200, "text/html", "<h1>Home</h1>"]);
      assert.deepEqual(await get("/docs"), [200, "text/html", "<h1>Docs</h1>"]);
      assert.deepEqual(await get("/docs/"), [200, "text/html", "<h1>Docs</h1>"]);
      assert.deepEqual(await get("/data.bin"), [200, "application/octet-stream", "x"]);
      assert.deepEqual(await get("/style.CSS"), [200, "text/css", "p{}"]);
      assert.equal((await get("/missing.html"))[0], 404);
      assert.equal((await get("/..%2f..%2fpackage.json"))[0], 403);
      assert.equal((await get("/50%off.png"))[0], 400);
    } finally {
      await server.close();
    }
  });

  test("lists a folder's pages, sorted, without hidden folders, node_modules or redirect pages, and matches a glob", async () => {
    const folder = site("listed", { "index.html": "", "b.html": "", "docs/index.html": "", "docs/deep/x.html": "", "docs/a.css": "", ".hidden/x.html": "", "node_modules/x/index.html": "", "docs/Old/index.html": '<!doctype html><meta http-equiv="refresh" content="0; url=/docs/" />' });
    assert.deepEqual(await listPages(folder), ["/", "/b.html", "/docs/", "/docs/deep/x.html"]);
    assert.deepEqual(await listPages(folder, "docs/**"), ["/docs/", "/docs/deep/x.html"]);
    assert.deepEqual(await listPages(folder, "/docs/*"), ["/docs/"]);
    assert.deepEqual(await listPages(folder, "/b.html,docs/deep/*"), ["/b.html", "/docs/deep/x.html"]);
    assert.ok(globToRegExp("/**/x.html").test("/x.html") && globToRegExp("/**/x.html").test("/docs/deep/x.html"));
    assert.ok(globToRegExp("/?.html").test("/b.html") && !globToRegExp("/?.html").test("/bb.html"));
    assert.ok(globToRegExp("/a+(b).html").test("/a+(b).html") && !globToRegExp("/a.html").test("/aXhtml"));
  });
});

function assertSharedRoot(visits: { ref: string; partition: number }[], ref: string, count: number) {
  const actual = visits.filter((visit) => visit.ref === ref).map((visit) => visit.partition).sort((a, b) => a - b);
  assert.ok(actual.length, ref);
  const groups = stateGroupCount(count);
  const group = actual[0]! % groups;
  assert.ok(actual.length <= 3 && actual.length < count, ref);
  assert.deepEqual(actual, Array.from({ length: count }, (_, index) => index).filter((index) => index % groups === group), ref);
}

test("shares focused controls beneath a painted hover between a root's partitions", async () => {
  const rows = Array.from({ length: 12 }, (_, index) => ({ ref: `row-${index}`, element: `row-${index}`, row: true, focus: false }));
  const actions = rows.flatMap((row) => Array.from({ length: 12 }, (_, index) => ({
    ref: `${row.ref}-action-${index}`, element: `${row.ref}-action-${index}`, row: false, focus: true, ancestors: [row.ref],
  })));
  const scans: string[][] = [];
  for (let index = 0; index < 9; index++) {
    const judged: string[] = [];
    await walkStates({
      targets: async () => [...rows, ...actions],
      prepare: async (_target, state) => ({ point: { x: 0, y: 0 }, focused: state === "focus" }),
      point: async () => ({ x: 0, y: 0 }),
      hover: async () => {},
      inspect: async (target, state, context, _relative, _fast, judge = true, _discoverBefore, observePaint = false) => {
        if (judge && context.length) judged.push(`${context[0]}:${state}:${target.ref}`);
        return { layout: false, paint: (judge || observePaint) && target.row && state === "hover", ring: false, reach: false, added: false,
          revealed: false, attributes: false, stylesheets: false };
      },
      beginHover: async () => {},
      endHover: async () => {},
      beginFocus: async () => {},
      endFocus: async () => {},
      settle: async () => {},
      park: async () => {},
      restore: async () => {},
    }, undefined, { index, count: 9 });
    scans.push(judged);
  }
  for (const row of rows) {
    const expected = actions.filter((action) => action.ancestors.includes(row.ref))
      .map((action) => `hover of ${row.element}:focus:${action.ref}`).sort();
    assert.deepEqual(scans.flat().filter((entry) => expected.includes(entry)).sort(), expected);
    assert.ok(scans.filter((scan) => scan.some((entry) => expected.includes(entry))).length > 1);
  }
});

for (const [rowCount, count] of [[30, 9], [100, 54]] as const) test(`judges each row and its revealed actions once when ${rowCount} rows fill ${count} partitions`, async () => {
  const rows = Array.from({ length: rowCount }, (_, index) => ({ ref: `row-${index}`, element: `row-${index}`, row: true, focus: false }));
  const actions = rows.map((row) => Array.from({ length: 2 }, (_, index) => ({
    ref: `${row.ref}-action-${index}`, element: `${row.ref}-action-${index}`, row: false, focus: true, ancestors: [row.ref],
  })));
  const visited: { ref: string; partition: number }[] = [];
  const judgedRoots: string[] = [];
  const judged: string[] = [];
  for (let index = 0; index < count; index++) {
    let active = -1;
    const saved: number[] = [];
    await walkStates({
      targets: async () => active < 0 ? rows : [...rows, ...actions[active]!],
      prepare: async (target, state) => {
        saved.push(active);
        const row = rows.findIndex((candidate) => target.ref === candidate.ref || target.ancestors?.includes(candidate.ref));
        return { point: { x: row, y: 0 }, focused: state === "focus" };
      },
      point: async () => ({ x: active, y: 0 }),
      hover: async ({ x }) => { active = x; },
      inspect: async (target, state, context, _relative, _fast, judge = true) => {
        if (target.row && state === "hover") {
          visited.push({ ref: target.ref, partition: index });
          if (judge && !context.length) judgedRoots.push(target.ref);
        }
        if (judge && context.length) judged.push(`${state}:${target.ref}`);
        return { layout: false, paint: false, ring: false, reach: false, added: false,
          revealed: target.row && state === "hover", attributes: false, stylesheets: false };
      },
      beginHover: async () => {},
      endHover: async () => {},
      beginFocus: async () => {},
      endFocus: async () => {},
      settle: async () => {},
      park: async () => { active = -1; },
      restore: async () => { active = saved.pop()!; },
    }, undefined, { index, count });
  }
  for (const { ref } of rows) assertSharedRoot(visited, ref, count);
  assert.deepEqual(judgedRoots.sort(), rows.map(({ ref }) => ref).sort());
  const expected = actions.flatMap((group) => group.flatMap(({ ref }) => [`focus:${ref}`, `hover:${ref}`]));
  assert.deepEqual(judged.sort(), expected.sort());
});

test("shares sparse roots only within their partition group without losing revealed controls", async () => {
  const rows = Array.from({ length: 12 }, (_, index) => ({ ref: `row-${index}`, element: `row-${index}`, row: true, focus: false }));
  const actions = rows.map((row) => Array.from({ length: 12 }, (_, index) => ({
    ref: `${row.ref}-action-${index}`, element: `${row.ref}-action-${index}`, row: false, focus: true, ancestors: [row.ref],
  })));
  for (const count of [12, 18]) {
    const visited: { ref: string; partition: number }[] = [];
    const scans: string[][] = [];
    for (let index = 0; index < count; index++) {
      let active = -1;
      const saved: number[] = [];
      const judged: string[] = [];
      await walkStates({
        targets: async () => active < 0 ? rows : [...rows, ...actions[active]!],
        prepare: async (target, state) => {
          saved.push(active);
          const row = rows.findIndex((candidate) => target.ref === candidate.ref || target.ancestors?.includes(candidate.ref));
          return { point: { x: row, y: 0 }, focused: state === "focus" };
        },
        point: async () => ({ x: active, y: 0 }),
        hover: async ({ x }) => { active = x; },
        inspect: async (target, state, _context, _relative, _fast, judge = true) => {
          if (target.row && state === "hover") visited.push({ ref: target.ref, partition: index });
          if (judge) judged.push(`${state}:${target.ref}`);
          return { layout: false, paint: false, ring: false, reach: false, added: false,
            revealed: target.row && state === "hover", attributes: false, stylesheets: false };
        },
        beginHover: async () => {},
        endHover: async () => {},
        beginFocus: async () => {},
        endFocus: async () => {},
        settle: async () => {},
        park: async () => { active = -1; },
        restore: async () => { active = saved.pop()!; },
      }, undefined, { index, count });
      scans.push(judged);
    }
    for (const [index, row] of rows.entries()) {
      assertSharedRoot(visited, row.ref, count);
      assert.equal(scans.flat().filter((entry) => entry === `hover:${row.ref}`).length, 1);
      for (const state of ["focus", "hover"]) {
        const expected = actions[index]!.map(({ ref }) => `${state}:${ref}`).sort();
        assert.deepEqual(scans.flat().filter((entry) => expected.includes(entry)).sort(), expected);
        assert.ok(scans.filter((scan) => scan.some((entry) => expected.includes(entry))).length > 1);
      }
    }
  }
});

test("does not mistake scrolling to a quiet row for a hover reveal", async () => {
  const row = { ref: "row", element: "row", row: true, focus: false };
  const button = { ref: "button", element: "button", row: false, focus: true, ancestors: ["row"] };
  for (const hoverChanged of [false, true]) {
    const focused: string[] = [];
    await walkStates({
      targets: async () => [row, button],
      prepare: async (target, state) => ({
        point: { x: 0, y: 0 }, focused: state === "focus", scrolled: target.ref === row.ref && state === "hover",
      }),
      point: async () => ({ x: 0, y: 0 }),
      hover: async () => {},
      inspect: async (target, state, context) => {
        if (state === "focus") focused.push(context.join());
        return { layout: state === "hover" && target.ref === row.ref,
          hoverChanged: hoverChanged && state === "hover" && target.ref === row.ref, paint: false, ring: false,
          reach: false, added: false, revealed: false, attributes: false, stylesheets: false };
      },
      beginHover: async () => {},
      endHover: async () => {},
      beginFocus: async () => {},
      endFocus: async () => {},
      settle: async () => {},
      park: async () => {},
      restore: async () => {},
    });
    assert.deepEqual(focused, hoverChanged ? ["", "hover of row"] : [""]);
  }
});

test("checks scroll-mounted targets without treating them as the hovered row's reveal", async () => {
  const row = { ref: "row", element: "row", row: true, focus: false };
  const mounted = { ref: "mounted", element: "mounted", row: true, focus: true };
  const inside = { ref: "inside", element: "inside", row: false, focus: true, ancestors: ["row"] };
  const action = { ref: "action", element: "action", row: false, focus: true, ancestors: ["row"] };
  const refs = [row.ref, mounted.ref, inside.ref, action.ref];
  for (const count of [1, 9]) {
    const seen: string[] = [];
    for (let index = 0; index < count; index++) {
      let scrolled = false;
      let hovered = "";
      const saved: boolean[] = [];
      const targets = () => [
        row,
        ...(scrolled ? [mounted, inside] : []),
        ...(["row", "inside", "action"].includes(hovered) ? [action] : []),
      ];
      const changes = (revealed: boolean) => ({
        layout: false, paint: false, ring: false, reach: false, added: false,
        revealed, attributes: false, stylesheets: false, targets: targets(),
      });
      await walkStates({
        targets: async () => targets(),
        prepare: async (target, state) => {
          saved.push(scrolled);
          if (target.ref === row.ref && state === "hover" && !scrolled) {
            scrolled = true;
            return { point: { x: 0, y: 0 }, focused: false, scrolled: true, changes: changes(true) };
          }
          return { point: { x: refs.indexOf(target.ref), y: 0 }, focused: state === "focus" };
        },
        point: async (ref) => ({ x: refs.indexOf(ref), y: 0 }),
        hover: async ({ x }) => { hovered = refs[x]!; },
        inspect: async (target, state, context, _relative, _fast, judge = true) => {
          if (judge) seen.push(`${state}:${target.ref}:${context.join()}`);
          return changes(target.ref === row.ref && state === "hover");
        },
        beginFocus: async () => { saved.push(scrolled); },
        endFocus: async () => { scrolled = saved.pop()!; },
        beginHover: async () => { saved.push(scrolled); },
        endHover: async () => { scrolled = saved.pop()!; },
        settle: async () => {},
        park: async () => { hovered = ""; },
        restore: async () => { scrolled = saved.pop()!; },
      }, undefined, { index, count });
    }
    for (const entry of ["focus:mounted:", "hover:mounted:", "focus:inside:", "hover:inside:",
      "focus:inside:hover of row", "focus:action:hover of row", "hover:action:hover of row"]) {
      assert.equal(seen.filter((item) => item === entry).length, 1, `${entry} in ${count} partitions`);
    }
    assert.ok(!seen.some((entry) => entry.includes(":mounted:hover of row")));
  }
});

test("revisits an initial control remounted after another control scrolls it away", async () => {
  const first = { ref: "first", element: "first", identity: "first", route: "first", row: false, focus: true };
  const third = { ref: "third", element: "choice", identity: "choice", route: "third", row: false, focus: true };
  for (const count of [1, 9]) {
    const seen: string[] = [];
    for (let index = 0; index < count; index++) {
      let scrolled = false;
      let generation = 0;
      const saved: boolean[] = [];
      const second = () => ({ ref: `second-${generation}`, element: "choice", identity: "choice", route: "second", row: false, focus: true });
      const targets = () => [first, ...(!scrolled ? [second()] : []), third];
      const restore = (keepScroll = false) => {
        const previous = saved.pop()!;
        if (!keepScroll && scrolled && !previous) generation++;
        if (!keepScroll) scrolled = previous;
      };
      await walkStates({
        targets: async () => targets(),
        available: async (ref) => targets().some((target) => target.ref === ref),
        prepare: async (target, state) => {
          saved.push(scrolled);
          if (target.ref === first.ref) {
            scrolled = true;
            return { point: { x: 0, y: 0 }, focused: state === "focus", relative: true, scrolled: true };
          }
          const present = targets().some((candidate) => candidate.ref === target.ref);
          return { point: present ? { x: 1, y: 0 } : null, focused: present && state === "focus" };
        },
        point: async (ref) => targets().some((target) => target.ref === ref) ? { x: 1, y: 0 } : null,
        hover: async () => {},
        inspect: async (target, state, _context, _relative, _fast, judge = true) => {
          if (judge && target.identity === "choice") seen.push(`${state}:${target.route}`);
          return { layout: false, paint: false, ring: false, reach: false, added: false,
            revealed: false, attributes: false, stylesheets: false };
        },
        beginFocus: async () => { saved.push(scrolled); },
        endFocus: async () => { restore(); },
        beginHover: async () => { saved.push(scrolled); },
        endHover: async () => { restore(); },
        rebase: async () => {},
        settle: async () => {},
        park: async () => {},
        restore: async (keepScroll) => { restore(keepScroll); },
      }, undefined, { index, count });
      assert.equal(saved.length, 0);
    }
    assert.deepEqual(seen.sort(), ["focus:second", "focus:third", "hover:second", "hover:third"], `${count} partitions`);
  }
});

describe("Ouro check's design rules", () => {
  test("clearance catches the gutter spill, its focus ring and a gap below the theme's smallest step in every state", async (t) => {
    const folder = site("clearance", Object.fromEntries(
      ["clearance-fail.html", "clearance-pass.html"].map((file) => [file, readFileSync(join(fixtures, file), "utf8")]),
    ));
    const browser = await chromium.launch();
    try {
      const tab = await browser.newPage();
      for (const file of ["clearance-fail.html", "clearance-pass.html"]) {
        await tab.setContent(readFileSync(join(fixtures, file), "utf8"));
        const width = await tab.locator("#time").evaluate((element) => {
          const text = document.createRange();
          text.selectNodeContents(element);
          return text.getBoundingClientRect().width;
        });
        assert.ok(Math.abs(width - 50) < 0.5, `${file}: time measures ${width}px, not 50px`);
      }
    } finally {
      await browser.close();
    }
    const report = await check({
      targets: [folder], out: dir("clearance"), sizes: two, themes: ["light", "dark"],
      config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
    });
    const found = report.findings.filter((finding) => finding.rule === "clearance");
    const visits = ["390 light", "390 dark", "1440 light", "1440 dark"];
    const failuresAt = (visit: string) => found.filter((finding) => finding.page === "/clearance-fail.html" && `${finding.width} ${finding.theme}` === visit);
    await t.test("names the gap and the theme's smallest step at rest", () => {
      for (const visit of visits) assert.ok(failuresAt(visit).some((finding) => /first/.test(finding.element) && /second/.test(finding.element) && /1px/.test(finding.detail) && /4px/.test(finding.detail)), visit);
    });
    await t.test("names the row's hover and the time it exposes", () => {
      for (const visit of visits) assert.ok(failuresAt(visit).some((finding) => /hover/i.test(`${finding.element} ${finding.detail}`) && /row/.test(`${finding.element} ${finding.detail}`) && /time/.test(finding.element)), visit);
    });
    await t.test("names the focus state and the ring the time crosses", () => {
      for (const visit of visits) assert.ok(failuresAt(visit).some((finding) => /focus/i.test(`${finding.element} ${finding.detail}`) && /time/.test(finding.element) && /ring/i.test(finding.detail)), visit);
    });
    await t.test("gives a fix and passes the corrected page", () => {
      assert.ok(found.length > 0);
      assert.ok(found.every((finding) => /fix|use|leave|move|increase|fit/i.test(finding.detail)));
      assert.deepEqual(found.filter((finding) => finding.page === "/clearance-pass.html"), []);
    });
  });

  test("clearance finds text cut by a clipping box at rest", async () => {
    const folder = site("clearance-clipping", {
      "index.html": page('<h1>Cut text</h1><p id="cut" style="width:32px;overflow:hidden;white-space:nowrap">10:45 am</p>'),
    });
    const report = await check({
      targets: [folder], out: dir("clearance-clipping"), sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
    });
    assert.ok(report.findings.some((finding) => finding.rule === "clearance" && /cut/.test(finding.element) && /clip|cut/i.test(finding.detail)));
  });

  test("clearance checks a focused control's ring against its containing frame, not the frame's background", async () => {
    const markup = `
      <style>
        .frame { position:relative; box-sizing:border-box; width:100px; height:40px; margin:16px; border:2px solid black; background:pink }
        .frame button { position:absolute; box-sizing:border-box; border:0; background:white }
        .frame button:focus-visible { outline:2px solid blue; outline-offset:0 }
        #crossing { right:0; top:0; width:36px; height:36px }
        #border-only-frame { background:transparent }
        #border-only, #transparent { right:0; top:0; width:36px; height:36px }
        #transparent-frame { border-color:transparent }
        #clear { right:4px; top:4px; width:24px; height:24px }
      </style>
      <div id="crossing-frame" class="frame"><button id="crossing" aria-label="Crossing"></button></div>
      <div id="border-only-frame" class="frame"><button id="border-only" aria-label="Border only"></button></div>
      <div id="transparent-frame" class="frame"><button id="transparent" aria-label="Transparent"></button></div>
      <div id="clear-frame" class="frame"><button id="clear" aria-label="Clear"></button></div>`;
    const folder = site("clearance-containing-frame", { "index.html": page(markup) });
    const report = await check({
      targets: [folder], out: dir("clearance-containing-frame"), sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
    });
    const rings = report.findings.filter((finding) => finding.rule === "clearance" && /focus ring/.test(finding.detail));
    for (const id of ["crossing", "border-only"]) {
      assert.ok(rings.some((finding) => (finding.state ?? "").startsWith(`focus of button#${id}`) &&
        finding.element.includes(`${id}-frame`)), `${id}: ${JSON.stringify(rings)}`);
    }
    for (const id of ["transparent", "clear"]) {
      assert.ok(!rings.some((finding) => (finding.state ?? "").startsWith(`focus of button#${id}`) &&
        finding.element.includes(`${id}-frame`)), `${id}: ${JSON.stringify(rings)}`);
    }
  });

  test("clearance checks text directly in a focused control's ancestor against its ring", async () => {
    const markup = `
      <style>
        #text-frame { position:relative; font:20px/40px monospace }
        #text-action { position:absolute; left:10px; top:0; width:36px; height:36px; border:0 }
        #text-action:focus-visible { outline:2px solid blue; outline-offset:0 }
      </style>
      <div id="text-frame">M<button id="text-action" aria-label="Action"></button></div>`;
    const folder = site("clearance-containing-text", { "index.html": page(markup) });
    const report = await check({
      targets: [folder], out: dir("clearance-containing-text"), sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
    });
    assert.ok(report.findings.some((finding) => finding.rule === "clearance" &&
      (finding.state ?? "").startsWith("focus of button#text-action") &&
      finding.element.includes("text-frame") && /focus ring/.test(finding.detail)), JSON.stringify(report.findings));
  });

  test("clearance follows the painted curves of a containing border around a focus ring", async () => {
    const markup = `
      <style>
        .round-frame { position:relative; box-sizing:border-box; width:120px; height:120px; margin:16px; border:8px solid black; border-radius:60px }
        .round-frame button { position:absolute; box-sizing:border-box; width:8px; height:8px; padding:0; border:0; background:white }
        .round-frame button:focus-visible { outline:2px solid blue; outline-offset:0 }
        #round-clear { left:-4px; top:-4px }
        #round-crossing { left:24px; top:8px }
        #round-transparent { left:24px; top:8px }
        #round-diagonal { left:-1px; top:-1px }
        #squircle-crossing { left:24px; top:8px }
        #square-crossing { left:24px; top:8px }
        @supports (corner-shape:squircle) {
          #squircle-frame { corner-shape:squircle }
          #squircle-crossing { left:-1px; top:-1px }
          #square-frame { corner-shape:square }
          #square-crossing { left:-1px; top:-1px }
        }
      </style>
      <div id="round-clear-frame" class="round-frame"><button id="round-clear" aria-label="Clear"></button></div>
      <div id="round-crossing-frame" class="round-frame"><button id="round-crossing" aria-label="Crossing"></button></div>
      <div id="round-transparent-frame" class="round-frame" style="border-top-color:transparent"><button id="round-transparent" aria-label="Transparent"></button></div>
      <div id="round-diagonal-frame" class="round-frame"><button id="round-diagonal" aria-label="Round"></button></div>
      <div id="squircle-frame" class="round-frame"><button id="squircle-crossing" aria-label="Squircle"></button></div>
      <div id="square-frame" class="round-frame"><button id="square-crossing" aria-label="Square"></button></div>`;
    for (const [name, browser] of [["chromium", chromium], ["webkit", webkit]] as const) {
      const folder = site(`clearance-rounded-frame-${name}`, { "index.html": page(markup) });
      const report = await check({
        targets: [folder], out: dir(`clearance-rounded-frame-${name}`), sizes: [[390, 844]], themes: ["light"],
        config: { walk: false }, measured: false, axe: false, chromium: browser, engine: name, log: quiet,
      });
      const rings = report.findings.filter((finding) => finding.rule === "clearance" && /focus ring/.test(finding.detail));
      const seen = (button: string, frame: string) => rings.some((finding) =>
        (finding.state ?? "").startsWith(`focus of button#${button}`) && finding.element.includes(frame));
      assert.equal(seen("round-clear", "round-clear-frame"), false, `${name}: ${JSON.stringify(rings)}`);
      assert.equal(seen("round-crossing", "round-crossing-frame"), true, `${name}: ${JSON.stringify(rings)}`);
      assert.equal(seen("round-transparent", "round-transparent-frame"), false, `${name}: ${JSON.stringify(rings)}`);
      assert.equal(seen("round-diagonal", "round-diagonal-frame"), false, `${name}: ${JSON.stringify(rings)}`);
      assert.equal(seen("squircle-crossing", "squircle-frame"), true, `${name}: ${JSON.stringify(rings)}`);
      assert.equal(seen("square-crossing", "square-frame"), true, `${name}: ${JSON.stringify(rings)}`);
    }
  });

  test("checks hover and focus content mounted on the next frame", async () => {
    const markup = `
      <h1>Messages</h1>
      <div id="frame-row" style="width:160px;height:40px"></div>
      <button id="frame-control" type="button">Message</button>
      <script>
        const row = document.querySelector("#frame-row"), control = document.querySelector("#frame-control");
        const show = (parent, id) => requestAnimationFrame(() => {
          if (!parent.matches(id === "focus-time" ? ":focus" : ":hover")) return;
          if (!parent.querySelector("span")) parent.insertAdjacentHTML("beforeend", '<span id="' + id + '" style="display:block;width:32px;white-space:nowrap;font:12px monospace">10:45 am</span>');
        });
        row.addEventListener("mouseenter", () => show(row, "hover-time"));
        row.addEventListener("mouseleave", () => row.replaceChildren());
        control.addEventListener("focus", () => show(control, "focus-time"));
        control.addEventListener("blur", () => control.querySelector("span")?.remove());
      </script>`;
    const folder = site("clearance-next-frame", { "index.html": page(markup) });
    const out = dir("clearance-next-frame");
    const report = await check({
      targets: [folder], out, sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
    });
    for (const [state, element] of [["hover of div#frame-row", "hover-time"], ["focus of button#frame-control", "focus-time"]]) {
      assert.ok(report.findings.some((finding) => finding.rule === "clearance" && finding.state?.startsWith(state!) && finding.element.includes(element!)), `${state}: ${JSON.stringify(report.findings)}`);
    }
    const pictured = report.findings.find((finding) => finding.rule === "clearance" && finding.state?.startsWith("hover of div#frame-row") && finding.element.includes("hover-time") && finding.closeUp);
    assert.ok(pictured?.box && pictured.closeUp, "the hover finding has a close-up");
    assert.ok(pictured.box.width < pictured.width, "the close-up uses the finding's elements, not the whole viewport");
    assert.ok(readFileSync(join(out, pictured.closeUp)).length > 0, "the hover close-up was written");
  });

  test("checks paint and controls mounted on blur before reusing a focus baseline", async () => {
    const markup = `
      <h1>Actions</h1>
      <button id="blur-first">First</button><button id="blur-later">Later</button>
      <script>
        const first = document.querySelector("#blur-first");
        first.addEventListener("focus", () => {
          if (!document.querySelector("#opened")) first.insertAdjacentHTML("afterend", '<span id="opened">Opened</span>');
        });
        first.addEventListener("blur", () => {
          if (document.querySelector("#blur-time")) return;
          first.insertAdjacentHTML("afterend", '<span id="blur-time" style="display:block;width:32px;white-space:nowrap;font:12px monospace">10:45 am</span><button id="blur-added">Added</button>');
          document.querySelector("#blur-added").addEventListener("focus", (event) => {
            event.currentTarget.innerHTML = '<span id="blur-added-time" style="display:block;width:32px;white-space:nowrap;font:12px monospace">10:45 am</span>';
          });
        });
      </script>`;
    const folder = site("clearance-after-focus", { "index.html": page(markup) });
    const report = await check({
      targets: [folder], out: dir("clearance-after-focus"), sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
    });
    for (const [state, element] of [
      ["after focus of button#blur-first", "blur-time"],
      ["focus of button#blur-added", "blur-added-time"],
    ]) {
      assert.ok(report.findings.some((finding) => finding.rule === "clearance" && finding.state?.startsWith(state!) && finding.element.includes(element!)), `${state}: ${JSON.stringify(report.findings)}`);
    }
  });

  test("checks paint and controls mounted on pointer leave before reusing a hover baseline", async () => {
    const markup = `
      <h1>Actions</h1>
      <style>#leave-row:hover { background:#ddd }</style>
      <div id="leave-row" style="width:160px;height:40px">Row</div>
      <div id="leave-later" style="width:160px;height:40px">Later</div>
      <script>
        const row = document.querySelector("#leave-row");
        row.addEventListener("mouseleave", () => {
          if (document.querySelector("#leave-time")) return;
          row.insertAdjacentHTML("afterend", '<span id="leave-time" style="display:block;width:32px;white-space:nowrap;font:12px monospace">10:45 am</span><button id="leave-added">Added</button>');
          document.querySelector("#leave-added").addEventListener("focus", (event) => {
            event.currentTarget.innerHTML = '<span id="leave-added-time" style="display:block;width:32px;white-space:nowrap;font:12px monospace">10:45 am</span>';
          });
        });
      </script>`;
    const folder = site("clearance-after-hover", { "index.html": page(markup) });
    const report = await check({
      targets: [folder], out: dir("clearance-after-hover"), sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
    });
    for (const [state, element] of [
      ["after hover of div#leave-row", "leave-time"],
      ["focus of button#leave-added", "leave-added-time"],
    ]) {
      assert.ok(report.findings.some((finding) => finding.rule === "clearance" && finding.state?.startsWith(state!) && finding.element.includes(element!)), `${state}: ${JSON.stringify(report.findings)}`);
    }
  });

  test("checks a hidden animation started by hover or focus", async () => {
    const markup = `
      <style>
        @keyframes check-hidden-spin { to { transform:rotate(360deg) } }
        #animation-row { width:180px; height:60px }
        #animation-hidden { display:block; width:12px; height:12px; opacity:0; animation:check-hidden-spin 1s linear infinite paused }
        #animation-row:hover #animation-hidden, #animation-row:focus-within #animation-hidden { animation-play-state:running }
      </style>
      <h1>Actions</h1><div id="animation-row"><button>Action</button><span id="animation-hidden"></span></div>`;
    const folder = site("hidden-animation-states", { "index.html": page(markup) });
    const report = await check({
      targets: [folder], out: dir("hidden-animation-states"), sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
    });
    for (const state of ["hover of div#animation-row", "focus of button"]) {
      assert.ok(report.findings.some((finding) => finding.rule === "hidden-animation" && finding.state?.startsWith(state)),
        `${state}: ${JSON.stringify(report.findings)}`);
    }
  });

  test("clearance checks a focused control's ring when hovering a neighboring row moves it", async () => {
    const markup = `
      <style>
        #focus-control:focus-visible { outline:2px solid blue; outline-offset:-2px }
        #focus-row:hover ~ #focus-control:focus-visible { outline-offset:3px }
      </style>
      <div style="display:flex;align-items:center">
        <div id="focus-row" style="position:relative;width:40px;height:40px">
          <span id="focus-paint" style="position:absolute;right:2px;top:10px;width:3px;height:12px;background:gray"></span>
        </div>
        <input id="focus-control" aria-label="Action" autofocus style="width:100px;height:40px">
      </div>`;
    const folder = site("clearance-hover-ring", { "index.html": page(markup) });
    const report = await check({
      targets: [folder], out: dir("clearance-hover-ring"), sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
    });
    assert.ok(report.findings.some((finding) => finding.rule === "clearance" && /hover of div#focus-row/.test(finding.state ?? "") && /focus ring/.test(finding.detail)));
  });

  test("clearance checks the last of more than sixty matching controls, not just one of each kind", async () => {
    const buttons = Array.from({ length: 70 }, (_, i) =>
      `<button class="choice"><span class="time">10:45 am</span><span>Choice ${i + 1}</span></button>`,
    ).join("");
    const styles = `<style>
      .choice { width: 200px; height: 28px; display: block; margin: 8px; }
      .time { display: none; position: absolute; width: 32px; white-space: nowrap; font: 12px monospace; }
      .choice:nth-of-type(70):focus-visible .time { display: block; }
    </style>`;
    const folder = site("clearance-many", { "index.html": page(`<h1>Choices</h1>${buttons}`, styles) });
    const report = await check({
      targets: [folder], out: dir("clearance-many"), sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
    });
    assert.ok(report.findings.some((finding) => finding.rule === "clearance" && /focus/i.test(`${finding.element} ${finding.detail}`) && /Choice 70/.test(`${finding.element} ${finding.detail}`)));
  });

  test("clearance checks a control remounted after another control scrolls it away", async () => {
    const markup = `
      <h1>Messages</h1>
      <style>
        #list { height: 100px; overflow: auto; }
        #space { height: 600px; position: relative; }
        #first { position: absolute; top: 450px; }
        #near { position: absolute; top: 0; }
        #time { display: none; width: 32px; white-space: nowrap; font: 12px monospace; }
        #second:focus-visible #time { display: block; }
      </style>
      <div id="list"><div id="space">
        <button id="first">Later</button>
        <div id="near"><button id="second">Earlier<span id="time">10:45 am</span></button></div>
      </div></div>
      <script>
        const list = document.querySelector("#list"), space = document.querySelector("#space");
        const near = document.querySelector("#near").cloneNode(true);
        list.addEventListener("scroll", () => {
          if (list.scrollTop > 100) document.querySelector("#near")?.remove();
          else if (!document.querySelector("#near")) space.append(near.cloneNode(true));
        });
      </script>`;
    const folder = site("clearance-remounted-control", { "index.html": page(markup) });
    const report = await check({
      targets: [folder], out: dir("clearance-remounted-control"), sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
    });
    assert.ok(report.findings.some((finding) => finding.rule === "clearance" &&
      /focus of button#second/.test(finding.state ?? "") && /time/.test(finding.element)), JSON.stringify(report.findings));
  });

  test("clearance checks a row whose pointer handler reveals the spilling time", async () => {
    const markup = `
      <h1>Messages</h1>
      <div id="mouse-row" style="display:flex;align-items:center">
        <span id="time" style="display:none;width:32px;white-space:nowrap;font:12px/20px monospace">10:45 am</span>
        <button style="margin-left:4px;background:#ddd">A message</button>
      </div>
      <script>
        const row = document.querySelector("#mouse-row"), time = document.querySelector("#time");
        row.addEventListener("mouseenter", () => { time.style.display = "block"; });
        row.addEventListener("mouseleave", () => { time.style.display = "none"; });
      </script>`;
    const folder = site("clearance-pointer-row", { "index.html": page(markup) });
    const report = await check({
      targets: [folder], out: dir("clearance-pointer-row"), sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
    });
    assert.ok(report.findings.some((finding) => finding.rule === "clearance" && /hover of div#mouse-row/.test(finding.state ?? "") && /time/.test(finding.element)));
  });

  test("clearance focuses a control revealed by hovering a row", async () => {
    const markup = `
      <h1>Messages</h1>
      <style>
        #row { width: 220px; height: 60px; background: #ddd; }
        #action { display: none; position: relative; }
        #row:hover #action { display: block; }
        #time { position: absolute; width: 32px; white-space: nowrap; visibility: hidden; font: 12px monospace; }
        #action:focus-visible #time { visibility: visible; }
      </style>
      <div id="row"><button id="action">Message<span id="time">10:45 am</span></button></div>`;
    const folder = site("clearance-revealed-control", { "index.html": page(markup) });
    const report = await check({
      targets: [folder], out: dir("clearance-revealed-control"), sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
    });
    assert.ok(report.findings.some((finding) => finding.rule === "clearance" && /focus of button#action/.test(finding.state ?? "") && /time/.test(finding.element)));
  });

  test("checks focus content committed after consecutive animation frames", async () => {
    const markup = `
      <h1>Actions</h1>
      <button id="delayed-focus">Load</button>
      <script>
        const button = document.querySelector("#delayed-focus");
        button.addEventListener("focus", () => {
          requestAnimationFrame(() => requestAnimationFrame(() => {
            if (document.activeElement !== button) return;
            const time = document.createElement("span");
            time.id = "delayed-focus-time";
            time.style.cssText = "display:block;width:32px;white-space:nowrap;font:12px monospace";
            time.textContent = "10:45 am";
            button.append(time);
          }));
        });
        button.addEventListener("blur", () => button.querySelector("#delayed-focus-time")?.remove());
      </script>`;
    const folder = site("clearance-delayed-focus", { "index.html": page(markup) });
    const report = await check({
      targets: [folder], out: dir("clearance-delayed-focus"), sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
    });
    assert.ok(report.findings.some((finding) => finding.rule === "clearance" &&
      /focus of button#delayed-focus/.test(finding.state ?? "") && finding.element.includes("#delayed-focus-time")),
    JSON.stringify(report.findings.filter((finding) => finding.rule === "clearance")));
  });

  test("checks hover content revealed after the menu's opening delay", async () => {
    const markup = `
      <h1>Actions</h1>
      <button id="delayed-hover" aria-haspopup="menu" aria-expanded="false">Menu</button>
      <script>
        const button = document.querySelector("#delayed-hover");
        let timer;
        button.addEventListener("mouseenter", () => {
          timer = setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => {
            button.setAttribute("aria-expanded", "true");
            button.insertAdjacentHTML("beforeend", '<span id="delayed-hover-time" style="display:block;width:32px;white-space:nowrap;font:12px monospace">10:45 am</span>');
          })), 50);
        });
        button.addEventListener("mouseleave", () => {
          clearTimeout(timer);
          button.setAttribute("aria-expanded", "false");
          button.querySelector("#delayed-hover-time")?.remove();
        });
      </script>`;
    const folder = site("clearance-delayed-hover", { "index.html": page(markup) });
    const report = await check({
      targets: [folder], out: dir("clearance-delayed-hover"), sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
    });
    assert.ok(report.findings.some((finding) => finding.rule === "clearance" &&
      /hover of button#delayed-hover/.test(finding.state ?? "") && finding.element.includes("#delayed-hover-time")),
    JSON.stringify(report.findings.filter((finding) => finding.rule === "clearance")));
  });

  test("checks hover and focus content revealed after a preview's delay", async () => {
    const markup = `
      <h1>Actions</h1>
      <button id="preview-hover">Hover preview</button>
      <button id="preview-focus">Focus preview</button>
      <script>
        const hover = document.querySelector("#preview-hover"), focus = document.querySelector("#preview-focus");
        const time = (button, id) => {
          if (!button.querySelector("span")) button.insertAdjacentHTML("beforeend", '<span id="' + id + '" style="display:block;width:32px;white-space:nowrap;font:12px monospace">10:45 am</span>');
        };
        let hoverTimer, focusTimer;
        hover.addEventListener("mouseenter", () => { hoverTimer = setTimeout(() => time(hover, "preview-hover-time"), 600); });
        hover.addEventListener("mouseleave", () => { clearTimeout(hoverTimer); hover.querySelector("span")?.remove(); });
        focus.addEventListener("focus", () => { focusTimer = setTimeout(() => time(focus, "preview-focus-time"), 600); });
        focus.addEventListener("blur", () => { clearTimeout(focusTimer); focus.querySelector("span")?.remove(); });
      </script>`;
    const folder = site("clearance-delayed-preview", { "index.html": page(markup) });
    const report = await check({
      targets: [folder], out: dir("clearance-delayed-preview"), sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
    });
    const missing = [
      ["hover of button#preview-hover", "preview-hover-time"],
      ["focus of button#preview-focus", "preview-focus-time"],
    ].filter(([state, element]) => !report.findings.some((finding) =>
      finding.rule === "clearance" && finding.state?.startsWith(state!) && finding.element.includes(element!)));
    assert.deepEqual(missing, [], JSON.stringify(report.findings.filter((finding) => finding.rule === "clearance")));
  });

  for (const [name, browser] of [["chromium", chromium], ["webkit", webkit]] as const) test(`checks previews scheduled with a timer saved before the state walk in ${name}`, async () => {
    const markup = `
      <h1>Actions</h1>
      <button id="saved-hover">Hover preview</button>
      <button id="saved-focus">Focus preview</button>
      <script>
        const schedule = window.setTimeout.bind(window);
        const hover = document.querySelector("#saved-hover"), focus = document.querySelector("#saved-focus");
        const time = (button, id) => {
          if (!button.querySelector("span")) button.insertAdjacentHTML("beforeend", '<span id="' + id + '" style="display:block;width:32px;white-space:nowrap;font:12px monospace">10:45 am</span>');
        };
        let hoverTimer, focusTimer;
        hover.addEventListener("mouseenter", () => { hoverTimer = schedule(() => time(hover, "saved-hover-time"), 600); });
        hover.addEventListener("mouseleave", () => { clearTimeout(hoverTimer); hover.querySelector("span")?.remove(); });
        focus.addEventListener("focus", () => { focusTimer = schedule(() => time(focus, "saved-focus-time"), 600); });
        focus.addEventListener("blur", () => { clearTimeout(focusTimer); focus.querySelector("span")?.remove(); });
      </script>`;
    const folder = site(`clearance-saved-preview-${name}`, { "index.html": page(markup) });
    const report = await check({
      targets: [folder], out: dir(`clearance-saved-preview-${name}`), sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, measured: false, axe: false, chromium: browser, engine: name, log: quiet,
    });
    const missing = [
      ["hover of button#saved-hover", "saved-hover-time"],
      ["focus of button#saved-focus", "saved-focus-time"],
    ].filter(([state, element]) => !report.findings.some((finding) =>
      finding.rule === "clearance" && finding.state?.startsWith(state!) && finding.element.includes(element!)));
    assert.deepEqual(missing, [], JSON.stringify(report.findings.filter((finding) => finding.rule === "clearance")));
  });

  for (const [name, browser] of [["chromium", chromium], ["webkit", webkit]] as const) test(`settles cancelled and nested saved timers without converting their delay twice in ${name}`, async () => {
    const markup = `
      <button id="native-timers">Focus preview</button>
      <script>
        const schedule = window.setTimeout.bind(window), cancel = window.clearTimeout.bind(window);
        const button = document.querySelector("#native-timers");
        let timers = [];
        const show = (id) => {
          if (button.matches(":focus")) button.insertAdjacentHTML("beforeend", '<span id="' + id + '" style="display:block;width:32px;white-space:nowrap;font:12px monospace">10:45 am</span>');
        };
        button.addEventListener("focus", () => {
          let conversions = 0;
          const long = schedule(() => { throw new Error("cancelled timer fired"); }, 60000);
          timers.push(long, schedule(() => cancel(long), 30));
          cancel(0);
          const delay = {
            valueOf() {
              if (++conversions !== 1) throw new Error("delay converted twice");
              timers.push(schedule(() => show("native-nested-time"), 900));
              return 1000;
            }
          };
          timers.push(schedule(() => {
            show("native-outer-time");
            timers.push(schedule(() => show("native-chain-time"), 600));
          }, delay));
        });
        button.addEventListener("blur", () => {
          timers.forEach(cancel);
          timers = [];
          button.querySelectorAll("span").forEach((span) => span.remove());
        });
      </script>`;
    const folder = site(`clearance-nested-native-${name}`, { "index.html": page(markup) });
    const report = await check({
      targets: [folder], out: dir(`clearance-nested-native-${name}`), sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, measured: false, axe: false, chromium: browser, engine: name, log: quiet,
    });
    const missing = ["native-nested-time", "native-outer-time", "native-chain-time"].filter((element) =>
      !report.findings.some((finding) => finding.rule === "clearance" &&
        finding.state?.startsWith("focus of button#native-timers") && finding.element.includes(element)));
    assert.deepEqual(missing, [], JSON.stringify(report.findings));
  });

  test("checks paint committed after the menu's closing delay", async () => {
    const markup = `
      <h1>Actions</h1>
      <button id="delayed-exit" aria-haspopup="menu" aria-expanded="false">Menu</button>
      <script>
        const button = document.querySelector("#delayed-exit");
        let timer;
        button.addEventListener("mouseenter", () => {
          clearTimeout(timer);
          button.setAttribute("aria-expanded", "true");
        });
        button.addEventListener("mouseleave", () => {
          timer = setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(() => {
            button.setAttribute("aria-expanded", "false");
            if (!button.querySelector("#delayed-exit-time")) button.insertAdjacentHTML("beforeend", '<span id="delayed-exit-time" style="display:block;width:32px;white-space:nowrap;font:12px monospace">10:45 am</span>');
          })), 50);
        });
      </script>`;
    const folder = site("clearance-delayed-exit", { "index.html": page(markup) });
    const report = await check({
      targets: [folder], out: dir("clearance-delayed-exit"), sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
    });
    assert.ok(report.findings.some((finding) => finding.rule === "clearance" &&
      /after hover of button#delayed-exit/.test(finding.state ?? "") && finding.element.includes("#delayed-exit-time")),
    JSON.stringify(report.findings.filter((finding) => finding.rule === "clearance")));
  });

  test("shares a focus-mounted control committed after consecutive animation frames", async () => {
    const markup = `
      <h1>Actions</h1>
      ${Array.from({ length: 10 }, (_, index) => `<button id="action-${index}">Action ${index}</button>`).join("")}
      <script>
        document.addEventListener("focusin", () => {
          requestAnimationFrame(() => requestAnimationFrame(() => {
            const control = document.createElement("button");
            control.id = "late-control";
            control.textContent = "Notifications";
            document.body.append(control);
          }));
        }, { once: true });
      </script>`;
    const folder = site("clearance-delayed-share", { "index.html": page(markup) });
    const reports: Report[] = [];
    for (let index = 1; index <= 4; index++) {
      reports.push(await check({
        targets: [folder], out: dir("clearance-delayed-share"), sizes: [[390, 844]], themes: ["light"],
        shard: [index, 4], config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
      }));
    }
    for (const report of reports) {
      const proof = report.stateProofs![0]!.proof;
      const focus = proof.shared.find(({ path }) => JSON.parse(path)[0] === "focus");
      assert.ok(focus && (focus.targets ?? proof.targets).some((target) => target.includes("late-control")), `the first focus has settled before ${report.stateShard} records its targets`);
    }
    assert.equal(verifyReportShares(reports), true);
  });

  test("shares a focus-triggered lazy commit delayed after its request", async () => {
    const markup = `
      <h1>Actions</h1>
      ${Array.from({ length: 10 }, (_, index) => `<button id="action-${index}">Action ${index}</button>`).join("")}
      <script>
        document.addEventListener("focusin", () => import("/late-control.mjs"), { once: true });
      </script>`;
    const server = createServer((request, response) => {
      if (request.url === "/late-control.mjs") {
        response.writeHead(200, { "content-type": "text/javascript" });
        response.end(`
          setTimeout(() => {
            const control = document.createElement("button");
            control.id = "late-control";
            control.textContent = "Review";
            control.addEventListener("focus", () => {
              control.insertAdjacentHTML("beforeend", '<span id="late-time" style="display:block;width:32px;white-space:nowrap;font:12px monospace">10:45 am</span>');
            });
            control.addEventListener("blur", () => control.querySelector("#late-time")?.remove());
            document.body.append(control);
          }, 300);
        `);
      } else {
        response.writeHead(200, { "content-type": "text/html" });
        response.end(page(markup));
      }
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const address = server.address();
      assert.ok(address && typeof address !== "string");
      const reports: Report[] = [];
      for (let index = 1; index <= 4; index++) {
        reports.push(await check({
          targets: [`http://127.0.0.1:${address.port}/`], out: dir("clearance-delayed-lazy-share"),
          sizes: [[390, 844]], themes: ["light"], shard: [index, 4], config: { walk: false },
          measured: false, axe: false, chromium, log: quiet,
        }));
      }
      for (const report of reports) {
        const proof = report.stateProofs![0]!.proof;
        const focus = proof.shared.find(({ path }) => JSON.parse(path)[0] === "focus");
        assert.ok(focus && (focus.targets ?? proof.targets).some((target) => target.includes("late-control")),
          `the first focus has settled before ${report.stateShard} records its targets`);
      }
      assert.equal(verifyReportShares(reports), true);
      assert.ok(reports.some((report) => report.findings.some((finding) =>
        finding.rule === "clearance" && finding.element.includes("#late-time") && /focus of button#late-control/.test(finding.state ?? ""))));
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });

  for (const state of ["focus", "hover", "opening"] as const) test(`checks content loaded asynchronously by ${state} before leaving that state`, async () => {
    const markup = `
      <h1>Actions</h1>
      <button id="load-action"${state === "opening" ? ' aria-haspopup="dialog"' : ""}>Load</button>
      ${state === "opening" ? '<dialog id="popup" aria-label="Actions"><button>Ready</button></dialog>' : ""}
      <script>
        document.querySelector("#load-action").addEventListener("${state === "focus" ? "focus" : state === "hover" ? "mouseenter" : "click"}", () => {
          ${state === "opening" ? 'document.querySelector("#popup").showModal();' : ""}
          ${state === "focus" ? `import("/late-state.mjs")` : `fetch("/late-state.mjs").then((response) => response.text()).then((source) => { const script = document.createElement("script"); script.textContent = source; document.body.append(script); })`};
          let frames = 0;
          const release = () => ++frames < 6 ? requestAnimationFrame(release) : fetch("/release");
          requestAnimationFrame(release);
        }, { once: true });
      </script>`;
    const pending = new Set<ServerResponse>();
    let released = false;
    const sendModule = (response: ServerResponse) => {
      pending.delete(response);
      response.writeHead(200, { "content-type": "text/javascript" });
      response.end(`
        const time = document.createElement("span");
        time.id = "async-time";
        time.style.cssText = "display:block;width:32px;white-space:nowrap;font:12px monospace";
        time.textContent = "10:45 am";
        const container = document.querySelector("#popup") ?? document.body;
        container.append(time);
        const later = document.createElement("button");
        later.id = "async-control";
        later.textContent = "Later";
        later.addEventListener("focus", () => {
          const more = time.cloneNode(true);
          more.id = "async-focused-time";
          later.append(more);
        }, { once: true });
        container.append(later);
      `);
    };
    const server = createServer((request, response) => {
      if (request.url === "/late-state.mjs") {
        if (released) sendModule(response);
        else pending.add(response);
      } else if (request.url === "/release") {
        released = true;
        for (const waiting of pending) sendModule(waiting);
        response.end("released");
      } else {
        response.writeHead(200, { "content-type": "text/html" });
        response.end(page(markup));
      }
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const address = server.address();
      assert.ok(address && typeof address !== "string");
      const report = await check({
        targets: [`http://127.0.0.1:${address.port}/`], out: dir(`check-async-${state}`), sizes: [[390, 844]], themes: ["light"],
        config: { walk: state === "opening" }, measured: state === "opening", axe: false, chromium, log: quiet,
      });
      assert.ok(report.findings.some((finding) => finding.rule === "clearance" &&
        finding.state?.startsWith(`${state}${state === "opening" ? "" : " of"} button#load-action`) && finding.element.includes("#async-time")),
      JSON.stringify(report.findings.filter((finding) => finding.rule === "clearance")));
      assert.ok(report.findings.some((finding) => finding.rule === "clearance" &&
        finding.state?.includes("focus of button#async-control") && finding.element.includes("#async-focused-time")),
      JSON.stringify(report.findings.filter((finding) => finding.rule === "clearance")));
    } finally {
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });

  test("checks a focus preview delayed after its request completes", async () => {
    const markup = `
      <h1>Actions</h1>
      <button id="request-preview">Preview</button>
      <script>
        const button = document.querySelector("#request-preview");
        let timer;
        button.addEventListener("focus", async () => {
          const loading = fetch("/preview");
          let frames = 0;
          const release = () => ++frames < 6 ? requestAnimationFrame(release) : fetch("/release");
          requestAnimationFrame(release);
          const response = await loading;
          await response.text();
          timer = setTimeout(() => {
            button.insertAdjacentHTML("beforeend", '<span id="request-time" style="display:block;width:32px;white-space:nowrap;font:12px monospace">10:45 am</span>');
          }, 1200);
        });
        button.addEventListener("blur", () => { clearTimeout(timer); button.querySelector("#request-time")?.remove(); });
      </script>`;
    const pending = new Set<ServerResponse>();
    let released = false;
    const server = createServer((request, response) => {
      if (request.url === "/preview") {
        if (released) response.end("ready");
        else pending.add(response);
      } else if (request.url === "/release") {
        released = true;
        for (const waiting of pending) waiting.end("ready");
        pending.clear();
        response.end("released");
      }
      else {
        response.writeHead(200, { "content-type": "text/html" });
        response.end(page(markup));
      }
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const address = server.address();
      assert.ok(address && typeof address !== "string");
      const report = await check({
        targets: [`http://127.0.0.1:${address.port}/`], out: dir("check-request-preview"), sizes: [[390, 844]], themes: ["light"],
        config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
      });
      assert.ok(report.findings.some((finding) => finding.rule === "clearance" &&
        finding.state?.startsWith("focus of button#request-preview") && finding.element.includes("#request-time")),
      JSON.stringify(report.findings.filter((finding) => finding.rule === "clearance")));
    } finally {
      server.closeAllConnections();
      await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    }
  });

  test("clearance visits a nested row revealed by hovering another row", async () => {
    const markup = `
      <h1>Messages</h1>
      <style>#outer { position:relative; width:220px; height:80px } #inner { display:none; position:absolute; left:0; top:0; width:60px; height:20px } #outer:hover #inner { display:block }</style>
      <div id="outer"><div id="inner"></div></div>
      <script>
        const inner = document.querySelector("#inner");
        inner.addEventListener("mouseenter", () => { inner.innerHTML = '<span id="time" style="display:block;width:32px;white-space:nowrap;font:12px monospace">10:45 am</span>'; });
        inner.addEventListener("mouseleave", () => { inner.textContent = ""; });
      </script>`;
    const folder = site("clearance-nested-row", { "index.html": page(markup) });
    const report = await check({
      targets: [folder], out: dir("clearance-nested-row"), sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
    });
    assert.ok(report.findings.some((finding) => finding.rule === "clearance" && /hover of div#inner.*while hover of div#outer/.test(finding.state ?? "") && /time/.test(finding.element)));
  });

  test("clearance judges a hover transition on a neighboring element at its settled size", async () => {
    const markup = `
      <h1>Messages</h1>
      <style>
        #row { width: 120px; height: 40px; background: #ddd; }
        #time { display: block; width: 32px; white-space: nowrap; font: 0 monospace; transition: font-size 60s linear; }
        #row:hover + #time { font-size: 12px; }
      </style>
      <div id="row">Reveal</div><span id="time">10:45 am</span>`;
    const folder = site("clearance-neighbor-transition", { "index.html": page(markup) });
    const report = await check({
      targets: [folder], out: dir("clearance-neighbor-transition"), sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
    });
    assert.ok(report.findings.some((finding) => finding.rule === "clearance" && /hover of div#row/.test(finding.state ?? "") && /time/.test(finding.element)));
  });

  test("clearance checks text revealed beyond the viewport without losing the hovered row", async () => {
    const markup = `
      <h1>Messages</h1>
      <style>
        #row { width: 120px; height: 40px; background: #ddd; }
        #time { display: block; width: 32px; white-space: nowrap; visibility: hidden; font: 12px monospace; }
        #row:hover ~ #far #time { visibility: visible; }
      </style>
      <div id="row">Reveal</div><div id="far" style="margin-top:1100px"><span id="time">10:45 am</span></div>`;
    const folder = site("clearance-offscreen-state", { "index.html": page(markup) });
    const report = await check({
      targets: [folder], out: dir("clearance-offscreen-state"), sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
    });
    const finding = report.findings.find((entry) => entry.rule === "clearance" && /hover of div#row/.test(entry.state ?? "") && /time/.test(entry.element));
    assert.ok(finding);
    assert.equal(finding.closeUp, undefined);
  });

  test("checks shadow-scale when only a hover or focus shadow changes", async () => {
    const shadows = Array.from({ length: 5 }, (_, i) =>
      `<div style="width:24px;height:24px;margin:12px;box-shadow:0 1px ${i + 1}px #888"></div>`,
    ).join("");
    const markup = `
      <h1>Actions</h1>
      <style>#action { border: 0; } #action:hover, #action:focus-visible { outline: none; box-shadow: 0 1px 9px #888; }</style>
      ${shadows}<button id="action">Action</button>`;
    const folder = site("check-state-shadow", { "index.html": page(markup) });
    const report = await check({
      targets: [folder], out: dir("check-state-shadow"), sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
    });
    for (const state of ["hover", "focus"]) {
      assert.ok(report.findings.some((finding) => finding.rule === "shadow-scale" && finding.state?.startsWith(`${state} of button#action`)), state);
    }
  });

  test("keeps every state of the same type-scale finding with one representative close-up", async () => {
    const sizes = Array.from({ length: 10 }, (_, index) =>
      `<span style="display:block;font-size:${12 + index}px">Size ${index}</span>`,
    ).join("");
    const markup = `
      <style>
        h1, button { font-size:12px }
        #extra-size, #other-size { display:none; position:absolute; top:0; right:0 }
        #extra-size { font-size:30px } #other-size { font-size:32px }
        body:has(#first:hover, #second:hover) #extra-size,
        body:has(#third:hover) #other-size { display:block }
      </style>
      <h1>Actions</h1>${sizes}<span id="extra-size">Extra size</span><span id="other-size">Other size</span>
      <button id="first">First</button><button id="second">Second</button><button id="third">Third</button>`;
    const folder = site("check-state-scale-pictures", { "index.html": page(markup) });
    const out = dir("check-state-scale-pictures");
    const report = await check({
      targets: [folder], out, sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
    });
    const findings = report.findings.filter((finding) => finding.rule === "type-scale" && finding.state);
    for (const id of ["first", "second", "third"]) {
      assert.ok(findings.some((finding) => finding.state?.startsWith(`hover of button#${id}`)), `${id}: ${JSON.stringify(findings)}`);
    }
    assert.equal(findings.filter((finding) => finding.closeUp).length, 2);
    const combined = await merge({ dirs: [out], out: dir("check-state-scale-merged"), chromium });
    const merged = combined.findings.filter((finding) => finding.rule === "type-scale" && finding.state);
    assert.equal(merged.length, findings.length);
    assert.equal(merged.filter((finding) => finding.closeUp).length, 2);
  });

  test("checks a pointer cursor that appears only on hover", async () => {
    const markup = `
      <h1>Actions</h1>
      <style>#fake { width: 120px; height: 40px; } #fake:hover { cursor: pointer; }</style>
      <div id="fake">Not a control</div>`;
    const folder = site("check-state-cursor", { "index.html": page(markup) });
    const report = await check({
      targets: [folder], out: dir("check-state-cursor"), sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
    });
    assert.ok(report.findings.some((finding) => finding.rule === "pointer-not-control" && finding.state?.startsWith("hover of div#fake")));
  });

  test("checks a control that loses keyboard reach without changing its paint", async () => {
    const markup = `
      <h1>Actions</h1>
      <div id="trigger" style="width:120px;height:40px">Hover</div>
      <div id="fake" tabindex="0" style="width:120px;height:40px;cursor:pointer">Action</div>
      <script>
        const trigger = document.querySelector("#trigger"), fake = document.querySelector("#fake");
        trigger.addEventListener("mouseenter", () => { fake.tabIndex = -1; });
        trigger.addEventListener("mouseleave", () => { fake.tabIndex = 0; });
      </script>`;
    const folder = site("check-state-reach", { "index.html": page(markup) });
    const report = await check({
      targets: [folder], out: dir("check-state-reach"), sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
    });
    assert.ok(report.findings.some((finding) => finding.rule === "pointer-not-control" &&
      finding.state?.startsWith("hover of div#trigger") && finding.element.includes("#fake")));
  });

  test("settles an exiting overlay before judging a hover", async () => {
    const markup = `
      <h1>Actions</h1>
      <style>#time:not([hidden]) { display:block;width:32px;white-space:nowrap;font:12px monospace }</style>
      <div id="trigger" style="width:120px;height:40px">Hover<span id="time" hidden>10:45 am</span></div>
      <div id="closing" role="menu" style="position:fixed;bottom:0;left:0;width:180px;height:80px;background:white">Closing</div>
      <script>
        const trigger = document.querySelector("#trigger"), time = document.querySelector("#time"), closing = document.querySelector("#closing");
        trigger.addEventListener("mouseenter", () => {
          time.hidden = false;
          if (closing.isConnected) {
            closing.setAttribute("data-ending-style", "");
            closing.animate([{ transform:"translateY(0)" }, { transform:"translateY(100%)" }], { duration:60000, fill:"forwards" }).finished.then(() => closing.remove());
          }
        });
        trigger.addEventListener("mouseleave", () => { time.hidden = true; });
      </script>`;
    const folder = site("check-exit-before-state", { "index.html": page(markup) });
    const report = await check({
      targets: [folder], out: dir("check-exit-before-state"), sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
    });
    assert.ok(report.findings.some((finding) => finding.rule === "clearance" &&
      finding.state?.startsWith("hover of div#trigger") && finding.element.includes("#time")));
    assert.ok(!report.findings.some((finding) => finding.rule === "panel-off-screen" && finding.state?.startsWith("hover of div#trigger")));
  });

  test("reports an exiting overlay that never settles", async () => {
    const markup = `
      <h1>Actions</h1>
      <div id="trigger" style="width:120px;height:40px">Hover</div>
      <div id="closing" role="menu">Closing</div>
      <script>document.querySelector("#trigger").addEventListener("mouseenter", () => document.querySelector("#closing").setAttribute("data-ending-style", ""));</script>`;
    const folder = site("check-stuck-exit", { "index.html": page(markup) });
    await assert.rejects(check({
      targets: [folder], out: dir("check-stuck-exit"), sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
    }), /an ending overlay did not settle/);
  });

  test("checks a hover's new linked-card dead zone and mounted off-theme content", async () => {
    const linked = `
      <h1>Links</h1>
      <style>#row { position:relative; width:160px; height:80px } #row a::after { content:""; position:absolute; inset:0 } #cover { display:none; position:absolute; inset:0 } #row:hover #cover { display:block }</style>
      <div id="row" data-linked><a id="action" data-stretched-link href="#destination">Open</a><span id="cover"></span></div>`;
    const themed = `
      <h1>Themes</h1>
      <style>:root { --primary:blue } .mounted-ink { color:#ff00ff } #theme-row { width:160px; height:40px }</style>
      <div id="theme-row">Hover</div>
      <script>
        const row = document.querySelector("#theme-row");
        row.addEventListener("mouseenter", () => { const el = document.createElement("span"); el.className = "mounted-ink"; el.textContent = "Ready"; row.append(el); });
        row.addEventListener("mouseleave", () => row.querySelector(".mounted-ink")?.remove());
      </script>`;
    const folder = site("check-state-extra-rules", { "linked.html": page(linked), "theme.html": page(themed) });
    const report = await check({
      targets: [folder], out: dir("check-state-extra-rules"), sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
    });
    assert.ok(report.findings.some((finding) => finding.rule === "linked-card-dead-zone" && finding.state?.startsWith("hover of a#action")));
    assert.ok(report.findings.some((finding) => finding.rule === "off-theme" && finding.state?.startsWith("hover of div#theme-row") && /mounted-ink/.test(finding.detail)));
  });

  test("checks a decision whose selector matches only on hover, even when no style changes", async () => {
    const folder = site("hover-decision", { "index.html": page('<h1>Actions</h1><button id="action">Action</button>') });
    const report = await check({
      targets: [folder], out: dir("hover-decision"), sizes: [[390, 844]], themes: ["light"],
      config: { walk: false, decisions: [{ name: "no hovered action", selector: "#action:hover", count: 0 }] },
      measured: false, axe: false, chromium, log: quiet,
    });
    assert.ok(report.findings.some((finding) => finding.rule === "decision" && finding.state?.startsWith("hover of button#action")));
  });

  test("checks a stylesheet rule inserted on hover for an existing element", async () => {
    const markup = `
      <h1>Styles</h1>
      <style id="dynamic"></style>
      <div id="row" style="width:120px;height:40px"><span class="dynamic-ink">Ready</span></div>
      <script>
        const row = document.querySelector("#row"), sheet = document.querySelector("#dynamic").sheet;
        row.addEventListener("mouseenter", () => sheet.insertRule(".dynamic-ink { color: #ff00ff }", 0));
        row.addEventListener("mouseleave", () => sheet.deleteRule(0));
      </script>`;
    const folder = site("hover-stylesheet", { "index.html": page(markup, '<style>:root { --foreground: #111; --background: #fff; }</style>') });
    const report = await check({
      targets: [folder], out: dir("hover-stylesheet"), sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
    });
    assert.ok(report.findings.some((finding) => finding.rule === "off-theme" && finding.state?.startsWith("hover of div#row") && /dynamic-ink/.test(finding.detail)));
  });

  test("checks a fixed theme value selected by a hover inside :has()", async () => {
    const markup = `
      <h1>Styles</h1>
      <style>#group:has(:hover) #ink { color:#ff00ff }</style>
      <div id="group"><button id="action" type="button">Action</button><span id="ink">Ready</span></div>`;
    const folder = site("hover-has-theme", { "index.html": page(markup, '<style>:root { --foreground: #111; --background: #fff; }</style>') });
    const report = await check({
      targets: [folder], out: dir("hover-has-theme"), sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
    });
    assert.ok(report.findings.some((finding) => finding.rule === "off-theme" && finding.state?.startsWith("hover of button#action") && /:has/.test(finding.detail)));
  });

  test("checks theme changes revealed only on a dark phone", async () => {
    const markup = `
      <h1>Styles</h1>
      <style>.phone-dark-ink { color: #ff00ff } .static-ink { color: #ae16d0 }</style>
      <div id="row" style="width:120px;height:40px"><span id="ink">Ready</span><span class="static-ink">Static</span></div>
      <script>
        const row = document.querySelector("#row"), ink = document.querySelector("#ink");
        row.addEventListener("mouseenter", () => {
          if (innerWidth < 600 && matchMedia("(prefers-color-scheme: dark)").matches) ink.classList.add("phone-dark-ink");
        });
        row.addEventListener("mouseleave", () => ink.classList.remove("phone-dark-ink"));
      </script>`;
    const folder = site("hover-phone-dark", { "index.html": page(markup, '<style>:root { --foreground: #111; --background: #fff; }</style>') });
    const report = await check({
      targets: [folder], out: dir("hover-phone-dark"), sizes: two, themes: ["light", "dark"],
      config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
    });
    assert.ok(report.findings.some((finding) => finding.rule === "off-theme" && finding.width === 390 && finding.theme === "dark" && finding.state?.startsWith("hover of div#row") && /phone-dark-ink/.test(finding.detail)));
    assert.ok(!report.findings.some((finding) => finding.rule === "off-theme" && finding.state && /static-ink/.test(finding.detail)));
  });

  test("checks hover and focus inside a walked popup at both sizes and themes", async () => {
    const markup = `
      <h1>Messages</h1>
      <button id="open" type="button" aria-haspopup="dialog">Open</button>
      <dialog id="popup" aria-label="Messages">
        <div tabindex="-1" autofocus>Messages</div>
        <button id="popup-action" type="button">Message<span id="popup-time">10:45 am</span></button>
        <span id="popup-hidden"></span>
      </dialog>
      <style>
        @keyframes popup-spin { to { transform:rotate(360deg) } }
        #popup-time { display:none; width:32px; white-space:nowrap; font:12px monospace }
        #popup-action:hover #popup-time, #popup-action:focus-visible #popup-time { display:block }
        #popup-hidden { display:block; width:12px; height:12px; opacity:0; animation:popup-spin 1s linear infinite }
      </style>
      <script>document.querySelector("#open").addEventListener("click", () => document.querySelector("#popup").showModal());</script>`;
    const folder = site("hover-walked-popup", { "index.html": page(markup) });
    const report = await check({
      targets: [folder], out: dir("hover-walked-popup"), sizes: two, themes: ["light", "dark"],
      config: { walk: true }, axe: false, chromium, log: quiet,
    });
    for (const width of [390, 1440]) for (const theme of ["light", "dark"]) for (const state of ["hover", "focus"]) {
      assert.ok(report.findings.some((finding) => finding.rule === "clearance" && finding.width === width && finding.theme === theme &&
        finding.state?.includes(`${state} of button#popup-action`) && /popup-time/.test(finding.element)), `${width} ${theme} ${state}`);
    }
    for (const width of [390, 1440]) for (const theme of ["light", "dark"]) {
      assert.ok(report.findings.some((finding) => finding.rule === "hidden-animation" && finding.width === width &&
        finding.theme === theme && finding.state?.startsWith("opening button#open")), `${width} ${theme}`);
    }
    const unwalked = await check({
      targets: [folder], out: dir("unwalked-popup"), sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, axe: false, chromium, log: quiet,
    });
    assert.ok(!unwalked.findings.some((finding) => /popup-action/.test(finding.state ?? "")));
  });

  for (const labelled of [true, false]) test(`keeps a focus-dismissed popup open while checking its controls, ${labelled ? "with" : "without"} aria-controls`, async () => {
    const markup = `
      <h1>Actions</h1>
      <button id="open" type="button" aria-haspopup="menu"${labelled ? ' aria-controls="popup"' : ""}>Open</button>
      <div id="popup" role="menu" aria-label="Actions" hidden>
        <button id="popup-action" type="button">Action<span id="popup-time">10:45 am</span></button>
      </div>
      <style>
        #popup-time { display:none; width:32px; white-space:nowrap; font:12px monospace }
        #popup-action:hover #popup-time, #popup-action:focus-visible #popup-time { display:block }
      </style>
      <script>
        const open = document.querySelector("#open"), popup = document.querySelector("#popup");
        open.addEventListener("click", () => { popup.hidden = false; });
        open.addEventListener("blur", (event) => { if (!popup.contains(event.relatedTarget)) popup.hidden = true; });
      </script>`;
    const folder = site("focus-dismissed-popup", { "index.html": page(markup) });
    const report = await check({
      targets: [folder], out: dir("focus-dismissed-popup"), sizes: [[390, 844]], themes: ["light"],
      config: { walk: true }, axe: false, chromium, log: quiet,
    });
    for (const state of ["hover", "focus"]) {
      assert.ok(report.findings.some((finding) => finding.rule === "clearance" &&
        finding.state?.includes(`${state} of button#popup-action`) && /popup-time/.test(finding.element)), `${state}: ${JSON.stringify(report.findings)}`);
    }
  });

  test("checks the focus indicator of a control revealed by hovering a row", async () => {
    const markup = `
      <h1>Actions</h1>
      <style>
        #row { width: 120px; height: 40px; background: #ddd; }
        #action { display: none; }
        #row:hover #action { display: inline-block; }
        #action:focus-visible { outline: none; }
      </style>
      <div id="row">Reveal <button id="action">Action</button></div>`;
    const folder = site("check-revealed-focus", { "index.html": page(markup) });
    const report = await check({
      targets: [folder], out: dir("check-revealed-focus"), sizes: [[390, 844]], themes: ["light"],
      config: { walk: false }, measured: false, axe: false, chromium, log: quiet,
    });
    assert.ok(report.findings.some((finding) => finding.rule === "focus-ring" && /focus of button#action.*while hover of div#row/.test(finding.state ?? "")));
  });

  test("reports an inset framed surface with the surface-token fix at both sizes and themes", async () => {
    const markup = (fixed: boolean) => `
      <div style="width:340px;height:200px;padding:24px;overflow:hidden;border:1px solid var(--line);background:var(--shell)">
        <div id="card" style="width:220px;height:100px;${fixed ? "" : "border:1px solid var(--line);"}background:var(--card)">A collection</div>
      </div>`;
    const styles = "<style>:root{--shell:#ddd;--card:#fff;--line:#888}.dark{--shell:#202020;--card:#555;--line:#888}</style>";
    const folder = site("inset-frame", {
      "broken.html": page(markup(false), styles),
      "fixed.html": page(markup(true), styles),
    });
    const report = await check({ targets: [folder], out: dir("inset-frame"), sizes: [[390, 844], [1280, 800]], themes: ["light", "dark"], config: { walk: false }, measured: false, axe: false, chromium, log: quiet });
    const findings = report.findings.filter((finding) => finding.rule === "nested-frame");
    assert.equal(findings.length, 4, JSON.stringify(findings));
    assert.ok(findings.every((finding) => finding.page.includes("broken.html") && finding.gated));
    assert.deepEqual(new Set(findings.map(({ width, theme }) => `${width} ${theme}`)), new Set(["390 light", "390 dark", "1280 light", "1280 dark"]));
    assert.ok(findings.every((finding) => /\): .*theme surface tokens/.test(caption(finding))));
    assert.ok(findings.every((finding) => /for mismatched corners, .*radius/.test(caption(finding))));
  });

  test("reports edge findings with their fixes at both sizes and themes", async () => {
    const markup = (fixed: boolean) => `
      <div style="width:340px;height:140px;background:var(--shell)">
        <div id="list" style="width:320px;height:90px;overflow:auto;background:var(${fixed ? "--card" : "--shell"})">
          <div style="height:70px">One note</div><div style="height:70px">Two notes</div>
        </div>
      </div>
      <div style="display:flex;width:340px;height:170px;margin-top:16px">
        <aside id="side" style="box-sizing:border-box;width:160px;background:var(--shell);${fixed ? "" : "border-right:1px solid var(--line)"}">Folders</aside>
        <section id="main" style="width:180px;background:var(--card)">Notes</section>
      </div>`;
    const styles = "<style>:root{--shell:#ddd;--card:#fff;--line:#888}.dark{--shell:#202020;--card:#555;--line:#888}</style>";
    const folder = site("edge-rules", {
      "broken.html": page(markup(false), styles),
      "fixed.html": page(markup(true), styles),
    });
    const report = await check({ targets: [folder], out: dir("edge-rules"), sizes: [[390, 844], [1280, 800]], themes: ["light", "dark"], config: { walk: false }, measured: false, axe: false, chromium, log: quiet });
    for (const rule of ["cut-off-edge", "pane-edge"]) {
      const findings = report.findings.filter((finding) => finding.rule === rule);
      assert.equal(findings.length, 4, JSON.stringify(findings));
      assert.ok(findings.every((finding) => finding.page.includes("broken.html") && finding.gated));
      assert.deepEqual(new Set(findings.map(({ width, theme }) => `${width} ${theme}`)), new Set(["390 light", "390 dark", "1280 light", "1280 dark"]));
      assert.ok(findings.every((finding) => /theme surface tokens|inner border/.test(caption(finding))));
    }
    assert.match(summary(report), /content cut off mid-surface/);
    assert.match(summary(report), /pane edge without a surface step/);
  });

  // Ari's findings of 2026-11-09, each as a fixture page that reproduces it: the check fails on each and passes once it
  // is fixed (each rule's pass page, in the test above).
  test("fails each seed case where a person saw it, with numbers that say why", async () => {
    const pages = ["giant-picture", "cramped-heading", "baked-corner", "jank", "type-scale"].map((rule) => `${rule}-fail.html`);
    const folder = site("seeds", Object.fromEntries(pages.map((file) => [file, readFileSync(join(fixtures, file), "utf8")])));
    for (const file of ["picture-960.png", "picture-160.png"]) copyFileSync(join(fixtures, file), join(folder, file));
    const result = await check({ targets: [folder], out: dir("seeds"), sizes: two, themes: ["light"], chromium, log: quiet });
    const of = (rule: string) => result.findings.filter((f) => f.rule === rule);
    // mendelow.me's giant photo: a banner leading a work entry fails on a laptop, not on a phone, where it is small.
    assert.deepEqual(of("giant-picture").map((f) => `${f.width} ${f.element}`), ['1440 img "A scene of a workshop at dawn" in article.card "Ouro UI"']);
    assert.match(of("giant-picture")[0]!.detail, /^the picture is \d+×\d+, \d+% of its item's height and [\d.]+ times its words'$/);
    // Ouro MD's header: the title row 6px under the hero art.
    assert.deepEqual(of("cramped-heading").map((f) => f.detail), ["6px below img.hero; a 48px heading needs 24px", "6px below img.hero; a 48px heading needs 24px"]);
    // Ouro MD's recording: the window's own dark corners inside the page's rounded frame.
    assert.ok(of("baked-corner").length > 0 && of("baked-corner").every((f) => /^the (top left|top right|bottom left|bottom right)(, (top right|bottom left|bottom right))+ corners draw a colour/.test(f.detail)), JSON.stringify(of("baked-corner")));
    // The plan map's jank: walked at one size and theme, each step three times.
    const jank = of("jank");
    assert.deepEqual(jank.map((f) => `${f.width} ${f.element}`).sort(), ['1440 hovering a#growing "Grows on hover"', '1440 hovering a#thrash "Measures every card on hover"', '1440 opening and closing button#open "Show the plan"']);
    assert.match(jank.find((f) => f.element.includes("thrash"))!.detail, /it forced \d+ layouts in its best run \(keep to 50\)/);
    assert.match(jank.find((f) => f.element.includes("growing"))!.detail, /it moved the page by a layout shift of [\d.]+ in its best run \(keep to 0.01\)/);
    const slow = jank.find((f) => f.element.includes("open"))!;
    assert.match(slow.detail, /^its longest frame took \d+ ms \(median of 3; budget 250 ms\)$/);
    assert.ok(slow.value! > BUDGETS.jank && slow.budget === BUDGETS.jank && slow.unit === "ms" && slow.samples!.length === 3, slow.detail);
    assert.ok(jank.every((f) => f.closeUp));
    // Refactoring UI's limited type scale: eleven sizes and five weights.
    assert.deepEqual(of("type-scale").map((f) => f.element), ["the page's text sizes", "the page's font weights", "the page's text sizes", "the page's font weights"]);
    // The walk is off with walk: false, and with the measured rules.
    const quietly = await check({ targets: [folder], out: dir("unwalked"), sizes: [[1440, 900]], themes: ["light"], config: { walk: false }, chromium, log: quiet });
    assert.deepEqual(quietly.findings.filter((f) => f.rule === "jank"), []);
  });

  test("cramped-heading: a closed details' hidden children count as no box above a heading", async () => {
    const block = `<code style="display:block;height:48px;background:#ddd">verify:testExists(a)</code>`;
    const folder = site("closed-details", {
      "closed.html": page(`<ul style="margin:0;padding:0"><li><details><summary>Checks</summary>${block}</details></li></ul><h2 style="margin:60px 0 0;font-size:25px">Pin a version</h2>`, ""),
    });
    const result = await check({ targets: [folder], out: dir("closed-details"), sizes: [[1440, 900]], themes: ["light"], chromium, log: quiet });
    assert.deepEqual(result.findings.filter((f) => f.rule === "cramped-heading"), []);
  });

  test("cramped-heading: an aria-hidden layer that takes no presses is no box above a heading", async () => {
    const folder = site("decoration", {
      "overlay.html": page(`<div><span aria-hidden="true" style="display:block;height:60px;pointer-events:none;box-shadow:0 0 0 6px #ddd"></span><h2 style="margin:0;font-size:25px">Notes</h2><p>Words under it.</p></div>`, ""),
    });
    const result = await check({ targets: [folder], out: dir("decoration"), sizes: [[1440, 900]], themes: ["light"], chromium, log: quiet });
    assert.deepEqual(result.findings.filter((f) => f.rule === "cramped-heading"), []);
  });

  test("giant-text: mendelow.me's root type, grown with the screen to 24px, fails on a 4K display and not on a laptop, and ouro-base's 125% step passes", async () => {
    const words = "<p>Selected work, from the timeline to the tea. Each piece sits under a rule and reads top to bottom.</p><p>The words are the page's running text, drawn at the body size the root sets.</p>";
    const style = (root: string) => `<style>main{max-width:36rem;margin:0 auto}body{font-size:1.125rem}h1{font-size:4rem;line-height:1}${root}</style>`;
    const folder = site("giant-text", {
      "grown.html": page(`<h1>Ari</h1>${words}`, style("@media (min-width: 1600px) { html { font-size: min(calc(0.45vw + 8.8px), 24px); } }")),
      "stepped.html": page(`<h1>Ari</h1>${words}`, style("@media (width >= 150rem) { html { font-size: 112.5%; } } @media (width >= 200rem) { html { font-size: 125%; } }")),
    });
    const result = await check({ targets: [folder], out: dir("giant-text"), sizes: [[1440, 900], [3840, 2160]], themes: ["light"], chromium, log: quiet });
    const giant = result.findings.filter((f) => f.rule === "giant-text");
    assert.deepEqual(giant.map((f) => `${f.page} ${f.width} ${f.element}`), ["/grown.html 3840 the page's running text"]);
    assert.match(giant[0]!.detail, /^most of it is drawn at 27px \(\d+ characters\); keep reading text to 24px or under at every screen size$/);
  });

  test("giant-text counts no emoji: a picker's grid drawn large on a 4K display is no running text (#2363)", async () => {
    const grid = Array.from({ length: 80 }, () => `<button type="button" aria-label="Thumbs up">\u{1F44D}\u{1F3FD}</button>`).join("");
    const head = `<style>main{max-width:36rem;margin:0 auto}button{font-size:1.5rem;border:0;background:none;padding:4px}@media (width >= 150rem) { html { font-size: 112.5%; } }</style>`;
    const folder = site("giant-emoji", { "picker.html": page(`<h1>Pick a reaction</h1><p>Choose a skin tone first.</p><div>${grid}</div>`, head) });
    const result = await check({ targets: [folder], out: dir("giant-emoji"), sizes: [[3840, 2160]], themes: ["light"], chromium, log: quiet });
    assert.deepEqual(result.findings.filter((f) => f.rule === "giant-text"), []);
  });

  test("dark-miss leaves a fill from a token the theme gives a dark value, as nova's near-white primary, and still finds one with no dark value (#2363)", async () => {
    const bubble = (fill: string) => `<p>The page is dark.</p><div class="bubble" style="padding:16px;border-radius:12px;color:#171717;background:${fill}">Perfect, thank you both.</div>`;
    // shadcn's way: a .dark class the app sets from the scheme, and Tailwind's bg-primary reading --color-primary, which reads --primary.
    const classTheme = `<style>:root{--background:#ffffff;--primary:#171717;--color-primary:var(--primary)}.dark{--background:#0a0a0a;--primary:#e5e5e5}body{background:var(--background);color:#fafafa}.bg-primary{background-color:var(--color-primary)}</style><script>document.documentElement.classList.toggle("dark", matchMedia("(prefers-color-scheme: dark)").matches)</script>`;
    const mediaTheme = `<style>:root{--background:#ffffff;--card:#eeeeee;--primary:#171717}@media (prefers-color-scheme: dark){:root{--background:#0a0a0a;--primary:#e5e5e5}}body{background:var(--background);color:#fafafa}</style>`;
    const folder = site("dark-tokens", {
      "class.html": page(`<p>The page is dark.</p><div class="bg-primary" style="padding:16px;border-radius:12px;color:#171717">Perfect, thank you both.</div>`, classTheme),
      "media.html": page(bubble("var(--primary)"), mediaTheme),
      "light-only-token.html": page(bubble("var(--card)"), mediaTheme),
      "literal.html": page(bubble("#e5e5e5"), mediaTheme),
    });
    const result = await check({ targets: [folder], out: dir("dark-tokens"), sizes: [[1440, 900]], themes: ["dark"], chromium, log: quiet });
    const misses = result.findings.filter((f) => f.rule === "dark-miss").map((f) => f.page).sort();
    assert.deepEqual(misses, ["/light-only-token.html", "/literal.html"]);
  });

  test("judges jank only on a step's full runs: a covered target that returns is waited for, and one that never returns skips the step", async () => {
    // A button whose first click alone takes 400 ms; the veil covers it after that click, for 1200 ms or for good.
    const plan = (veil: string) => page(`<button id="open" type="button" aria-expanded="false">Show the plan</button><div id="panel" hidden>The plan.</div><div style="height:1200px"></div><script>const open = document.getElementById("open"); let clicks = 0; open.addEventListener("click", () => { clicks++; if (clicks === 1) { const start = performance.now(); while (performance.now() - start < 400); ${veil} } const shown = open.getAttribute("aria-expanded") === "true"; open.setAttribute("aria-expanded", String(!shown)); document.getElementById("panel").hidden = shown; });</script>`);
    const cover = `const veil = document.createElement("div"); veil.style.cssText = "position:fixed;inset:0;z-index:9"; document.body.append(veil);`;
    const slow = page(`<button id="open" type="button" aria-expanded="false">Show the plan</button><div id="panel" hidden>The plan.</div><div style="height:1200px"></div><script>const open = document.getElementById("open"); open.addEventListener("click", () => { const start = performance.now(); while (performance.now() - start < 400); const shown = open.getAttribute("aria-expanded") === "true"; open.setAttribute("aria-expanded", String(!shown)); document.getElementById("panel").hidden = shown; });</script>`);
    const folder = site("full-runs", {
      "slow.html": slow,
      "veiled.html": plan(`${cover} setTimeout(() => veil.remove(), 1200);`),
      "buried.html": plan(cover),
    });
    const result = await check({ targets: [folder], out: dir("full-runs"), sizes: [[1440, 900]], themes: ["light"], chromium, log: quiet });
    const jank = result.findings.filter((f) => f.rule === "jank");
    assert.deepEqual(jank.map((f) => `${f.page} ${f.element}`), ['/slow.html opening and closing button#open "Show the plan"']);
    assert.equal(jank[0]!.samples!.length, 3);
    assert.ok(jank[0]!.samples!.every((ms) => ms > BUDGETS.jank), JSON.stringify(jank[0]!.samples));
  });

  test("https: a site moves http:// to https:// with a 301 and asks for HSTS for a year, and so does its www. name", async () => {
    const calls: string[] = [];
    // A stand-in for the web: each address answers with a status and headers, or throws as fetch does when a name
    // doesn't resolve or a certificate fails.
    const web = (answers: Record<string, [number, Record<string, string>] | Error>) =>
      (async (url: string | URL | Request) => {
        calls.push(String(url));
        const answer = answers[String(url)];
        if (answer === undefined) throw Object.assign(new TypeError("fetch failed"), { cause: new Error("getaddrinfo ENOTFOUND") });
        if (answer instanceof Error) throw answer;
        return new Response(null, { status: answer[0], headers: answer[1] });
      }) as typeof fetch;
    const year = { "strict-transport-security": "max-age=31536000; includeSubDomains" };
    assert.deepEqual(await transportIssues("127.0.0.1:5173", web({})), []);
    assert.deepEqual(await transportIssues("app.localhost", web({})), []);
    assert.deepEqual(calls, []);
    const good = web({
      "http://good.test/": [301, { location: "https://good.test/" }],
      "https://good.test/": [200, year],
      "http://www.good.test/": [308, { location: "https://good.test/" }],
      "https://www.good.test/": [301, { location: "https://good.test/" }],
    });
    assert.deepEqual(await transportIssues("good.test", good), []);
    const bad = web({
      "http://bad.test/": [200, {}],
      "https://bad.test/": [200, {}],
      "http://www.bad.test/": [301, { location: "http://bad.test" }],
      "https://www.bad.test/": Object.assign(new TypeError("fetch failed"), { cause: new Error("certificate has expired") }),
    });
    assert.deepEqual(await transportIssues("bad.test", bad), [
      { element: "http://bad.test/", detail: "answers 200 over plain HTTP instead of moving to https://" },
      { element: "https://bad.test/", detail: "sends no Strict-Transport-Security" },
      { element: "http://www.bad.test/", detail: "moves to http://bad.test with 301, not to https:// with a 301" },
      { element: "https://www.bad.test/", detail: "does not answer over HTTPS: Error: certificate has expired" },
    ]);
    // A www. site's twin is its bare name; a site that doesn't listen on http:// serves nothing over it; a subdomain has
    // no twin.
    calls.length = 0;
    const short = web({ "http://short.test/": [302, {}], "https://www.short.test/": [200, { "strict-transport-security": "max-age=300" }], "https://ui.short.test/": new Error("refused") });
    assert.deepEqual(await transportIssues("www.short.test", short), [
      { element: "https://www.short.test/", detail: "Strict-Transport-Security max-age=300, under a year" },
      { element: "http://short.test/", detail: "moves to nowhere with 302, not to https:// with a 301" },
      { element: "https://short.test/", detail: "does not answer over HTTPS: Error: getaddrinfo ENOTFOUND" },
    ]);
    calls.length = 0;
    assert.deepEqual(await transportIssues("ui.short.test", short), [{ element: "https://ui.short.test/", detail: "does not answer over HTTPS: refused" }]);
    assert.deepEqual(calls, ["http://ui.short.test/", "https://ui.short.test/"]);

    // In a run: once a site, at the first size and theme, in the first shard only, gated as any finding is.
    const out = dir("https");
    const result = await check({ targets: ["https://bad.test/"], out, sizes: two, themes: ["dark", "light"], fetch: bad, chromium, log: quiet });
    assert.deepEqual(result.findings.filter((f) => f.rule === "https").map((f) => `${f.site} ${f.width}x${f.height} ${f.theme} ${f.element}`), [
      "bad.test 390x844 dark http://bad.test/",
      "bad.test 390x844 dark https://bad.test/",
      "bad.test 390x844 dark http://www.bad.test/",
      "bad.test 390x844 dark https://www.bad.test/",
    ]);
    assert.ok(result.findings.filter((f) => f.rule === "https").every((f) => f.gated && !f.closeUp));
    assert.match(summary(JSON.parse(readFileSync(join(out, "report.json"), "utf8")) as Report), /no HTTPS/);
    const second = await check({ targets: ["https://bad.test/"], out: dir("https-2"), sizes: two, themes: ["light"], shard: [2, 2], fetch: bad, chromium, log: quiet });
    assert.deepEqual(second.findings.filter((f) => f.rule === "https"), []);
    const waived = await check({ targets: ["https://bad.test/"], out: dir("https-3"), sizes: [[390, 844]], themes: ["light"], fetch: bad, config: { waive: { "/": { https: "a staging site" } } }, chromium, log: quiet });
    assert.ok(waived.findings.some((f) => f.rule === "https") && waived.gated.every((f) => f.rule !== "https"));
  });
});
