# Changes in this release

- Fixed: Ouro check reads the foreground above translucent backdrops before reporting doubled lines, retaining real pairs beneath pointer-pass-through glass ([test](test/check-design-in-page.test.ts "verify:testExists(test/check-design-in-page.test.ts::findDesignIssues: doubled-line > passes a pair of lines an opaque sheet covers, but still finds the same pair under a glass sheet)")).
