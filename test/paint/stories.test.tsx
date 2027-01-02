import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page, server, userEvent } from "vitest/browser";
import { decodeImages } from "@/registry/ouro/check/in-page";
import { findSquirclePaint, type PaintCapture } from "@/registry/ouro/check/squircle-paint";
import { knownFor, knownPaint, sweepVerdict } from "../check-known.ts";
import { sliced } from "../slice.ts";
import { forceSquircleFallback } from "../squircle-fallback.ts";
import { parkPointer, visitStoryOverlays } from "../story-axe.ts";
import { cleanupStories, renderStoryPage, selectedStories, setScheme, settle, stories, storyRun, type ComposedStory, type StoryEntry } from "../stories.tsx";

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

/** How many tests here have ended: one that ran out of time keeps running, over the next one's story. */
let testsEnded = 0;

afterEach(async () => {
  testsEnded++;
  vi.useRealTimers();
  await cleanupStories();
  await parkPointer();
  await page.viewport(390, 844);
});

async function paintFindings(phase: string, size: string): Promise<PaintFinding[]> {
  return (await findSquirclePaint()).map(({ rule, element, detail }) => ({ rule, phase, size, element, detail }));
}

const pointerEvents = ["over", "enter", "move", "out", "leave"].flatMap((kind) => [`pointer${kind}`, `mouse${kind}`]);

/**
 * Keeps the page from hearing the pointer while it is read. Reading scrolls, and a browser then sends the pointer off a tooltip's
 * trigger, which would close the tooltip. Afterwards the page hears what the pointer has left for good, so the popup can close.
 */
async function withStillPointer<T>(read: () => Promise<T>): Promise<T> {
  const left: { target: Element; event: Event }[] = [];
  const hold = (event: Event) => {
    event.stopImmediatePropagation();
    if (/out$|leave$/.test(event.type) && event.target instanceof Element) left.push({ target: event.target, event });
  };
  // On the window and in the capture phase, so it comes before every listener the page has.
  for (const type of pointerEvents) window.addEventListener(type, hold, { capture: true });
  try {
    const result = await read();
    // The scan has scrolled the page back, which can put the pointer back on the trigger.
    await settle();
    return result;
  } finally {
    for (const type of pointerEvents) window.removeEventListener(type, hold, { capture: true });
    for (const { target, event } of left) {
      if (!target.matches(":hover")) target.dispatchEvent(new (event.constructor as typeof PointerEvent)(event.type, event as PointerEvent));
    }
  }
}

/** Reads the page while the popups a phase opened show, and fails if one closed before every corner was read. */
async function whileOpen<T>(phase: string, popups: Element[], read: () => Promise<T>): Promise<T> {
  const isOpen = (popup: Element) => popup.isConnected && popup.hasAttribute("data-open");
  let closed = popups.length === 0 || !popups.every(isOpen);
  const note = (records: MutationRecord[]) => {
    // A popup that had no data-open to change was closed until then, however soon it opened again.
    closed ||= !popups.every(isOpen) || records.some(({ type, target, oldValue }) => type === "attributes" && oldValue === null && popups.includes(target as Element));
  };
  const watch = new MutationObserver(note);
  watch.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-open"], attributeOldValue: true });
  try {
    return await withStillPointer(async () => {
      const found = await read();
      note(watch.takeRecords());
      // Judged here, before the pointer is let go and may close it.
      if (closed) throw new Error(`the popup closed before its corners were read, ${phase}`);
      return found;
    });
  } finally {
    watch.disconnect();
  }
}

