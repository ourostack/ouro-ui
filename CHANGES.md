# Changes in this release

- Fixed: a focused control's ring is no longer cut by its container: a plain Card no longer clips, and QueueDock's list and ToggleGroup's `overflow="scroll"` row leave room for the ring.
- New: Ouro check can focus controls as a keyboard does and report a focus ring that an overflow-hidden or rounded container, or the control's own clip-path, cuts, as `ring-nest`.
