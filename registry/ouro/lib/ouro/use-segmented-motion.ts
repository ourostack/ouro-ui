"use client";

import { useLayoutEffect, useRef } from "react";
import { spring, type SpringHandle } from "@/registry/ouro/lib/ouro/spring";
import { useReducedMotion } from "@/registry/ouro/lib/ouro/use-reduced-motion";

/** Carries a segmented control's columns and thumb on the same spring. @internal */
export function useSegmentedMotion(selected: string | undefined) {
  const root = useRef<HTMLDivElement>(null);
  const reduced = useReducedMotion();
  const previous = useRef<{ selected: string | undefined; widths: number[]; start: number; width: number }>(undefined);
  const animation = useRef<SpringHandle>(undefined);
  const room = useRef<number>(undefined);

  useLayoutEffect(() => {
    const group = root.current!.querySelector<HTMLElement>('[role="radiogroup"]')!;
    const thumb = group.querySelector<HTMLElement>("[data-ouro-segment-thumb]")!;
    const segments = [...group.querySelectorAll<HTMLElement>("[data-ouro-segment]")];
    const clear = () => {
      group.style.gridTemplateColumns = "";
      thumb.style.insetInlineStart = "";
      thumb.style.insetInlineEnd = "";
      thumb.style.width = "";
    };
    const read = () => {
      const box = group.getBoundingClientRect();
      const ink = thumb.getBoundingClientRect();
      const rtl = getComputedStyle(group).direction === "rtl";
      return {
        selected,
        widths: segments.map((segment) => segment.getBoundingClientRect().width),
        start: (rtl ? box.right - ink.right : ink.left - box.left) - group.clientLeft,
        width: ink.width,
      };
    };
    const stop = () => {
      animation.current?.stop();
      clear();
      previous.current = read();
    };
    // The observer takes the initial snapshot after layout, never during the mounting commit.
    if (previous.current) {
      const from = animation.current?.running ? { ...read(), selected: previous.current.selected } : previous.current;
      animation.current?.stop();
      clear();
      const to = read();
      previous.current = to;
      if (!reduced && !group.hasAttribute("data-ouro-keyboard") &&
        from.selected !== selected && from.widths.length === to.widths.length && segments.some((segment) => segment.getAttribute("aria-checked") === "true")) {
        const distance = Math.max(1, Math.abs(to.start - from.start), ...to.widths.map((width, i) => Math.abs(width - from.widths[i]!)));
        const draw = (value: number) => {
          const progress = value / distance;
          const mix = (a: number, b: number) => a + (b - a) * progress;
          group.style.gridTemplateColumns = to.widths.map((width, i) => `${mix(from.widths[i]!, width)}px`).join(" ");
          thumb.style.insetInlineStart = `${mix(from.start, to.start)}px`;
          thumb.style.insetInlineEnd = "auto";
          thumb.style.width = `${mix(from.width, to.width)}px`;
        };
        draw(0);
        const duration = getComputedStyle(group).getPropertyValue("--ouro-duration-base").trim();
        animation.current = spring({
          from: 0,
          to: distance,
          response: parseFloat(duration) * (duration.endsWith("ms") ? 0.001 : 1) || 0.2,
          element: group,
          reduced,
          onUpdate: draw,
          onRest: () => {
            clear();
            previous.current = read();
          },
        });
      }
    }
    const capture = () => { previous.current = read(); };
    // A keyboard action also stops an in-flight pointer selection when its value stays the same.
    group.addEventListener("keydown", stop, true);
    group.addEventListener("click", capture, true);
    const observer = new ResizeObserver((entries) => {
      const width = entries.find((entry) => entry.target === root.current)?.contentRect.width;
      if (width !== undefined) {
        if (room.current !== undefined && room.current !== width) stop();
        room.current = width;
      }
      if (!animation.current?.running) previous.current = read();
    });
    observer.observe(group);
    observer.observe(root.current!);
    return () => {
      group.removeEventListener("keydown", stop, true);
      group.removeEventListener("click", capture, true);
      observer.disconnect();
    };
  });

  useLayoutEffect(() => () => { animation.current?.stop(); }, []);
  return root;
}
