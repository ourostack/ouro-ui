ceiling-raise: dashboard-page JavaScript +5 Whole-pixel scroll thumb length (#6019): 89,843 bytes as CI measured this pull request's tree, 5 over its ceiling's 89,838.[^dashboard]

ceiling-raise: settings-page JavaScript +5 Whole-pixel scroll thumb length (#6019): 108,790 bytes in the same run, 5 over its ceiling's 108,785.[^settings]

[^dashboard]: https://github.com/ourostack/ouro-ui/actions/runs/48989375462/job/150682129098 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/48989375462/job/150682129098) verify:fileLine(scripts/pattern-size.mjs, /"dashboard-page": \{ js: 87_617,/)
[^settings]: https://github.com/ourostack/ouro-ui/actions/runs/48989375462/job/150682129098 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/48989375462/job/150682129098) verify:fileLine(scripts/pattern-size.mjs, /"settings-page": \{ js: 106_479,/)

ceiling-raise: home initial JavaScript, gzip bytes +4 Whole-pixel scroll thumb length (#6019): 298,528 bytes as CI measured this pull request's tree, 4 over its ceiling's 298,524.[^home]

ceiling-raise: nautilus initial JavaScript, gzip bytes +4 The same change, on the nautilus page: 298,528 bytes in the same run, 4 over its ceiling's 298,524.[^home]

[^home]: https://github.com/ourostack/ouro-ui/actions/runs/48992532483/job/150700034029 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/48992532483/job/150700034029) verify:fileLine(registry/ouro/lib/ouro/scroll-thumb.ts, /Math\.round\(Math\.min\(track/)
