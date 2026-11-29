# Changes in this release

- Fixed: [ConversationList observes each row's slot once](registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx "verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx::ConversationList windowing > observes each row's slot once, so a selection change re-measures none of them)"), so a selection change no longer drops every observation and reads every drawn row again.
