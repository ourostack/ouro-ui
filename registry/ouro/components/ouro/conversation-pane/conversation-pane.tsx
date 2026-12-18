"use client";

import { useId, useLayoutEffect, useRef, useState, type HTMLAttributes, type JSX, type ReactNode, type Ref } from "react";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import { MessageList, type MessageListProps } from "@/registry/ouro/components/ouro/message/message-list";
import { ScrollArea } from "@/registry/ouro/components/ouro/scroll-area/scroll-area";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { useMergedRef } from "@/registry/ouro/lib/ouro/refs";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";

/** A pinned conversation card, with its compact disclosure title. */
export interface ConversationPanePin {
  /** A short, complete name for the card, such as "Meeting in progress". */
  title: string;
  /** The card's details and actions, such as who is in the meeting and a Join button. */
  children: ReactNode;
}

/** The props ConversationPane adds to its `<div>`. */
export interface ConversationPaneOwnProps {
  /** The conversation's name for screen readers. */
  label: string;
  /** A `PaneHeader` or `ChatHeader`, above the messages. */
  header: ReactNode;
  /** An optional card under the header. */
  pinned?: ConversationPanePin | undefined;
  /** A `Composer`, with its `quote`, `attachments` and `context` as needed. */
  composer: ReactNode;
  /** Messages, oldest first, as for `MessageList`. */
  children: ReactNode;
  /** MessageList options, such as `conversation`, `initialAnchor`, `actionsRef` or `hasOlder`. */
  messageList?: Omit<MessageListProps, "children" | "label" | "foot" | "chrome" | "className" | "style"> | undefined;
  /** The header's scrolling region name, for other languages. @default "Conversation header" */
  headerLabel?: string | undefined;
  /** The composer's scrolling region name, for other languages. @default "Message composer" */
  composerLabel?: string | undefined;
  /** Layout only. Give the pane a definite height (`h-full` in a sized parent, or `h-96`). */
  className?: string | undefined;
  ref?: Ref<HTMLDivElement> | undefined;
  /** Not a prop. Pass the existing header component through `header`. */
  heading?: { 'Use header={<PaneHeader title="Conversation" />}': never };
}

/** Props for {@link ConversationPane}, including the root's HTML attributes. */
export type ConversationPaneProps = Omit<HTMLAttributes<HTMLDivElement>, keyof ConversationPaneOwnProps> & ConversationPaneOwnProps;

/**
 * A conversation's header, pinned context, messages and composer in one bounded pane.
 * Give it a definite height. The header uses at most the smaller of 20% of that height
 * and 160px; pinned details compact automatically when they would exceed that allowance.
 * A person can still open them in the header's own scrolling area. Composer context
 * grows in a separate scrolling area capped at 30% of the pane, not over the messages.
 * Date dividers stay among the messages and Jump to latest has its own row.
 *
 * Use `MessageList` instead for messages alone, `ConversationList` for choosing a
 * conversation, and `PaneHeader` for a header without a reading pane.
 *
 * @group Chat
 * @see https://ui.ouroboros.bot/docs/conversation-pane
 * @example
 * <ConversationPane
 *   label="Crew conversation"
 *   className="h-96"
 *   header={<PaneHeader title="Crew" />}
 *   pinned={{ title: "Meeting in progress", children: <Button>Join meeting</Button> }}
 *   composer={<Composer label="Message" onSend={send} />}
 * >
 *   <Message role="assistant" name="Ana">Ready to set sail?</Message>
 * </ConversationPane>
 * @claim "The header uses at most the smaller" registry/ouro/components/ouro/conversation-pane/conversation-pane.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-pane/conversation-pane.test.tsx::ConversationPane > bounds the header and compacts a pin on resize and content growth)
 * @claim "A person can still open them" registry/ouro/components/ouro/conversation-pane/conversation-pane.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-pane/conversation-pane.test.tsx::ConversationPane > opens oversized pinned details inside the budget without hiding focused content on resize)
 * @claim "Composer context grows in a separate" registry/ouro/components/ouro/conversation-pane/conversation-pane.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-pane/conversation-pane.test.tsx::ConversationPane > grows and shrinks composer context without moving a historical message)
 * @claim "Date dividers stay among the messages" registry/ouro/components/ouro/conversation-pane/conversation-pane.test.tsx verify:testExists(registry/ouro/components/ouro/conversation-pane/conversation-pane.test.tsx::ConversationPane > separates all chrome from messages and avatars at the start, middle and end)
 */
