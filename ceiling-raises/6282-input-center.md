ceiling-raise: list-detail-page JavaScript +343 Measure each font once and set one padding pair. Run 50250142390 measured 95,875 against 95,532 on 9f67b6723f.[^input]
ceiling-raise: settings-page JavaScript +301 The same centering helper measured 115,986 against 115,685.[^input]
ceiling-raise: home CSS, gzip bytes +22 The input-only padding rule measured 62,897 against 62,875.[^input]
ceiling-raise: nautilus CSS, gzip bytes +22 Nautilus loads the same voyage stylesheet as Home.[^input]
ceiling-raise: docs CSS, gzip bytes +19 The index previews the fields. Its stylesheet measured 64,684 against 64,665.[^input]
ceiling-raise: docs-shell CSS, gzip bytes +22 The shared input rule measured 33,450 against 33,428 in the docs shell.[^input]
ceiling-raise: docs-demo CSS, gzip bytes +18 The demo stylesheet measured 67,307 against 67,289.[^input]
ceiling-raise: composed-surface CSS, gzip bytes +22 The shared input rule measured 44,875 against 44,853 on this page.[^input]

[^input]: registry/ouro/lib/ouro/input-center.ts; registry/ouro/theme/ouro-base.css verify:fileLine(registry/ouro/theme/ouro-base.css, /padding-block: var\(--ouro-input-py, 0\)/) verify:testExists(registry/ouro/lib/ouro/input-center.test.ts::centerInput > pads the bottom for low text and the top for high text, leaves centred fonts alone, and caches per font)
