ceiling-raise: dashboard-page JavaScript +36 The bytes keep a tooltip that is fading out among the tooltips one opening elsewhere closes at once, so two are never painted together; CI measured 95,332 over a ceiling of 95,296.[^fade]
ceiling-raise: list-detail-page JavaScript +20 The same; CI measured 94,837 over a ceiling of 94,817.[^fade]
ceiling-raise: settings-page JavaScript +23 The same; CI measured 114,712 over a ceiling of 114,689.[^fade]

[^fade]: registry/ouro/components/ouro/tooltip/tooltip.tsx verify:fileLine(registry/ouro/components/ouro/tooltip/tooltip.tsx, /onClosed=\{\(\) => shown\.closers\.delete\(closeNow\)\}/) verify:testExists(registry/ouro/components/ouro/tooltip/tooltip.test.tsx::Tooltip delay group > closes one still fading out as a neighbour opens, so no two are painted at once, in %s)
