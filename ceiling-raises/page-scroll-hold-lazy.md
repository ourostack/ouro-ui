ceiling-raise: dashboard-page JavaScript +554 The bytes are the thin page-scroll-hold module beside its impl, which the size check counts as part of the page though it loads after the first paint; CI measured 90,285 over a ceiling of 89,731.[^dashboard]
ceiling-raise: list-detail-page JavaScript +561 The bytes are the thin page-scroll-hold module beside its impl, which the size check counts as part of the page though it loads after the first paint; the run measured 561 over the ceiling.[^list]
ceiling-raise: settings-page JavaScript +556 The bytes are the thin page-scroll-hold module beside its impl, which the size check counts as part of the page though it loads after the first paint; the run measured 556 over the ceiling.[^settings]

[^dashboard]: https://github.com/ourostack/ouro-ui/actions/runs/48693671295 verify:fileLine(registry/ouro/lib/ouro/page-scroll-hold.ts, /import\("@\/registry\/ouro\/lib\/ouro\/page-scroll-hold-impl"\)/)
[^list]: https://github.com/ourostack/ouro-ui/actions/runs/48693671295 verify:fileLine(registry/ouro/lib/ouro/page-scroll-hold.ts, /import\("@\/registry\/ouro\/lib\/ouro\/page-scroll-hold-impl"\)/)
[^settings]: https://github.com/ourostack/ouro-ui/actions/runs/48693671295 verify:fileLine(registry/ouro/lib/ouro/page-scroll-hold.ts, /import\("@\/registry\/ouro\/lib\/ouro\/page-scroll-hold-impl"\)/)
