# Changes in this release

- Fixed: `a2ui-core` now vendors `ouro-ui-core` [`v1.15.2`](test/fixtures/a2ui/core.json "verify:equals(test/fixtures/a2ui/core.json#coreTag)=v1.15.2"), refusing A2UI and composed-UI streams, trees and updates past core's depth, width, size and nesting limits ([A2UI conformance](test/a2ui.test.ts "verify:testExists(test/a2ui.test.ts::A2UI conformance > %s resolves to its expect)"), [update conformance](test/a2ui.test.ts "verify:testExists(test/a2ui.test.ts::composed tree update conformance > %s gives its expect)")).
