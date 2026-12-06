/** How many lines a row draws: the name and title, and with a preview, the message's own line. */
export type ConversationListLines = "two-line" | "three-line";
/** A row's height in pixels, by its lines: what a list takes its rows to be before it measures them. */
export const CONVERSATION_ROW_HEIGHT: Readonly<Record<ConversationListLines, number>> = Object.freeze({ "two-line": 58, "three-line": 80 });
