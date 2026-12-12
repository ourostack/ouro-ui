ceiling-raise: home CSS, gzip bytes +51 The glass toolbar's two token fallbacks add utility classes; CI measured this growth over the base.[^css]
ceiling-raise: nautilus CSS, gzip bytes +51 The same classes, on the nautilus page, which loads the same stylesheet.[^css]
ceiling-raise: docs-shell CSS, gzip bytes +52 The same classes, on the docs-shell page; CI measured it over the ceiling.[^css]

ceiling-raise: dashboard-page JavaScript +31 The segmented control's and the button's glass classes ship in this page's script; CI measured this growth over the base.[^js]
ceiling-raise: list-detail-page JavaScript +30 The same classes, on the list-detail page.[^js]
ceiling-raise: settings-page JavaScript +33 The same classes, on the settings page.[^js]

ceiling-raise: docs-demo CSS, gzip bytes +61 The same classes, on the docs-demo page; CI measured it over the ceiling.[^e2e]
ceiling-raise: composed-surface CSS, gzip bytes +52 The same classes, on the composed-surface page; CI measured it over the ceiling.[^e2e]
ceiling-raise: home initial JavaScript, gzip bytes +29 The same classes ship in the home page's first script; CI measured this growth over the base.[^e2e]
ceiling-raise: nautilus initial JavaScript, gzip bytes +29 The same classes, on the nautilus page, which loads the same script.[^e2e]

[^css]: https://github.com/ourostack/ouro-ui/actions/runs/48911696073/job/150431273401 verify:fileLine(registry/ouro/components/ouro/button/button.tsx, /--ouro-glass-button-active-bg/)
[^js]: https://github.com/ourostack/ouro-ui/actions/runs/48911696073/job/150431273403 verify:fileLine(registry/ouro/components/ouro/segmented-control/segmented-control-styles.ts, /--ouro-glass-segmented-bg/)
[^e2e]: https://github.com/ourostack/ouro-ui/actions/runs/48919277126/job/150460996383 verify:fileLine(registry/ouro/components/ouro/button/button.tsx, /--ouro-glass-button-active-bg/)
