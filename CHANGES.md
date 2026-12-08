# Changes in this release

- Fixed: [the accessibility scan measures the blocks of text in one popup layer from one picture of the held screen](registry/ouro/lib/ouro/testing/axe.test.ts "verify:testExists(registry/ouro/lib/ouro/testing/axe.test.ts::audit > measures the separate blocks of text on a held page from one picture of the screen, and still fails the faint one)"), so a dialog with several captions runs faster.
- Fixed: Ouro check's painted-corner scan fails by name when a tab stops painting frames, so an unpainted tab is reported as unscanned instead of holding the page until its deadline.
- Fixed: Ouro check's Chromium keeps hidden pages' animation frames and timers running while several pages are checked at once.
