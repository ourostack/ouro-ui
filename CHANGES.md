# Changes in this release

- Changed: `lib-claims` (`claims-check.mjs`) keeps existing `claims-urls.json` entries in place and inserts new URLs at hash-chosen positions so concurrent pull requests citing new CI job URLs merge without conflicting at the end of the `actions/runs/` block ([tested with `git merge-file`](scripts/claims.test.mjs "verify:testExists(scripts/claims.test.mjs::orderUrlCache keeps existing entries in place, places new entries by URL hash, and lets git merge-file merge two concurrent CI job URLs without conflict)")).
