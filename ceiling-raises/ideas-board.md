ceiling-raise: docs initial JavaScript, gzip bytes +346 The idea board's page joins the lists every docs page loads: 167,701 bytes as CI job 163813906376 measured, 338 more than main's 167,363, and 8 are spare.[^ideas]
ceiling-raise: docs CSS, gzip bytes +894 The idea board's paper, pin and drawings cost 842 bytes over main in CI job 164763988288; the forced-colours writing edge adds 44 bytes in the build, with 8 spare.[^edge]
ceiling-raise: docs-demo CSS, gzip bytes +895 The same rules cost 842 bytes over main in CI job 164763988288; the forced-colours writing edge adds 45 bytes to this page's build, with 8 spare.[^edge]

[^ideas]: registry/ouro/components/ouro/ideas-board/ideas-board-styles.ts; https://github.com/ourostack/ouro-ui/actions/runs/52912763293/job/163813906376 verify:fileLine(registry/ouro/components/ouro/ideas-board/ideas-board-styles.ts, /const paperClass =/)
[^edge]: registry/ouro/components/ouro/ideas-board/ideas-board-parts.tsx; https://github.com/ourostack/ouro-ui/actions/runs/53205859789/job/164763988288 verify:fileLine(registry/ouro/components/ouro/ideas-board/ideas-board-parts.tsx, /forced-colors:\[&_textarea\]:outline/)
