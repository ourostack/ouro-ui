# Changes in this release

- Fixed: Combobox reads the text size for its popup's gap again only when the page's density, classes, inline text size or window width change, so repositioning forces fewer style reads ([test](registry/ouro/components/ouro/combobox/combobox.test.tsx "verify:testExists(registry/ouro/components/ouro/combobox/combobox.test.tsx::Combobox looks > reads the text size for the popup's gap once, and again when the text size changes)")).
