ceiling-raise: dashboard-page JavaScript +16 [A hovered tooltip lets Escape go on to the focused control](registry/ouro/components/ouro/tooltip/tooltip.test.tsx "verify:testExists(registry/ouro/components/ouro/tooltip/tooltip.test.tsx::Tooltip > lets Escape go on to the focused control when a hovered tooltip closes)"), as CI measured it over the ceiling of 95,676.[^scope]
ceiling-raise: list-detail-page JavaScript +17 The same Escape handling, on the list-detail page, which loads the same module; CI measured it over the ceiling of 95,003.[^scope]
ceiling-raise: settings-page JavaScript +17 The same Escape handling, on the settings page, which loads the same module; CI measured it over the ceiling of 114,856.[^scope]

[^scope]: https://github.com/ourostack/ouro-ui/pull/6597 verify:fileLine(registry/ouro/components/ouro/tooltip/tooltip-lazy.tsx, /details\.allowPropagation\(\)/)
