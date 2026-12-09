# Changes in this release

- Fixed: ConversationFind: [the find box keeps its width as the match count's words change, from no match to a match and from one count to the next](registry/ouro/components/ouro/conversation-find/conversation-find.test.tsx "verify:testExists(registry/ouro/components/ouro/conversation-find/conversation-find.test.tsx::ConversationFind > keeps the find box's width while what it says changes: no match, a match, another of more, and a count more history may add to)"), instead of jumping with them.
