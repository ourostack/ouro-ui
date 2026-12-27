import { createRoot, type Root, type RootOptions } from "react-dom/client";
import type { ReactNode } from "react";
import { expect } from "vitest";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { App, loadPage } from "../src/app";
import { docsItems } from "../src/docs/items";
import { waitingIslands } from "../src/voyage/chapters/island";
import { scrollPositions } from "../../test/scroll-rest";
import { audit, axeExclude, describeFindings, type GateFinding } from "@/registry/ouro/lib/ouro/testing/axe";

let mounted: { root: Root; host: HTMLElement } | undefined;

// The docs demos' modules, the ones the pages load lazily (src/docs/demos.tsx), by registry item name.
const demoModules = Object.fromEntries(
  Object.entries(import.meta.glob("../src/docs/demos/*.demo.tsx")).map(([file, load]) => [file.replace(/^.*\/(.+)\.demo\.tsx$/, "$1"), load]),
);

/** Client-renders a page and waits for real docs demo content, not its loading shell. */
export async function renderPage(path: string): Promise<HTMLElement> {
  const kind = pageStyleKind(path);
  const [Page] = await Promise.all([loadPage(path), importPageStyles(kind)]);
  const name = /^\/docs\/([^/]+)\/$/.exec(path)?.[1];
  // A page's demo loads its module first, outside the wait below: the first time a run asks for it, Vite transforms
  // and instruments its whole module graph, which on a loaded runner took longer than a poll's 10 s (#1280). Loaded
  // here, that time counts against the test's own timeout, and the poll waits only for the demo to render.
  if (name) await demoModules[name]?.();
  await cleanupPage();
  selectPageStyle(kind);
  const host = await renderFixture(<App path={path} Page={Page} />);
  // The header is an island on the docs pages: the server's HTML has it, but a client render shows
  // it once its chunk loads, and it pushes the page down then. Wait for it, so nothing moves mid-test.
  // The demo-only page (/docs/demo/, for a docs demo's phone frame) has no header: its own root stands for it.
  await expect.poll(() => host.querySelector("[data-site-brand], [data-site-demo-page]")).not.toBeNull();
  // The voyage pages' islands (voyage/chapters/island.tsx: the home page's themes and reference, the Ouro AX page's
  // body and exhibit, the Nautilus's chapters): a client render shows each once its chunk loads, in any order, which
  // adds its section and its headings. Wait for every one, so a scan never sees the page change under it.
  await expect.poll(waitingIslands).toEqual([]);
  if (name && docsItems.some((item) => item.name === name)) {
    await expect.poll(() => host.querySelector(`[data-site-demo="${name}"]`)?.childElementCount ?? 0).toBeGreaterThan(0);
    expect(host.querySelector("[data-site-demo-loading]")).toBeNull();
  }
  return host;
}

/** The chunks each voyage page's islands load as they near the screen (voyage/chapters/island.tsx). */
const islandChunks: Record<string, () => Promise<unknown>[]> = {
  "/": () => [import("../src/voyage/home-reference"), import("../src/voyage/repaint")],
  "/ax/": () => [import("../src/ax/ax-page"), import("../src/ax/exhibit")],
  "/adoption/": () => [import("../src/adoption/adoption")],
  "/current/": () => [import("../src/current/current")],
  "/proof/": () => [import("../src/proof/proof")],
  "/actions/": () => [import("../src/parts/actions")],
  "/composed-ui/": () => [import("../src/parts/composed-ui")],
  "/xray/": () => [import("../src/parts/xray")],
  "/hackamore/": () => [import("../src/parts/hackamore")],
  "/nautilus/": () => [import("../src/voyage/chapters/chapter-one"), import("../src/voyage/chapters/chapter-two"), import("../src/voyage/chapters/chapter-three")],
};

type PageStyleKind = "docs" | "voyage" | "base";

