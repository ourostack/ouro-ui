ceiling-raise: dashboard-page JavaScript +29 Positive group-hover and group-has-[:focus-visible] overrides on Card replace negated descendant selectors; CI measured this exact growth over the base.[^card]
ceiling-raise: list-detail-page JavaScript +6 Positive group-hover and group-focus-within overrides on Item replace negated descendant selectors; CI measured this exact growth over the base.[^item]
ceiling-raise: settings-page JavaScript +26 Positive group-hover, group-focus-within, and group-has-[:focus-visible] overrides on Item and Card replace negated descendant selectors; CI measured this exact growth over the base.[^card]

[^card]: https://github.com/ourostack/ouro-ui/actions/runs/49634833840/job/152867281426 verify:fileLine(registry/ouro/components/ouro/card/card.tsx, /group-hover\/card:opacity-100/)
[^item]: https://github.com/ourostack/ouro-ui/actions/runs/49634833840/job/152867281426 verify:fileLine(registry/ouro/components/ouro/item/item.tsx, /group-focus-within\/item:opacity-100/)
