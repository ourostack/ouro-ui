ceiling-raise: home CSS, gzip bytes +22 PaneHeader's prefixed `[data-slot=pane-header-pill]` and `[data-slot=pane-header-actions]` selectors (#2323); CI measured 63,011 bytes over the ceiling of 62,989.[^css]
ceiling-raise: nautilus CSS, gzip bytes +22 The same stylesheet, on the nautilus page.[^css]
ceiling-raise: docs CSS, gzip bytes +4 The same selectors in the docs stylesheet; CI measured 65,158 bytes over the ceiling of 65,154.[^css]

[^css]: https://github.com/ourostack/ouro-ui/actions/runs/51139696212/job/157932502905 verify:fileLine(registry/ouro/components/ouro/pane-header/pane-header.tsx, /pane-header-pill/)
