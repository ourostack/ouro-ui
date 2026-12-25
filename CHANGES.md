# Changes in this release

- New: the Ouro check rule [`opens-unasked`](test/check-first-run-in-page.test.ts "verify:testExists(test/check-first-run-in-page.test.ts::findFirstRunIssues: opens-unasked > finds a modal, a sheet and a dialog that is not modal, open over a page nobody pressed, once each)") finds a dialog, sheet or modal that is open over a page nobody has clicked, tapped or typed on, such as a What's new at launch. It's in `new-rules.json`, so an app's existing findings are recorded as known when it updates.
