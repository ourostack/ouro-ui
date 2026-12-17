import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test, type Page, type Request } from "@playwright/test";
import { pressTab } from "../../registry/ouro/e2e/ouro/story";
import family from "../src/family.json" with { type: "json" };
import { PRESET_NAMES, THEME_KEY } from "../src/themes/prepaint";
import { LOG, TANKS } from "../src/voyage/stage/copy";
import shipComponents from "../src/docs/ship-components.json" with { type: "json" };
import { SHIP_PAGES } from "../src/docs/ships";
import { diagnostics } from "./diagnostics";
import { siteReady } from "./ready";

// The voyage preview against the production build (site-design.md, "Verification in CI"): the
// stored theme paints before any JavaScript, every preset passes axe in light and dark, the page
// reflows at 320px, keeps control boundaries under forced colours, moves nothing under reduced
// motion, loads only the fonts it shows, and the header works from the keyboard.

async function store(page: Page, value: { preset?: string; mode?: string }): Promise<void> {
  await page.addInitScript(([key, json]) => localStorage.setItem(key, json), [THEME_KEY, JSON.stringify(value)] as const);
}

/** The two voyage pages: the home page (the stage, the ships, the themes) and the Nautilus's own (the story and Chapter I). */
const PAGES = ["./", "nautilus/"] as const;

/** The requests each page has started and not yet finished, counted from its first settleBeforeLeaving. */
const inFlight = new WeakMap<Page, Set<Request>>();

/**
 * Lets the page finish loading before a test navigates it again. WebKit's goto sometimes fails with
 * "WebKit encountered an internal error" when it replaces a voyage page whose islands are still
 * loading their chunks: 9 of 10,800 same-page navigations failed this way, and none of 5,400 that
 * waited for the network to go quiet first (probe #345). A person reads a page once it has loaded,
 * which is what these tests check, not a navigation in the middle of loading.
 *
 * The "networkidle" load state is reached once per navigation, so it does not wait for what the page
 * fetches after that: a lazy picture or an island's chunk that a test's scroll brings near the
 * screen (#654). So the page's own requests are counted too, and the wait lasts until none is open.
 */
async function settleBeforeLeaving(page: Page): Promise<void> {
  let pending = inFlight.get(page);
  if (!pending) {
    const requests = new Set<Request>();
    page.on("request", (request) => requests.add(request));
    page.on("requestfinished", (request) => requests.delete(request));
    page.on("requestfailed", (request) => requests.delete(request));
    inFlight.set(page, (pending = requests));
  }
  if (!page.url().startsWith("http")) return;
  await page.waitForLoadState("networkidle");
  await expect.poll(() => [...pending].map((request) => request.url()), { message: "the page's requests finish before it is left" }).toEqual([]);
}

async function open(page: Page, path: (typeof PAGES)[number] = "./"): Promise<void> {
  await settleBeforeLeaving(page);
  await page.goto(path);
  await expect(page.locator("html[data-site-ready]")).toBeAttached();
}

const colours = (page: Page) =>
  page.evaluate(() => ({
    background: getComputedStyle(document.body).backgroundColor,
    heading: getComputedStyle(document.querySelector("h1")!).color,
    font: getComputedStyle(document.querySelector("h1")!).fontFamily,
  }));

