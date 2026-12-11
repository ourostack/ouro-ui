ceiling-raise: home CSS, gzip bytes +187 Message's chat bubbles even their inset around a framed block at either end and widen to the measure around code or a table, Message reads `--ouro-message-measure` and `--ouro-post-measure`, and a post's subject balances its lines and steps up a size on touch (#5938): 61,850 bytes as CI measured this pull request's tree, 187 over the ceiling of 61,663.[^css]

ceiling-raise: nautilus CSS, gzip bytes +187 The same Message rules, on the nautilus page: 61,850 bytes in the same run, 187 over the ceiling of 61,663.[^css]

ceiling-raise: docs-demo CSS, gzip bytes +186 The same Message rules, in the docs demos' shared stylesheet: 65,509 bytes as CI measured this pull request's tree merged with main, 186 over the ceiling of 65,323 that main's own raises give it.[^demo]

ceiling-raise: home initial JavaScript, gzip bytes +132 The class strings that carry those rules in Message's code: 298,337 bytes as CI measured this pull request's tree, 132 over the ceiling of 298,205.[^e2e]

ceiling-raise: nautilus initial JavaScript, gzip bytes +132 The same class strings, on the nautilus page: 298,337 bytes in the same run, 132 over the ceiling of 298,205.[^e2e]

[^css]: https://github.com/ourostack/ouro-ui/actions/runs/48882334151/job/150332301653 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/48882334151/job/150332301653) verify:fileLine(registry/ouro/components/ouro/message/message.tsx, /const framedEdgeClass =/)

[^e2e]: https://github.com/ourostack/ouro-ui/actions/runs/48882334151/job/150341608846 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/48882334151/job/150341608846) verify:fileLine(registry/ouro/components/ouro/message/message.tsx, /const wideBubbleClass = "has-\[\[data-ouro=code-block\],\[data-ouro=table\]\]:w-full"/)

[^demo]: https://github.com/ourostack/ouro-ui/actions/runs/48889250163/job/150357682317 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/48889250163/job/150357682317) verify:fileLine(registry/ouro/components/ouro/message/message.tsx, /const framedEdgeClass =/)
