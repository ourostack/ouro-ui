# Changes in this release

- Added: [ResizablePanel `instant`](registry/ouro/components/ouro/resizable/resizable.test.tsx "verify:testExists(registry/ouro/components/ouro/resizable/resizable.test.tsx::Resizable layout > hides a panel with no slide when the change is instant)"), so a fold the layout makes (a column that no longer fits) takes effect at once and only a change the person asks for slides.
- Fixed: MessageList reads its scroll position before any scroll listener registered earlier can write style, so it keeps the reader's place in WebKit beside such a listener.
- Fixed: [TimeGrid draws the now line over the selected event](registry/ouro/components/ouro/time-grid/time-grid.test.tsx "verify:testExists(registry/ouro/components/ouro/time-grid/time-grid.test.tsx::TimeGrid > draws the now line over the selected event, so the line stays readable across it)"), so a selected or expanded event no longer hides it while the line shows at both edges.
