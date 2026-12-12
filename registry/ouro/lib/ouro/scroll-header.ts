"use client";

import { createContext, useContext } from "react";

/**
 * Whether content has scrolled under the header a `ScrollArea` holds. `undefined` when the header sits in a plain page, where it follows its own props.
 *
 * @internal
 */
export const ScrollHeaderContext = createContext<boolean | undefined>(undefined);

/** Reads {@link ScrollHeaderContext}. @internal */
// Stryker disable next-line BlockStatement: read through PaneHeader in test/scroll-area-header.test.tsx, outside the mutation run's tests.
export function useScrolledUnder(): boolean | undefined {
  return useContext(ScrollHeaderContext);
}
