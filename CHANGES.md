# Changes in this release

- Fixed: [ConversationList hands the same keys array on when an update leaves the order alone](registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx "verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx::ConversationList keys > builds its index of rows once for updates that keep the order, as a new preview does)"), as a new preview does, so its index and place rebuilds are skipped.
