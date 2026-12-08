# Changes in this release

- Fixed: Composer's expand and collapse paint the box's edge once. While the box moves, the frame hands its border and focus ring to the ring layer, so the corners no longer read heavier in the move's last frames than at rest.
- Changed: Ouro Feel's `focusRingDrops` [follows a focus ring its owner paints transparent to the element in the same component that draws the same stroke around it, and counts the ring as dropped when none does](scripts/feel-precision.test.mjs "verify:testExists(scripts/feel-precision.test.mjs::focus ring drops: a ring handed to another element that draws it whole is kept, and one handed to nothing is a drop, in Chromium and WebKit)").