test("a stored preset paints from the server HTML, before the client entry runs", async ({ browser }) => {
  const manifest = JSON.parse(readFileSync(resolve("site/dist/.vite/manifest.json"), "utf8")) as Record<string, { file: string }>;
  const entry = manifest["index.html"]!.file;
  const hydrated = await browser.newContext();
  const page = await hydrated.newPage();
  await store(page, { preset: "abyss", mode: "dark" });
  await open(page);
  const expected = await colours(page);
  await hydrated.close();
  const plain = await browser.newContext();
  const fresh = await plain.newPage();
  await open(fresh);
  expect((await colours(fresh)).background, "Abyss dark differs from the default").not.toBe(expected.background);
  await plain.close();

  const blocked = await browser.newContext();
  const bare = await blocked.newPage();
  let refused = 0;
  await bare.route(`**/${entry}`, (route) => {
    refused++;
    return route.abort();
  });
  await store(bare, { preset: "abyss", mode: "dark" });
  await bare.goto("./");
  await bare.waitForLoadState("load");
  expect(refused).toBe(1);
  await expect(bare.locator("html")).toHaveAttribute("data-theme", "abyss");
  await expect(bare.locator("html")).toHaveClass(/\bdark\b/);
  await expect(bare.locator("html[data-site-ready]")).toHaveCount(0);
  expect(await colours(bare)).toEqual(expected);
  // The picker's label and the pressed preset are the stored one's too, before any hydration.
  await expect(bare.locator(".site-theme-picker [data-ouro-part='trigger']")).toHaveAccessibleName(/Abyss/);
  await expect(bare.locator(".site-theme-picker [data-ouro-part='trigger']")).not.toHaveAccessibleName(/Pearl/);
  expect(await bare.locator("[data-site-sample] .site-window-bar").innerText()).toMatch(/^before-we-dive\.tsx\s+Abyss$/);
  await expect(bare.locator('#themes [data-site-preset="abyss"]')).toHaveAttribute("aria-pressed", "true");
  await expect(bare.locator('#themes [data-site-preset="pearl"]')).toHaveAttribute("aria-pressed", "false");
  await expect(bare.locator('#themes [data-site-preset="abyss"]')).toHaveCSS("box-shadow", /inset/);
  await expect(bare.locator('#themes [data-site-preset="pearl"]')).not.toHaveCSS("box-shadow", /inset/);
  // The hero's row of theme dots says the same.
  await expect(bare.locator('[data-site-hero-paint] [role=option][data-preset="abyss"]')).toHaveAttribute("aria-selected", "true");
  await expect(bare.locator('[data-site-hero-paint] [role=option][data-preset="live"]')).toHaveAttribute("aria-selected", "false");
  await blocked.close();
});

// The strict audits of every preset and of Live's skies are in voyage-presets.spec.ts and
// voyage-live.spec.ts, so the end-to-end shards can split them (scripts/shard.mjs e2e).

test("reflows at 320 CSS pixels (400% zoom) in every preset without scrolling sideways", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of PAGES) {
    for (const preset of PRESET_NAMES) {
      await store(page, { preset });
      await open(page, path);
      const overflow = await page.evaluate(() => ({ scroll: document.documentElement.scrollWidth, client: document.documentElement.clientWidth }));
      expect(overflow.scroll, `${path} ${preset}`).toBeLessThanOrEqual(overflow.client);
    }
  }
});

/**
 * The home headline's layout: its box height in line-heights, and how many words sit on each visual
 * line. Each word's line is read from its own Range rect, so a wrap shows even where the box height
 * would hide it.
 */
async function headlineLayout(page: Page): Promise<{ lines: number; wordsPerLine: number[] }> {
  return page.locator("h1").first().evaluate((heading) => {
    const lineHeight = parseFloat(getComputedStyle(heading).lineHeight);
    const rows = new Map<number, number>();
    const walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      for (const word of (node.textContent ?? "").matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(node, word.index);
        range.setEnd(node, word.index + word[0].length);
        const top = Math.round(range.getBoundingClientRect().top);
        rows.set(top, (rows.get(top) ?? 0) + 1);
      }
    }
    return { lines: Math.round(heading.getBoundingClientRect().height / lineHeight), wordsPerLine: [...rows.values()] };
  });
}

