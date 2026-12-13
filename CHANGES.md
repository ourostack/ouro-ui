# Changes in this release

- Fixed: [useFindHighlights keeps its rest watch alive for an overwriting scroll after an in-view redraw](registry/ouro/lib/ouro/use-find-highlights.test.tsx "verify:testExists(registry/ouro/lib/ouro/use-find-highlights.test.tsx::useFindHighlights > bringing the match back once the scroll comes to rest > keeps watching for an overwriting scroll after an in-view redraw, and forgets that landing once a new scroll starts)") while still staying silent when the scroll position has not moved.
