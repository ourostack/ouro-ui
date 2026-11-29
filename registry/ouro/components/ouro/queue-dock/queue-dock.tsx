"use client";

import { useEffect, useId, useRef, type JSX, type Ref } from "react";
import { Button } from "@/registry/ouro/components/ouro/button/button";
import {
  defaultQueueDockLabels,
  actionsClass,
  dockClass,
  itemClass,
  listClass,
  shortText,
  textClass,
  type QueueDockLabels,
} from "@/registry/ouro/components/ouro/queue-dock/queue-dock-styles";
import { AFTER_ACTION_MS, announce } from "@/registry/ouro/lib/ouro/announce";
import { useAppearanceClassNameCheck } from "@/registry/ouro/lib/ouro/class-name-check";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { useFocusHandoff } from "@/registry/ouro/lib/ouro/focus-handoff";
import { useMergedRef } from "@/registry/ouro/lib/ouro/refs";
import { useDevWarnings } from "@/registry/ouro/lib/ouro/use-dev-messages";

/** One message the person queued for their agent. */
export interface QueuedMessage {
  /** Your app's id for it, passed back to `onEdit`, `onSendNow` and `onRemove`. */
  id: string;
  /** What the person wrote, as plain text. The dock shows it in full, line breaks kept. */
  text: string;
}

/** Props for {@link QueueDock}. */
export interface QueueDockProps {
  /**
   * The messages waiting, in the order they will be sent. With none the dock renders nothing.
   *
  * @claim "With none the dock renders nothing" registry/ouro/components/ouro/queue-dock/queue-dock.test.tsx verify:testExists(registry/ouro/components/ouro/queue-dock/queue-dock.test.tsx::QueueDock > offers Edit and Send now only with their handlers, and renders nothing with no messages)
   */
  items: readonly QueuedMessage[];
  /** Called with a message's id when the person presses Remove: take it out of `items`. */
  onRemove: (id: string) => void;
  /**
   * Called with a message's id when the person presses Edit. Take it out of `items`, so it can't be sent while they
   * edit it, put its text in your Composer after any draft there, and focus the Composer; sending it queues it again
   * at the end. Without it there is no Edit.
   *
  * @claim "Without it there is no Edit" registry/ouro/components/ouro/queue-dock/queue-dock.test.tsx verify:testExists(registry/ouro/components/ouro/queue-dock/queue-dock.test.tsx::QueueDock > offers Edit and Send now only with their handlers, and renders nothing with no messages)
   */
  onEdit?: ((id: string) => void) | undefined;
  /**
   * Called with a message's id when the person presses Send now: send it at once, without waiting for the agent's turn
   * to end, and take it out of `items`. Without it there is no Send now.
   *
  * @claim "Without it there is no Send now" registry/ouro/components/ouro/queue-dock/queue-dock.test.tsx verify:testExists(registry/ouro/components/ouro/queue-dock/queue-dock.test.tsx::QueueDock > offers Edit and Send now only with their handlers, and renders nothing with no messages)
   */
  onSendNow?: ((id: string) => void) | undefined;
  /** Its words, for apps in other languages. */
  labels?: QueueDockLabels | undefined;
  /** Layout only: margins, width (`mb-2`). Appearance classes warn in development. */
  className?: string | undefined;
  ref?: Ref<HTMLElement> | undefined;

  /** Not a prop. The queued messages are `items`: `<QueueDock items={[{ id, text }]}>`. */
  messages?: { 'Use <QueueDock items={[{ id, text }]}>': never };
  /** Not a prop. The queued messages are `items`: `<QueueDock items={[{ id, text }]}>`. */
  queue?: { 'Use <QueueDock items={[{ id, text }]}>': never };
  /** Not a prop. Ouro UI uses `onRemove`: `<QueueDock onRemove={(id) => unqueue(id)}>`. */
  onDelete?: { 'Use <QueueDock onRemove={(id) => unqueue(id)}>': never };
  /** Not a prop. Ouro UI uses `onRemove`: `<QueueDock onRemove={(id) => unqueue(id)}>`. */
  onCancel?: { 'Use <QueueDock onRemove={(id) => unqueue(id)}>': never };
  /** Not a prop. Sending one at once is `onSendNow`: `<QueueDock onSendNow={(id) => sendNow(id)}>`. */
  onSteer?: { 'Use <QueueDock onSendNow={(id) => sendNow(id)}>': never };
}

/**
 * The messages a person typed while their agent was busy, waiting above the Composer to go next, in order. Each is
 * shown in full, with Edit, Send now and Remove; your app does what each says and updates `items`. A screen reader
 * hears the count when it changes, "2 messages queued", and "No messages queued" when the last one leaves. When a
 * message leaves while one of its buttons holds focus, focus moves to the next message's buttons, or to the Composer
 * under the dock when it was the last. Edit, Send now and Remove are the person's alone: its agent side, `queueDockAx`,
 * declares them person-only, so no agent door offers them.
 *
 * Use `Composer`'s `quote` instead for a message the person is replying to, and `MessageList` for messages already
 * sent.
 *
 * @group Chat
 * @see https://ui.ouroboros.bot/docs/queue-dock
 *
 * @example
 * <QueueDock items={queued} onEdit={editQueued} onSendNow={sendNow} onRemove={unqueue} />
 * <Composer label="Message your agent" onSend={(text) => (busy ? queue(text) : send(text))} />
 * @claim "Each is shown in full, with Edit, Send now and Remove" registry/ouro/components/ouro/queue-dock/queue-dock.test.tsx verify:testExists(registry/ouro/components/ouro/queue-dock/queue-dock.test.tsx::QueueDock > lists each message in full, in order, with Edit, Send now and Remove named by its start)
 * @claim "A screen reader hears the count when it changes" registry/ouro/components/ouro/queue-dock/queue-dock.test.tsx verify:testExists(registry/ouro/components/ouro/queue-dock/queue-dock.test.tsx::QueueDock > says the count when it changes, and when the last one leaves)
 * @claim "focus moves to the next message's buttons" registry/ouro/components/ouro/queue-dock/queue-dock.test.tsx verify:testExists(registry/ouro/components/ouro/queue-dock/queue-dock.test.tsx::QueueDock > hands focus to the next message when one leaves, and to the Composer when the last does)
 * @claim "declares them person-only" registry/ouro/components/ouro/queue-dock/queue-dock.test.tsx verify:testExists(registry/ouro/components/ouro/queue-dock/queue-dock.test.tsx::QueueDock > declares edit, send now and remove the person's, each on the button that does it)
 */