/** The three Tailwind builds Vitest can load into <head>: only the active page's own build stays enabled. */
const pageStyleMatchers: Record<PageStyleKind, RegExp> = {
  docs: /\/site\/src\/docs\/full\.css(?:$|\?)/,
  voyage: /\/site\/src\/voyage\/voyage-tailwind\.css(?:$|\?)/,
  base: /\/site\/src\/styles\.css(?:$|\?)/,
};

let activePageStyle: PageStyleKind = "base";

const pageStyleKind = (path: string): "docs" | "voyage" => (path.startsWith("/docs/") ? "docs" : "voyage");

/**
 * Enables only the active page's Tailwind stylesheet, matching the built site (site/scripts/prerender.mts).
 * Leaving both voyage-tailwind.css and docs/full.css enabled lets a later-imported sheet's base utilities
 * (such as grid-cols-[minmax(0,1fr)]) override an earlier sheet's responsive variants (lg:grid-cols-12),
 * breaking /nautilus/'s 12-column desktop layout after any /docs/* test runs in the same file.
 */
function selectPageStyle(active: PageStyleKind): void {
  activePageStyle = active;
  for (const style of document.querySelectorAll<HTMLStyleElement>("style[data-vite-dev-id]")) {
    const id = style.getAttribute("data-vite-dev-id") ?? "";
    for (const [kind, pattern] of Object.entries(pageStyleMatchers)) {
      if (pattern.test(id) && style.sheet) style.sheet.disabled = kind !== active;
    }
  }
}

/** The sheet the built site links for a page, loaded up front: a page's first render then waits on no stylesheet transform, and a docs page is styled, as unstyled it scanned ten times slower at 1280 px. A docs page takes the whole docs build, which has every demo's classes, as the voyage's sheet leaves the docs demos out. */
async function importPageStyles(kind: "docs" | "voyage"): Promise<void> {
  await (kind === "docs" ? import("../src/docs/full.css") : import("../src/voyage/voyage-tailwind.css"));
  // Vite appends a freshly imported <style> enabled; re-apply the current selection so preloading never leaks across pages.
  selectPageStyle(activePageStyle);
}

/**
 * Loads a page's code, its page module, its islands' chunks and a voyage page's overlays, as a test file loads its imports.
 * Await it at the top of a file whose tests render the page: the first render then pays for
 * rendering only. Loaded inside the first test that rendered the page, it took most of that test's
 * 6–13 s in CI, too little headroom under the 15 s limit at busy hours.
 *
 * @claim "most of that test's 6–13 s in CI" https://github.com/ourostack/ouro-ui/issues/545 verify:fileLine(site/test/render.tsx, /export async function loadPageCode/)
 */
export async function loadPageCode(path: string): Promise<void> {
  const kind = pageStyleKind(path);
  // A voyage page loads its Toaster on the first press, key or focus (pages/voyage.tsx). In development a toast that has
  // waited one second without a Toaster logs that none is mounted, which fails a test, so that load must not be in one.
  const overlays = kind === "voyage" ? [import("../src/voyage/overlays")] : [];
  await Promise.all([loadPage(path), importPageStyles(kind), ...overlays, ...(islandChunks[path]?.() ?? [])]);
}

/** A client-rendered fixture; caught-error callbacks belong only to explicit negative cases. */
export async function renderFixture(node: ReactNode, options?: RootOptions): Promise<HTMLElement> {
  await cleanupPage();
  const host = document.createElement("div");
  host.id = "root";
  document.body.append(host);
  const root = createRoot(host, options);
  await act(() => root.render(node));
  mounted = { root, host };
  return host;
}

export async function cleanupPage(): Promise<void> {
  if (!mounted) return;
  const { root, host } = mounted;
  mounted = undefined;
  await act(() => root.unmount());
  host.remove();
  selectPageStyle("base");
}

export async function rerenderFixture(node: ReactNode): Promise<void> {
  if (!mounted) throw new Error("No site fixture is mounted");
  const { root } = mounted;
  await act(() => root.render(node));
}

