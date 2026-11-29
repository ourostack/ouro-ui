# Changes in this release

- Fixed: [MessageList yields a frame and a task before drawing each chunk of older rows](registry/ouro/components/ouro/message/message-list.windowing.test.tsx "verify:testExists(registry/ouro/components/ouro/message/message-list.windowing.test.tsx::MessageList windowing > yields a frame and a task before each chunk of older rows enters a drawn window)"), so a chunk does not run straight after the preceding commit.