export function QueueDock(props: QueueDockProps): JSX.Element | null {
  const {
    items,
    onRemove,
    onEdit,
    onSendNow,
    labels,
    className,
    ref,
    // Guard props (hint types), dropped here so they never reach the DOM.
    messages,
    queue,
    onDelete,
    onCancel,
    onSteer,
  } = props;
  useAppearanceClassNameCheck(
    "QueueDock",
    className,
    process.env.NODE_ENV !== "production"
      ? (token: string) => `remove "${token}"; QueueDock sets its own look from the theme`
      : // Stryker disable next-line StringLiteral: production only; the check never runs there.
        /* istanbul ignore next @preserve -- production only */ "",
  );
  useDevWarnings(
    "QueueDock",
    process.env.NODE_ENV !== "production"
      ? () => [
          messages !== undefined && ["messages is not a prop; the queued messages are items", "<QueueDock items={[{ id, text }]}>"],
          queue !== undefined && ["queue is not a prop; the queued messages are items", "<QueueDock items={[{ id, text }]}>"],
          onDelete !== undefined && ["onDelete is not a prop", "<QueueDock onRemove={(id) => unqueue(id)}>"],
          onCancel !== undefined && ["onCancel is not a prop", "<QueueDock onRemove={(id) => unqueue(id)}>"],
          onSteer !== undefined && ["onSteer is not a prop; sending one at once is onSendNow", "<QueueDock onSendNow={(id) => sendNow(id)}>"],
        ]
      : /* istanbul ignore next @preserve -- production only */ undefined,
  );
  const headingId = useId();
  // The dock that leaves while a button holds focus hands it to the control after it: the Composer.
  const dockRef = useMergedRef(ref, useFocusHandoff<HTMLElement>());
  // A message that leaves while one of its buttons holds focus hands it to the next message's.
  const itemRef = useFocusHandoff<HTMLLIElement>();
  const count = items.length;
  const heard = useRef(count);
  const heading = labels?.heading ?? defaultQueueDockLabels.heading;
  const empty = labels?.empty ?? defaultQueueDockLabels.empty;
  const editLabel = labels?.edit ?? defaultQueueDockLabels.edit;
  const sendNowLabel = labels?.sendNow ?? defaultQueueDockLabels.sendNow;
  const removeLabel = labels?.remove ?? defaultQueueDockLabels.remove;
  useEffect(() => {
    if (heard.current === count) return;
    heard.current = count;
    return announce(count === 0 ? empty : heading(count), { delayMs: AFTER_ACTION_MS });
    // The words change with the count; new labels alone (an inline heading on each render) are not news, and must not
    // cancel the message still waiting to be said.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count]);
  if (count === 0) return null;
  return (
    <section ref={dockRef} data-ouro="queue-dock" data-slot="queue-dock" aria-labelledby={headingId} className={cn(dockClass, className)}>
      <p id={headingId} data-slot="queue-dock-heading" className="m-0 text-sm font-medium text-muted-foreground sm:pointer-fine:text-xs">
        {heading(count)}
      </p>
      <ol data-slot="queue-dock-list" className={listClass}>
        {items.map((item) => {
          const start = shortText(item.text);
          return (
            <li key={item.id} ref={itemRef} data-slot="queue-dock-item" className={itemClass}>
              <p data-slot="queue-dock-text" className={textClass}>
                {item.text}
              </p>
              <div data-slot="queue-dock-actions" className={actionsClass}>
                {onEdit !== undefined ? (
                  <Button data-ouro-control="queue-dock" data-ouro-part="edit" data-ax-action="edit" variant="plain" tone="secondary" size="sm" onClick={() => onEdit(item.id)}>
                    {editLabel}
                    <span data-slot="queue-dock-button-text" className="sr-only">{` “${start}”`}</span>
                  </Button>
                ) : null}
                {onSendNow !== undefined ? (
                  <Button data-ouro-control="queue-dock" data-ouro-part="send-now" data-ax-action="send-now" variant="plain" size="sm" onClick={() => onSendNow(item.id)}>
                    {sendNowLabel}
                    <span data-slot="queue-dock-button-text" className="sr-only">{` “${start}”`}</span>
                  </Button>
                ) : null}
                <Button data-ouro-control="queue-dock" data-ouro-part="remove" data-ax-action="remove" variant="plain" tone="secondary" size="sm" onClick={() => onRemove(item.id)}>
                  {removeLabel}
                  <span data-slot="queue-dock-button-text" className="sr-only">{` “${start}”`}</span>
                </Button>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
