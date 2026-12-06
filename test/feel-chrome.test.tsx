import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { createRoot, type Root } from "react-dom/client";
import { TextField } from "../registry/ouro/components/ouro/text-field/text-field";
import { tokenPx } from "../feel/probe/chrome/common";
import { ChromeFixture } from "../feel/fixture/chrome-fixtures";
import { chromeChecks, measureChrome } from "../feel/probe/chrome/index.ts";
import { trimTakesEffect } from "../feel/probe/chrome/text-off-center.ts";
import { resetLabelFrames, sampleLabelFrame } from "../feel/probe/chrome/label-grouping.ts";
import { act } from "../registry/ouro/lib/ouro/testing/act";
import { cleanupStories, renderStory, selectedStories, settle } from "./stories";

const roots: Root[] = [];
const hosts: HTMLElement[] = [];

async function fixture(name: string) {
  const host = document.createElement("div");
  document.body.append(host);
  hosts.push(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(<ChromeFixture name={name} />));
  return host;
}

beforeEach(async () => {
  await page.viewport(1280, 800);
});

afterEach(async () => {
  await act(async () => roots.splice(0).forEach((root) => root.unmount()));
  hosts.splice(0).forEach((host) => host.remove());
  await cleanupStories();
});

describe("chrome check fixtures", () => {
  it.each([
    ["paneEdgeMismatch", "pane-edge-high"],
    ["paneEdgeMismatch", "pane-corner-square"],
    ["paneEdgeMismatch", "pane-unexplained-allow"],
    ["nestedSurface", "nested-card"],
    ["nestedSurface", "nested-filled"],
    ["nestedSurface", "nested-divider"],
    ["nestedSurface", "nested-band"],
    ["labelGrouping", "label-next-to-icon"],
    ["labelGrouping", "label-same-component-other-icon"],
    ["elevationMismatch", "elevation-sibling-flat"],
    ["elevationMismatch", "elevation-nested"],
    ["textOffCenter", "text-high"],
    ["textOffCenter", "text-low"],
    ["labelGrouping", "label-outside-active-item"],
    ["agentPresence", "agent-with-presence"],
    ["agentPresence", "agent-heavy-backing"],
  ] as const)("%s identifies %s", async (measure, fixtureName) => {
    await fixture(fixtureName);
    expect(chromeChecks[measure]().length).toBeGreaterThan(0);
  });

  it("reports zero for every clean chrome fixture", async () => {
    for (const [measure, fixtureName] of [
      ["paneEdgeMismatch", "pane-clean"],
      ["paneEdgeMismatch", "pane-allowed"],
      ["paneEdgeMismatch", "pane-grid-corner"],
      ["paneEdgeMismatch", "pane-table-cells"],
      ["nestedSurface", "nested-clean"],
      ["labelGrouping", "label-selected-icon-pair"],
      ["labelGrouping", "label-inside-active-item"],
      ["elevationMismatch", "elevation-clean"],
      ["textOffCenter", "text-clean"],
      ["agentPresence", "agent-clean"],
    ] as const) {
      await fixture(fixtureName);
      expect(chromeChecks[measure]()).toEqual([]);
      const root = roots.pop()!;
      await act(async () => root.unmount());
      hosts.pop()!.remove();
    }
  });

  it("resolves the surface radius when the app never emits --radius-ouro-sm on :root", () => {
    const root = document.documentElement;
    root.style.setProperty("--radius", "10px");
    root.style.setProperty("--radius-ouro-sm", "initial");
    try {
      expect(tokenPx("--radius-ouro-sm")).toBeCloseTo(6, 1);
    } finally {
      root.style.removeProperty("--radius");
      root.style.removeProperty("--radius-ouro-sm");
    }
  });

  it("finds no off-centre text in a text field whose text is trimmed to its cap height", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    hosts.push(host);
    const root = createRoot(host);
    roots.push(root);
    await act(async () => root.render(
      <div style={{ font: "14px system-ui" }}>
        <TextField label="Search" hideLabel size="sm" defaultValue="Search" />
        <TextField label="Name" hideLabel defaultValue="Ari" />
      </div>,
    ));
    expect(chromeChecks.textOffCenter()).toEqual([]);
  });

  it.skipIf(!CSS.supports("text-box", "trim-both cap alphabetic"))("trusts a text trim only when a sample in that face shrinks to its cap height", () => {
    const host = document.createElement("div");
    host.style.font = "14px/20px system-ui";
    document.body.append(host);
    hosts.push(host);
    const canvas = document.createElement("canvas").getContext("2d")!;
    canvas.font = "14px system-ui";
    const cap = canvas.measureText("H").actualBoundingBoxAscent;
    const style = getComputedStyle(host);
    expect(trimTakesEffect(style, cap)).toBe(true);
    expect(trimTakesEffect(style, cap + 3)).toBe(false);
  });

  it("keeps a label that left its item on any frame, though it is back by the last", async () => {
    const host = await fixture("label-inside-active-item");
    const label = host.querySelector<HTMLElement>("#place-name")!;
    resetLabelFrames();
    sampleLabelFrame();
    label.style.position = "relative";
    label.style.left = "40px";
    sampleLabelFrame();
    label.style.left = "0";
    expect(chromeChecks.labelGrouping().length).toBeGreaterThan(0);
    resetLabelFrames();
    expect(chromeChecks.labelGrouping()).toEqual([]);
  });

  it("reports all six counts and the element-level evidence", async () => {
    await fixture("text-high");
    const report = measureChrome();
    expect(Object.keys(report.measures)).toEqual([
      "paneEdgeMismatch",
      "nestedSurface",
      "labelGrouping",
      "elevationMismatch",
      "textOffCenter",
      "agentPresence",
    ]);
    for (const [name, findings] of Object.entries(report.evidence)) {
      expect(report.measures[name]).toBe(findings.length);
      expect(findings.length).toBeLessThanOrEqual(50);
      for (const entry of findings) {
        expect(entry.element).not.toContain("Continue");
        expect(entry.bounds.width).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("keeps the count exact when evidence is capped", () => {
    const host = document.createElement("div");
    for (let index = 0; index < 55; index++) {
      const avatar = document.createElement("span");
      avatar.dataset["ouro"] = "avatar";
      avatar.dataset["shape"] = "agent";
      avatar.dataset["presence"] = "busy";
      host.append(avatar);
    }
    document.body.append(host);
    try {
      const report = measureChrome();
      expect(report.measures.agentPresence).toBe(55);
      expect(report.evidence.agentPresence).toHaveLength(50);
      expect(report.omitted.agentPresence).toBe(5);
    } finally {
      host.remove();
    }
  });
});

describe("chrome checks on Ouro stories", () => {
  it.each(selectedStories)("$id has no chrome craft findings", async (entry) => {
    await renderStory(entry.Story);
    await settle();
    const report = measureChrome();
    const findings = Object.entries(report.evidence).flatMap(([name, entries]) => entries.map((item) => `${name}: ${item.element}`));
    expect(findings, JSON.stringify(report.evidence)).toEqual([]);
  });
});
