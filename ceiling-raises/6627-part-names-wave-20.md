ceiling-raise: dashboard-page JavaScript +69 Part names (`data-slot` attributes) added to ImageField, PaneHeader, Table and Toaster (#2323); CI measured 95,745 bytes over the ceiling of 95,676.[^js]
ceiling-raise: home CSS, gzip bytes +31 PaneHeader's prefixed `[data-slot=pane-header-pill]` and `[data-slot=pane-header-actions]` CSS selectors (#2323); CI measured 62,454 bytes over the ceiling of 62,423.[^css]
ceiling-raise: nautilus CSS, gzip bytes +31 The same stylesheet, on the nautilus page.[^css]
ceiling-raise: docs-demo CSS, gzip bytes +16 The same PaneHeader part-name selectors in the docs-demo stylesheet; CI measured 66,586 bytes over the ceiling of 66,570.[^demo]

[^js]: https://github.com/ourostack/ouro-ui/actions/runs/49951979546/job/153976896805 verify:fileLine(scripts/part-names-baseline.json, /"pane-header"/)
[^css]: https://github.com/ourostack/ouro-ui/actions/runs/49951979546/job/153976897055 verify:fileLine(registry/ouro/components/ouro/pane-header/pane-header.tsx, /pane-header-pill/)
[^demo]: https://github.com/ourostack/ouro-ui/actions/runs/49951979546/job/153976897227 verify:fileLine(registry/ouro/components/ouro/pane-header/pane-header.tsx, /pane-header-actions/)
