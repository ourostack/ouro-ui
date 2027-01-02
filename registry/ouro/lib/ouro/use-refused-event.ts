"use client";

import { createContext, useContext, useEffect, useLayoutEffect, useRef } from "react";

/** An event that was refused. @internal */
export type Refused = { id: string; event: string };
/** @internal */
export type Listeners = Set<(refused: Refused) => void>;
/** What listens, in the `OuroApp` a part is in. @internal */
export const RefusedEvents = createContext<Listeners | null>(null);

/**
 * Tells a part of `OuroApp` that an event it sent was refused, so the app never acted on it: the screen had changed, or
 * the app stopped. A part that empties its field as it sends puts the words back here.
 *
 * Use a job's own failure in the shared code instead for work that began and failed.
 *
 * @claim "an event it sent was refused" registry/ouro/components/ouro/ouro-app/ouro-app.test.tsx verify:testExists(registry/ouro/components/ouro/ouro-app/ouro-app.test.tsx::OuroApp keeps focus where a person is > tells a part that what it sent was refused)
 * @group App setup
 * @example
 * useRefusedEvent(node.id, () => setText(sent.current));
 */
export function useRefusedEvent(id: string, onRefused: (event: string) => void): void {
  const listeners = useContext(RefusedEvents);
  const latest = useRef(onRefused);
  useLayoutEffect(() => { latest.current = onRefused; });
  useEffect(() => {
    const hear = (refused: Refused) => { if (refused.id === id) latest.current(refused.event); };
    listeners?.add(hear);
    return () => { listeners?.delete(hear); };
  }, [id, listeners]);
}
