# Ouro HX & AX for Android

Ouro's look and manners in Jetpack Compose, for Android apps, plus the agent door Android gives apps: AppFunctions. It lives in [ourostack/ouro-ui-android](https://github.com/ourostack/ouro-ui-android).

Nobody here owns an Android phone or tablet. The kit is checked on emulators in GitHub's CI, not on a real device, so if you have one and want to help, you're very welcome.[^devices]

## What ships today

Release [v0.16.2](https://github.com/ourostack/ouro-ui-android/releases/tag/v0.16.2) meets core v1.17.14: its tokens, component specs and action generator are core's, byte for byte, and its CI checks the hashes in `core-provenance.json`.[^core]

The kit has twenty-eight of core's components as composables, where web has every component in the catalog ([the parity matrix](parity.md) counts their names): `OuroButton`, `OuroBadge`, `OuroCard`, `OuroItem`, `OuroCheckbox`, `OuroSwitch`, `OuroSelect`, `OuroField`, `OuroTextField`, `OuroSeparator`, `OuroDescriptionList`, `OuroTabs`, `OuroTabBar`, `OuroSidebar`, `OuroItemGroup`, `OuroSwipeActions`, `OuroReorderable`, `OuroConversationList`, `OuroTable`, `OuroMessage`, `OuroReactionBar`, `OuroMessageList`, `OuroComposer`, `OuroPageHeader`, `OuroDialog`, `OuroSheet`, `OuroConfirmDialog` and `OuroUpdateSurface`, inside `OuroTheme`, which carries core's six themes in light and dark, increased contrast and reduced motion.[^readme]

`OuroComposedSurface` draws Ouro's [composed tree](../guides/composed-ui.md), the card an agent composes, from an MCP tool result's `structuredContent.ouro` (`OuroComposed.read`). Fields write the data model, a consequential button asks the person first, and a person-only one hands them to the app. To change a card it already shows, the agent sends only what changed, an update in `structuredContent.ouro.update`, and `OuroComposedState` applies it, keeping what the person entered except where the agent set the value. It reads A2UI messages too, with `card.receiveA2UI(messages)`, since v0.4.0: send either.[^readme]

`ouro-actions` is the runtime the actions run on, so a person's press and an agent's AppFunction call take one path. In the sample, place order is person-only: it has a person door and a typed refusal for agents, in place of an AppFunction. From v0.5.0 on, a consequential action an agent calls asks the person with a built-in confirmation: it opens at once when the app is on screen, and through a notification when the app is in the background.[^confirm] When nothing can ask, or the person never answers, the call is refused, and an app can replace the confirmation with its own `confirm`.[^confirm]

Declare actions once in TypeScript with core's `defineAction`, then run core's `ouro-actions-android.mts` to write `OuroActions.kt` (one AppFunction per action an agent may call) and `doors.json` (which door carries each action, and why not). The sample, Ouro Shop, does exactly that.[^readme]

The libraries are on Maven Central, so an app adds no repository of ours:[^maven]

```kotlin
// settings.gradle.kts
dependencyResolutionManagement {
    repositories {
        google(); mavenCentral()
    }
}
// build.gradle.kts
dependencies { implementation("bot.ouro.ui:ouro-hx:0.16.2") }
```

Your app needs compileSdk 37 or later, even for the components alone,[^compile-sdk] and AppFunctions need AGP 9.1 or later too.[^maven]

## What is still missing

- **A real device.** Only emulators so far, and the X-ray runs on Google's API 37 test image, because the full Google APIs image crashes its compositor under software rendering.[^ci]
- **Components.** The [parity matrix](parity.md) lists implementation names, not whether each component passes its shared spec cases.[^matrix] Build a needed missing part in this kit from core's spec and cases.
- **Table's linked rows.** A linked row is one button instead of a link. CI proves what TalkBack itself speaks for a column header, the sorted column and a row, once focus is on each node, on an emulator with TalkBack built from source.[^talkback-proof] TalkBack's own swipes forward and back through the table are proven the same way.[^maven] A press on the row staying one press is read from the agent tree, not from speech.

## When the kit is missing a part

Start or update the shared spec and cases in core, then build the missing part in this kit with Jetpack Compose and test it against those cases. Ouro HX for web in a WebView is not a native fallback; Ouro's kits render in their own platform toolkits ([core's decision](https://github.com/ourostack/ouro-ui-core/blob/main/docs/decisions/2026-11-17-native-kits-no-cross-platform.md)).

## How it is checked

The `build` job runs core's component claims in Robolectric, reading the semantics tree and sampling pixels, and checks the snapshots. The `emulator` job runs the sample's X-ray on an Android emulator: the AppFunctions Android indexed against the declarations, the buttons on screen, an agent's add through the handler a person presses, an agent's share asking the person (Allow, Don't, Back and the notification), and the person-only refusal. The `generated` job checks the vendored core files' hashes and that the sample's generated Kotlin matches its declarations.[^ci]

## Contribute next

- Send changes to [ourostack/ouro-ui-android](https://github.com/ourostack/ouro-ui-android) as small pull requests, from a fork if you like. Collaborators join as outside collaborators.[^devices]
- To add or change a part, update its core spec and cases first, then implement it in Compose and add its cases and claims to the kit's tests and the sample's gallery. CI fails until every claim its spec names passes.[^readme]

A new platform starts from [the guide for platform builders](contributing.md) instead.

[^core]: https://github.com/ourostack/ouro-ui-android/releases/tag/v0.16.2; https://github.com/ourostack/ouro-ui-android/blob/1f8c02a30aff9b421a63e1c2337d889320ee08ab/core-provenance.json; https://github.com/ourostack/ouro-ui-android/blob/1f8c02a30aff9b421a63e1c2337d889320ee08ab/.github/workflows/ci.yml#L37-L48 verify:urlOk(https://github.com/ourostack/ouro-ui-android/releases/tag/v0.16.2) verify:urlOk(https://github.com/ourostack/ouro-ui-android/blob/1f8c02a30aff9b421a63e1c2337d889320ee08ab/core-provenance.json) verify:urlOk(https://github.com/ourostack/ouro-ui-android/blob/1f8c02a30aff9b421a63e1c2337d889320ee08ab/.github/workflows/ci.yml#L37-L48) verify:equals(scripts/parity-data/versions.json#android.coreTag)=v1.17.14
[^devices]: https://github.com/ourostack/ouro-ui-android/issues/3 verify:urlOk(https://github.com/ourostack/ouro-ui-android/issues/3)
[^matrix]: scripts/parity-matrix.test.mjs verify:testExists(scripts/parity-matrix.test.mjs::the parity page separates implementation names and claim mappings from case-pass results)
[^readme]: https://github.com/ourostack/ouro-ui-android/blob/1f8c02a30aff9b421a63e1c2337d889320ee08ab/README.md; https://github.com/ourostack/ouro-ui-android/blob/1f8c02a30aff9b421a63e1c2337d889320ee08ab/ouro-hx/src/test/kotlin/bot/ouro/ui/hx/ClaimsTest.kt; https://github.com/ourostack/ouro-ui-android/blob/1f8c02a30aff9b421a63e1c2337d889320ee08ab/ouro-hx/src/main/kotlin/bot/ouro/ui/hx/OuroPageHeader.kt; https://github.com/ourostack/ouro-ui-android/blob/1f8c02a30aff9b421a63e1c2337d889320ee08ab/ouro-hx/src/main/kotlin/bot/ouro/ui/hx/OuroUpdateSurface.kt verify:urlOk(https://github.com/ourostack/ouro-ui-android/blob/1f8c02a30aff9b421a63e1c2337d889320ee08ab/README.md) verify:urlOk(https://github.com/ourostack/ouro-ui-android/blob/1f8c02a30aff9b421a63e1c2337d889320ee08ab/ouro-hx/src/test/kotlin/bot/ouro/ui/hx/ClaimsTest.kt) verify:urlOk(https://github.com/ourostack/ouro-ui-android/blob/1f8c02a30aff9b421a63e1c2337d889320ee08ab/ouro-hx/src/main/kotlin/bot/ouro/ui/hx/OuroPageHeader.kt) verify:urlOk(https://github.com/ourostack/ouro-ui-android/blob/1f8c02a30aff9b421a63e1c2337d889320ee08ab/ouro-hx/src/main/kotlin/bot/ouro/ui/hx/OuroUpdateSurface.kt)
[^ci]: https://github.com/ourostack/ouro-ui-android/blob/8ba5196a9e9062e495dde8c23f136913094cbdf4/.github/workflows/ci.yml; https://github.com/ourostack/ouro-ui-android/blob/e38acea984aa202707f6a0c8ea9c6fd889aabf1f/samples/shop/src/androidTest/kotlin/bot/ouro/shop/ConfirmTest.kt verify:urlOk(https://github.com/ourostack/ouro-ui-android/blob/8ba5196a9e9062e495dde8c23f136913094cbdf4/.github/workflows/ci.yml) verify:urlOk(https://github.com/ourostack/ouro-ui-android/blob/e38acea984aa202707f6a0c8ea9c6fd889aabf1f/samples/shop/src/androidTest/kotlin/bot/ouro/shop/ConfirmTest.kt)
[^maven]: https://github.com/ourostack/ouro-ui-android/blob/2a2349bb3b689d665d2c58a061e8f20d25fc8232/README.md verify:urlOk(https://github.com/ourostack/ouro-ui-android/blob/2a2349bb3b689d665d2c58a061e8f20d25fc8232/README.md)
[^decision]: https://github.com/ourostack/ouro-ui-core/blob/e90f749fdb14e738aad01141d18c03f6cc18d99c/docs/decisions/2026-11-14-android-kit.md verify:urlOk(https://github.com/ourostack/ouro-ui-core/blob/e90f749fdb14e738aad01141d18c03f6cc18d99c/docs/decisions/2026-11-14-android-kit.md)
[^confirm]: https://github.com/ourostack/ouro-ui-android/releases/tag/v0.5.0; https://github.com/ourostack/ouro-ui-android/blob/e38acea984aa202707f6a0c8ea9c6fd889aabf1f/README.md#L85-L104 verify:urlOk(https://github.com/ourostack/ouro-ui-android/releases/tag/v0.5.0) verify:urlOk(https://github.com/ourostack/ouro-ui-android/blob/e38acea984aa202707f6a0c8ea9c6fd889aabf1f/README.md#L85-L104)
[^compile-sdk]: https://github.com/ourostack/ouro-ui-android/blob/2a2349bb3b689d665d2c58a061e8f20d25fc8232/ouro-hx/build.gradle.kts verify:urlOk(https://github.com/ourostack/ouro-ui-android/blob/2a2349bb3b689d665d2c58a061e8f20d25fc8232/ouro-hx/build.gradle.kts)

[^talkback-proof]: https://github.com/ourostack/ouro-ui-android/pull/94 verify:urlOk(https://github.com/ourostack/ouro-ui-android/pull/94)
