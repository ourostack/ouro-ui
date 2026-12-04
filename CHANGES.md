# Changes in this release

- Added: [MessageList's `stay()` action stops a list at its end following new messages and holds it where it is until the reader scrolls, as a list opened at an earlier message is held](registry/ouro/components/ouro/message/message-list.test.tsx "verify:testExists(registry/ouro/components/ouro/message/message-list.test.tsx::MessageList > stays where it is at its end, not following new messages, until the reader scrolls)"). For a host that opened the list at a message whose followers are still coming (a list at its end carried that message off screen as they arrived).
- New: Resizable takes holdFirst. The first panel keeps its width when the group grows or shrinks, and still has it after a narrow round trip clamps it. A pointer release blurs the handle.
