# Changes in this release

- New: PaneHeader `floating` shows the title and controls in one glass pill and the actions in another, as a chat's header does.
- New: Toolbar `menu` keeps the More button in the row at any width and lists those entries after the controls that do not fit, so a pane's rarer actions stay reachable.
- Changed: PaneHeader `floating` lets its pills shrink, the title pill first, so a Toolbar in `actions` moves controls into More instead of the pill being clipped.
- Use `announceUpdated` after restart for a self-dismissing toast, with optional What's new; keep installed status inline in About or settings, and use UpdateChit when an update is ready.
- Keep updates outside modals: UpdateSurface and UpdateChit development messages point to a non-blocking surface; prominent installed status falls back to inline.
- Draw toast shadows on a separate plane to keep native and fallback squircle surfaces consistent.
