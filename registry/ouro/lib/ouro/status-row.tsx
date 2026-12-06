"use client";

import type { ComponentType, ReactNode, SVGProps } from "react";
import { cn } from "@/registry/ouro/lib/ouro/cn";

/**
 * The row every status surface shares: an icon, a title, an optional quiet detail and trailing actions, on one
 * line where they fit and stacked (the detail under the title, the actions under the text) where they don't.
 * @internal
 */
export function StatusRow({
  icon: Icon,
  dot,
  title,
  description,
  action,
  dismiss,
  accent,
  slot = "alert",
}: {
  icon?: ComponentType<SVGProps<SVGSVGElement>> | null | undefined;
  /** A small tone dot in place of the icon, for a quiet status band. */
  dot?: boolean | undefined;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  dismiss?: ReactNode;
  accent?: string | undefined;
  slot?: string;
}) {
  const band = description !== undefined && action !== undefined;
  return (
    <>
      {dot && <span aria-hidden="true" data-slot={`${slot}-dot`} className={cn("mt-[9px] size-1.5 shrink-0 rounded-full bg-current sm:pointer-fine:mt-[7px]", band && "sm:mt-0", accent)} />}
      {!dot && Icon && <Icon aria-hidden="true" data-slot={`${slot}-icon`} data-ouro-alert-icon="" className={cn("mt-0.5 size-ouro-5 shrink-0", band && "sm:mt-0", accent)} />}
      {/* A long word (an address in an error) wraps anywhere, so it stays inside the surface, however narrow. */}
      {/* With no description, the title and the action share a line where they fit: the title keeps its whole line
          before the action wraps under it. The action overhangs its line as the dismiss button does, so the line stays the
          title's, level with the icon and the dismiss button; the body's foot and the row gap give the overhang back, so a
          wrapped action sits 12px under the title and 16px over the surface's edge. The action shrinks to the row,
          so a row of buttons in it wraps or scrolls inside the surface. */}
      <div data-slot={`${slot}-body`} className={cn("flex min-w-0 flex-1 [overflow-wrap:anywhere]", action === undefined ? "flex-col gap-1" : description === undefined ? "flex-row flex-wrap items-center gap-x-3 gap-y-[18px] pb-1.5" : "flex-row flex-wrap items-center gap-x-4 gap-y-3")}>
        {band ? (
          <div data-slot={`${slot}-text`} className="flex min-w-0 flex-[1_1_14rem] flex-wrap items-baseline gap-x-1.5 gap-y-1">
            <div data-slot={`${slot}-title`} data-ouro-alert-title="" data-ouro-text="" className={cn("max-w-full text-base/6 font-medium sm:pointer-fine:text-sm/5", accent)}>
              {title}
            </div>
            <div data-slot={`${slot}-description`} data-ouro-alert-description="" data-ouro-text="" className="min-w-0 text-base/6 text-[color-mix(in_oklab,var(--muted-foreground)_80%,var(--foreground))] sm:pointer-fine:text-sm/5">
              {description}
            </div>
          </div>
        ) : (
          <>
            <div data-slot={`${slot}-title`} data-ouro-alert-title="" data-ouro-text="" className={cn("max-w-full shrink-0 text-base/6 font-medium sm:pointer-fine:text-sm/5", accent)}>
              {title}
            </div>
            {description !== undefined && (
              <div data-slot={`${slot}-description`} data-ouro-alert-description="" data-ouro-text="" className="text-base/6 sm:pointer-fine:text-sm/5">
                {description}
              </div>
            )}
          </>
        )}
        {action !== undefined && (
          <div data-slot={`${slot}-action`} data-ouro-alert-action="" className={cn("flex flex-wrap gap-2", description === undefined ? "-my-1.5 min-w-0" : "max-w-full shrink-0")}>
            {action}
          </div>
        )}
      </div>
      {dismiss}
    </>
  );
}
