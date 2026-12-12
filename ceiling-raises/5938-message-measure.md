ceiling-raise: home CSS, gzip bytes +176 Message's chat bubbles even their inset around a framed block at either end and widen to the measure around code or a table, Message reads `--ouro-message-measure` and `--ouro-post-measure`, and a post's subject balances its lines and steps up a size on touch (#5938): 61,925 bytes as CI measured this pull request's tree, 176 over the ceiling of 61,749.[^css]

ceiling-raise: nautilus CSS, gzip bytes +176 The same Message rules, on the nautilus page: 61,925 bytes in the same run, 176 over the ceiling of 61,749.[^css]

ceiling-raise: docs-demo CSS, gzip bytes +189 The same Message rules, in the docs demos' shared stylesheet: 65,576 bytes as CI measured this pull request's tree merged with main, 189 over the ceiling of 65,387 that main's own raises give it.[^e2e]

ceiling-raise: home initial JavaScript, gzip bytes +70 The class strings that carry those rules in Message's code: 298,547 bytes as CI measured this pull request's tree, 70 over the ceiling of 298,477.[^e2e]

ceiling-raise: nautilus initial JavaScript, gzip bytes +70 The same class strings, on the nautilus page: 298,547 bytes in the same run, 70 over the ceiling of 298,477.[^e2e]

[^css]: https://github.com/ourostack/ouro-ui/actions/runs/48968077368/job/150614013031 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/48968077368/job/150614013031) verify:fileLine(registry/ouro/components/ouro/message/message.tsx, /const framedEdgeClass =/)

[^e2e]: https://github.com/ourostack/ouro-ui/actions/runs/48968077368/job/150614013438 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/48968077368/job/150614013438) verify:fileLine(registry/ouro/components/ouro/message/message.tsx, /const wideBubbleClass = "has-\[\[data-ouro=code-block\],\[data-ouro=table\]\]:w-full"/)
