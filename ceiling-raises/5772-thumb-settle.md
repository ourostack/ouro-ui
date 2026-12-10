ceiling-raise: dashboard-page JavaScript +61 A scroll thumb waits for its surface to settle before it first shows (#5772): 89,686 bytes as CI measured the pull request's final tree, 67 over its base's 89,619.[^dashboard]

ceiling-raise: settings-page JavaScript +69 A scroll thumb waits for its surface to settle before it first shows (#5772): 108,630 bytes in the same run, 74 over its base's 108,556.[^settings]

[^dashboard]: https://github.com/ourostack/ouro-ui/actions/runs/48480819714/job/148934689495 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/48480819714/job/148934689495) verify:fileLine(registry/ouro/lib/ouro/scroll-thumb.ts, /^const settleLimit = 500;$/)
[^settings]: https://github.com/ourostack/ouro-ui/actions/runs/48480819714/job/148934689495 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/48480819714/job/148934689495)