for (const viewport of [
  { width: 1280, height: 800 },
  { width: 1440, height: 900 },
]) {
  test(`the home headline is at most two lines at ${viewport.width}×${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await open(page);
    const layout = await headlineLayout(page);
    expect(layout.lines).toBeLessThanOrEqual(2);
    expect(layout.wordsPerLine.length).toBeLessThanOrEqual(2);
  });
}

test("the home headline never leaves a single word alone on a line at 390×844", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const layout = await headlineLayout(page);
  expect(Math.min(...layout.wordsPerLine)).toBeGreaterThanOrEqual(2);
});

/**
 * Parts that draw no boundary of their own under forced colours on a given page, since the
 * conformance matrix (#133) gave segmented-control segments, the collapsible trigger and the
 * reorderable handle one, and #3103 made a plain-variant Button stay borderless at rest, its
 * focus-visible outline still marking it: the toolbar button on both pages, and the chat demo's
 * own members button, a plain Button too, on nautilus only. The test fails once any other part on
 * that page loses its boundary.
 */
const FORCED_COLOURS_GAPS: Record<(typeof PAGES)[number], string[]> = {
  "./": ["button/root"],
  "nautilus/": ["button/root", "chat-header/members"],
};

for (const path of PAGES) test(`keeps every control's boundary under forced colours${path === "./" ? "" : ` on ${path}`}`, async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, path);
  if (path === "./") {
    // The ship's log fold holds lines only once something happens, so make something happen. The
    // stage writes the line in a transition, after the switch's own paint, so the click returns
    // before it; scan once the crew's newest line says it (and the fold has it).
    await page.locator("#stage").scrollIntoViewIfNeeded();
    await expect(page.locator("#stage[data-stage-hydrated]")).toBeAttached();
    await page.getByRole("switch", { name: "Forward tank", exact: true }).click();
    await expect(page.locator("[data-stage-crew]")).toContainText(LOG.tankFull(TANKS[0].noun, 1).text);
  } else {
    for (const chapter of ["chapter-one", "chapter-two", "chapter-three"]) {
      await page.locator(`#${chapter}`).scrollIntoViewIfNeeded();
      await expect(page.locator(`#${chapter}[data-chapter-ready]`)).toBeAttached();
    }
  }
  const bare = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>("main [data-ouro-control], header [data-ouro-control]")]
      .filter((element) => element.checkVisibility() && element.getBoundingClientRect().width > 1)
      .filter((element) => element.closest("a") === null && element.tagName !== "A")
      .filter((element) => {
        const outlined = (node: Element) => {
          const style = getComputedStyle(node);
          const border = ["Top", "Right", "Bottom", "Left"].some(
            (side) => parseFloat(style.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0 && style.getPropertyValue(`border-${side.toLowerCase()}-style`) !== "none",
          );
          return border || (style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0);
        };
        // A control's boundary may be drawn by the element itself, its visible box (a switch's
        // track, a radio's circle), for an input inside it, the part that holds it (a slider's thumb),
        // or the frame just outside its own field (a Composer's frame around its plain text area).
        const own = element.getAttribute("data-ouro-control");
        const holders: Element[] = [];
        for (let node = element.parentElement; node; node = node.parentElement) {
          const root = node.getAttribute("data-ouro");
          if (root !== null && root !== "field" && root !== own) break;
          holders.push(node);
        }
        return !outlined(element) && ![...element.querySelectorAll("*")].some(outlined) && !holders.some(outlined);
      })
      .map((element) => `${element.getAttribute("data-ouro-control")}/${element.getAttribute("data-ouro-part")}`),
  );
  expect([...new Set(bare)].sort()).toEqual([...FORCED_COLOURS_GAPS[path]].sort());
});

