# Changes in this release

- Fixed: ConversationFind: [the count's words fill the box kept for them, ending at its end, so their own box stays put as they change](registry/ouro/components/ouro/conversation-find/conversation-find.test.tsx "verify:testExists(registry/ouro/components/ouro/conversation-find/conversation-find.test.tsx::ConversationFind > keeps the find box's width while what it says changes: no match, a match, another of more, and a count more history may add to)"), where it used to shrink and grow around them.
