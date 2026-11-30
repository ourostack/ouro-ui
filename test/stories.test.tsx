import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, userEvent } from "vitest/browser";
import { findSquirclePaint, type PaintCapture } from "@/registry/ouro/check/squircle-paint";
import { menuItemClass, menuSheetPopupClass, menuSheetPositionerClass } from "@/registry/ouro/components/ouro/menu/menu-styles";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { knownFindings, knownFor } from "./check-known.ts";
import { sweepStoryCheck } from "./check-sweep.ts";
import { describeFindings, parkPointer, scan, scanStory, scanStoryViolations, storyScanTimeout, visitStoryOverlays } from "./story-axe.ts";
import { cleanupStories, openPopup, overlayOpeners, renderStory, renderStoryPage, selectedStories, setScheme, settle, stories, story, storyFiles } from "./stories.tsx";
import { sliced } from "./slice.ts";
import { forceSquircleFallback } from "./squircle-fallback.ts";
import { applyThemeFixture } from "./theme-fixtures.ts";

// Every Storybook story renders and passes axe with zero violations (spec §8:
// "axe checks in every story"), closed and with each of its overlays open.
// Runs in Chromium and WebKit, at a phone width and a desktop width, so both
// of Dialog's presentations are scanned.

beforeEach(async () => {
  await commands.emulateMedia({ reducedMotion: "no-preference" });
});
afterEach(async () => {
  await cleanupStories();
  await parkPointer();
});

it("keeps the streaming story's growing reply from creating a stray page scroll", async () => {
  const size = [window.innerWidth, window.innerHeight] as const;
  await page.viewport(1280, 800);
  const removeTheme = applyThemeFixture("nova");
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    const host = await renderStoryPage(story("Markdown/Streaming"));
    host.parentElement!.style.padding = "1rem";
    const shortScrolls: number[] = [];
    expect(host.querySelector("[data-test-harness] [data-ouro]")).toBeNull();
    expect(host.querySelector('[data-ouro="markdown"][aria-busy="true"]')).not.toBeNull();
    for (let step = 0; step < 100 && host.querySelector('[data-ouro="markdown"][aria-busy="true"]'); step++) {
      await act(() => vi.advanceTimersByTime(40));
      const down = document.documentElement.scrollHeight - window.innerHeight;
      if (down > 0 && down <= 8) shortScrolls.push(down);
    }
    expect(host.querySelector('[data-ouro="markdown"][aria-busy="true"]')).toBeNull();
    expect(shortScrolls).toEqual([]);
    const reply = host.querySelector<HTMLElement>('[role="region"][aria-label="Streaming reply"]')!;
    expect(reply.scrollHeight).toBeGreaterThan(reply.clientHeight);
    reply.scrollTop = reply.scrollHeight;
    expect(reply.scrollTop).toBeGreaterThan(0);
    expect(getComputedStyle(reply).backgroundColor).not.toBe(getComputedStyle(reply.parentElement!.parentElement!).backgroundColor);
  } finally {
    vi.useRealTimers();
    removeTheme();
    await page.viewport(...size);
  }
}, storyScanTimeout);

it.each([
  { name: "bordered", scale: 1, x: 80, y: 104 },
  { name: "scaled", scale: 1.5, x: 100, y: 116 },
])("clicks the center of the intended $name opener and restores its own test id", async ({ scale, x, y }) => {
  const presses: { target: EventTarget | null; trusted: boolean; x: number; y: number }[] = [];
  let clicks = 0;
  const host = await renderStory(() => (
    <>
      <button
        type="button" aria-label="Exact opener" aria-haspopup="menu" data-testid="original-opener"
        style={{ position: "fixed", left: 40, top: 80, width: 80, height: 48, boxSizing: "border-box", border: "8px solid", transform: `scale(${scale})`, transformOrigin: "top left" }}
        onPointerDown={(event) => presses.push({ target: event.target, trusted: event.nativeEvent.isTrusted, x: event.clientX, y: event.clientY })}
        onClick={() => { clicks++; }}
      >
        Open
      </button>
      <button type="button" aria-label="Exact opener" aria-haspopup="menu" style={{ display: "none" }}>Hidden duplicate</button>
    </>
  ));
  const trigger = host.querySelector("button")!;
  const [opener] = overlayOpeners("Message/Chat", host, {}, false);
  expect(opener?.element).toBe(trigger);
  await opener!.open();
  expect(clicks).toBe(1);
  expect(presses).toEqual([{ target: trigger, trusted: true, x, y }]);
  expect(trigger.getAttribute("data-testid")).toBe("original-opener");
});

