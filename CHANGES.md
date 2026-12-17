# Changes in this release

- Changed: [An agent Avatar with no icon or picture draws a neutral agent shape instead of a sparkle](registry/ouro/components/ouro/avatar/avatar.test.tsx "verify:testExists(registry/ouro/components/ouro/avatar/avatar.test.tsx::Avatar shapes and icons > draws a neutral agent shape, never a sparkle, for an agent with no icon or picture)"), so no app reads it as generic AI; pass `icon` for your agent's own mark.
- Changed: a Toolbar whose menu changes leaves its row of controls as drawn, and a toggle keeps one set of handlers until its state changes, so an app that updates the menu often draws the controls less.
