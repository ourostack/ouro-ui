# Changes in this release

- Fixed: [MessageList draws an arriving message at once, without an entrance animation](registry/ouro/components/ouro/message/message-list.arrival.test.tsx "verify:testExists(registry/ouro/components/ouro/message/message-list.arrival.test.tsx::MessageList arrival > draws an arriving message at once while the reader types, motion %s)").
- Perf: `MessageList` defers pinned single user tail-append `windowSync` and unfocused `aria-setsize` rewrites until after paint while keeping rapid sends mounted, and fast-paths single tail-append slot marks, keyboard marks, and user-message announcement tracking.
