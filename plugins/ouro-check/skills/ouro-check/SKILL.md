---
name: ouro-check
description: Use when you need to know whether a site, a built app or a page in a test looks, reads and moves right (design, layout, pictures, accessibility, jank, HTTPS) at phone, laptop and 4K sizes in light and dark, without looking at screenshots or recordings. Read its JSON findings; open a close-up only for the finding you are fixing. Also use it before you show a person a screen, mock or capture: it leads to the beauty gate.
---

# Ouro check

Ouro check opens every page at every size you give it, light and dark, and reports what is wrong as JSON, with a small captioned close-up of each finding.[^check-run] Pass and fail come from measurement, so you never need to view a whole page, a contact sheet or a video to know what to fix. [The screen check guide](https://ui.ouroboros.bot/docs/guardrails/#the-screen-check) lists every rule and what it measures.[^guide-rules]

## Before you open a pull request

Run it yourself, on every page you touched, at a phone's sizes first. A finding you meet here costs a minute; the same one in CI costs a run, and on a person's phone it costs their trust.

```sh
curl -fsSL https://ui.ouroboros.bot/check.sh | bash -s -- http://127.0.0.1:8787/ http://127.0.0.1:8787/about --sizes 320x640,390x844,844x390,768x1024,1440x900
```

Fix each finding in the shared layer it comes from (a token, the page's column, the component), so the next page can't have it. Don't waive it: a page that is "not built on Ouro HX" starts over from [Start a new app](https://ui.ouroboros.bot/docs/installing/#start-a-new-app), or, as plain HTML, from [the plain HTML start](https://ui.ouroboros.bot/docs/installing/#plain-html), which has the page, its margins and its type sizes in place. The report lists every waiver, so a reviewer sees each one you add.[^skill-waivers]

Compare headings within each popup's layer. Check focus-ring obstruction against paint in front of its solid focus surface, not the page behind it; the modal regressions exercise both distinctions.[^modal-craft]

## Run it

In an app built on Ouro UI, install it once and run it on the built folder or a URL:

```sh
npx shadcn@latest add ourostack/ouro-ui/ouro-check#<release>
node scripts/ouro/check/check.ts dist --sizes 390x844,1440x900,3840x2160
```

Anywhere else, such as a site you don't own or one with no Node project, one command fetches the newest release's check and runs it on the built folder, or on the address your local server gives:[^latest]

```sh
curl -fsSL https://ui.ouroboros.bot/check.sh | bash -s -- dist --sizes 390x844,1440x900,3840x2160
```

An app whose views have no address (an open chat, a call, a tab) is checked in them by listing the presses that reach each one under `states` in `ouro-check.json`, as Playwright selectors, then passing `--config ouro-check.json`.[^check-states] Each state is checked as a page of its own, named after the page and the state.[^check-states] A press that finds nothing shows up as the state's page not loading, so fix the selector first. List only presses that change what the page shows, and point the check at made-up data:

```json
{ "states": { "/?mock=1": { "a chat open": ["text=Launch planning"], "in the call": ["role=button[name=\"Join\"]"] } } }
```

It needs Node 22.18 or newer.[^node] Leave out `--sizes` to sweep every size from a 320px phone to a 3840px screen. `--themes light` narrows to one theme; `--no-measured` skips the timing rules and the walk. On a shared machine, run one check at a time, never a visible browser.

With custom sizes, add `--large-text` to check each page and state once more at the narrowest selected size, in light mode, with Chromium's default font size set to 32px.[^skill-large-text] These findings are report-only and carry `defaultFontSize: 32`; read them even when the exit code is zero.[^skill-large-text] `text-size-unapplied` means the root text size did not double or its normal-size baseline was unavailable; the visit still checks clipping and off-screen content.[^skill-large-text]

## Read the findings, not the pictures

The log lists up to ten findings under each page's count at a size, one a line: rule, element and what's wrong, marked `✗` when gated and `·` when waived, known or only reported.[^check-lines] A line starting `…` says how many more there are; `report.json` holds them all.[^check-lines]

The exit code says whether there is anything to fix: 0 nothing, 3 findings, 2 a usage problem, 1 the check itself stopped.[^check-exit] A `for-now` finding, a line that stops being true once something happens, never changes the exit code: it prints under "Worth a look".[^for-now-reported] Leave the line out, or tie it to its source with [`settleHtml`](https://ui.ouroboros.bot/docs/settle-html/). `ouro-check/summary.md` is a table of pages by rule. `ouro-check/report.json` has one entry per finding: `page`, `width`, `height`, `theme`, `rule`, `element` (named the same way at every size), `detail` (this size's numbers), `gated`, and `closeUp`, the path of its captioned picture.[^report]

Group the findings by rule and element, so one fix shows once with every size it appears at:[^report]

```sh
jq -r '.findings | group_by(.rule + .element)[] | "\(.[0].rule)\t\(.[0].element)\t\(length) spots\t\(.[0].detail)\t\(.[0].closeUp // "")"' ouro-check/report.json
```

Fix from `rule`, `element` and `detail`. A finding inside an Ouro component is yours to fix in your app's copy ([Changing a component](https://ui.ouroboros.bot/docs/installing/#changing-a-component)). Open the close-up only when those leave you unsure which element it means, and then only that one.

## Make corners nest

For `corners-nest`, make the inner corner a squircle whose radius is the outer radius less its inset. For `squircle-paint`, clip the painted layer to the squircle.[^skill-corners]

If a list redraws during `squircle-paint`, the scan skips the removed row and keeps checking the others.[^skill-redraw] To check its replacement, scan again with that row in place.

When a native window supplies the outer edge, give its radius in CSS pixels in `ouro-check.json`:

```json
{ "windowRadius": 32 }
```

For a native squircle window that extends beyond the viewport, also pass `windowBounds: {x, y, width, height}` in viewport CSS pixels. `x` and `y` may be negative; without bounds, the viewport is the window. For a sweep of different sizes, pass `windowInsets` instead, with non-negative `top`, `right`, `bottom` and `left` distances from the viewport edges.[^skill-window-bounds]

## Hold a rounded theme to its corners

A theme that draws rounded corners declares it in `ouro-check.json`, so `hard-corner` holds the page to them; a theme with square corners leaves it out, and the rule never runs there:[^skill-hard-corner]

```json
{ "corners": "rounded" }
```

`hard-corner` names the theme's base radius when the md step fields and listboxes round with draws under 6px, and each control, popup or raised surface with a corner under 6px, or under a quarter of its shorter side when that is smaller.[^skill-hard-corner] Raise the theme's radius first, since every step scales from it; then round what is left on the theme's radius steps (`rounded-ouro-*`), never a fixed radius of its own.

## Let text flow

A page of text uses the width of its window, and a line ends where the next word doesn't fit. When you write a page, cap neither its column nor its prose at a reading width, set no `text-wrap: pretty` or `balance`, and type no `&nbsp;` between ordinary words and no `<br>` inside a sentence; a last line of one word is fine. [Let text flow](https://ui.ouroboros.bot/docs/guardrails/#let-text-flow) says what to do instead, and how to declare a measure the design really sets. `early-break` names each cause once for the page,[^skill-early-break] and `narrow-text` the rule or the variable that holds prose, or the page's own column, narrow.[^skill-narrow-text]

## Show where content ends

`cut-off-edge` finds scrolling content that vanishes into the same surface before the window edge, and `pane-edge` finds large adjoining panes split by a line, by nothing, or by an interrupted surface step.[^skill-edges] Give the surfaces different theme tokens, and remove the line between panes. `nested-frame` also finds a lighter framed surface inside another frame, even when it is inset or the outer frame clips.[^skill-inset-frame] Drop the inner border.

## Place a popup where it settles

`popup-first-frame` opens the popups the page has and records their boxes as they settle.[^skill-popup-first-frame] It reports a popup that is drawn somewhere other than where it settles, not counting its own scale or fade, so place it there from its first frame, with `position: fixed` for a popup measured against the viewport.[^skill-popup-first-frame] An inline listbox and its search inside the same dialog ride the dialog's entrance; a separately positioned listbox is still checked.[^skill-popup-inline]

## Name every control and picture well

`accessible-name` holds every visible control and meaningful picture (including controls inside popups the walk opens) to core's `name.well-formed` rule: one line, at least one letter or number, no machine id, and including the words the control shows in their order.[^skill-accessible-name] Give icon-only controls spoken words (`"Close"`, not `"×"`), keep ids in code, and mark decorative pictures `alt=""`.

The panel rules read each open menu, popover, dialog, sheet and `data-ouro-panel`, including the popups the check opens.[^skill-panels] `empty-panel` is a panel mostly empty space, `wrapped-short-line` short words that wrap, `boxed-blurb` a decorative card of words with nothing to press, `panel-off-screen` a panel running past the bottom of the screen with nothing to scroll it, and `panel-clip` words its box cuts off. Size the panel to what it holds, give its columns room, drop the card's fill, cap its height and let it scroll.

For `empty-modal`, give a dialog something to read or do beyond its title and close button. A toast's title is its message, even when folded behind another toast.[^skill-toast-message] Don't add a description just to repeat it.

## Read the repository too

Run from a repository's root, the check also reads its tracked files and reports three findings no page shows: `no-duo-layout`, an iPhone app with no iPhone Duo layout, `no-feel-look`, an app whose Ouro Feel tests never call `look()`, and `no-walk`, an app, site, email, command-line tool or MCP server that no `ouro-check.json` records a walk of. For a repository with no pages, run them alone, with no browser:

```sh
node scripts/ouro/check/check.ts repository
```

A run against a live address on the web, or with a config kept outside the root and `.github`, leaves the repository unread.

Each finding says its fix.[^repo-fix] A walk is at least three seats, three candidates for each piece of copy with one kept, and screenshots or an agent's transcript, recorded under `walks` in `ouro-check.json`.[^repo-walk] The format: https://ui.ouroboros.bot/docs/guardrails/#walked-evidence. A test is not a walk.

## Fix, then prove it

Run the check again with the earlier report, and it writes a captioned before and after for each finding gone since:

```sh
node scripts/ouro/check/check.ts dist --before ouro-check/report.json --out ouro-check-after
```

Put the before and after in the pull request as the proof. A finding you keep on purpose gets `data-ouro-allow="<rule>"` and `data-ouro-allow-why="<reason>"` on the element; one without a reason does not count. `blurry-image` can't be waived: an allow or a waiver of it is itself a problem, so give the picture a larger source; `--images-report <file.json>` lists the blurry pictures with the files they drew and the widths they need. To let a new rule report without failing while its findings are fixed, waive it in `ouro-check.json` with the reason, and remove the waiver with the last fix.

## What it can't tell you

A clean report is the floor, not proof that a screen is good: what measurement can decide isn't broken. Whether people understand the screen and finish its task, such as whether they know a form saved or what an action will remove, shows only when you watch them do it, so before you call a screen good, watch a few people do its task.[^floor]

Ask of every element whether the people who made the Mac and the iPhone would ship it, and take out what hasn't earned its place ([the bar](https://ui.ouroboros.bot/docs/design-craft/#the-bar)). Before a person sees a screen, a mock or a capture of either, pass the beauty gate in [Design craft](https://ui.ouroboros.bot/docs/design-craft/#the-beauty-gate): put the captures beside their references at the same size, look at them yourself, then ask independent critics who didn't make it, and fix until they approve.

It decides what measurement can decide. Whether a picture is the right picture, whether the words are the right words, and whether a flow makes sense still need a person or a judge. Line length is checked only against a measure you declare. Jank is measured in headless Chromium at one size and theme; [Ouro Feel](https://github.com/ourostack/ouro-ui/blob/main/feel/README.md) measures a component in the engine an app ships in.

[^skill-waivers]: test:scripts/check/check-command.test.mts::Ouro check's command > the summary lists what the config lets pass, with each reason, what it covered here and where to start over verify:testExists(scripts/check/check-command.test.mts::Ouro check's command > the summary lists what the config lets pass, with each reason, what it covered here and where to start over)
[^repo-fix]: test:scripts/check/check-repository.test.mts::Ouro check's repository rules > each rule has a label and a hint that says how to fix it and where the steps are verify:testExists(scripts/check/check-repository.test.mts::Ouro check's repository rules > each rule has a label and a hint that says how to fix it and where the steps are)
[^repo-walk]: test:scripts/check/check-repository.test.mts::Ouro check's repository rules > a surface passes with a walk in any tracked ouro-check.json: three seats, three candidates for a piece of copy with one chosen, and a real walk; test:scripts/check/check-repository.test.mts::Ouro check's repository rules > a walk that is not one is found, with what it lacks: too few seats, too few candidates, no choice, no file, the wrong kind of file, or only tests verify:testExists(scripts/check/check-repository.test.mts::Ouro check's repository rules > a surface passes with a walk in any tracked ouro-check.json: three seats, three candidates for a piece of copy with one chosen, and a real walk) verify:testExists(scripts/check/check-repository.test.mts::Ouro check's repository rules > a walk that is not one is found, with what it lacks: too few seats, too few candidates, no choice, no file, the wrong kind of file, or only tests)
[^floor]: https://github.com/ourostack/ouro-ui-core/blob/3410bcdc81d46ffb88a35d0b2d605bae3d68a575/docs/decisions/2026-11-19-evidence-from-people.md verify:urlOk(https://github.com/ourostack/ouro-ui-core/blob/3410bcdc81d46ffb88a35d0b2d605bae3d68a575/docs/decisions/2026-11-19-evidence-from-people.md)
[^check-run]: test:scripts/check/check.test.mts::Ouro check > finds each rule on its fail page and nothing on any pass page, with a report, a contact sheet and close-ups verify:testExists(scripts/check/check.test.mts::Ouro check > finds each rule on its fail page and nothing on any pass page, with a report, a contact sheet and close-ups)
[^guide-rules]: test:scripts/agent-plugin.test.mjs::ouro-check agent plugin > the screen check guide names every rule Ouro check reports verify:testExists(scripts/agent-plugin.test.mjs::ouro-check agent plugin > the screen check guide names every rule Ouro check reports)
[^latest]: test:scripts/agent-plugin.test.mjs::ouro-check agent plugin > fetches the newest release's check with check.sh, and names only options Ouro check has verify:testExists(scripts/agent-plugin.test.mjs::ouro-check agent plugin > fetches the newest release's check with check.sh, and names only options Ouro check has)
[^check-states]: test:scripts/check/check-pages.test.mts::Ouro check > checks a state a page reaches by presses as a page of its own, and fails one whose press finds nothing verify:testExists(scripts/check/check-pages.test.mts::Ouro check > checks a state a page reaches by presses as a page of its own, and fails one whose press finds nothing)
[^node]: package.json verify:equals(package.json#devEngines.runtime.version)=>=22.18
[^modal-craft]: test:test/check-design-in-page.test.ts::findDesignIssues: heading-hierarchy > keeps modal headings independent of the page and still checks hierarchy within each layer; test:test/check-clearance-in-page.test.ts::findClearanceIssues: clearance > leaves page paint below a solid focus surface alone and still finds paint in front of it verify:testExists(test/check-design-in-page.test.ts::findDesignIssues: heading-hierarchy > keeps modal headings independent of the page and still checks hierarchy within each layer) verify:testExists(test/check-clearance-in-page.test.ts::findClearanceIssues: clearance > leaves page paint below a solid focus surface alone and still finds paint in front of it)
[^skill-large-text]: test:scripts/check/check-pages.test.mts::Ouro check > doubles Chromium's default text size at one narrow light size, finding vanished content verify:testExists(scripts/check/check-pages.test.mts::Ouro check > doubles Chromium's default text size at one narrow light size, finding vanished content) verify:testExists(scripts/check/check-pages.test.mts::Ouro check > checks content even when the root text size is fixed)
[^skill-hard-corner]: test:scripts/check/check-corners.test.mts::hard-corner runs only where ouro-check.json declares rounded corners, naming the theme's radius and the surfaces it rounds too little verify:testExists(scripts/check/check-corners.test.mts::hard-corner runs only where ouro-check.json declares rounded corners, naming the theme's radius and the surfaces it rounds too little)
[^skill-narrow-text]: test:scripts/check/check-pages.test.mts::Ouro check > flags narrow text held under three quarters of its column at 1440, naming the cap, and passes it under a declared measure; test:test/check-in-page.test.ts::findSizeIssues: narrow-text > flags prose a max-width holds under three quarters of a column at least 900px wide, naming the cap and the rule that set it verify:testExists(scripts/check/check-pages.test.mts::Ouro check > flags narrow text held under three quarters of its column at 1440, naming the cap, and passes it under a declared measure) verify:testExists(test/check-in-page.test.ts::findSizeIssues: narrow-text > flags prose a max-width holds under three quarters of a column at least 900px wide, naming the cap and the rule that set it) verify:testExists(test/check-in-page.test.ts::findSizeIssues: narrow-text > the page's own column > finds one that takes under three fifths of the window with nothing beside it, whatever it holds, and names the variable that sets it)
[^skill-early-break]: test:test/check-wrap-in-page.test.ts::findWrapIssues: early-break > finds each way a line is made to end early, once for each cause, with how many texts it touches and how to take it out verify:testExists(test/check-wrap-in-page.test.ts::findWrapIssues: early-break > finds each way a line is made to end early, once for each cause, with how many texts it touches and how to take it out)
[^skill-corners]: test:scripts/check/check-corners.test.mts::corners-nest compares a surface with the native window only when its radius is supplied; test:scripts/check/check-corners.test.mts::squircle-paint measures fills, borders, outlines, shadows and pseudo-elements on the actual background verify:testExists(scripts/check/check-corners.test.mts::corners-nest compares a surface with the native window only when its radius is supplied) verify:testExists(scripts/check/check-corners.test.mts::squircle-paint measures fills, borders, outlines, shadows and pseudo-elements on the actual background)
[^skill-redraw]: test:test/check-corners-in-page.test.ts::drops a row replaced %s and still reports the next row's paint leak verify:testExists(test/check-corners-in-page.test.ts::drops a row replaced %s and still reports the next row's paint leak)
[^skill-window-bounds]: test:scripts/check/check-corners.test.mts::corners-nest uses native window bounds relative to the viewport; test:scripts/check/check-corners.test.mts::corners-nest resolves native window insets at each viewport size verify:testExists(scripts/check/check-corners.test.mts::corners-nest uses native window bounds relative to the viewport) verify:testExists(scripts/check/check-corners.test.mts::corners-nest resolves native window insets at each viewport size)
[^skill-edges]: test:test/check-design-in-page.test.ts::findDesignIssues: cut-off-edge > finds a scroll list whose rows disappear into the same surface before the window edge; test:test/check-design-in-page.test.ts::findDesignIssues: pane-edge > finds adjoining large panes split by a line or by no surface step verify:testExists(test/check-design-in-page.test.ts::findDesignIssues: cut-off-edge > finds a scroll list whose rows disappear into the same surface before the window edge) verify:testExists(test/check-design-in-page.test.ts::findDesignIssues: pane-edge > finds adjoining large panes split by a line or by no surface step) verify:testExists(test/check-design-in-page.test.ts::findDesignIssues: pane-edge > finds a narrow notch in a pane boundary without mistaking a full-width row for one)
[^skill-inset-frame]: test:test/check-design-in-page.test.ts::findDesignIssues: nested-frame > finds a lighter framed card inside a clipping frame even when it is inset well beyond the hug gap verify:testExists(test/check-design-in-page.test.ts::findDesignIssues: nested-frame > finds a lighter framed card inside a clipping frame even when it is inset well beyond the hug gap)
[^check-exit]: test:scripts/check/check-command.test.mts::Ouro check's command > exits as every Ouro tool does: the Ouro AX kit's 0 ok, 1 error and 2 usage, then 3 for findings verify:testExists(scripts/check/check-command.test.mts::Ouro check's command > exits as every Ouro tool does: the Ouro AX kit's 0 ok, 1 error and 2 usage, then 3 for findings)
[^check-lines]: test:scripts/check/check-command.test.mts::Ouro check's command > prints a line for each finding under its size, on one line each, ten to a size and then how many more verify:testExists(scripts/check/check-command.test.mts::Ouro check's command > prints a line for each finding under its size, on one line each, ten to a size and then how many more) verify:fileLine(registry/ouro/check/run.ts, /^const LINES = 10;$/)
[^for-now-reported]: test:scripts/check/check.test.mts::Ouro check > finds each rule on its fail page and nothing on any pass page, with a report, a contact sheet and close-ups verify:testExists(scripts/check/check.test.mts::Ouro check > finds each rule on its fail page and nothing on any pass page, with a report, a contact sheet and close-ups) verify:fileLine(scripts/check/check.test.mts, /only for-now is reported without failing/)
[^report]: registry/ouro/check/run.ts; test:scripts/check/check-pages.test.mts::Ouro check > names an axe finding the same at every size, whatever the other rules marked on the page verify:fileLine(registry/ouro/check/run.ts, /^  element: string;$/) verify:fileLine(registry/ouro/check/run.ts, /^  gated: boolean;$/) verify:fileLine(registry/ouro/check/run.ts, /^  closeUp\?: string;$/) verify:testExists(scripts/check/check-pages.test.mts::Ouro check > names an axe finding the same at every size, whatever the other rules marked on the page)
[^skill-toast-message]: test:test/check-first-run-in-page.test.ts::findFirstRunIssues: empty-modal > counts a toast's message as content in front and folded behind another toast verify:testExists(test/check-first-run-in-page.test.ts::findFirstRunIssues: empty-modal > counts a toast's message as content in front and folded behind another toast)
[^skill-panels]: test:test/check-panel-in-page.test.ts::findPanelIssues: empty-panel > finds a wide panel with its links in one narrow column, with the share it fills verify:testExists(test/check-panel-in-page.test.ts::findPanelIssues: empty-panel > finds a wide panel with its links in one narrow column, with the share it fills)
[^skill-popup-first-frame]: test:test/check-popup-in-page.test.ts::popup-first-frame > finds a popup drawn inside a layer far down the page and then moved to where it settles verify:testExists(test/check-popup-in-page.test.ts::popup-first-frame > finds a popup drawn inside a layer far down the page and then moved to where it settles)
[^skill-popup-inline]: test:test/check-popup-in-page.test.ts::popup-first-frame > does not mistake a sheet's inline search results for a popup when they ride the sheet's entrance; test:test/check-popup-in-page.test.ts::popup-first-frame > still judges an independently positioned listbox inside the same dialog as its input verify:testExists(test/check-popup-in-page.test.ts::popup-first-frame > does not mistake a sheet's inline search results for a popup when they ride the sheet's entrance) verify:testExists(test/check-popup-in-page.test.ts::popup-first-frame > still judges an independently positioned listbox inside the same dialog as its input)
[^skill-accessible-name]: test:scripts/check/check-accessible-name.test.mts::Ouro check: accessible-name > reports empty, multi-line, symbol-only, machine-id and mismatched names on controls and pictures, and passes valid ones; test:scripts/check/check-accessible-name.test.mts::Ouro check: accessible-name > judges controls inside a popup the walk opens verify:testExists(scripts/check/check-accessible-name.test.mts::Ouro check: accessible-name > reports empty, multi-line, symbol-only, machine-id and mismatched names on controls and pictures, and passes valid ones) verify:testExists(scripts/check/check-accessible-name.test.mts::Ouro check: accessible-name > judges controls inside a popup the walk opens)
