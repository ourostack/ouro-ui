import { createRoot, type Root } from "react-dom/client";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page } from "vitest/browser";
import { Badge } from "@/registry/ouro/components/ouro/badge/badge";
import { UpdateSurface } from "@/registry/ouro/components/ouro/update-surface/update-surface";
import { allowedUpdateActions, describeUpdate, readUpdateProjection, stateInfo, updateStates, updateSurfaceAx, type UpdateState } from "@/registry/ouro/components/ouro/update-surface/update-surface-styles";
import { act } from "@/registry/ouro/lib/ouro/testing/act";

const roots: Root[] = [];
const hosts: Element[] = [];
async function render(node: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return { host, rerender: (next: ReactNode) => act(async () => root.render(next)) };
}
afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  hosts.splice(0).forEach((host) => host.remove());
});

const base = { appName: "Tandem" } as const;
const handlers = { onCheck: () => {}, onDownload: () => {}, onRelaunch: () => {}, onGoBack: () => {}, onOpenRelease: () => {}, onDismiss: () => {} };
const names = (host: Element) => [...host.querySelectorAll("button")].map((button) => button.textContent);

const table: Record<UpdateState, { label: string; tone: "secondary" | "success" | "warning" | "destructive"; wash: string | null; withVersion: string; without: string; buttons: string[] }> = {
  notChecked: { label: "Not checked", tone: "secondary", wash: null, withVersion: "Updates have not been checked yet.", without: "Updates have not been checked yet.", buttons: ["Check for updates", "Go back to 1.2", "View release notes"] },
  checking: { label: "Checking", tone: "secondary", wash: null, withVersion: "Checking for updates…", without: "Checking for updates…", buttons: ["Check for updatesChecking for updates…", "Go back to 1.2", "View release notes"] },
  current: { label: "Current", tone: "success", wash: null, withVersion: "Tandem is up to date.", without: "Tandem is up to date.", buttons: ["Check for updates", "Go back to 1.2", "View release notes"] },
  updateAvailable: { label: "Available", tone: "warning", wash: "--warning", withVersion: "Update 1.4 is available.", without: "An update is available.", buttons: ["Download update", "Go back to 1.2", "View release notes"] },
  installing: { label: "Installing", tone: "secondary", wash: null, withVersion: "Installing update…", without: "Installing update…", buttons: ["View release notes"] },
  readyToRelaunch: { label: "Ready", tone: "warning", wash: "--warning", withVersion: "Update 1.4 is downloaded and ready to install.", without: "The update is downloaded and ready to install.", buttons: ["Relaunch to update", "Go back to 1.2", "View release notes"] },
  installed: { label: "Installed", tone: "success", wash: null, withVersion: "Updated to 1.4 on this launch.", without: "Updated on this launch.", buttons: ["Check for updates", "Go back to 1.2", "View release notes"] },
  unavailable: { label: "Unavailable", tone: "secondary", wash: null, withVersion: "Updates are unavailable.", without: "Updates are unavailable.", buttons: ["Go back to 1.2", "View release notes"] },
  failed: { label: "Failed", tone: "destructive", wash: "--destructive", withVersion: "The update check or install failed.", without: "The update check or install failed.", buttons: ["Try again", "Go back to 1.2", "View release notes"] },
};

