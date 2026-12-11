"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState, type JSX, type KeyboardEvent, type ReactNode, type RefObject, type UIEvent } from "react";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { Kbd } from "@/registry/ouro/components/ouro/kbd/kbd";
import { Tooltip } from "@/registry/ouro/components/ouro/tooltip/tooltip";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { useFocusHandoff } from "@/registry/ouro/lib/ouro/focus-handoff";
import { useMergedRef } from "@/registry/ouro/lib/ouro/refs";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";

/** Props for {@link ThreadRail}. */
export interface ThreadRailProps {
  /** The rail's name for screen readers when `title` is left out, such as "Thread". Required, so the rail has a name. */
  label: string;
  /** The heading's words, which screen readers also hear as the rail's name. @default the label */
  title?: string | undefined;
  /** One muted line under the heading, cut short with an ellipsis: the conversation the thread belongs to. */
  detail?: string | undefined;
  /** Muted words after the heading, such as "2 replies". */
  meta?: ReactNode;
  /**
   * Called when the close button is pressed, or Escape is pressed with focus in the rail. The app
   * removes the rail in response.
   */
  onClose: () => void;
  /** The close button's name, which its tooltip also shows. @default "Close thread" */
  closeLabel?: string | undefined;
  /** The control that takes focus when the rail opens, instead of the rail itself. */
  initialFocus?: RefObject<HTMLElement | null> | undefined;
  /** Whether the rail takes focus when it opens. Pass `false` to leave focus where it is. @default true */
  autoFocus?: boolean | undefined;
  /** Where focus goes when the rail closes, instead of the control that had focus when it opened. */
  returnFocus?: RefObject<HTMLElement | null> | undefined;
  /** The thread: usually a `MessageList` and a `Composer`, which fill the rail's height. */
  children?: ReactNode;
  /** Layout only: the rail's size and margins. Appearance classes warn in development; the colors come from the theme. */
  className?: string | undefined;
  /** Not a prop. The rail shows while it is rendered: `{thread && <ThreadRail onClose={close}>}`. */
  open?: { "ThreadRail is open while it is rendered: render it only when a thread is open": never };
  /** Not a prop. The rail closes through `onClose`: `<ThreadRail onClose={() => setOpen(false)}>`. */
  onOpenChange?: { "Use onClose": never };
}

/** Elements that take Escape for themselves when they are open: a menu, a listbox or a dialog. */
const POPUP = '[role="menu"], [role="listbox"], [role="dialog"]';
/** Text a person types into: Escape there is not a request to close. */
const TEXT_ENTRY = "input, textarea, select";
// Stryker disable next-line ArrayDeclaration: equivalent; the effect runs once, on mount, with any list that never changes
const MOUNT_ONLY: readonly never[] = [];

// The header sits flush on the rail until the thread scrolls under it, then turns to glass: the rail's surface,
// translucent and blurred, with the glass hairline under it, so the detail keeps its contrast. The hairline is a
// pseudo-element's border, so the header's height never changes. Only colours transition, so the change reads the
// same with reduced motion; the blur arrives with them where motion is allowed.
const headerClass =
  "relative flex min-w-0 shrink-0 items-start gap-2 bg-accent px-4 py-3 " +
  "transition-[background-color] motion-safe:transition-[background-color,backdrop-filter] duration-(--ouro-duration-fast) ease-(--ouro-ease-out) " +
  "after:pointer-events-none after:absolute after:inset-x-0 after:bottom-0 after:border-0 after:border-b after:border-solid after:border-transparent " +
  "after:transition-[border-color] after:duration-(--ouro-duration-fast) after:ease-(--ouro-ease-out) " +
  "data-scrolled:bg-[color-mix(in_oklab,var(--accent)_80%,transparent)] data-scrolled:backdrop-blur-xl data-scrolled:after:border-(--ouro-glass-edge) " +
  "[@media(prefers-reduced-transparency:reduce)]:data-scrolled:bg-accent [@media(prefers-reduced-transparency:reduce)]:data-scrolled:backdrop-blur-none " +
  "contrast-more:data-scrolled:bg-accent contrast-more:data-scrolled:backdrop-blur-none contrast-more:data-scrolled:after:border-current";

/** Whether `element` starts where the header ends: a list right under the header, not a field further down. */
function underHeader(element: Element, header: Element): boolean {
  return Math.abs(element.getBoundingClientRect().top - header.getBoundingClientRect().bottom) < 1;
}

