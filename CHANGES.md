# Changes in this release

- Fixed: a MessageList no longer spreads its messages as if the reader had flung it when code jumps it by its height or more (a link to an old message, an app's scrollIntoView) while the keys lead its scrolling, and a scroll whose scrollend WebKit sent first no longer leaves the list waiting a second for a scroll to end.
