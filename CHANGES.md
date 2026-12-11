# Changes in this release

- Fixed: Avatar's agent mark [sits on whole pixels](registry/ouro/components/ouro/avatar/avatar.test.tsx "verify:testExists(registry/ouro/components/ouro/avatar/avatar.test.tsx::Avatar agent mark > lifts the mark about a fifth of its size above the avatar by layout, which draws its edges on whole pixels, not by a transform)"): it rises above the avatar by layout, not a translate that left its outline between pixels.
