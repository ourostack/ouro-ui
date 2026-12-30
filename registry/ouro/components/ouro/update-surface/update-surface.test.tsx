import { createRoot, type Root } from "react-dom/client";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { UpdateSurface, type UpdateSurfaceProps } from "@/registry/ouro/components/ouro/update-surface/update-surface";
import { expectAxRendered } from "@/registry/ouro/ax/component";
import { allowedUpdateActions, describeUpdate, readUpdateProjection, stateInfo, updateStates, updateSurfaceAx } from "@/registry/ouro/components/ouro/update-surface/update-surface-styles";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { pressTab } from "@/registry/ouro/lib/ouro/testing/tab";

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

const base = { appName: "Tandem" } as const;
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  hosts.splice(0).forEach((host) => host.remove());
});

describe("UpdateSurface", () => {
  it("names each of the nine states with Swift's label and says it in one line", async () => {
    for (const state of updateStates) {
      const { host } = await render(<UpdateSurface {...base} state={state} version="1.4.0" />);
      const surface = host.querySelector('[data-ouro="update-surface"]')!;
      expect(surface.getAttribute("data-state")).toBe(state);
      expect(surface.textContent).toContain(stateInfo[state].label);
      expect(surface.querySelector("[data-ouro-update-line]")!.textContent).not.toBe("");
    }
    expect(updateStates).toHaveLength(9);
  });

  it("shows a bar while checking or installing: indeterminate until progress is known", async () => {
    const { host, rerender } = await render(<UpdateSurface {...base} state="installing" progress={0.4} />);
    expect(host.querySelector('[role="progressbar"]')!.getAttribute("aria-valuenow")).toBe("40");
    await rerender(<UpdateSurface {...base} state="installing" />);
    expect(host.querySelector('[role="progressbar"]')!.hasAttribute("aria-valuenow")).toBe(false);
    await rerender(<UpdateSurface {...base} state="checking" />);
    expect(host.querySelector('[role="progressbar"]')).not.toBeNull();
    await rerender(<UpdateSurface {...base} state="current" />);
    expect(host.querySelector('[role="progressbar"]')).toBeNull();
  });

  it("offers the action that fits each state and calls its callback", async () => {
    const calls: string[] = [];
    const handlers: Partial<UpdateSurfaceProps> = {
      onCheck: () => calls.push("check"),
      onDownload: () => calls.push("download"),
      onRelaunch: () => calls.push("relaunch"),
    };
    const press = async (state: UpdateSurfaceProps["state"], name: string) => {
      const { host } = await render(<UpdateSurface {...base} state={state} {...handlers} />);
      const button = [...host.querySelectorAll("button")].find((b) => b.textContent === name)!;
      await act(async () => button.click());
    };
    await press("updateAvailable", "Download update");
    await press("readyToRelaunch", "Relaunch to update");
    await press("failed", "Try again");
    await press("current", "Check for updates");
    expect(calls).toEqual(["download", "relaunch", "check", "check"]);
  });

  it("presses each available action with Enter and Space, but not Check while checking", async () => {
    const cases = [
      { state: "notChecked", names: ["Check for updates"] },
      { state: "current", names: ["Check for updates", "Go back to 1.3", "View release notes"] },
      { state: "updateAvailable", names: ["Download update"] },
      { state: "readyToRelaunch", names: ["Relaunch to update"] },
      { state: "installed", names: ["Check for updates"] },
      { state: "failed", names: ["Try again"] },
      { state: "checking", names: ["Check for updates"] },
    ] as const;
    for (const { state, names } of cases) {
      const calls: string[] = [];
      const { host } = await render(
        <UpdateSurface
          {...base}
          state={state}
          back={state === "current" ? { version: "1.3" } : undefined}
          onCheck={() => calls.push(state === "failed" ? "Try again" : "Check for updates")}
          onDownload={() => calls.push("Download update")}
          onRelaunch={() => calls.push("Relaunch to update")}
          onGoBack={() => calls.push("Go back to 1.3")}
          onOpenRelease={state === "current" ? () => calls.push("View release notes") : undefined}
        />,
      );
      const before = document.createElement("button");
      host.before(before);
      before.focus();
      for (const name of names) {
        await pressTab();
        expect(document.activeElement).toHaveAccessibleName(name);
        await userEvent.keyboard("{Enter}");
        await userEvent.keyboard(" ");
      }
      expect(calls).toEqual(state === "checking" ? [] : names.flatMap((name) => [name, name]));
      before.remove();
    }
  });

  it("keeps Check for updates reachable in installed and current", async () => {
    for (const state of ["installed", "current"] as const) {
      const onCheck = vi.fn();
      const { host } = await render(<UpdateSurface {...base} state={state} onCheck={onCheck} />);
      const button = [...host.querySelectorAll("button")].find((b) => b.textContent === "Check for updates")!;
      await act(async () => button.click());
      expect(onCheck).toHaveBeenCalledOnce();
    }
  });

  it("fills a compact window of about 420px for the window presentation, whatever the container", async () => {
    const { host } = await render(<div style={{ width: 900 }}><UpdateSurface {...base} state="updateAvailable" version="1.4.0" onDownload={() => {}} onCheck={() => {}} presentation="window" /></div>);
    const node = host.querySelector<HTMLElement>('[data-ouro="update-surface"]')!;
    expect(node.getAttribute("data-presentation")).toBe("window");
    expect(node.getBoundingClientRect().width).toBeLessThanOrEqual(420);
  });

  it("keeps the check button focusable but unavailable while checking", async () => {
    const onCheck = vi.fn();
    const { host } = await render(<UpdateSurface {...base} state="checking" onCheck={onCheck} />);
    const button = host.querySelector("button")!;
    expect(button.getAttribute("aria-disabled")).toBe("true");
    await act(async () => button.click());
    expect(onCheck).not.toHaveBeenCalled();
  });

  it("shows What's new only with an update to read about, and Go back only with a version to go back to", async () => {
    const onGoBack = vi.fn();
    const { host, rerender } = await render(
      <UpdateSurface {...base} state="updateAvailable" whatsNew={{ version: "1.4", text: "Faster" }} back={{ version: "1.2" }} onGoBack={onGoBack} />,
    );
    expect(host.textContent).toContain("What's new in 1.4");
    await act(async () => [...host.querySelectorAll("button")].find((b) => b.textContent === "Go back to 1.2")!.click());
    expect(onGoBack).toHaveBeenCalledOnce();
    await rerender(<UpdateSurface {...base} state="current" whatsNew={{ text: "Faster" }} onGoBack={onGoBack} />);
    expect(host.textContent).not.toContain("What's new");
    expect(host.querySelectorAll("button")).toHaveLength(0);
  });

  it("writes a warning in the warning colour ahead of the message, and a failure's reason beside Try again", async () => {
    const { host } = await render(<UpdateSurface {...base} state="failed" message="Server said no" warning="No network" onCheck={() => {}} />);
    expect(host.querySelector("[data-ouro-update-detail]")!.textContent).toBe("No network");
    expect(host.textContent).toContain("Try again");
  });

  it("corrects a prominent installed surface to inline and names announceUpdated once", async () => {
    const onDismiss = vi.fn();
    const node = <UpdateSurface {...base} state="installed" version="1.4.0" presentation="prominent" onDismiss={onDismiss} onOpenRelease={() => {}} />;
    const { host, rerender } = await render(node);
    await rerender(<UpdateSurface {...node.props} />);
    expect(host.querySelector("[data-presentation]")!.getAttribute("data-presentation")).toBe("inline");
    expect(host.textContent).toContain("Updated to 1.4.0 on this launch.");
    expect(host.textContent).not.toContain("Done");
    expect(host.querySelector('[data-slot="update-surface-confirmation"]')).toBeNull();
    expect(onDismiss).not.toHaveBeenCalled();
    expect(host.textContent).toContain("View release notes");
    expect(warn.mock.calls).toHaveLength(1);
    expect(warn.mock.calls[0]![0]).toContain("[ouro-ui] UpdateSurface: installed updates belong inline");
    expect(warn.mock.calls[0]![0]).toContain("Fix: announceUpdated({ appName, version, onOpenRelease })");
  });

  it("never takes focus, in either presentation", async () => {
    const outside = document.createElement("button");
    document.body.append(outside);
    hosts.push(outside);
    outside.focus();
    await render(<UpdateSurface {...base} state="readyToRelaunch" presentation="prominent" onRelaunch={() => {}} />);
    expect(document.activeElement).toBe(outside);
  });

  it("announces a change of state politely, and nothing on the first render", async () => {
    vi.useFakeTimers();
    try {
      const region = () => document.querySelector('[aria-live="polite"]')?.textContent ?? "";
      const { rerender } = await render(<UpdateSurface {...base} state="current" />);
      await act(async () => void vi.advanceTimersByTime(2000));
      expect(region()).toBe("");
      await rerender(<UpdateSurface {...base} state="updateAvailable" version="1.4.0" />);
      await act(async () => void vi.advanceTimersByTime(2000));
      expect(region()).toBe("Update 1.4.0 is available.");
    } finally {
      vi.useRealTimers();
    }
  });

  it("falls back to notChecked for an unknown state and names the fix", async () => {
    const { host } = await render(<UpdateSurface {...base} state={"downloading" as never} />);
    expect(host.querySelector('[data-ouro="update-surface"]')!.getAttribute("data-state")).toBe("notChecked");
    expect(warn.mock.calls.flat().join(" ")).toContain("[ouro-ui] UpdateSurface:");
  });

  it("names the class to remove when className sets appearance", async () => {
    await render(<UpdateSurface {...base} state="current" className="bg-red-500" />);
    expect(warn.mock.calls.flat().join(" ")).toContain('remove "bg-red-500"');
  });
  it("names the real prop for each prop an agent guesses, with the exact fix", async () => {
    const guesses = { status: "x", downloading: true, onInstall: () => {}, onRetry: () => {}, error: "x" } as Record<string, unknown>;
    await render(<UpdateSurface {...base} state="current" {...guesses} />);
    const text = warn.mock.calls.flat().join("\n");
    for (const part of [
      "status is not a prop; the state is `state`",
      '<UpdateSurface state="current" appName="Tandem">',
      "downloading is not a prop; a download is `installing`",
      '<UpdateSurface state="installing" progress={0.4} appName="Tandem">',
      "onInstall is not a prop; use onDownload or onRelaunch",
      "<UpdateSurface onDownload={download} onRelaunch={relaunch}>",
      "onRetry is not a prop; a retry is onCheck",
      '<UpdateSurface state="failed" onCheck={check} appName="Tandem">',
      "error is not a prop; say why with warning or message",
      '<UpdateSurface state="failed" warning="No network" appName="Tandem">',
    ]) expect(text).toContain(part);
  });

  it("lists every state in the message for an unknown one", async () => {
    await render(<UpdateSurface {...base} state={"gone" as never} />);
    const text = warn.mock.calls.flat().join("\n");
    expect(text).toContain('state="gone" is not a state; use "notChecked", "checking", "current", "updateAvailable", "installing", "readyToRelaunch", "installed", "unavailable", "failed"');
    expect(text).toContain('<UpdateSurface state="notChecked" appName="Tandem">');
  });

  it("declares check, download, relaunch and go-back for an agent, each on its button", async () => {
    const view = await render(<UpdateSurface {...base} state="failed" onCheck={() => {}} onDownload={() => {}} onRelaunch={() => {}} onGoBack={() => {}} back={{ version: "1.2" }} />);
    expectAxRendered(updateSurfaceAx, view.host, { ids: ["check", "go-back"] });
    await view.rerender(<UpdateSurface {...base} state="updateAvailable" onDownload={() => {}} />);
    expectAxRendered(updateSurfaceAx, view.host, { ids: ["download"] });
    await view.rerender(<UpdateSurface {...base} state="readyToRelaunch" onRelaunch={() => {}} />);
    expectAxRendered(updateSurfaceAx, view.host, { ids: ["relaunch"] });
    expect(updateSurfaceAx.actions.map((a) => [a.id, a.agent])).toEqual([["check", true], ["download", true], ["relaunch", true], ["go-back", true]]);
  });

  it("describes each state as data for an agent, with the actions the surface offers", () => {
    expect(updateStates.map((state) => describeUpdate({ state }).state)).toEqual([...updateStates]);
    expect(allowedUpdateActions("updateAvailable")).toEqual(["download"]);
    expect(allowedUpdateActions("readyToRelaunch", true)).toEqual(["relaunch", "goBack"]);
    expect(allowedUpdateActions("installing", true)).toEqual([]);
    expect(describeUpdate({ state: "installing", progress: 0.4 }).progress).toBe(0.4);
    expect(describeUpdate({ state: "installing" }).progress).toBeNull();
    expect(describeUpdate({ state: "current" }).progress).toBeUndefined();
  });

  it("reads an app's projection: state and actions from its surface, the rest from the top level", () => {
    const snap = readUpdateProjection({ version: "1.4.0", back: { version: "1.2.0" }, surface: { state: "readyToRelaunch", actions: [{ name: "relaunch", by: "person" }, { name: "goBack", by: "person" }] } });
    expect(snap).toMatchObject({ state: "readyToRelaunch", version: "1.4.0", actions: ["relaunch", "goBack"] });
    expect(readUpdateProjection({ surface: { state: "current", actions: [{ name: "check", by: "anyone" }] } }).actions).toEqual(["check"]);
  });
});
