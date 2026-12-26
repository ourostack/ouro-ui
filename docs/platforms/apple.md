# Ouro HX & AX for Apple

The same colours, motion and manners as this site, in Swift, for iPhone, iPad and Mac, plus the bits that make an app a pleasant host when Siri comes knocking. It lives in [ourostack/ouro-ui-apple](https://github.com/ourostack/ouro-ui-apple).

## What ships today

Release [v1.21.1](https://github.com/ourostack/ouro-ui-apple/releases/tag/v1.21.1) meets core v1.9.0, and v1.2.0 for its A2UI conformance cases: its tokens are core's, byte for byte, and its CI checks the hashes in `core-provenance.json`.[^core] Add it with Swift Package Manager:

```swift
.package(url: "https://github.com/ourostack/ouro-ui-apple.git", exact: "1.21.1")
```

Ask for an exact version, so TestFlight gets the version Ouro Feel tested.[^exact]

Version 0.5.0 adds `OuroA2UI`, which draws agent-composed UI from Ouro HX's A2UI catalog and is proved against all 10 of core v0.7.1's conformance cases.[^a2ui] Version 1.1.0 adds `TextField`, `Checkbox` and `Select` to that catalog, so a person can answer a composed card's fields, with a confirm sheet that shows what will be sent, and `ComposedTree`, which draws a tree that didn't come as A2UI.[^a2ui-1-1] Version 1.2.0 applies an agent's update to a card it already shows, `structuredContent.ouro.update`, with `ComposedSurface(results:catalog:)`, keeping what the person entered except where the update changed it.[^apple-update]

It needs iOS 18 or macOS 15, and Swift 6.1.[^floor] In the box:[^products]

- `OuroHX`, for your app: buttons, badges, cards, item rows and lists, text fields, checkboxes, segmented controls, avatars, page headers, description lists, separators, skeletons, spinners, progress, sync status, empty states, banners, sheets and toasts; `.ouroTheme(.pearl)`, colours and radii in the environment, contrast-aware colours, core's spring and curves (polite under Reduce Motion), one named table of haptics, and fold posture for foldable screens.
- `OuroHXTesting`, for your tests: snapshots in light, dark and increased contrast, `ouroAccessibilityAudit`, and a hinge you can fold from a UI test.
- `OuroAX`, for your app: outcomes and problems shaped field for field like web's `ax-outcome` and `ax-problem`, shared exit codes, and entity queries with fuzzy matching.
- `OuroAXTesting`, for your tests: Siri evaluation wordings and pass rates, and the App Intents X-ray's checks.
- `ouro-ax-xray`, for you and CI: X-rays a built app's App Intents against Ouro AX for Apple's claims.
- `OuroReins`, for your app's UI-free core and its agents: screens as state and actions, driven headless or over a debug-only socket.[^products]
- `OuroFeel`, for your UI tests: checks for the way back, overlays, tap landing, flicker and settle time, among others.[^products] Since v1.11.0 it also checks that the viewport holds still and that chrome floats over content.[^feel-1-11]
- `ouro-ax-skills` and `OuroAXSkillsLintPlugin`: a linter for an app's `Skills.skillsbundle`, from the command line or at build time, with errors pinned to the line.
- `ouro-devicehub`, for a Mac CI job: presses the buttons in Xcode's Device Hub, so a test can fold the simulator.

```swift
import OuroHX

ContentView().ouroTheme(.pearl)
```

## What is coming

Thirteen more `OuroHX` components are on `ouro-ui-apple`'s `main` branch and come in a later release: `OuroDialog`, `OuroConfirmDialog`, `OuroField`, `OuroSwitch`, `OuroSelect` and `OuroTabs` for dialogs, forms and tabs, and `OuroSidebar`, `OuroConversationList`, `OuroMessage`, `OuroMessageList`, `OuroComposer`, `OuroReactionBar` and `OuroTable` for navigation, chat and data.[^next-hx] The [parity matrix](parity.md) stays on the released tag until a release carries them.[^parity-pinned]

Apple opened Siri AI to developers as a preview in the 27.3 betas, and customers get it later.[^siri] On Apple, Siri is the agent and App Intents are the door, so this is where Ouro AX for Apple grows up:

- Tool intents. `OuroAXToolIntent` is written and waiting: it compiles only with the Xcode 27.3 SDK, so apps built with Xcode 27.2 build exactly as they do today.[^fenced]
- App skills. The skills linter ships now, so an app's skills arrive at Siri tidy.[^products]
- SiriEvaluations. Scenario sets built from `OuroAXTesting`'s wordings, with a pass rate for each set of wordings.[^evals]
- The App Intents X-ray. `ouro-ax-xray`, shipping now, checks an app's intents, entities, onscreen annotations and app skills against core's claims for Apple, and says which lane proved each one: the bundle's metadata, AppIntentsTesting, the linter, SiriEvaluations, or a person holding a device.[^xray]

These switch on when you build with the Siri AI SDK. Until then they are written and fenced, and compile to nothing; CI compiles them once its image has Xcode 27.3.[^fenced]

## Read more

- [The README](https://github.com/ourostack/ouro-ui-apple#readme), with an example screen and the theme gallery.
- [Ouro AX for Apple's standard](https://github.com/ourostack/ouro-ui-core/blob/9f6a0aa65c3e74b2d6b3287bc621c8cd12f66d52/standard/ax/surfaces/apple.md), in core.
- [The Platforms page](README.md) and its version table.

[^exact]: https://github.com/ourostack/ouro-ui-apple/issues/548 verify:urlOk(https://github.com/ourostack/ouro-ui-apple/issues/548)
[^core]: https://github.com/ourostack/ouro-ui-apple/releases/tag/v1.21.1; https://github.com/ourostack/ouro-ui-apple/blob/9ec683bdfae91b35459fe1eaf868c5a7ccc262b5/core-provenance.json; https://github.com/ourostack/ouro-ui-apple/blob/9931f6d284f44014648482bde69b114e48b7b7de/.github/workflows/ci.yml#L74-L96 verify:urlOk(https://github.com/ourostack/ouro-ui-apple/releases/tag/v1.21.1) verify:urlOk(https://github.com/ourostack/ouro-ui-apple/blob/9ec683bdfae91b35459fe1eaf868c5a7ccc262b5/core-provenance.json) verify:urlOk(https://github.com/ourostack/ouro-ui-apple/blob/9931f6d284f44014648482bde69b114e48b7b7de/.github/workflows/ci.yml#L74-L96) verify:equals(scripts/parity-data/versions.json#apple.coreTag)=v1.9.0
[^a2ui]: https://github.com/ourostack/ouro-ui-apple/releases/tag/v0.5.0; https://github.com/ourostack/ouro-ui-apple/blob/d096f5f2ac6ada9fcb5fafcd531f287401880d2e/README.md#agent-composed-ui-a2ui verify:urlOk(https://github.com/ourostack/ouro-ui-apple/releases/tag/v0.5.0) verify:urlOk(https://github.com/ourostack/ouro-ui-apple/blob/d096f5f2ac6ada9fcb5fafcd531f287401880d2e/README.md#agent-composed-ui-a2ui)
[^a2ui-1-1]: https://github.com/ourostack/ouro-ui-apple/releases/tag/v1.1.0 verify:urlOk(https://github.com/ourostack/ouro-ui-apple/releases/tag/v1.1.0)
[^floor]: https://github.com/ourostack/ouro-ui-apple/blob/d096f5f2ac6ada9fcb5fafcd531f287401880d2e/Package.swift#L1-L9 verify:urlOk(https://github.com/ourostack/ouro-ui-apple/blob/d096f5f2ac6ada9fcb5fafcd531f287401880d2e/Package.swift#L1-L9)
[^products]: https://github.com/ourostack/ouro-ui-apple/blob/d096f5f2ac6ada9fcb5fafcd531f287401880d2e/README.md#whats-in-the-box; https://github.com/ourostack/ouro-ui-apple/blob/d096f5f2ac6ada9fcb5fafcd531f287401880d2e/Package.swift#L19-L38 verify:urlOk(https://github.com/ourostack/ouro-ui-apple/blob/d096f5f2ac6ada9fcb5fafcd531f287401880d2e/README.md#whats-in-the-box) verify:urlOk(https://github.com/ourostack/ouro-ui-apple/blob/d096f5f2ac6ada9fcb5fafcd531f287401880d2e/Package.swift#L19-L38)
[^feel-1-11]: https://github.com/ourostack/ouro-ui-apple/blob/49d9f9fdfc73caa90acad474cff833501cbaa454/docs/ouro-feel/README.md verify:urlOk(https://github.com/ourostack/ouro-ui-apple/blob/49d9f9fdfc73caa90acad474cff833501cbaa454/docs/ouro-feel/README.md)
[^siri]: https://developer.apple.com/news/?id=gdk2umrf; https://developer.apple.com/documentation/appintents/siri-ai-developer-preview verify:urlOk(https://developer.apple.com/news/?id=gdk2umrf) verify:urlOk(https://developer.apple.com/documentation/appintents/siri-ai-developer-preview)
[^fenced]: https://github.com/ourostack/ouro-ui-apple/blob/d096f5f2ac6ada9fcb5fafcd531f287401880d2e/README.md#siri-ai verify:urlOk(https://github.com/ourostack/ouro-ui-apple/blob/d096f5f2ac6ada9fcb5fafcd531f287401880d2e/README.md#siri-ai)
[^xray]: https://github.com/ourostack/ouro-ui-core/blob/9f6a0aa65c3e74b2d6b3287bc621c8cd12f66d52/standard/ax/surfaces/apple.md#how-each-claim-is-checked; https://github.com/ourostack/ouro-ui-apple/blob/d096f5f2ac6ada9fcb5fafcd531f287401880d2e/README.md#x-ray-your-apps-app-intents verify:urlOk(https://github.com/ourostack/ouro-ui-core/blob/9f6a0aa65c3e74b2d6b3287bc621c8cd12f66d52/standard/ax/surfaces/apple.md#how-each-claim-is-checked) verify:urlOk(https://github.com/ourostack/ouro-ui-apple/blob/d096f5f2ac6ada9fcb5fafcd531f287401880d2e/README.md#x-ray-your-apps-app-intents)
[^evals]: https://github.com/ourostack/ouro-ui-apple/blob/d096f5f2ac6ada9fcb5fafcd531f287401880d2e/README.md#whats-in-the-box verify:urlOk(https://github.com/ourostack/ouro-ui-apple/blob/d096f5f2ac6ada9fcb5fafcd531f287401880d2e/README.md#whats-in-the-box)
[^apple-update]: https://github.com/ourostack/ouro-ui-apple/releases/tag/v1.2.0; https://github.com/ourostack/ouro-ui-apple/blob/dfdcc158b659e6448beec6a290fa161911e04d93/README.md verify:urlOk(https://github.com/ourostack/ouro-ui-apple/releases/tag/v1.2.0) verify:urlOk(https://github.com/ourostack/ouro-ui-apple/blob/dfdcc158b659e6448beec6a290fa161911e04d93/README.md)
[^next-hx]: https://github.com/ourostack/ouro-ui-apple/tree/d8fc1fa845ff44d3edb44e3eb270786a5f61898b/Sources/OuroHX/Components; https://github.com/ourostack/ouro-ui-apple/blob/d8fc1fa845ff44d3edb44e3eb270786a5f61898b/README.md#whats-in-the-box verify:urlOk(https://github.com/ourostack/ouro-ui-apple/tree/d8fc1fa845ff44d3edb44e3eb270786a5f61898b/Sources/OuroHX/Components) verify:urlOk(https://github.com/ourostack/ouro-ui-apple/blob/d8fc1fa845ff44d3edb44e3eb270786a5f61898b/README.md#whats-in-the-box)
[^parity-pinned]: scripts/parity-matrix.mjs; scripts/parity-matrix.test.mjs verify:fileLine(scripts/parity-matrix.mjs, /its components at the release versions\.json pins/) verify:testExists(scripts/parity-matrix.test.mjs::the parity page shows what its data renders)
