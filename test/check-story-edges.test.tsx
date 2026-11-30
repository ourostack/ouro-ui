import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, server, userEvent } from "vitest/browser";
import { findLayoutIssues } from "@/registry/ouro/check/layout-check";
import { findOverlaps } from "@/registry/ouro/check/overlap-check";
import { releaseStateFindings } from "@/registry/ouro/check/state-check";
import { knownFindings, knownFor } from "./check-known.ts";
import { checkStory, stopStoryCheck } from "./check-story.ts";
import { sweepStoryCheck } from "./check-sweep.ts";
import { parkPointer, storyScanTimeout } from "./story-axe.ts";
import { cleanupStories, renderStoryPage, setScheme, settle, stories } from "./stories.tsx";
import { applyThemeFixture } from "./theme-fixtures.ts";

beforeEach(async () => {
  await commands.emulateMedia({ reducedMotion: "no-preference" });
});
afterEach(async () => {
  await stopStoryCheck();
  await cleanupStories();
  await parkPointer();
});

describe("stories pass Ouro check's rules", () => {
  it.each([
    ["combined", "all", true],
    ["separate with a rest baseline", "states", true],
    ["separate without a rest baseline", "states", false],
  ] as const)("checks the initial menu before background focus can close it: %s", async (_label, mode, restBaseline) => {
    await page.viewport(390, 844);
    setScheme("dark");
    const Story = () => {
      const [open, setOpen] = useState(true);
      return (
        <>
          <style>{`
            #initial-menu-row { display:flex; align-items:center }
            #initial-menu-time { display:block; width:32px; white-space:nowrap; visibility:hidden; font:12px/20px monospace }
            #initial-menu-row:hover #initial-menu-time,
            #initial-menu-action:focus ~ #initial-menu-row #initial-menu-time { visibility:visible }
            #initial-menu-bubble { width:80px; height:32px; background:gray }
          `}</style>
          <button onFocus={() => setOpen(false)}>Outside</button>
          {open && (
            <div role="menu" id="initial-menu">
              <button id="initial-menu-action" role="menuitem">Inspect</button>
              <div id="initial-menu-row"><span id="initial-menu-time">10:45 am</span><div id="initial-menu-bubble" /></div>
            </div>
          )}
        </>
      );
    };
    const findings = await checkStory(Story, "padded", undefined, mode, undefined, restBaseline);
    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(findings).toEqual(expect.arrayContaining([
      expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^focus of button#initial-menu-action/), element: expect.stringMatching(/initial-menu-time/) }),
      expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^hover of div#initial-menu-row/), element: expect.stringMatching(/initial-menu-time/) }),
    ]));
  }, storyScanTimeout);

  it("does not focus controls at rest again in a separate state sweep", async () => {
    if (server.browser !== "chromium") return;
    let unmarkedFocus = 0;
    const Story = () => (
      <button onFocus={(event) => {
        if (!event.currentTarget.getAttribute("data-ouro-check-ref")?.split(/\s+/).some((ref) => /^v\d+$/.test(ref))) unmarkedFocus++;
      }}>
        Inspect
      </button>
    );
    await sweepStoryCheck({
      id: "Fixture/SeparateStates",
      Story,
      sizes: [[390, 844]],
      schemes: ["light"],
      known: [],
      restore: [390, 844],
      mode: "states",
    });
    expect(unmarkedFocus).toBe(0);
  }, storyScanTimeout);

  it("compares a known rest finding exactly before reporting state findings", async () => {
    if (server.browser !== "chromium") return;
    const Story = () => (
      <>
        <style>{`
          #baseline-row { display:flex; align-items:center }
          #baseline-time { display:block; width:32px; white-space:nowrap; font:12px/20px monospace }
          #baseline-bubble { width:80px; height:32px; background:gray }
          #baseline-bubble:hover { background:#666 }
        `}</style>
        <div id="baseline-row"><span id="baseline-time">10:45 am</span><div id="baseline-bubble" /></div>
      </>
    );
    const rest = await checkStory(Story, "padded", undefined, "rest");
    expect(rest).toEqual(expect.arrayContaining([
      expect.objectContaining({ rule: "clearance", element: expect.stringMatching(/baseline-time/) }),
    ]));
    await cleanupStories();
    await expect(sweepStoryCheck({
      id: "Fixture/KnownRest",
      Story,
      sizes: [[390, 844]],
      schemes: ["light"],
      known: [{ story: "Fixture/KnownRest", rule: "clearance", issue: 1, reason: "A rest finding." }],
      restore: [390, 844],
      mode: "states",
    })).resolves.toBeUndefined();
  }, storyScanTimeout);

  it("keeps rest and state sweeps separate without waiving a hover finding", async () => {
    await page.viewport(390, 844);
    setScheme("light");
    const Story = () => (
      <>
        <style>{`
          #split-row { display:flex; align-items:center }
          #split-time { display:block; width:32px; white-space:nowrap; visibility:hidden; font:12px/20px monospace }
          #split-row:hover #split-time { visibility:visible }
          #split-bubble { width:80px; height:32px; background:gray }
        `}</style>
        <div id="split-row"><span id="split-time">10:45 am</span><div id="split-bubble" /></div>
      </>
    );
    const rest = await checkStory(Story, "padded", undefined, "rest");
    expect(rest.filter(({ state }) => state)).toEqual([]);
    expect(rest.filter(({ rule }) => rule === "clearance")).toEqual([]);
    await cleanupStories();
    const states = await checkStory(Story, "padded", undefined, "states");
    expect(states).toEqual(expect.arrayContaining([
      expect.objectContaining({ rule: "clearance", state: expect.stringMatching(/^hover of div#split-row/), element: expect.stringMatching(/split-time/) }),
    ]));
    expect(states.every(({ state }) => state)).toBe(true);
    await cleanupStories();
    if (server.browser === "chromium") {
      const known = [...new Set([...rest.map(({ rule }) => rule), "clearance"])].map((rule) => ({
        story: "Fixture/Split", rule, issue: 1, reason: "A rest finding.",
      }));
      await expect(sweepStoryCheck({
        id: "Fixture/Split",
        Story,
        sizes: [[390, 844]],
        schemes: ["light"],
        known,
        restore: [390, 844],
        mode: "rest",
      })).rejects.toThrow("known findings that no longer show");
      await cleanupStories();
      await expect(sweepStoryCheck({
        id: "Fixture/Split",
        Story,
        sizes: [[390, 844]],
        schemes: ["light"],
        known,
        restore: [390, 844],
        mode: "states",
      })).rejects.toThrow("findings not in check-known.ts");
    }
  }, storyScanTimeout);

  it("finds a hidden animation started by hover or focus", async () => {
    const Story = () => (
      <>
        <style>{`
          @keyframes check-hidden-spin { to { transform:rotate(360deg) } }
          #animation-row { width:180px; height:60px }
          #animation-hidden { display:block; width:12px; height:12px; opacity:0; animation:check-hidden-spin 1s linear infinite paused }
          #animation-row:hover #animation-hidden, #animation-row:focus-within #animation-hidden { animation-play-state:running }
        `}</style>
        <div id="animation-row"><button>Action</button><span id="animation-hidden" /></div>
      </>
    );
    const findings = await checkStory(Story, "padded", undefined, "states");
    const hidden = findings.filter(({ rule }) => rule === "hidden-animation");
    expect(hidden).toEqual(expect.arrayContaining([
      expect.objectContaining({ state: expect.stringMatching(/^hover of div#animation-row/) }),
      expect.objectContaining({ state: expect.stringMatching(/^focus of button/) }),
    ]));
  }, storyScanTimeout);

  it("keeps a retained focus scroll from triggering another full-page scan", async () => {
    let focused = 0;
    let firstScans = 0;
    let fullScans = 0;
    const Story = () => (
      <div style={{ height: 80, overflow: "auto" }}>
        <div style={{ height: 200 }} />
        <div style={{ display: "flex" }}>
          <button id="retained-scroll-first">First</button>
          <button id="retained-scroll-second" onFocus={() => { focused++; }}>Second</button>
        </div>
      </div>
    );
    const query = document.querySelectorAll.bind(document);
    const spy = vi.spyOn(document, "querySelectorAll").mockImplementation((selector) => {
      if (selector === '[aria-modal="true"], dialog:modal' && !document.querySelector(":hover")) {
        if (document.activeElement?.id === "retained-scroll-first") firstScans++;
        if (document.activeElement?.id === "retained-scroll-second") fullScans++;
      }
      return query(selector);
    });
    try {
      await checkStory(Story, "padded", undefined, "states");
      expect(focused).toBeGreaterThan(0);
      expect(firstScans).toBeGreaterThan(0);
      expect(fullScans).toBe(0);
    } finally {
      spy.mockRestore();
    }
  }, storyScanTimeout);

  it("checks a running progress bar after it appears without its trickle preventing a stable scan", async () => {
    const entry = stories.find(({ id }) => id === "RouteProgress/Playground")!;
    const findings = await checkStory(entry.Story, "padded");
    const bar = document.querySelector<HTMLElement>('[data-ouro="route-progress"] [data-ouro-part="bar"]')!;
    const indicator = bar.querySelector<HTMLElement>('[data-ouro-part="indicator"]')!;
    expect(bar.hasAttribute("data-open")).toBe(true);
    expect(indicator.style.getPropertyValue("--ouro-route-progress")).toBe("0.15");
    expect(findings.filter(({ rule }) => rule === "pane-edge" || rule === "cut-off-edge")).toEqual([]);
  }, storyScanTimeout);

  it("keeps pane and cut-off edges out of the known findings", () => {
    expect(knownFindings.filter(({ rule }) => rule === "pane-edge" || rule === "cut-off-edge")).toEqual([]);
  });

  it("keeps clipped presence marks separate from avatar surfaces while scrolling", async () => {
    await page.viewport(390, 844);
    const entry = stories.find(({ id }) => id === "Avatar/Presence")!;
    const host = await renderStoryPage(entry.Story);
    host.parentElement!.style.padding = "1rem";
    await settle();
    const avatars = [...host.querySelectorAll<HTMLElement>('[data-ouro="avatar"][aria-label="Mona Wells, Away"]')];
    expect(avatars.length).toBeGreaterThan(0);
    for (const avatar of avatars) {
      avatar.scrollIntoView({ block: "nearest" });
      const findings = findOverlaps({ clearance: true, currentOnly: true })
        .filter(({ element }) => element.includes("svg.block.size-full") && element.includes("span.absolute.inset-0"));
      const details = findings.map(({ element, detail }) => ({ element, detail }));
      releaseStateFindings(findings.map(({ ref }) => ref));
      expect(details).toEqual([]);
    }
  }, storyScanTimeout);

  it.each(["ThreadLayout/Default", "ThreadRail/Playground"])(
    "%s keeps its list clear of the reply field at a wide Nova size",
    async (id) => {
      const entry = stories.find((candidate) => candidate.id === id)!;
      const remove = applyThemeFixture("nova");
      try {
        await page.viewport(2560, 1440);
        const host = await renderStoryPage(entry.Story);
        host.parentElement!.style.padding = "1rem";
        await settle();
        const probe = document.createElement("div");
        probe.style.width = "calc(var(--spacing, 0.25rem) * 0.5)";
        document.body.append(probe);
        const minimum = probe.getBoundingClientRect().width;
        probe.remove();
        const lists = [...host.querySelectorAll<HTMLElement>('[data-ouro="message-list"]')];
        expect(lists).toHaveLength(id === "ThreadLayout/Default" ? 2 : 1);
        for (const list of lists) {
          const scroller = list.querySelector<HTMLElement>("[data-ouro-message-list-scroller]")!;
          const reply = list.nextElementSibling!;
          expect(reply.getBoundingClientRect().top - scroller.getBoundingClientRect().bottom).toBeGreaterThanOrEqual(minimum);
        }
      } finally {
        remove();
        await page.viewport(390, 844);
      }
    },
    storyScanTimeout,
  );

  it("keeps the quoting example's hover bar inside its surface at a wide Nova size", async () => {
    const entry = stories.find(({ id }) => id === "Composer/Quoting")!;
    const remove = applyThemeFixture("nova");
    try {
      await page.viewport(2560, 1440);
      const host = await renderStoryPage(entry.Story);
      host.parentElement!.style.padding = "1rem";
      await settle();
      await userEvent.hover(host.querySelector<HTMLElement>("#ask")!);
      await expect.poll(() => host.querySelector("[data-ouro-message-actions]")).not.toBeNull();
      await settle();
      expect(findLayoutIssues({}).filter(({ rule, element }) => rule === "near-miss" && element.includes("Message actions"))).toEqual([]);
    } finally {
      remove();
      await page.viewport(390, 844);
    }
  }, storyScanTimeout);

  it.each(["Message/Posts", "Message/Thread", "ThreadLayout/Default", "MessageList/WithFloatingComposer", "ThreadRail/Playground"])(
    "%s keeps its edges clear under a stock theme at desktop widths",
    async (id) => {
      const entry = stories.find((candidate) => candidate.id === id)!;
      const remove = applyThemeFixture("nova");
      try {
        await sweepStoryCheck({
          id,
          Story: entry.Story,
          sizes: [[1280, 800], [2560, 1440]],
          schemes: ["light", "dark"],
          known: knownFor(knownFindings, id, "nova"),
          inherited: knownFor(knownFindings, id),
          restore: [390, 844],
          mode: "rest",
        });
      } finally {
        remove();
      }
    },
    2 * storyScanTimeout,
  );

  it("keeps the quoting example's action bar clear of its surface at a wide Nova size", async () => {
    const entry = stories.find(({ id }) => id === "Composer/Quoting")!;
    const remove = applyThemeFixture("nova");
    try {
      await page.viewport(2560, 1440);
      const findings = await checkStory(entry.Story, "padded", undefined, "states");
      expect(findings.filter(({ rule, element }) => rule === "near-miss" && element.includes("Message actions"))).toEqual([]);
    } finally {
      remove();
      await page.viewport(390, 844);
    }
  }, storyScanTimeout);

  it("keeps autocomplete suggestions separate from the page behind their popup", async () => {
    const entry = stories.find(({ id }) => id === "Autocomplete/Open")!;
    await page.viewport(390, 844);
    const findings = await checkStory(entry.Story, "padded", undefined, "rest");
    expect(findings.filter(({ rule, element }) => (rule === "clearance" || rule === "near-miss") &&
      element.includes("Message") && element.includes("Avery Kim"))).toEqual([]);
  }, storyScanTimeout);

  it("keeps a section menu on screen while its story's controls receive focus", async () => {
    const entry = stories.find(({ id }) => id === "ConversationList/SectionMenu")!;
    await page.viewport(390, 844);
    const findings = await checkStory(entry.Story, "padded", undefined, "states");
    expect(findings.filter(({ rule }) => rule === "panel-off-screen")).toEqual([]);
  }, storyScanTimeout);

  it("keeps floating toast actions separate from the page behind them", async () => {
    const entry = stories.find(({ id }) => id === "Toaster/AtTheTop")!;
    await page.viewport(390, 844);
    const findings = await checkStory(entry.Story, "padded", undefined, "states");
    expect(findings.filter(({ rule, element }) => rule === "near-miss" &&
      element.includes("Hover the toasts") && element.includes("Undo"))).toEqual([]);
  }, storyScanTimeout);

  it("does not mistake a whole wrapped-away conversation label for partially clipped text", async () => {
    const entry = stories.find(({ id }) => id === "ConversationList/Filtered")!;
    const remove = applyThemeFixture("nova");
    try {
      await page.viewport(2560, 1440);
      const findings = await checkStory(entry.Story, "padded", undefined, "rest");
      const clipped = findings.filter(({ rule, ref }) => rule === "clearance" &&
        document.querySelector(`[data-ouro-check-ref~="${ref}"]`)?.closest("[data-ouro-conversation-where]"));
      expect(clipped).toEqual([]);
    } finally {
      remove();
      await page.viewport(390, 844);
    }
  }, storyScanTimeout);
});
