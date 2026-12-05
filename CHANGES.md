# Changes in this release

- Fixed: the claims lint no longer reads a hyphenated compound such as "all-day" as the universal "all" ([test](scripts/claims.test.mjs "verify:testExists(scripts/claims.test.mjs::triggers: all-day and other hyphenated all-compounds are not universal claims, but all is)")).
