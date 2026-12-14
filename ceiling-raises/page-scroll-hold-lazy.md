ceiling-raise: dashboard-page JavaScript +388 The bytes are the thin page-scroll-hold module beside its impl, which the size check counts as part of the page though it loads after the first paint; CI measured 93,088.[^dashboard]
ceiling-raise: list-detail-page JavaScript +518 The same thin module beside its impl; CI measured 92,472.[^list]
ceiling-raise: settings-page JavaScript +493 The same thin module beside its impl; CI measured 111,876.[^settings]

[^dashboard]: https://github.com/ourostack/ouro-ui/actions/runs/49376052360/job/151969984326 verify:fileLine(registry/ouro/lib/ouro/page-scroll-hold.ts, /import\("@\/registry\/ouro\/lib\/ouro\/page-scroll-hold-impl"\)/) verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/49376052360/job/151969984326)
[^list]: https://github.com/ourostack/ouro-ui/actions/runs/49376052360/job/151969984326 verify:fileLine(registry/ouro/lib/ouro/page-scroll-hold.ts, /import\("@\/registry\/ouro\/lib\/ouro\/page-scroll-hold-impl"\)/) verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/49376052360/job/151969984326)
[^settings]: https://github.com/ourostack/ouro-ui/actions/runs/49376052360/job/151969984326 verify:fileLine(registry/ouro/lib/ouro/page-scroll-hold.ts, /import\("@\/registry\/ouro\/lib\/ouro\/page-scroll-hold-impl"\)/) verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/49376052360/job/151969984326)
