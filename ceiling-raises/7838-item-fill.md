ceiling-raise: home CSS, gzip bytes +1749 The rules that recolour what stands on a filled row, and its edges under a pointer, join the stylesheet: 65,376 bytes, 1,741 over main built the same way, and 8 spare.[^job]
ceiling-raise: nautilus CSS, gzip bytes +1749 The same stylesheet, which this page shares with the home page: 65,376 bytes, 1,741 over main, and 8 spare.[^job]
ceiling-raise: docs CSS, gzip bytes +2495 The same rules in the stylesheet every docs page shares: 72,034 bytes, 2,487 over main, and 8 spare.[^job]
ceiling-raise: docs-demo CSS, gzip bytes +2732 The same rules on a page that draws the demo: 74,908 bytes, 2,724 over main, and 8 spare.[^job]

[^job]: Both built and measured with scripts/size-budget.mjs. CI measured the commit before the last merge within 70 bytes of these: https://github.com/ourostack/ouro-ui/actions/runs/53331753877/job/165169010835 verify:fileLine(registry/ouro/theme/ouro-base.css, /@utility ouro-fill \{/)
