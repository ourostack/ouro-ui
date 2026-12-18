import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { chromeFindings, chromeMeasures, type ChromeMeasure } from "../feel/checks/chrome/index.ts";
import { knownChrome } from "../feel/checks/chrome/known.ts";
import { sliced } from "./slice.ts";
import { cleanupStories, renderStory, selectedStories, settle, stories } from "./stories.tsx";

// Ouro Feel's chrome measures: pane edges that disagree, a surface inside a surface, a label nearer another control's
// icon than its own, sibling surfaces with different elevation, a generic title and a badge that sits differently from its
// siblings (feel/checks/chrome/). Each reads 0 when the page is clean. Each CI browser shard checks its own slice of the
// stories (test/slice.ts), so each story checks its own known findings: one that no longer shows fails that story.

describe("chrome measures in every story", () => {
  beforeEach(async () => {
    await page.viewport(1280, 800);
  });
  afterEach(cleanupStories);

  it.each(sliced(selectedStories, "feel: chrome craft"))("$id has no chrome finding", async ({ id, Story }) => {
    await renderStory(Story);
    await settle();
    const problems: string[] = [];
    const known = knownChrome.filter((entry) => entry.story === id);
    const findings: Record<string, { element: string; measurements: unknown }[]> = chromeFindings();
    for (const [measure, list] of Object.entries(findings)) {
      if (list.length === 0) continue;
      if (!known.some((entry) => entry.measure === measure)) problems.push(`${measure}: ${list.map((item) => `${item.element} ${JSON.stringify(item.measurements)}`).join("; ")}`);
    }
    for (const entry of known) if (!findings[entry.measure]?.length) problems.push(`a known finding that no longer shows: remove ${id} / ${entry.measure} from feel/checks/chrome/known.ts`);
    expect(problems.join("\n")).toBe("");
  });

  it("names only stories that exist", () => {
    const ids = stories.map((entry) => entry.id);
    for (const { story: id, measure } of knownChrome) expect(ids, `${id} (${measure})`).toContain(id);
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

  it("passes badges placed the same on siblings", () => {
    const avatar = `<span data-ouro="avatar" style="position:relative;display:inline-block;width:40px;height:40px"><span data-ouro-avatar-presence="" style="position:absolute;right:0;bottom:0;width:10px;height:10px;background:green"></span></span>`;
    mount(`<div>${avatar}${avatar}</div>`);
    expect(chromeMeasures().badgeInconsistent).toBe(0);
  });

  it("faults an opaque top shelf with no visual separator above a scrollable pane", () => {
    mount(`<div style="display:flex;flex-direction:column;width:360px;height:300px;background:#fff"><div style="height:48px;flex-shrink:0;background:#fff;padding:12px">Design review</div><div style="flex:1;min-height:0;overflow-y:auto;background:#fff"><div style="height:600px">Thread body</div></div></div>`);
    expect(only("opaqueScrollShelf")).toBe(1);
  });

  it("faults a top chrome strip pushing floating glass header pills down", () => {
    mount(`<div style="display:flex;flex-direction:column;width:360px;height:300px;background:#fff"><div style="height:48px;flex-shrink:0;background:#fff;border-bottom:1px solid #d4d4d8;padding:12px">Sidebar bar</div><div style="position:relative;flex:1;min-height:0"><header style="position:absolute;inset:0 0 auto 0;display:flex;padding:12px"><div style="height:44px;padding:0 16px;border-radius:9999px;backdrop-filter:blur(24px);-webkit-backdrop-filter:blur(24px);background:rgba(255,255,255,.72)">Design review</div></header><div style="height:100%;overflow-y:auto;background:#fff"><div style="height:600px">Thread body</div></div></div></div>`);
    expect(only("opaqueScrollShelf")).toBe(1);
  });

  it("passes separated shelves and unpushed floating glass pills over a full-bleed scrollport", () => {
    mount(`<div style="display:flex;flex-direction:column;width:360px;height:300px;background:#fff"><div style="height:48px;flex-shrink:0;background:#fff;border-bottom:1px solid #d4d4d8;padding:12px">Toolbar</div><div style="flex:1;min-height:0;overflow-y:auto;background:#fff"><div style="height:600px">Thread body</div></div></div>`);
    expect(chromeMeasures().opaqueScrollShelf).toBe(0);
    document.body.replaceChildren();
    mount(`<div style="position:relative;width:360px;height:300px;background:#fff"><header style="position:absolute;inset:0 0 auto 0;display:flex;padding:12px"><div style="height:44px;padding:0 16px;border-radius:9999px;backdrop-filter:blur(24px);-webkit-backdrop-filter:blur(24px);background:rgba(255,255,255,.72)">Design review</div></header><div style="height:100%;overflow-y:auto;background:#fff"><div style="height:600px">Thread body</div></div></div>`);
    expect(chromeMeasures().opaqueScrollShelf).toBe(0);
  });

  it("faults an empty avatar gutter in an avatarless message list and passes symmetric avatarless rows", () => {
    mount(`<div data-ouro="message-list" style="width:480px;height:220px"><div data-ouro-message-list-scroller="" style="height:100%;overflow-y:auto"><div data-ouro-message-list-content="" style="padding:16px;display:flex;flex-direction:column;gap:12px"><article data-ouro="message" data-role="assistant" data-variant="chat" style="display:flex;gap:8px"><span data-ouro-message-gutter="" style="display:flex;width:32px;flex-shrink:0"></span><div data-ouro-message-content="" style="padding:8px 12px;background:#eee">Incoming</div></article><article data-ouro="message" data-role="user" data-variant="chat" style="display:flex;flex-direction:row-reverse"><div data-ouro-message-content="" style="padding:8px 12px;background:#06c;color:#fff">Outgoing</div></article></div></div></div>`);
    expect(only("ghostAvatarGutter")).toBe(1);
    document.body.replaceChildren();
    mount(`<div data-ouro="message-list" style="width:480px;height:220px"><div data-ouro-message-list-scroller="" style="height:100%;overflow-y:auto"><div data-ouro-message-list-content="" style="padding:16px;display:flex;flex-direction:column;gap:12px"><article data-ouro="message" data-role="assistant" data-variant="chat" style="display:flex"><div data-ouro-message-content="" style="padding:8px 12px;background:#eee">Incoming</div></article><article data-ouro="message" data-role="user" data-variant="chat" style="display:flex;flex-direction:row-reverse"><div data-ouro-message-content="" style="padding:8px 12px;background:#06c;color:#fff">Outgoing</div></article></div></div></div>`);
    expect(chromeMeasures().ghostAvatarGutter).toBe(0);
  });

  it("faults a floating composer forming an edge tangent with the stream and passes one inset symmetrically", () => {
    mount(`<div style="position:relative;width:520px;height:280px"><div data-ouro="message-list" style="height:100%"><div data-ouro-message-list-scroller="" style="height:100%;overflow-y:auto"><div data-ouro-message-list-content="" style="padding:16px 16px 88px;display:flex;flex-direction:column;gap:12px"><article data-ouro="message" data-role="assistant" data-variant="chat" style="display:flex"><div data-ouro-message-content="" style="padding:8px 12px;background:#eee">Incoming</div></article><article data-ouro="message" data-role="user" data-variant="chat" style="display:flex;flex-direction:row-reverse"><div data-ouro-message-content="" style="padding:8px 12px;background:#06c;color:#fff">Outgoing</div></article></div></div></div><div style="position:absolute;left:16px;right:16px;bottom:12px"><div data-ouro-composer-frame="" style="height:44px;border:1px solid #ccc;border-radius:16px;background:#fff"></div></div></div>`);
    expect(only("floatingPlaneTangent")).toBe(1);
    document.body.replaceChildren();
    mount(`<div style="position:relative;width:520px;height:280px"><div data-ouro="message-list" style="height:100%"><div data-ouro-message-list-scroller="" style="height:100%;overflow-y:auto"><div data-ouro-message-list-content="" style="padding:16px 16px 88px;display:flex;flex-direction:column;gap:12px"><article data-ouro="message" data-role="assistant" data-variant="chat" style="display:flex"><div data-ouro-message-content="" style="padding:8px 12px;background:#eee">Incoming</div></article><article data-ouro="message" data-role="user" data-variant="chat" style="display:flex;flex-direction:row-reverse"><div data-ouro-message-content="" style="padding:8px 12px;background:#06c;color:#fff">Outgoing</div></article></div></div></div><div style="position:absolute;left:32px;right:32px;bottom:12px"><div data-ouro-composer-frame="" style="height:44px;border:1px solid #ccc;border-radius:16px;background:#fff"></div></div></div>`);
    expect(chromeMeasures().floatingPlaneTangent).toBe(0);
  });
});
