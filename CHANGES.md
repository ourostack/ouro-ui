# Changes in this release

- Fixed: with VoiceOver on a Mac, opening a `MenuBar` menu from the keyboard no longer leaves VoiceOver's cursor outside the page: [the open menu stays out of the bar for screen readers](registry/ouro/components/ouro/menu/menu.test.tsx "verify:testExists(registry/ouro/components/ouro/menu/menu.test.tsx::Menu items > keeps a menubar's open menu out of the bar for screen readers, and a submenu in its menu)"), so the cursor reaches its items (#666).
