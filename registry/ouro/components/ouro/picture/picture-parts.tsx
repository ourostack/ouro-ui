"use client";

import type { JSX } from "react";
import { cn } from "@/registry/ouro/lib/ouro/cn";

/**
 * A picture scaled to fit its square, on its paper. Its caller says how big the square is, and names it.
 *
 * @internal
 */
export function PictureDrawing({ src, paper, className }: { src: string; paper?: string | undefined; className: string }): JSX.Element {
  return (
    <span
      data-slot="picture-drawing"
      aria-hidden="true"
      className={cn("block rounded-[20%] forced-color-adjust-none", className)}
      style={{ backgroundColor: paper }}
    >
      <img data-slot="picture-image" src={src} alt="" decoding="sync" draggable={false} className="block size-full max-w-none object-contain" />
    </span>
  );
}
