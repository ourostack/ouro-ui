import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { commands } from "vitest/browser";
import { Toaster } from "@/registry/ouro/components/ouro/toast/toaster";
import { UpdateSurface, type UpdateSurfaceProps } from "@/registry/ouro/components/ouro/update-surface/update-surface";
import { announceUpdated, toast } from "@/registry/ouro/lib/ouro/toast";
import { act } from "@/registry/ouro/lib/ouro/testing/act";
import { watchAnnouncements } from "@/registry/ouro/lib/ouro/testing/announcements";

let root: Root;
let host: HTMLElement;
afterEach(async () => {
  await act(async () => {
    toast.dismiss();
    root?.unmount();
  });
  host?.remove();
  vi.useRealTimers();
});

async function setup(state?: UpdateSurfaceProps["state"]) {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<><button data-test-harness>Keep working</button><Toaster />{state && <UpdateSurface state={state} appName="Tandem" version="1.4" />}</>));
  await advance(150);
  const button = host.querySelector("button")!;
  await act(async () => button.focus());
  return button;
}

const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const item = () => document.querySelector<HTMLElement>('[data-ouro="toast"]');
// Records whether the toast ever gets its ending style: its exit runs on the real clock, so on a loaded runner it can be gone before a read.
function watchEnding(node: HTMLElement) {
  let ended = node.hasAttribute("data-ending-style");
  const observer = new MutationObserver((records) => void (ended ||= records.some((record) => record.oldValue === null)));
  observer.observe(node, { attributes: true, attributeFilter: ["data-ending-style"], attributeOldValue: true });
  return {
    ended: () => (ended ||= observer.takeRecords().some((record) => record.oldValue === null)),
    stop: () => observer.disconnect(),
  };
}
const finish = () => document.getAnimations().forEach((animation) => animation.finish());

describe("announceUpdated", () => {
  it("confirms politely once without taking focus and expires on normal toast timing", async () => {
    const button = await setup();
    const announcements = watchAnnouncements();
    try {
      await act(async () => { announceUpdated({ appName: "Tandem", version: "1.4" }); });
      await advance(150);
      expect(item()!.querySelector("[data-ouro-toast-title]")!.textContent).toBe("Tandem updated to 1.4");
      expect(item()!.querySelector("[data-ouro-toast-description]")).toBeNull();
      expect(item()!.textContent).not.toContain("Done");
      expect(document.activeElement).toBe(button);
      expect(announcements.count("Tandem updated to 1.4")).toBe(1);
      expect(announcements.matching("Tandem updated to 1.4")[0]!.region.getAttribute("aria-live")).toBe("polite");
      await advance(4849);
      expect(item()!.hasAttribute("data-ending-style")).toBe(false);
      const ending = watchEnding(item()!);
      await advance(1);
      expect(ending.ended()).toBe(true);
      ending.stop();
      await expect.poll(() => { finish(); return item(); }).toBeNull();
      expect(document.activeElement).toBe(button);
      expect(announcements.count("Tandem updated to 1.4")).toBe(1);
    } finally {
      announcements.stop();
    }
  });

  it("announces the installed update only through the toast beside a changing settings row", async () => {
    const button = await setup("readyToRelaunch");
    const announcements = watchAnnouncements();
    try {
      await act(async () => {
        root.render(<><button data-test-harness>Keep working</button><Toaster /><UpdateSurface state="installed" appName="Tandem" version="1.4" /></>);
        announceUpdated({ appName: "Tandem", version: "1.4" });
      });
      await advance(2000);
      expect(announcements.changes.map(({ text }) => text)).toEqual(["Tandem updated to 1.4"]);
      expect(document.activeElement).toBe(button);
    } finally {
      announcements.stop();
    }
  });

  it("offers only What's new and still expires when release notes are available", async () => {
    await setup();
    const open = vi.fn();
    await act(async () => { announceUpdated({ appName: "Tandem", version: "1.4", onOpenRelease: open }); });
    await advance(150);
    const action = item()!.querySelector<HTMLButtonElement>('[data-ouro-part="action"]')!;
    expect(action.textContent).toBe("What's new");
    await act(async () => action.click());
    expect(open).toHaveBeenCalledOnce();
    await expect.poll(() => { finish(); return item(); }).toBeNull();
    await act(async () => { announceUpdated({ appName: "Tandem", version: "1.4", onOpenRelease: open }); });
    await advance(4999);
    expect(item()!.hasAttribute("data-ending-style")).toBe(false);
    const ending = watchEnding(item()!);
    await advance(1);
    expect(ending.ended()).toBe(true);
    ending.stop();
    await expect.poll(() => { finish(); return item(); }).toBeNull();
    expect(open).toHaveBeenCalledOnce();
  });

  it("appears without travel under reduced motion", async () => {
    await commands.emulateMedia({ reducedMotion: "reduce" });
    try {
      await setup();
      await act(async () => { announceUpdated({ appName: "Tandem", version: "1.4" }); });
      await advance(150);
      const style = getComputedStyle(item()!);
      expect(style.transitionProperty.split(",").map((property) => property.trim())).toEqual(["opacity"]);
      expect(item()!.getAnimations().flatMap((animation) => (animation.effect as KeyframeEffect).getKeyframes()).some((frame) => "transform" in frame || "translate" in frame)).toBe(false);
    } finally {
      await commands.emulateMedia({ reducedMotion: "no-preference" });
    }
  });
});
