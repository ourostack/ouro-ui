# Changes in this release

- Fixed: `ResizablePanelGroup` with `holdFirst` keeps the first panel's held pixel width after its `maxSize` is lowered below the held size, and restores it when the group widens again, while a size the person commits (a drag or key press) starts a new held width.
