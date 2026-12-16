ceiling-raise: dashboard-page JavaScript +33 The bytes keep a tooltip that is fading out among the tooltips one opening elsewhere closes at once, so two are never painted together; CI measured 94,848 over a ceiling of 94,815.[^fade]
ceiling-raise: list-detail-page JavaScript +24 The same; CI measured 94,302 over a ceiling of 94,278.[^fade]
ceiling-raise: settings-page JavaScript +22 The same; CI measured 114,155 over a ceiling of 114,133.[^fade]

[^fade]: registry/ouro/components/ouro/tooltip/tooltip.tsx verify:fileLine(registry/ouro/components/ouro/tooltip/tooltip.tsx, /onClosed=\{\(\) => shown\.closers\.delete\(closeNow\)\}/) verify:testExists(registry/ouro/components/ouro/tooltip/tooltip.test.tsx::Tooltip delay group > closes one still fading out as a neighbour opens, so no two are painted at once, in %s)
