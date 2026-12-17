ceiling-raise: list-detail-page JavaScript +2 The bytes let the corner-shape check and three sibling feature checks run where the CSS object has no feature-query method; CI measured 95,247 over a ceiling of 95,245.[^guard]
ceiling-raise: settings-page JavaScript +1 The same; CI measured 115,115 over a ceiling of 115,114.[^guard]

[^guard]: registry/ouro/lib/ouro/squircle-boot.ts verify:fileLine(registry/ouro/lib/ouro/squircle-boot.ts, /typeof CSS\.supports === "function"/) verify:testExists(registry/ouro/lib/ouro/squircle-boot.test.tsx::does not throw where CSS has no supports method, as in a simulated DOM)
