ceiling-raise: list-detail-page JavaScript +9 Positive group-hover and group-focus-within overrides on Item replace negated descendant selectors; CI measured 95,892 bytes over the ceiling of 95,883.[^item]
ceiling-raise: settings-page JavaScript +31 The same overrides on Item and Card; CI measured 116,090 bytes over the ceiling of 116,059.[^card]

[^card]: https://github.com/ourostack/ouro-ui/actions/runs/51168824680/job/158048526591 verify:fileLine(registry/ouro/components/ouro/card/card.tsx, /group-hover\/card:opacity-100/)
[^item]: https://github.com/ourostack/ouro-ui/actions/runs/51168824680/job/158048526591 verify:fileLine(registry/ouro/components/ouro/item/item.tsx, /group-focus-within\/item:opacity-100/)
