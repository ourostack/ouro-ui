# Changes in this release

- Added: Ouro Feel's critic reads a website's words at once and reports pages that can't both be true, or a page that leaves out what another says. `feel/critic/pages.mts` reads the words alone, and the shared workflow `feel-pages.yml` does it on a site's pull requests and never blocks one ([test](scripts/feel-critic.test.mjs "verify:testExists(scripts/feel-critic.test.mjs::a website's words are read against each other, a report stands only when a second look can't prove it wrong, and a quote no page has is dropped)")).
