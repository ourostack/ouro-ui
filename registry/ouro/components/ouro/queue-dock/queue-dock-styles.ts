export { actionsClass, defaultQueueDockLabels, dockClass, itemClass, listClass, queueDockAx, shortText, textClass };
export type { QueueDockLabels };

import { defineComponentAx } from "@/registry/ouro/ax/component";

// The agent side, words and class strings for QueueDock, apart from the component so its file exports only components
// (React Fast Refresh). Class strings are literal so the app's Tailwind finds them when it compiles.

/**
 * The words QueueDock says, for apps in other languages.
 *
 * @claim "The words QueueDock says, for apps" registry/ouro/components/ouro/queue-dock/queue-dock.test.tsx verify:testExists(registry/ouro/components/ouro/queue-dock/queue-dock.test.tsx::QueueDock > takes its words in another language)
 */
interface QueueDockLabels {
  /** The dock's heading, which names it, and what a screen reader hears when the count changes: "2 messages queued". */
  heading?: ((count: number) => string) | undefined;
  /** What a screen reader hears when the last one leaves the queue. @default "No messages queued" */
  empty?: string | undefined;
  /** @default "Edit" */
  edit?: string | undefined;
  /** @default "Send now" */
  sendNow?: string | undefined;
  /** @default "Remove" */
  remove?: string | undefined;
}

/** @internal */
const defaultQueueDockLabels: { heading: (count: number) => string; empty: string; edit: string; sendNow: string; remove: string } = {
  heading: (count) => (count === 1 ? "1 message queued" : `${count} messages queued`),
  empty: "No messages queued",
  edit: "Edit",
  sendNow: "Send now",
  remove: "Remove",
};

/**
 * A message's start, for a button's name: at most 40 characters on one line, cut after a whole word where one ends
 * past the middle, with an ellipsis when cut.
 *
 * @internal
 * @claim "A message's start, for a button's name" registry/ouro/components/ouro/queue-dock/queue-dock.test.tsx verify:testExists(registry/ouro/components/ouro/queue-dock/queue-dock.test.tsx::QueueDock > names a button by the message's start: whole, or cut after a word, or at 39 characters when no word ends past the middle)
 */
function shortText(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  if (line.length <= 40) return line;
  const space = line.slice(0, 41).lastIndexOf(" ");
  const head = space > 20 ? line.slice(0, space) : line.slice(0, 39);
  return `${head.replace(/[\s,.;:!?]+$/, "")}…`;
}

/**
 * The dock: edged above the Composer, its list scrolling once it is taller than about four messages. It sits on the
 * page's own background, where Send now's accent text keeps its contrast.
 *
 * @internal
 * @claim "The dock: edged above the Composer" registry/ouro/components/ouro/queue-dock/queue-dock.test.tsx verify:testExists(registry/ouro/components/ouro/queue-dock/queue-dock.test.tsx::QueueDock > scrolls its list once it is taller than about four messages, and keeps the heading in view)
 */
const dockClass =
  "box-border grid min-w-0 gap-1 rounded-ouro-xl border border-solid border-border bg-background px-3 py-2 text-base sm:pointer-fine:text-sm " +
  "forced-colors:border-[CanvasText] motion-safe:animate-[ouro-queue-rise_var(--ouro-duration-base)_var(--ouro-ease-out)_both] " +
  "motion-reduce:animate-[ouro-composer-fade-in_var(--ouro-duration-fast)_ease_both]";

/** @internal */
const listClass = "@container -m-1 grid max-h-60 min-w-0 list-none gap-1 overflow-y-auto p-1";

/**
 * A message: its text, with its buttons beside it from 24rem and under it in a narrower dock.
 *
 * @internal
 * @claim "A message: its text, with its buttons" registry/ouro/components/ouro/queue-dock/queue-dock.test.tsx verify:testExists(registry/ouro/components/ouro/queue-dock/queue-dock.test.tsx::QueueDock > puts its buttons beside each message in a wide dock and under it in a narrow one)
 */
const itemClass =
  "grid min-w-0 grid-cols-1 items-center gap-x-2 @sm:grid-cols-[minmax(0,1fr)_auto] " +
  "animate-[ouro-composer-fade-in_var(--ouro-duration-base)_var(--ouro-ease-out)_both] motion-reduce:animate-[ouro-composer-fade-in_var(--ouro-duration-fast)_ease_both]";

/**
 * A message's buttons. Under the message, in a narrow dock, they shift back by a button's padding, so the first label
 * lines up with the message's text.
 *
 * @internal
 */
const actionsClass = "flex flex-wrap items-center gap-1 @max-sm:-ms-3 @max-sm:sm:-ms-2.5";

/**
 * The message in full, as the person wrote it, line breaks kept.
 *
 * @internal
 */
const textClass = "m-0 min-w-0 whitespace-pre-wrap text-foreground [overflow-wrap:anywhere]";

/**
 * QueueDock's agent side, declared with Ouro AX's `defineComponentAx`. An agent may read what the person has queued
 * for it, in order. Edit, Send now and Remove are the person's: an agent never changes what the person lined up, so no
 * agent door offers them.
 *
 * @example
 * queueDockAx.actions.map((action) => action.id); // ["edit", "send-now", "remove"]
 * @claim "Edit, Send now and Remove are the person's" registry/ouro/components/ouro/queue-dock/queue-dock.test.tsx verify:testExists(registry/ouro/components/ouro/queue-dock/queue-dock.test.tsx::QueueDock > declares edit, send now and remove the person's, each on the button that does it)
 */
const queueDockAx = defineComponentAx({
  component: "QueueDock",
  reads: [
    {
      id: "queue",
      summary: "The messages the person has queued for the agent, in the order they will be sent.",
      fields: ["id", "text"],
      consent: "none",
      notSpeech: "The person typed these messages to the agent, which is who they are for.",
    },
  ],
  actions: [
    { id: "edit", summary: "Take a queued message back to edit it.", effect: "private", personOnly: "You can't change what the person queued; only they can." },
    { id: "send-now", summary: "Send a queued message now, without waiting.", effect: "private", personOnly: "You can't change what the person queued; only they can." },
    { id: "remove", summary: "Take a message out of the queue.", effect: "private", personOnly: "You can't change what the person queued; only they can." },
  ],
});