describe("UpdateSurface states", () => {
  it("gives each state its label, badge tone, line, wash and buttons", async () => {
    for (const state of updateStates) {
      const row = table[state];
      const { host } = await render(
        <>
          <UpdateSurface {...base} {...handlers} state={state} version="1.4" back={{ version: "1.2" }} presentation={state === "installed" ? "inline" : "prominent"} />
          <Badge tone={row.tone} variant="soft" dot>
            {row.label}
          </Badge>
          <UpdateSurface {...base} state={state} />
        </>,
      );
      const [surface, bare] = host.querySelectorAll<HTMLElement>('[data-ouro="update-surface"]');
      // The inline surface labels the state with a badge; the prominent one is a single line with a tone dot.
      const badge = bare!.querySelector("[data-ouro='badge']")!;
      const reference = host.querySelector("[data-ouro='badge']:not([data-ouro='update-surface'] *)") ?? host.children[1]!;
      expect(badge.textContent).toBe(row.label);
      expect(badge.className).toBe((reference as HTMLElement).className);
      expect(surface!.querySelector("[data-ouro-update-line]")!.textContent).toBe(row.withVersion);
      expect(bare!.querySelector("[data-ouro-update-line]")!.textContent).toBe(row.without);
      if (row.wash === null) expect(surface!.className).not.toContain("color-mix(in_oklab,var(--");
      else expect(surface!.className).toContain(`var(${row.wash})_8%`);
      expect(bare!.className).not.toContain("color-mix(in_oklab,var(--");
      expect(names(surface!)).toEqual(state === "installed" ? row.buttons : row.buttons.filter((name) => !/^(Go back|View release)/.test(name)));
      expect(stateInfo[state].label).toBe(row.label);
      expect(stateInfo[state].tone).toBe(row.tone);
    }
  });

  it("keeps a prominent surface to one line, and leaves the facts, What's New and the other buttons to inline", async () => {
    const props = { ...base, state: "updateAvailable" as const, version: "1.4", current: "1.3", channel: "Stable", checkedAt: "Checked today", whatsNew: { text: "Faster" }, message: "Ready when you are.", back: { version: "1.2" }, onGoBack: () => {}, onDownload: () => {}, onOpenRelease: () => {} };
    await page.viewport(1280, 800);
    try {
      const view = await render(<UpdateSurface {...props} presentation="prominent" />);
      const root = view.host.querySelector<HTMLElement>('[data-ouro="update-surface"]')!;
      expect(names(root)).toEqual(["Download update"]);
      const line = root.querySelector("[data-ouro-update-line]")!.getBoundingClientRect();
      const detail = root.querySelector("[data-ouro-update-detail]")!;
      const button = root.querySelector("button")!.getBoundingClientRect();
      expect(detail.textContent).toBe("Ready when you are.");
      // The line, its detail and the button share one row, the button level with the text.
      expect(Math.abs(detail.getBoundingClientRect().top - line.top)).toBeLessThanOrEqual(1);
      expect(button.left).toBeGreaterThanOrEqual(detail.getBoundingClientRect().right);
      expect(Math.abs(button.top + button.height / 2 - (line.top + line.height / 2))).toBeLessThanOrEqual(1);
      expect(root.querySelector("[data-slot='update-surface-icon'] [data-ouro-dot]")).not.toBeNull();
      for (const slot of ["facts", "checked", "whats-new", "actions"]) expect(root.querySelector(`[data-slot='update-surface-${slot}']`)).toBeNull();
      // Its dot is level with the button in the band, and stays on the first line with no detail beside it.
      const dot = () => root.querySelector("[data-slot='update-surface-icon']")!.getBoundingClientRect();
      expect(Math.abs(dot().top + dot().height / 2 - (button.top + button.height / 2))).toBeLessThanOrEqual(1);
      await view.rerender(<UpdateSurface {...props} message={undefined} presentation="prominent" />);
      expect(dot().top - root.getBoundingClientRect().top).toBeCloseTo(parseFloat(getComputedStyle(root).paddingTop) + 1 + 2, 0);
      await view.rerender(<UpdateSurface {...props} presentation="inline" />);
      expect(names(root)).toEqual(["Download update", "Go back to 1.2", "View release notes"]);
      for (const slot of ["facts", "checked", "whats-new", "actions"]) expect(root.querySelector(`[data-slot='update-surface-${slot}']`)).not.toBeNull();
    } finally {
      await page.viewport(414, 896);
    }
  });

  it("stacks a prominent surface's detail under its line when it has no button, at a phone's text size, warning in the warning colour", async () => {
    const { host } = await render(
      <>
        <UpdateSurface {...base} state="updateAvailable" presentation="prominent" message="Ready when you are." />
        <UpdateSurface {...base} state="updateAvailable" presentation="prominent" warning="Low on space." />
      </>,
    );
    const [plain, warned] = [...host.querySelectorAll<HTMLElement>('[data-ouro="update-surface"]')];
    const line = plain!.querySelector("[data-ouro-update-line]")!.getBoundingClientRect();
    const detail = plain!.querySelector<HTMLElement>("[data-slot='update-surface-detail']")!;
    expect(names(plain!)).toEqual([]);
    expect(detail.getBoundingClientRect().top).toBeGreaterThanOrEqual(line.bottom);
    expect(plain!.querySelector("[data-slot='update-surface-icon']")!.getBoundingClientRect().top - plain!.getBoundingClientRect().top).toBeCloseTo(parseFloat(getComputedStyle(plain!).paddingTop) + 1 + 2, 0);
    expect(getComputedStyle(plain!.querySelector("[data-slot='update-surface-title']")!).fontSize).toBe("16px");
    expect(detail.className).not.toContain("var(--warning)");
    expect(warned!.querySelector("[data-ouro-update-detail]")!.className).toContain("var(--warning)");
    // On a wide screen, too, the dot stays on the first line rather than centring on the stack.
    await page.viewport(1280, 800);
    try {
      await expect.poll(() => plain!.querySelector("[data-slot='update-surface-icon']")!.getBoundingClientRect().top - plain!.getBoundingClientRect().top).toBeCloseTo(parseFloat(getComputedStyle(plain!).paddingTop) + 1 + 2, 0);
    } finally {
      await page.viewport(414, 896);
    }
  });

  it("says what an install without a version says", async () => {
    const { host } = await render(<UpdateSurface {...base} state="installed" />);
    expect(host.querySelector("[data-ouro-update-line]")!.textContent).toBe("Updated on this launch.");
    expect(host.textContent).not.toContain("The latest version is now running.");
  });

  it("keeps installed information inline without a confirmation", async () => {
    const { host } = await render(
      <>
        <UpdateSurface {...base} state="installed" version="1.4" />
        <UpdateSurface {...base} state="current" presentation="prominent" />
      </>,
    );
    expect(host.textContent).not.toContain("The latest version is now running.");
    expect(host.textContent).not.toContain("is installed");
  });

  it("omits acknowledgement and offers the other buttons only with their callback", async () => {
    const { host } = await render(<UpdateSurface {...base} state="current" onDismiss={() => {}} />);
    expect(names(host)).toEqual([]);
    const only = await render(<UpdateSurface {...base} state="updateAvailable" onCheck={() => {}} onRelaunch={() => {}} />);
    expect(names(only.host)).toEqual([]);
  });

  it("writes the warning, then the message, then the detail, in the quiet colour unless it is a warning", async () => {
    const line = (props: object) => render(<UpdateSurface {...base} state="failed" {...props} />).then(({ host }) => host.querySelector<HTMLElement>("[data-ouro-update-detail]"));
    const all = await line({ warning: "W", message: "M", detail: "D" });
    expect(all!.textContent).toBe("W");
    expect(all!.className).toContain("var(--warning)");
    const message = await line({ message: "M", detail: "D" });
    expect(message!.textContent).toBe("M");
    expect(message!.className).toContain("muted-foreground");
    expect(message!.className).not.toContain("var(--warning)");
    expect((await line({ detail: "D" }))!.textContent).toBe("D");
    expect(await line({})).toBeNull();
  });

  it("shows the versions, the channel and when it checked, leaving out Latest where nothing is on offer", async () => {
    const { host } = await render(
      <>
        <UpdateSurface {...base} state="updateAvailable" current="1.3" version="1.4" channel="beta" checkedAt="Checked 9:41 AM" />
        <UpdateSurface {...base} state="current" current="1.3" version="1.3" />
        <UpdateSurface {...base} state="notChecked" version="1.3" />
      </>,
    );
    const [first, second, third] = [...host.querySelectorAll('[data-ouro="update-surface"]')];
    const terms = (el: Element) => [...el.querySelectorAll("dt")].map((dt) => `${dt.textContent}=${dt.nextElementSibling!.textContent}`);
    expect(terms(first!)).toEqual(["Current=1.3", "Latest=1.4", "Channel=beta"]);
    expect(first!.textContent).toContain("Checked 9:41 AM");
    expect(terms(second!)).toEqual(["Current=1.3"]);
    expect(third!.querySelector("dl")).toBeNull();
  });

  it("shows What's new in the three states with news, with and without a version", async () => {
    for (const state of updateStates) {
      const { host } = await render(<UpdateSurface {...base} state={state} whatsNew={{ text: "Faster" }} />);
      const shown = state === "updateAvailable" || state === "readyToRelaunch" || state === "installed";
      expect(host.querySelector("[data-ouro-whats-new]") !== null).toBe(shown);
      if (shown) expect(host.querySelector("[data-ouro-whats-new]")!.firstElementChild!.textContent).toBe("What's new");
    }
    const { host } = await render(<UpdateSurface {...base} state="installed" whatsNew={{ version: "1.4", text: "Faster" }} />);
    expect(host.querySelector("[data-ouro-whats-new]")!.textContent).toBe("What's new in 1.4Faster");
  });

  it("labels the bar for what it measures, clamps progress and keeps a determinate bar determinate", async () => {
    const { host, rerender } = await render(<UpdateSurface {...base} state="checking" progress={0.5} />);
    expect(host.querySelector('[role="progressbar"]')!.hasAttribute("aria-valuenow")).toBe(false);
    expect(host.querySelector('[role="progressbar"]')!.getAttribute("aria-label") ?? host.textContent).toContain("Checking for updates");
    await rerender(<UpdateSurface {...base} state="installing" progress={2} />);
    expect(host.querySelector('[role="progressbar"]')!.getAttribute("aria-valuenow")).toBe("100");
    expect(host.querySelector('[role="progressbar"]')!.getAttribute("aria-label") ?? host.textContent).toContain("Installing update");
    await rerender(<UpdateSurface {...base} state="installing" progress={-1} />);
    expect(host.querySelector('[role="progressbar"]')!.getAttribute("aria-valuenow")).toBe("0");
  });

  it("takes translated words for the buttons and falls back to inline for an unknown presentation", async () => {
    const labels = { check: "A", retry: "B", download: "C", relaunch: "D", goBack: "E", releaseNotes: "F", dismiss: "G" };
    const { host } = await render(
      <>
        <UpdateSurface {...base} {...handlers} state="current" back={{ version: "1" }} labels={labels} presentation={"banner" as never} />
        <UpdateSurface {...base} {...handlers} state="failed" labels={labels} />
        <UpdateSurface {...base} {...handlers} state="updateAvailable" labels={labels} />
        <UpdateSurface {...base} {...handlers} state="readyToRelaunch" labels={labels} />
        <UpdateSurface {...base} {...handlers} state="installed" labels={labels} />
      </>,
    );
    expect(names(host)).toEqual(["A", "E to 1", "F", "B", "F", "C", "F", "D", "F", "A", "F"]);
    expect(host.querySelector('[data-ouro="update-surface"]')!.getAttribute("data-presentation")).toBe("inline");
  });

  it("leaves the installed announcement to announceUpdated when it changes to installed", async () => {
    vi.useFakeTimers();
    try {
      const { rerender } = await render(<UpdateSurface {...base} state="installing" version="1.4.0" presentation="prominent" />);
      await rerender(<UpdateSurface {...base} state="installed" version="1.4.0" />);
      await act(async () => void vi.advanceTimersByTime(2000));
      expect(document.querySelector('[aria-live="polite"]')?.textContent).not.toBe("Updated to 1.4.0 on this launch.");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("UpdateSurface's data", () => {
  it("allows each state's actions, and Go back whenever there is a version to go back to but a download", () => {
    const expected: Record<UpdateState, string[]> = {
      notChecked: ["check"],
      checking: [],
      current: ["check"],
      updateAvailable: ["download"],
      installing: [],
      readyToRelaunch: ["relaunch"],
      installed: ["check"],
      unavailable: [],
      failed: ["check"],
    };
    for (const state of updateStates) {
      expect(allowedUpdateActions(state)).toEqual(expected[state]);
      expect(allowedUpdateActions(state, true)).toEqual(state === "installing" ? [] : [...expected[state], "goBack"]);
    }
  });

  it("describes a state with its label, progress only where there is a bar, and an unknown state as notChecked", () => {
    expect(describeUpdate({ state: "installing", progress: 0.4 })).toMatchObject({ label: "Installing", progress: 0.4, actions: [] });
    expect(describeUpdate({ state: "installing" }).progress).toBeNull();
    expect(describeUpdate({ state: "checking", progress: 0.4 }).progress).toBeNull();
    expect("progress" in describeUpdate({ state: "current", progress: 0.4 })).toBe(false);
    expect(describeUpdate({ state: "updateAvailable", back: { version: "1" } }).actions).toEqual(["download", "goBack"]);
    expect(describeUpdate({ state: "nope" as never })).toMatchObject({ state: "notChecked", label: "Not checked", actions: ["check"] });
  });

  it("reads a projection's actions by name, either spelling of go back, dropping what it does not know", () => {
    const snap = readUpdateProjection({
      version: "1.4",
      surface: { state: "readyToRelaunch", actions: [{ name: "check" }, { name: "download" }, { name: "relaunch", by: "person" }, { name: "goBack" }, { name: "go-back" }, { name: "dance" }] },
    });
    expect(snap.actions).toEqual(["check", "download", "relaunch", "goBack", "goBack"]);
    expect(snap).toMatchObject({ state: "readyToRelaunch", version: "1.4", label: "Ready" });
  });

  it("declares what an agent reads and the actions it may take", () => {
    expect(updateSurfaceAx.reads).toHaveLength(1);
    expect(updateSurfaceAx.reads[0]).toMatchObject({ id: "update", consent: "none", fields: ["state", "current", "version", "progress", "message", "whatsNew", "back", "actions"] });
    expect(updateSurfaceAx.reads[0]!.summary).toBe("The app's update state, versions, progress, What's new and which actions are allowed now.");
    const byId = Object.fromEntries(updateSurfaceAx.actions.map((a) => [a.id, a]));
    expect(byId.check!.summary).toBe("Check for a new version.");
    expect(byId.download).toMatchObject({ summary: "Download and install the available update.", agent: true });
    expect(byId.relaunch).toMatchObject({ summary: "Restart the app to finish the update.", agent: true });
    expect(byId["go-back"]).toMatchObject({ summary: "Go back to the earlier version.", agent: true });
  });

  it("draws an actions row only when a button is offered", async () => {
    const view = await render(<UpdateSurface {...base} state="current" />);
    expect(view.host.querySelector('[data-slot="update-surface-actions"]')).toBeNull();
    await view.rerender(<UpdateSurface {...base} state="current" onCheck={() => {}} />);
    expect(view.host.querySelector('[data-slot="update-surface-actions"]')).not.toBeNull();
  });

  it("hands the ref to a function ref and to an object ref", async () => {
    const seen: (HTMLElement | null)[] = [];
    const object = { current: null as HTMLElement | null };
    await render(<UpdateSurface {...base} state="current" ref={(node) => void seen.push(node)} />);
    await render(<UpdateSurface {...base} state="current" ref={object} />);
    expect(seen[0]?.getAttribute("data-ouro")).toBe("update-surface");
    expect(object.current?.getAttribute("data-ouro")).toBe("update-surface");
  });

  it("says which step failed from the state before it, whether or not a version is passed", async () => {
    const lines: [before: UpdateState, version: string | undefined, line: string][] = [
      ["checking", undefined, "Couldn't check for updates."],
      ["checking", "1.4", "Couldn't check for updates."],
      ["installing", "1.4", "Update 1.4 failed."],
      ["installing", undefined, "The update failed."],
      ["readyToRelaunch", "1.4", "Update 1.4 failed."],
      ["current", "1.4", "The update check or install failed."],
    ];
    for (const [before, version, line] of lines) {
      const shown = () => view.host.querySelector("[data-ouro-update-line]")!.textContent;
      const view = await render(<UpdateSurface {...base} state="installed" version={version} />);
      await view.rerender(<UpdateSurface {...base} state={before} version={version} />);
      await view.rerender(<UpdateSurface {...base} state="failed" version={version} />);
      expect(shown(), `${before}, version ${version}`).toBe(line);
      await view.rerender(<UpdateSurface {...base} state="failed" version={version} warning="No network" />);
      expect(shown(), `${before}, version ${version}, rerendered`).toBe(line);
    }
  });

  it("announces once per state change, not for a rerender in the same state", async () => {
    vi.useFakeTimers();
    try {
      const region = () => document.querySelector('[aria-live="polite"]')?.textContent ?? "";
      const view = await render(<UpdateSurface {...base} state="current" onCheck={() => {}} />);
      await act(async () => void vi.advanceTimersByTime(2000));
      const before = region();
      await view.rerender(<UpdateSurface {...base} state="current" message="Still fine" onCheck={() => {}} />);
      await act(async () => void vi.advanceTimersByTime(2000));
      expect(region()).toBe(before);
      await view.rerender(<UpdateSurface {...base} state="failed" onCheck={() => {}} />);
      await act(async () => void vi.advanceTimersByTime(2000));
      expect(region()).not.toBe(before);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps focus in the surface only while focus was in it, and tints only the prominent form", async () => {
    const view = await render(<UpdateSurface {...base} state="current" onCheck={() => {}} />);
    const root = view.host.querySelector<HTMLElement>('[data-ouro="update-surface"]')!;
    expect(root.className).not.toContain("color-mix");
    const button = root.querySelector("button")!;
    await act(async () => button.focus());
    await act(async () => button.blur());
    await view.rerender(<UpdateSurface {...base} state="failed" onCheck={() => {}} />);
    expect(root.contains(document.activeElement)).toBe(false);
    await act(async () => root.querySelector("button")!.focus());
    await view.rerender(<UpdateSurface {...base} state="installed" />);
    expect(document.activeElement).toBe(root);
    expect(root.className).not.toContain("color-mix");
  });

  it("leaves focus where it is when nothing in the surface held it, or when it sits on a button that stays", async () => {
    const view = await render(<UpdateSurface {...base} state="notChecked" onCheck={() => {}} onOpenRelease={() => {}} />);
    await view.rerender(<UpdateSurface {...base} state="current" onCheck={() => {}} onOpenRelease={() => {}} />);
    expect(document.activeElement).toBe(document.body);
    const release = [...view.host.querySelectorAll("button")].find((b) => b.textContent === "View release notes")!;
    await act(async () => release.focus());
    await view.rerender(<UpdateSurface {...base} state="failed" onCheck={() => {}} onOpenRelease={() => {}} />);
    expect(document.activeElement).toBe(release);
  });

  it("draws Try again solid and the other check buttons as outlines, and labels each bar for its state", async () => {
    const view = await render(<UpdateSurface {...base} state="failed" onCheck={() => {}} />);
    expect(view.host.querySelector("button")!.getAttribute("data-variant")).toBe("solid");
    await view.rerender(<UpdateSurface {...base} state="current" onCheck={() => {}} />);
    expect(view.host.querySelector("button")!.getAttribute("data-variant")).toBe("outline");
    await view.rerender(<UpdateSurface {...base} state="checking" />);
    expect(view.host.querySelector('[role="progressbar"]')!.getAttribute("aria-valuetext")).toBe("Checking for updates");
    expect(view.host.querySelector('[role="progressbar"]')!.textContent).toContain("Checking for updates");
    await view.rerender(<UpdateSurface {...base} state="installing" />);
    expect(view.host.querySelector('[role="progressbar"]')!.getAttribute("aria-valuetext")).toBe("Installing update");
    expect(view.host.querySelector('[role="progressbar"]')!.textContent).toContain("Installing update");
    await view.rerender(<UpdateSurface {...base} state="installing" progress={0.5} />);
    expect(view.host.querySelector('[role="progressbar"]')!.getAttribute("aria-valuenow")).toBe("50");
  });

  it("shows the checked line only when there is one", async () => {
    const view = await render(<UpdateSurface {...base} state="current" />);
    expect(view.host.querySelector('[data-slot="update-surface-checked"]')).toBeNull();
    await view.rerender(<UpdateSurface {...base} state="current" checkedAt="Checked 9:41 AM" />);
    expect(view.host.querySelector('[data-slot="update-surface-checked"]')!.textContent).toBe("Checked 9:41 AM");
  });

  it("gives a bar to checking and installing, and a tinted wash only to states that need a look", () => {
    const bars = updateStates.filter((state) => stateInfo[state].progress);
    expect(bars).toEqual(["checking", "installing"]);
    const washed = updateStates.filter((state) => stateInfo[state].wash !== "");
    expect(washed).toEqual(["updateAvailable", "readyToRelaunch", "failed"]);
    for (const state of washed) expect(stateInfo[state].wash).toMatch(/^bg-\[color-mix/);
  });
});
