"use client";

import type { HTMLAttributes, JSX, ReactNode } from "react";
import type { MessageRole } from "@/registry/ouro/components/ouro/message/message";
import { cn } from "@/registry/ouro/lib/ouro/cn";
import { useMessageListItem } from "@/registry/ouro/lib/ouro/message-list-item";

/** `MessageListRow`'s own props; the rest are its root element's (`id`, `className`, ...). */
export interface MessageListRowProps extends Omit<HTMLAttributes<HTMLElement>, "role"> {
  /** Who it's from, as `Message`'s `role` and `MessageList`'s `data-role` take it. */
  role: MessageRole;
  /**
   * Read aloud once the item stops streaming, as `Message`'s own `name` is. Omit it for an item
   * `MessageList` should track for growth but never announce - a thinking step or a tool call,
   * say - instead of giving it a name nothing shows.
   * @claim "track for growth but never announce" registry/ouro/components/ouro/message/message-list-row.test.tsx verify:testExists(registry/ouro/components/ouro/message/message-list-row.test.tsx::MessageListRow > is announced once, by its author and text, only after streaming clears; an item with no author never is)
   */
  author?: string;
  /** Marked `aria-busy`, so `MessageList` tracks it without reading it back until it clears. */
  streaming?: boolean;
  /** The item's own content; its text is what gets read back once it's announced. */
  children: ReactNode;
}

const focusRing = "outline-ring outline-offset-2 focus-visible:outline-2 focus-visible:outline-solid";

/**
 * The headless building block behind `MessageList`'s "your own message components": one item
 * marked `data-ouro-message-list-item` and carrying the list's own `tabindex`, `aria-posinset`,
 * `aria-setsize` and the rest from its first render (via `useMessageListItem()`), so the list
 * tracks its place and its growth the way it does its own `Message`, follows it live without a
 * frame of visual lag, keeps the reader's place among them on a re-key, and announces it once,
 * when `streaming` clears - the same contract `Message` has, without `Message`'s own bubble,
 * avatar or action bar. Use it for a message shape `Message` doesn't fit, such as a system row, a
 * thinking step or a tool call: give it a `role`, and an `author` only for the kind of item a
 * screen reader should hear.
 *
 * Use `Message` instead for a reply that needs its own bubble, avatar or action bar.
 *
 * @group Chat
 * @see https://ui.ouroboros.bot/docs/message-list
 *
 * @example
 * <MessageList label="Team chat" className="flex-1">
 *   {posts.map((post) => (
 *     <MessageListRow key={post.id} id={post.id} role={post.mine ? "user" : "assistant"} author={post.author}>
 *       {post.text}
 *     </MessageListRow>
 *   ))}
 * </MessageList>
 * @example
 * // A thinking step: tracked for growth, never read aloud (no `author`).
 * <MessageListRow role="assistant" streaming={thinking.streaming}>
 *   <ThinkingBlock>{thinking.text}</ThinkingBlock>
 * </MessageListRow>
 * @claim "carrying the list's own `tabindex`, `aria-posinset`," registry/ouro/components/ouro/message/message-list-row.test.tsx verify:testExists(registry/ouro/components/ouro/message/message-list-row.test.tsx::MessageListRow > marks its root for MessageList, with the reader's own role and a streaming item busy)
 * @claim "an `author` only for the kind of item a" registry/ouro/components/ouro/message/message-list-row.test.tsx verify:testExists(registry/ouro/components/ouro/message/message-list-row.test.tsx::MessageListRow > carries no data-ouro-message-author when author is omitted, so MessageList tracks it without announcing it)
 * @claim "announces it once, when `streaming` clears" registry/ouro/components/ouro/message/message-list-row.test.tsx verify:testExists(registry/ouro/components/ouro/message/message-list-row.test.tsx::MessageListRow > is announced once, by its author and text, only after streaming clears; an item with no author never is)
 */
export function MessageListRow({ role, author, streaming, children, className, ...props }: MessageListRowProps): JSX.Element {
  const item = useMessageListItem();
  return (
    <article data-slot="message-list-row" data-ouro-message-list-item="" {...item} {...props} data-role={role} aria-busy={streaming || undefined} className={cn(focusRing, className)}>
      {author !== undefined && <span data-ouro-message-author="">{author}</span>}
      <div data-ouro-message-content="">{children}</div>
    </article>
  );
}
