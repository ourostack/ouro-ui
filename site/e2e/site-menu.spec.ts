import { expect, test, type Browser, type Page } from "@playwright/test";
import { filmTops, pressTab } from "../../registry/ouro/e2e/ouro/story";
import family from "../src/family.json" with { type: "json" };
import { APPLE_PATHS } from "../src/paths";
import { heightsUntilStill, quietFrames } from "./frames";

// The site's one menu on a phone (src/voyage/site-menu.tsx): the header's menu button is the only control that opens
// navigation, on every kind of page, and nothing inside the open menu opens another. It closes on a choice, a tap
// outside and Escape, keeps focus inside while open and gives it back to its button.

const PHONE = { width: 390, height: 844 };

/**
 * Every kind of page, with the navigation landmarks it shows on a phone besides the header's (hidden) one: the family
 * strip's ("Ouro family"), which shows on a phone too, the page's own, then the family footer's ("All sites") and the
 * site's.
 */
const framed = (...own: string[]) => ["Ouro family", ...own, "All sites", "Ouro UI"];
const PAGES: ReadonlyArray<{ path: string; navs: string[] }> = [
  { path: "./", navs: framed() },
  { path: "nautilus/", navs: framed("Chapters") },
  { path: "ax/", navs: framed() },
  ...APPLE_PATHS.map((path) => ({ path: path.slice(1), navs: framed() })),
  { path: "docs/", navs: framed() },
  { path: "docs/installing/", navs: framed() },
  { path: "docs/ax-cli/", navs: framed() },
  { path: "docs/button/", navs: framed() },
  { path: "docs/tooltip/", navs: framed() },
  { path: "docs/use-timer/", navs: framed() },
];

for (const javaScriptEnabled of [false, true]) {
  test(`the phone family strip starts with its whole heading, script ${javaScriptEnabled ? "on" : "off"}`, async ({ browser, baseURL }) => {
    const context = await browser.newContext({ ...(baseURL ? { baseURL } : {}), ignoreHTTPSErrors: true, viewport: PHONE, hasTouch: true, javaScriptEnabled });
    try {
      const page = await context.newPage();
      await page.goto("docs/button/");
      const row = page.locator("[data-ouro-family-row]");
      if (javaScriptEnabled) await expect(page.locator("html[data-site-ready]")).toBeAttached();
      const position = await row.evaluate((element) => {
        const heading = element.querySelector("[data-ouro-family-heading]")!.getBoundingClientRect();
        const bounds = element.getBoundingClientRect();
        return { scrollLeft: element.scrollLeft, headingLeft: heading.left, rowLeft: bounds.left, headingRight: heading.right, rowRight: bounds.right };
      });
      expect(position.scrollLeft).toBe(0);
      expect(position.headingLeft).toBeGreaterThanOrEqual(position.rowLeft);
      expect(position.headingRight).toBeLessThanOrEqual(position.rowRight);
    } finally {
      await context.close();
    }
  });
}

async function open(page: Page, path: string): Promise<void> {
  await page.setViewportSize(PHONE);
  await page.goto(path);
  await expect(page.locator("html[data-site-ready]")).toBeAttached();
  // Where the stage is, it has judged the screen first, so a slow screen's still water is in place before the presses
  // (the press before that has its own test below). It judges only while it is in view, and on a phone it starts at the
  // fold, where a few pixels decide whether it shows (#731): it is brought into view for that, and the page goes back
  // to its top. Its verdict takes a beat and a second of frames, and on a starved screen two tries of two seconds.
  const stage = page.locator("[data-stage]");
  if (await stage.count()) {
    await stage.scrollIntoViewIfNeeded();
    // real clock: the stage judges the screen on its real frames, a beat and then a second of them, or twice two seconds.
    await expect(stage).toHaveAttribute("data-paced", "", { timeout: 10_000 });
    await page.evaluate(() => scrollTo({ top: 0, behavior: "instant" }));
  }
}

/** The menu's sheet: the dialog that holds the site's navigation. */
const sheet = (page: Page) => page.locator("[role='dialog']", { has: page.getByRole("navigation", { name: "Primary" }) });
const menuButton = (page: Page) => page.getByRole("banner").getByRole("button", { name: "Menu", exact: true });

/**
 * The shown controls under `root` that open something: a button with a popup or an expanded state, or a disclosure.
 * The theme picker opens a popover of themes, not navigation, so it is left out, and so is a fold that opens a list
 * in place inside a dialog (a Collapsible: the docs menu's folded lists): that is the menu's own content, not another menu.
 */
async function openers(page: Page, root: string): Promise<string[]> {
  return page.evaluate((selector) => {
    const shown = (element: Element) => {
      const box = element.getBoundingClientRect();
      return box.width > 0 && box.height > 0 && getComputedStyle(element).visibility !== "hidden";
    };
    return [...document.querySelectorAll(selector)]
      .flatMap((scope) => [...scope.querySelectorAll("button[aria-haspopup], button[aria-expanded], [role='button'][aria-haspopup], [role='button'][aria-expanded], summary")])
      .filter((element) => shown(element) && !element.closest(".site-theme-picker [data-ouro-part='trigger']"))
      .filter((element) => !(element.closest("[role='dialog']") && element.matches("[data-ouro-control='collapsible']:not([aria-haspopup]), [data-site-fold]")))
      .map((element) => element.getAttribute("aria-label") ?? element.textContent!.trim());
  }, root);
}

/**
 * Opens the menu and waits for it to slide into place. `open` has waited for the page to be ready, and a press before
 * that is answered too (#672), so one press opens it. It is pressed once, with the action's own timeout: a retry on a
 * page drawing a frame a second or more (CI's WebKit) read the button before the last press had landed and pressed
 * again, closing the menu it had just opened, until the test ran out (#681).
 */
async function openMenu(page: Page): Promise<void> {
  await menuButton(page).click();
  // real clock: the menu stays open until it is closed; no timer ends it.
  await expect(sheet(page)).toBeVisible();
  await settled(page);
  await expect(sheet(page).locator("[data-site-menu-list]")).toHaveCSS("visibility", "visible");
}

/**
 * The folds have finished sliding: nothing in the sheet runs a finite animation (the "you're here" ping goes on), and two
 * reads of where its folds sit agree. A fold opening slides the folds below it down, and on CI's WebKit a click aimed at
 * one of them while it still moved could land on the gap it left.
 */
async function foldsStill(page: Page): Promise<void> {
  const place = () =>
    sheet(page).evaluate((element) => {
      const moving = element.getAnimations({ subtree: true }).some((animation) => animation.playState === "running" && animation.effect?.getTiming().iterations !== Infinity);
      return moving ? "moving" : [...element.querySelectorAll("[data-site-menu-group]")].map((group) => Math.round(group.getBoundingClientRect().y)).join(",");
    });
  let last = "";
  await expect
    .poll(async () => {
      const now = await place();
      const same = now !== "moving" && now === last;
      last = now;
      return same;
    })
    .toBe(true);
}

/**
 * The sheet has finished moving: it has left its starting style, nothing runs or waits to run on it (the "you're here" ping inside
 * may go on), and two reads of its place agree. The starting style parks it off-screen before the slide begins, where two
 * reads would agree too.
 */
async function settled(page: Page): Promise<void> {
  const place = () =>
    sheet(page).evaluate((element) =>
      // Only an animation still running or about to: a finished one that stays attached (a fill) moves nothing (#709).
      element.hasAttribute("data-starting-style") ||
      element.hasAttribute("data-ending-style") ||
      element.getAnimations().some((animation) => animation.playState === "running" || animation.pending)
        ? "moving"
        : `${element.getBoundingClientRect().x}`,
    );
  let last = "";
  await expect
    .poll(async () => {
      const now = await place();
      const same = now !== "moving" && now === last;
      last = now;
      return same;
    })
    .toBe(true);
}

