# Changes in this release

- Changed: [TimeGrid marks an event in a group of overlapping events with `data-ouro-allow="overlap"` and says why](registry/ouro/components/ouro/time-grid/time-grid.test.tsx "verify:testExists(registry/ouro/components/ouro/time-grid/time-grid.test.tsx::TimeGrid > steps overlapping events over one another in a day too narrow to split, so each keeps a readable width)"), since in a day too narrow to split it steps over the one before it on purpose, so Ouro Feel's overlap checks don't count it; an event that overlaps none is not marked.
