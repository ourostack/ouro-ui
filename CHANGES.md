# Changes in this release

- Fixed: MessageList keeps its content whole on browsers that read computed padding in whole pixels, and a scroll that leaves the end by a pixel no longer snaps the list back to the end, so an upward wheel step in a list drawn whole is not undone ([test](registry/ouro/components/ouro/message/message-list.at-bottom.test.tsx "verify:testExists(registry/ouro/components/ouro/message/message-list.at-bottom.test.tsx::does not follow the end for a scroll event that leaves the end by a pixel, so an upward wheel step is not undone)"))
