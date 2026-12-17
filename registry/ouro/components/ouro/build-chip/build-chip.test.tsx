import { type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { BuildChip, type BuildChipBuild } from "@/registry/ouro/components/ouro/build-chip/build-chip";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { watchAnnouncements } from "@/registry/ouro/lib/ouro/testing/announcements";

const builds: readonly BuildChipBuild[] = [
  { id: "official", label: "Official 1.2.3" },
  { id: "w1", label: "feature/x", dirty: true },
];

const roots: Root[] = [];
const hosts: Element[] = [];

async function render(node: ReactNode) {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(node));
  return { root, el: host.querySelector<HTMLElement>('[data-ouro="build-chip"]')! };
}

const NOW = Date.UTC(2026, 11, 4, 12, 0, 0);
const minutesAgo = (minutes: number) => NOW - minutes * 60_000;
let clipboard: string[] = [];

/** Puts a Clipboard API in place that records what it is given, or refuses. */
function stubClipboard(behaviour: "write" | "refuse" | "absent") {
  const value =
    behaviour === "absent"
      ? undefined
      : {
          writeText: (text: string) => {
            if (behaviour === "refuse") return Promise.reject(new DOMException("Denied", "NotAllowedError"));
            clipboard.push(text);
            return Promise.resolve();
          },
        };
  Object.defineProperty(navigator, "clipboard", { configurable: true, get: () => value });
}

async function builtLine(minutes: number, labels?: { built?: (when: string) => string }) {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  await render(<BuildChip builds={[{ id: "w1", label: "feature/x", builtAt: minutesAgo(minutes) }]} current="w1" labels={labels} />);
  await userEvent.click(page.getByRole("button", { name: "feature/x" }));
  return page.getByRole("menuitemradio");
}

afterEach(async () => {
  vi.useRealTimers();
  clipboard = [];
  delete (navigator as { clipboard?: unknown }).clipboard;
  for (const root of roots.splice(0)) await act(async () => root.unmount());
  for (const host of hosts.splice(0)) host.remove();
  vi.restoreAllMocks();
});