/** Whether the target sits in a popup between it and the rail, or in one drawn outside the rail's DOM. */
function inPopup(target: Element, rail: Element): boolean {
  for (let node: Element | null = target; node !== null && node !== rail; node = node.parentElement) {
    if (node.matches(POPUP)) return true;
  }
  return false;
}

/** The close button's icon, a cross. */
function CloseIcon(): JSX.Element {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="size-ouro-4">
      <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

/**
 * A thread beside its conversation: a labelled landmark with a header and a close button. Escape closes it,
 * unless a field, rich-text editor, menu, listbox or dialog takes the key first.
 * It takes focus when it opens and gives it back when it closes. Its header sits flush on the rail until the thread
 * scrolls under it, then turns to glass with a hairline under it.
 *
 * Use Sheet instead when the thread should cover the page, as on a phone, and close on a tap outside it.
 *
 * @group Chat
 * @example
 * <ThreadRail label="Thread" title="Thread" detail="Design reviews" meta="2 replies" onClose={closeThread}>
 *   <MessageList label="Replies">{replies}</MessageList>
 *   <Composer label="Reply in thread" onSend={send} />
 * </ThreadRail>
 * @claim "It takes focus when it opens" registry/ouro/components/ouro/thread-rail/thread-rail.test.tsx verify:testExists(registry/ouro/components/ouro/thread-rail/thread-rail.test.tsx::ThreadRail focus > takes focus on mount, on the rail itself or on initialFocus)
 * @claim "gives it back when it closes" registry/ouro/components/ouro/thread-rail/thread-rail.test.tsx verify:testExists(registry/ouro/components/ouro/thread-rail/thread-rail.test.tsx::ThreadRail focus > returns focus to the control that opened it when it closes)
 * @claim "Escape closes it" registry/ouro/components/ouro/thread-rail/thread-rail.test.tsx verify:testExists(registry/ouro/components/ouro/thread-rail/thread-rail.test.tsx::ThreadRail Escape > calls onClose on Escape with focus in the rail, and ignores other keys)
 * @claim "Its header sits flush on the rail" registry/ouro/components/ouro/thread-rail/thread-rail.test.tsx verify:testExists(registry/ouro/components/ouro/thread-rail/thread-rail.test.tsx::ThreadRail scrolled > turns its header to glass while the list under it is scrolled, and back at its top)
 * @claim "unless a field, rich-text editor" registry/ouro/components/ouro/thread-rail/thread-rail.test.tsx verify:testExists(registry/ouro/components/ouro/thread-rail/thread-rail.test.tsx::ThreadRail Escape > leaves Escape in a descendant of a %s editor to the editor)
 */
export function ThreadRail(props: ThreadRailProps): JSX.Element {
  const {
    label,
    title,
    detail,
    meta,
    onClose,
    closeLabel = "Close thread",
    initialFocus,
    autoFocus = true,
    returnFocus,
    children,
    className,
    open,
    onOpenChange,
  } = props;
  const headingId = useId();
  const railRef = useRef<HTMLElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const handoff = useFocusHandoff<HTMLElement>();
  const rail = useMergedRef<HTMLElement>(railRef, handoff);
  const headerRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  // The list whose scroll last set the state: set before the header first turns to glass, and kept after.
  const scrollerRef = useRef<Element | null>(null);
  const [scrolled, setScrolled] = useState(false);

  useAppearanceClassNameCheck(
    "ThreadRail",
    className,
    process.env.NODE_ENV !== "production"
      ? (token: string) => `remove "${token}"; the theme sets ThreadRail's colors`
      : // Stryker disable next-line StringLiteral: production only; the check never runs there.
        /* istanbul ignore next @preserve -- production only */ "",
  );
  useDevWarnings(
    "ThreadRail",
    process.env.NODE_ENV !== "production"
      ? () => [
          label === undefined && ["label is missing, so screen readers cannot name the rail", '<ThreadRail label="Thread" onClose={close}>'],
          open !== undefined && ["open is not a prop; the rail shows while it is rendered", '{thread && <ThreadRail label="Thread" onClose={close}>}'],
          onOpenChange !== undefined && ["onOpenChange is not a prop", "<ThreadRail onClose={() => setOpen(false)}>"],
        ]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );

  // Mount only: the rail takes focus when it opens, and gives focus back when it closes. The
  // opener is remembered only when the rail took focus from it.
  /* eslint-disable react-hooks/exhaustive-deps -- the effect runs once, on mount: the focus an open rail takes is decided then */
  useLayoutEffect(() => {
    const element = railRef.current!;
    const returned = returnFocus;
    if (autoFocus) {
      opener.current = document.activeElement as HTMLElement | null;
      (initialFocus?.current ?? element).focus();
    }
    return () => {
      if (!element.contains(document.activeElement)) return;
      [returned?.current, opener.current].find((candidate) => candidate?.isConnected && !element.contains(candidate))?.focus();
    };
  }, MOUNT_ONLY);
  /* eslint-enable react-hooks/exhaustive-deps */

  // While the thread is scrolled, a change in the rail's body that removes the scrolled list, or swaps it for another,
  // puts the header back on the rail: a list out of the page reads as scrolled to its top.
  useEffect(() => {
    if (!scrolled) return;
    const observer = new MutationObserver(() => {
      if (scrollerRef.current!.scrollTop <= 0) setScrolled(false);
    });
    observer.observe(bodyRef.current!, { childList: true, subtree: true });
    // Stryker disable next-line ArrowFunction: equivalent; an observer left running only sets the state the header already has
    return () => observer.disconnect();
  }, [scrolled]);

  // Scroll events don't bubble, so the body hears its lists' scrolls as they are captured on the way down. Only a list
  // that starts where the header ends counts, and a list at its top unsets the state only when it is the one that set it.
  function onScrollCapture(event: UIEvent<HTMLDivElement>) {
    const target = event.target as Element;
    if (!underHeader(target, headerRef.current!)) return;
    if (target.scrollTop > 0) {
      scrollerRef.current = target;
      setScrolled(true);
    } else if (scrollerRef.current === target) {
      setScrolled(false);
    }
  }

  // Escape closes the rail unless it is pressed in a text field or a popup inside the rail, or
  // something already handled it.
  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== "Escape" || event.nativeEvent.isComposing || event.nativeEvent.defaultPrevented) return;
    const target = event.target as Element;
    if (target.closest(TEXT_ENTRY) || (target instanceof HTMLElement && target.isContentEditable) || inPopup(target, event.currentTarget)) return;
    event.preventDefault();
    onClose();
  }

  // The close button's tooltip names Escape as its shortcut, so it must not take the key: closing
  // here, before the tooltip sees it, makes the first press close the rail.
  function onKeyDownCapture(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== "Escape" || event.nativeEvent.isComposing || event.nativeEvent.defaultPrevented || event.target !== closeRef.current) return;
    event.preventDefault();
    event.stopPropagation();
    onClose();
  }

  return (
    <aside
      ref={rail}
      data-ouro="thread-rail"
      aria-labelledby={headingId}
      tabIndex={-1}
      onKeyDownCapture={onKeyDownCapture}
      onKeyDown={onKeyDown}
      className={cn("flex h-full min-h-0 flex-col bg-accent [--ouro-scroller-surface:var(--background)] [--ouro-message-list-bubble-default:var(--muted)] outline-none forced-colors:border-s forced-colors:border-solid forced-colors:border-[CanvasText]", className)}
    >
      <div ref={headerRef} data-ouro-thread-rail-header="" data-scrolled={scrolled ? "" : undefined} className={headerClass}>
        <div className="min-w-0 flex-1">
          <h2 id={headingId} className="m-0 truncate text-base leading-6 font-semibold font-[family-name:var(--font-heading,inherit)]">
            {title ?? label}
          </h2>
          {detail !== undefined && <p className="m-0 truncate text-sm leading-5 text-[color-mix(in_oklab,var(--muted-foreground)_80%,var(--foreground))]">{detail}</p>}
          {meta !== undefined && <p className="m-0 text-xs leading-4 text-[color-mix(in_oklab,var(--muted-foreground)_80%,var(--foreground))]">{meta}</p>}
        </div>
        <Tooltip content={<span className="inline-flex items-center gap-2">{closeLabel}<Kbd keys={["escape"]} /></span>}>
          <Button
            ref={closeRef}
            data-ouro-control="thread-rail"
            data-ouro-part="close"
            variant="plain"
            tone="secondary"
            size="sm"
            aria-label={closeLabel}
            aria-keyshortcuts="Escape"
            onClick={() => onClose()}
          >
            <CloseIcon />
          </Button>
        </Tooltip>
      </div>
      <div ref={bodyRef} onScrollCapture={onScrollCapture} className="flex min-h-0 flex-1 flex-col gap-1 ps-5 pe-3 pb-3">
        {children}
      </div>
    </aside>
  );
}
