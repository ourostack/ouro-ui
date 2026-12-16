ceiling-raise: dashboard-page JavaScript +27 Chart's plot height rounded down to a whole pixel from its container width (`@container` and `basis-[round(down,56.25cqw,1px)]`): 95,638 bytes as CI job 153591397218 measured this pull request's tree, 27 over the 95,611 ceiling.[^chart-js]
ceiling-raise: home CSS, gzip bytes +23 Chart's `@container` and `basis-[round(down,56.25cqw,1px)]` utilities: 62,434 bytes as CI job 153591396677 measured this pull request's tree, 23 over the 62,411 ceiling.[^chart-css]
ceiling-raise: nautilus CSS, gzip bytes +23 Chart's `@container` and `basis-[round(down,56.25cqw,1px)]` utilities: 62,434 bytes as CI job 153591396677 measured this pull request's tree, 23 over the 62,411 ceiling.[^chart-css]

[^chart-js]: https://github.com/ourostack/ouro-ui/actions/runs/49844899997/job/153591397218 verify:fileLine(registry/ouro/components/ouro/chart/chart-styles.ts, /basis-\[round\(down,56\.25cqw,1px\)\]/)
[^chart-css]: https://github.com/ourostack/ouro-ui/actions/runs/49844899997/job/153591396677 verify:fileLine(registry/ouro/components/ouro/chart/chart-styles.ts, /basis-\[round\(down,56\.25cqw,1px\)\]/)
