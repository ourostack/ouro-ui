# Changes in this release

- Ouro check [ignores boxless overflow ancestors while retaining real clipping findings](test/check-in-page.test.ts "verify:testExists(test/check-in-page.test.ts::findSizeIssues: clipped-text, cut by an ancestor's box > ignores boxless overflow ancestors but still finds clipping by a real outer box)") and [ignores unpainted gradient overlays while retaining faint visible fades](test/check-in-page.test.ts "verify:testExists(test/check-in-page.test.ts::findImageFades > ignores an unpainted gradient overlay (%s, ancestor: %s))").
