import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { cleanupStories, renderStory, story } from "./stories.tsx";

afterEach(cleanupStories);

/** The affordance drawn for a scroll surface: a visible element marked `data-ouro-scroll-affordance` beside it, in its parent. */
function affordanceOf(scroller: HTMLElement): HTMLElement | undefined {
  return [...scroller.parentElement!.querySelectorAll<HTMLElement>(":scope > [data-ouro-scroll-affordance]")].find(
    (element) => !element.hidden && element.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && element.getBoundingClientRect().width > 0,
  );
}

const scrolls = (element: HTMLElement) => element.scrollHeight - element.clientHeight > 1 || element.scrollWidth - element.clientWidth > 1;

// Each story the scroll affordance sweep found scrolling with nothing to show it, the scroller in it, and how to open it.
const cases: [id: string, scroller: string, open?: (host: HTMLElement) => Promise<void>][] = [
  ["Select/LongList", '[data-slot="select-list"]', async (host) => userEvent.click(host.querySelector<HTMLElement>('[data-ouro-control="select"][data-ouro-part="trigger"]')!)],
  [
    "Combobox/Playground",
    '[data-ouro="combobox-popup"] [role="listbox"]',
    async (host) => {
      await userEvent.click(host.querySelector<HTMLElement>("input")!);
      await userEvent.keyboard("{ArrowDown}");
    },
  ],
  ["ToggleGroup/ScrollingPills", '[data-slot="toggle-group-scroller"]'],
  ["CodeBlock/InContext", '[data-ouro-control="code-block"][data-ouro-part="code"]'],
  ["Reorderable/ScrollsInPlace", '[data-ouro="reorderable"]'],
  ["Carousel/Playground", "[data-ouro-carousel-viewport]"],
  ["ScrollArea/Playground", '[data-ouro="scroll-area"] > div'],
];

describe("Ouro scroll surfaces show that they scroll", () => {
  it.each(cases)("%s draws an affordance beside each %s that scrolls", async (id, selector, open) => {
    const host = await renderStory(story(id));
    await open?.(host);
    // Every one that scrolls, of all the story draws.
    const scrollers = () => [...document.querySelectorAll<HTMLElement>(selector)].filter(scrolls);
    await expect.poll(() => scrollers().length).toBeGreaterThan(0);
    await expect.poll(() => scrollers().filter((scroller) => !affordanceOf(scroller))).toEqual([]);
  });
});
