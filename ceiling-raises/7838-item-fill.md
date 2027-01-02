ceiling-raise: home CSS, gzip bytes +1690 The rules that recolour what stands on a filled row, and its edges under a pointer, join the stylesheet: 65,317 bytes, 1,682 over main built the same way, and 8 spare.[^job]
ceiling-raise: nautilus CSS, gzip bytes +1690 The same stylesheet, which this page shares with the home page: 65,317 bytes, 1,682 over main, and 8 spare.[^job]
ceiling-raise: docs CSS, gzip bytes +2362 The same rules in the stylesheet every docs page shares: 71,901 bytes, 2,354 over main, and 8 spare.[^job]
ceiling-raise: docs-demo CSS, gzip bytes +2658 The same rules on a page that draws the demo: 74,834 bytes, 2,650 over main, and 8 spare.[^job]

[^job]: Both built and measured with scripts/size-budget.mjs. CI measured the commit before the last merge within 75 bytes of these: https://github.com/ourostack/ouro-ui/actions/runs/53331753877/job/165169010835 verify:fileLine(registry/ouro/theme/ouro-base.css, /@utility ouro-fill \{/)
