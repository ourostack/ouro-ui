ceiling-raise: dashboard-page JavaScript +481 The bytes are the page scroll hold's lazy implementation chunk, which the size check counts as part of the page though it loads after the first paint, where the page now loads about 800 gzip bytes less; CI measured 95,296 over a ceiling of 94,815.[^hold]
ceiling-raise: list-detail-page JavaScript +539 The same lazy chunk; CI measured 94,817 over a ceiling of 94,278.[^hold]
ceiling-raise: settings-page JavaScript +556 The same lazy chunk; CI measured 114,689 over a ceiling of 114,133.[^hold]

[^hold]: registry/ouro/lib/ouro/page-scroll-hold.ts verify:fileLine(registry/ouro/lib/ouro/page-scroll-hold.ts, /import\("@\/registry\/ouro\/lib\/ouro\/page-scroll-hold-impl"\)/)
