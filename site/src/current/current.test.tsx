import { afterEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { cleanupPage, describeViolations, pageScanTimeout, renderFixture, renderPage, scan, setScheme } from "../../test/render";
import { routes } from "../routes";
import { CurrentPage } from "./current";
import { INSTALL_URL, isNewer, SNAPSHOT, stamp } from "./data";

afterEach(async () => {
  await cleanupPage();
  setScheme("light");
});

describe("Ouro Current's page", () => {
  it("has a route, leads with what it does and has one Install button", async () => {
    expect(routes.some((route) => route.path === "/current/")).toBe(true);
    const host = await renderPage("/current/");
    await expect.element(page.getByRole("heading", { level: 1, name: "Ouro UI releases, delivered as one pull request that merges on green." })).toBeInTheDocument();
    const install = [...host.querySelectorAll<HTMLAnchorElement>("a")].filter((link) => link.href === INSTALL_URL);
    expect(install.map((link) => link.textContent)).toContain("Install Ouro Current");
  });

  it("says each release arrives as one pull request on all four platforms", async () => {
    const host = await renderPage("/current/");
    const lede = host.querySelector(".current-lede")?.textContent ?? "";
    for (const platform of ["web", "Apple", "Windows", "Android"]) expect(lede).toContain(platform);
    expect(host.textContent).toContain("NuGet");
    expect(host.textContent).toContain("Gradle");
  });

  it("names every release it follows, and says what it never does", async () => {
    const host = await renderPage("/current/");
    for (const release of Object.values(SNAPSHOT.releases)) expect(host.textContent).toContain(release.tag);
    expect(host.querySelectorAll(".current-never li")).toHaveLength(3);
  });

  it("shows a vendor lock's commit as words, never as its hash", async () => {
    const host = await renderPage("/current/");
    expect(host.textContent).not.toMatch(/commit [0-9a-f]{7}/);
  });

  it("explains when a repository is waiting for its update window", async () => {
    const repo = { ...SNAPSHOT.repos[0]!, state: "scheduled", pr: null };
    const host = await renderFixture(<CurrentPage initial={{ ...SNAPSHOT, repos: [repo] }} live={false} />);
    expect(host.querySelector(".current-repo")?.textContent).toContain("waiting for the next update window");
  });

  it("says a commit no release has yet is waiting, not up to date", async () => {
    const pin = { file: "Package.swift", follows: "apple" as const, current: "commit 8652d1c", label: "the 27 Dec build", latest: "v1.21.2", behind: false, waiting: true };
    const repo = { ...SNAPSHOT.repos[0]!, state: "skipped", pins: [pin], pr: null };
    const host = await renderFixture(<CurrentPage initial={{ ...SNAPSHOT, repos: [repo] }} live={false} />);
    expect(host.querySelector(".current-repo")?.textContent).toContain("Package.swift the 27 Dec build, waiting for a release that has it");
  });

  it("names case files still at an older release, and does not call their record fully up to date", async () => {
    const pin = { file: "core-provenance.json", follows: "core" as const, current: "v1.18.7", latest: "v1.18.7", behind: false, heldCases: [{ file: "Tests/app-host.cases.json", tag: "v1.18.1" }, { file: "Tests/turn.cases.json", tag: "v1.18.2" }] };
    const repo = { ...SNAPSHOT.repos[0]!, state: "current", pins: [pin], pr: null };
    const host = await renderFixture(<CurrentPage initial={{ ...SNAPSHOT, repos: [repo] }} live={false} />);
    const text = host.querySelector(".current-repo")?.textContent;
    expect(text).toContain("core-provenance.json v1.18.7, up to date except cases its own code has to pass first");
    expect(text).toContain("Tests/app-host.cases.json v1.18.1, waiting for this repository’s code to be ready for the newer one");
    expect(text).toContain("Tests/turn.cases.json v1.18.2, waiting for this repository’s code to be ready for the newer one");
  });

  it("names the case files that wait while their record is itself behind", async () => {
    const pin = { file: "core-provenance.json", follows: "core" as const, current: "v1.18.7", latest: "v1.18.8", behind: true, heldCases: [{ file: "Tests/turn.cases.json", tag: "v1.18.2" }] };
    const host = await renderFixture(<CurrentPage initial={{ ...SNAPSHOT, repos: [{ ...SNAPSHOT.repos[0]!, state: "pr", pins: [pin], pr: null }] }} live={false} />);
    const text = host.querySelector(".current-repo")?.textContent;
    expect(text).toContain("core-provenance.json v1.18.7 to v1.18.8");
    expect(text).toContain("Tests/turn.cases.json v1.18.2, waiting for this repository’s code to be ready for the newer one");
  });

  it.each(["light", "dark"] as const)("passes the accessibility scan in %s", async (scheme) => {
    setScheme(scheme);
    await renderPage("/current/");
    const violations = await scan();
    expect(violations, describeViolations(violations)).toEqual([]);
  }, pageScanTimeout);
});

describe("the list data", () => {
  it("takes a fetched list only when it has the same schema and is newer", () => {
    expect(isNewer({ ...SNAPSHOT, generatedAt: "2999-01-01T00:00:00Z" }, SNAPSHOT)).toBe(true);
    expect(isNewer(SNAPSHOT, SNAPSHOT)).toBe(false);
    expect(isNewer({ ...SNAPSHOT, schema: 2, generatedAt: "2999-01-01T00:00:00Z" }, SNAPSHOT)).toBe(false);
    expect(isNewer(null, SNAPSHOT)).toBe(false);
    expect(isNewer({ schema: 1, generatedAt: "2999-01-01T00:00:00Z" }, SNAPSHOT)).toBe(false);
  });

  it("writes a time as people read it", () => {
    expect(stamp("2026-11-13T22:14:05.000Z")).toBe("2026-11-13 22:14 UTC");
  });
});