test("moves nothing under reduced motion: repainting, the picker and the dialog only fade and change colour", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { __motion: string[] }).__motion = seen;
    const allowed = new Set(["offset", "computedOffset", "easing", "composite", "opacity", "color", "backgroundColor", "borderColor", "borderTopColor", "borderRightColor", "borderBottomColor", "borderLeftColor", "outlineColor", "fill", "stroke", "textDecorationColor", "boxShadow", "stopColor", "stopOpacity"]);
    const watch = () => {
      for (const animation of document.getAnimations()) {
        const effect = animation.effect as KeyframeEffect | null;
        for (const frame of effect?.getKeyframes() ?? []) {
          for (const property of Object.keys(frame)) if (!allowed.has(property)) seen.push(`${property} on ${(effect?.target as Element | null)?.tagName}`);
        }
      }
      requestAnimationFrame(watch);
    };
    watch();
  });
  await page.getByRole("group", { name: "Presets" }).getByRole("button", { name: "Coral", exact: true }).click();
  // The themes section is an island that hydrates as it nears the screen, so a press there before it
  // has is made again once it has: the repaint is waited for, so the picker's press comes after it.
  await expect(page.locator("html")).toHaveAttribute("data-theme", "coral");
  await page.locator(".site-theme-picker [data-ouro-part='trigger']").click();
  await page.getByRole("radio", { name: "Submerged" }).click();
  await page.keyboard.press("Escape");
  await page.locator("[data-site-dive-trigger]").click();
  // real clock: a confirm dialog, which stays open until answered.
  await expect(page.getByRole("dialog", { name: "Dive to 300 fathoms?" })).toBeVisible();
  await page.getByRole("button", { name: "Not yet" }).click();
  await page.getByRole("checkbox", { name: "Fill the ballast tanks" }).click();
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => [...new Set((window as unknown as { __motion: string[] }).__motion)])).toEqual([]);
});

test("loads Geist, Geist Mono and the looks' wordmark subsets, and a preset's display face only once it is chosen", async ({ page }) => {
  const requested: string[] = [];
  page.on("request", (request) => {
    const match = /\/fonts\/([^/]+\.woff2)$/.exec(new URL(request.url()).pathname);
    if (match) requested.push(match[1]!);
  });
  // A preset's reveal is a view transition, which a loaded WebKit can take over 5 s to capture before it applies the
  // preset and so requests its face (#4543). Without motion the preset applies at once; the reveal is not this test's.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  await page.evaluate(() => document.fonts.ready);
  // The picker names each look in its own face, from a subset holding just that name's letters (themes.mts, wordmark).
  const wordmarks = ["chart-fell", "cormorant-garamond", "fraunces", "nunito", "space-grotesk"].map((face) => `${face}-wordmark-5.3.0.woff2`);
  const wordmarkFamilies = ["Chart Fell Wordmark", "Cormorant Garamond Wordmark", "Fraunces Wordmark", "Nunito Wordmark", "Space Grotesk Wordmark"];
  // WebKit fetches a preloaded font a second time (from cache) when the @font-face uses it.
  expect([...new Set(requested)].sort()).toEqual(["geist-5.3.0.woff2", "geist-mono-5.3.0.woff2", ...wordmarks].sort());
  // "Ouro Text" and "* Fallback" are local() metric faces; they fetch nothing.
  const loaded = () =>
    page.evaluate(() =>
      [...document.fonts]
        .filter((face) => face.status === "loaded" && !face.family.includes("Ouro Text") && !face.family.includes("Fallback"))
        .map((face) => face.family.replaceAll('"', ""))
        .sort(),
    );
  expect(await loaded()).toEqual(["Geist", "Geist Mono", ...wordmarkFamilies].sort());
  await page.getByRole("group", { name: "Presets" }).getByRole("button", { name: "Abyss", exact: true }).click();
  await expect.poll(loaded).toEqual(["Geist", "Geist Mono", "Space Grotesk", ...wordmarkFamilies].sort());
  expect(requested).toContain("space-grotesk-5.3.0.woff2");
  expect(requested.filter((file) => !/^(geist|geist-mono|space-grotesk)-5\.3\.0\.woff2$/.test(file) && !wordmarks.includes(file))).toEqual([]);
});

