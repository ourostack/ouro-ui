"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { checkTheme, devWarn } from "@/registry/ouro/lib/ouro/dev";

/** A dev message as `[problem, fix]`, or a falsy value when that check passes. */
export type DevWarning = readonly [problem: string, fix: string] | false | undefined;

const overlapCorners = ["tl", "tr", "br", "bl"] as const;
const overlapTargets = "*";
const overlapSizes = new Map<Element, { width: number; height: number }>();
let overlapObserver: ResizeObserver | undefined;
let overlapMutations: MutationObserver | undefined;
let overlapProbe: { box: HTMLDivElement; child: HTMLDivElement } | undefined;

function radiusAxes(value: string, width: number, height: number, font: string): [number, number] {
  const px = /^(-?(?:\d+|\d*\.\d+))px$/.exec(value);
  if (px) return [Number(px[1]), Number(px[1])];
  const percent = /^(-?(?:\d+|\d*\.\d+))%$/.exec(value);
  if (percent) {
    const ratio = Number(percent[1]) / 100;
    return [ratio * width, ratio * height];
  }
  overlapProbe ??= (() => {
    const box = document.createElement("div");
    const child = document.createElement("div");
    box.style.cssText = "position:fixed;left:-10000px;top:-10000px;visibility:hidden;contain:strict;padding:0;border:0";
    child.style.cssText = "position:absolute;min-width:0;max-width:none;min-height:0;max-height:none;padding:0;border:0;box-sizing:content-box";
    box.append(child);
    document.documentElement.append(box);
    return { box, child };
  })();
  overlapProbe.box.style.width = `${width}px`;
  overlapProbe.box.style.height = `${height}px`;
  overlapProbe.child.style.font = font;
  overlapProbe.child.style.width = value;
  overlapProbe.child.style.height = value;
  const resolved = getComputedStyle(overlapProbe.child);
  return [Number.parseFloat(resolved.width) || 0, Number.parseFloat(resolved.height) || 0];
}

function applyOverlap(element: Element, size: { width: number; height: number }): void {
  if (!(element instanceof HTMLElement)) return;
  const style = getComputedStyle(element);
  if (!style.getPropertyValue("--sq-clip")) return;
  const radii = overlapCorners.map((corner) => radiusAxes(style.getPropertyValue(`--sq-${corner}`).trim(), size.width, size.height, style.font));
  const sums = [
    radii[0]![0] + radii[1]![0],
    radii[3]![0] + radii[2]![0],
    radii[0]![1] + radii[3]![1],
    radii[1]![1] + radii[2]![1],
  ];
  const factor = Math.min(1, ...sums.map((sum, index) => (sum > 0 ? (index < 2 ? size.width : size.height) / sum : 1)));
  const value = String(Number(factor.toFixed(8)));
  if (element.style.getPropertyValue("--sq-overlap") !== value) {
    element.style.setProperty("--sq-overlap", value);
  }
}

function refreshOverlapTree(node: Node): void {
  if (!(node instanceof Element)) return;
  const refresh = (element: Element) => {
    if (getComputedStyle(element).getPropertyValue("--sq-clip")) {
      overlapObserver!.observe(element, { box: "border-box" });
      const size = overlapSizes.get(element);
      if (size) applyOverlap(element, size);
    } else if (overlapSizes.has(element)) {
      overlapObserver!.unobserve(element);
      overlapSizes.delete(element);
    }
  };
  if (node.matches(overlapTargets)) refresh(node);
  for (const element of node.querySelectorAll(overlapTargets)) refresh(element);
}

function unobserveOverlapTree(node: Node): void {
  if (!(node instanceof Element)) return;
  if (overlapSizes.has(node)) {
    overlapObserver!.unobserve(node);
    overlapSizes.delete(node);
  }
  for (const element of node.querySelectorAll(overlapTargets)) {
    overlapObserver!.unobserve(element);
    overlapSizes.delete(element);
  }
}

function observeSquircleOverlap(): void {
  if (overlapObserver || typeof ResizeObserver === "undefined" || typeof document === "undefined") return;
  const forced = document.documentElement.hasAttribute("data-ouro-feel-fallback");
  const fallbackSupported = typeof CSS === "undefined" || (!CSS.supports("corner-shape", "squircle") && CSS.supports("clip-path", "shape(from 0 0, close)"));
  if (!forced && !fallbackSupported) return;
  overlapObserver = new ResizeObserver((entries) => {
    for (const entry of entries) {
      const box = Array.isArray(entry.borderBoxSize) ? entry.borderBoxSize[0] : entry.borderBoxSize;
      if (!box) continue;
      const writingMode = getComputedStyle(entry.target).writingMode;
      const vertical = writingMode.startsWith("vertical") || writingMode.startsWith("sideways");
      const size = vertical ? { width: box.blockSize, height: box.inlineSize } : { width: box.inlineSize, height: box.blockSize };
      overlapSizes.set(entry.target, size);
      applyOverlap(entry.target, size);
    }
  });
  refreshOverlapTree(document.body);
  overlapMutations = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === "childList") {
        record.addedNodes.forEach(refreshOverlapTree);
        record.removedNodes.forEach(unobserveOverlapTree);
        if (record.target instanceof HTMLStyleElement) refreshOverlapTree(document.body);
      } else if (record.target instanceof Element) {
        refreshOverlapTree(record.target);
      }
    }
  });
  overlapMutations.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", "style", "data-ouro"] });
}

/**
 * Development-only prop checks for a component. `collect` returns the messages
 * for the current props; each one is logged once per component instance, after
 * render, so server rendering never warns.
 *
 * Pass `collect` only in development so its strings are stripped from
 * production builds:
 *
 * @example
 * useDevWarnings(
 *   "Button",
 *   process.env.NODE_ENV !== "production"
 *     ? () => [isLoading !== undefined && ["isLoading is not a prop", "<Button loading>"]]
 *     : undefined,
 * );
 * @claim "`collect` returns the messages for the" registry/ouro/lib/ouro/use-dev-messages.test.tsx verify:testExists(registry/ouro/lib/ouro/use-dev-messages.test.tsx::useDevWarnings > logs each message a component collects once per instance, after render)
 */
export function useDevWarnings(component: string, collect: (() => DevWarning[]) | undefined): void {
  const key = useRef({});
  useLayoutEffect(() => observeSquircleOverlap(), []);
  useEffect(() => {
    /* istanbul ignore else @preserve -- the else path exists only in production bundles; scripts/dev-strip.test.mjs covers it */
    if (process.env.NODE_ENV !== "production") {
      // Every component passes through here, so this is where the page's theme is checked, once.
      checkTheme();
      /* istanbul ignore if @preserve -- components pass `collect` in every development render */
      if (!collect) return;
      for (const warning of collect()) {
        if (warning) devWarn(component, warning[0], warning[1], key.current);
      }
    }
  });
}