it("scrolls an offscreen opener into view through the ordinary exact-target click", async () => {
  let clicked: { target: EventTarget | null; trusted: boolean } | undefined;
  const host = await renderStory(() => (
    <div style={{ position: "fixed", left: 40, top: 80, width: 160, height: 100, overflow: "auto" }}>
      <div style={{ position: "relative", height: 800 }}>
        <button
          type="button" aria-label="Offscreen opener" aria-haspopup="menu"
          style={{ position: "absolute", left: 0, top: 600, width: 80, height: 48 }}
          onClick={(event) => { clicked = { target: event.target, trusted: event.nativeEvent.isTrusted }; }}
        >
          Open
        </button>
      </div>
    </div>
  ));
  const scroller = host.firstElementChild!;
  const trigger = host.querySelector("button")!;
  expect(scroller.scrollTop).toBe(0);
  expect(trigger.getBoundingClientRect().top).toBeGreaterThan(scroller.getBoundingClientRect().bottom);
  const [opener] = overlayOpeners("Message/Chat", host, {}, false);
  await opener!.open();
  expect(scroller.scrollTop).toBeGreaterThan(0);
  expect(clicked).toEqual({ target: trigger, trusted: true });
  expect(trigger.hasAttribute("data-testid")).toBe(false);
});

it("covers every story file, each with stories", () => {
  // test/stories.tsx finds the files by glob; the reference stories and Button must be among them.
  expect(Object.keys(storyFiles)).toEqual(expect.arrayContaining(["Button", "SheetFeel"]));
  for (const [file, composed] of Object.entries(storyFiles)) expect(Object.keys(composed).length, file).toBeGreaterThan(0);
  // Every plain opener a story names is a button in that story (overlayOpeners throws otherwise).
  expect(stories.filter((entry) => entry.parameters.plainOpeners).map((entry) => entry.id)).toEqual(expect.arrayContaining(["Dialog/Controlled", "Sheet/Controlled"]));
});

it("does not scan a sheet before its deferred starting style leaves", async () => {
  const host = await renderStory(() => (
    <div className={menuSheetPositionerClass}>
      <div role="menu" data-open="" data-starting-style="" className={menuSheetPopupClass}>
        <a role="menuitem" className={menuItemClass} href="#print">Print</a>
      </div>
    </div>
  ));
  const popup = host.querySelector<HTMLElement>('[role="menu"]')!;
  let frame = 0;
  const enter = () => {
    if (++frame < 8) requestAnimationFrame(enter);
    else {
      popup.removeAttribute("data-starting-style");
    }
  };
  requestAnimationFrame(enter);
  await settle();
  const violations = await scan(popup);
  expect(describeFindings(violations)).toBe("");
  expect(popup.hasAttribute("data-starting-style")).toBe(false);
});

it("waits out a fade that starts after settle's first check (#1303)", async () => {
  // The first check finds nothing; the fade starts only once it has read the page, as a late React commit's does.
  const fade = document.createElement("div");
  fade.style.cssText = "transition: opacity 400ms linear; opacity: 0; width: 10px; height: 10px;";
  document.body.append(fade);
  fade.getBoundingClientRect();
  const getAnimations = document.getAnimations.bind(document);
  let checks = 0;
  document.getAnimations = () => {
    const found = getAnimations();
    if (checks++ === 0) fade.style.opacity = "1";
    return found;
  };
  let opacity: number;
  try {
    await settle();
    opacity = Number(getComputedStyle(fade).opacity);
  } finally {
    document.getAnimations = getAnimations;
    fade.remove();
  }
  expect(opacity).toBe(1);
});

it.each([
  { id: "Tooltip/Playground", phase: /^with the tooltip of ".+" open$/ },
  { id: "NavigationMenu/Playground", phase: /^with the navigation panel of ".+" open$/ },
  { id: "HoverCard/Playground", phase: /^with the hover card of ".+" open$/ },
])("opens the popups of $id that no aria-haspopup names, and scans the page with one open", async ({ id, phase }) => {
  const { phases } = await scanStoryViolations(id, story(id));
  expect(phases[0]).toBe("closed");
  expect(phases.slice(1)).toEqual(expect.arrayContaining([expect.stringMatching(phase)]));
}, storyScanTimeout);

it("still reports a genuine offscreen skip link with no target", async () => {
  const host = await renderStory(() => (
    <a href="#missing-content" style={{ position: "fixed", top: "100vh" }}>Skip to content</a>
  ));
  expect((await scan(host)).map((finding) => finding.rule)).toContain("skip-link");
});

describe.each([
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
])("at $width px", ({ width, height }) => {
  beforeEach(async () => {
    await page.viewport(width, height);
  });

  describe.each(["light", "dark"] as const)("%s", (scheme) => {
    it.each(sliced(selectedStories, "stories: axe"))("$id has no axe violations, closed and with each overlay open", async ({ id, Story }) => {
      setScheme(scheme);
      expect(await scanStory(id, Story)).toBe("");
    }, storyScanTimeout);
  });
});

