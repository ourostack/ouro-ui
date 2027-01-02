"use client";

import { Dialog } from "@base-ui/react/dialog";
import { useCallback, useLayoutEffect, useRef, useState, type JSX, type MouseEvent, type ReactNode } from "react";
import { TouchTarget } from "@/registry/ouro/lib/ouro/touch-target";
import { place } from "@/registry/ouro/lib/ouro/turn";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";
import { Reaction } from "@/registry/ouro/components/ouro/reaction-ring/reaction";

/** A reaction shown in a {@link ReactionRing}. */
export interface ReactionItem {
  /** Stable identifier returned with a press. */
  id: string;
  /** Spoken name of the emoji. */
  label: string;
  /** The emoji to draw. */
  emoji: string;
  /** The path of a picture in the app's files, drawn in place of the emoji once it can be shown. */
  picture?: string | undefined;
  /** A `#rrggbb` color behind the picture, the same in light and dark. */
  paper?: string | undefined;
  /** Whether this is the person's own reaction. */
  mine?: boolean | undefined;
  /** Whether this reaction is unavailable. */
  disabled?: boolean | undefined;
}

/** Props for {@link ReactionRing}. */
export interface ReactionRingProps {
  /** Names both the trigger and the open dialog. */
  label: string;
  /** Names the close button. @default "Close" */
  closeLabel?: string | undefined;
  /** Opens the ring on its first render only. */
  open?: boolean | undefined;
  /** Disables the trigger and closes an open ring. */
  disabled?: boolean | undefined;
  /** Decorative content at the centre of the disc. */
  centre?: ReactNode;
  /** Reactions in clockwise order, starting at the top. */
  reactions: readonly ReactionItem[];
  /** Called once with the reaction's id and original click event. */
  onPress?: ((id: string, event: MouseEvent<HTMLButtonElement>) => void) | undefined;
}

type Placement = { panel: boolean; left: number; top: number; triggerLeft: number; triggerTop: number; fontSize: number };

function nextControl(trigger: HTMLButtonElement): HTMLElement | undefined {
  const controls = [...document.querySelectorAll<HTMLElement>("button, a[href], input, select, textarea, [tabindex]")].filter(
    (element) => !element.closest('[data-ouro="reaction-ring-portal"]') && element.tabIndex >= 0 &&
      (!element.hasAttribute("disabled") || element === trigger) && element.getClientRects().length > 0,
  );
  const index = controls.indexOf(trigger);
  return controls[index + 1] ?? controls[index - 1];
}

/** The person's own reaction, else the first they can press, else the close button, drawn on the disc and the panel alike. */
function firstControl(popup: HTMLElement): HTMLButtonElement {
  return (popup.querySelector<HTMLButtonElement>('[data-reaction-mine] button:not(:disabled)') ??
    popup.querySelector<HTMLButtonElement>("[data-reaction-id] button:not(:disabled)") ??
    popup.querySelector<HTMLButtonElement>("[data-ring-close]"))!;
}

/**
 * A button that opens reactions around decorative content, or in a scrolling panel when space is short.
 *
 * Use `Reaction` instead when offering a single reaction.
 *
 * @group Actions
 * @example
 * <ReactionRing label="React" reactions={[{ id: "fire", label: "Fire", emoji: "🔥" }]} onPress={(id) => console.log(id)} />
 */
