# Changes in this release

- Command: its rows carry their position across the groups and its recents row watches its chips from a ref callback, so opening the palette draws one fewer render.
- Changed: ConversationList no longer re-measures its rows when the open conversation switches to a row that is not rendered or already in view.