export function ConversationPane({
  label,
  header,
  pinned,
  composer,
  children,
  messageList,
  headerLabel = "Conversation header",
  composerLabel = "Message composer",
  className,
  ref,
  heading,
  ...rest
}: ConversationPaneProps): JSX.Element {
  const root = useRef<HTMLDivElement>(null);
  const mergedRef = useMergedRef(ref, root);
  const headerContent = useRef<HTMLDivElement>(null);
  const detail = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const detailId = useId();
  const [fits, setFits] = useState(false);
  const [choice, setChoice] = useState<boolean | null>(null);
  const [reading, setReading] = useState(false);
  const expanded = (choice ?? fits) || reading;

  useAppearanceClassNameCheck(
    "ConversationPane",
    className,
    process.env.NODE_ENV !== "production"
      ? 'remove appearance classes; ConversationPane reads the theme'
      : // Stryker disable next-line StringLiteral: production only; the check never runs there.
        /* istanbul ignore next @preserve -- production only */ "",
  );
  useDevWarnings(
    "ConversationPane",
    process.env.NODE_ENV !== "production"
      ? () => [
          label === undefined && ["label is missing", '<ConversationPane label="Crew" header={header} composer={composer}>'],
          heading !== undefined && ["heading is not a prop", '<ConversationPane header={<PaneHeader title="Conversation" />} composer={composer} label="Conversation">'],
        ]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );

  // Measure before the first paint, so an open pin never grows the header a frame later.
  useLayoutEffect(() => {
    const body = detail.current;
    if (!body) return;
    const measure = () => {
      // Measure the one real card, even while closed; restore it before the browser paints.
      const hidden = body.hidden;
      body.hidden = false;
      const height = headerContent.current!.scrollHeight;
      body.hidden = hidden;
      setFits(height <= Math.min(root.current!.clientHeight * 0.2, 160));
    };
    const resize = new ResizeObserver(measure);
    const changes = new MutationObserver(measure);
    measure();
    const frame = requestAnimationFrame(() => {
      resize.observe(root.current!);
      resize.observe(headerContent.current!);
      resize.observe(body);
      changes.observe(headerContent.current!, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["style", "class"] });
    });
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      changes.disconnect();
    };
  }, [pinned]);

  return (
    <div {...rest} ref={mergedRef} data-ouro="conversation-pane" data-slot="conversation-pane" className={cn("flex h-full min-h-0 min-w-0 flex-col bg-background text-foreground", className)}>
      <ScrollArea label={headerLabel} contain data-slot="conversation-pane-header" className="shrink-0" style={{ maxHeight: "min(20%, 160px)" }}>
        <div ref={headerContent} data-slot="conversation-pane-header-content" className="px-1">
          {header}
          {pinned && (
            <div data-slot="conversation-pane-pin" className="min-w-0">
              <Button
                ref={toggle}
                variant="plain"
                tone="secondary"
                data-ouro-control="conversation-pane"
                data-ouro-part="pinned-toggle"
                aria-expanded={expanded}
                aria-controls={detailId}
                className="h-auto min-h-11 w-full justify-start whitespace-normal focus-visible:-outline-offset-2"
                onClick={() => {
                  if (expanded && detail.current!.contains(document.activeElement)) toggle.current!.focus({ preventScroll: true });
                  setChoice(!expanded);
                  setReading(false);
                }}
              >
                <span data-slot="conversation-pane-pin-title" className="min-w-0 flex-1 text-start [overflow-wrap:anywhere]">{pinned.title}</span>
                <svg aria-hidden="true" data-slot="conversation-pane-pin-icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="size-ouro-4 shrink-0">
                  <path d={expanded ? "m4 10 4-4 4 4" : "m4 6 4 4 4-4"} />
                </svg>
              </Button>
              <div
                ref={detail}
                id={detailId}
                hidden={!expanded}
                data-slot="conversation-pane-pin-details"
                className="min-w-0 px-3 pb-2 [overflow-wrap:anywhere]"
                onFocusCapture={() => setReading(true)}
                onBlurCapture={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget)) setReading(false);
                }}
              >
                {pinned.children}
              </div>
            </div>
          )}
        </div>
      </ScrollArea>
      <MessageList {...messageList} label={label} chrome="inline" className="flex-1">{children}</MessageList>
      <ScrollArea label={composerLabel} contain data-slot="conversation-pane-composer" className="shrink-0" style={{ maxHeight: "30%" }}>
        {composer}
      </ScrollArea>
    </div>
  );
}
