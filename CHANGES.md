# Changes in this release

- Fixed: [a right-click on text opens the row menu](registry/ouro/lib/ouro/row-hover.test.tsx "verify:testExists(registry/ouro/lib/ouro/row-hover.test.tsx::useRowHover > a right-click opens the row menu even where the browser selects the word under the pointer first: only a selection held at the press keeps the browser's menu)") even where WebKit selects the word under the pointer first, and only a selection held when the button went down keeps the browser menu.
