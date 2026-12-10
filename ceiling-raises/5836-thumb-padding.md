ceiling-raise: dashboard-page JavaScript +20 A scroll thumb follows a change only to its content's padding, as a MessageList's floating composer grows (#5815): 89,751 bytes as CI measured this pull request's tree, 20 over its base's 89,731.[^dashboard]

ceiling-raise: settings-page JavaScript +17 A scroll thumb follows a change only to its content's padding (#5815): 108,678 bytes in the same run, 17 over its base's 108,661.[^settings]

[^dashboard]: https://github.com/ourostack/ouro-ui/actions/runs/48632276879/job/149461912497 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/48632276879/job/149461912497) verify:fileLine(registry/ouro/lib/ouro/scroll-thumb.ts, /box === scroller \? \{\} : \{ box: "border-box" \}/)
[^settings]: https://github.com/ourostack/ouro-ui/actions/runs/48632276879/job/149461912497 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/48632276879/job/149461912497)
