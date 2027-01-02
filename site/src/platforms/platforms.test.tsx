import { afterEach, describe, expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import platforms from "../../../scripts/parity-data/platforms.json";
import { cleanupPage, renderPage } from "../../test/render";
import { coverage, readCoverage } from "../hx/coverage";
import { ANDROID_PAGES, PLATFORM_PATHS, WINDOWS_PAGES } from "../paths";
import { redirects, routes } from "../routes";

afterEach(async () => {
  await cleanupPage();
});

const TITLES = {
  "/hx/": /^Ouro HX, for people's\s+screens\.$/,
  "/windows/": "Same manners, now in WinUI.",
  "/windows/hx/": "Ouro's controls, made of WinUI.",
  "/windows/ax/": "Two doors, one declaration.",
  "/windows/start/": "Add it with dotnet.",
  "/android/": "Same manners, now in Compose.",
  "/android/hx/": "Grown in Compose, with Ouro's manners.",
  "/android/ax/": "Your actions, called by agents.",
  "/android/start/": "Add it in Gradle.",
} as const;

describe("platform pages", () => {
  // site.test.tsx runs axe over every route, these included.
  it.each(PLATFORM_PATHS)("renders %s with its title and a route", async (path) => {
    await renderPage(path);
    await expect.element(page.getByRole("heading", { level: 1, name: TITLES[path] })).toBeInTheDocument();
    expect(routes.some((route) => route.path === path)).toBe(true);
  });

  it.each([
    ["/windows/", "Ouro UI for Windows"],
    ["/windows/hx/", "Ouro UI for Windows"],
    ["/windows/ax/", "Ouro UI for Windows"],
    ["/android/", "Ouro UI for Android"],
    ["/android/hx/", "Ouro UI for Android"],
    ["/android/ax/", "Ouro UI for Android"],
  ] as const)("marks %s in its own section menu", async (path, label) => {
    await renderPage(path);
    const menu = page.getByRole("navigation", { name: label, includeHidden: true });
    expect(menu.element().querySelector('[aria-current="page"]')?.getAttribute("href")).toMatch(new RegExp(`${path}$`));
  });

  it.each([
    ["windows", WINDOWS_PAGES],
    ["android", ANDROID_PAGES],
  ] as const)("%s's menu lists Overview, Ouro HX, Ouro AX and Get started, and the HX and AX routes carry those names", (platform, pages) => {
    expect(pages.map((entry) => entry.path)).toEqual([`/${platform}/`, `/${platform}/hx/`, `/${platform}/ax/`, `/${platform}/start/`]);
    const name = platform === "windows" ? "Windows" : "Android";
    expect(routes.find((route) => route.path === `/${platform}/hx/`)?.title).toBe(`Ouro HX for ${name}`);
    expect(routes.find((route) => route.path === `/${platform}/ax/`)?.title).toBe(`Ouro AX for ${name}`);
  });

  it("lists every control the parity matrix has on the Windows and Android HX pages", async () => {
    for (const platform of ["windows", "android"] as const) {
      await renderPage(`/${platform}/hx/`);
      const listed = [...document.querySelectorAll(`section[aria-labelledby='${platform}-controls'] code`)].map((code) => code.textContent);
      expect(listed.sort()).toEqual(platforms[platform].components.map((component) => component.name).sort());
      const codes = document.querySelectorAll(`section[aria-labelledby='${platform}-controls'] code`);
      expect(codes.item(0).getBoundingClientRect().top).toBe(codes.item(1).getBoundingClientRect().top);
    }
  });

  it("puts Windows publish prerequisites before actions and makes release verification optional", async () => {
    await renderPage("/windows/start/");
    const setup = document.querySelector('[data-ouro="hero"]');
    expect(setup?.textContent).toContain("EnableMsixTooling");
    expect(setup?.textContent).toContain("the published app crashes when it opens");
    const optional = page.getByRole("heading", { name: "Optional: check where a release came from" }).element();
    expect(optional.closest("ol")).toBeNull();
    expect(document.querySelector(".platform-steps")?.textContent).not.toContain("gh attestation");
  });

  it("reads the parity matrix's component rows, and counts what each platform has", () => {
    const read = readCoverage(
      "### Component implementations (source names only)\n\n| Component | Web name | Apple name | Android name | Windows name |\n|---|---|---|---|---|\n| [button](https://ui.ouroboros.bot/docs/button/) | `button` | `OuroButton` | Not built yet | `OuroButton` |\n| nav-button | Covered by tabs, whose tab it is | Doesn't apply: a reason | Not built yet | `OuroNavButton` |\n\n### Claim mappings (not test results)\n",
    );
    expect(read.rows).toEqual([
      { name: "button", web: "button", apple: "OuroButton", android: null, windows: "OuroButton", gaps: { android: "Not built yet" } },
      { name: "nav-button", web: null, apple: null, android: null, windows: "OuroNavButton", gaps: { web: "Covered by tabs", apple: "Doesn't apply", android: "Not built yet" } },
    ]);
    expect(read.counts).toEqual({ web: 1, apple: 1, windows: 2, android: 0 });
    expect(coverage.counts.windows).toBe(platforms.windows.components.length);
    expect(coverage.counts.android).toBe(platforms.android.components.length);
  });

  it("control: coverage shows the native kits' rows, then every row once pressed", async () => {
    await renderPage("/hx/");
    const table = () => document.querySelector("#coverage ~ * table, section[aria-labelledby='coverage'] table");
    await expect.poll(() => table()?.querySelectorAll("tbody tr").length).toBe(coverage.rows.filter((row) => row.apple || row.android || row.windows).length);
    await userEvent.click(page.getByRole("button", { name: /web-only ones too/ }));
    await expect.poll(() => table()?.querySelectorAll("tbody tr").length).toBe(coverage.rows.length);
  });

  it("control: the web's buttons say which one was pressed", async () => {
    await renderPage("/hx/");
    await userEvent.click(page.getByRole("button", { name: "Destructive" }));
    await expect.poll(() => document.querySelector(".hx-four-said")?.textContent).toMatch(/^Destructive pressed\./);
  });

  it("sends /web/ to Ouro HX's web tab", () => {
    expect(redirects).toContainEqual({ from: "/web/", to: "/hx/#web" });
  });
});
