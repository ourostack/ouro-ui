# Changes in this release

- Fixed: Ouro check's `corners-nest` [passes a capsule's end inside a corner of the same continuous curve](test/check-corners-in-page.test.ts "verify:testExists(test/check-corners-in-page.test.ts::passes a capsule's end concentric with a corner of the same continuous curve)"), such as [a SegmentedControl on two rows in a theme of capsules](test/check-corners-in-page.test.ts "verify:testExists(test/check-corners-in-page.test.ts::passes a SegmentedControl wrapped onto two rows in a theme of continuous capsules)"), where it used to ask for squircles.
