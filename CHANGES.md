# Changes in this release

- Fixed: ConversationList's preview carries its whole text in a `title` when the preview (or draft) is text, so a cut preview stays readable and Ouro check's clipped-text rule finds it told ([test](registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx "verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.test.tsx::ConversationList > carries a text preview's whole text, and a text draft's with its label, in a title)")).
