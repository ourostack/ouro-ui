# Changes in this release

- Fixed: [TimeGrid keeps its day headers, summaries and hour labels between renders that change none of them](registry/ouro/components/ouro/time-grid/time-grid.test.tsx "verify:testExists(registry/ouro/components/ouro/time-grid/time-grid.test.tsx::TimeGrid memoized chrome > draws the day summaries again only when a day or the summary changes, not on a render with the same props)"), and pressing the event that already holds the tab stop commits nothing.
