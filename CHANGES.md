# Changes in this release

- Ouro Feel's `postSettleSnaps` no longer reports [a box that changes while it is out of view before and after](scripts/feel-layout-stability.test.mjs "verify:testExists(scripts/feel-layout-stability.test.mjs::post-settle snaps: a box out of view before and after is not compared, and one in view at either end still is)"), such as the spacer above a long message list. A visible row that moves is still a finding, and so is a box that comes into view or leaves it. Ouro Feel also sees what is inside a box that clips in one direction only, which it took for hidden.
