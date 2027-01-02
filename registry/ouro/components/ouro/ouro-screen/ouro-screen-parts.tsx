"use client";

import { useEffect, useState, type JSX, type ReactNode } from "react";
import { DrawingPad, type DrawingPadDrawing } from "@/registry/ouro/components/ouro/drawing-pad/drawing-pad";
import { SheetFrame, type SheetSnapPoint } from "@/registry/ouro/components/ouro/sheet/sheet";
import type { ComposedNode } from "@/registry/ouro/lib/ouro/a2ui-core";

/** The stops for a height. Without stops, as for `content`, a sheet fits what it holds. */
const stops: Record<string, SheetSnapPoint[] | undefined> = { partial: [0.7, 1], full: [1] };

/** Props for {@link ScreenSheet}. @internal */
export interface ScreenSheetProps {
  node: ComposedNode;
  /** The name a screen reader speaks in place of the title. */
  label: string | undefined;
  /** Whether the tree still holds it. One that it leaves out is drawn until it has slid away. */
  there: boolean;
  /** Tells the app that the person closed it. Settles once the app has answered or core has refused. */
  onClose: () => Promise<void>;
  /** The tree leaves it out and it is off the screen. */
  onGone: () => void;
  footer: ReactNode;
  children: ReactNode;
}

/** @internal `OuroScreen`'s `Screen.Sheet`. */
export function ScreenSheet({ node: { props: p }, label, there, onClose, onGone, footer, children }: ScreenSheetProps): JSX.Element {
  /** The person closed it and the app has yet to answer: it stays closed, whatever the tree says. */
  const [away, setAway] = useState(false);
  /** It is off the screen, its slide included. */
  const [down, setDown] = useState(false);
  const height = String(p.height ?? "content");
  const [opened, setOpened] = useState(height);
  const open = there && !away;
  // A new height counts from the next time it opens.
  if (down && opened !== height) setOpened(height);
  if (down && open) setDown(false);
  useEffect(() => {
    if (down && !there) onGone();
  });
  const title = p.title as string;
  return (
    <SheetFrame
      // Its stops are fixed once it is mounted, and this only changes while it is down.
      key={opened}
      title={label === undefined ? title : <><span aria-hidden="true">{title}</span><span data-slot="ouro-screen-sheet-label" className="sr-only">{label}</span></>}
      hideTitle={p.hideTitle === true}
      description={p.description as string | undefined}
      closeLabel={(p.closeLabel as string | undefined) ?? "Close"}
      side="bottom"
      snapPoints={stops[opened]}
      open={open}
      onOpenChange={(next) => {
        if (next || !open) return;
        setAway(true);
        void onClose().then(() => setAway(false));
      }}
      onOpenChangeComplete={(next) => setDown(!next)}
      footer={footer}
    >
      {children}
    </SheetFrame>
  );
}

/** What is on an app's drawing pads, by their ids. @internal */
export type KeptDrawings = Map<string, DrawingPadDrawing>;

/** Props for {@link ScreenPad}. @internal */
export interface ScreenPadProps {
  node: ComposedNode;
  label: string | undefined;
  /** It has its full-height sheet to itself. */
  fill: boolean;
  drawings: KeptDrawings;
  onDone: (picture: string) => Promise<void>;
}

/** @internal `OuroScreen`'s `Screen.DrawingPad`. */
export function ScreenPad({ node: { id, props: p }, label, fill, drawings, onDone }: ScreenPadProps): JSX.Element {
  return (
    <DrawingPad
      label={label ?? (p.label as string)}
      paper={p.paper as string | undefined}
      undoLabel={p.undoLabel as string | undefined}
      doneLabel={p.doneLabel as string | undefined}
      busy={p.busy === true}
      fill={fill}
      defaultDrawing={drawings.get(id)}
      onDrawingChange={(drawing) => drawings.set(id, drawing)}
      onDone={onDone}
    />
  );
}
