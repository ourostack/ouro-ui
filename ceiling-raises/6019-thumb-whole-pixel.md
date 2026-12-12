ceiling-raise: dashboard-page JavaScript +6 Whole-pixel scroll thumb length (#6019): 89,871 bytes as CI measured this pull request's tree, 6 over its base's 89,865.[^dashboard]

ceiling-raise: home initial JavaScript, gzip bytes +2 Whole-pixel scroll thumb length (#6019): 298,585 bytes as CI measured this pull request's tree, 2 over its ceiling's 298,583.[^home]

ceiling-raise: nautilus initial JavaScript, gzip bytes +2 The same change, on the nautilus page: 298,585 bytes in the same run, 2 over its ceiling's 298,583.[^home]

[^dashboard]: https://github.com/ourostack/ouro-ui/actions/runs/49027948038/job/150807913241 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/49027948038/job/150807913241) verify:fileLine(scripts/pattern-size.mjs, /"dashboard-page": \{ js: 87_617,/)
ceiling-raise: settings-page JavaScript +5 The same change, on the settings page: 108,820 bytes in the same run, 5 over its base's 108,815.[^settings]

[^settings]: https://github.com/ourostack/ouro-ui/actions/runs/49027948038/job/150807913241 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/49027948038/job/150807913241) verify:fileLine(scripts/pattern-size.mjs, /"settings-page": \{ js: 106_479,/)
[^home]: https://github.com/ourostack/ouro-ui/actions/runs/49024555870/job/150794658566 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/49024555870/job/150794658566) verify:fileLine(registry/ouro/lib/ouro/scroll-thumb.ts, /Math\.round\(Math\.min\(track/)
