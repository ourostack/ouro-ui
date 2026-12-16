# Changes in this release

- Fixed: SegmentedControl's development message about labels spilling out [stays quiet while its root is 0px wide](registry/ouro/components/ouro/segmented-control/segmented-control.test.tsx "verify:testExists(registry/ouro/components/ouro/segmented-control/segmented-control.test.tsx::SegmentedControl development messages > waits out a root that is 0px wide, then judges the room it gets: %s)") (not laid out yet, or hidden), and judges the room the root gets next.
