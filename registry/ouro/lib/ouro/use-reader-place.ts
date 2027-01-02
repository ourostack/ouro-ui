"use client";

import { useLayoutEffect, useRef, type RefObject } from "react";
import { readerLine, readerLineRect, readerRow, restoreReaderRow } from "@/registry/ouro/lib/ouro/reader-place";

export type { ReaderPlaceOptions };

/**
 * The page and step identities, current layout, and the app's scrolling views.
 * Keep the hook mounted across layout changes; unmount it when leaving the page.
 * Mark each row with a stable `data-reader-row` value. `text` contains continuous
 * flowing text, including inline markup, not columns or independently positioned blocks.
 */
type ReaderPlaceOptions = {
  page: string;
  step: string;
  layout: "single" | "split";
  singleViewport: RefObject<HTMLElement | null>;
  textViewport: RefObject<HTMLElement | null>;
  rowsViewport: RefObject<HTMLElement | null>;
  text: RefObject<HTMLElement | null>;
  rows: RefObject<HTMLElement | null>;
};

type Place = {
  page: string;
  step: string;
  character: number;
  row?: { id: string; inset: number };
  last?: "rows";
};
type Session = { viewport: HTMLElement; start: number; end: number; line?: number | undefined; row?: Place["row"]; fitted?: boolean };

/**
 * Keeps a reader's line and row when one page becomes independently scrolling panes.
 * Use this with an app's own layout; use MessageList instead for a conversation.
 *
 * @example
 * useReaderPlace({ page: "recipe", step: step.id, layout, singleViewport, textViewport, rowsViewport, text, rows });
 * // <div ref={rows}><div data-reader-row="ingredient-1">...</div></div>
 *
 * @claim "Keeps a reader's line and row" registry/ouro/lib/ouro/use-reader-place.test.tsx verify:testExists(registry/ouro/lib/ouro/use-reader-place.test.tsx::reader place shared views > $id)
 */
export function useReaderPlace(options: ReaderPlaceOptions): void {
  const { page, step, layout, singleViewport, textViewport, rowsViewport, text, rows } = options;
  const saved = useRef<Place | undefined>(undefined);
  const session = useRef<Session | undefined>(undefined);

  useLayoutEffect(() => {
    if (!saved.current || saved.current.page !== page || saved.current.step !== step) {
      saved.current = { page, step, character: 0 };
      session.current = undefined;
    }
    const place = saved.current;
    if (session.current && session.current.end !== session.current.start) {
      if (session.current.line !== undefined) {
        place.character = session.current.line;
        delete place.last;
      }
      if (session.current.row) {
        place.row = session.current.row;
        place.last = "rows";
      }
    }
    session.current = undefined;
    const single = singleViewport.current;
    const textView = textViewport.current;
    const rowsView = rowsViewport.current;
    const content = text.current;
    const rowContent = rows.current;
    if (!content || !rowContent) return;
    const views = layout === "single" ? [single] : [textView, rowsView];
    const viewports = views.filter((view): view is HTMLElement => view !== null);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let frame = 0;
    const held = new Set<string>();

    const restoreText = (view: HTMLElement) => {
      const rect = readerLineRect(content, place.character);
      if (rect) view.scrollTo({ top: view.scrollTop + rect.top - view.getBoundingClientRect().top - view.clientTop, behavior: "instant" });
    };
    const restoreRows = (view: HTMLElement) => {
      if (place.row) restoreReaderRow(rowContent, view, place.row);
      else view.scrollTo({ top: 0, behavior: "instant" });
    };
    const restore = () => {
      if (layout === "single" && single) {
        if (session.current?.viewport === single) return;
        if (place.last === "rows") restoreRows(single);
        else restoreText(single);
      } else {
        if (textView && session.current?.viewport !== textView) restoreText(textView);
        if (rowsView && session.current?.viewport !== rowsView) restoreRows(rowsView);
      }
    };
    restore();

    const finish = (event?: Event) => {
      if (event && session.current?.viewport !== event.currentTarget) return;
      clearTimeout(timer);
      if (held.size) return;
      const active = session.current;
      session.current = undefined;
      if (!active) return;
      const view = active.viewport;
      const fitted = active.fitted || view.scrollHeight <= view.clientHeight;
      if ((fitted ? active.end : view.scrollTop) === active.start) return;
      const line = fitted ? active.line : view === rowsView && layout === "split" ? undefined : readerLine(content, view);
      const row = fitted ? active.row : view === textView && layout === "split" ? undefined : readerRow(rowContent, view);
      if (line !== undefined) {
        place.character = line;
        delete place.last;
      }
      if (row) {
        place.row = row;
        place.last = "rows";
      }
    };
    const arm = (event: Event) => {
      if (event instanceof KeyboardEvent && !["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(event.key)) return;
      const view = event.currentTarget as HTMLElement;
      if (session.current?.viewport !== view) {
        finish();
        session.current = { viewport: view, start: view.scrollTop, end: view.scrollTop };
      }
      if (event.type === "pointerdown") held.add("pointer");
      if (event.type === "touchstart") held.add("touch");
      clearTimeout(timer);
      timer = setTimeout(finish, 160);
    };
    const release = (event: Event) => {
      held.delete(event.type.startsWith("pointer") ? "pointer" : "touch");
      clearTimeout(timer);
      timer = setTimeout(finish, 160);
    };
    const cancel = () => {
      held.clear();
      finish();
    };
    const scroll = (event: Event) => {
      const active = session.current;
      if (!active || active.viewport !== event.currentTarget) return;
      if (active.viewport.scrollHeight <= active.viewport.clientHeight) {
        active.fitted = true;
        return;
      }
      active.end = active.viewport.scrollTop;
      active.line = layout === "split" && active.viewport === rowsView ? undefined : readerLine(content, active.viewport);
      active.row = layout === "split" && active.viewport === textView ? undefined : readerRow(rowContent, active.viewport);
      clearTimeout(timer);
      // scrollend is immediate where supported; the quiet interval covers older web views.
      timer = setTimeout(finish, 160);
    };
    for (const view of viewports) {
      // Stryker disable next-line ObjectLiteral,BooleanLiteral: These handlers never cancel the native event, so passive changes no behavior.
      for (const event of ["wheel", "touchstart", "touchmove", "pointerdown", "keydown"]) view.addEventListener(event, arm, { passive: true });
      view.addEventListener("scroll", scroll);
      view.addEventListener("scrollend", finish);
    }
    const document = content.ownerDocument;
    // Stryker disable next-line ObjectLiteral,BooleanLiteral: Release handlers never cancel the native event, so passive changes no behavior.
    for (const event of ["pointerup", "pointercancel", "touchend", "touchcancel"]) document.addEventListener(event, release, { passive: true });
    window.addEventListener("blur", cancel);
    const resize = new ResizeObserver(restore);
    for (const view of new Set([content, rowContent, ...viewports])) resize.observe(view);
    const mutation = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(restore);
    });
    mutation.observe(rowContent, { childList: true, subtree: true });
    mutation.observe(content, { childList: true, subtree: true, characterData: true });
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      resize.disconnect();
      mutation.disconnect();
      for (const event of ["pointerup", "pointercancel", "touchend", "touchcancel"]) document.removeEventListener(event, release);
      window.removeEventListener("blur", cancel);
      for (const view of viewports) {
        for (const event of ["wheel", "touchstart", "touchmove", "pointerdown", "keydown"]) view.removeEventListener(event, arm);
        view.removeEventListener("scroll", scroll);
        view.removeEventListener("scrollend", finish);
      }
    };
  }, [page, step, layout, singleViewport, textViewport, rowsViewport, text, rows]);
}
