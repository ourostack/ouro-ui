# Changes in this release

- Fixed: [a pending message keeps its text and pictures as it is sent and gains its actions, menu or reactions](registry/ouro/components/ouro/message/message.test.tsx "verify:testExists(registry/ouro/components/ouro/message/message.test.tsx::Message content identity > keeps a %s message's picture the same element as it is sent and gains its menu)"), where it used to draw them again, so a picture went blank for a moment and a text selection was lost.
