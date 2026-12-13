# Changes in this release

- Fixed: typing in an editable control inside a keyboard-scrollable container no longer schedules a fresh observation of the container's children while typing.
- Fixed: [ScrollArea skips focusable queries on scroll, deduplicates overflow writes, and pauses ResizeObserver updates while inert or resizing](registry/ouro/components/ouro/scroll-area/scroll-area.test.tsx "verify:testExists(registry/ouro/components/ouro/scroll-area/scroll-area.test.tsx::ScrollArea > pauses overflow and focusable updates while inert or resizing and flushes once when released)"), flushing once on reveal or drag drop so scrolling and split-pane drags avoid per-frame layout reads and style writes.
