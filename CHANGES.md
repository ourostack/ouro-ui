# Changes in this release

- Fixed: Ouro check's near-miss rule judges a floating dialog or sheet that is not modal apart from the page behind it, so a sticky header under a sheet's text is not reported as a near miss ([test](test/check-layout-in-page.test.ts "verify:testExists(test/check-layout-in-page.test.ts::findLayoutIssues: near-miss > judges a floating non-modal sheet apart from the sticky header behind it, and still fails a near miss within one plane)"))
