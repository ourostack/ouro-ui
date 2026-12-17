import { useEffect, useRef, useState, type JSX, type ReactNode } from "react";
import { Collapsible } from "@/registry/ouro/components/ouro/collapsible/collapsible";

/**
 * A page's claim sources, closed until asked for: they are evidence for whoever checks a claim, and on a long guide they
 * ran to hundreds of links after its last section. A footnote mark still leads to its source: following one, or opening
 * the page at a `#source-…` address, opens the list and brings that source into view once the list has grown to it.
 */
export function ClaimSources({ count, children }: { count: number; children: ReactNode }): JSX.Element {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const sourceAt = (id: string) => {
      const target = document.getElementById(id);
      return target && root.current?.contains(target) ? target : null;
    };
    // Opens the list, and once it has grown to the source, jumps there as the browser would: a jump makes the source the
    // page's :target, which lands it below the sticky header (styles.css).
    const reveal = async (target: HTMLElement) => {
      setOpen(true);
      // Two frames: the list's open state is drawn, and its growth has started.
      for (let frame = 0; frame < 2; frame++) await new Promise((resolve) => requestAnimationFrame(resolve));
      const panel = root.current?.querySelector("[data-ouro-collapsible-panel]");
      await Promise.all((panel?.getAnimations() ?? []).map((animation) => animation.finished.catch(() => undefined)));
      if (!target.isConnected) return;
      if (location.hash === `#${target.id}`) target.scrollIntoView({ block: "start" });
      else location.hash = target.id;
    };
    const fromHash = () => {
      const target = location.hash.startsWith("#source-") ? sourceAt(decodeURIComponent(location.hash.slice(1))) : null;
      if (target) void reveal(target);
    };
    const follow = (event: MouseEvent) => {
      const mark = event.target instanceof Element ? event.target.closest('a[href^="#source-"]') : null;
      if (!mark || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const target = sourceAt(mark.getAttribute("href")!.slice(1));
      if (!target) return;
      // Left to the browser, the page would jump while the list is still closed, to where the source isn't shown.
      event.preventDefault();
      void reveal(target);
    };
    fromHash();
    document.addEventListener("click", follow);
    window.addEventListener("hashchange", fromHash);
    return () => {
      document.removeEventListener("click", follow);
      window.removeEventListener("hashchange", fromHash);
    };
  }, []);
  return (
    <div ref={root}>
      <Collapsible title={`${count} ${count === 1 ? "source" : "sources"}`} open={open} onOpenChange={setOpen}>
        {children}
      </Collapsible>
    </div>
  );
}
