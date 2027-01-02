ceiling-raise: docs CSS, gzip bytes +440 Screen.Page's bar, refresh button, pull and safe-area margins add classes to the stylesheet every docs page shares: 69,053 bytes as CI measured this pull request, 432 over its base.[^job]
ceiling-raise: docs-demo CSS, gzip bytes +449 The same classes in the docs demos' stylesheet: 71,624 bytes, 441 over its base.[^job]
ceiling-raise: docs initial JavaScript, gzip bytes +44 Giving the browser's bar a page's colour adds to the theme colour module every docs page loads: 167,929 bytes as CI measured this pull request, 36 over its base.[^docs-js]

[^job]: https://github.com/ourostack/ouro-ui/actions/runs/53189645654/job/164712176813 verify:fileLine(registry/ouro/components/ouro/ouro-screen/ouro-screen-parts.tsx, /const edgeClass =/)
[^docs-js]: https://github.com/ourostack/ouro-ui/actions/runs/53217202343/job/164799632560 verify:fileLine(registry/ouro/lib/ouro/theme-color.ts, /^function pageThemeColor/)
