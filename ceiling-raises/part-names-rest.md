ceiling-raise: home CSS, gzip bytes +22 PaneHeader's prefixed `[data-slot=pane-header-pill]` and `[data-slot=pane-header-actions]` selectors (#2323); CI measured 63,011 bytes over the ceiling of 62,989.[^css]
ceiling-raise: nautilus CSS, gzip bytes +22 The same stylesheet, on the nautilus page.[^css]
ceiling-raise: docs CSS, gzip bytes +4 The same selectors in the docs stylesheet; CI measured 65,158 bytes over the ceiling of 65,154.[^css]
ceiling-raise: dashboard-page JavaScript +82 The `data-slot` part names this pull request adds to the components the page uses; CI measured 96,668 bytes over the ceiling of 96,586.[^js]
ceiling-raise: list-detail-page JavaScript +186 The same part names; CI measured 96,069 bytes over the ceiling of 95,883.[^js]
ceiling-raise: settings-page JavaScript +73 The same part names; CI measured 116,132 bytes over the ceiling of 116,059.[^js]

[^css]: https://github.com/ourostack/ouro-ui/actions/runs/51139696212/job/157932502905 verify:fileLine(registry/ouro/components/ouro/pane-header/pane-header.tsx, /pane-header-pill/)
[^js]: https://github.com/ourostack/ouro-ui/actions/runs/51145517035/job/157952878130 verify:fileLine(registry/ouro/components/ouro/app-window/app-window.tsx, /data-slot="app-window-bar"/)
