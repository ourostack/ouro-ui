import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, server } from "vitest/browser";
import { decodeImages } from "@/registry/ouro/check/in-page";
import { findSquirclePaint, type PaintCapture } from "@/registry/ouro/check/squircle-paint";
import { knownFor, knownPaint, sweepVerdict } from "../check-known.ts";
import { sliced } from "../slice.ts";
import { forceSquircleFallback } from "../squircle-fallback.ts";
import { parkPointer, visitStoryOverlays } from "../story-axe.ts";
import { cleanupStories, renderStoryPage, selectedStories, setScheme, settle, stories, type ComposedStory } from "../stories.tsx";

// Ouro check's squircle-paint rule over every story, closed and with each overlay open, with the corner-shape fallback forced on
// (Playwright's browsers draw corner-shape themselves, and the Safari people have does not): nothing a component paints may show
// outside its squircle corner. The rule reads screenshots, so this runs apart from the browser shards (`pnpm test:paint`,
// .github/workflows/story-paint.yml). A phone in light and a desktop in dark cover both of Dialog's presentations and both schemes.

const sizes = [
  [390, 844, "light"],
  [1280, 800, "dark"],
] as const;

/** One corner whose paint shows outside its curve, and when. */
interface PaintFinding {
  rule: string;
  phase: string;
  size: string;
  element: string;
  detail: string;
}

const state = window as unknown as { __ouroPaintCapture?: PaintCapture };
let restoreFallback: () => void;

beforeAll(() => {
  restoreFallback = forceSquircleFallback();
  state.__ouroPaintCapture = (clip) => commands.squircleCapture(clip);
});

afterAll(() => {
  restoreFallback();
  delete state.__ouroPaintCapture;
});

beforeEach(async () => {
  await commands.emulateMedia({ reducedMotion: "no-preference" });
});

afterEach(async () => {
  vi.useRealTimers();
  await cleanupStories();
  await parkPointer();
  await page.viewport(390, 844);
});

async function paintFindings(phase: string, size: string, part?: Parameters<typeof findSquirclePaint>[0]): Promise<PaintFinding[]> {
  return (await findSquirclePaint(part)).map(({ rule, element, detail }) => ({ rule, phase, size, element, detail }));
}

const paints = (color: string) => !/^transparent$|, 0\)$|\/ 0\)$/.test(color);

/** What decides where an element and its pseudo-elements paint. The shade of a color doesn't. */
function lookOf(el: Element): string {
  const { width, height } = el.getBoundingClientRect();
  const parts = [null, "::before", "::after"].map((pseudo) => {
    const style = getComputedStyle(el, pseudo);
    return [style.display, style.visibility, Number(style.opacity) === 0, style.content === "none", paints(style.backgroundColor), style.backgroundImage === "none",
      style.boxShadow === "none", style.outlineStyle, style.borderWidth, style.borderRadius, style.clipPath].join(" ");
  });
  return [Math.round(width), Math.round(height), ...parts].join("; ");
}

/**
 * Reads the page while the popups a phase opened show, and fails if one closed before its corners were read. What is in view is read
 * first. Scrolling to the rest can move a tooltip's trigger off the pointer and close it. That is a pass only when what was still to
 * be read looks the same with the popup closed as it did with the popup open.
 */
async function whileOpen<T>(phase: string, popups: Element[], read: (beforeScroll: (rest: Element[]) => void) => Promise<T>): Promise<T> {
  const isOpen = (popup: Element) => popup.isConnected && popup.hasAttribute("data-open");
  let closed = popups.length === 0 || !popups.every(isOpen);
  let closedInView: boolean | undefined;
  const looks = new Map<Element, string>();
  const note = (records: MutationRecord[]) => {
    // A popup that had no data-open to change was closed until then, however soon it opened again.
    closed ||= !popups.every(isOpen) || records.some(({ type, target, oldValue }) => type === "attributes" && oldValue === null && popups.includes(target as Element));
  };
  const watch = new MutationObserver(note);
  watch.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-open"], attributeOldValue: true });
  try {
    const result = await read((rest) => {
      note(watch.takeRecords());
      closedInView = closed;
      for (const el of rest.flatMap((surface) => [surface, ...surface.querySelectorAll("*")])) {
        if (!looks.has(el)) looks.set(el, lookOf(el));
      }
    });
    note(watch.takeRecords());
    const changed = () => [...looks].some(([el, look]) => !el.isConnected || lookOf(el) !== look);
    if (closed && (closedInView !== false || changed())) throw new Error(`the popup closed before its corners were read, ${phase}`);
    return result;
  } finally {
    watch.disconnect();
  }
}

const openFindings = (phase: string, size: string, popups: Element[]) =>
  whileOpen(phase, popups, (beforeScroll) => paintFindings(phase, size, { beforeScroll }));