export function ReactionRing({ label, closeLabel = "Close", open = false, disabled = false, centre, reactions, onPress }: ReactionRingProps): JSX.Element {
  // Stryker disable next-line StringLiteral: the name goes before this component's own messages, and it has none.
  useDevWarnings("ReactionRing", undefined);
  const [shown, setShown] = useState(() => open && !disabled);
  // Stryker disable next-line BooleanLiteral,ObjectLiteral: an open ring is measured before it is painted.
  const [placement, setPlacement] = useState<Placement>({ panel: true, left: 0, top: 0, triggerLeft: 0, triggerTop: 0, fontSize: 16 });
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const lastFocused = useRef<string | null>(null);
  const active = shown && !disabled;
  if (disabled && shown) setShown(false);

  // Made anew for new reactions, so the ring measures again: the screen that drew them may have moved the button.
  const measure = useCallback(() => {
    const button = trigger.current!;
    const rect = button.getBoundingClientRect();
    const size = Math.max(16, parseFloat(getComputedStyle(button).fontSize));
    const disc = 14 * size;
    const gap = size / 2;
    const width = document.documentElement.clientWidth;
    const height = document.documentElement.clientHeight;
    const start = rect.left;
    const end = width - rect.right;
    const above = rect.top;
    const below = height - rect.bottom;
    const rtl = getComputedStyle(button).direction === "rtl";
    let left = 0;
    let top = 0;
    let panel = reactions.length > 10;
    if (!panel && height >= disc && Math.max(start, end) >= disc + gap) {
      const right = rtl ? end > start : end >= start;
      left = right ? rect.right + gap : rect.left - gap - disc;
      top = Math.max(0, Math.min(height - disc, rect.top + rect.height / 2 - disc / 2));
    } else if (!panel && width >= disc && Math.max(above, below) >= disc + gap) {
      top = below >= above ? rect.bottom + gap : rect.top - gap - disc;
      left = Math.max(0, Math.min(width - disc, rect.left + rect.width / 2 - disc / 2));
    } else {
      panel = true;
    }
    const next: Placement = { panel, left, top, triggerLeft: rect.left, triggerTop: rect.top, fontSize: size };
    setPlacement((now) => (Object.keys(next) as (keyof Placement)[]).every((key) => now[key] === next[key]) ? now : next);
  }, [reactions]);

  useLayoutEffect(() => {
    if (!active) return;
    // Each frame, because no event says that content loading above the button has moved it.
    let frame: number;
    const follow = () => {
      measure();
      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => cancelAnimationFrame(frame);
  }, [active, measure]);

  useLayoutEffect(() => {
    if (!active) {
      lastFocused.current = null;
      return;
    }
    if (lastFocused.current === null) return;
    const focused = reactions.find((reaction) => reaction.id === lastFocused.current);
    if (!focused || focused.disabled) firstControl(popup.current!).focus();
  }, [active, reactions]);

  return (
    <Dialog.Root open={active} onOpenChange={(next) => setShown(next)}>
      <Dialog.Trigger
        ref={trigger}
        type="button"
        data-ouro="reaction-ring"
        data-slot="reaction-ring-trigger"
        data-ouro-control="reaction-ring"
        data-ouro-part="trigger"
        aria-label={label}
        disabled={disabled}
        className="press relative box-border inline-flex size-[44px] items-center justify-center rounded-full border border-solid border-border bg-popover p-0 text-popover-foreground outline-ring outline-offset-2 focus-visible:outline-2 disabled:opacity-50 motion-safe:active:scale-(--ouro-press-scale)"
      >
        <TouchTarget />
        <Face />
      </Dialog.Trigger>
      <Dialog.Portal data-ouro="reaction-ring-portal" data-slot="reaction-ring-portal" className="relative isolate z-(--ouro-layer)">
        <Dialog.Backdrop data-ring-backdrop data-slot="reaction-ring-backdrop" className="fixed inset-0" />
        <Dialog.Popup
          ref={popup}
          data-slot="reaction-ring-popup"
          aria-label={label}
          initialFocus={() => firstControl(popup.current!)}
          finalFocus={() => disabled ? nextControl(trigger.current!) : trigger.current}
          style={{ fontSize: placement.fontSize }}
          onFocusCapture={(event) => {
            lastFocused.current = (event.target as HTMLElement).closest("[data-reaction-id]")?.getAttribute("data-reaction-id") ?? null;
          }}
          className="pointer-events-none fixed inset-0 outline-none"
        >
          <div
            data-slot="reaction-ring-surface"
            data-presentation={placement.panel ? "panel" : "disc"}
            className={placement.panel
              ? "pointer-events-auto fixed left-1/2 top-1/2 box-border flex max-h-[calc(100dvh-2rem)] w-max max-w-[calc(100vw-2rem)] -translate-1/2 flex-wrap items-center justify-center overflow-auto rounded-ouro-xl border border-solid border-border bg-popover p-2 text-popover-foreground shadow-(--shadow-lg)"
              : "pointer-events-auto fixed box-border size-[14em] rounded-full border border-solid border-border bg-popover text-popover-foreground shadow-(--shadow-lg)"}
            style={placement.panel ? undefined : { left: placement.left, top: placement.top }}
          >
            {!placement.panel && <div data-slot="reaction-ring-centre" aria-hidden="true" inert className="pointer-events-none absolute left-1/2 top-1/2 flex size-[2.75em] -translate-1/2 items-center justify-center whitespace-nowrap">{centre}</div>}
            {reactions.map((reaction, index) => {
              const point = place(index, reactions.length);
              return (
                <div
                  key={reaction.id}
                  data-slot="reaction-ring-reaction"
                  data-reaction-id={reaction.id}
                  data-reaction-mine={reaction.mine || undefined}
                  className={placement.panel ? undefined : "absolute -translate-1/2"}
                  style={placement.panel ? undefined : { left: `calc(50% + ${point.x * 5.125}em)`, top: `calc(50% + ${point.y * 5.125}em)` }}
                >
                  <Reaction {...reaction} onPress={(event) => { setShown(false); onPress?.(reaction.id, event); }} />
                </div>
              );
            })}
            {placement.panel && <Close label={closeLabel} onPress={() => setShown(false)} />}
          </div>
          {!placement.panel && <div data-slot="reaction-ring-close-position" className="pointer-events-auto fixed" style={{ left: placement.triggerLeft, top: placement.triggerTop }}><Close label={closeLabel} onPress={() => setShown(false)} /></div>}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Face(): JSX.Element {
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="9" /><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01" /></svg>;
}

function Close({ label, onPress }: { label: string; onPress: () => void }): JSX.Element {
  return (
    <button type="button" data-slot="reaction-ring-close" data-ring-close data-ouro-control="reaction-ring" data-ouro-part="close" aria-label={label} onClick={onPress} className="press relative box-border inline-flex size-[44px] shrink-0 items-center justify-center rounded-full border border-solid border-border bg-popover p-0 text-popover-foreground outline-ring outline-offset-2 focus-visible:outline-2 motion-safe:active:scale-(--ouro-press-scale)">
      <TouchTarget />
      <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M6 6l12 12M18 6 6 18" /></svg>
    </button>
  );
}
