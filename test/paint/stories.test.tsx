import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { commands, page } from "vitest/browser";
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

let shot = 0;
async function paintFindings(phase: string, size: string): Promise<PaintFinding[]> {
  const found: PaintFinding[] = [];
  for (const issue of await findSquirclePaint()) {
    const { rule, element, detail } = issue;
    const marked = document.querySelector(`[data-ouro-check-ref~="${issue.ref}"]`);
    let picture = "none";
    if (marked) {
      const r = marked.getBoundingClientRect();
      const x = Math.max(0, Math.floor(r.left - 16)), y = Math.max(0, Math.floor(r.top - 16));
      const clip = { x, y, width: Math.ceil(Math.min(innerWidth, r.right + 16) - x), height: Math.ceil(Math.min(innerHeight, r.bottom + 16) - y) };
      if (clip.width < 1 || clip.height < 1) { found.push({ rule, phase, size, element, detail: `${detail} [off screen]` }); continue; }
      const data = await commands.squircleCapture(clip as never);
      const story = (expect.getState().currentTestName ?? "").match(/> (\S+\/\S+) /)?.[1]?.replace("/", "-") ?? "proof";
      picture = `${story}-${++shot}-${size.replace(" ", "-")}.png`;
      await commands.writeFile(`/__w/ouro-ui/ouro-ui/.tmp/shots/${picture}`, data.replace(/^data:image\/png;base64,/, ""), "base64");
    }
    found.push({ rule, phase, size, element, detail: `${detail} [${picture}] ${JSON.stringify((globalThis as any).__dbg?.slice(-8))}` });
  }
  return found;
}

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
        await visitStoryOverlays(id, host, async (phase) => {
          found.push(...(await paintFindings(phase, size)));
        });
        vi.useRealTimers();
        await cleanupStories();
        await parkPointer();
      }
      const own = knownFor(knownPaint, id);
      const { unknown, stale } = sweepVerdict(found, own);
      if (unknown.length > 0) throw new Error(`paint outside a squircle corner, as JSON:\n${JSON.stringify(unknown, null, 2)}`);
      if (stale.length > 0) throw new Error(`known findings that no longer show: remove them from check-known.ts, as JSON:\n${JSON.stringify(stale, null, 2)}`);
    },
    600_000,
  );
});
