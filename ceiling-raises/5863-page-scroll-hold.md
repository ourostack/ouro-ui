ceiling-raise: dashboard-page JavaScript +120 The bytes are the page scroll hold's lazy implementation chunk, which the size check counts as part of the page though it loads after the first paint; CI measured 92,922 over a ceiling of 92,802.[^hold]
ceiling-raise: list-detail-page JavaScript +265 The same lazy chunk; CI measured 92,348 over a ceiling of 92,083.[^hold]
ceiling-raise: settings-page JavaScript +277 The same lazy chunk; CI measured 111,759 over a ceiling of 111,482.[^hold]

[^hold]: registry/ouro/lib/ouro/page-scroll-hold.ts verify:fileLine(registry/ouro/lib/ouro/page-scroll-hold.ts, /import\("@\/registry\/ouro\/lib\/ouro\/page-scroll-hold-impl"\)/)
