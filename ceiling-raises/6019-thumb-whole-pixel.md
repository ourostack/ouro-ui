ceiling-raise: dashboard-page JavaScript +1 Whole-pixel scroll thumb length (#6019): 89,871 bytes as CI measured this pull request's tree, 1 over its ceiling's 89,870.[^dashboard]

ceiling-raise: home initial JavaScript, gzip bytes +2 Whole-pixel scroll thumb length (#6019): 298,585 bytes as CI measured this pull request's tree, 2 over its ceiling's 298,583.[^home]

ceiling-raise: nautilus initial JavaScript, gzip bytes +2 The same change, on the nautilus page: 298,585 bytes in the same run, 2 over its ceiling's 298,583.[^home]

[^dashboard]: https://github.com/ourostack/ouro-ui/actions/runs/49024555870/job/150794657840 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/49024555870/job/150794657840) verify:fileLine(scripts/pattern-size.mjs, /"dashboard-page": \{ js: 87_617,/)
[^home]: https://github.com/ourostack/ouro-ui/actions/runs/49024555870/job/150794658566 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/49024555870/job/150794658566) verify:fileLine(registry/ouro/lib/ouro/scroll-thumb.ts, /Math\.round\(Math\.min\(track/)
