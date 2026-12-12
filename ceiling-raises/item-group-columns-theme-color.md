ceiling-raise: dashboard-page JavaScript +573 ColorSchemeProvider and useColorScheme import lib-theme-color to sync meta[name="theme-color"] with --background; CI measured 90,438 over a ceiling of 89,865.[^patterns]
ceiling-raise: list-detail-page JavaScript +1007 ItemGroup responsive columns and lib-theme-color add grid layout resolution and meta[name="theme-color"] sync; CI measured 90,037 over a ceiling of 89,030.[^patterns-both]
ceiling-raise: settings-page JavaScript +610 ColorSchemeProvider and useColorScheme import lib-theme-color to sync meta[name="theme-color"] with --background; CI measured 109,425 over a ceiling of 108,815.[^patterns]
ceiling-raise: home initial JavaScript, gzip bytes +629 ColorSchemeProvider, useColorScheme, useThemePreset and ThemePicker import lib-theme-color to sync meta[name="theme-color"] with --background; CI measured 299,208 over a ceiling of 298,579.[^e2e-theme]
ceiling-raise: nautilus initial JavaScript, gzip bytes +629 ColorSchemeProvider, useColorScheme, useThemePreset and ThemePicker import lib-theme-color to sync meta[name="theme-color"] with --background; CI measured 299,208 over a ceiling of 298,579.[^e2e-theme]
ceiling-raise: home CSS, gzip bytes +25 ItemGroup responsive columns add the sm, md and lg --ouro-ig-c breakpoint classes; CI measured 61,907 over a ceiling of 61,882.[^fresh-grid]
ceiling-raise: nautilus CSS, gzip bytes +25 ItemGroup responsive columns add the sm, md and lg --ouro-ig-c breakpoint classes; CI measured 61,907 over a ceiling of 61,882.[^fresh-grid]
ceiling-raise: docs-demo CSS, gzip bytes +45 ItemGroup responsive columns add the sm, md and lg --ouro-ig-c breakpoint classes; CI measured 65,528 over a ceiling of 65,483.[^e2e-grid]

[^patterns]: https://github.com/ourostack/ouro-ui/actions/runs/49014146249/job/150760459026 verify:fileLine(registry/ouro/lib/ouro/theme-color.ts, /^function syncThemeColor/)
[^patterns-both]: https://github.com/ourostack/ouro-ui/actions/runs/49014146249/job/150760459026 verify:fileLine(registry/ouro/lib/ouro/theme-color.ts, /^function syncThemeColor/) verify:fileLine(registry/ouro/components/ouro/item/item-group.tsx, /function resolveColumns/)
[^e2e-theme]: https://github.com/ourostack/ouro-ui/actions/runs/49014146249/job/150760459867 verify:fileLine(registry/ouro/lib/ouro/theme-color.ts, /^function syncThemeColor/)
[^fresh-grid]: https://github.com/ourostack/ouro-ui/actions/runs/48988186621/job/150677137971 verify:fileLine(registry/ouro/components/ouro/item/item-group.tsx, /sm:\[--ouro-ig-c:var\(--ouro-ig-s\)\]/)
[^e2e-grid]: https://github.com/ourostack/ouro-ui/actions/runs/48988186621/job/150677137971 verify:fileLine(registry/ouro/components/ouro/item/item-group.tsx, /sm:\[--ouro-ig-c:var\(--ouro-ig-s\)\]/)
