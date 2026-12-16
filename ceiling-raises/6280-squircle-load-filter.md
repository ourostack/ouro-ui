ceiling-raise: dashboard-page JavaScript +3 The bytes are the squircle fallback's stylesheet-link load filter and its root-element fallback; CI measured 92,703 over a ceiling of 92,700.[^dashboard]
ceiling-raise: list-detail-page JavaScript +7 The same load filter and root-element fallback; CI measured 91,961 over a ceiling of 91,954.[^list]

[^dashboard]: https://github.com/ourostack/ouro-ui/actions/runs/49373746757/job/151958400957 verify:fileLine(registry/ouro/lib/ouro/squircle-size.ts, /if \(\(event\.target as HTMLLinkElement\)\.rel === "stylesheet"\) read\(\);/) verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/49373746757/job/151958400957)
[^list]: https://github.com/ourostack/ouro-ui/actions/runs/49373746757/job/151958400957 verify:fileLine(registry/ouro/lib/ouro/squircle-size.ts, /if \(\(event\.target as HTMLLinkElement\)\.rel === "stylesheet"\) read\(\);/) verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/49373746757/job/151958400957)
