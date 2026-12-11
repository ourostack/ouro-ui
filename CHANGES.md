# Changes in this release

- Fixed: [a ConversationList section header keeps `aria-controls` naming its rows' list while the list eases shut, and drops it once the list is hidden](registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx "verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx::ConversationList sections > names a closing section's list from its header until the list leaves the page, and again from the frame it returns)"), so a screen reader is never told that a list still on screen has no header controlling it (#5802).
