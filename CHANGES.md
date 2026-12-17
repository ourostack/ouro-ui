# Changes in this release

- Fixed: [MessageList keeps the place stay() holds when it moves the view to hold the reader's message](registry/ouro/components/ouro/message/message-list.test.tsx "verify:testExists(registry/ouro/components/ouro/message/message-list.test.tsx::MessageList > keeps stay() after a message above the reader changes height, so messages that come are not followed)"), so a downstream app's unread line is not carried off screen when a burst of messages lands.