/** shadcn's `.dark` class on <html>, as the site's head script sets it from the OS setting. */
export function setScheme(scheme: "light" | "dark"): void {
  document.documentElement.classList.toggle("dark", scheme === "dark");
}

/**
 * Brings the page to rest after a render or a click: every finite animation and transition in the
 * document is finished, which ends it as playing it out would (its last frame, its finish events),
 * and checked again two frames later in case one started meanwhile. Finished, not waited for: the
 * Nautilus's squid stirs for 7.8 seconds after load, and waiting for it spent that much of every
 * scan's time limit on that page before the scan began.
 */
export async function settle(): Promise<void> {
  // Where the phone menu button shows, the Navbar builds its sheet once the page is idle: wait for it, so a scan that
  // follows does not see the page change under it (axe cannot place the headings of a part added mid-scan).
  const menuButton = document.querySelector<HTMLElement>("[data-ouro-navbar-menu]");
  if (menuButton && menuButton.getClientRects().length > 0) {
    const start = performance.now();
    while (!document.querySelector('[data-ouro="sheet"]')) {
      if (performance.now() - start > 5000) throw new Error("the Navbar's sheet was not built");
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  }
  // A web font that finishes loading rewraps text, and a region that overflows only then becomes a tab stop a frame later
  // (ScrollArea's observer): wait for the fonts first, so a scan doesn't land between the two (#1620).
  // Bounded: a face that never finishes loading would otherwise hold the test to its time limit, naming nothing (#2149).
  await Promise.race([document.fonts.ready, new Promise((resolve) => setTimeout(resolve, 3000))]);
  // A scroll made by code is no animation, and what it brings (a Jump to latest pill) comes only when it ends: the page
  // is at rest when nothing runs and nothing scrolled since the round before (#3913).
  let quiet = 0;
  let before = scrollPositions();
  for (let round = 0; round < 50; round++) {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const running = document
      .getAnimations()
      .filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().endTime) && animation.playState === "running");
    const after = scrollPositions();
    const scrolled = after !== before;
    before = after;
    if (running.length === 0 && !scrolled) {
      if (++quiet === 3) return;
      continue;
    }
    quiet = 0;
    for (const animation of running) animation.finish();
    await Promise.all(running.map((animation) => animation.finished.catch(() => undefined)));
  }
  throw new Error("animations did not settle");
}

/** The gate's findings as readable lines. */
export const describeViolations = describeFindings;

/**
 * How long one page's scan may take, as long as a story's (test/story-axe.ts): text axe could not
 * judge is measured from screenshots, and a page of wide tables takes several, slower in CI. Every
 * test that scans a whole page takes it, the voyage's presets included: one of those scans took
 * 17s on a loaded runner, past the default 15s.
 *
 * @claim "one of those scans took 17s" https://github.com/ourostack/ouro-ui/actions/runs/41041013638 verify:fileLine(site/src/voyage/voyage.test.tsx, /\}, pageScanTimeout\);/)
 */
export const pageScanTimeout = 30_000;

/**
 * Runs the accessibility gate over the whole document (`audit` in the test kit): a site page is a
 * full page, so every rule applies, every violation fails whatever its impact, and every check axe
 * could not decide fails unless a measurement passes it. It brings the page to rest first ({@link settle}), so nothing
 * the page adds once idle, such as the Navbar's sheet and its heading on a phone, arrives mid-scan (#3282).
 */
export async function scan(): Promise<GateFinding[]> {
  await settle();
  // Base UI's focus guards are excluded for the reason given in test/story-axe.ts. A pattern's live preview is a Storybook
  // frame, which axe cannot enter (frame-tested); the story test scans that page, and the docs test checks the frame's title.
  return audit({ include: [document.documentElement], exclude: [...axeExclude, "iframe[data-pattern-frame]"].map((selector) => [selector]) });
}
