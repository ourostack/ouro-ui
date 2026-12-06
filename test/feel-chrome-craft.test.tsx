import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { chromeFindings, chromeMeasures, type ChromeMeasure } from "../feel/checks/chrome/index.ts";
import { knownChrome } from "../feel/checks/chrome/known.ts";
import { cleanupStories, renderStory, selectedStories, settle } from "./stories.tsx";

// Ouro Feel's chrome measures: pane edges that disagree, a surface inside a surface, a label nearer another control's
// icon than its own, sibling surfaces with different elevation, a generic title, a banner that stacks its one action under text with room beside it, a badge that sits differently from its
// siblings (feel/checks/chrome/). Each reads 0 when the page is clean.

const found = new Set<string>();

describe("chrome measures in every story", () => {
  beforeEach(async () => {
    await page.viewport(1280, 800);
  });
  afterEach(cleanupStories);

  it.each(selectedStories)("$id has no chrome finding", async ({ id, Story }) => {
    await renderStory(Story);
    await settle();
    const problems: string[] = [];
    for (const [measure, list] of Object.entries(chromeFindings())) {
      if (list.length === 0) continue;
      if (knownChrome.some((entry) => entry.story === id && entry.measure === measure)) found.add(`${id}|${measure}`);
      else problems.push(`${measure}: ${list.map((item) => `${item.element} ${JSON.stringify(item.measurements)}`).join("; ")}`);
    }
    expect(problems.join("\n")).toBe("");
  });

  it("lists no known finding that no story shows any more", () => {
    if (selectedStories.length < 100) return;
    expect(knownChrome.filter((entry) => !found.has(`${entry.story}|${entry.measure}`)).map((entry) => `${entry.story} / ${entry.measure}`)).toEqual([]);
  });

  it("gives every known finding an open issue and a reason", () => {
    for (const entry of knownChrome) {
      expect(entry.issue).toBeGreaterThan(0);
      expect(entry.reason.trim()).not.toBe("");
    }
  });
});

describe("chrome measures prove they can fail", () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  function mount(html: string): void {
    const host = document.createElement("div");
    host.innerHTML = html;
    document.body.append(host);
  }

  const surface = "border:1px solid #888;border-radius:var(--radius-ouro-lg);background:#fff;";
  const flat = "border:1px solid #888;border-radius:var(--radius-ouro-lg) 0 0 var(--radius-ouro-lg);background:#fff;";
  const raised = "box-shadow:0 4px 8px rgba(0,0,0,.4);";
  const only = (measure: ChromeMeasure) => {
    const counts = chromeMeasures();
    return Object.entries(counts).filter(([name, count]) => count > 0 && name !== measure).length === 0 ? counts[measure] : -1;
  };

  it("reads every measure as 0 on a clean page", () => {
    mount(`<div style="display:flex;gap:8px;align-items:stretch"><section style="${surface}width:200px;height:120px"><h2>Quarterly plan</h2></section><section style="${surface}width:200px;height:120px"><h2>Budget</h2></section></div>`);
    expect(Object.values(chromeMeasures())).toEqual(Array(Object.keys(chromeMeasures()).length).fill(0));
  });

  it("faults panes side by side whose top edges differ", () => {
    mount(`<div style="display:flex;gap:4px;align-items:flex-start"><section style="${surface}width:200px;height:120px"></section><section style="${surface}width:200px;height:120px;margin-top:12px"></section></div>`);
    expect(only("paneEdgeMismatch")).toBe(1);
  });

  it("faults panes that meet with a square edge against a round one", () => {
    mount(`<div style="display:flex"><section style="${flat}width:200px;height:120px"></section><section style="${surface}width:200px;height:120px"></section></div>`);
    expect(chromeMeasures().paneEdgeMismatch).toBeGreaterThan(0);
  });

  it("faults a surface with a surface directly inside it", () => {
    mount(`<section style="${surface}padding:4px;width:300px"><article style="${surface}height:60px"><p>Inner</p></article></section>`);
    expect(chromeMeasures().nestedSurface).toBeGreaterThan(0);
  });

  it("faults a label that sits nearer another control's icon than its own control", () => {
    mount(`<div style="position:relative;width:400px;height:200px"><button id="away" style="position:absolute;left:300px;top:0;width:40px;height:30px"><svg width="16" height="16"></svg></button><label for="f" style="position:absolute;left:0;top:100px">Name</label><input id="f" style="position:absolute;left:150px;top:100px"/><button style="position:absolute;left:0;top:70px;width:40px;height:30px"><svg width="16" height="16"></svg></button></div>`);
    expect(chromeMeasures().labelGrouping).toBeGreaterThan(0);
  });

  it("faults sibling surfaces where only one is raised", () => {
    mount(`<div style="display:flex;gap:8px"><section style="${surface}${raised}width:200px;height:120px"></section><section style="${surface}width:200px;height:120px"></section></div>`);
    expect(chromeMeasures().elevationMismatch).toBeGreaterThan(0);
  });

  it("faults a title that names a kind of thing and not the thing", () => {
    mount("<h2>Untitled</h2>");
    expect(only("genericTitle")).toBe(1);
  });

  it("faults badges that sit differently on siblings", () => {
    const avatar = (right: number) => `<span data-ouro="avatar" style="position:relative;display:inline-block;width:40px;height:40px"><span data-ouro-avatar-presence="" style="position:absolute;right:${right}px;bottom:0;width:10px;height:10px;background:green"></span></span>`;
    mount(`<div>${avatar(0)}${avatar(8)}</div>`);
    expect(only("badgeInconsistent")).toBe(1);
  });

  it("faults a banner that stacks its one action under text with room beside it, and passes one row", () => {
    const banner = (direction: string) => `<div role="alert" style="${surface}padding:16px;width:600px;display:flex;flex-direction:${direction};gap:12px"><p style="margin:0">You're signed out of Teams. Sign in to keep messages in sync.</p><button style="align-self:flex-start">Sign in</button></div>`;
    mount(banner("column"));
    expect(only("stackedAction")).toBe(1);
    document.body.replaceChildren();
    mount(banner("row"));
    expect(chromeMeasures().stackedAction).toBe(0);
  });

  it("passes a banner whose action wraps under text because the row is narrow", () => {
    mount(`<div role="alert" style="${surface}padding:16px;width:260px;display:flex;flex-direction:column;gap:12px"><p style="margin:0">You're signed out of Teams. Sign in to keep messages in sync.</p><button style="align-self:flex-start">Sign in</button></div>`);
    expect(chromeMeasures().stackedAction).toBe(0);
  });

  it("faults a status surface much taller than its content, and passes one fitted to it", () => {
    mount(`<div role="status" style="${surface}padding:16px;width:600px;height:240px"><p style="margin:0">Nothing here yet.</p></div>`);
    expect(only("containerFit")).toBe(1);
    document.body.replaceChildren();
    mount(`<div role="status" style="${surface}padding:16px;width:600px"><p style="margin:0">Nothing here yet.</p></div>`);
    expect(chromeMeasures().containerFit).toBe(0);
  });

  it("passes badges placed the same on siblings", () => {
    const avatar = `<span data-ouro="avatar" style="position:relative;display:inline-block;width:40px;height:40px"><span data-ouro-avatar-presence="" style="position:absolute;right:0;bottom:0;width:10px;height:10px;background:green"></span></span>`;
    mount(`<div>${avatar}${avatar}</div>`);
    expect(chromeMeasures().badgeInconsistent).toBe(0);
  });
});
