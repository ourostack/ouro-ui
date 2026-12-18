ceiling-raise: home CSS, gzip bytes +42 The glass toolbar's two token fallbacks add utility classes: 62,453 bytes as CI job 153699211274 measured, 42 over the 62,411 ceiling.[^css]
ceiling-raise: nautilus CSS, gzip bytes +42 The same classes, on the nautilus page: 62,453 bytes as CI job 153699211274 measured, 42 over the 62,411 ceiling.[^css]

ceiling-raise: dashboard-page JavaScript +27 The segmented control's and the button's glass classes ship in this page's script: 95,674 bytes as CI job 153699210221 measured, 27 over the 95,647 ceiling.[^js]
ceiling-raise: list-detail-page JavaScript +27 The same classes, on the list-detail page: 94,980 bytes as CI job 153699210221 measured, 27 over the 94,953 ceiling.[^js]
ceiling-raise: settings-page JavaScript +30 The same classes, on the settings page: 114,874 bytes as CI job 153699210221 measured, 30 over the 114,844 ceiling.[^js]

ceiling-raise: docs-demo CSS, gzip bytes +54 The same classes, on the docs-demo page: 66,422 bytes as CI job 153699212014 measured, 54 over the 66,368 ceiling.[^e2e]
ceiling-raise: composed-surface CSS, gzip bytes +45 The same classes, on the composed-surface page: 44,578 bytes as CI job 153699212014 measured, 45 over the 44,533 ceiling.[^e2e]

[^css]: https://github.com/ourostack/ouro-ui/actions/runs/49875952711/job/153699211274 verify:fileLine(registry/ouro/components/ouro/button/button.tsx, /--ouro-glass-button-active-bg/)
[^js]: https://github.com/ourostack/ouro-ui/actions/runs/49875952711/job/153699210221 verify:fileLine(registry/ouro/components/ouro/segmented-control/segmented-control-styles.ts, /--ouro-glass-segmented-bg/)
[^e2e]: https://github.com/ourostack/ouro-ui/actions/runs/49875952711/job/153699212014 verify:fileLine(registry/ouro/components/ouro/button/button.tsx, /--ouro-glass-button-active-bg/)
