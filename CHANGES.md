# Changes in this release

- Fixed: [Ouro check's `near-miss` rule passes the parts of a plain page's `.ouro-segmented`](test/check-layout-in-page.test.ts "verify:testExists(test/check-layout-in-page.test.ts::findLayoutIssues: near-miss > passes the parts of one control group, and finds two groups, or a group and a surface outside it, that nearly touch)"), as it passes SegmentedControl's.
