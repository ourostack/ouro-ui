# Changes in this release

- New: `Avatar` takes `agent` ("as-person" or "own"), a corner sparkle that shows an agent acted and says which kind after the name.
- Fixed: [MessageList rounds a bubble into a run as soon as the message after it becomes continued](registry/ouro/components/ouro/message/message-list.runs.test.tsx "verify:testExists(registry/ouro/components/ouro/message/message-list.runs.test.tsx::Message runs > joins a bubble to the next as soon as that one becomes continued, when only that message renders again)"), even when only that message renders again.
