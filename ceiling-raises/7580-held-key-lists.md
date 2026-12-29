ceiling-raise: list-detail-page JavaScript +150 The buttons that open Select and Menu ignore the rest of a held key: the page's script grows by that many bytes, from CI's measurement of this pull request's tree (CI job 162714210529 measured 95,920 bytes and asked for 119; the guard gained a call for tab lists after it).[^held]
ceiling-raise: settings-page JavaScript +155 The same guard, on that page's Select and Menu buttons (CI job 162714210529 measured 116,987 bytes and asked for 123, before the same call).[^held]

[^held]: registry/ouro/lib/ouro/list-button-press.ts verify:testExists(registry/ouro/lib/ouro/list-button-press.test.tsx::listButtonPress > lets a fresh %s through and stops its repeats)
