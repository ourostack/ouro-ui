# Changes in this release

- Fixed: [A ConversationList row's "where" dot is drawn, not text](registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx "verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx::ConversationList > shows where a conversation is after its title, muted, and reads it after the title)"), so the row's visible text matches its accessible name and axe's label-content-name-mismatch finds nothing.
