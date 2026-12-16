ceiling-raise: dashboard-page JavaScript +63 The squircle host watcher's head-only watching and removal handling; CI measured 89,812 over a ceiling of 89,810.[^dashboard]
ceiling-raise: list-detail-page JavaScript +43 The squircle host watcher's head-only watching and removal handling; CI measured 88,968 over a ceiling of 88,925.[^list]
ceiling-raise: settings-page JavaScript +63 The squircle host watcher's head-only watching and removal handling; CI measured 108,740 over a ceiling of 108,738.[^settings]

[^dashboard]: https://github.com/ourostack/ouro-ui/pull/5860 verify:fileLine(registry/ouro/lib/ouro/squircle-size.ts, /added\.observe\(document\.head/)
[^list]: https://github.com/ourostack/ouro-ui/pull/5860 verify:fileLine(registry/ouro/lib/ouro/squircle-size.ts, /added\.observe\(document\.head/)
[^settings]: https://github.com/ourostack/ouro-ui/pull/5860 verify:fileLine(registry/ouro/lib/ouro/squircle-size.ts, /added\.observe\(document\.head/)
