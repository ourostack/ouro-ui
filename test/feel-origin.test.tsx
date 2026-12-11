import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { anchored, describeOverlay, frameOf, judgeOrigin, motionEnds, type OriginFinding } from "../feel/checks/origin.ts";
import { sliced } from "./slice.ts";
import { cleanupStories, openPopup, overlayOpeners, renderStory, selectedStories, settle } from "./stories.tsx";
import type { Opener, StoryEntry } from "./stories.tsx";

// Ouro Feel's spatial check (MC-13): every overlay a story opens grows from the side of what opened it when it is anchored there,
// and leaves the way it came (feel/checks/origin.ts). It reads 0 in every story, with no list of known findings.

/**
 * The openers whose overlays are checked. A column of rows a component repeats (a reorder handle's menu on each row) gives triggers
 * of one kind, size and left edge that differ only in height on the page: the first and last are checked, the last because an
 * overlay near the bottom of the page may flip to open above. Every other trigger (a thumbnail of another shape, a Button the
 * app passed in) is checked.
 */
function checkedOpeners(openers: Opener[]): Opener[] {
  const rows = new Map<string, Opener[]>();
  for (const opener of openers) {
    const { trigger } = opener;
    const control = trigger?.getAttribute("data-ouro-control");
    const part = trigger?.getAttribute("data-ouro-part");
    if (!trigger || !control || !part || trigger.hasAttribute("data-ouro")) continue;
    const box = trigger.getBoundingClientRect();
    const key = [control, part, trigger.getAttribute("aria-haspopup"), Math.round(box.left), Math.round(box.width), Math.round(box.height)].join("|");
    rows.set(key, [...(rows.get(key) ?? []), opener]);
  }
  const between = new Set([...rows.values()].flatMap((row) => row.slice(1, -1)));
  return openers.filter((opener) => !between.has(opener));
}

async function originsOf({ id, Story, parameters }: StoryEntry): Promise<string[]> {
  const host = await renderStory(Story);
  await settle();
  const problems: string[] = [];
  for (const opener of checkedOpeners(overlayOpeners(id, host, parameters))) {
    const trigger = opener.trigger?.isConnected ? frameOf(opener.trigger) : null;
    const entering = motionEnds(openPopup);
    await opener.open();
    const enter = await entering;
    await vi.waitFor(() => {
      if (!openPopup()) throw new Error(`opening "${opener.name}" opened no overlay`);
    }, { timeout: 10_000, interval: 20 });
    const popup = openPopup()!;
    await settle();
    const rest = frameOf(popup);
    const leaving = motionEnds(() => (popup.matches("[data-open]") ? null : popup));
    await userEvent.keyboard("{Escape}");
    const exit = await leaving;
    await vi.waitFor(() => {
      if (openPopup()) throw new Error("Escape did not close the overlay");
    }, { timeout: 10_000, interval: 20 });
    await settle();
    const findings: OriginFinding[] = judgeOrigin({ overlay: describeOverlay(popup), rest, enter, exit, trigger: anchored(popup) ? trigger : null });
    problems.push(...findings.map((finding) => `"${opener.name}": ${finding.measure} ${JSON.stringify(finding.measurements)} on ${finding.overlay}`));
  }
  return problems;
}

describe("overlay origins in every story", () => {
  beforeEach(async () => {
    await page.viewport(1280, 800);
  });
  afterEach(cleanupStories);

  it.each(sliced(selectedStories, "feel: origins"))("$id grows each overlay from what opened it and lets it leave the way it came", async (entry) => {
    expect((await originsOf(entry)).join("\n")).toBe("");
  });
});

describe("overlay origins prove they can fail", () => {
  afterEach(() => {
    document.body.replaceChildren();
  });

  /** A trigger at the top left, and a popup below it that animates in and out as `enter` and `exit` say, from `origin`. */
  async function popupCase(enter: Keyframe[], exit: Keyframe[], origin: string, aligned = true): Promise<OriginFinding[]> {
    const trigger = document.createElement("button");
    trigger.textContent = "Open";
    trigger.style.cssText = "position:fixed;left:40px;top:40px;width:80px;height:32px";
    const popup = document.createElement("div");
    popup.dataset["side"] = "bottom";
    if (aligned) popup.dataset["align"] = "start";
    popup.style.cssText = `position:fixed;left:40px;top:80px;width:200px;height:120px;background:#eee;transform-origin:${origin}`;
    document.body.append(trigger);
    const entering = motionEnds(() => (popup.isConnected ? popup : null));
    document.body.append(popup);
    popup.animate(enter, { duration: 2000 });
    const entrance = await entering;
    const rest = frameOf(popup);
    const leaving = motionEnds(() => popup);
    popup.animate(exit, { duration: 2000 });
    const departure = await leaving;
    return judgeOrigin({ overlay: describeOverlay(popup), rest, enter: entrance, exit: departure, trigger: anchored(popup) ? frameOf(trigger) : null });
  }

  const grow = [{ transform: "scale(0.96)", opacity: 0 }, { transform: "none", opacity: 1 }];
  const shrink = [{ transform: "none", opacity: 1 }, { transform: "scale(0.96)", opacity: 0 }];

  it("reads 0 for a popup that grows from its trigger and shrinks back to it, and for one that only fades", async () => {
    expect(await popupCase(grow, shrink, "60px -8px")).toEqual([]);
    document.body.replaceChildren();
    expect(await popupCase([{ opacity: 0 }, { opacity: 1 }], [{ opacity: 1 }, { opacity: 0 }], "center")).toEqual([]);
  });

  it("finds a popup that grows from its own centre, away from its trigger", async () => {
    expect((await popupCase(grow, shrink, "center")).map((finding) => finding.measure)).toEqual(["originMismatch"]);
  });

  it("finds a popup that slides in from the side away from its trigger", async () => {
    const fromBelow = [{ transform: "translateY(12px)" }, { transform: "none" }];
    const back = [{ transform: "none" }, { transform: "translateY(12px)" }];
    expect((await popupCase(fromBelow, back, "center")).map((finding) => finding.measure)).toEqual(["originMismatch"]);
  });

  it("finds an exit that leaves another way than the entrance came", async () => {
    const away = [{ transform: "none" }, { transform: "translateY(16px)" }];
    expect((await popupCase(grow, away, "60px -8px")).map((finding) => finding.measure)).toEqual(["exitMismatch"]);
  });

  it("leaves a sheet's edge alone: an overlay marked with a side but no alignment is anchored to the screen, not a trigger", async () => {
    const fromBelow = [{ transform: "translateY(120px)" }, { transform: "none" }];
    const back = [{ transform: "none" }, { transform: "translateY(120px)" }];
    const findings = await popupCase(fromBelow, back, "center", false);
    expect(findings).toEqual([]);
  });

  it("finds an exit that shrinks to its centre after growing from its trigger", async () => {
    const centred = [{ transform: "none", transformOrigin: "center" }, { transform: "scale(0.9)", transformOrigin: "center" }];
    expect((await popupCase(grow, centred, "60px -8px")).map((finding) => finding.measure)).toEqual(["exitMismatch"]);
  });
});
