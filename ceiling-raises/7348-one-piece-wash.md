ceiling-raise: composed-surface CSS, gzip bytes +117 A borderless control paints its hover and press wash in one piece, so no line shows at its edge while it is pressed; CI measured 45,096 bytes on main and 45,205 here.[^wash]
ceiling-raise: docs-shell CSS, gzip bytes +101 A borderless control paints its hover and press wash in one piece, so no line shows at its edge while it is pressed; CI measured 33,682 bytes on main and 33,775 here.[^wash]
ceiling-raise: dashboard-page CSS, gzip bytes +55 A borderless control paints its hover and press wash in one piece, so no line shows at its edge while it is pressed; CI measured 11,339 bytes on main and 11,386 here.[^pages]
ceiling-raise: list-detail-page CSS, gzip bytes +41 A borderless control paints its hover and press wash in one piece, so no line shows at its edge while it is pressed; CI measured 10,892 bytes on main and 10,925 here.[^pages]

[^wash]: https://github.com/ourostack/ouro-ui/actions/runs/52209866728/job/161451443731 verify:fileLine(registry/ouro/theme/ouro-base.css, /--ouro-wash-clip: border-box;/)
[^pages]: https://github.com/ourostack/ouro-ui/actions/runs/52673168668/job/163010823956 verify:fileLine(registry/ouro/theme/ouro-base.css, /--ouro-wash-clip: border-box;/)