for (const { path, navs } of PAGES) {
  test(`on a phone, /${path} has one menu, and nothing in it opens another`, async ({ page }) => {
    await open(page, path);
    // The page's navigation chrome: the header and any navigation or sidebar outside the page's own content.
    expect(await openers(page, "header, nav, aside")).toEqual(["Menu", "Search"]);
    const shownNavs = await page.getByRole("navigation").evaluateAll((elements) =>
      elements.filter((element) => element.getBoundingClientRect().height > 0).map((element) => element.getAttribute("aria-label")),
    );
    expect(shownNavs).toEqual(navs);
    await openMenu(page);
    expect(await openers(page, "[role='dialog']")).toEqual([]);
    // The page you are on is marked, once.
    await expect(sheet(page).locator('[aria-current="page"]')).toHaveCount(1);
    await expect(sheet(page).locator('[aria-current="page"]')).toBeInViewport();
    // The family's sites are in the strip over the bar on a phone too, not in the menu.
    await expect(sheet(page).getByText("Ouro family", { exact: true })).toHaveCount(0);
    await expect(page.locator('[data-ouro="family-bar"] [aria-current="true"]')).toHaveAttribute("href", family.links.find((site) => site.id === "ouro-ui")!.href);
    // Nothing sticks out of the window sideways.
    // Polled, because a loaded WebKit can still be sliding the sheet in after it has looked still.
    await expect.poll(async () => (await sheet(page).boundingBox())!.x).toBeGreaterThanOrEqual(0);
    const box = (await sheet(page).boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(PHONE.width);
  });
}

test("the site's CSS has no rule that makes an open restyle more than it changes", async ({ page }) => {
  // Two kinds of rule made each open of the menu restyle the whole page or the whole sheet in Chrome, once per change,
  // and so cost the press tens of ms on a slow phone: a bare :has() (every element, the page's root too, then hangs on
  // what the focus or a new node does), and a group-* variant on an attribute each sheet, menu and popover toggles as
  // it opens (Tailwind writes it as `.x:is(:where(.group)[data-open] *)`, which Chrome cannot narrow to `.x`).
  for (const path of ["./", "docs/button/"]) {
    await page.goto(path);
    await expect(page.locator("html[data-site-ready]")).toBeAttached();
    const offenders = await page.evaluate(() => {
      const found: string[] = [];
      const walk = (rules: CSSRuleList) => {
        for (const rule of rules) {
          if ("cssRules" in rule && (rule as CSSGroupingRule).cssRules) walk((rule as CSSGroupingRule).cssRules);
          const selector = (rule as CSSStyleRule).selectorText;
          if (!selector) continue;
          for (const part of selector.split(",")) {
            const one = part.trim();
            if (one.startsWith(":has(") || /:is\(:where\(\.(group|peer)[^)]*\)\[data-(open|closed|starting-style|ending-style)\]/.test(one)) found.push(one);
          }
        }
      };
      for (const sheet of document.styleSheets) walk(sheet.cssRules);
      return found;
    });
    expect(offenders, path).toEqual([]);
  }
});

test("on a phone the menu lists every platform's four pages, then every part's, the page you are on marked", async ({ page }) => {
  await open(page, "apple/hx/");
  await openMenu(page);
  await expect(sheet(page).getByRole("link", { name: "Ouro HX for Apple" })).toHaveAttribute("aria-current", "page");
  const paths = async () => sheet(page).getByRole("link").evaluateAll((elements) => elements.map((element) => new URL((element as HTMLAnchorElement).href).pathname));
  const byPlatform = await paths();
  for (const path of ["/", "/nautilus/", "/apple/", "/apple/hx/", "/apple/ax/", "/apple/start/", "/windows/", "/windows/hx/", "/windows/ax/", "/windows/start/", "/android/", "/android/hx/", "/android/ax/", "/android/start/", "/docs/installing/", "/proof/"]) expect(byPlatform).toContain(path);
  await sheet(page).getByRole("radio", { name: "By part" }).click();
  await expect(sheet(page).getByRole("link", { name: "Ouro HX", exact: true })).toBeVisible();
  const byPart = await paths();
  for (const path of ["/hx/", "/ax/", "/actions/", "/composed-ui/", "/xray/", "/apple/feel/", "/apple/reins/", "/hackamore/"]) expect(byPart).toContain(path);
});

test("on a docs page the menu holds every component, with a search for any docs page", async ({ page }) => {
  await open(page, "docs/button/");
  await openMenu(page);
  // Opening it does not put the keyboard up: focus starts on the sheet, not the search.
  expect(await page.evaluate(() => document.activeElement?.tagName)).not.toBe("INPUT");
  await expect(sheet(page).getByRole("link", { name: "Button", exact: true })).toHaveAttribute("aria-current", "page");
  // It opens on the heading of the page's list, which is open, the others folded.
  await expect(sheet(page).getByRole("button", { name: /^Actions \d+ pages$/ })).toHaveAttribute("aria-expanded", "true");
  // Its heading sits just under the search, not wherever the page's row happened to land.
  const under = (await sheet(page).locator("[data-site-menu-pinned]").boundingBox())!;
  const actions = (await sheet(page).getByRole("button", { name: /^Actions \d+ pages$/ }).boundingBox())!;
  expect(actions.y - (under.y + under.height)).toBeGreaterThanOrEqual(-4);
  expect(actions.y - (under.y + under.height)).toBeLessThanOrEqual(24);
  await expect(sheet(page).getByRole("button", { name: /^Forms \d+ pages$/ })).toHaveAttribute("aria-expanded", "false");
  const search = sheet(page).getByRole("searchbox", { name: "Find a page or component" });
  await search.fill("segmented");
  await expect(sheet(page).getByRole("link", { name: "SegmentedControl", exact: true })).toBeVisible();
  await expect(sheet(page).getByRole("link", { name: "Toggle", exact: true })).toHaveCount(0);
  for (const [query, name] of [["install", "Installing"], ["shadcn", "Switching from shadcn"], ["nautilus", "The Nautilus"], ["github", "GitHub"], ["overview", "Docs"], ["ouro ax guide", "Ouro AX guide"]] as const) {
    await search.fill(query);
    await expect(sheet(page).getByRole("link", { name, exact: true })).toBeVisible();
  }
  // A link off the site keeps its own address, and its address is not a name to find it by.
  await search.fill("github");
  await expect(sheet(page).getByRole("link", { name: "GitHub", exact: true })).toHaveAttribute("href", "https://github.com/ourostack/ouro-ui");
  await expect(sheet(page).getByRole("link", { name: "GitHub", exact: true })).toContainText("↗");
  await search.fill("ourostack");
  await expect(sheet(page).getByRole("link", { name: "GitHub", exact: true })).toHaveCount(0);
  // The guide and the section it shares a name with are told apart, as in the menu.
  await search.fill("ouro ax");
  await expect(sheet(page).getByRole("link", { name: "Ouro AX", exact: true })).toHaveCount(1);
  await expect(sheet(page).getByRole("link", { name: "Ouro AX guide", exact: true })).toHaveCount(1);
  // "/docs/" is in every docs page's address, not in its name.
  await search.fill("docs");
  await expect(sheet(page).getByRole("link", { name: "Theming", exact: true })).toHaveCount(0);
  await search.fill("no such page at all");
  // The link's word joiner (glue for its external icon) is aria-hidden but still part of
  // the DOM text a plain toHaveText reads, right before the icon's sr-only label.
  await expect(sheet(page).getByRole("status")).toHaveText(
    "Nothing aboard by that name. Want one? Ask for “no such page at all”\u2060 (opens in a new tab)",
  );
  await expect(sheet(page).getByRole("status").getByRole("link")).toHaveAttribute("href", /\/issues\/new\?title=Component\+request%3A\+no\+such\+page\+at\+all&/);
  // Escape clears a search before it closes the menu.
  await search.press("Escape");
  await expect(search).toHaveValue("");
  await expect(sheet(page)).toBeVisible();
  // With nothing typed, Escape closes the menu.
  await search.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  await expect(menuButton(page)).toBeFocused();
  await openMenu(page);
  await search.fill("ax-cli");
  await sheet(page).getByRole("link", { name: "ax-cli", exact: true }).click();
  await expect(page).toHaveURL(/\/docs\/ax-cli\/$/);
});

test("on any docs page the menu lists the guides and the components, as the sidebar does, each list folded", async ({ page }) => {
  await open(page, "docs/theming/");
  await openMenu(page);
  await expect(sheet(page).getByRole("link", { name: "Theming", exact: true })).toHaveAttribute("aria-current", "page");
  // Only the list with the page you are on is open.
  await expect(sheet(page).getByRole("button", { name: /^More guides \d+ pages$/ })).toHaveAttribute("aria-expanded", "true");
  const navigation = sheet(page).getByRole("button", { name: /^Navigation \d+ pages$/ });
  await expect(navigation).toHaveAttribute("aria-expanded", "false");
  await navigation.click();
  await foldsStill(page);
  await sheet(page).getByRole("link", { name: "SegmentedControl", exact: true }).click();
  await expect(page).toHaveURL(/\/docs\/segmented-control\/$/);
  await expect(page.locator("html[data-site-ready]")).toBeAttached();
  await openMenu(page);
  await expect(sheet(page).getByRole("button", { name: /^More guides \d+ pages$/ })).toHaveAttribute("aria-expanded", "false");
  // A guide that shares a section's name says it is the guide, so no two links share a name.
  await sheet(page).getByRole("button", { name: /^More guides \d+ pages$/ }).click();
  await expect(sheet(page).getByRole("link", { name: "Ouro AX guide", exact: true })).toBeVisible();
  // Ouro AX's parts fold under Ouro AX, by part.
  await sheet(page).getByRole("radio", { name: "By part" }).click();
  await expect(sheet(page).getByRole("link", { name: "Ouro AX", exact: true })).toHaveCount(1);
  await foldsStill(page);
  await sheet(page).getByRole("button", { name: /^Ouro AX, part by part \d+ pages$/ }).click();
  await expect(sheet(page).getByRole("link", { name: "ax-cli", exact: true })).toBeVisible();
  // A helper's page is in its component's group, after the components.
  await page.goto("docs/use-timer/");
  await expect(page.locator("html[data-site-ready]")).toBeAttached();
  await openMenu(page);
  await expect(sheet(page).getByRole("button", { name: /^Feedback \d+ pages$/ })).toHaveAttribute("aria-expanded", "true");
  await expect(sheet(page).getByRole("link", { name: "useTimer", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(sheet(page).getByRole("link", { name: "Timer", exact: true })).toBeVisible();
});

test("on a phone Enter in the docs search opens the first page it found", async ({ page }) => {
  await open(page, "docs/button/");
  await openMenu(page);
  const search = sheet(page).getByRole("searchbox", { name: "Find a page or component" });
  await search.fill("shadcn");
  await search.press("Enter");
  await expect(page).toHaveURL(/\/docs\/switching-from-shadcn\/$/);
});

test("on a phone the arrow keys walk the docs search's results, and up from the first goes back to the search", async ({ page }) => {
  await open(page, "docs/button/");
  await openMenu(page);
  const search = sheet(page).getByRole("searchbox", { name: "Find a page or component" });
  await search.fill("menu");
  const results = sheet(page).locator("nav a[href]");
  await search.press("ArrowDown");
  await expect(results.nth(0)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(results.nth(1)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(results.nth(0)).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(search).toBeFocused();
});

test("on a phone the menu's Search, away from the docs, opens the bar's search palette", async ({ page }) => {
  await open(page, "nautilus/");
  await openMenu(page);
  await sheet(page).getByRole("button", { name: "Search", exact: true }).click();
  await expect(sheet(page)).toHaveCount(0);
  // real clock: the palette stays open until it is closed; no timer ends it.
  await expect(page.getByRole("dialog", { name: "Command palette" })).toBeVisible();
  // Search was pressed, so the field has focus, ready to type.
  const field = page.getByRole("dialog", { name: "Command palette" }).locator("input[data-ouro-part='input']");
  // real clock: focus stays in the field until something moves it; no timer does.
  await expect(field).toBeFocused();
  // It finds what the menu lists, and every component and guide.
  for (const [query, name] of [["feel", "Ouro Feel"], ["toggle", "Toggle"], ["theming", "Theming"], ["timer", "useTimer"], ["installing", "Installing"], ["ouro ax guide", "Ouro AX guide"], ["overview", "Docs"]] as const) {
    await field.fill(query);
    await expect(page.getByRole("option", { name: new RegExp(`^${name}\\b`) }).first()).toBeVisible();
  }
  await field.fill("skill");
  await expect(page.getByRole("option", { name: /Skill comparison/ }).first()).toBeVisible();
  await field.fill("no such page at all");
  // real clock: the empty line stays while the search finds nothing; no timer ends it.
  await expect(page.getByRole("dialog", { name: "Command palette" }).getByText("Nothing aboard by that name. Want one?")).toBeVisible();
  // The row under it asks for what was searched, on GitHub, filled in.
  await page.evaluate(() => {
    (window as unknown as { opened: string[] }).opened = [];
    window.open = (url) => {
      (window as unknown as { opened: string[] }).opened.push(String(url));
      return null;
    };
  });
  await page.getByRole("option", { name: /^Ask for a component/ }).click();
  const opened = await page.evaluate(() => (window as unknown as { opened: string[] }).opened);
  expect(opened).toHaveLength(1);
  expect(new URL(opened[0]!).searchParams.get("title")).toBe("Component request: no such page at all");
});

/** Holds back the search palette's code until the returned function is called. */
async function holdPalette(page: Page): Promise<() => void> {
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/site-palette-[^/]*\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  return release;
}

const paletteField = (page: Page) => page.getByRole("dialog", { name: "Command palette" }).locator("input[data-ouro-part='input']");

test("on a phone the menu's Search keeps focus in the palette's field when the palette arrives while the menu is still leaving", async ({ page }) => {
  const release = await holdPalette(page);
  await open(page, "nautilus/");
  await openMenu(page);
  const menu = (await sheet(page).elementHandle())!;
  // The menu's exit waits here until the test ends it, so the palette always arrives first.
  await menu.evaluate((element: HTMLElement) => element.style.setProperty("transition-duration", "600s", "important"));
  await sheet(page).getByRole("button", { name: "Search", exact: true }).click();
  await expect(menuButton(page)).toBeFocused();
  release();
  // real clock: focus stays in the field until something moves it; no timer does.
  await expect(paletteField(page)).toBeFocused();
  await menu.evaluate((element) => element.getAnimations().forEach((animation) => animation.finish()));
  await expect(sheet(page)).toHaveCount(0);
  // real clock: focus stays in the field until something moves it; no timer does.
  await expect(paletteField(page)).toBeFocused();
  await page.keyboard.type("feel");
  await expect(paletteField(page)).toHaveValue("feel");
});

test("on a phone the menu opens on the section you are in, its row just under the top, when its row is far down", async ({ page }) => {
  await open(page, "docs/");
  await openMenu(page);
  const under = (await sheet(page).locator("[data-site-menu-pinned]").boundingBox())!;
  const row = (await sheet(page).locator('a[aria-current="page"]').boundingBox())!;
  expect(row.y - (under.y + under.height)).toBeGreaterThanOrEqual(-4);
  expect(row.y - (under.y + under.height)).toBeLessThanOrEqual(24);
});

test("on a phone the page you are on keeps its own short title on one line, with the mark beside it (#3556)", async ({ page }) => {
  await open(page, "docs/ax-adopt/");
  await openMenu(page);
  const current = sheet(page).locator('a[aria-current="page"]');
  const label = current.locator("> span").first();
  // One line of text at this size is ~20px tall (leading-5); two lines, which crowded the "you're here" mark into
  // the row used to force, come to about double that.
  expect((await label.boundingBox())!.height).toBeLessThan(28);
});

/** Opens the theme picker with one press, as `openMenu` opens the menu: a retried press could close it again (#681). */
async function openPicker(page: Page) {
  const picker = page.getByRole("dialog", { name: "Theme" });
  await page.locator(".site-theme-picker [data-ouro-part='trigger']").click();
  // real clock: the picker stays open until it is closed; no timer ends it.
  await expect(picker).toBeVisible();
  return picker;
}

test("on a phone the menu shows the looks in a row, with no button in the bar, and a press there repaints the page", async ({ page }) => {
  await open(page, "docs/button/");
  await expect(page.locator(".site-theme-picker [data-ouro-part='trigger']")).toBeHidden();
  await openMenu(page);
  const looks = sheet(page).getByRole("listbox", { name: "Theme", exact: true });
  await expect(looks.getByRole("option", { name: "Brass", exact: true })).toBeVisible();
  await looks.getByRole("option", { name: "Abyss", exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "abyss");
  await expect(looks.getByRole("option", { name: "Abyss", exact: true })).toHaveAttribute("aria-selected", "true");
  await sheet(page).getByRole("radio", { name: "Submerged" }).click();
  await expect(page.locator("html")).toHaveClass(/\bdark\b/);
});

test("on a wide screen the theme picker leaves the page as it is: a click on a link outside it follows the link", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("docs/button/");
  await expect(page.locator("html[data-site-ready]")).toBeAttached();
  await openPicker(page);
  await page.getByRole("banner").getByRole("link", { name: "Ouro UI", exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
});

test("on a phone the menu's close button closes it", async ({ page }) => {
  await open(page, "ax/");
  await openMenu(page);
  await sheet(page).locator("[data-ouro-sheet-close]").click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(menuButton(page)).toBeFocused();
});

test("on a phone the menu closes on a choice, and Back returns to the page with it closed", async ({ page }) => {
  await open(page, "./");
  await openMenu(page);
  await sheet(page).getByRole("radio", { name: "By part" }).click();
  await sheet(page).getByRole("link", { name: "Ouro AX", exact: true }).click();
  await expect(page).toHaveURL(/\/ax\/$/);
  await expect(page.locator("html[data-site-ready]")).toBeAttached();
  await expect(sheet(page)).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.locator("html[data-site-ready]")).toBeAttached();
  await expect(sheet(page)).toHaveCount(0);
  await expect(menuButton(page)).toHaveAttribute("aria-expanded", "false");
});

// The page stays free to take the menu's press: the longest gap between frames while the page sits for a second and a
// half. A stage that holds the main thread shows here (Playwright sends its press only once the page is free, so a press
// alone would hide it). CI's WebKit draws without the GPU, and there the moving fish held frames 300-460 ms apart, 18 ms with
// them still (ci.yml run 42259745492, job 128036522038): so a screen that slow gets still water once the stage has judged it
// (stage.tsx, data-paced), and this reads the frames after that. How soon the press then draws the sheet is the latency
// job's (site-menu.latency.spec.ts): there no other worker shares the CPU.
const FRAME_GAP_BUDGET = 100;
for (const path of ["./", "docs/button/"]) {
  test(`on a phone /${path === "./" ? "" : path} stays free to take the menu's press`, async ({ page }, testInfo) => {
    await open(page, path);
    if (path === "./") {
      // The frames after the stage has judged the screen, and once its scene shows the speed the control chose: on a screen
      // too slow for the fish, the one switch to still water repaints the stage (ourostack/ouro-ui#667).
      await expect(page.locator("[data-stage]")).toHaveAttribute("data-paced", "");
      const stop = await page.getByRole("radio", { name: "Stop" }).isChecked();
      await expect(page.locator(".stage-scene")).toHaveAttribute("data-speed", stop ? "stop" : "half");
    }
    // Hydration and first paint have come to rest: the read below is of a page that is done loading, not of its load.
    await quietFrames(page);
    // The page's longest gap of its own: each gap between frames, less the time in it that a worker in the page also
    // stood still. A worker runs on its own thread, so the page's own work (a stage holding its main thread) leaves it
    // ticking, while a runner that stops the whole browser stops it too (ourostack/ouro-ui#670). When in the read that
    // gap fell, and whether the stage's verdict landed during the read.
    const read = () =>
      page.evaluate(
        () =>
          new Promise<{ longest: number; gap: number; runner: number; at: number; paced: boolean }>((resolve) => {
            const stage = document.querySelector("[data-stage]");
            const pacedBefore = stage?.hasAttribute("data-paced") ?? true;
            // The worker starts, and has ticked, before the read: its start is work of the read's, not of the page's. It ticks
            // once more as it answers, so a stall at the read's end, which it answers first on waking, is closed and counted.
            const code = "const n=()=>t.push(performance.timeOrigin+performance.now());const t=[];setInterval(n,4);postMessage(0);onmessage=()=>{n();postMessage(t)};";
            const worker = new Worker(URL.createObjectURL(new Blob([code], { type: "text/javascript" })));
            const frames: number[] = [];
            let start = 0;
            const tick = (now: number) => {
              frames.push(performance.timeOrigin + now);
              if (now - start < 1500) return void requestAnimationFrame(tick);
              worker.onmessage = ({ data: ticks }: MessageEvent<number[]>) => {
                worker.terminate();
                // A worker's tick 20 ms late or more is the runner standing still: the page did not stop it.
                const stalls: [number, number][] = [];
                for (let index = 1; index < ticks.length; index++) if (ticks[index]! - ticks[index - 1]! > 20) stalls.push([ticks[index - 1]!, ticks[index]!]);
                let worst = { longest: 0, gap: 0, runner: 0, at: 0 };
                for (let index = 1; index < frames.length; index++) {
                  const [from, to] = [frames[index - 1]!, frames[index]!];
                  const runner = stalls.reduce((sum, [a, b]) => sum + Math.max(0, Math.min(to, b) - Math.max(from, a)), 0);
                  if (to - from - runner > worst.longest) worst = { longest: to - from - runner, gap: to - from, runner, at: Math.round(from - performance.timeOrigin - start) };
                }
                resolve({ ...worst, paced: pacedBefore !== (stage?.hasAttribute("data-paced") ?? true) });
              };
              worker.postMessage(0);
            };
            worker.onmessage = () =>
              requestAnimationFrame(() =>
                requestAnimationFrame((now) => {
                  start = now;
                  tick(now);
                }),
              );
          }),
      );
    const longestGap = async () => (await read()).longest;
    // A runner starved by its neighbours (CPU it shares, not a stop the worker sees) can spoil one read; a stall of the
    // page's own is in most of them. So the page is held to the middle of three reads: two within the budget pass it, two
    // over it fail it, and the third read is taken only when the first two disagree.
    const reads: Awaited<ReturnType<typeof read>>[] = [];
    const within = () => reads.filter((each) => each.longest < FRAME_GAP_BUDGET).length;
    while (within() < 2 && reads.length - within() < 2) reads.push(await read());
    const first = [...reads].sort((a, b) => a.longest - b.longest)[1]!;
    const gap = first.longest;
    const told = reads.map((each) => `${Math.round(each.longest)} of ${Math.round(each.gap)} ms`).join(", ");
    testInfo.annotations.push({ type: "frame gaps", description: `each read's longest gap of the page's own, of the gap it fell in: ${told}` });
    // Over budget: say whether the page's running animations are what holds the frames, by pausing them and reading again.
    let paused = "";
    if (gap >= FRAME_GAP_BUDGET) {
      const names = await page.evaluate(() => {
        const running = document.getAnimations().filter((animation) => animation.playState === "running");
        for (const animation of running) animation.pause();
        return running.map((animation) => (animation as CSSAnimation).animationName ?? "?");
      });
      paused = ` (with its ${names.length} running animations [${names.join(", ")}] paused: ${Math.round(await longestGap())} ms)`;
    }
    expect(
      gap,
      `the page's longest gap between frames of its own, in ms, ${first.at} ms into the read (a ${Math.round(first.gap)} ms gap, ${Math.round(first.runner)} ms of it the runner's)${first.paced ? ", as the stage judged the screen" : ""}, the middle of ${reads.length} reads [${told}]${paused}`,
    ).toBeLessThan(FRAME_GAP_BUDGET);
    // The press is taken; how soon it draws the sheet is the latency job's to judge, where no other worker shares the CPU.
    await menuButton(page).click();
    // real clock: the sheet stays open until it is closed; no timer ends it.
    await expect(sheet(page)).toBeVisible();
  });

  for (const width of [320, 360, 375, 390]) {
    test(`at ${width}px /${path === "./" ? "" : path}'s menu keeps its title and tools separate`, async ({ page }) => {
      await open(page, path);
      await page.setViewportSize({ width, height: PHONE.height });
      await openMenu(page);
      const title = await sheet(page).getByRole("heading", { name: "Menu", exact: true }).evaluate((heading) => {
        const range = document.createRange();
        range.selectNodeContents(heading);
        const box = range.getBoundingClientRect();
        return { right: box.right, bottom: box.bottom };
      });
      const minimum = await sheet(page).evaluate((element) => {
        const probe = document.createElement("span");
        probe.style.cssText = "position:absolute;width:var(--ouro-gap-min)";
        element.append(probe);
        const width = probe.getBoundingClientRect().width;
        probe.remove();
        return width;
      });
      const close = (await sheet(page).locator("[data-ouro-sheet-close]").boundingBox())!;
      const below = (await (path === "./" ? sheet(page).getByRole("heading", { name: "Home", exact: true }) : sheet(page).getByRole("searchbox")).boundingBox())!;
      const pills = sheet(page).getByRole("button", { name: /^(Search|Show X-ray)$/ });
      expect(await pills.count()).toBeGreaterThan(0);
      const chips = await Promise.all((await pills.all()).map(async (pill) => (await pill.locator("> span").boundingBox())!));
      for (const [index, chip] of chips.entries()) {
        expect(chip.y >= title.bottom
          ? chip.y - title.bottom
          : chip.x - title.right).toBeGreaterThanOrEqual(minimum);
        expect(chip.y >= close.y + close.height || chip.x + chip.width <= close.x).toBe(true);
        expect(chip.y + chip.height).toBeLessThanOrEqual(below.y);
        const next = chips[index + 1];
        if (next) expect(next.x - (chip.x + chip.width)).toBeGreaterThanOrEqual(minimum);
      }
    });
  }
}

// A slow screen's moving fish once held WebKit's frames with the menu open over them until a press never came back (CI's
// WebKit, drawing without the GPU): a press as soon as the page is ready, before the stage has judged the screen, opens it.
test("on a phone the home page takes the menu's press as soon as it is ready, before the stage has judged the screen", async ({ page }) => {
  await page.setViewportSize(PHONE);
  await page.goto("./");
  await expect(page.locator("html[data-site-ready]")).toBeAttached();
  await menuButton(page).click({ timeout: 3000 });
  // real clock: the sheet stays open until it is closed; no timer ends it.
  await expect(sheet(page)).toBeVisible({ timeout: 3000 });
});

test("on a phone the menu's first open registers no CSS property, on the home page or a docs page, so it restyles no more of the page than the sheet", async ({ page }) => {
  // Each property registered restyles the whole page; the sheet's are registered as its code loads, not on its press.
  await page.addInitScript(() => {
    const registered: string[] = [];
    (window as unknown as { __registered: string[] }).__registered = registered;
    const register = CSS.registerProperty.bind(CSS);
    CSS.registerProperty = (definition: PropertyDefinition) => {
      register(definition);
      registered.push(definition.name);
    };
  });
  await page.setViewportSize(PHONE);
  const registered = () => page.evaluate(() => (window as unknown as { __registered: string[] }).__registered);
  for (const path of ["./", "docs/button/"]) {
    await page.goto(path);
    await expect(page.locator("html[data-site-ready]")).toBeAttached();
    // The docs' header is an island: wait for its code, which registers the sheet's properties as it loads.
    await expect.poll(registered).toContain("--drawer-swipe-strength");
    const before = (await registered()).length;
    await menuButton(page).click();
    // real clock: the menu stays open until it is closed; no timer ends it.
    await expect(sheet(page)).toBeVisible();
    expect((await registered()).slice(before), path).toEqual([]);
  }
});

test("on a phone the menu closes on a tap outside it, and on Escape, with focus back on its button", async ({ page }) => {
  await open(page, "docs/button/");
  await openMenu(page);
  const box = (await sheet(page).boundingBox())!;
  await page.mouse.click(Math.round((box.x + box.width + PHONE.width) / 2), PHONE.height / 2);
  await expect(sheet(page)).toHaveCount(0);
  await expect(menuButton(page)).toBeFocused();
  expect(await page.evaluate(() => scrollY)).toBe(0);

  await openMenu(page);
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  await expect(menuButton(page)).toBeFocused();
});

test("on a phone the open menu keeps focus inside it, both ways round", async ({ page }) => {
  await open(page, "apple/");
  await menuButton(page).focus();
  await page.keyboard.press("Enter");
  // real clock: the menu stays open until it is closed; no timer ends it.
  await expect(sheet(page)).toBeVisible();
  await settled(page);
  const stops = await sheet(page).locator("a[href], button, input").count();
  const inside = () => page.evaluate(() => Boolean(document.activeElement?.closest("[role='dialog']")));
  for (let step = 0; step < stops + 2; step += 1) {
    await pressTab(page);
    // Base UI's focus guards, just outside the sheet, hand focus straight back in.
    await expect.poll(inside).toBe(true);
  }
  for (let step = 0; step < stops + 2; step += 1) {
    await pressTab(page, { shift: true });
    await expect.poll(inside).toBe(true);
  }
  await page.keyboard.press("Escape");
  await expect(menuButton(page)).toBeFocused();
});

test("on a wide screen the bar keeps its menus, marks the section you are in, and the docs sidebar and the Apple pages' row stay", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const marked = (name: string) => page.getByRole("banner").getByRole("button", { name, exact: true });
  await page.goto("apple/hx/");
  await expect(page.locator("html[data-site-ready]")).toBeAttached();
  await expect(menuButton(page)).toBeHidden();
  await expect(page.getByRole("navigation", { name: "Ouro UI for Apple" })).toBeVisible();
  await expect(marked("Platforms")).toHaveAttribute("data-current", "");
  await page.goto("docs/button/");
  await expect(page.locator("html[data-site-ready]")).toBeAttached();
  await expect(page.getByRole("navigation", { name: "Docs" })).toBeVisible();
  // The bar marks the section you are in; the sidebar alone marks the page, so a screen reader hears one current page.
  await expect(marked("Docs")).toHaveAttribute("data-current", "");
  await expect(page.locator('[aria-current="page"]')).toHaveCount(1);
  // An Ouro AX docs page is under Parts, though its address is under the docs.
  await page.goto("docs/ax-terminal/");
  await expect(page.locator("html[data-site-ready]")).toBeAttached();
  await expect(marked("Parts")).toHaveAttribute("data-current", "");
  await expect(marked("Docs")).not.toHaveAttribute("data-current");
  await page.goto("proof/");
  await expect(page.locator("html[data-site-ready]")).toBeAttached();
  await expect(marked("Proof")).toHaveAttribute("data-current", "");
});

for (const path of ["./", "docs/button/"]) {
  test(`on a phone /${path === "./" ? "" : path}'s menu keeps its pills in its title row beside the close button, over nothing`, async ({ page }) => {
    await open(page, path);
    await openMenu(page);
    const box = async (locator: ReturnType<Page["locator"]>) => (await locator.boundingBox())!;
    const close = await box(sheet(page).locator("[data-ouro-sheet-close]"));
    // Where the title's words end: its heading is as wide as the row.
    const titleEnd = await sheet(page)
      .getByRole("heading", { name: "Menu", exact: true })
      .evaluate((heading) => {
        const range = document.createRange();
        range.selectNodeContents(heading);
        return range.getBoundingClientRect().right;
      });
    const pills = sheet(page).getByRole("button", { name: /^(Search|Show X-ray)$/ });
    expect(await pills.count()).toBeGreaterThan(0);
    // What sits under the title row: the docs' search field, or the menu's first heading.
    const below = await box(path === "./" ? sheet(page).getByRole("heading", { name: "Home", exact: true }) : sheet(page).getByRole("searchbox"));
    for (const pill of await pills.all()) {
      const at = await box(pill);
      expect(Math.abs(at.y + at.height / 2 - (close.y + close.height / 2))).toBeLessThanOrEqual(1);
      expect(at.x).toBeGreaterThanOrEqual(titleEnd);
      expect(at.x + at.width).toBeLessThanOrEqual(close.x);
      // The pill's drawn chip (its child) ends above what comes under the title row.
      const chip = await box(pill.locator("> span"));
      expect(chip.y + chip.height).toBeLessThanOrEqual(below.y);
    }
    await page.evaluate(() => {
      document.documentElement.style.setProperty("--spacing", "5px");
      document.documentElement.style.setProperty("--ouro-size-8", "40px");
    });
    const customizedClose = await box(sheet(page).locator("[data-ouro-sheet-close]"));
    for (const pill of await pills.all()) {
      const at = await box(pill);
      expect(Math.abs(at.y + at.height / 2 - (customizedClose.y + customizedClose.height / 2))).toBeLessThanOrEqual(1);
    }
  });
}

test("on a phone the menu holds X-ray, which the bar has no room for, and closes to show it", async ({ page }) => {
  await open(page, "nautilus/");
  await openMenu(page);
  // Its name says what a press does.
  await sheet(page).getByRole("button", { name: "Show X-ray", exact: true }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.getByRole("region", { name: "X-ray" })).toBeVisible();
  await openMenu(page);
  await sheet(page).getByRole("button", { name: "Hide X-ray", exact: true }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.getByRole("region", { name: "X-ray" })).toHaveCount(0);
});

test("on a phone the menu opens scrolled to a page far down it, with no frame drawn at its top", async ({ page }) => {
  await open(page, "docs/tooltip/");
  // Each frame the menu is drawn (its sheet showing, its list not hidden), where the sheet's content is scrolled to.
  await page.evaluate(() => {
    const drawn: number[] = [];
    const log: string[] = [];
    Object.assign(window, { drawnScrolls: drawn, drawnLog: log });
    const frame = (): void => {
      const list = document.querySelector<HTMLElement>('[data-ouro="sheet"]:not([hidden]) [data-site-menu-list]');
      const content = list?.closest<HTMLElement>("[data-ouro-sheet-content]");
      if (list && content) {
        const shown = getComputedStyle(list).visibility !== "hidden";
        log.push(`${Math.round(performance.now())}ms scrollTop=${content.scrollTop} drawn=${shown} pending=${list.querySelectorAll("[data-nav-pending]").length} scrollHeight=${content.scrollHeight}`);
        if (shown) drawn.push(content.scrollTop);
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  await openMenu(page);
  // The list is drawn once it is scrolled into place; the frame loop has seen that frame by the next one.
  await expect(sheet(page).locator("[data-site-menu-list]")).toBeVisible();
  const drawn = await page.evaluate(
    () => new Promise<number[]>((done) => requestAnimationFrame(() => done((window as unknown as { drawnScrolls: number[] }).drawnScrolls))),
  );
  expect(drawn.length).toBeGreaterThan(0);
  const log = await page.evaluate(() => (window as unknown as { drawnLog: string[] }).drawnLog);
  expect(drawn.filter((top) => top === 0), log.join("\n")).toEqual([]);
  await expect(sheet(page).locator("[data-site-menu-list]")).not.toHaveAttribute("data-site-menu-capped");
  await expect(sheet(page).locator('[aria-current="page"]')).toBeInViewport();
});

test("on a phone the menu still shows its list when the panels' code never arrives", async ({ page }) => {
  let held = 0;
  await page.route(/\/assets\/nav-panels-[\w-]+\.js$/, () => {
    held += 1;
  });
  await open(page, "docs/tooltip/");
  await openMenu(page);
  expect(held).toBeGreaterThan(0);
  await expect(sheet(page).locator("[data-site-menu-list]")).toBeVisible();
  await expect(sheet(page).locator("[data-site-menu-list]")).toHaveCSS("visibility", "visible");
  await expect(sheet(page).locator("[data-site-menu-list]")).toHaveAttribute("data-site-menu-capped");
});

test("on a phone the menu, kept between opens, opens afresh each time: the search empty, at the page you are on", async ({ page }) => {
  await open(page, "docs/tooltip/");
  // Built while the page is idle, before the first press, and kept from then on.
  // real clock: the sheet is built when the browser says the page is idle, which no page clock drives.
  await expect(page.locator('[data-ouro="sheet"][hidden]')).toBeAttached();
  await openMenu(page);
  const body = sheet(page).locator("[data-ouro-sheet-content]");
  await expect(sheet(page).locator("[data-site-menu-list]")).toHaveCSS("visibility", "visible");
  const at = await body.evaluate((element) => element.scrollTop);
  await sheet(page).getByRole("searchbox", { name: "Find a page or component" }).fill("but");
  await body.evaluate((element) => element.scrollTo(0, element.scrollHeight));
  await page.locator("[data-ouro-sheet-close]").click();
  // real clock: the sheet's slide out is a CSS transition, which the page's clock does not drive.
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.locator('[data-ouro="sheet"][hidden]')).toBeAttached();
  await openMenu(page);
  await expect(sheet(page).getByRole("searchbox", { name: "Find a page or component" })).toHaveValue("");
  await expect(sheet(page).locator("[data-site-menu-list]")).toHaveCSS("visibility", "visible");
  await expect(sheet(page).locator('[aria-current="page"]')).toBeInViewport();
  expect(await body.evaluate((element) => element.scrollTop)).toBe(at);
});

test("on a phone the menu, scrolled past the page you are on and a list unfolded, opens afresh: at the page you are on, the list folded", async ({ page }) => {
  await open(page, "docs/button/");
  // real clock: the sheet is built when the browser says the page is idle, which no page clock drives.
  await expect(page.locator('[data-ouro="sheet"][hidden]')).toBeAttached();
  await openMenu(page);
  const body = sheet(page).locator("[data-ouro-sheet-content]");
  const at = await body.evaluate((element) => element.scrollTop);
  const folded = sheet(page).locator('[data-site-menu-group] [aria-expanded="false"]').last();
  const name = (await folded.textContent())!;
  await folded.click();
  await expect(sheet(page).locator("[data-site-menu-group] [aria-expanded]").filter({ hasText: name })).toHaveAttribute("aria-expanded", "true");
  await body.evaluate((element) => element.scrollTo(0, element.scrollHeight));
  await expect(sheet(page).locator('[aria-current="page"]')).not.toBeInViewport();
  await page.locator("[data-ouro-sheet-close]").click();
  // real clock: the sheet's slide out is a CSS transition, which the page's clock does not drive.
  await expect(sheet(page)).toHaveCount(0);
  await openMenu(page);
  await expect(sheet(page).locator("[data-site-menu-group] [aria-expanded]").filter({ hasText: name })).toHaveAttribute("aria-expanded", "false");
  await expect(sheet(page).locator('[aria-current="page"]')).toBeInViewport();
  expect(await body.evaluate((element) => element.scrollTop)).toBe(at);
});

test("on a phone the docs menu's folded lists hold no pages until they unfold, then slide open with them and keep them", async ({ page }) => {
  await open(page, "docs/button/");
  await openMenu(page);
  const groups = sheet(page).locator("[data-site-menu-group]");
  const folded = await groups.evaluateAll((items) => items.findLastIndex((item) => item.querySelector('[aria-expanded="false"]')));
  const group = groups.nth(folded);
  const panel = group.locator("[data-ouro-collapsible-panel]");
  // Folded, the list is not in the page at all: nothing in it to style with the sheet.
  await expect(panel.locator("a")).toHaveCount(0);
  // It slides open, not in one step: as its row transition starts, the panel held at the transition's midpoint is
  // part-way open, and the transition then runs to its end rather than being cut short. Read that way, a runner that
  // draws a frame a second still sees the slide, where a sample of each frame could miss all of it (#684). The seek
  // halves the slide's length in this test only.
  // It assumes the Collapsible slides with a CSS transition on `grid-template-rows`, with no delay past half its length and no
  // easing that overshoots: a slide moved to `height` or `max-height`, a Web Animation or script fails it and needs this test changed.
  // Slow the row transition for the unfold so a loaded runner's delayed transitionrun still finds the live CSSTransition
  // before it finishes (#3496); the test still verifies the unmodified shipped duration and finishes the slide at 10x speed.
  const slow = 10;
  await group.evaluate((element, factor) => {
    const targetPanel = element.querySelector<HTMLElement>("[data-ouro-collapsible-panel]")!;
    const style = getComputedStyle(targetPanel);
    const props = style.transitionProperty.split(",").map((part) => part.trim());
    const durations = style.transitionDuration.split(",").map((part) => part.trim());
    const at = props.indexOf("grid-template-rows");
    const raw = durations[at >= 0 ? at % durations.length : 0] ?? "0s";
    const baseMs = raw.endsWith("ms") ? parseFloat(raw) : parseFloat(raw) * 1000;
    element.dataset["baseDuration"] = String(baseMs);
    if (baseMs > 0) (element as HTMLElement).style.setProperty("--ouro-duration-base", `${baseMs * factor}ms`);
    const height = (event: Event) => (event as TransitionEvent).propertyName === "grid-template-rows" && (event.target as Element).matches("[data-ouro-collapsible-panel]");
    element.addEventListener("transitionrun", (event) => {
      if (!height(event) || element.dataset["midway"]) return;
      const target = event.target as HTMLElement;
      const slide = target.getAnimations().find((animation) => animation instanceof CSSTransition && animation.transitionProperty === "grid-template-rows");
      if (!slide) {
        element.dataset["midway"] = "no row transition";
        return;
      }
      const duration = Number(slide.effect!.getComputedTiming().duration);
      element.dataset["duration"] = String(duration / factor);
      slide.pause();
      slide.currentTime = duration / 2;
      element.dataset["midway"] = String(target.getBoundingClientRect().height);
      slide.playbackRate = factor;
      slide.play();
    });
    for (const [type, end] of [["transitionend", "ended"], ["transitioncancel", "cancelled"]] as const)
      element.addEventListener(type, (event) => {
        if (height(event) && element.dataset["midway"] && !element.dataset["slide"]) element.dataset["slide"] = end;
      });
  }, slow);
  const heights = heightsUntilStill(panel);
  await group.locator('[aria-expanded="false"]').click();
  const full = (await heights).at(-1)!;
  expect(full).toBeGreaterThan(100);
  await expect(group).toHaveAttribute("data-slide", "ended");
  await group.evaluate((element) => (element as HTMLElement).style.removeProperty("--ouro-duration-base"));
  // Long enough to be seen as a slide (both the unmodified CSS duration and the running transition's duration).
  expect(Number(await group.getAttribute("data-base-duration"))).toBeGreaterThanOrEqual(100);
  expect(Number(await group.getAttribute("data-duration"))).toBeGreaterThanOrEqual(100);
  const midway = Number(await group.getAttribute("data-midway"));
  expect(midway).toBeGreaterThan(0);
  expect(midway).toBeLessThan(full);
  await expect(panel.getByRole("link").first()).toBeVisible();
  const pages = await panel.getByRole("link").count();
  await group.locator('[aria-expanded="true"]').click();
  await expect(panel).toBeHidden();
  // Folded again, it keeps its pages, hidden, until the menu next opens afresh.
  await expect(panel.locator("a")).toHaveCount(pages);
});

test("on a phone the docs menu's search holds still as a search shortens the list, which takes it back to its top", async ({ page }) => {
  await open(page, "docs/tooltip/");
  await openMenu(page);
  const body = sheet(page).locator("[data-ouro-sheet-content]");
  const field = sheet(page).locator("[data-site-menu-pinned]");
  // Opened at the page you are on, far down the list, so the search is stuck at the top.
  expect(await body.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  const stuck = (await field.boundingBox())!.y;
  await sheet(page).getByRole("searchbox", { name: "Find a page or component" }).fill("tool");
  await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBe(0);
  expect((await field.boundingBox())!.y).toBe(stuck);
});

test.describe("by touch", () => {
  test.use({ hasTouch: true });

  test("on a phone the menu's Search puts focus in the palette's field however long the palette takes to load", async ({ page }) => {
    const release = await holdPalette(page);
    await open(page, "nautilus/");
    await openMenu(page);
    await sheet(page).getByRole("button", { name: "Search", exact: true }).tap();
    await expect(sheet(page)).toHaveCount(0);
    // The page once stopped looking for the field after 120 frames.
    await page.evaluate(async () => {
      for (let frame = 0; frame < 150; frame++) await new Promise((resolve) => requestAnimationFrame(resolve));
    });
    release();
    // real clock: focus stays in the field until something moves it; no timer does.
    await expect(paletteField(page)).toBeFocused();
  });

  test("on a phone the docs menu's search field, panel and top stay put on every frame while a search narrows the list", async ({ page }) => {
    await open(page, "docs/tooltip/");
    await menuButton(page).tap();
    const search = sheet(page).getByRole("searchbox", { name: "Find a page or component" });
    const links = sheet(page).getByRole("link");
    // The list is drawn, at the page you are on, before it is counted.
    await expect(sheet(page).getByRole("link", { name: "Tooltip", exact: true })).toHaveAttribute("aria-current", "page");
    const all = await links.count();
    const film = await filmTops({ input: search, panel: sheet(page).locator("[data-ouro-sheet-content]"), sheet: sheet(page) }, async () => {
      await search.tap();
      await search.pressSequentially("tab", { delay: 120 });
      await expect(sheet(page).getByRole("link", { name: "Tabs", exact: true })).toBeVisible();
      await expect(sheet(page).getByRole("link", { name: "Tooltip", exact: true })).toHaveCount(0);
    });
    expect(await links.count()).toBeLessThan(all);
    // A frame or more for each key typed, so the film saw the typing and not only the frames after it.
    expect(film.actFrames).toBeGreaterThanOrEqual(3);
    expect(film.moves).toEqual([]);
  });
});

test("on a phone the docs menu's search starts each search at the top of what it found, and clearing it goes back to the page you are on", async ({ page }) => {
  await open(page, "docs/button/");
  await openMenu(page);
  const body = sheet(page).locator("[data-ouro-sheet-content]");
  const field = sheet(page).getByRole("searchbox", { name: "Find a page or component" });
  const at = await body.evaluate((element) => element.scrollTop);
  expect(at).toBeGreaterThan(0);
  // A search that still scrolls: its first page found sits under the search, not above it.
  await field.fill("to");
  await expect.poll(() => body.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true);
  await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBe(0);
  const first = sheet(page).locator("[data-ouro-sheet-content] a[href]").first();
  const below = (await sheet(page).locator("[data-site-menu-pinned]").boundingBox())!;
  expect((await first.boundingBox())!.y).toBeGreaterThanOrEqual(below.y + below.height - 1);
  // Clearing a search scrolled part way down its results, short of where the menu opened, goes back there too.
  await field.fill("a");
  await body.evaluate((element, to) => (element.scrollTop = to), at - 150);
  await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBe(at - 150);
  await field.fill("");
  await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBe(at);
  // Each way of clearing it goes back to where the menu opened.
  for (const clear of [() => field.fill(""), () => field.press("Escape"), async () => { await field.focus(); for (let key = 0; key < 3; key += 1) await page.keyboard.press("Backspace"); }]) {
    await field.fill("to");
    await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBe(0);
    await clear();
    await expect(field).toHaveValue("");
    await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBe(at);
    await expect(sheet(page).locator('[aria-current="page"]')).toBeInViewport();
  }
});

test("on a phone the docs menu lands at its final scroll without a height transition when the nav panels arrive late", async ({ page }) => {
  // Hold the lazy nav-panels chunk until Crossfade has measured its 24px pending fallback inside the open sheet (#5850):
  // Crossfade must snap to the loaded pane with no height transition, openMenu must wait for the list to reveal at its
  // final scroll, and clearing a search must return to that exact scrollTop.
  let release!: () => void;
  const held = new Promise<void>((done) => {
    release = done;
  });
  await page.route(/\/assets\/nav-panels-[\w-]+\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await open(page, "docs/button/");
  await page.evaluate(() => {
    (window as unknown as { __crossfadeTransitions: number }).__crossfadeTransitions = 0;
    document.addEventListener(
      "transitionstart",
      (event) => {
        if ((event.target as Element | null)?.matches("[data-site-crossfade]")) {
          (window as unknown as { __crossfadeTransitions: number }).__crossfadeTransitions += 1;
        }
      },
      true,
    );
  });
  const opening = openMenu(page);
  await expect(sheet(page).locator("[data-site-crossfade]")).toHaveCSS("height", "24px");
  release();
  await opening;
  const body = sheet(page).locator("[data-ouro-sheet-content]");
  const field = sheet(page).getByRole("searchbox", { name: "Find a page or component" });
  const crossfade = await sheet(page).locator("[data-site-crossfade]").evaluate((element) => {
    const pane = element.querySelector<HTMLElement>("[data-site-pane]:not([inert])");
    return {
      animations: element.getAnimations().length,
      transitions: (window as unknown as { __crossfadeTransitions: number }).__crossfadeTransitions,
      diff: pane ? Math.abs((element as HTMLElement).offsetHeight - pane.offsetHeight) : -1,
    };
  });
  expect(crossfade).toEqual({ animations: 0, transitions: 0, diff: 0 });
  const at = await body.evaluate((element) => element.scrollTop);
  expect(at).toBeGreaterThan(0);
  await field.fill("a");
  await body.evaluate((element, to) => (element.scrollTop = to), at - 150);
  await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBe(at - 150);
  await field.fill("");
  await expect.poll(() => body.evaluate((element) => element.scrollTop)).toBe(at);
  // Switching ways still turns Crossfade's height transition on.
  await sheet(page).getByRole("radio", { name: "By part" }).click();
  await expect.poll(() => sheet(page).locator("[data-site-crossfade]").evaluate((element) => getComputedStyle(element).transitionProperty)).toContain("height");
});

test("on a phone a heading you jump to on a docs page lands below the sticky header", async ({ page }) => {
  await open(page, "docs/button/");
  const heading = page.getByRole("main").locator("h2[id]").nth(1);
  const id = await heading.getAttribute("id");
  await page.goto(`docs/button/#${id}`);
  await expect(page.locator("html[data-site-ready]")).toBeAttached();
  await expect.poll(async () => (await heading.boundingBox())!.y).toBeGreaterThanOrEqual((await page.getByRole("banner").boundingBox())!.height);
});

test("on a phone choosing the page you are on closes the menu and stays put", async ({ page }) => {
  await open(page, "ax/");
  await page.mouse.wheel(0, 600);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(300);
  // The wheel's scroll, and the page's islands drawing above it, have come to rest: three reads in a row agree.
  const reads: number[] = [];
  await expect
    .poll(async () => {
      reads.push(await page.evaluate(() => scrollY));
      return reads.length >= 3 && reads.slice(-3).every((read) => read === reads.at(-1));
    })
    .toBe(true);
  const before = reads.at(-1)!;
  await openMenu(page);
  await sheet(page).locator('[aria-current="page"]').click();
  await expect(sheet(page)).toHaveCount(0);
  expect(await page.evaluate(() => scrollY)).toBe(before);
});

/**
 * Starts watching for the browser to open a new tab from `page`'s context and commit `url` in it. `opened` gives back
 * that URL, or fails with `failure()` if no tab does within 10 s; `stop` ends the watch, so call it once the press is
 * done with, whether or not it opened a tab. (`opened` is wrapped in an object because an async function's returned
 * promise would be awaited along with it.)
 *
 * Chromium is asked over CDP for its tabs. Playwright reports a new tab only once its first real navigation commits, as
 * a Page.frameNavigated on its session, and Chromium sometimes sends none: the tab opens, commits the page and runs its
 * scripts, but Playwright's `page` event never comes (ourostack/ouro-ui#664: 1 of 98 new tabs in a protocol log of 200
 * runs under load). The browser's own record of the tab and its URL does not depend on that event. WebKit has no CDP,
 * so there it is Playwright's event.
 */
async function nextTab(
  page: Page,
  browser: Browser,
  browserName: string,
  url: RegExp,
  failure: () => Promise<Error>,
): Promise<{ opened: Promise<string>; stop: () => void }> {
  const fail = (): Promise<never> => failure().then((error) => Promise.reject(error));
  if (browserName !== "chromium") {
    const opened = page
      .context()
      .waitForEvent("page", { timeout: 10_000 })
      .then(async (tab) => (await tab.waitForURL(url), tab.url()), fail);
    // Handled here too, so a press that throws first leaves no rejection unhandled; awaiting `opened` still sees it.
    opened.catch(() => {});
    return { opened, stop: () => {} };
  }
  const own = await page.context().newCDPSession(page);
  const { targetInfo: mine } = await own.send("Target.getTargetInfo");
  await own.detach();
  const cdp = await browser.newBrowserCDPSession();
  const { targetInfos } = await cdp.send("Target.getTargets");
  const before = new Set(targetInfos.map((target) => target.targetId));
  const shown = new Promise<string>((resolve) => {
    const seen = ({ targetInfo }: { targetInfo: { targetId: string; type: string; url: string; browserContextId?: string } }) => {
      if (targetInfo.type === "page" && targetInfo.browserContextId === mine.browserContextId && !before.has(targetInfo.targetId) && url.test(targetInfo.url))
        resolve(targetInfo.url);
    };
    cdp.on("Target.targetCreated", seen);
    cdp.on("Target.targetInfoChanged", seen);
  });
  await cdp.send("Target.setDiscoverTargets", { discover: true });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => void fail().catch(reject), 10_000);
  });
  const stop = () => {
    clearTimeout(timer);
    void cdp.detach().catch(() => {});
  };
  const opened = Promise.race([shown, late]).finally(stop);
  opened.catch(() => {});
  return { opened, stop };
}

test("on a phone the page you are on, chosen with a modifier key held, opens in a new tab and the menu stays", async ({ page, browser, browserName }) => {
  await open(page, "ax/");
  await openMenu(page);
  // What the press did, read back if no tab opens (ourostack/ouro-ui#664): each pointer and click event, its target, its
  // modifier keys and whether anything cancelled it, as the event leaves the page.
  await page.evaluate(() => {
    const events: string[] = [];
    (window as unknown as { __press: string[] }).__press = events;
    for (const type of ["pointerdown", "pointerup", "click", "auxclick"])
      window.addEventListener(type, (event) => {
        const target = event.target as Element;
        const mouse = event as MouseEvent;
        events.push(`${Math.round(performance.now())}:${type}@${target.tagName}${target.getAttribute("aria-current") ? "[current]" : ""}"${(target.textContent ?? "").trim().slice(0, 16)}" ctrl=${mouse.ctrlKey} meta=${mouse.metaKey} prevented=${event.defaultPrevented}`);
      });
  });
  // The tab opens on about:blank and then loads the page.
  const tab = await nextTab(page, browser, browserName, /\/ax\/$/, async () => new Error(`no tab opened; the press: ${JSON.stringify(await page.evaluate(() => (window as unknown as { __press: string[] }).__press))}`));
  try {
    await sheet(page).locator('[aria-current="page"]').click({ modifiers: ["ControlOrMeta"] });
    await tab.opened;
  } finally {
    tab.stop();
  }
  await expect(sheet(page)).toBeVisible();
});

test("on a phone a docs page keeps its header, and the menu, in reach as you scroll", async ({ page }) => {
  await open(page, "docs/theming/");
  await page.mouse.wheel(0, 1200);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(600);
  await expect(menuButton(page)).toBeInViewport();
});

test("on a phone the Nautilus's first chapter marker is styled before any script runs, so it does not jump into place", async ({ page }) => {
  await page.route("**/*.js", (route) => route.abort());
  await page.setViewportSize(PHONE);
  await page.goto("nautilus/");
  const marker = page.locator("[data-chapter-marker]").first();
  // The page opens in Ouro's meadow, the chapters below it: scroll to the first.
  await marker.scrollIntoViewIfNeeded();
  await expect(marker).toBeInViewport();
  expect(await marker.evaluate((element) => getComputedStyle(element).position)).toBe("sticky");
});
