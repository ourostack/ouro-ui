ceiling-raise: home initial JavaScript, gzip bytes +12 An accordion or collapsible header keeps its aria-controls until the panel is hidden (#5835): 298,205 bytes as CI measured this pull request's tree, 12 over its base's 298,193 and its ceiling of 298,193.[^home]

ceiling-raise: nautilus initial JavaScript, gzip bytes +12 The same header change, on the nautilus page: 298,205 bytes in the same run, 12 over the ceiling of 298,193.[^home]

[^home]: https://github.com/ourostack/ouro-ui/actions/runs/48727732602/job/149790996439 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/48727732602/job/149790996439) verify:fileLine(registry/ouro/components/ouro/accordion/accordion.tsx, /aria-controls=\{shown \? panelId : undefined\}/)
