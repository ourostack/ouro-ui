# Changes in this release

- Changed: Ouro Feel's probe reports chrome check counts with element-level device-pixel evidence ([the fixture and report test](test/feel-chrome.test.tsx "verify:testExists(test/feel-chrome.test.tsx::chrome check fixtures > reports all seven counts and the element-level evidence)")).
- New: Ouro Feel's chrome probe gains `opaqueScrollShelf` to flag opaque top shelves without visual separation above a scrollport and chrome strips that push floating glass header pills down ([the fixture tests](test/feel-chrome.test.tsx "verify:testExists(test/feel-chrome.test.tsx::chrome check fixtures > passes Ouro PaneHeader floating/flush and bordered Toolbar while catching a shelf pushing PaneHeader floating)")).
