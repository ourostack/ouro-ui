# Design craft

How to judge whether a screen, or a door agents use, is good and not just unbroken: the bar both share, the beauty gate a screen, mock or capture passes before a person sees it, and the AX gate a door passes before agents rely on it. [Ouro check](guardrails.md#the-screen-check) and the [AX X-ray](ax-conformance.md) find what measurement can decide and are the floor; this guide covers what is left: whether the thing is beautiful, clear and right for the platform it runs on.

## The bar

Ask of every little thing a person or an agent meets, from a pixel or a control to a command, a flag or a line of output, whether the people who made the Mac and the iPhone would ship it. If they wouldn't, it isn't ready. "Not ugly" is not the bar, and neither is "better than what we had". Seat the panel: Steve Jobs (ruthless focus, the back of the fence finished too), Steve Wozniak (engineering elegance, speed and joy), Satya Nadella (empathy for the people who use it), Jony Ive (craft, honest materials, subtraction), Tony Fadell (the whole journey), Craig Federighi (the platform's own feel) and Susan Kare (warmth, clarity, a human touch). Then hold it against the anti-patrons: Anti-Clippy (uninvited chrome, such as an opaque shelf or banner, or a nagging nudge), Anti-Siri (a pretty shell over broken basics, or a cop-out) and Anti-Cortana (AI bolted on for show).

- **Make restraint the first cut.** Let each element earn its place: ask what breaks if it goes, and if nothing does, take it out.
- **Ask a reference product for reasons and jobs, never for items to copy** ([steal, don't copy](#steal-dont-copy)).
- **Build the basics people use every day, and build them well.** Keep restraint for what no job needs: never cut a job people do.
- **Let every line of a doc earn its place too.** Write only what is true now, and leave out history such as "was X, now Y", "no longer", "superseded" or a dated quote kept to show what changed: git keeps it, and the next agent to read the doc takes it for the present.
- **Give agents the same care, with the agent as the person.** Ask the same lenses of a door agents use, such as a command line, an HTTP API or an MCP server:

| Lens | Asks of a door |
| --- | --- |
| Ive: craft | Does every command, flag and line of output earn its place? Is there one way to do each thing? |
| Fadell: the journey | Can a fresh agent with only `--help` do a real job right the first time? Does a failure say what happened and give the next command? |
| Federighi: the platform | Does it behave as agents expect of a command line, HTTP or MCP, with [Ouro AX's claims](ax-standard.md) holding as the floor? |
| Anti-Clippy, Anti-Siri, Anti-Cortana | Does anything arrive that no job asked for (a call, step, prompt or line of output)? Does every everyday job work, with a next command instead of a cop-out? Is any AI there for show? |

Use the same proof on both sides: fresh users doing real tasks, judged independently, never a score. Before you show a scope or a design, follow the [`the-bar` skill](https://github.com/ourostack/ouro-ui/blob/main/.agents/skills/the-bar/SKILL.md), which agents load when they scope or design: jobs first, cut first, then a fresh agent checks every item. Pass the [beauty gate](#the-beauty-gate) for a screen and the [AX gate](#the-ax-gate) for a door.

## Judge a screen

Work through these in order. Ask each as a question of the screen in front of you, then make the fix.

1. **Find the one thing.** Name the screen's main job in a sentence. Make what serves it the largest, clearest thing on the screen, and let everything else step back in size, weight and colour.
2. **Make every element earn its place.** For each element, ask what breaks if it goes. If nothing does, delete it. Prefer taking away to adding: a second border, a label that repeats a heading, an icon beside words that already say it, a card around something that needs no card. Apply the same question to words: the app does not explain itself, say who makes it, or name anybody a person using it would not know. For an empty field's hint, use a real question or a real example; don't ask people to fill in blanks.
3. **Put each thing where it belongs, once.** A control reads as acting on the region it sits in. Put app-wide navigation in the window's toolbar or sidebar, a pane's own actions in that pane's header, and an item's actions on the item. Keep always-on chrome, such as the window's toolbar, to controls that apply everywhere; an action for one place lives in that place's own surface. Give each action one control on a screen, not two.
4. **Keep the rhythm.** Choose each padding and margin on purpose, from the theme's spacing steps, and repeat the same gap for the same relationship. Ouro check's `off-scale` rule reports spacing an app wrote off the steps.[^off-scale] Align edges that should line up, judged by what is painted rather than an invisible wrapper box: in a one-to-one or avatarless conversation where avatars are omitted, leave out the avatar gutter (`avatar={false}`) so incoming and outgoing bubbles share symmetric margins instead of leaving dead space on one side. Keep distinct Z-planes apart horizontally as well as vertically: a control that floats over a scrolling stream (such as a floating composer) steps inward symmetrically from the painted content edges behind it by at least `--ouro-size-2`, never sharing a flush vertical tangent with bubbles passing underneath. Nest corners: an inner radius is the outer radius less the inset, as Apple asks for in [Adopting Liquid Glass](https://developer.apple.com/documentation/technologyoverviews/adopting-liquid-glass); use [`rounded-ouro-inner` and the outer's radius](theming.md#nest-corners-and-pictures).[^nested-corners] Draw every rounded surface as a squircle in each engine the app ships in; where the engine has no `corner-shape`, as in a WebKit web view, add `squircleCorners()` to the build's PostCSS plugins rather than accept plain round corners.
5. **Separate with space before lines.** Group with space first, a hairline only when space isn't enough, and a frame last. Draw one line between two things, never two. If there is no line, make surfaces read as different by tone, material or elevation: don't cut content off at an edge nothing hinted at, and don't let a header read as a header only by its border.
6. **Hold weight back.** Use few text sizes and weights, the lightest shadow that lifts a surface off what is under it, and colour for meaning rather than decoration. Draw no gradients in the interface, scroll-edge fade masks included: content that scrolls under chrome goes under glass with blur, as in Messages. Pictures and art keep theirs.
7. **Put materials in their layer.** Keep glass and translucency to the controls and navigation that float above the content, never the content itself, and never glass on glass, as Apple's [Materials](https://developer.apple.com/design/human-interface-guidelines/materials) guidance asks. Give content solid surfaces. Under reduced transparency or increased contrast, draw a solid surface with a defined edge.
8. **Use the platform's own interface where it is better.** On a Mac, use the system toolbar, sidebar, window controls and Liquid Glass rather than drawing look-alikes, and let the system draw the bars' backgrounds ([Toolbars](https://developer.apple.com/design/human-interface-guidelines/toolbars)). On Windows, use its title bar, materials and controls. On the web, draw what the platform a person is on would draw. Plan one design with native parts: build the web part to its native counterpart's size, corners and spacing, so putting the native part in later changes nothing a person sees.
9. **Design the whole of what you show, or leave a part out.** A pane that looks like a debug panel (key and value pairs, raw ids, default borders) is not ready to show. Design it to the standard of the main view, or leave it out of what you show.
10. **Centre text on what the eye reads.** In any container (a button, a pill, a badge, a field and its placeholder, a row), centre one line of text on its cap height, not its line box, and give the items in a row one shared midline. `text-box: trim-both cap alphabetic` trims a line box to its cap height.
11. **Keep details whole and current.** A cut-out for a presence dot has its dot. Draw a count badge as layout over its icon, never inside the icon's picture: a small pill with its numeral centred on its cap height and no ring, where the avatar or tile behind it takes a clear notch a hair larger than the badge, cut only while the badge is drawn, kept whole inside its container (and inside a selected pill), at the same offset from its icon as the app's other badges. Give a sender's consecutive messages a small gap and slightly less rounded corners where the bubbles meet; give a lone message four equal corners, and no bubble a single sharp tail corner. A mock of a new screen uses the current message, list and control styles, not old ones. Show only labels, counts, times and shortcuts the product itself would show.
12. **Let a layout place components, never restyle them.** A shell or a screen moves and spaces components: their placement, size, gutters and the surfaces behind them. Leave a component's shape, colour, border and focus to the component; to change its look, change the component for everyone, not one screen's copy.
13. **Reuse a component rather than build a second one.** Before you draw a composer, an avatar, a dialog, a row or a pill, use the one Ouro HX or your app already has, and when it doesn't fit, make it more flexible (a prop, a slot, a variant) for everyone rather than copying it, because two implementations of one thing drift apart. Follow Ari Mendelow's rule: "generally, when we can resuse a component, we MUST", and "always opt for making a component more flexible over making a duplicate component". Ouro's [census](guardrails.md#the-census) counts the controls an app draws that are not Ouro's.
14. **Show a status only with its action.** Show a status when the person can do something about it, and put the action beside it (Sign in again, Retry, Review). Hide a status that offers nothing to do, such as "updated 6 minutes ago": it breeds doubt, so let the app handle it quietly.
15. **Choose a dialog or a sheet by what it holds.** Put a read-only explanation or a short decision in a centred dialog. Keep a sheet for a task a person does beside the content. Keep square the corners where a sheet docked to the window's full height meets the window's top and bottom; round its corners only where it floats free of the window's edges.
16. **Move with purpose.** Use motion to show where something came from or went, keep it brief, and leave it out when it only decorates ([Motion](https://developer.apple.com/design/human-interface-guidelines/motion)).
17. **Let the agent do it, and show its work.** A person asks their agent instead of operating a complex interface by hand. The agent changes it through the app's action, tool or command, and the app opens the right place, scrolls to the control, shows its old value becoming the new one, and says what changed and who changed it beside Dismiss. Keep focus where it was; dismissing the line leaves the change in place. For a setting only the person may change, the agent [takes them to it](#a-setting-only-the-person-may-change) instead. Turn everything on by default in a person's own install; make something off by default only in a reduced build made for an agent-only job. When something needed is missing, such as a licence, say so plainly instead of quietly turning the feature off. Ari's words: "a human should never need to go to a settings pane manually".[^agent-change]
18. **Start from the incumbent's shape.** Where the platform or the product people already use has an app for the job (Mail, Messages, Teams), its structure is the starting point. Depart from it only where the departure earns its place, and say why.
19. **Give primary content the primary space.** What a person came to read or act on gets the widest, steadiest area. A list of containers (folders, teams, channels) steps back beside it instead of standing in for it: in mail, the message list is the list, and the folders are the sidebar.
20. **Keep identity cues the same across lists.** The same kind of row carries the same avatar, parent and labels wherever the list shows it. A row without the cue its neighbours have reads as broken.
21. **Put every place where people look for it.** An item appears under its parent and in the roll-ups (such as a combined view) that claim to list it. Put nothing only in a place people don't think to open.
22. **Finish the main job in as few taps as it needs.** Name the thing people open the app for and count the taps from opening it to finishing that. Question any screen on the way that can be passed with nothing changed on it: put what it shows on the screen before, keep its choices in reach there, and let that screen's button finish. A screen that needs a real choice, or shows a cost or a loss before it's final, is worth its tap. Ari's words: "we want to minimize clicks, no?" The rule is core's [as few taps as the job needs](https://github.com/ourostack/ouro-ui-core/blob/main/standard/hx/fewest-taps.md).
23. **Write only what stays true by itself.** Read each line as somebody who opens the page long after its makers last touched it. If something will change (which version is out, what's coming, what isn't ready), leave it out, or have the page read it from where it changes ([`settleHtml`](../settleHtml.md)), so the line updates, or goes away, by itself. Put a later version's page up with that version, not before. Ari's words: "why are we designing these surfaces to be able to go stale so quickly?"

## Judge a website

A website is judged whole, by the people who arrive on it, before any page is judged as a screen. Do this before you design one and again when it's built. Ouro Feel's critic asks the same questions of a site's address.

1. **Name who turns up.** From what the site is for, name the few kinds of people who will really arrive: somebody sent a link by a person who uses it, somebody who has only heard the name, somebody worried or in a hurry who wants one answer, somebody who already uses it and is stuck. Take the ones this site gets, and add its own. Describe, for each, what they know when they arrive, what they came for and what they should leave with.
2. **Read it as each of them in turn.** Start on the page they land on, knowing only what they know. Can they tell at once what this is and that it's for them? How far away is what they came for, and what stands in front of it? Give the first screen to why most people came: somebody with a worry or a question meets its answer, or the way to it, before the site introduces itself, and what matters most to them is never the last thing on the page.
3. **Show the thing.** If the site is about something that can be seen, such as an app, a room or a pot, the people deciding whether they want it see the real one, and see what happens when it's used, to them and to whoever else it reaches. Words and drawings about a thing are not the thing.
4. **Make it one place.** Make sure that people moving between its pages, or between two addresses that belong together, always know where they are, how to get back and that it's the same people talking. Follow the links across and back: the name, the menu and the look carry over, or the change is explained before it happens. Never let two pages tell them different things.
5. **Make every page meant for the screen it's on.** On a phone and on a laptop, the page uses the space it has: text runs to the width of its layout, and a big screen doesn't show a phone's column in an empty window.

## A setting only the person may change

Sometimes a person asks their agent for something that needs a setting only they may turn on, such as letting the agent send messages as them. The agent can't change it, and asking wasn't consent. So the agent brings the person to the setting, and the person decides there. Nobody has to hunt through a settings pane.

1. **The agent says so and offers the way.** In the conversation: what the setting turns on, why only the person can choose it, and one button that names it, such as **Review agent messaging**. Nothing says the setting is on, and nothing moves focus until the person presses.
2. **The button opens the real setting.** The app opens its own settings at that control, scrolls to it and focuses it. It shows the saved value, with the app's own explanation beside it: "Only you can turn this on. When it's on, your agent can send messages as you." The explanation is tied to the control, so a screen reader says it too. Never put a second copy of the switch in the conversation.
3. **The person decides.** They turn it on, or leave it. Say it's on, and that they turned it on, only once the app has saved it. If saving fails, put the old value back and say how to try again. Turning it on doesn't start what they first asked for: the agent offers that again.
4. **They can come back to it.** Closing the pane returns focus to the button, and the button stays for as long as the request matters. If it has gone, focus goes to the message that held it. **Hide explanation** hides only the words and turns into **Show explanation**; it counts as neither yes nor no. The setting keeps its ordinary place in the app's settings, where the person can find it later and turn it off, with or without the agent. Opening the setting again shows it as it is now, in case it changed elsewhere, and the words match: "Your agent can send messages as you. Only you can change this."
5. **When it can't be opened, say why.** If the person lacks access, or the setting isn't on this device, say that and offer the way back. Don't show a switch that can't save.

The app enforces the rule, not the screen. In an agent's command line, declare the setting as a switch the person owns, and name it on the commands that need it: while it's off they refuse, and say why and where the person turns it on.[^person-only-door] Declare the act of changing it person-only, so the words an agent might try refuse too.[^person-only-door] Give both a link to the page that shows why the choice is the person's.[^person-only-source] [Ouro AX](ax.md#components) shows both. A general "change a setting" tool has to refuse it as well.

Don't mix it up with these:

- [Composed UI's person-only button](composed-ui.md#what-a-button-does) opens the app's own screen and sends nothing. Use it for step 1 when the conversation shows cards.
- [AgentChange](../AgentChange.md) shows a change the agent already made. Don't use it for one the person still has to choose.
- A confirmation asks about one action. This is a lasting setting.

To check it, have someone who hasn't seen it ask an agent for the setting, by keyboard and by touch. They leave it off, hide and reopen the explanation, turn it on, and come back after it changed elsewhere. Then make a save fail, and have the agent try every door. Expect the setting to stay as it was after asking, opening, closing and the failed save.

## Failures to catch

These came from work the person rejected: a chat app's shell mocks, and a scope that copied a reference product's menus. Treat them as a sample of what the bar catches, not a complete list.

| Failure | What it looks like | Do instead |
| --- | --- | --- |
| An unasked redesign | A request to fix the composer comes back with a new sidebar, new navigation and new colours. | Change only what was asked. Put any other idea in a separate proposal with its own before and after. |
| An undesigned pane | A side pane of key and value rows, monospace ids and default borders beside a finished main view. | Design it to the main view's standard, or leave it out. |
| Navigation in the wrong place | App-wide tabs drawn inside one pane, so they read as switching only that pane. | Put app navigation in the window's toolbar or sidebar. |
| A bloated composer | A message field several lines tall at rest, with deep padding and a heavy shadow. | Make it one line tall at rest, growing with the text, with padding that matches the list beside it and a hairline or the lightest shadow. |
| Stale or broken details | A presence cut-out without its dot; last month's message bubbles in this month's mock. | Check every detail against the current components before you show it. |
| Search squeezed into a corner | A small search field in a corner of the toolbar, for a search that covers the whole app. | Give the app one search, opened from the toolbar or with ⌘K, as a command over the window with the window dimmed behind it ([`Command`](../Command.md)). |
| A restyled component | A shell turns people's avatars into circles to follow a convention, overriding the component's own shape and presence cut-out. | Let the layout place it; change the component itself if the look should change. |
| A count baked into an icon | A notification count drawn into a toolbar icon's picture, clipped by the icon's box and off its middle. | Lay the count over the icon as a badge. |
| Text sitting low | A composer's placeholder a few pixels under its field's middle, because the field aligns its row to the bottom. | Centre it on its cap height. |
| A cheap fade | A gradient band or a mask that fades content out under a bar, at the top or the bottom of a scrolling pane. | Put the bar's glass over the content, or nothing. Ouro Feel's `opaqueScrollShelf` faults a band that fades from the surface to clear over scrolling content.[^veil] |
| A shelf over the scroll | An opaque full-width strip above or below a scrolling pane, or laid over its top or bottom edge: one added when the sidebar collapses so a test can reach a control, a sticky bar, or the backing behind a floating composer or a status card. It pushes floating controls down and cuts scrolled text off against white. | Keep every opaque layer off scrolling content. Let the pane run to its edges and scroll under glass ([`PaneHeader`](../PaneHeader.md) `floating`, or `flush` with `scrolled`), with actions in the toolbar or the scroll, and float a composer or a status card straight over the content with clear margins around it, or on frosted glass. Prove it by what is drawn, not by the element: Ouro Feel's `opaqueScrollShelf` faults the strip, the sticky bar and the backing.[^veil] |
| Words on a skeleton | A cold-launch or loading screen lays a status line ("waiting for the app to start") over its loading skeleton, colliding with the shapes and saying what the skeleton already says. | Let the skeleton say it's loading, shaped like the screen that replaces it, and put nothing on it; an error gets its own place. Ouro Feel's `textOverSkeleton` faults the words.[^skeleton] |
| An answer before it is known | A screen opens on "Your library is empty", "Ask the owner for access" or a control switched off, and changes its mind a moment later when the real answer arrives. | Treat "still finding out" as a state of its own. Show what was last known, or that it's loading, and keep the empty page, the refusal and the switched-off control until something has said so. |
| A ghost avatar gutter | In a one-to-one or avatarless chat, incoming rows set `continued` without `avatar={false}`, reserving an empty avatar gutter on one side while outgoing bubbles sit flush on the other — and a test measuring `<article>` wrapper boxes calls them aligned. | Pass `avatar={false}` on `Message` when avatars are omitted, and assert painted bubble bounds (`[data-ouro-message-content]`), never invisible wrapper boxes. |
| A floating edge tangent | A floating composer shares a flush vertical tangent with the chat bubbles scrolling behind it, extends wider than them, or sits asymmetric between incoming and outgoing edges, flattening Z-plane depth into a flat collision. | Inset the floating control symmetrically inside the scrolling content stream by at least `--ouro-size-2` so painted content extends cleanly past both sides. |
| Hand-drawn where native is better | A drawn title bar and fake glass on a Mac. | Use the system's toolbar, sidebar and materials. |
| A reference's items as the scope | A plan that builds a reference product's menus item by item, because the reference has them. | List the jobs people do with those menus, give each job one way in, for people and for agents, and leave the rest out. |
| A favourite among equals | One item in a list of peers drawn larger than the rest, because of its kind or because an odd number left a gap in the grid. | Give peers one size. Let the one that needs a person stand out by its words and colour. |
| A name only a machine would use | A tile titled with a hostname or a model, or with a name its caption repeats. | Title it as its owner would say it, once, and give the next one a good name where names are made. |
| A page people only tap through | Next opens a page asking who to tell, with the friends already ticked and the message already written, so there is nothing left to do but press Send. | Show who gets it and what it says on the screen before, where both can still be changed, and let that screen's button send. |
| A needed switch left off and hidden | An app for friends has "Let friends find me" off, and only its settings say so, so nobody who joins can be found. | Ask about it where people join, say there what it shares, and keep it where they'd look for it later. Have it on already only when it shares nothing they wouldn't expect. |
| A line that goes stale | A page says a feature is "coming soon" and a version is "on its way to the App Store", and both are false the minute they arrive. | Say what the app does. If a line really is only for now, have the page take it away when the thing it waits for happens. |
| A screen stitched from parts | A shell stitched from one product's rail, another's tabs and a third's composer. | Steal, don't copy: see below. |
| A mock shown before it is beautiful | A capture sent as soon as it renders. | Pass the beauty gate first. |

## Iterate live with the person

When you work on a screen with someone, let them watch it change rather than sending them pictures:

- Run the app itself on made-up data, with hot reload, and give each state an address (a place, a theme, the chrome), so the person opens it where they already look and each save reaches their eyes in about a second.
- Don't drive the person's view. Run your own checks against a second dev server and browser, headless, and open no window on their screen: [watch it while you iterate](guardrails.md#watch-it-while-you-iterate).
- Turn each note into one small edit, run the checks, and reply in one line. Don't batch notes into a rewrite.
- Make every decision the person makes a check that runs on every edit, so nothing they approved comes back ([keep a decision as a check](guardrails.md#keep-a-decision-as-a-check)). List the states in `ouro-check.json`'s `states` so Ouro check reaches them.
- Run critics in the background for taste only, and never let them hold up an edit.
- Cover a state nobody has designed yet with a plain "not designed yet" veil, so the person doesn't judge it ([cover a state nobody has designed yet](guardrails.md#cover-a-state-nobody-has-designed-yet)).

How an Ouro app runs the loop: start the app on made-up data with hot reload and one URL parameter per state, and the person watches it there. Start a second dev server and run Ouro check in watch mode against it, headless, so it prints only the findings that appeared or went away on each save. Record each decision the person makes as a `decisions` entry in `ouro-check.json`, which runs in that same loop, and mark states not yet designed with the veil so Ouro check skips them.

Give a door agents use the same loop, with fresh agents in the person's seat: whoever owns the thing gives a fresh agent a real task, reads the transcript, makes one small change and runs it again. Add what that teaches to Ouro AX as a claim with its evaluation ([how a claim enters `must`](ax-standard.md#how-a-claim-enters-must)), so every door gets it.

## Approve once, machines check the rest

Reviews should grow with the number of design decisions a screen makes, not with screens × states × themes × platforms. One question needs the person: "is this what I want?" The rest is a check.

- **Show the real production build.** Open the mock on made-up data in the renderer the person actually uses: the app's own production build, in its real WebView, never a dev-only page. A build that only looks right in a browser's dev server hasn't been judged.
- **Save what was approved.** When the person approves a surface, save its captures with their words, in light and dark, so the next round has something to hold the work to.
- **Let the Ouro check catch what a person shouldn't have to.** Run [Ouro check](guardrails.md#the-screen-check) for the invariants that hold at every width and state: nothing overlaps, text fits, badges clear their labels, spacing stays on the [4-point scale](guardrails.md#design-rules). Where the app ships on more than one renderer (WebKit, Chromium, WebView2, Android's WebView), compare their screenshots and treat a difference as a bug to fix, not a question for the person: see the [cross-renderer comparison](#cross-renderer-comparison) below.
- **Ask jobs of a reference, not items.** Follow [the bar](#the-bar): take a reference's reasons and jobs, not its items.
- **Ask the person again only when an approved picture would change, or a surface has none.** Bring the surfaces that need a look into one sheet, beside their reference, instead of a stream of separate asks.
- **Turn each "no" into a check.** Record the person's decision as a `decisions` entry in `ouro-check.json` ([keep a decision as a check](guardrails.md#keep-a-decision-as-a-check)), so the same kind of finding never needs a person's eyes again and each round's review load falls.
- **Run screen work only on a machine nobody is using.** Don't drive the person's own screen to capture or check it: run a second, headless instance ([watch it while you iterate](guardrails.md#watch-it-while-you-iterate)).

### Cross-renderer comparison

A corner, a shadow or a fallback that one engine draws differently from another is a bug, not a design question: fix it without asking anyone. `test/screenshots.visual.test.tsx` already runs this comparison for Ouro HX: a component that opts in with `parameters.screenshot.webkit` gets its story captured in both Chromium and WebKit, compared against committed baselines (`test/__screenshots__/**/*-linux.png`), so a renderer-only regression, such as a squircle fallback that draws square corners in one engine, fails before it reaches a person.

## Steal, don't copy

Desk's [evidence discipline](https://github.com/ourostack/desk/blob/main/plugins/desk/skills/evidence-discipline/SKILL.md) holds the general rule: work out why prior art works for the people who use it, and make that reason yours. For a screen or a door:

- Write one line per reference: what it does that works, and why it works for its people ("faces only on the chats that are live, so the list is calm").
- List the jobs people do with a reference's menus, settings or commands, not its items. Give each job one way in, for people and for agents, and leave the rest out.
- Take the reason, not the pixels. Rebuild it from Ouro's components and the platform's own controls, in your product's layout.
- Don't assemble a screen from parts of several references. Make a screen one idea: if references pull different ways, choose one.
- Name what you took from each reference, and why, where the person reviews the work.

## The beauty gate

Pass every step before a person sees a screen, a mock or a capture of either. Use made-up data throughout.

1. **Floor.** Run [Ouro check](guardrails.md#the-screen-check) on the screen and its states, and fix every failing finding. Don't ask a critic or yourself to check by eye what a measurement can decide: make it a check, and keep eyes for taste.
2. **Capture as the person will see it.** Make captures at the window size they use, at double density, in light and in dark, and in each state that matters, from the first frame: cold launch and loading, empty, busy, open and part-way through a task. Judge a launch and a loading skeleton by the same bar as the settled screen. Look at the small details, such as badges, presence dots and icons, at 200% zoom. Make the data as awkward as the real thing: copy the shape of what the app is really given (names as the source writes them, two of a kind, something without a name), and capture a list with one, two, three and five in it, one of them in trouble.
3. **Put it beside its references.** Put the captures beside the references the person gave or praised, at the same size, and beside the version they saw last, if there is one.
4. **Look yourself first.** Open each capture at full size, check that you changed only what was asked, and fix what they would catch, as Desk's [look before you show it](https://github.com/ourostack/desk/blob/main/plugins/desk/skills/evidence-discipline/SKILL.md) asks.
5. **Ask independent critics.** Start a fresh agent for each lens below, none of which made the work. Give each only the captures, the references, the person's request in their own words, and this guide. Don't give them your reasoning.
6. **Fix, then ask fresh critics.** Fix what they found, capture again, and start new critics rather than asking the same ones, which anchor on their first read. Stop when the critics all approve with nothing left at "blocks" or "should fix": that is a pass.
7. **Show it with its proof.** Show the captures beside the references, a line per reference on what you took, and the critics' verdicts.

If the gate hasn't passed after three rounds, stop polishing: the idea is wrong. Go back to the references and the request, and start the design again.

| Lens | Asks |
| --- | --- |
| Ive: craft | Is every space, type size, icon, colour and motion as beautiful as it can be? Does anything not need to be there? Are alignment, rhythm and hierarchy exact? |
| Fadell: the journey | From the first frame of a cold launch to the hundredth day, where would a person hesitate, wait, or need to know something they shouldn't? What happens when things go wrong? What would send them back to what they used before? |
| Federighi: the platform | Does it look and behave as this platform does: its toolbar, sidebar, materials, search, shortcuts, focus and windows? Is it consistent with itself, with no seam between how it launches, loads and settles? |
| Anti-Clippy, Anti-Siri, Anti-Cortana | Does anything interrupt, nag, or push in chrome nobody asked for, such as a shelf above a scrolling pane or a status line on a loading skeleton? Under the polish, does each everyday task work? Is any AI there for show? |

Give each critic this brief, with the angle brackets filled in:

> You are the `<lens>` critic. The bar, in the person's words: "`<their words>`". The request: "`<their request>`". Judge the captures at `<paths>` against the references at `<paths>`, using https://ui.ouroboros.bot/docs/design-craft/. You didn't make this and owe it nothing. Don't fix anything.
>
> 1. Say **approve** or **not yet**.
> 2. Say, reference by reference, where ours is worse, and what the reference does whose reason ours should take.
> 3. List every element that doesn't earn its place, and every detail that is stale, broken or undesigned.
> 4. List each finding with the capture, a crop with the spot ringed, what's wrong, the fix (the component or file), and its weight: blocks, should fix, or nit.
>
> End with one paragraph: "would approve", or "would not approve, because…" with the blockers.

## The AX gate

Pass every step before agents rely on a door, or on a change to one: a command, a flag, a route, a tool, or what one prints. Use the door's mock and made-up data throughout. Whoever owns the thing owns its door, and iterates it as live as its screen.

1. **Floor.** Run the [AX X-ray](ax-conformance.md) on the door and fix every `must` claim that fails. Don't ask a critic or an agent run to find what a claim can decide: make it a claim.
2. **Pick real jobs.** Write three to five requests a person would hand an agent through this door, in their words, with one whose obvious first try fails.
3. **Seat fresh agents.** Give each job to a fresh agent session with only the door: no guide, no source and no hint, permission to run only the door, and at least two models ([the method](ax-eval.md#the-method)).
4. **Read the transcripts yourself first.** Find each hesitation, guess, retry, help call and wasted token, and fix what you would catch.
5. **Ask independent critics.** Start a fresh agent for each lens in [the bar](#the-bar), none of which made the door, with the beauty gate's brief: the jobs and the transcripts take the place of the references and the captures.
6. **Fix, then seat fresh agents and fresh critics.** Make one small change at a time and run again. Stop when every job is done right the first time and the critics approve with nothing left at "blocks" or "should fix": that is a pass.
7. **Show it with its proof:** the jobs, the calls each agent made, and the critics' verdicts. Add what the door taught you to Ouro AX as a claim with its evaluation, so every door gets it.

If the gate hasn't passed after three rounds, stop tuning words: the door's shape is wrong. Go back to the jobs.

## Prior art

| Find | Verdict | Why |
| --- | --- | --- |
| [Apple's Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines/): Materials, Toolbars, Sidebars, Searching, Layout, Motion | Adopt | The platform rules behind rhythm, materials, native-first and motion. |
| [Adopting Liquid Glass](https://developer.apple.com/documentation/technologyoverviews/adopting-liquid-glass) | Adopt | Let the system draw bars and controls; concentric corners; no glass on glass. |
| [Refactoring UI](https://www.refactoringui.com/) (Wathan and Schoger) | Borrow | Hierarchy, spacing and fewer borders; its measurable rules are already Ouro check's [design rules](guardrails.md#design-rules). |
| [How to conduct a heuristic evaluation](https://www.nngroup.com/articles/how-to-conduct-a-heuristic-evaluation/) (Nielsen Norman Group) | Borrow | Independent evaluators who judge alone before their results are combined: the shape of the critics in the gate. |
| Desk's [evidence discipline](https://github.com/ourostack/desk/blob/main/plugins/desk/skills/evidence-discipline/SKILL.md) | Adopt | Steal, don't copy, and look at what you show before you show it, linked rather than repeated here. |
| [Raycast](https://www.raycast.com/) and Spotlight | Borrow | One search for the whole app, summoned over the window, rather than a field per view. |
| [Dieter Rams' principles for good design](https://www.vitsoe.com/us/about/good-design) | Borrow | "As little design as possible", the root of making elements earn their place. |

[^off-scale]: registry/ouro/check/token-check.ts verify:fileLine(registry/ouro/check/token-check.ts, /rule: "off-theme" \| "off-scale"/)
[^nested-corners]: test:registry/ouro/theme/theme.test.tsx::nested corners and floating surfaces > nests a control and a frame by their own radii less the inset, down to zero, as squircles verify:testExists(registry/ouro/theme/theme.test.tsx::nested corners and floating surfaces > nests a control and a frame by their own radii less the inset, down to zero, as squircles)
[^person-only-door]: test:registry/ouro/ax/cli.test.mts::a command that needs a switch the person owns is refused while it is off, before plan() or run(), and runs when it is on; test:registry/ouro/ax/cli.test.mts::a person-only word refuses with its reason and how the person does it, as a refused outcome under --json verify:testExists(registry/ouro/ax/cli.test.mts::a command that needs a switch the person owns is refused while it is off, before plan() or run(), and runs when it is on) verify:testExists(registry/ouro/ax/cli.test.mts::a person-only word refuses with its reason and how the person does it, as a refused outcome under --json)
[^person-only-source]: test:registry/ouro/ax/cli.test.mts::a gate's source is one https link to a page, and defineCli refuses anything else with the fix; test:registry/ouro/ax/xray.test.mts::a call tool whose gates link no source fails cli.gate-source for each, and the sourced one passes verify:testExists(registry/ouro/ax/cli.test.mts::a gate's source is one https link to a page, and defineCli refuses anything else with the fix) verify:testExists(registry/ouro/ax/xray.test.mts::a call tool whose gates link no source fails cli.gate-source for each, and the sourced one passes)
[^agent-change]: https://github.com/ourostack/ouro-ui/issues/4300 verify:urlOk(https://github.com/ourostack/ouro-ui/issues/4300)
[^veil]: test:test/feel-chrome.test.tsx::chrome check fixtures > tells a bottom shelf, a solid backing over content and a fade over content apart verify:testExists(test/feel-chrome.test.tsx::chrome check fixtures > tells a bottom shelf, a solid backing over content and a fade over content apart)
[^skeleton]: test:scripts/feel-critic.test.mjs::the critic judges cold-launch and loading frames from the first one, and words on a loading skeleton are a class its detector guards verify:fileLine(feel/overlaps.ts, /export function textOverSkeleton/) verify:fileLine(scripts/feel-layout-stability.test.mjs, /a status line floating in the gap between bones/)