test("swapping Geist in after first paint on /composed-ui/ at 390px stays well under the 0.1 layout-shift budget", async ({ browser, browserName }) => {
  // LayoutShift PerformanceEntry is Chromium-only (WebKit does not emit layout-shift entries).
  test.skip(browserName !== "chromium", "layout-shift PerformanceEntry is Chromium-only");
  const baseURL = test.info().project.use.baseURL;
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    ...(baseURL ? { baseURL } : {}),
    ignoreHTTPSErrors: true,
  });
  const page = await context.newPage();
  try {
    await page.addInitScript(() => {
      (window as unknown as { __cls: number }).__cls = 0;
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries() as Array<PerformanceEntry & { value: number; hadRecentInput: boolean }>) {
          if (!entry.hadRecentInput) (window as unknown as { __cls: number }).__cls += entry.value;
        }
      }).observe({ type: "layout-shift", buffered: true });
    });
    let release!: () => void;
    const hold = new Promise<void>((done) => {
      release = done;
    });
    await page.route("**/fonts/geist-*.woff2", async (route) => {
      await hold;
      await route.continue();
    });
    await page.goto("composed-ui/", { waitUntil: "domcontentloaded" });
    // Wait until stylesheets apply and the page paints in Geist Fallback, forcing a post-paint swap (#6163).
    await page.waitForFunction(() => {
      const line = document.querySelector<HTMLElement>(".story-world-line");
      return line !== null && getComputedStyle(line).fontSize === "20px";
    });
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    release();
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
    expect(cls, "CLS when Geist swaps in after first paint on /composed-ui/ at 390px").toBeLessThan(0.05);
  } finally {
    await context.close();
  }
});

