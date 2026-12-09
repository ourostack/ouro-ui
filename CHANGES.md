# Changes in this release

- Fixed: [A control kept clear of a popover reads no layout on a page change when nothing matches and nothing is lifted](registry/ouro/lib/ouro/keep-clear.test.ts "verify:testExists(registry/ouro/lib/ouro/keep-clear.test.ts::keepClear > reads no layout when the page changes while nothing is matched and nothing is lifted)"), so a view switch no longer forces a layout through the toaster.
