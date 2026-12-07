# Changes in this release

- New: [`collisionBoundary` and `collisionPadding` on Menu](registry/ouro/components/ouro/menu/menu.test.tsx "verify:testExists(registry/ouro/components/ouro/menu/menu.test.tsx::Menu dropdown > keeps the popup inside collisionBoundary, short of its edge by collisionPadding, where the viewport would let it reach further)") keep a menu's popup, and its submenus, inside an element or rectangle you name, such as the pane it opens in, short of its edge by the padding you set (8 by default).
