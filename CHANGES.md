# Changes in this release

- Command: the list refits its last whole-row cut when a heading or row changes height after it was cut, such as when a font arrives.
- Fixed: [MessageList keeps a trailing message springing on pointer or programmatic focus](registry/ouro/components/ouro/message/message-list.springs.test.tsx "verify:testExists(registry/ouro/components/ouro/message/message-list.springs.test.tsx::MessageList springs > keeps a trailing message springing on pointer or programmatic focus even after keyboard navigation)") so only keyboard focus lands a message at once.
