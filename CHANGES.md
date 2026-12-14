# Changes in this release

- Changed: [ShowMore](registry/ouro/components/ouro/collapsible/show-more.tsx "verify:testExists(registry/ouro/components/ouro/collapsible/show-more.test.tsx::ShowMore as its app renders again > neither folds nor measures content when maxHeight is a million pixels or more)"), a `maxHeight` of a million pixels or more leaves the content whole and measures nothing, so a host that turns folding off with one large value avoids a ResizeObserver and a measuring frame.
