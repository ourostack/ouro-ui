ceiling-raise: home CSS, gzip bytes +19 Message text sets on a whole-pixel line height on a fine pointer (#5813): 61,668 bytes as CI measured this pull request's tree, 19 over the ceiling of 61,649.[^home]

ceiling-raise: nautilus CSS, gzip bytes +19 The same line height change, on the nautilus page: 61,668 bytes in the same run, 19 over the ceiling of 61,649.[^home]

ceiling-raise: docs-demo CSS, gzip bytes +17 The same line height change, on the docs-demo page: 65,319 bytes in the same run, 17 over the ceiling of 65,302.[^e2e]

ceiling-raise: home initial JavaScript, gzip bytes +8 The fine-pointer line height class string in Message: 298,213 bytes in the same run, 8 over the ceiling of 298,205.[^e2e]

ceiling-raise: nautilus initial JavaScript, gzip bytes +8 The same class string, on the nautilus page: 298,213 bytes in the same run, 8 over the ceiling of 298,205.[^e2e]

[^home]: https://github.com/ourostack/ouro-ui/actions/runs/48754009292/job/149877104058 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/48754009292/job/149877104058) verify:fileLine(registry/ouro/components/ouro/markdown/markdown-styles.ts, /pointer-fine:leading-5\.5/)

[^e2e]: https://github.com/ourostack/ouro-ui/actions/runs/48770298604/job/149934656266 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/48770298604/job/149934656266) verify:fileLine(registry/ouro/components/ouro/message/message.tsx, /pointer-fine:leading-5\.5/)
