ceiling-raise: dashboard-page JavaScript +62 A scroll thumb waits for its surface to settle before it first shows (#5772): 89,687 bytes as CI measured this pull request's tree, 68 over its base's 89,619.[^dashboard]

ceiling-raise: settings-page JavaScript +71 A scroll thumb waits for its surface to settle before it first shows (#5772): 108,632 bytes in the same run, 76 over its base's 108,556.[^settings]

[^dashboard]: https://github.com/ourostack/ouro-ui/actions/runs/48476091147/job/148917018675 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/48476091147/job/148917018675) verify:fileLine(registry/ouro/lib/ouro/scroll-thumb.ts, /^const settleLimit = 500;$/)
[^settings]: https://github.com/ourostack/ouro-ui/actions/runs/48476091147/job/148917018675 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/48476091147/job/148917018675)
