# Changes in this release

- Fixed: [TimeGrid with events opens scrolled in the commit that mounts it](registry/ouro/components/ouro/time-grid/time-grid.test.tsx "verify:testExists(registry/ouro/components/ouro/time-grid/time-grid.test.tsx::TimeGrid > opens scrolled in the commit that mounts it, so no painted frame shows the top first)"), so the first painted frame shows the hours it opens on instead of the top, then jumping to them.
