ceiling-raise: docs initial JavaScript, gzip bytes +103 The Picture page adds its title and description to the list every docs page loads: 168,308 bytes as CI measured, 95 over its base, and 8 spare.[^build]
ceiling-raise: docs CSS, gzip bytes +112 Picture's sizes and its frame add their utility classes to the docs stylesheet: 69,701 bytes as CI measured, 104 over its base, and 8 spare.[^site]
ceiling-raise: docs-demo CSS, gzip bytes +115 The same classes on a page that draws the demo: 72,313 bytes as the same job measured, 107 over what it was allowed, and 8 spare.[^site]
ceiling-raise: list-detail-page CSS +42 The same classes in the kit's stylesheet: 11,918 bytes as CI measured, 34 over its base, and 8 spare.[^patterns]

[^site]: https://github.com/ourostack/ouro-ui/actions/runs/53334569789/job/165178977141 verify:fileLine(registry/ouro/components/ouro/picture/picture.tsx, /export function Picture/)
[^patterns]: https://github.com/ourostack/ouro-ui/actions/runs/53306113711/job/165086119350 verify:fileLine(registry/ouro/components/ouro/picture/picture.tsx, /export function Picture/)
[^build]: https://github.com/ourostack/ouro-ui/actions/runs/53324243493/job/165142795211 verify:fileLine(registry/ouro/components/ouro/picture/picture.tsx, /export function Picture/)
