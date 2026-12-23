# Changes in this release

- Fix: Item's and Card's shipped tests no longer take another component's nested rule for their own in an app on Tailwind 4.1, where they failed though the page was right ([test](registry/ouro/lib/ouro/testing/page-css.test.ts "verify:testExists(registry/ouro/lib/ouro/testing/page-css.test.ts::hidingConditions > leaves out %s)")).
- Fix: Item's and Card's shipped tests find the rule that hides revealed actions where the app's Tailwind leaves it nested and writes `opacity: 0%`, as Tailwind 4.1 does, so they pass in an app on 4.1 ([test](registry/ouro/lib/ouro/testing/page-css.test.ts "verify:testExists(registry/ouro/lib/ouro/testing/page-css.test.ts::hidingConditions > finds a rule that hides the element: %s)")).
