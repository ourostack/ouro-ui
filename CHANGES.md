# Changes in this release

- Fixed: the install test's tag lookup is tried again, and logged, when GitHub answers it with an error.
- Fixed: [a conversation list keeps the rows in view exactly where they are when a section and its row join above them](registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx "verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx::ConversationList windowing > holds the rows in view to the pixel when a section and its row join above them, with rows of mixed heights not yet measured)"), because a slot not yet measured is estimated at a whole pixel, so the scroll that holds the view matches the layout shift.
