# Changes in this release

- Fixed: [in a `glass="sm"` ButtonGroup, each button is the capsule's height less its rim, 34px, so a hover's or a press's fill no longer shows 4px past the capsule](registry/ouro/components/ouro/button-group/button-group.glass.test.tsx "verify:testExists(registry/ouro/components/ouro/button-group/button-group.glass.test.tsx::ButtonGroup glass > is 36px tall for glass sm, and its buttons fit inside its rim)"); a default glass group's buttons stay 38px.
