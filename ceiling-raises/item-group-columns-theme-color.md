ceiling-raise: dashboard-page JavaScript +573 ColorSchemeProvider and useColorScheme import lib-theme-color to sync meta[name="theme-color"] with --background; CI measured 90,411 over a ceiling of 89,838.[^patterns]
ceiling-raise: list-detail-page JavaScript +1008 ItemGroup responsive columns and lib-theme-color add grid layout resolution and meta[name="theme-color"] sync; CI measured 90,006 over a ceiling of 88,998.[^patterns-both]
ceiling-raise: settings-page JavaScript +612 ColorSchemeProvider and useColorScheme import lib-theme-color to sync meta[name="theme-color"] with --background; CI measured 109,380 over a ceiling of 108,768.[^patterns]
ceiling-raise: home initial JavaScript, gzip bytes +629 ColorSchemeProvider, useColorScheme, useThemePreset and ThemePicker import lib-theme-color to sync meta[name="theme-color"] with --background; CI measured 298,984 over a ceiling of 298,355.[^e2e-theme]
ceiling-raise: nautilus initial JavaScript, gzip bytes +629 ColorSchemeProvider, useColorScheme, useThemePreset and ThemePicker import lib-theme-color to sync meta[name="theme-color"] with --background; CI measured 298,984 over a ceiling of 298,355.[^e2e-theme]
ceiling-raise: home CSS, gzip bytes +49 ItemGroup responsive columns add the sm, md and lg --ouro-ig-c breakpoint classes; CI measured 61,798 over a ceiling of 61,749.[^fresh-grid]
ceiling-raise: nautilus CSS, gzip bytes +49 ItemGroup responsive columns add the sm, md and lg --ouro-ig-c breakpoint classes; CI measured 61,798 over a ceiling of 61,749.[^fresh-grid]
ceiling-raise: docs-demo CSS, gzip bytes +35 ItemGroup responsive columns add the sm, md and lg --ouro-ig-c breakpoint classes; CI measured 65,358 over a ceiling of 65,323.[^e2e-grid]

[^patterns]: https://github.com/ourostack/ouro-ui/actions/runs/48921037311/job/150464765563 verify:fileLine(registry/ouro/lib/ouro/theme-color.ts, /^function syncThemeColor/)
[^patterns-both]: https://github.com/ourostack/ouro-ui/actions/runs/48921037311/job/150464765563 verify:fileLine(registry/ouro/lib/ouro/theme-color.ts, /^function syncThemeColor/) verify:fileLine(registry/ouro/components/ouro/item/item-group.tsx, /function resolveColumns/)
[^e2e-theme]: https://github.com/ourostack/ouro-ui/actions/runs/48921037311/job/150471829316 verify:fileLine(registry/ouro/lib/ouro/theme-color.ts, /^function syncThemeColor/)
[^fresh-grid]: https://github.com/ourostack/ouro-ui/actions/runs/48956224765/job/150575007265 verify:fileLine(registry/ouro/components/ouro/item/item-group.tsx, /sm:\[--ouro-ig-c:var\(--ouro-ig-s\)\]/)
[^e2e-grid]: https://github.com/ourostack/ouro-ui/actions/runs/48921037311/job/150471829316 verify:fileLine(registry/ouro/components/ouro/item/item-group.tsx, /sm:\[--ouro-ig-c:var\(--ouro-ig-s\)\]/)
