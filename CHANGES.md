# Changes in this release

- Ouro check treats [painted generated labels](test/check-design-in-page.test.ts "verify:testExists(test/check-design-in-page.test.ts::findDesignIssues: off-centre-ink > recognises painted pseudo-label words without hiding displaced icons)") as words, while still reporting displaced icons beside hidden labels or badges.
- Fix: pause hidden loading icons in Spinner, Button, Combobox, Freshness, MessageList, Porthole and SyncStatus; add Ouro check's `hidden-animation` rule. [Source](../registry/ouro/check/animation-check.ts "verify:fileLine(registry/ouro/check/animation-check.ts, /rule: \"hidden-animation\"/)")
