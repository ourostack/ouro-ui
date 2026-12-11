ceiling-raise: dashboard-page JavaScript +18 A scroll thumb follows a change only to its content's padding, as a MessageList's floating composer grows (#5815): 89,749 bytes as CI measured this pull request's tree, 18 over its base's 89,731.[^dashboard]

ceiling-raise: settings-page JavaScript +16 A scroll thumb follows a change only to its content's padding (#5815): 108,677 bytes in the same run, 16 over its base's 108,661.[^settings]

ceiling-raise: home initial JavaScript, gzip bytes +7 A scroll thumb follows a change only to its content's padding (#5815): 298,179 bytes as CI measured this pull request's tree, 18 over its base's 298,161 and 7 over the ceiling of 298,172.[^home]

ceiling-raise: nautilus initial JavaScript, gzip bytes +7 The same scroll thumb change, on the nautilus page: 298,179 bytes in the same run, 7 over the ceiling of 298,172.[^home]

[^dashboard]: https://github.com/ourostack/ouro-ui/actions/runs/48688253436/job/149658814212 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/48688253436/job/149658814212) verify:fileLine(registry/ouro/lib/ouro/scroll-thumb.ts, /box === scroller \? \{\} : \{ box: "border-box" \}/)
[^settings]: https://github.com/ourostack/ouro-ui/actions/runs/48688253436/job/149658814212 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/48688253436/job/149658814212)
[^home]: https://github.com/ourostack/ouro-ui/actions/runs/48688253436/job/149658815292 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/48688253436/job/149658815292)