describe("a tooltip stays open while its page is read", () => {
  /**
   * A trigger at the top of a tall page, its tooltip, which follows it off the screen, and a card further down whose square child
   * shows only while the tooltip does. The card's shadow keeps it from being read together with the tooltip. The tooltip scrolls
   * too, to a surface below its fold.
   */
  const Tip = ({ leak, heard }: { leak?: "card" | "tooltip" | "fold" | undefined; heard: string[] }) => {
    const [open, setOpen] = useState(true);
    const trigger = useRef<HTMLButtonElement>(null);
    const popup = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
      const button = trigger.current!;
      const place = () => { if (popup.current) popup.current.style.top = `${button.getBoundingClientRect().bottom + 8}px`; };
      place();
      addEventListener("scroll", place, { capture: true });
      // Listeners on the trigger itself, as Base UI has, beside React's.
      const hear = (event: Event) => {
        heard.push(event.type);
        if (event.type === "mouseleave") setOpen(false);
      };
      for (const type of pointerEvents) button.addEventListener(type, hear);
      return () => {
        removeEventListener("scroll", place, { capture: true });
        for (const type of pointerEvents) button.removeEventListener(type, hear);
      };
    }, [heard]);
    const square = <div style={{ width: 160, height: 100, background: "rgb(200 0 0)" }} />;
    const box = (leaks: boolean) => ({ width: 160, height: 100, clipPath: leaks ? "none" : undefined });
    return (
      <div>
        <button ref={trigger} type="button" style={{ width: 120, height: 48 }} onPointerLeave={() => setOpen(false)}>Save</button>
        <div style={{ height: 3000 }} />
        <div id="card" className="rounded-ouro-xl bg-card shadow-(--shadow-lg)" style={{ ...box(leak === "card"), margin: 24 }}>{open && square}</div>
        {open && createPortal(
          <div ref={popup} id="tooltip" data-open="" aria-label="Details" className="rounded-ouro-xl bg-card" style={{ ...box(leak === "tooltip"), position: "fixed", left: 24 }}>
            <div style={{ height: 100, overflow: "auto" }}>
              {square}
              <div id="fold" className="rounded-ouro-xl bg-card" style={{ ...box(leak === "fold"), width: 100, height: 60, margin: 20 }}><div style={{ height: 60, background: "rgb(200 0 0)" }} /></div>
            </div>
          </div>,
          document.body,
        )}
      </div>
    );
  };
  const details = () => document.querySelector('[aria-label="Details"]')!;
  /** Moves the pointer over and off the trigger, as a browser does when a scroll moves the trigger. */
  const pass = (button: Element) => {
    for (const type of pointerEvents) button.dispatchEvent(new (type.startsWith("mouse") ? MouseEvent : PointerEvent)(type, { bubbles: !/enter|leave/.test(type) }));
  };

  it.each([["card", ["card"]], ["tooltip", ["tooltip"]], ["fold", ["fold"]], [undefined, []]] as const)("and closes after it, with a leak in the %s", async (leak, expected) => {
    const heard: string[] = [];
    // Before any test has moved it, the pointer is at the page's corner, over the trigger.
    await parkPointer();
    const host = await renderStoryPage(() => <Tip leak={leak} heard={heard} />);
    const button = host.querySelector("button")!;
    let passes = 0;
    const scrolled = () => {
      passes++;
      pass(button);
    };
    addEventListener("scroll", scrolled, { capture: true });
    try {
      const popup = details();
      const found = await whileOpen("with Details open", [popup], async () => {
        const findings = await paintFindings("open", "");
        expect(heard).toEqual([]);
        return findings;
      });
      expect(found.map(({ element }) => /#(\w+)/.exec(element)?.[1])).toEqual(expected);
      expect(passes).toBeGreaterThan(0);
      await expect.poll(() => popup.isConnected).toBe(false);
    } finally {
      removeEventListener("scroll", scrolled, { capture: true });
    }
  });

  it("and after it, when the pointer is still on its trigger", async () => {
    const heard: string[] = [];
    const host = await renderStoryPage(() => <Tip heard={heard} />);
    const button = host.querySelector("button")!;
    await userEvent.hover(button);
    heard.length = 0;
    await whileOpen("with Details open", [details()], async () => pass(button));
    expect(heard).toEqual([]);
    expect(details()).not.toBeNull();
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

  /** Reads one story's corners at one size, closed and with each overlay open, until its story is cleaned up. */
  const cornersInTurn = async ({ id, Story }: StoryEntry, size: string, current: () => boolean): Promise<PaintFinding[]> => {
    const found: PaintFinding[] = [];
    const host = await renderStoryPage(Story);
    if (!current()) return found;
    if ((Story as ComposedStory).parameters?.layout !== "fullscreen") host.parentElement!.style.padding = "1rem";
    await settle();
    await decodeImages();
    if (!current()) return found;
    found.push(...(await paintFindings("closed", size)));
    await visitStoryOverlays(id, host, async (phase, _, popups) => {
      found.push(...(await whileOpen(phase, popups, () => paintFindings(phase, size))));
    }, current);
    return found;
  };

  it.each(sliced(selectedStories, "paint"))(
    "$id paints nothing outside its squircle corners, closed and with each overlay open",
    async (entry) => {
      const mine = testsEnded;
      const over = () => testsEnded !== mine;
      const { id, Story } = entry;
      const { ouroCheck } = (Story as ComposedStory).parameters ?? {};
      const found: PaintFinding[] = [];
      for (const [width, height, scheme] of sizes) {
        const size = `${width}x${height} ${scheme}`;
        await page.viewport(width, height);
        if (over()) return;
        setScheme(scheme);
        if (ouroCheck?.holdIntervals) vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
        found.push(...(await storyRun(`the paint reading of ${id} at ${size}`, (current) => cornersInTurn(entry, size, () => !over() && current()))));
        // A test that ran out of time has given the page to the next one.
        if (over()) return;
        vi.useRealTimers();
        await cleanupStories();
        await parkPointer();
        if (over()) return;
      }
      const own = knownFor(knownPaint, id, undefined, server.browser);
      const { unknown, stale } = sweepVerdict(found, own);
      if (unknown.length > 0) throw new Error(`paint outside a squircle corner, as JSON:\n${JSON.stringify(unknown, null, 2)}`);
      if (stale.length > 0) throw new Error(`known findings that no longer show: remove them from check-known.ts, as JSON:\n${JSON.stringify(stale, null, 2)}`);
    },
    600_000,
  );
});
