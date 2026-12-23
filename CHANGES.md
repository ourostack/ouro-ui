# Changes in this release

- Ouro Feel no longer counts [a wrapper following the last small height changes of a declared collapse](scripts/feel-layout-stability.test.mjs "verify:testExists(scripts/feel-layout-stability.test.mjs::post-settle snaps: a declared collapse carries its ancestors' height, not a sibling, a width change or a jump on release)") as a `postSettleSnaps` finding. A jump when the collapse ends still counts.
