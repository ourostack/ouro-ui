# Changes in this release

- Changed: [TimeGrid draws a week in fewer elements](registry/ouro/components/ouro/time-grid/time-grid.test.tsx "verify:testExists(registry/ouro/components/ouro/time-grid/time-grid.test.tsx::TimeGrid > draws a week of events in fewer elements, with the same accessible names and hit areas)"): an event's touch hit area expands its button's ::before, an hour label and an hour line are one element, and an event's start is text, so a busy week's first draw creates fewer nodes in a downstream app with the same layout and accessible names.