describe("a popup is read before the rest of the page can close it", () => {
  const square = '<div style="height:100px;background:rgb(200 0 0)"></div>';
  const surface = (attributes: string, inside: string, leaks = false, height = "100px") =>
    `<div ${attributes} class="rounded-ouro-xl bg-card" style="width:160px;height:${height};margin:24px${leaks ? ";clip-path:none" : ""}">${inside}</div>`;
  const details = (leaks = false) => surface('role="dialog" data-open="" aria-label="Details"', square, leaks);
  const far = '<div style="height:3000px"></div>';
  const shows = '<style>#beside > div { visibility: hidden } [data-open] ~ #beside > div { visibility: visible }</style>';
  /** Reads a popup that closes when its page scrolls, as a tooltip does whose trigger leaves the pointer. */
  const read = async (markup: string) => {
    await renderStoryPage(() => <div dangerouslySetInnerHTML={{ __html: markup }} />);
    const popup = document.querySelector('[aria-label="Details"]')!;
    const close = () => popup.remove();
    addEventListener("scroll", close, { capture: true });
    try {
      const found = await openFindings("with Details open", "", [popup]);
      expect(popup.isConnected).toBe(false);
      return found.map(({ element }) => /#(\w+)/.exec(element)?.[1] ?? "popup");
    } finally {
      removeEventListener("scroll", close, { capture: true });
    }
  };

  it("passes a page whose scrolling closes the popup, when nothing leaks", async () => {
    expect(await read(details() + far + surface('id="card"', square))).toEqual([]);
  });

  it("can fail: finds a leak in the popup", async () => {
    expect(await read(details(true) + far + surface('id="card"', square))).toEqual(["popup"]);
  });

  it("can fail: finds a leak in the rest of the page, once the popup has closed", async () => {
    expect(await read(details() + far + surface('id="card"', square, true))).toEqual(["card"]);
  });

  it("can fail: finds a leak in view that shows only while the popup does", async () => {
    expect(await read(shows + details() + surface('id="beside"', square, true) + far + surface('id="card"', square))).toEqual(["beside"]);
  });

  it.each([
    ["holds the popup", surface('id="tall"', details(), false, "3000px")],
    ["is the popup", far + details()],
    ["looks different without the popup", shows + details() + surface('id="beside"', square, true, "3000px")],
  ])("can fail: a popup that closes before a surface that %s is read", async (_, markup) => {
    await expect(read(markup)).rejects.toThrow("the popup closed before its corners were read, with Details open");
  });
});

describe("a popup that isn't open for the whole reading is not a pass", () => {
  const popup = (name: string) => document.querySelector(`[aria-label="${name}"]`)!;
  // Markup React doesn't own, so a test can take a popup off the page and the story still unmounts.
  const markup = ["Stays", "Details"].map((name) => `<div role="dialog" data-open="" aria-label="${name}" class="rounded-ouro-xl bg-card" style="width:160px;height:100px;margin:24px"></div>`).join("");
  const Popups = () => <div dangerouslySetInnerHTML={{ __html: markup }} />;
  const findings = () => paintFindings("open", "");
  /** Reads with `change` made to the page once the first picture is taken. */
  const readWhile = async (change: () => void) => {
    const capture = state.__ouroPaintCapture!;
    let changed = false;
    state.__ouroPaintCapture = async (clip) => {
      const picture = await capture(clip);
      if (!changed) change();
      changed = true;
      return picture;
    };
    try {
      return await whileOpen("with Details open", [popup("Details")], findings);
    } finally {
      state.__ouroPaintCapture = capture;
      expect(changed).toBe(true);
    }
  };

  it("passes a popup that stays open, with another open beside it", async () => {
    await renderStoryPage(Popups);
    expect(await whileOpen("with Details open", [popup("Details")], findings)).toEqual([]);
    expect(await readWhile(() => popup("Stays").removeAttribute("data-open"))).toEqual([]);
  });

  it.each([
    ["closes", () => popup("Details").removeAttribute("data-open")],
    ["closes and opens again", () => { popup("Details").removeAttribute("data-open"); popup("Details").setAttribute("data-open", ""); }],
    ["leaves the page", () => popup("Details").remove()],
  ])("can fail: a popup that %s during the reading, with another open beside it", async (_, change) => {
    await renderStoryPage(Popups);
    await expect(readWhile(change)).rejects.toThrow("the popup closed before its corners were read, with Details open");
  });

  it("can fail: a popup that closed before the reading, with another open beside it", async () => {
    await renderStoryPage(Popups);
    const details = popup("Details");
    details.removeAttribute("data-open");
    await expect(whileOpen("with Details open", [details], findings)).rejects.toThrow("the popup closed before its corners were read, with Details open");
    await expect(whileOpen("with Details open", [], findings)).rejects.toThrow("the popup closed before its corners were read, with Details open");
  });
});

describe("a phase is given its own opener's popup", () => {
  type Own = "opens" | "is open already" | "closes before the visit";
  /** A trigger and its popup, "Details", as a tooltip or a dialog marks them, beside a popup of another kind that is always open. */
  const story = (kind: "tooltip" | "dialog", own: Own) =>
    function Overlays() {
      const [open, setOpen] = useState(own === "is open already");
      const popup = useRef<HTMLDivElement>(null);
      useEffect(() => {
        const close = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
        addEventListener("keydown", close);
        return () => removeEventListener("keydown", close);
      }, []);
      useLayoutEffect(() => {
        // Once the popup is seen open, settle() ends this animation, which closes it before the visit. It runs far longer than any
        // wait here, so a slow runner never closes the popup before it is seen.
        if (open && own === "closes before the visit") void popup.current!.animate([{ opacity: 0.5 }, { opacity: 1 }], 600_000).finished.then(() => setOpen(false));
      }, [open]);
      const box = { width: 120, height: 48, margin: 24 };
      return (
        <div>
          {kind === "tooltip" ? (
            <button type="button" data-base-ui-tooltip-trigger="" data-popup-open={open ? "" : undefined} style={box} onPointerEnter={() => setOpen(true)} onPointerLeave={() => setOpen(false)}>Save</button>
          ) : (
            <button type="button" aria-haspopup="dialog" aria-expanded={open} style={box} onClick={() => setOpen(true)}>Save</button>
          )}
          {kind === "tooltip" ? <div role="dialog" data-open="" aria-label="Stays" style={box} /> : <div data-ouro="hover-card" data-open="" aria-label="Stays" style={box} />}
          {open && (kind === "tooltip" ? <div ref={popup} data-ouro="tooltip" data-open="" aria-label="Details" style={box} /> : <div ref={popup} role="dialog" data-open="" aria-label="Details" style={box} />)}
        </div>
      );
    };
  // Its overlays are found by the page's markup alone: this story names no opener of its own.
  const plain = stories.find(({ Story }) => {
    const { plainOpeners, openShortcut } = (Story as ComposedStory).parameters ?? {};
    return !plainOpeners && !openShortcut;
  })!.id;

  it.each([
    ["tooltip", "opens", ["Details"]],
    ["tooltip", "is open already", ["Details"]],
    ["tooltip", "closes before the visit", []],
    ["dialog", "opens", ["Details"]],
    ["dialog", "closes before the visit", []],
  ] as const)("a %s that %s, beside a popup that is always open", async (kind, own, expected) => {
    const host = await renderStoryPage(story(kind, own));
    const given: (string | null)[][] = [];
    await visitStoryOverlays(plain, host, async (_, __, popups) => void given.push(popups.map((popup) => popup.getAttribute("aria-label"))));
    expect(given).toEqual([expected]);
  });
});

it("can fail: finds a square child that paints over its parent's squircle corner, and nothing while the fallback clips it", async () => {
  const Square = ({ clip }: { clip: boolean }) => (
    <div className="rounded-ouro-xl bg-card" style={{ width: 160, height: 100, margin: 24, clipPath: clip ? undefined : "none" }}>
      <div style={{ width: 160, height: 100, background: "rgb(200 0 0)" }} />
    </div>
  );
  await renderStoryPage(() => <Square clip={false} />);
  expect((await paintFindings("closed", "")).map(({ rule }) => rule)).toContain("squircle-paint");
  await cleanupStories();
  await renderStoryPage(() => <Square clip />);
  expect(await paintFindings("closed", "")).toEqual([]);
});

describe("stories keep paint inside squircle corners", () => {
  it("lists known corners only in stories that exist", () => {
    const ids = stories.map((entry) => entry.id);
    for (const { story, rule } of knownPaint) expect(ids, `${story} (${rule})`).toContain(story);
  });

  it.each(sliced(selectedStories, "paint"))(
    "$id paints nothing outside its squircle corners, closed and with each overlay open",
    async ({ id, Story }) => {
      const { layout, ouroCheck } = (Story as ComposedStory).parameters ?? {};
      const found: PaintFinding[] = [];
      for (const [width, height, scheme] of sizes) {
        const size = `${width}x${height} ${scheme}`;
        await page.viewport(width, height);
        setScheme(scheme);
        if (ouroCheck?.holdIntervals) vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
        const host = await renderStoryPage(Story);
        if (layout !== "fullscreen") host.parentElement!.style.padding = "1rem";
        await settle();
        await decodeImages();
        found.push(...(await paintFindings("closed", size)));
        await visitStoryOverlays(id, host, async (phase, _, popups) => {
          found.push(...(await openFindings(phase, size, popups)));
        });
        vi.useRealTimers();
        await cleanupStories();
        await parkPointer();
      }
      const own = knownFor(knownPaint, id, undefined, server.browser);
      const { unknown, stale } = sweepVerdict(found, own);
      if (unknown.length > 0) throw new Error(`paint outside a squircle corner, as JSON:\n${JSON.stringify(unknown, null, 2)}`);
      if (stale.length > 0) throw new Error(`known findings that no longer show: remove them from check-known.ts, as JSON:\n${JSON.stringify(stale, null, 2)}`);
    },
    600_000,
  );
});
