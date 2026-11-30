# Changes in this release

- Fixed: [MessageList draws a reader's scroll in view-sized steps](registry/ouro/components/ouro/message/message-list.far-jump.test.tsx "verify:testExists(registry/ouro/components/ouro/message/message-list.far-jump.test.tsx::draws a reader's scroll that leaves a drawn row in view as the view first, then the overscan)"): when a wheel or drag leaves a drawn row in view, the measured rows it exposes past the view draw a view's height a frame, not all in one commit, so a long scroll no longer stalls on one large draw.
- Fixed: a message list keeps the reader's place when a message above them is deleted in the same frame as a scroll of the view's height or more that the list has not heard of yet.
