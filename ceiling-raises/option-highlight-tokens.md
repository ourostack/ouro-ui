ceiling-raise: home CSS, gzip bytes +79 The highlighted option's token fallbacks add utility classes; CI measured this exact growth over the ceiling.[^css]
ceiling-raise: nautilus CSS, gzip bytes +79 The same classes, on the nautilus page, which loads the same stylesheet.[^css]
ceiling-raise: docs-shell CSS, gzip bytes +35 The same classes, on the docs-shell stylesheet, which carries Command.[^css]
ceiling-raise: docs-demo CSS, gzip bytes +75 The same classes, on the docs-demo page; tightened to the exact CI measurement.[^css]
ceiling-raise: composed-surface CSS, gzip bytes +54 The same classes, on the composed-surface page; CI measured it over the ceiling.[^css]

[^css]: registry/ouro/theme/ouro-base.css; registry/ouro/components/ouro/command/command-styles.ts; registry/ouro/components/ouro/combobox/combobox-styles.ts verify:fileLine(registry/ouro/theme/ouro-base.css, /--ouro-option-highlighted-bg/) verify:fileLine(registry/ouro/components/ouro/command/command-styles.ts, /data-highlighted:ouro-option /) verify:fileLine(registry/ouro/components/ouro/combobox/combobox-styles.ts, /data-highlighted:ouro-option-ring/)
