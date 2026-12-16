# Changes in this release

- Fixed: [Ouro check's off-centre-text judges a control's words, not a count badge laid over its icon](test/check-design-in-page.test.ts "verify:testExists(test/check-design-in-page.test.ts::findDesignIssues: off-centre-text > judges a control's words in the line, not a badge laid over its icon's corner, and still finds those words off centre)"), so a rail's icon-and-count button isn't reported high by the badge's height.
