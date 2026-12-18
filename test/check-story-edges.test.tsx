import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { findLayoutIssues } from "@/registry/ouro/check/layout-check";
import { knownFindings, knownFor } from "./check-known.ts";
import { checkStory } from "./check-story.ts";
import { sweepStoryCheck } from "./check-sweep.ts";
import { parkPointer, storyScanTimeout } from "./story-axe.ts";
import { cleanupStories, renderStoryPage, settle, stories } from "./stories.tsx";
import { applyThemeFixture } from "./theme-fixtures.ts";

beforeEach(async () => {
  await commands.emulateMedia({ reducedMotion: "no-preference" });
});
afterEach(async () => {
  await cleanupStories();
  await parkPointer();
});

describe("stories pass Ouro check's rules", () => {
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

  it.each(["Message/Posts", "Message/Thread", "ThreadLayout/Default", "MessageList/WithFloatingComposer"])(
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
        });
      } finally {
        remove();
      }
    },
    2 * storyScanTimeout,
  );
});

describe("the story harness's settle", () => {
  it("settles a running animation at its end state without waiting out its duration", async () => {
    const box = document.createElement("div");
    document.body.append(box);
    try {
      box.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 8_000, fill: "forwards" });
      const start = performance.now();
      await settle();
      expect(performance.now() - start).toBeLessThan(2_000);
      expect(getComputedStyle(box).opacity).toBe("1");
    } finally {
      box.remove();
    }
  });
});
