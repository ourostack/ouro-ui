# Changes in this release

- Changed: Ouro Feel's `opaqueScrollShelf` checks the bottom edge of a scrolling pane as well as the top, and faults a layer over scrolling content that hides it: an opaque backing behind a floating composer or status card, an opaque sticky strip, or a fade from the surface color to clear ([the fixture tests](test/feel-chrome.test.tsx "verify:testExists(test/feel-chrome.test.tsx::chrome check fixtures > tells a bottom shelf, a solid backing over content and a fade over content apart)")).
