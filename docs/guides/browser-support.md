# Browser support[^smoke]

Ouro UI's documented Chromium floor is 150.[^smoke] It is set no higher than the oldest Chromium in the Electron versions that Electron supports, so an app on any of them is covered.

## The floor: Chromium 150[^smoke]

Chromium 149 to 157 can drop every later rule in a stylesheet when an ordinary property has a `shape()` value with a segment that is only a `var()` reference; Chromium 158 fixed it.[^pr] Ouro's affected declarations now read the shape through a custom property instead.[^pr]

- A static check finds the problematic `shape()` segments in ordinary properties.[^static]
- A smoke test loads the built `ouro-base` stylesheet, including `squircleCorners()`'s output, in Chrome for Testing 150.0.7871.46 and checks that a later rule still applies.[^smoke] This checks the stylesheet regression, not every component or platform.[^smoke]
- A separate test checks that CI's main Playwright Chromium is past the affected range; it is not the floor test.[^live]

## Electron and WebView2

Electron supports its three most recent stable major lines.[^electron] On 29 December 2026, the latest releases of those lines were Electron 43.10.1 (Chromium 150.0.7871.250), 44.13.3 (Chromium 152.0.7977.169) and 45.8.2 (Chromium 156.0.8078.159).[^electron43][^electron44][^electron45] The floor includes all three.[^smoke] Electron plans to end support for 43 on 5 January 2027; the floor can stay at 150 after that, because later lines ship a newer Chromium.[^schedule]

The default Evergreen WebView2 Runtime follows the Stable channel of Microsoft Edge rather than a version frozen at build time.[^webview2] A WebView2 app using a fixed version must check its own embedded Chromium version.[^webview2]

## Raising or lowering the floor

Before raising the floor, check Electron's schedule: it must not pass the oldest Chromium in a supported version.[^schedule] Then change these together; a test compares the browser version in all three:[^agree]

- the floor, the browser version and the Electron versions on this page;
- `floorVersion` in `scripts/chromium-floor-smoke.mjs`;
- the download address and its SHA-256 in `.github/workflows/chromium-floor-smoke.yml`.

Keep the static guard for the Chromium 149–157 regression while those versions are supported.[^static]

[^pr]: https://github.com/ourostack/ouro-ui/pull/3494 verify:urlOk(https://github.com/ourostack/ouro-ui/pull/3494)
[^static]: scripts/source-rules.test.mjs verify:testExists(scripts/source-rules.test.mjs::bareVarShapeDecls finds an ordinary property's shape() segment that is only a var(), and clears it once the shape() moves into a custom property)
[^live]: scripts/chromium-range.test.mjs verify:testExists(scripts/chromium-range.test.mjs::CI's installed Chromium (from Playwright, pinned in package.json) is past the 149 to 157 shape()/var() regression range)
[^smoke]: scripts/chromium-floor-smoke.mjs verify:fileLine(scripts/chromium-floor-smoke.mjs, /"150\.0\.7871\.46"/) verify:fileLine(scripts/chromium-floor-smoke.mjs, /the marker rule, positioned after squircleCorners/)
[^agree]: scripts/workflows.test.mjs verify:testExists(scripts/workflows.test.mjs::the Chromium floor smoke downloads, verifies and runs the browser version the smoke test and the browser support page name)
[^schedule]: https://releases.electronjs.org/schedule verify:urlOk(https://releases.electronjs.org/schedule)
[^electron]: https://www.electronjs.org/docs/latest/tutorial/electron-timelines verify:urlOk(https://www.electronjs.org/docs/latest/tutorial/electron-timelines)
[^electron43]: https://github.com/electron/electron/blob/9ce6af67ef5e8dccf6a8584a48618c9b5ad2b117/DEPS#L4-L5 verify:urlOk(https://github.com/electron/electron/blob/9ce6af67ef5e8dccf6a8584a48618c9b5ad2b117/DEPS#L4-L5)
[^electron44]: https://github.com/electron/electron/blob/d08824bbf911dfe2cb78fde33935b3a2e01ba8a8/DEPS#L4-L5 verify:urlOk(https://github.com/electron/electron/blob/d08824bbf911dfe2cb78fde33935b3a2e01ba8a8/DEPS#L4-L5)
[^electron45]: https://github.com/electron/electron/blob/829b69e8cb3579771a0412e5ba35f46aabc55de8/DEPS#L4-L5 verify:urlOk(https://github.com/electron/electron/blob/829b69e8cb3579771a0412e5ba35f46aabc55de8/DEPS#L4-L5)
[^webview2]: https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution verify:urlOk(https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution)
