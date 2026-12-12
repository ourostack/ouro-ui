"use client";

import { createContext, useContext } from "react";

/**
 * Whether content has scrolled under the header a `ScrollArea` holds. `undefined` outside one, so a header with no
 * scroller around it keeps what its own props say.
 *
 * @internal
 */
export const ScrollHeaderContext = createContext<boolean | undefined>(undefined);

/** Reads {@link ScrollHeaderContext}. @internal */
export function useScrolledUnder(): boolean | undefined {
  return useContext(ScrollHeaderContext);
}