describe("BuildChip", () => {
  it("names the current build in the trigger", async () => {
    const { el } = await render(<BuildChip builds={builds} current="official" />);
    expect(page.getByRole("button", { name: "Official 1.2.3" }).element()).toBe(el.querySelector("button"));
  });

  it("adds the dirty word after a dirty build's label", async () => {
    await render(<BuildChip builds={builds} current="w1" />);
    expect(page.getByRole("button", { name: "feature/x + edits" }).element()).toBeTruthy();
  });

  it("opens a picker of every build, the official one included, with the current one marked", async () => {
    await render(<BuildChip builds={builds} current="official" />);
    await userEvent.click(page.getByRole("button", { name: "Official 1.2.3" }));
    await expect.element(page.getByRole("menuitemradio", { name: "Official 1.2.3" })).toHaveAttribute("aria-checked", "true");
    await expect.element(page.getByRole("menuitemradio", { name: "feature/x + edits" })).toHaveAttribute("aria-checked", "false");
    await expect.element(page.getByText("Build")).toBeVisible();
  });

  it("takes the picker's group label in another language", async () => {
    await render(<BuildChip builds={builds} current="official" labels={{ group: "Compilation" }} />);
    await userEvent.click(page.getByRole("button", { name: "Official 1.2.3" }));
    await expect.element(page.getByText("Compilation")).toBeVisible();
  });

  it("reports the id of the build a person chooses", async () => {
    const onSelect = vi.fn();
    await render(<BuildChip builds={builds} current="official" onSelect={onSelect} />);
    await userEvent.click(page.getByRole("button", { name: "Official 1.2.3" }));
    await userEvent.click(page.getByRole("menuitemradio", { name: "feature/x + edits" }));
    expect(onSelect).toHaveBeenCalledWith("w1");
  });

  it("shows the skew message and runs its fix, in no warning tone", async () => {
    const onFix = vi.fn();
    await render(<BuildChip builds={builds} current="w1" skew={{ message: "2 commits behind main", fixLabel: "Update", onFix }} />);
    await userEvent.click(page.getByRole("button", { name: "feature/x + edits" }));
    await expect.element(page.getByText("2 commits behind main")).toBeVisible();
    const fix = page.getByRole("menuitem", { name: "Update" });
    expect(getComputedStyle(fix.element()).color).toBe(getComputedStyle(page.getByRole("menuitemradio", { name: "Official 1.2.3" }).element()).color);
    await userEvent.click(fix);
    expect(onFix).toHaveBeenCalled();
  });

  it("takes the words in another language", async () => {
    await render(<BuildChip builds={builds} current="w1" labels={{ dirty: "(local edits)" }} />);
    expect(page.getByRole("button", { name: "feature/x (local edits)" }).element()).toBeTruthy();
  });

  it("names the fix for a current id that is not in builds, without the empty-list message", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await render(<BuildChip builds={builds} current="missing" />);
    const said = [...error.mock.calls, ...warn.mock.calls].map((c) => String(c[0])).join("\n");
    expect(said).toContain('[ouro-ui] BuildChip: current="missing" is not in builds, so the trigger shows no build. Fix: <BuildChip builds={builds} current={builds[0].id} />.');
    expect(said).not.toContain("builds is empty");
  });

  it("names the fix for an empty list, without the missing-current message", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await render(<BuildChip builds={[]} current="official" />);
    const said = [...error.mock.calls, ...warn.mock.calls].map((c) => String(c[0])).join("\n");
    expect(said).toContain('[ouro-ui] BuildChip: builds is empty, so there is nothing to choose. Fix: <BuildChip builds={[{ id: "official", label: "Official 1.2.3" }]} current="official" />.');
    expect(said).not.toContain("is not in builds");
  });

  it("names the fix for an appearance class", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await render(<BuildChip builds={builds} current="official" className="text-red-500" />);
    const said = [...error.mock.calls, ...warn.mock.calls].map((c) => String(c[0])).join("\n");
    expect(said).toContain('[ouro-ui] BuildChip: "text-red-500" sets appearance');
    expect(said).toContain('Fix: remove "text-red-500"; BuildChip takes its colors from the theme.');
  });

  it("reads a build's age in minutes, hours and days, and moves up at each boundary", async () => {
    await expect.element(await builtLine(12)).toHaveTextContent("feature/x · built 12 min. ago");
  });

  it("reads 59 minutes in minutes and 60 in hours", async () => {
    await expect.element(await builtLine(59)).toHaveTextContent("feature/x · built 59 min. ago");
  });

  it("reads an hour", async () => {
    await expect.element(await builtLine(60)).toHaveTextContent("feature/x · built 1 hr. ago");
  });

  it("reads the last hour of the day in hours", async () => {
    await expect.element(await builtLine(1439)).toHaveTextContent("feature/x · built 24 hr. ago");
  });

  it("reads a day", async () => {
    await expect.element(await builtLine(1440)).toHaveTextContent("feature/x · built yesterday");
  });

  it("words the age in another language", async () => {
    await expect.element(await builtLine(12, { built: (when) => `compilé ${when}` })).toHaveTextContent("feature/x · compilé 12 min. ago");
  });

  it("shows no age for a build without builtAt", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    await render(<BuildChip builds={builds} current="official" />);
    await userEvent.click(page.getByRole("button", { name: "Official 1.2.3" }));
    const item = page.getByRole("menuitemradio", { name: "feature/x + edits" });
    await expect.element(item).toBeVisible();
    expect(item.element().textContent).toBe("feature/x + edits");
  });

  it("copies the current build's info from the picker and says Copied once", async () => {
    stubClipboard("write");
    await render(<BuildChip builds={[{ id: "w1", label: "feature/x", info: "feature/x@9a3c7f1" }]} current="w1" />);
    const announced = watchAnnouncements();
    try {
      await userEvent.click(page.getByRole("button", { name: "feature/x" }));
      await userEvent.click(page.getByRole("menuitem", { name: "Copy build info" }));
      await expect.poll(() => clipboard).toEqual(["feature/x@9a3c7f1"]);
      await expect.poll(() => announced.count("Copied")).toBe(1);
    } finally {
      announced.stop();
    }
  });

  it("never puts info in the trigger or the picker's names", async () => {
    stubClipboard("write");
    await render(<BuildChip builds={[{ id: "w1", label: "feature/x", info: "feature/x@9a3c7f1" }]} current="w1" />);
    await userEvent.click(page.getByRole("button", { name: "feature/x" }));
    expect(document.body.textContent).not.toContain("9a3c7f1");
  });

  it("takes the copy item's and the confirmation's words in another language", async () => {
    stubClipboard("write");
    await render(<BuildChip builds={[{ id: "w1", label: "feature/x", info: "x" }]} current="w1" labels={{ copyInfo: "Copier", copied: "Copié" }} />);
    const announced = watchAnnouncements();
    try {
      await userEvent.click(page.getByRole("button", { name: "feature/x" }));
      await userEvent.click(page.getByRole("menuitem", { name: "Copier" }));
      await expect.poll(() => announced.count("Copié")).toBe(1);
    } finally {
      announced.stop();
    }
  });

  it("offers no copy item for a build without info", async () => {
    await render(<BuildChip builds={builds} current="w1" />);
    await userEvent.click(page.getByRole("button", { name: "feature/x + edits" }));
    expect(page.getByRole("menuitem", { name: "Copy build info" }).query()).toBeNull();
  });

  it("stays quiet when the clipboard refuses or is absent", async () => {
    for (const behaviour of ["refuse", "absent"] as const) {
      stubClipboard(behaviour);
      await render(<BuildChip builds={[{ id: "w1", label: "feature/x", info: "x" }]} current="w1" />);
      const announced = watchAnnouncements();
      try {
        await userEvent.click(page.getByRole("button", { name: "feature/x" }));
        await userEvent.click(page.getByRole("menuitem", { name: "Copy build info" }));
        await act(async () => {});
        expect(announced.count("Copied")).toBe(0);
      } finally {
        announced.stop();
      }
      for (const root of roots.splice(0)) await act(async () => root.unmount());
    }
  });
});
