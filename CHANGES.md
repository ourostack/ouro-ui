# Changes in this release

- Fixed: NavigationMenu's panel no longer slides sideways when it opens from closed, which showed on a loaded WebKit as a drift of a few pixels while its size was measured; it still slides when you move from one open panel to another.
- New: `SnapPiP` takes `corners`, the corners it may rest in, so a layout with room in only some of them can say so.
