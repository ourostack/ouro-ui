# Changes in this release

- Changed: ConversationList keeps the scrolling boxes around it that it found, so a list hidden and shown again by React's `<Activity>` reads no style to find them again ([the test](registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx "verify:testExists(registry/ouro/components/ouro/conversation-list/conversation-list.windowing.test.tsx::ConversationList windowing > reads no style to find the boxes around it again when an Activity hides it and shows it again, and still follows a scroll)")).
- Fixed: a `TextArea` with `autoGrow` starts watching its width in the layout phase, so a `flushSync` inside another `ResizeObserver` callback no longer starts it mid-delivery and raises WebKit's "ResizeObserver loop" error.
