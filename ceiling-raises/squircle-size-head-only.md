ceiling-raise: dashboard-page JavaScript +66 The squircle host watcher's head-only watching and removal handling; CI measured 89,797 over a ceiling of 89,731.[^dashboard]
ceiling-raise: list-detail-page JavaScript +48 The squircle host watcher's head-only watching and removal handling; CI measured 88,973 over a ceiling of 88,925.[^list]
ceiling-raise: settings-page JavaScript +66 The squircle host watcher's head-only watching and removal handling; CI measured 108,727 over a ceiling of 108,661.[^settings]

[^dashboard]: https://github.com/ourostack/ouro-ui/pull/5860 verify:fileLine(registry/ouro/lib/ouro/squircle-size.ts, /added\.observe\(document\.head/)
[^list]: https://github.com/ourostack/ouro-ui/pull/5860 verify:fileLine(registry/ouro/lib/ouro/squircle-size.ts, /added\.observe\(document\.head/)
[^settings]: https://github.com/ourostack/ouro-ui/pull/5860 verify:fileLine(registry/ouro/lib/ouro/squircle-size.ts, /added\.observe\(document\.head/)
