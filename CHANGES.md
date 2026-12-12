# Changes in this release

- Fixed: [MessageList moves the whole conversation on a push past either end](registry/ouro/components/ouro/message/message-list.springs.test.tsx "verify:testExists(registry/ouro/components/ouro/message/message-list.springs.test.tsx::MessageList springs > moves a conversation shorter than the list as one on a push, so no message runs into the next)"), each message trailing it a little, as a phone's rubber band moves the whole list, so the messages near the pointer no longer run into the ones farther from it.
