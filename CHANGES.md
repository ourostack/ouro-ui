# Changes in this release

- Fixed: [MessageList keeps a floating `foot`'s room from its first painted frame](registry/ouro/components/ouro/message/message-list.foot.test.tsx "verify:testExists(registry/ouro/components/ouro/message/message-list.foot.test.tsx::MessageList foot > reserves the foot's room in the first painted frame of %s, so nothing moves in the frames after)"), so its messages no longer move up by the composer's height a frame after the list opens.
