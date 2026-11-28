# Changes in this release

- The message arrival motion test captures the entering state before releasing the animation.
- Ouro check: [finds scroll content cut off mid-surface and large panes split by a line, by nothing, or by an interrupted surface step](test/check-design-in-page.test.ts "verify:testExists(test/check-design-in-page.test.ts::findDesignIssues: cut-off-edge > finds a scroll list whose rows disappear into the same surface before the window edge) verify:testExists(test/check-design-in-page.test.ts::findDesignIssues: pane-edge > finds adjoining large panes split by a line or by no surface step) verify:testExists(test/check-design-in-page.test.ts::findDesignIssues: pane-edge > finds a narrow notch in a pane boundary without mistaking a full-width row for one)").
- Composer [starts an expansion at its current height after the text rewraps](registry/ouro/components/ouro/composer/composer.test.tsx "verify:testExists(registry/ouro/components/ouro/composer/composer.test.tsx::Composer expanded motion > starts an expansion by %s at the current height after the text rewraps)").
- Changed: ScrollArea and MessageList use the muted surface on a page, with a contrasting message bubble; Table stripes and sticky headers and TimeGrid labels follow the surface.
- Changed: A scrolling ToggleGroup and a table inside a message bubble use a distinct surface where their content is clipped.
- Changed: Scrollers and sticky headers fall back to their local muted surface when `--ouro-scroller-surface` is unset, including in nested themes.
- Changed: Message metadata and thread links remain readable on tinted lists, and Sidebar and ThreadRail keep distinct surfaces when theme tokens coincide.
- Changed: Plain actions, soft badges and quiet labels stay readable on tinted scrollers; ThreadLayout insets the conversation beside an open rail on wide layouts.
- Sidebar: [uses an accent-surface column and page-coloured controls instead of a dividing line](registry/ouro/components/ouro/sidebar/sidebar.test.tsx "verify:testExists(registry/ouro/components/ouro/sidebar/sidebar.test.tsx::Sidebar > uses a surface step, not a line, beside the page and at its scrolling edges)").
- Changed: ThreadRail separates the conversation with a surface step instead of a line, and EmojiPicker's scrolling grid has its own surface.
