"use client";

import { createContext, useContext } from "react";

/** What a MessageList writes on each row's root: the first render's attributes, in the form a root takes as props. */
export interface MessageListItemProps {
  /** Marks the root as one of the list's messages. */
  "data-ouro-message-list-item": "";
  tabIndex: -1;
  "data-ouro-control": "message-list";
  "data-ouro-part": "item";
  /** Where the row sits among all the list's messages, counted from 1. */
  "aria-posinset": number;
  /** How many messages the list holds. */
  "aria-setsize": number;
}

/** What a MessageList gives each row of its own that is no `Message`: the props `useMessageListItem` returns. */
export const MessageListItemContext = createContext<MessageListItemProps | null>(null);

/**
 * The props a MessageList puts on a row's root, for an app's own message component to spread on its root element, so the row
 * has its `tabindex`, `data-ouro-control`, `data-ouro-part`, `aria-posinset` and `aria-setsize` in its first render, as a
 * `Message` has, and the list writes nothing after it mounts. It also marks the root `data-ouro-message-list-item`. Outside a
 * MessageList it returns `undefined`, so spreading it adds nothing.
 *
 * Use it in each row component a MessageList holds; a plain element marked `data-ouro-message-list-item` still works, and
 * the list adds the attributes after it mounts.
 *
 * @example
 * function Post({ post }: { post: PostData }) {
 *   const item = useMessageListItem();
 *   return <article {...item} id={post.id} data-role={post.mine ? "user" : "assistant"}>{post.text}</article>;
 * }
 */
export function useMessageListItem(): MessageListItemProps | undefined {
  return useContext(MessageListItemContext) ?? undefined;
}
