# Ouro HX & AX for Windows

Ouro's look and manners in WinUI, for Windows apps, plus the agent doors Windows gives apps: App Actions, and an MCP server for the On-device Agent Registry. It lives in [ourostack/ouro-ui-windows](https://github.com/ourostack/ouro-ui-windows).

## What ships today

Release [v0.36.0](https://github.com/ourostack/ouro-ui-windows/releases/tag/v0.36.0) meets core v1.18.26: its tokens and component specs are core's, byte for byte, and its CI checks the hashes in `core-provenance.json`.[^core]

The kit's WinUI 3 controls for core's components include ([the parity matrix](parity.md) lists every one in the newest release): `OuroButton`, `OuroBadge`, `OuroCard`, `OuroItem`, `OuroCheckbox`, `OuroSwitch`, `OuroSelect`, `OuroField`, `OuroTextField`, `OuroSeparator`, `OuroDescriptionList`, `OuroTabs`, `OuroTabBar`, `OuroSidebar`, `OuroItemGroup`, `OuroSwipeActions`, `OuroReorderable`, `OuroConversationList`, `OuroTable`, `OuroMessage`, `OuroReactionBar`, `OuroMessageList`, `OuroComposer`, `OuroPageHeader`, `OuroDialog`, `OuroSheet`, `OuroConfirmDialog` and `OuroUpdateSurface`.[^readme][^install] It also has component-part types—`OuroListButton`, `OuroNavButton`, `OuroSelectBox` and `OuroSidebarButton`—which the matrix lists as source names, not separate web components, plus the composed surface.[^readme] Where the forms differ from the web ones: `OuroSwitch` is a Button with the Toggle pattern, as WinUI's own ToggleSwitch is; `OuroSelect` is a WinUI ComboBox, so its list opens as a flyout; and `OuroField` names a control through `LabeledBy` and help text. `OuroTextField` has the password type with a Show password button, a Clear button and a large size.[^readme][^textfield] A touch drag toward a Sheet's edge dismisses it; a mouse or a pen doesn't drag it. Its Close button and Escape close it too.[^install] The controls follow light and dark mode, a Windows contrast theme, the text size and the animation setting, and draw from core's tokens through one colour path. An `OuroButton` with an `Action` runs it through `Ouro.Actions`.[^readme]

`OuroComposedSurface` draws Ouro's [composed tree](../guides/composed-ui.md), the card an agent composes, from an MCP tool result's `structuredContent.ouro` (`OuroComposedResult.From`). Fields write the data model, a consequential button asks the person first, and a person-only one hands them to the app. To change a card it already shows, the agent sends only what changed, an update in `structuredContent.ouro.update`, and the surface applies it, keeping what the person entered except where the agent set the value. It reads A2UI messages too, with `surface.ShowA2UI(catalog, messages)`, since v0.4.0: send either.[^readme]

`Ouro.Actions` is the runtime the agent doors share. It checks input against the action's schema, keeps idempotency keys, audits calls, asks the person before a consequential action an agent prepared (the default is to refuse), and answers core's typed refusal for a person-only action, naming the action the way a person knows it.[^release] It also reads App Action URIs and serves MCP.[^readme]

Ouro Shop is a sample MSIX whose buttons people press and agents call. It registers its App Actions and an MCP server for the On-device Agent Registry, and has a gallery of every tone and variant.[^readme]

The packages are on [nuget.org](https://www.nuget.org/packages/Ouro.UI.Windows), so there is nothing to sign in to. `Ouro.UI.Windows` brings `Ouro.Actions` with it:[^install]

```sh
dotnet add package Ouro.UI.Windows
```

Your project needs to target `net10.0-windows10.0.26100`.[^target]

An unpackaged app also needs `<EnableMsixTooling>true</EnableMsixTooling>` in its project to include its resources when published. Without it, the app runs from `dotnet build`, but the published app crashes when it opens.[^setup]

Declare actions once in TypeScript, following the kit's [Declare your actions](https://github.com/ourostack/ouro-ui-windows/blob/d04d783bd63e59dadf0e068d84dad876f0f87f90/README.md#declare-your-actions), then generate the catalog, the App Actions file, the MCP bundle manifest and the list of which door carries each action:[^setup]

```sh
dotnet build -t:OuroActions
```

## What is still missing

- **Components.** The [parity matrix](parity.md) lists implementation names, not whether each component passes its shared spec cases.[^matrix] Build a needed missing part in this kit from core's spec and cases.
- **Table's linked rows.** A `rowHref` row is one press instead of a link. A CI job drives NVDA through Guidepup on windows-latest and checks what it says for a sortable header, the sorted column and a row's press target. A row's position and Narrator on a client are unchecked. Tracked in [ourostack/ouro-ui-windows#86](https://github.com/ourostack/ouro-ui-windows/issues/86).
- **A client machine.** The free runner is Windows Server, and it lacks an App Actions runtime, an On-device Agent Registry and Mica. CI proves the package registers both agent doors and that they behave, but not that Windows lists them to agents.[^release]
- **The person check.** Requiring Windows Hello before a person-only action is built and off by default. Whether to turn it on is Ari's decision, and [the person-check note](https://github.com/ourostack/ouro-ui-windows/blob/2138b3d29b89e335857da610ae05eab99511faa1/docs/person-check.md) sets out the question.[^person]
- **Contrast themes.** Under a contrast theme the controls draw the person's system colours, so status tones look alike, and their meaning must also be in words.[^readme]

## When the kit is missing a part

Start or update the shared spec and cases in core, then build the missing part in this kit with WinUI and test it against those cases. Ouro HX for web in WebView2 is not a native fallback; Ouro's kits render in their own platform toolkits ([core's decision](https://github.com/ourostack/ouro-ui-core/blob/main/docs/decisions/2026-11-17-native-kits-no-cross-platform.md)).

## How it is checked

CI runs on GitHub's free `windows-latest` runners, and in its `actions` job on Ubuntu.[^readme] That job runs the runtime's tests and checks that every tone and variant reads at 4.5:1 or better in core's six themes, light and dark.[^readme] The `windows` job builds, packages and installs the MSIX. It then reads the window through UI Automation in light, dark, a contrast theme, with animations off and with text at a larger size. It checks each component against core's claims, samples the pixels of each Button's and Badge's middle row against the fill and label it reports, runs the X-ray and answers the MCP server's confirmation.[^ci][^release]

## Contribute next

- To add or change a part, update its core spec and cases first, then follow the kit's [working notes](https://github.com/ourostack/ouro-ui-windows/blob/2138b3d29b89e335857da610ae05eab99511faa1/AGENTS.md): implement it with an automation peer, add its cases to `SpecCases.cs`, add it to Ouro Shop's gallery, and add its claims to `tools/claims.mts`. CI fails until every claim the spec names passes.[^agents]
- Send changes to [ourostack/ouro-ui-windows](https://github.com/ourostack/ouro-ui-windows) as small pull requests, with auto-merge on.[^agents]
- Core's decision record lists what is left of Windows v0.1.0 beyond the four components: the App Actions catalog and the Agent Registry on a Windows 11 client, and Feel's frame pacing and Mica.[^decision]

A new platform starts from [the guide for platform builders](contributing.md) instead.

[^core]: https://github.com/ourostack/ouro-ui-windows/releases/tag/v0.36.0; https://github.com/ourostack/ouro-ui-windows/blob/8d82bc4a0b14178a72ec1fcede7268d2c00991c7/core-provenance.json; https://github.com/ourostack/ouro-ui-windows/blob/8d82bc4a0b14178a72ec1fcede7268d2c00991c7/.github/workflows/ci.yml#L37-L48 verify:urlOk(https://github.com/ourostack/ouro-ui-windows/releases/tag/v0.36.0) verify:urlOk(https://github.com/ourostack/ouro-ui-windows/blob/8d82bc4a0b14178a72ec1fcede7268d2c00991c7/core-provenance.json) verify:urlOk(https://github.com/ourostack/ouro-ui-windows/blob/8d82bc4a0b14178a72ec1fcede7268d2c00991c7/.github/workflows/ci.yml#L37-L48) verify:equals(scripts/parity-data/versions.json#windows.coreTag)=v1.18.26
[^matrix]: scripts/parity-matrix.test.mjs verify:testExists(scripts/parity-matrix.test.mjs::the parity page separates implementation names and claim mappings from case-pass results)
[^readme]: https://github.com/ourostack/ouro-ui-windows/blob/974c3d4690f83bb974e9e9b12f686603db236eb5/README.md; https://github.com/ourostack/ouro-ui-windows/blob/974c3d4690f83bb974e9e9b12f686603db236eb5/src/Ouro.UI.Windows/OuroPageHeader.cs; https://github.com/ourostack/ouro-ui-windows/blob/974c3d4690f83bb974e9e9b12f686603db236eb5/src/Ouro.UI.Windows/OuroListButton.cs; https://github.com/ourostack/ouro-ui-windows/blob/974c3d4690f83bb974e9e9b12f686603db236eb5/src/Ouro.UI.Windows/OuroNavButton.cs; https://github.com/ourostack/ouro-ui-windows/blob/974c3d4690f83bb974e9e9b12f686603db236eb5/src/Ouro.UI.Windows/OuroSelectBox.cs; https://github.com/ourostack/ouro-ui-windows/blob/974c3d4690f83bb974e9e9b12f686603db236eb5/src/Ouro.UI.Windows/OuroSidebarButton.cs verify:urlOk(https://github.com/ourostack/ouro-ui-windows/blob/974c3d4690f83bb974e9e9b12f686603db236eb5/README.md) verify:urlOk(https://github.com/ourostack/ouro-ui-windows/blob/974c3d4690f83bb974e9e9b12f686603db236eb5/src/Ouro.UI.Windows/OuroPageHeader.cs) verify:urlOk(https://github.com/ourostack/ouro-ui-windows/blob/974c3d4690f83bb974e9e9b12f686603db236eb5/src/Ouro.UI.Windows/OuroListButton.cs) verify:urlOk(https://github.com/ourostack/ouro-ui-windows/blob/974c3d4690f83bb974e9e9b12f686603db236eb5/src/Ouro.UI.Windows/OuroNavButton.cs) verify:urlOk(https://github.com/ourostack/ouro-ui-windows/blob/974c3d4690f83bb974e9e9b12f686603db236eb5/src/Ouro.UI.Windows/OuroSelectBox.cs) verify:urlOk(https://github.com/ourostack/ouro-ui-windows/blob/974c3d4690f83bb974e9e9b12f686603db236eb5/src/Ouro.UI.Windows/OuroSidebarButton.cs)
[^textfield]: https://github.com/ourostack/ouro-ui-windows/blob/93dbd1401a7f28b36f4fa66c4bff8a02f4ad41af/src/Ouro.UI.Windows/OuroTextField.cs verify:urlOk(https://github.com/ourostack/ouro-ui-windows/blob/93dbd1401a7f28b36f4fa66c4bff8a02f4ad41af/src/Ouro.UI.Windows/OuroTextField.cs)
[^install]: https://github.com/ourostack/ouro-ui-windows/blob/65eb72f5a57c6aa97486e12ea8c4d9b4ab3ccc40/README.md verify:urlOk(https://github.com/ourostack/ouro-ui-windows/blob/65eb72f5a57c6aa97486e12ea8c4d9b4ab3ccc40/README.md)
[^target]: https://github.com/ourostack/ouro-ui-windows/blob/65eb72f5a57c6aa97486e12ea8c4d9b4ab3ccc40/src/Ouro.UI.Windows/Ouro.UI.Windows.csproj verify:urlOk(https://github.com/ourostack/ouro-ui-windows/blob/65eb72f5a57c6aa97486e12ea8c4d9b4ab3ccc40/src/Ouro.UI.Windows/Ouro.UI.Windows.csproj)
[^setup]: https://github.com/ourostack/ouro-ui-windows/blob/d04d783bd63e59dadf0e068d84dad876f0f87f90/README.md verify:urlOk(https://github.com/ourostack/ouro-ui-windows/blob/d04d783bd63e59dadf0e068d84dad876f0f87f90/README.md) verify:testExists(scripts/platform-versions.test.mjs::the Windows pages generate actions with the package's build target and explain the published app's resource requirement (#7759))
[^release]: https://github.com/ourostack/ouro-ui-windows/releases/tag/v0.3.0 verify:urlOk(https://github.com/ourostack/ouro-ui-windows/releases/tag/v0.3.0)
[^ci]: https://github.com/ourostack/ouro-ui-windows/blob/2138b3d29b89e335857da610ae05eab99511faa1/.github/workflows/ci.yml verify:urlOk(https://github.com/ourostack/ouro-ui-windows/blob/2138b3d29b89e335857da610ae05eab99511faa1/.github/workflows/ci.yml)
[^agents]: https://github.com/ourostack/ouro-ui-windows/blob/2138b3d29b89e335857da610ae05eab99511faa1/AGENTS.md verify:urlOk(https://github.com/ourostack/ouro-ui-windows/blob/2138b3d29b89e335857da610ae05eab99511faa1/AGENTS.md)
[^person]: https://github.com/ourostack/ouro-ui-windows/blob/2138b3d29b89e335857da610ae05eab99511faa1/docs/person-check.md verify:urlOk(https://github.com/ourostack/ouro-ui-windows/blob/2138b3d29b89e335857da610ae05eab99511faa1/docs/person-check.md)
[^decision]: https://github.com/ourostack/ouro-ui-core/blob/e2ab6ea4072dff1674cecf1b1df70933e4c0f0f9/docs/decisions/2026-11-14-native-kits.md#windows-v010 verify:urlOk(https://github.com/ourostack/ouro-ui-core/blob/e2ab6ea4072dff1674cecf1b1df70933e4c0f0f9/docs/decisions/2026-11-14-native-kits.md#windows-v010)

