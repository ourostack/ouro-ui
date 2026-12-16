ceiling-raise: home CSS, gzip bytes +14 Message text sets on a whole-pixel line height on a fine pointer (#5813): 61,663 bytes as CI measured this pull request's tree, 14 over the ceiling of 61,649.[^home]

ceiling-raise: nautilus CSS, gzip bytes +14 The same line height change, on the nautilus page: 61,663 bytes in the same run, 14 over the ceiling of 61,649.[^home]

ceiling-raise: docs-demo CSS, gzip bytes +14 The same line height change, on the docs-demo page: 65,316 bytes in the same run, 14 over the ceiling of 65,302.[^e2e]

[^home]: https://github.com/ourostack/ouro-ui/actions/runs/48788922815/job/149997029308 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/48788922815/job/149997029308) verify:fileLine(registry/ouro/components/ouro/markdown/markdown-styles.ts, /pointer-fine:leading-5\.5/)

[^e2e]: https://github.com/ourostack/ouro-ui/actions/runs/48788922815/job/149997030457 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/48788922815/job/149997030457) verify:fileLine(registry/ouro/components/ouro/message/message.tsx, /pointer-fine:leading-5\.5/)
