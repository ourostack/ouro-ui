# Changes in this release

- Fixed: with VoiceOver on a Mac, moving its cursor backwards past the top of an open `MenuBar` menu no longer leaves the cursor outside the page: [the guards around the menu's items are hidden from it](registry/ouro/components/ouro/menu/menu.test.tsx "verify:testExists(registry/ouro/components/ouro/menu/menu.test.tsx::Menu items > hides the focus guards around a menubar menu's items from VoiceOver's cursor, and Tab still stops on them)"), so it stays among the items (#7618).
