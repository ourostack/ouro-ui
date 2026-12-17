ceiling-raise: dashboard-page JavaScript +76 ScrollArea keeps the overflow markers it set while display:none collapses its box and skips redundant overflow writes (#6284).[^scroll]

[^scroll]: registry/ouro/components/ouro/scroll-area/scroll-area.test.tsx verify:testExists(registry/ouro/components/ouro/scroll-area/scroll-area.test.tsx::ScrollArea > keeps the overflow markers it set while display:none collapses its box, and returns to them without writing the same values again)