test("the header works from the keyboard: picker, mode, X-ray and the command palette, with focus returned", async ({ page }) => {
  // A preset's reveal is a view transition, and a loaded WebKit took up to 5 s to capture the page
  // before it made the change. Without motion the change applies at once, so the test times only the
  // keys it checks; the reveal is the swatches test's to check (src/voyage/voyage.test.tsx).
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1440, height: 900 });
  await store(page, { preset: "pearl", mode: "light" });
  await open(page);
  const trigger = page.locator(".site-theme-picker [data-ouro-part='trigger']");
  await page.locator("body").focus();
  // First the skip link, then the family bar's sites, in the family's order, then the site's own bar.
  await pressTab(page);
  await expect(page.getByRole("link", { name: "Skip to main content", exact: true })).toBeFocused();
  await expect(page.getByRole("link", { name: "Skip to main content", exact: true })).toHaveAttribute("href", "#main");
  await expect(page.locator("main#main")).toHaveCount(1);
  for (const site of family.links) {
    await pressTab(page);
    await expect(page.getByRole("navigation", { name: "Ouro family", exact: true }).getByRole("link", { name: site.label, exact: true })).toBeFocused();
  }
  for (const [role, name] of [
    ["link", "Ouro UI"],
    ["button", "Platforms"],
    ["button", "Parts"],
    ["button", "Proof"],
    ["button", "Docs"],
  ] as const) {
    await pressTab(page);
    await expect(page.getByRole("banner").getByRole(role, { name, exact: true })).toBeFocused();
  }
  await pressTab(page);
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAccessibleName(/Theme: Pearl/);
  await page.keyboard.press("Enter");
  const popup = page.getByRole("dialog", { name: "Theme" });
  // real clock: the theme picker's popup stays open until it is closed; no timer ends it.
  await expect(popup).toBeVisible();
  expect(await page.evaluate(() => scrollY)).toBe(0);
  // The themes are a row of options and one Tab stop, the chosen one's: arrows walk them, Enter picks one.
  const themes = popup.getByRole("listbox", { name: "Theme" });
  const theme = (name: string) => themes.getByRole("option", { name, exact: true });
  await pressTab(page);
  await expect(theme("Pearl")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(theme("Sky")).toBeFocused();
  for (const name of ["Pearl", "Abyss"]) {
    await page.keyboard.press("ArrowRight");
    await expect(theme(name)).toBeFocused();
  }
  await page.keyboard.press("Enter");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "abyss");
  for (const name of ["Brass", "Chart", "Coral", "Cookbook"]) {
    await page.keyboard.press("ArrowRight");
    await expect(theme(name)).toBeFocused();
  }
  // The stored mode is light, so Tab lands on Surfaced, the checked one; one arrow on is Submerged.
  await pressTab(page);
  await expect(page.getByRole("radio", { name: "Surfaced" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  await page.keyboard.press("Escape");
  await expect(popup).toBeHidden();
  await expect(trigger).toBeFocused();
  await pressTab(page);
  const xray = page.getByRole("switch", { name: "X-ray" });
  await expect(xray).toBeFocused();
  await page.keyboard.press("Space");
  await expect(xray).toBeChecked();
  await expect(page.locator("[data-ouro-inspector-outline]").first()).toBeAttached();
  await page.keyboard.press("Escape");
  await expect(xray).not.toBeChecked();
  await pressTab(page);
  const search = page.getByRole("button", { name: /Search/ });
  await expect(search).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("combobox", { name: "Search commands" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(search).toBeFocused();
  expect(JSON.parse((await page.evaluate((key) => localStorage.getItem(key), THEME_KEY))!)).toEqual({ preset: "abyss", mode: "dark" });
});

test("the old /voyage/ address sends the reader to the home page", async ({ page }) => {
  await page.goto("voyage/");
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator("html[data-site-ready]")).toBeAttached();
  expect(new URL(page.url()).pathname).toBe("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});

for (const path of PAGES) {
  test(`?xray turns X-ray on at load${path === "./" ? "" : ` on ${path}`}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${path}?xray`);
    await expect(page.locator("html[data-site-ready]")).toBeAttached();
    await expect(page.getByRole("switch", { name: "X-ray" })).toBeChecked();
    await expect(page.locator("[data-ouro-inspector-outline]").first()).toBeAttached();
  });
}

// Every component a docs page links on a ship page (ship-components.json, from the built pages'
// HTML) is one X-ray finds there and points out: on the screen, its outline the spotlit one.
for (const ship of SHIP_PAGES) {
  test(`?xray=<item> points out each component the docs link on ${ship.path}`, async ({ page }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    const items = Object.entries(shipComponents.items).filter(([, paths]) => paths.includes(ship.path)).map(([item]) => item);
    expect(items.length).toBeGreaterThan(3);
    for (const item of items) {
      await settleBeforeLeaving(page);
      await page.goto(`.${ship.path}?xray=${item}`);
      await siteReady(page);
      const bar = page.getByRole("region", { name: "X-ray" });
      await expect(bar.getByRole("status"), item).toHaveText(`Showing ${item}`);
      const spotlit = page.locator("[data-ouro-inspector-outline][data-spotlight]");
      await expect(spotlit, item).toHaveCount(1);
      await expect(spotlit.getByRole("link", { includeHidden: true }), item).toHaveText(item);
      await expect.poll(async () => {
        const box = await spotlit.boundingBox();
        return !!box && box.y < 900 && box.y + box.height > 0;
      }, { message: `${item} comes onto the screen` }).toBe(true);
    }
  });
}

test("the home page's Nautilus card leads to the Nautilus's page, with X-ray on from its X-ray link", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  const card = page.locator("[data-site-ship='ship-nautilus']");
  await card.getByRole("link", { name: "X-ray it" }).click();
  await expect(page).toHaveURL(/\/nautilus\/\?xray$/);
  await expect(page.locator("html[data-site-ready]")).toBeAttached();
  await expect(page.getByRole("switch", { name: "X-ray" })).toBeChecked();
});

test("typing nemo on the built page brings the Nautilus by with a toast, once a visit", async ({ page }) => {
  const errors = diagnostics(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "nautilus/");
  await page.keyboard.type("nemo");
  const nemo = page.locator('[data-egg="nemo"]');
  // The painted ship, loaded from the built site's own files.
  const ship = nemo.locator(".egg-ship img");
  await expect(ship).toBeVisible();
  await expect.poll(() => ship.evaluate((image: HTMLImageElement) => image.complete && image.naturalWidth > 0)).toBe(true);
  await expect(page.locator("[data-ouro-toast-title]", { hasText: "Captain Nemo waves hello!" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(nemo).toHaveCount(0);
  await page.keyboard.type("nemo");
  await page.waitForTimeout(300);
  await expect(nemo).toHaveCount(0);
  expect(errors).toEqual([]);
});
