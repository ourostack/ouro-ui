# Changes in this release

- Fixed: Checklist and RadioGroup change at once when a key checks a choice, and animate only for a pointer.
- Fixed: TimeGrid reads the text size and the shortest hour again only when the page's density, classes or text size change, so resizing the grid forces fewer style reads ([test](registry/ouro/components/ouro/time-grid/time-grid.test.tsx "verify:testExists(registry/ouro/components/ouro/time-grid/time-grid.test.tsx::TimeGrid > reads the text size and the shortest hour once while the grid is resized, and again when the text size changes)")).
