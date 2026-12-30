ceiling-raise: composed-surface CSS, gzip bytes +117 A borderless control paints its hover and press wash in one piece, so no line shows at its edge while it is pressed; CI measured 45,096 bytes on main and 45,205 here.[^wash]
ceiling-raise: docs-shell CSS, gzip bytes +101 A borderless control paints its hover and press wash in one piece, so no line shows at its edge while it is pressed; CI measured 33,682 bytes on main and 33,775 here.[^wash]
ceiling-raise: dashboard-page CSS +45 A borderless control paints its hover and press wash in one piece, so no line shows at its edge while it is pressed; CI measured 11,814 bytes on main and 11,851 here.[^pages]
ceiling-raise: list-detail-page CSS +55 A borderless control paints its hover and press wash in one piece, so no line shows at its edge while it is pressed; CI measured 11,373 bytes on main and 11,420 here.[^pages]
ceiling-raise: settings-page CSS +45 A borderless control paints its hover and press wash in one piece, so no line shows at its edge while it is pressed; CI measured 15,197 bytes on main and 15,234 here.[^pages]

[^wash]: https://github.com/ourostack/ouro-ui/actions/runs/52209866728/job/161451443731 verify:fileLine(registry/ouro/theme/ouro-base.css, /--ouro-wash-clip: border-box;/)
[^pages]: https://github.com/ourostack/ouro-ui/actions/runs/52826810507/job/163528889549 verify:fileLine(registry/ouro/theme/ouro-base.css, /--ouro-wash-clip: border-box;/)
