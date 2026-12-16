# Changes in this release

- Changed: A framed block at the top or bottom of a chat bubble gets its edge gap from a child margin rather than a `:has()` check on the bubble, so the spacing is unchanged and WebKit skips a costly selector.
