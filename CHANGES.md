# Changes in this release

- Fixed: Avatar with `name={null}` draws [the `icon` or `initials` it was given](registry/ouro/components/ouro/avatar/avatar.test.tsx "verify:testExists(registry/ouro/components/ouro/avatar/avatar.test.tsx::Avatar > draws the icon or initials it was given while the name loads, in every shape)") instead of a placeholder.