// A component root sets no margin of its own. Margin between components is the app's layout: a
// parent's `space-y-4` puts it on its children with a zero-specificity rule, which any margin
// class on the child, even `m-0`, would beat.
describe("component roots leave their margin to the app", () => {
  it.each(sliced(selectedStories, "stories: margin"))("$id has no margin reset on a component root", async ({ id, Story }) => {
    const host = await renderStory(Story);
    await settle();
    const resets = (root: ParentNode) =>
      [...root.querySelectorAll<HTMLElement>("[data-ouro]")]
        .filter((element) => [...element.classList].some((token) => /^-?m[xytblrse]?-0$/.test(token)))
        .map((element) => element.getAttribute("data-ouro"));
    const found = resets(document);
    for (const opener of overlayOpeners(id, host)) {
      // Classes are there once the popup is: no need to wait out its animation, as a scan of its paint does.
      await opener.open();
      await vi.waitFor(() => {
        if (!openPopup()) throw new Error(`opening "${opener.name}" opened no overlay`);
      }, { timeout: 10_000, interval: 20 });
      found.push(...resets(document));
      await userEvent.keyboard("{Escape}");
      await vi.waitFor(() => {
        if (openPopup()) throw new Error("Escape did not close the overlay");
      }, { timeout: 10_000, interval: 20 });
    }
    expect([...new Set(found)]).toEqual([]);
  });
});

// Ouro check's rules (registry/ouro/check) at rest over every story, at a phone and a desktop width, light and dark, in the
// browser the check runs in (test/check-sweep.ts). A component Ouro check would fail fails here first. The Ouro theme's
// entries are the ones with no theme in check-known.ts; the nova run (test/themes/nova-check.test.tsx) has its own.
describe("stories pass Ouro check's rules", () => {
  it("names only stories that exist", () => {
    const ids = stories.map((entry) => entry.id);
    for (const { story: id, rule } of knownFindings) expect(ids, `${id} (${rule})`).toContain(id);
  });

  describe("stories keep paint inside squircle corners", () => {
    const state = window as unknown as { __ouroPaintCapture?: PaintCapture };
    let restoreFallback: () => void;
    let previousCapture: PaintCapture | undefined;

    beforeAll(() => {
      restoreFallback = forceSquircleFallback();
      previousCapture = state.__ouroPaintCapture;
      state.__ouroPaintCapture = (clip) => commands.squircleCapture(clip);
      const probe = document.createElement("div");
      probe.className = "rounded-ouro-xl";
      probe.style.cssText = "width:120px;height:80px";
      document.body.append(probe);
      try {
        const style = getComputedStyle(probe);
        expect(parseFloat(style.getPropertyValue("--sq-tl"))).toBeGreaterThan(0);
        expect(style.clipPath).not.toBe("none");
      } finally {
        probe.remove();
      }
    });

    afterAll(() => {
      restoreFallback();
      if (previousCapture) state.__ouroPaintCapture = previousCapture;
      else delete state.__ouroPaintCapture;
    });

    const sizes = [[390, 844, "light"], [1280, 800, "dark"]] as const;
    const cases = sliced(selectedStories, "stories: squircle-paint").flatMap((entry) =>
      sizes.map(([width, height, scheme]) => ({ ...entry, width, height, scheme })),
    );
    it.each(cases)("$id has no paint outside its squircle corners at $width x $height in $scheme, closed and with each overlay open", async ({ id, Story, parameters, width, height, scheme }) => {
      const findings: { phase: string; size: string; scheme: string; element: string; detail: string; context: object }[] = [];
      try {
        await page.viewport(width, height);
        setScheme(scheme);
        await parkPointer();
        const host = await renderStoryPage(Story);
        if (parameters.layout !== "fullscreen") host.parentElement!.style.padding = "1rem";
        await settle();
        const record = async (phase: string) => {
          expect(document.querySelector('[data-ouro-allow~="squircle-paint"], [data-ouro-allow~="all"]')).toBeNull();
          for (const issue of await findSquirclePaint()) {
            const target = document.querySelector<HTMLElement>(`[data-ouro-check-ref~="${issue.ref}"]`)!;
            const rect = target.getBoundingClientRect();
            const style = getComputedStyle(target);
            const point = /at \((-?\d+), (-?\d+)\)$/.exec(issue.detail);
            const stack = point ? document.elementsFromPoint(rect.left + Number(point[1]), rect.top + Number(point[2]))
              .slice(0, 8).map((element) => `${element.tagName.toLowerCase()}${element.getAttribute("data-ouro") ? `[data-ouro=${element.getAttribute("data-ouro")}]` : ""}.${[...element.classList].slice(0, 3).join(".")}`) : [];
            findings.push({
              phase, size: `${width}x${height}`, scheme, element: issue.element, detail: issue.detail,
              context: { width: rect.width, height: rect.height, background: style.backgroundColor, shadow: style.boxShadow, outline: style.outlineStyle, stack },
            });
          }
        };
        await record("closed");
        await visitStoryOverlays(id, host, async (phase) => record(phase));
      } finally {
        try {
          await cleanupStories();
        } finally {
          await page.viewport(390, 844);
        }
      }
      expect(findings, JSON.stringify(findings, null, 2)).toEqual([]);
    }, 120_000);
  });

  it.each(sliced(selectedStories, "stories: check"))("$id passes Ouro check's rules, except its known findings", async ({ id, Story }) => {
    await sweepStoryCheck({ id, Story, sizes: [[390, 844], [1280, 800]], schemes: ["light", "dark"], known: knownFor(knownFindings, id), restore: [390, 844] });
  }, storyScanTimeout);
});
