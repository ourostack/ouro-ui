# Changes in this release

- Toolbar: [a row too narrow for every control paints its first frame already fitted, with More](registry/ouro/components/ouro/toolbar/toolbar.test.tsx "verify:testExists(registry/ouro/components/ouro/toolbar/toolbar.test.tsx::Toolbar overflow > paints its first frame already fitted at every width from 130 to 260 px, with More and nothing past the row, mounted at once or after a slow render)"), instead of drawing every control past its edge for one frame before it collapses.
