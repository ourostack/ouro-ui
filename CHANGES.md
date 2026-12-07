# Changes in this release

- Changed: ConversationList's `icon` (a mark before the title) is now `status`, drawn beside the time at the row's end, so every row's title starts at the same left edge whether or not it is pinned or muted ([test](registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx "verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx::ConversationList > shows a status mark beside the time in the muted color, so every title starts at the same left edge)")).
