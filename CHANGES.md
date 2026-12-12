# Changes in this release

- Fixed: [NavigationRail records its label widths on the first post-layout measure and ignores each item's spoken count text when checking font-loading reports](registry/ouro/components/ouro/navigation-rail/navigation-rail.test.tsx "verify:testExists(registry/ouro/components/ouro/navigation-rail/navigation-rail.test.tsx::NavigationRail fit > does not measure again for a font that starts loading and changes no label's width, so an open menu's items stay)"), so repeat `loading` reports after a count change no longer clear cached heights or re-measure the rail.
