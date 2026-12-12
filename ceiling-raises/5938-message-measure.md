ceiling-raise: home CSS, gzip bytes +160 Message's chat bubbles even their inset around a framed block at either end and widen to the measure around code or a table, Message reads `--ouro-message-measure` and `--ouro-post-measure`, and a post's subject balances its lines and steps up a size on touch (#5938): 62,042 bytes as CI measured this pull request's tree, 160 over the ceiling of 61,882.[^css]

ceiling-raise: nautilus CSS, gzip bytes +160 The same Message rules, on the nautilus page: 62,042 bytes in the same run, 160 over the ceiling of 61,882.[^css]

ceiling-raise: docs-demo CSS, gzip bytes +198 The same Message rules, in the docs demos' shared stylesheet: 65,681 bytes as CI measured this pull request's tree merged with main, 198 over the ceiling of 65,483 that main's own raises give it.[^e2e]

ceiling-raise: home initial JavaScript, gzip bytes +134 The class strings that carry those rules in Message's code: 298,713 bytes as CI measured this pull request's tree, 134 over the ceiling of 298,579.[^e2e]

ceiling-raise: nautilus initial JavaScript, gzip bytes +134 The same class strings, on the nautilus page: 298,713 bytes in the same run, 134 over the ceiling of 298,579.[^e2e]

[^css]: https://github.com/ourostack/ouro-ui/actions/runs/48998817691/job/150710734355 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/48998817691/job/150710734355) verify:fileLine(registry/ouro/components/ouro/message/message.tsx, /const framedEdgeClass =/)

[^e2e]: https://github.com/ourostack/ouro-ui/actions/runs/49000861293/job/150720863175 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/49000861293/job/150720863175) verify:fileLine(registry/ouro/components/ouro/message/message.tsx, /const wideBubbleClass = "has-\[\[data-ouro=code-block\],\[data-ouro=table\]\]:w-full"/)
