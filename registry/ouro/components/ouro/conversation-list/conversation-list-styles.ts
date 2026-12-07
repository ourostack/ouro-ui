export { CONVERSATION_ROW_HEIGHT, CONVERSATION_ROW_HEIGHT_TIGHT };
export type { ConversationListLines };

/** How many lines a row draws: the name and title, and with a preview, the message's own line. */
type ConversationListLines = "two-line" | "three-line";
/** A row's height in pixels, by its lines: what a list takes its rows to be before it measures them. */
const CONVERSATION_ROW_HEIGHT: Readonly<Record<ConversationListLines, number>> = Object.freeze({ "two-line": 58, "three-line": 80 });
/** A row's height in pixels with `spacing="tight"`, by its lines. */
const CONVERSATION_ROW_HEIGHT_TIGHT: Readonly<Record<ConversationListLines, number>> = Object.freeze({ "two-line": 56, "three-line": 76 });
