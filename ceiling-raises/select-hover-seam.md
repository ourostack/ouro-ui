ceiling-raise: settings-page JavaScript +10 The bytes are the Select trigger's hover border, now one theme variable that is opaque so the squircle corner has no seam; CI measured exactly this growth over the base.[^settings]
ceiling-raise: docs-demo CSS, gzip bytes +44 The bytes are the Select hover-seam fix: its theme-variable declarations and the utility rule that reads them, as CI measured on the docs-demo page.[^docs]
ceiling-raise: composed-surface CSS, gzip bytes +25 The same Select hover-seam fix, measured on the composed-surface page, where it tips the ceiling by this much.[^composed]

[^settings]: https://github.com/ourostack/ouro-ui/actions/runs/48148680509 verify:fileLine(registry/ouro/components/ouro/select/select-styles.ts, /border-\(--ouro-ring-hover\)/)
[^docs]: https://github.com/ourostack/ouro-ui/actions/runs/48148680509 verify:fileLine(registry/ouro/theme/ouro-base.css, /--ouro-ring-hover:/)
[^composed]: https://github.com/ourostack/ouro-ui/actions/runs/48148680509 verify:fileLine(registry/ouro/components/ouro/select/native-select.tsx, /border-\(--ouro-ring-hover\)/)
