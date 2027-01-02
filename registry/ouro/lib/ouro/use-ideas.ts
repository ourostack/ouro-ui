"use client";

import { useSyncExternalStore } from "react";
import type { Ideas, IdeasSnapshot } from "@/registry/ouro/lib/ouro/ideas";

/**
 * Follows an idea board made with `createIdeas`, so a component draws again when it changes. Read what the screens show
 * from `ideas` itself, or from the snapshot this gives. In an app with React Compiler, a component that calls a function
 * of `ideas` as it draws starts with `"use no memo"`.
 *
 * `IdeasRow`, `IdeasBoard` and `IdeasSpot` call it themselves. Use it for a row or a badge of your own.
 *
 * @example
 * useIdeas(ideas);
 * return ideas.hasUnseen ? <UnreadDot label="New" /> : null;
 */
export function useIdeas(ideas: Ideas): IdeasSnapshot;
export function useIdeas(ideas: Ideas | undefined): IdeasSnapshot | undefined;
export function useIdeas(ideas: Ideas | undefined): IdeasSnapshot | undefined {
  return useSyncExternalStore<IdeasSnapshot | undefined>(ideas?.subscribe ?? never, ideas?.getSnapshot ?? nothing, ideas?.getServerSnapshot ?? nothing);
}

const nothing = () => undefined;
// Stryker disable next-line ArrowFunction: React takes nothing to call for an answer that never changes.
const never = () => nothing;
