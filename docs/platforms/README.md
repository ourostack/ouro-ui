# Platforms

Ouro HX is how an app treats people, and Ouro AX is how it treats agents. Neither cares much what the app is written in, so they travel: one core of tokens and standards, and a platform kit wherever someone has packed a bag.

## Where they live

A platform gets its own repository and pins a release of [Ouro UI core](https://github.com/ourostack/ouro-ui-core), the part that holds on any platform. Today core holds Ouro HX's tokens, what Ouro HX's components promise as claims, Ouro AX for Apple's claims, and the one action model and its claims; Ouro HX's design language and web's Ouro AX standard move in later.[^core-today] A platform takes core's files from a release tag, never from a branch, and its CI checks that they arrived unchanged.[^pinning]

- [Ouro HX & AX for web](https://ui.ouroboros.bot/) lives in `ourostack/ouro-ui`: the components, the AX kit for command lines, HTTP and MCP, and this site.[^web-home]
- [Ouro HX & AX for Apple](apple.md) is a Swift package for iPhone, iPad and Mac, with Siri as the agent at the door.
- [Ouro HX & AX for Windows](windows.md) is a WinUI kit, at the release the list below names, with App Actions and an MCP server as its agent doors.[^windows-release]
- [Ouro HX & AX for Android](android.md) is a Compose kit, at the release the list below names, with AppFunctions as its agent door, checked on emulators because nobody here owns an Android device.[^android-release]
- [Ouro HX & AX for your platform](your-platform.md) is the door we left open for whatever comes next.

The kits are written in their platforms' own toolkits, and there is no Flutter, React Native or other cross-platform kit, on purpose, and none is planned: agents now write each platform's native app, so sharing one implementation no longer pays for the compromise in how it feels ([the decision](https://github.com/ourostack/ouro-ui-core/blob/5f520a112feb806aa51a8e8bf6a716acdcdf6a54/docs/decisions/2026-11-17-native-kits-no-cross-platform.md)).[^native] Agents compose interfaces for these kits in Ouro's [composed tree](../guides/composed-ui.md), which every kit draws ([Apple](https://github.com/ourostack/ouro-ui-apple/blob/f7a6d9e0f0e2f93a1e81b159d55137033a274de6/Sources/OuroA2UI/ComposedSurface.swift), [Windows](https://github.com/ourostack/ouro-ui-windows/blob/2138b3d29b89e335857da610ae05eab99511faa1/src/Ouro.UI.Windows/OuroComposedSurface.cs), [Android](https://github.com/ourostack/ouro-ui-android/blob/8ba5196a9e9062e495dde8c23f136913094cbdf4/ouro-hx/src/main/kotlin/bot/ouro/ui/hx/OuroComposedSurface.kt)).[^kits-draw]

## Which core they meet

- **Web:** [v1.3.1499](https://github.com/ourostack/ouro-ui/releases/tag/v1.3.1499)[^web-release] meets core v1.18.42, for its tokens. Core's parity check compares its web stylesheets with web's, byte for byte.[^web-core]

- **Apple:** [v1.27.0](https://github.com/ourostack/ouro-ui-apple/releases/tag/v1.27.0)[^apple-release] meets core v1.17.27. The release's `core-provenance.json` names the tag and each file's SHA-256, and CI checks the hashes.[^apple-core]

- **Android:** [v0.33.0](https://github.com/ourostack/ouro-ui-android/releases/tag/v0.33.0)[^android-release] meets core v1.18.12. The release's `core-provenance.json` names the tag and each file's SHA-256, and CI checks the hashes.[^android-core]

- **Windows:** [v0.30.0](https://github.com/ourostack/ouro-ui-windows/releases/tag/v0.30.0)[^windows-release] meets core v1.18.16. The release's `core-provenance.json` names the tag and each file's SHA-256, and CI checks the hashes.[^windows-core]

Core's newest release is v1.18.42.[^core-latest] Web's line names the web release that core's parity check compares against, which can be older than web's [latest release](https://github.com/ourostack/ouro-ui/releases/latest).

To adopt the kits together, take a release set: releases that record the same core minor version.[^release-sets] Core writes it to [`release-sets.json`](https://github.com/ourostack/ouro-ui-core/blob/main/release-sets.json) when core releases. [Ouro UI at a company](../guides/company.md#what-a-procurement-review-asks) has the support and security terms.[^release-sets]

## Parity between web and Apple

The [Apple section of the site](https://ui.ouroboros.bot/apple/#parity) has the parity tables. They come from core's component claims, which name the web test and the Apple test behind a promise, and from core's action claims. Where web or Apple lacks a test, the table says so.

The [parity matrix](parity.md) puts every component name and claim mapping on web, Apple, Android and Windows side by side.[^parity-matrix] Its implementation names and claim mappings are not spec-case pass results.[^parity-matrix]

## Building one

Start with the [guide for platform builders](contributing.md): the contract a platform meets, and how a pull request with a link to your work becomes `ouro-ui-<platform>`.

[^pinning]: https://github.com/ourostack/ouro-ui-core/blob/9f6a0aa65c3e74b2d6b3287bc621c8cd12f66d52/README.md#pinning-a-core-release verify:urlOk(https://github.com/ourostack/ouro-ui-core/blob/9f6a0aa65c3e74b2d6b3287bc621c8cd12f66d52/README.md#pinning-a-core-release)
[^core-today]: https://github.com/ourostack/ouro-ui-core/blob/3ff42918ed91d5b99930d31a04b751b5c9e8551d/README.md verify:urlOk(https://github.com/ourostack/ouro-ui-core/blob/3ff42918ed91d5b99930d31a04b751b5c9e8551d/README.md)
[^web-home]: https://github.com/ourostack/ouro-ui/blob/d20002696a60ce07f234d12b542cbd457b84e4b0/docs/guides/ax-conformance.md verify:urlOk(https://github.com/ourostack/ouro-ui/blob/d20002696a60ce07f234d12b542cbd457b84e4b0/docs/guides/ax-conformance.md)
[^parity-matrix]: scripts/parity-matrix.test.mjs verify:testExists(scripts/parity-matrix.test.mjs::the parity page shows what its data renders)
[^native]: https://github.com/ourostack/ouro-ui-core/blob/5f520a112feb806aa51a8e8bf6a716acdcdf6a54/docs/decisions/2026-11-17-native-kits-no-cross-platform.md verify:urlOk(https://github.com/ourostack/ouro-ui-core/blob/5f520a112feb806aa51a8e8bf6a716acdcdf6a54/docs/decisions/2026-11-17-native-kits-no-cross-platform.md)
[^kits-draw]: docs/guides/composed-ui.md; https://github.com/ourostack/ouro-ui-apple/blob/f7a6d9e0f0e2f93a1e81b159d55137033a274de6/Sources/OuroA2UI/ComposedSurface.swift; https://github.com/ourostack/ouro-ui-windows/blob/2138b3d29b89e335857da610ae05eab99511faa1/src/Ouro.UI.Windows/OuroComposedSurface.cs; https://github.com/ourostack/ouro-ui-android/blob/8ba5196a9e9062e495dde8c23f136913094cbdf4/ouro-hx/src/main/kotlin/bot/ouro/ui/hx/OuroComposedSurface.kt verify:fileLine(docs/guides/composed-ui.md, /Every kit draws the tree natively/) verify:urlOk(https://github.com/ourostack/ouro-ui-apple/blob/f7a6d9e0f0e2f93a1e81b159d55137033a274de6/Sources/OuroA2UI/ComposedSurface.swift) verify:urlOk(https://github.com/ourostack/ouro-ui-windows/blob/2138b3d29b89e335857da610ae05eab99511faa1/src/Ouro.UI.Windows/OuroComposedSurface.cs) verify:urlOk(https://github.com/ourostack/ouro-ui-android/blob/8ba5196a9e9062e495dde8c23f136913094cbdf4/ouro-hx/src/main/kotlin/bot/ouro/ui/hx/OuroComposedSurface.kt)
[^release-sets]: https://github.com/ourostack/ouro-ui-core/blob/86774a9fb980c62b751969417f3a3d5145ad2c26/release-sets.json; https://github.com/ourostack/ouro-ui-core/blob/86774a9fb980c62b751969417f3a3d5145ad2c26/docs/decisions/2026-11-19-release-sets-support-company-registry.md verify:urlOk(https://github.com/ourostack/ouro-ui-core/blob/86774a9fb980c62b751969417f3a3d5145ad2c26/release-sets.json) verify:urlOk(https://github.com/ourostack/ouro-ui-core/blob/86774a9fb980c62b751969417f3a3d5145ad2c26/docs/decisions/2026-11-19-release-sets-support-company-registry.md)
[^web-release]: https://github.com/ourostack/ouro-ui/releases/tag/v1.3.1499 verify:urlOk(https://github.com/ourostack/ouro-ui/releases/tag/v1.3.1499) verify:equals(scripts/parity-data/parity.json#webTag)=v1.3.1499

[^web-core]: https://github.com/ourostack/ouro-ui-core/blob/144cf7c7f47557e17da303a68691a7e5d680c8c4/parity.json; https://github.com/ourostack/ouro-ui-core/releases/tag/v1.18.42 verify:urlOk(https://github.com/ourostack/ouro-ui-core/blob/144cf7c7f47557e17da303a68691a7e5d680c8c4/parity.json) verify:urlOk(https://github.com/ourostack/ouro-ui-core/releases/tag/v1.18.42) verify:equals(scripts/parity-data/parity.json#webTag)=v1.3.1499 verify:equals(scripts/parity-data/provenance.json#coreTag)=v1.18.42

[^apple-release]: https://github.com/ourostack/ouro-ui-apple/releases/tag/v1.27.0 verify:urlOk(https://github.com/ourostack/ouro-ui-apple/releases/tag/v1.27.0) verify:equals(scripts/parity-data/versions.json#apple.tag)=v1.27.0

[^apple-core]: https://github.com/ourostack/ouro-ui-apple/blob/7f85e188b1555ffd5a668b601ce5c9d9f7d80148/core-provenance.json; https://github.com/ourostack/ouro-ui-apple/blob/9931f6d284f44014648482bde69b114e48b7b7de/.github/workflows/ci.yml#L74-L96 verify:urlOk(https://github.com/ourostack/ouro-ui-apple/blob/7f85e188b1555ffd5a668b601ce5c9d9f7d80148/core-provenance.json) verify:urlOk(https://github.com/ourostack/ouro-ui-apple/blob/9931f6d284f44014648482bde69b114e48b7b7de/.github/workflows/ci.yml#L74-L96) verify:equals(scripts/parity-data/versions.json#apple.coreTag)=v1.17.27

[^windows-release]: https://github.com/ourostack/ouro-ui-windows/releases/tag/v0.30.0 verify:urlOk(https://github.com/ourostack/ouro-ui-windows/releases/tag/v0.30.0) verify:equals(scripts/parity-data/versions.json#windows.tag)=v0.30.0

[^windows-core]: https://github.com/ourostack/ouro-ui-windows/blob/8bb12dcd361d0498506fa4f92d8ead1a5f356b99/core-provenance.json; https://github.com/ourostack/ouro-ui-windows/blob/8bb12dcd361d0498506fa4f92d8ead1a5f356b99/.github/workflows/ci.yml#L37-L48 verify:urlOk(https://github.com/ourostack/ouro-ui-windows/blob/8bb12dcd361d0498506fa4f92d8ead1a5f356b99/core-provenance.json) verify:urlOk(https://github.com/ourostack/ouro-ui-windows/blob/8bb12dcd361d0498506fa4f92d8ead1a5f356b99/.github/workflows/ci.yml#L37-L48) verify:equals(scripts/parity-data/versions.json#windows.coreTag)=v1.18.16

[^android-release]: https://github.com/ourostack/ouro-ui-android/releases/tag/v0.33.0 verify:urlOk(https://github.com/ourostack/ouro-ui-android/releases/tag/v0.33.0) verify:equals(scripts/parity-data/versions.json#android.tag)=v0.33.0

[^android-core]: https://github.com/ourostack/ouro-ui-android/blob/c4239863b22ebb019c53fbc2d46fb3607af87775/core-provenance.json; https://github.com/ourostack/ouro-ui-android/blob/c4239863b22ebb019c53fbc2d46fb3607af87775/.github/workflows/ci.yml#L37-L48 verify:urlOk(https://github.com/ourostack/ouro-ui-android/blob/c4239863b22ebb019c53fbc2d46fb3607af87775/core-provenance.json) verify:urlOk(https://github.com/ourostack/ouro-ui-android/blob/c4239863b22ebb019c53fbc2d46fb3607af87775/.github/workflows/ci.yml#L37-L48) verify:equals(scripts/parity-data/versions.json#android.coreTag)=v1.18.12

[^core-latest]: https://github.com/ourostack/ouro-ui-core/releases/tag/v1.18.42 verify:urlOk(https://github.com/ourostack/ouro-ui-core/releases/tag/v1.18.42) verify:equals(scripts/parity-data/provenance.json#coreTag)=v1.18.42
