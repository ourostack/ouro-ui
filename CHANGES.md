# Changes in this release

- Fixed: [Ouro check records a page whose step throws, such as a timed-out screenshot, as a named `not-ready` finding with its animations and freeze diagnosis on the first line, then goes on to the remaining pages and writes `report.json`](scripts/check/check-pages.test.mts "verify:testExists(scripts/check/check-pages.test.mts::Ouro check > records a page whose screenshot times out as a named not-ready finding with diagnosis and goes on to the next page)").
