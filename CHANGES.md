# Changes in this release

- Fixed: VoiceOver's cursor, moved past the last item of an open `MenuSub`, stays among the menus' items. It could say only "button" and both menus closed: [Base UI's focus guards around a submenu's items are now hidden from screen readers](registry/ouro/components/ouro/menu/menu.test.tsx "verify:testExists(registry/ouro/components/ouro/menu/menu.test.tsx::Menu items > hides the focus guards around a submenu's items from VoiceOver's cursor, and leaves the parent menu's as buttons)"), and Tab still stops on them.
