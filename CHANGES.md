# Changes in this release

- Fix: [`squircleCorners()` gives a WebKit-only pseudo-element or pseudo-class its own rule, so Firefox no longer drops a shared list of squircle corners for one selector it cannot parse](scripts/squircle-corners.test.mjs "verify:testExists(scripts/squircle-corners.test.mjs::squircle corners: a WebKit-only pseudo-element or pseudo-class also gets a rule of its own)").
