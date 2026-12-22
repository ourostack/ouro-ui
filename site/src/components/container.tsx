import type { JSX, ReactNode } from "react";
import { cn } from "@/registry/ouro/lib/ouro/cn";

/** The site's page column: 1200px of content, 32px sides from 640px up and 16px below, or a phone's notch when that is more. */
export function Container({ children, className }: { children: ReactNode; className?: string }): JSX.Element {
  return <div className={cn("mx-auto w-full max-w-[79rem] ps-[max(1rem,env(safe-area-inset-left,0px))] pe-[max(1rem,env(safe-area-inset-right,0px))] sm:ps-[max(2rem,env(safe-area-inset-left,0px))] sm:pe-[max(2rem,env(safe-area-inset-right,0px))]", className)}>{children}</div>;
}
