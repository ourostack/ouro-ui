# Ouro Feel

Ouro Feel measures how an Ouro app feels in real use: whether the reader's message stays put when older history loads, whether a frame goes blank, how much layout work a frame does, and whether Ouro HX's squircle corners draw the same without `corner-shape`. It runs in the engines apps ship in, with made-up data from a seed.[^seed] The design is core's decision record, [Ouro Feel](https://github.com/ourostack/ouro-ui-core/blob/main/docs/decisions/2026-11-04-ouro-feel.md).

## How it works

- **The probe** ([`probe/probe.ts`](probe/probe.ts)) is one plain script that goes first in the page, before the page's own scripts. It counts and measures, and adds `window.ouroFeel`. At `stop()`, it also runs the chrome checks and reports their counts with element references and geometry in device pixels; no page text enters the report.[^chrome-evidence] It asks for frames only while a case watches or waits on a paint, so a page with it loaded and nothing watched idles as it would without it,[^idle] and watching a scroll adds no layout a frame and under half a millisecond of script.[^cost] Each frame it reads the boxes of only the rows in view, not every row the list holds.[^rows-in-view]
- **The probe service** ([`service.mts`](service.mts)) serves the page with the probe first in its `<head>`, and drives the page over HTTP long-poll.[^service] A service of an app's own that answers a poll at once when it has no command gets the next poll a second later, not straight away.[^poll] So the runner needs nothing from whatever opened the page: a browser it launched, the bare WKWebView host, or an app's own shipped web view.
- **The WKWebView host** ([`hosts/wkwebview/main.swift`](hosts/wkwebview/main.swift)) is a window with the system's WKWebView in it. It opens a URL and pictures the page when the page asks. It knows nothing else about Ouro Feel, so it stands where an app's web view stands.
- **The cases** ([`cases.ts`](cases.ts), run by the page in [`fixture/cases/`](fixture/cases/)) set a scene, act, wait until nothing in the page changes for a while, and report.
- **The runner** ([`run.mts`](run.mts)) builds the probe and the page, opens the page in an engine, runs the cases, and judges the measures against the cases' limits.

## The measures

A count or a distance fails when any one run is over its limit. A time, whose name ends in `Ms`, is judged on the median of the runs, and the report shows their spread.[^judge] A measure the probe reports only when a run gives it something to measure (late frames need 30 frames, input to motion a wheel event that moved the list) is judged on the runs that reported it, and has no verdict when none did.[^occasional]

| Measure | What it counts |
| --- | --- |
| `jumps` | Frames where the reader's row moved 100 px or more, net of the input's own movement.[^jumps] |
| `shifts` | The same, 8 px or more.[^shifts] |
| `anchorShiftPx` | The jumps added up. |
| `anchorMovePx` | How far the reader's row got from where it started, net of the input, at its farthest. |
| `jumpsStrict` | Moves of over 2 px with no input in the last 300 ms, against the wheel, or beyond the wheel's movement.[^strict] |
| `blankFrames` | Frames where none of 5 points down the list lands in a row's box, read from the rows' boxes, so a list that turns off pointer events while it scrolls still shows its rows.[^blank][^blank-boxes] |
| `blankFramesInset` | Frames with no row of any height in the list's view less 40 px at its top and bottom, or a loading placeholder anywhere in view, whether the list holds rows or not, and frames with no list.[^inset][^meter-blank] |
| `deadInput` | Wheel events, away from the end of the list they turned toward, that it took 100 ms or more to move for, or never moved for.[^dead][^motion] |
| `forcedLayouts` | Layout reads, such as `offsetHeight` or `getBoundingClientRect()`, made while a change to the page was still waiting to be laid out. |
| `layoutReads` | Layout reads in the case; `layoutReadsPerFrame` is the count in its busiest frame. |
| `rowsMounted` | Rows added to the page. |
| `longestFrameMs` | The longest gap between frames. |
| `refreshMs`, `lateFrames` | The display's refresh, the median gap between frames, and the gaps of 1.5 refreshes or more.[^late] Both need at least 30 gaps, else neither is reported.[^late] |
| `longFrames`, `over16Share` | Gaps over 50 ms, and the share of gaps over 16.7 ms.[^late] |
| `inputToMotionP95Ms`, `inputToMotionMaxMs` | From a wheel event's own time to the start of the first frame whose scroll moved its way, at the 95th percentile and at most, a wheel the list never moved for counting until the last frame; `inputToMotionP95Frames` and `inputToMotionMaxFrames` count the frames, from the first after the event, and are left out once a wheel that never moved reaches them.[^motion][^motion-frames] |
| `inputNeverMoved`, `inputAtEdge` | Wheel events the list never moved for, and those at the end of the list they turned toward, which count as neither.[^motion] A wheel event no frame began after counts in no input measure.[^unfollowed] |
| `chromeBudgetOver` | Reading panes whose pinned or floating chrome occupies over 25% of their visible height at `stop()`; 0 when clean.[^chrome] |
| `chromeOcclusion` | Chrome/content element pairs with positive-area overlap at `stop()`, except reachable content under a full-width pinned edge; 0 when clean.[^chrome-edge] |
| `paneEdgeMismatch` | Side-by-side surfaces (at least half their parent's height, not table cells) whose top or bottom edges differ by more than 1 device pixel, or whose facing corner is square beside a token-rounded corner.[^chrome-pane] An element or ancestor marked `data-ouro-allow="paneEdgeMismatch"` with a `data-ouro-allow-why` is left alone. |
| `nestedSurface` | A small-inset rounded surface inside another; a divider with content on only one side; or an empty chrome band taller than `--ouro-size-0_5`.[^chrome-nested] |
| `labelGrouping` | The active Place's label sitting outside its own item's box by more than half a pixel on any sampled frame; and an explicitly associated label closer to another control's icon than to its own control; selected icon-and-label pairs are left alone.[^chrome-label] |
| `elevationMismatch` | A shadowed surface inside another shadowed surface, or same-level surface siblings where only one casts a shadow.[^chrome-elevation] |
| `textOffCenter` | One-line text in a fixed-height control whose cap-height center differs from the center of the box inside its border by more than 0.5 device pixel.[^chrome-text] Ouro's own text face, "Ouro Text", sets the metrics so the platform font passes in WebKit and WebView2; where a browser cannot load it, ouro-base lifts input text half a pixel instead. |
| `agentPresence` | A presence indicator or status badge on an agent identity mark, or an agent mark inside a heavy backing squircle that its sibling marks do not have.[^chrome-agent] |

Clean fixtures produce zero counts for their checks.[^chrome-clean] Evidence is retained per run in `feel-report.json` and contains at most 50 element references, bounds and measurements per check.[^chrome-limit] `evidenceOmitted` counts findings beyond that limit.[^chrome-omitted] The report contains no page text.[^chrome-evidence] Radius and inset comparisons use Ouro's radius and spacing tokens.[^chrome-tokens]

`deadInput` and the input-to-motion measures are worked out when the case stops, from each wheel event's time and each frame's start and scroll, as the frame meter works them out: a wheel event's first frame is the first that began after it, whatever the order the page saw them in, and its movement is measured from the frame before, as an engine that scrolls off the main thread may have moved the list before it dispatches the event.[^motion][^late-dispatch] One difference is deliberate: the probe reads a frame's scroll once the frame is painted, where the meter reads it as the frame begins, so that it forces no layout of its own.[^cost] A scroll the page writes after the frame begins (in its own animation frame callback, or a wheel handler that runs then) is in that frame for the probe and in the next for the meter. `lateFrames`, `longFrames`, `over16Share` and the input-to-motion measures follow a chat app's frame meter's definitions, under its names.

The reader's row is the one in the middle of the list's view, followed from frame to frame by element, or by its `id` (or the attribute `watch` names in `rowId`, such as `data-message-id`) where the page draws it again as a new element.[^anchor-id] A frame with no list on the page lets it go, so a list that comes back is followed from its first frame, as the meter follows it.[^list-back] `jumps`, `shifts` and `blankFrames` follow the first app gate's definitions, under its names, so its gate reads the same numbers; `jumpsStrict` and `blankFramesInset` are its stricter options.

A measure whose source saw nothing reads as unmeasured, never as 0.[^unmeasured] When a run stops, the probe checks each source against a second one.[^unmeasured] The wheel measures are left out when no wheel event reached the probe, when no frame began after one, or when the list's own scroll events say it moved and no sampled frame read it move.[^unmeasured][^unfollowed][^watch-scroll] The jump measures are left out when the reader's row was never followed from one frame to the next, and the first gate's `blankFrames` when no frame held a row.[^unmeasured] Each one left out is named, with why, in the run's `unmeasured`.[^unmeasured] The report shows it as unmeasured, with that reason, and a limit on a measure any run left unmeasured fails the case, so a gate never passes on what it did not see.[^unmeasured-report] Each sample carries the time of the frame it measures, so a frame that begins before the last one's sample has run, as after a long task, is not credited with that frame's scroll.[^frame-time]

## Bounds and clipping

The final scene's probe report includes `offscreenOverlays`, `clippedTextLines`, `invisibleSeparators`, `stuckSeparatorHover`, `disappearedPrimaryControls` and `unformattedLargeCounts`. Gate each at a maximum of zero; a measure without the evidence it needs is `unmeasured`, not a clean result.[^inspection]

`clippedTextLines` compares text range boxes with horizontal and vertical overflow-clipping boundaries, not painted glyph pixels. It retains candidate details for visual verification and is unmeasured whenever it inspects text: neither a candidate nor its absence proves what happened to the ink. Ellipsis and line clamp handle their own truncation axis, not another axis or an outer clip; scroll edges are ignored only when the content can be revealed.[^inspection] Mark primary controls with `data-ouro-feel-primary` and counts with `data-ouro-feel-count`; other controls and numbers are not inferred. Separator paint that cannot be resolved as solid opaque colors leaves `invisibleSeparators` unmeasured. Independently, `stuckSeparatorHover` compares paint from the same separator elements in a resting inspection and a post-drag inspection; its private snapshots are not included in the report. Missing or unmatched resting evidence leaves that measure unmeasured.[^inspection]

For a width comparison, inspect before resizing, then inspect again after the page settles. For a separator drag, inspect at rest before dragging, then pass that exact inspection object as `previous` after the drag settles; do not JSON-round-trip the baseline. Supply the final pointer position in viewport CSS pixels. Call `watch` before the second inspection when the findings should also appear in `stop`'s report:

```js
const resting = window.ouroFeel.inspect();
// Drag the separator and wait for the page to settle.
window.ouroFeel.watch({ case: "layout", scroller: "#list", rows: ".row" });
window.ouroFeel.inspect({ previous: resting, dragged: true, pointer: { x: 100, y: 100 } });
const report = window.ouroFeel.stop(true);
```

Call `inspect()` for a resting measurement; for a separator drag, pass `dragged: true` and the final `pointer` position. The JSON report keeps details by run; the selector uses element names and sibling positions, not text or attribute values.[^inspection-report]

## The cases

| Case | Component | What happens |
| --- | --- | --- |
| `history-prepend` | MessageList | A page of 200 older messages arrives above a reader who is up in a 200-message conversation.[^prepend] |

## Reading-pane chrome

The probe checks the state captured by `stop()`, outside the frame meter. It discovers vertically overflowing `auto`/`scroll` panes and the scrolling document, not just the `scroller` passed to `watch`. It clips geometry to the viewport and overflow ancestors, and considers sticky, fixed and absolutely positioned chrome, including siblings and portals. Text is measured with `Range.getClientRects()`; message and avatar/image boxes are also checked. Chrome's own descendants, hidden content and content behind the chrome's paint order are distinguished without copying page text into the report.[^chrome] Explicit task surfaces (`dialog`, `alertdialog`, `menu`, `listbox`, `tooltip`) are not persistent chrome over the underlying page; reading panes inside those surfaces remain checked.[^chrome]

**Budget policy: leave at least three quarters of the pane's visible height for reading.**[^chrome] Use the union of chrome's vertical intervals, not a sum that double-counts nested or overlapping bars; narrow pills still spend their vertical interval. Exactly 25% passes.[^chrome] The reference is Material's compact [64dp top bar](https://github.com/material-components/material-components-android/blob/master/lib/java/com/google/android/material/appbar/res/values/tokens.xml) and [80dp bottom bar](https://github.com/material-components/material-components-android/blob/master/lib/java/com/google/android/material/bottomappbar/res/values/tokens.xml): together, 144 of a 640-unit view is 22.5%.[^chrome-reference] Ouro's 25% is a deliberately rounded policy with a little room beyond that reference, not a claim that those apps publish a percentage budget.[^chrome] Additional meeting cards, banners and pills must fit the same allowance, not each get a new one.[^chrome]

**Occlusion policy:** Positive overlap counts, including a subpixel slice, except at a full-width chrome band pinned to the pane's top or bottom edge.[^chrome-edge] The band must be outside the pane or sticky to that pane; an overlay moving with its content is not a pinned edge.[^chrome-edge] There the band reduces the reading area: a line or box that scrolls with the pane and can fit wholly inside the remaining area is reachable, so its overlap with the band is not a finding.[^chrome-edge] The probe calculates reachability from the current geometry and the available scroll range; it does not scroll the page.[^chrome-edge] A line trapped at either end, a narrow pill, content clipped inside a moving wrapper, or content in a positioned layer still counts.[^chrome-edge] The band still spends the chrome budget.[^chrome-edge]

This is geometric overlap, not a claim that the text is illegible. Hit testing resolves paint order, with a stacking-context/order fallback for pointer-transparent elements. Alpha or blur alone is not evidence that a line remains readable: there is no automatic translucent-header exemption.[^chrome] A zero count is not a contrast, glyph-shape, canvas, pseudo-element or arbitrary CSS-mask audit.[^chrome]

An empty, unpainted hit-area expander inside a splitter or button is not reading chrome; a filled overlay still counts.[^chrome-hit-area]

Each result's sibling `chrome` array names the pane, chrome and (for occlusion) content by structural element path, with `paneHeightPx` and either `chromeHeightPx`/`share` or `overlapWidthPx`/`overlapHeightPx`.[^chrome] Counts are per snapshot, not per frame; JSON, Markdown and HTML reports preserve the details and their run number.[^chrome-report]

An app uses its existing case driver. After opening a meeting, expanding a composer or scrolling to a state to gate, wait for that state, then stop and gate **both counts at max 0**:

```js
const feel = window.ouroFeel;
feel.watch({ case: "channel-meeting", scroller: "#messages", rows: "[data-message-id]" });
// The app's driver opens the meeting and scrolls the reading pane.
const settled = await feel.rest();
const result = feel.stop(settled);
// Gate result.measures.chromeBudgetOver <= 0 and result.measures.chromeOcclusion <= 0.
// Inspect result.chrome for structural paths and CSS-pixel measurements.
```

Repeat for each state and scroll position of interest; this snapshot check does not claim to observe transient overlap between `watch()` and `stop()`.[^chrome] The story test visits the start, middle and end of overflowing panes at 390px and 1280px, both closed and with each offered overlay open, through the same probe API.[^chrome-stories]

```sh
node --test scripts/feel-chrome.test.mjs
pnpm exec vitest run test/feel-chrome.test.tsx --project ouro-chromium
pnpm exec vitest run test/feel-chrome.test.tsx --project ouro-webkit
```

[^chrome]: feel/probe/probe.ts; scripts/feel-chrome.test.mjs verify:fileLine(feel/probe/probe.ts, /^const CHROME_SHARE = 0.25;$/) verify:fileLine(scripts/feel-chrome.test.mjs, /even a subpixel slice from sibling chrome counts/)
[^chrome-edge]: feel/probe/probe.ts; scripts/feel-chrome.test.mjs verify:fileLine(scripts/feel-chrome.test.mjs, /reachable rows under a full-width sticky header at the end/) verify:fileLine(scripts/feel-chrome.test.mjs, /the first line cannot scroll out from under the header/) verify:fileLine(scripts/feel-chrome.test.mjs, /the last line cannot scroll out from under the footer/) verify:fileLine(scripts/feel-chrome.test.mjs, /an edge header still spends the chrome budget/) verify:fileLine(scripts/feel-chrome.test.mjs, /a narrow date pill is not a full-width reading edge/) verify:fileLine(scripts/feel-chrome.test.mjs, /an overlay moving with the content is not a pinned edge/) verify:fileLine(scripts/feel-chrome.test.mjs, /a line clipped by its own wrapper is not assumed reachable/)
[^chrome-hit-area]: feel/probe/probe.ts; scripts/feel-chrome.test.mjs verify:fileLine(scripts/feel-chrome.test.mjs, /an unpainted splitter hit area is not chrome/) verify:fileLine(scripts/feel-chrome.test.mjs, /a filled hit area still covers text/)
[^chrome-reference]: https://github.com/material-components/material-components-android/blob/master/lib/java/com/google/android/material/appbar/res/values/tokens.xml; https://github.com/material-components/material-components-android/blob/master/lib/java/com/google/android/material/bottomappbar/res/values/tokens.xml; feel/probe/probe.ts verify:fileLine(feel/probe/probe.ts, /Compact Material bars \(64 \+ 80\) take 22.5% of a 640px view/)
[^chrome-report]: test:scripts/feel-chrome.test.mjs::Ouro Feel chrome details survive judging and all report formats with their run number verify:testExists(scripts/feel-chrome.test.mjs::Ouro Feel chrome details survive judging and all report formats with their run number)
[^chrome-stories]: test/feel-chrome.test.tsx verify:fileLine(test/feel-chrome.test.tsx, /describe.each\(\[390, 1280\]\)/) verify:fileLine(test/feel-chrome.test.tsx, /\? \[0, 0.5, 1\] : \[0\]/)

## Corners

Ouro HX draws its squircle corners with CSS `corner-shape`. Where an engine lacks it, as Safari and WKWebView may, the stylesheet takes the branch `squircleCorners()` writes, which draws the shape with clip paths. Ouro check's browsers draw `corner-shape` themselves, so they don't show that branch. The corner measure ([`corners.mts`](corners.mts), on the page [`fixture/corners.tsx`](fixture/corners.tsx)) compares them:

- It renders a component's first story, and every story `feel/corners-known.json` lists, so no budget goes unmeasured (with `--all`, all of its stories), built as an app builds it, with Tailwind and `squircleCorners()`.[^corner-build]
- It draws the story's controls at rest, hovered, focused, pressed and disabled, in light and dark.[^corner-states] Hover, focus and press come from turning the stylesheet's `:hover`, `:focus-visible` and `:active` into classes, as Storybook's pseudo-states addon does, so a host that sends no input can show them.[^corner-classes]
- It pictures the page twice in one engine: with the engine's own `corner-shape`, the reference, and with the fallback forced, by the rewrite Ouro check's corner tests use.[^corner-force]
- It crops each squircle corner from past the box's edge to past the radius, and counts the device pixels whose colour differs.[^corner-crop] Two pictures of the same corners match exactly, so a pixel it counts is paint.[^corner-noise]
- It counts what a person can see, not every pixel: a pixel is a gap when the other picture has nothing like it within one device pixel (background showing inside the edge, a line a pixel wide across a fill, an edge two pixels off), and an edge one pixel off or the antialiased band along a curve is not.[^corner-gaps] A story whose gap pixels go over its budget in `feel/corners-known.json` fails it (a story the file does not list has none),[^corner-budgets] and its report names the story, element, state, scheme, scale and corner, beside a crop of the reference, the fallback and their difference.[^corner-report]

The reference is the same engine's own `corner-shape`, not Chromium's: the safari-true-squircles lane found that Chromium and WebKit draw the same native squircle differently at its edge pixels (inference, not checked here). An engine without `corner-shape` draws the fallback itself, and is compared with Playwright's WebKit drawing `corner-shape` at the same scale, on the same machine.[^corner-cross]

```sh
node feel/corners.mts                            # Playwright's WebKit at 1x, 2x and 3x
node feel/corners.mts --story button --scale 2   # one component's first story, at 2x
node feel/corners.mts --engine wkwebview         # the system's WebKit, at its screen's scale
```

It writes `corners-report.json`, `corners-report.md` and `crops/` to `.tmp/feel/corners/`. The [Feel corners workflow](../.github/workflows/feel-corners.yml) runs it on a pull request that changes a component, the theme or `app.css`, and [the Feel workflow](../.github/workflows/feel.yml) runs it nightly in WKWebView.[^corner-ci]

## Settle shift

A screen that moves once its motion has ended reads as a glitch: a group that snaps into place after its transition finished. The settle-shift check ([`settled.mts`](settled.mts), on the page [`fixture/settled.tsx`](fixture/settled.tsx), with its comparison in [`transition-check.ts`](transition-check.ts)) looks for it:

- It renders a component's story, then clicks the first control that opens or toggles something, presses a key on it, and clicks the second control, leaving motion on.
- It waits until the animations and transitions have ended and the page holds the same elements for a few frames in a row, then reads the elements' boxes frame after frame for a short while. A box that changes by half a pixel or more without an input is a move, reported by element, change and frame.[^settle-shift]
- A story it flags fails the run unless `feel/settled-known.json` lists the element with its reason and an open issue, and an entry that no longer shows fails it too.[^settle-known] A planted fixture that snaps after its transition proves the check catches it.[^settle-fixture]

```sh
node feel/settled.mts                       # each component's first story, in Playwright's WebKit and Chromium
node feel/settled.mts --story sidebar       # one component's stories
node feel/settled.mts --all --shard 2/4     # the stories of one even share
node feel/settled.mts --fixtures            # the planted fixture and its control
```

It writes `settled-report.json` and `settled-report.md` to `.tmp/feel/settled/`.

## Layout stability

The layout-stability sweep ([`stability.mts`](stability.mts)) uses the same discovered stories, controls, input dispatch and settle wait as Settle shift. It watches a story from its first painted frame, runs its Storybook `play` function, then takes a new baseline before each panel or split interaction.[^stability-sweep]

The probe API is opt-in: start `const layout = window.ouroFeel.layoutStability()` immediately before rendering, then `await layout.ready()` after the first painted frame. It samples only while the watch is active. Call `layout.phase("panel-toggle", panel)` (the optional element is the panel whose own subtree is expected to move) or `layout.phase("split")` immediately before the input to reset that phase's baseline; after the existing settle wait, `layout.stop()` returns the measurements. The first painted frame is the baseline, so changes completed before it cannot be observed. Geometry reads are probe-owned and do not enter the app's layout-read count.[^stability-api]

| Measure | What it counts |
| --- | --- |
| `bootGeometryJumps` | Distinct visible elements whose box changes by at least 0.5 CSS px in one sampled frame after first paint, once the document has loaded and its fonts are ready; first paint's own layout is excluded.[^stability-api] |
| `panelToggleGeometryJumps` | The same count during the `panel-toggle` phase, leaving out the subtree of the panel's own transition (the toggle's `aria-controls` target, or the scope passed to `layout.phase`).[^stability-api] |
| `splitContainerMotion` | Split containers (`[data-ouro="resizable"]` and resizable Composer roots) whose box moves by at least 0.5 CSS px in a sampled `split` frame.[^stability-api] |
| `splitContentMotion` | Split panels (`[data-ouro="resizable-panel"]` and resizable Composer editors) whose box moves by at least 0.5 CSS px in a sampled `split` frame.[^stability-api] |
| `capsuleOverflows` | Capsule-shaped elements with scroll overflow of at least 1 CSS px on an axis whose computed overflow is not `visible`, including `auto` and `scroll`.[^stability-capsules] |
| `restingOffPixelElements` | Distinct elements with a visible edge (a painted border, a hairline `box-shadow` ring, an outline, or the line box of text with a pixel `line-height`) at rest off the physical-pixel grid, using the browser's device pixel ratio. Bare boxes, fills, blurred shadows and transparent borders draw no edge and are not counted.[^stability-precision] |
| `subpixelShifts` | Distinct elements that paint something (an edge, a fill, an image or a form control) whose bounding box changes by more than zero and less than 1 CSS px between consecutive frames without input or scrolling.[^stability-precision] |

Each clean measurement is a reported `0`.[^stability-api] A missing phase or target, too few frames, or no comparable pair of unsuppressed geometry samples is reported under `unmeasured` and the measure is omitted, never presented as a clean zero.[^stability-api] Details name the element path, measurement, frame and elapsed time, the largest measured change, and its before/after boxes where available.[^stability-api] While a finite geometry animation is active, the sampler refreshes its baseline but suppresses page-wide geometry comparisons, including ancestors and neighboring elements outside the animated component.[^stability-api] This avoids counting expected layout propagation as a jump; it can also hide an unrelated concurrent shift.[^stability-api] Infinite geometry animations exclude only their targets and descendants; paused animations are not suppressed.[^stability-api] If no usable comparison remains, the measure is unmeasured, not clean.[^stability-api]

The precision checks compare consecutive frames with no movement threshold: a shift that returns on the next frame is still recorded.[^stability-precision] An edge is resting when that edge has the same position in two comparable frames; its detail includes the device pixel ratio and physical position.[^stability-precision] Input events and changes to any sampled scroll position suppress that comparison across the page, then the new frame becomes the baseline; this avoids treating real scrolling as drift but can hide an unrelated concurrent shift.[^stability-precision] Finite geometry animations suppress these comparisons too, including the first frame after an animation, and comparisons resume once both frames are free of them.[^stability-precision] If no comparable pair or resting edge is observed, the corresponding check is unmeasured.[^stability-precision]

Only the resting-edge check excludes elements whose own or ancestor opacity is zero, or whose ancestors have a transform (including individual translate, rotate, scale or perspective); both snapshots must be eligible, and a transform on the target itself remains eligible.[^stability-edge-eligibility] Visibility is checked on the target, so an explicitly visible child of a hidden ancestor remains eligible; partial opacity is not excluded.[^stability-edge-eligibility] These exclusions leave subpixel drift comparisons unchanged.[^stability-edge-eligibility] Ancestor-transform exclusion is conservative: even identity transforms exclude descendants, and genuinely off-pixel visible edges inside transformed ancestors go unreported.[^stability-edge-eligibility] This is not a painted-visibility check: clipping, occlusion and transparent layout wrappers can still produce candidates.[^stability-limits]

The sampler reads bounding boxes and capsule scroll overflow; it does not sample painted pixels, and some visual shifts can go unreported.[^stability-limits] It cannot observe changes completed before the first painted baseline; its animation filter can also hide an unrelated jump anywhere on the page while a finite geometry animation is active, or within a continuously animated subtree.[^stability-limits] Capsule detection uses a corner-radius heuristic and scroll dimensions, and excludes 1px absolutely clipped elements; other visually hidden or intentionally scrollable content may still be reported.[^stability-limits] A `visible` axis is ignored independently of the other axis; browsers can compute a declared `visible` axis as `auto` when the other axis clips.[^stability-capsules] Treat findings as candidates to review, not confirmed defects.[^stability-limits] The sweep runs story `play` functions and the controls it discovers, not arbitrary nested interaction flows.[^stability-limits] An unmeasured result is therefore not evidence of stability.[^stability-limits]

Run the repository's story sweep in both browser engines, or narrow it to one engine, story, or shard:

```sh
node feel/stability.mts --all --shard 1/4
node feel/stability.mts --story button --engine chromium
```

The default reports are `.tmp/feel/stability/stability-report.json` and `stability-report.md`; the JSON includes per-run measures, element details, unmeasured reasons, errors and incomplete checkpoints. An app that drives the probe itself uses the same `layoutStability()`/`phase()`/`stop()` API from its case code.[^stability-sweep]

## Modal bodies

The modal-body check ([`checks/modal-body.ts`](checks/modal-body.ts)) opens the modals a story offers and reads the body as a person sees it: text or a control with a size, the title and close button left out. It faults a body that is empty, or one that shows a loading word, skeleton, spinner, busy region or alert, unless the story says so in `parameters.conformance.placeholderBody`.[^modal-body] A finding that stays for now goes in [`checks/modal-body-known.ts`](checks/modal-body-known.ts) with its reason and an open issue.

[^critic-principles]: test:scripts/feel-critic.test.mjs::the critic reads its principles from Ouro's design craft, and the prompt carries them verify:testExists(scripts/feel-critic.test.mjs::the critic reads its principles from Ouro's design craft, and the prompt carries them)
[^critic-classes]: test:scripts/feel-critic.test.mjs::every rubric class has an id, a title and a question verify:testExists(scripts/feel-critic.test.mjs::every rubric class has an id, a title and a question)
[^critic-drops]: test:scripts/feel-critic.test.mjs::findings that cite a frame not shown, or an unknown class, are dropped and counted verify:testExists(scripts/feel-critic.test.mjs::findings that cite a frame not shown, or an unknown class, are dropped and counted)
[^critic-incomplete]: test:scripts/feel-critic.test.mjs::a recording is reviewed end to end by a model command, and a failed batch is incomplete, never clean verify:testExists(scripts/feel-critic.test.mjs::a recording is reviewed end to end by a model command, and a failed batch is incomplete, never clean)
[^critic-recall]: test:scripts/feel-critic.test.mjs::recall counts expectations a finding matches and says which it missed verify:testExists(scripts/feel-critic.test.mjs::recall counts expectations a finding matches and says which it missed)
[^modal-body]: test:test/feel-modal-body.test.tsx::modal body check proves it can fail > faults a body with no text and no control verify:testExists(test/feel-modal-body.test.tsx::modal body check proves it can fail > faults a body with no text and no control) verify:testExists(test/feel-modal-body.test.tsx::modal body check proves it can fail > lets a declared placeholder through, but never an empty body)

## Resting layers

The resting-layer check ([`checks/layers.ts`](checks/layers.ts)) holds MC-16 in Ouro UI core's [motion standard](https://github.com/ourostack/ouro-ui-core/blob/main/standard/hx/motion-craft.md): once a story settles, closed and with each overlay open, no element keeps a compositing layer it asked for.[^layers-sweep] It faults `will-change` left on, a `backface-visibility: hidden` outside a 3D scene, and a 3D transform that moves nothing (`translateZ(0)`, Tailwind's `transform-gpu`), inline or from a stylesheet, and leaves out an element that is moving right now.[^layers] Ask for a layer while the element moves (`data-swiping:will-change-transform`, as Sheet does) and let it go when it rests. It reads 0 in every story in Chromium and WebKit, with no list of known findings ([`test/feel-layers.test.tsx`](../test/feel-layers.test.tsx)).[^layers-sweep]

[^layers-sweep]: test:test/feel-layers.test.tsx::resting layers in every story > $id holds no compositing layer once it settles verify:testExists(test/feel-layers.test.tsx::resting layers in every story > $id holds no compositing layer once it settles) verify:fileLine(test/feel-layers.test.tsx, /for \(const opener of overlayOpeners\(id, host, parameters\)\)/) verify:fileLine(scripts/shard.mjs, /"test\/feel-layers\.test\.tsx",/)
[^layers]: test:test/feel-layers.test.tsx::resting layers prove they can fail > finds translateZ(0) inline and from a stylesheet, the transform-gpu hack verify:testExists(test/feel-layers.test.tsx::resting layers prove they can fail > finds will-change left on at rest) verify:testExists(test/feel-layers.test.tsx::resting layers prove they can fail > finds translateZ(0) inline and from a stylesheet, the transform-gpu hack) verify:testExists(test/feel-layers.test.tsx::resting layers prove they can fail > finds a backface-visibility hack outside a 3D scene, and leaves a card flip's faces alone) verify:testExists(test/feel-layers.test.tsx::resting layers prove they can fail > leaves out an element that is moving now, and one that is not drawn)

## The critic

The measures and checks above judge what a probe can count. The critic ([`critic/critic.mts`](critic/critic.mts)) judges what only a person's eyes caught so far: a vision model reviews a screen recording, or a folder of frames, against Ouro's own principles for [judging a screen](../docs/guides/design-craft.md#judge-a-screen), and writes each defect as a finding that cites the frames it saw.[^critic-principles] Ouro Feel keeps one rubric: the critic reads those principles from the design-craft guide each run, and adds only the defect classes in [`critic/classes.json`](critic/classes.json), so a gap in the principles is fixed in the guide.[^critic-principles]

- **It stays off the merge path.** A review takes minutes, so it runs beside a pull request's checks and posts what it finds; only the deterministic checks gate. A class the critic confirms gets a check: each class lists its `detector`, and `null` means nothing guards it yet.[^critic-classes]
- **It drops what it can't back.** A finding that cites a frame the model was not shown, or a class `classes.json` does not list, is dropped and counted.[^critic-drops] A batch the model left unanswered makes the run incomplete (exit 3), never clean.[^critic-incomplete]
- **It scores itself.** Given `--expect`, a file of `{ "id", "text" }` expectations, it asks the model which findings describe each one and reports recall, so a change to the rubric is measured, not hoped for.[^critic-recall]

```sh
node feel/critic/critic.mts recording.mov --every 2 --out critic --note "what the app is" --expect expect.json
```

It frames a video with `ffmpeg`, and asks the model through the Copilot CLI, or through `--cmd`, a shell command that reads the prompt on stdin and the image paths from `OURO_FEEL_CRITIC_IMAGES`. A recording may show real data, so keep its output out of any repository: use made-up data for what you commit. The exit code says what happened: clean, findings, bad input or incomplete.

## Running it

The runner builds what it needs, opens the page, and writes `feel-report.json`, `feel-report.md`, `feel-report.html` and a picture of the page at the end of a run to `.tmp/feel/report/`.

```sh
node feel/run.mts --engine wkwebview --runs 3   # the real engine, on a Mac
node feel/run.mts --engine webkit               # Playwright's WebKit: a quick first look
node feel/run.mts --engine chromium --case history-prepend
OURO_FEEL_FALLBACK=1 node feel/run.mts --engine webkit   # the page as an engine without corner-shape reads it
```

With `OURO_FEEL_FALLBACK=1` the page is built as an engine without `corner-shape` reads it, so the measures time the squircle fallback's CSS in an engine that has `corner-shape`.[^fallback-build]

The WKWebView leg runs nightly and by hand in [the Feel workflow](../.github/workflows/feel.yml), on GitHub's standard macOS runner. Playwright's engines are a quick first look only: the real engine decides.

## Adding Ouro Feel to an app

An app keeps its own cases and limits. It takes the probe as one plain script from the registry, at a release tag:

```sh
npx shadcn@latest add ourostack/ouro-ui/ouro-feel-probe#<tag>
```

That writes `scripts/ouro/feel/ouro-feel-probe.js`, the probe built from [`probe/probe.ts`](probe/probe.ts) and its chrome modules, which `pnpm i` and `pnpm registry` build from its source modules, and only a release commit commits; it runs as it is in a page, and keeps its own names out of the page's.[^built] The app puts it first in the page's `<head>`, or injects it into its web view before the page's own scripts. Served with `data-ouro-feel-bridge` on its script tag, it also polls that address for commands. `watch` takes the list as an element, or as a selector that the probe looks up again each frame, so an app that puts a new list in the old one's place (another conversation opened) is measured in the new list.[^watch-selector] Its own driver sends real input from outside the page, and calls `window.ouroFeel` from its own cases. An entry in `feel-report.json` carries the value of a measure in each run that reported it, so the app can take its own medians and bands.[^runs]

[^corner-build]: feel/fixture/vite.config.ts verify:fileLine(feel/fixture/vite.config.ts, /css: \{ postcss: \{ plugins: \[squircleCorners\(\)/) verify:fileLine(feel/corners-known.mts, /story\.split\("\/"\)\[0\] !== stories\[i - 1\]/) verify:fileLine(feel/corners-known.mts, /listed\.has\(story\)/)
[^corner-states]: feel/corners.mts verify:fileLine(feel/corners.mts, /^const states: CornerState\[\] = \["rest", "hover", "focus", "active", "disabled"\];$/) verify:fileLine(feel/corners.mts, /^const schemes = \["light", "dark"\] as const;$/)
[^corner-classes]: test:scripts/feel-corners.test.mjs::Ouro Feel's corner page draws hover, focus and active as classes, so a host with no pointer pictures them verify:testExists(scripts/feel-corners.test.mjs::Ouro Feel's corner page draws hover, focus and active as classes, so a host with no pointer pictures them)
[^corner-force]: test:scripts/feel-corners.test.mjs::Ouro Feel's corner page forces the squircle fallback as an engine without corner-shape reads the stylesheet verify:testExists(scripts/feel-corners.test.mjs::Ouro Feel's corner page forces the squircle fallback as an engine without corner-shape reads the stylesheet) verify:fileLine(test/check-corners-in-page.test.ts, /from "\.\/squircle-fallback"/)
[^corner-crop]: feel/corners.mts verify:fileLine(feel/corners.mts, /^const OUTSIDE = 8;$/) verify:fileLine(feel/corners.mts, /^const CHANNEL = 8;$/)
[^corner-gaps]: test:scripts/feel-corners.test.mjs::Ouro Feel's gap count ignores an edge one pixel off and the antialiasing along a curve, and counts a line a pixel wide, background inside the edge and an edge two pixels off verify:testExists(scripts/feel-corners.test.mjs::Ouro Feel's gap count ignores an edge one pixel off and the antialiasing along a curve, and counts a line a pixel wide, background inside the edge and an edge two pixels off)
[^corner-budgets]: test:scripts/feel-corners.test.mjs::Ouro Feel's corner budgets fail a story over its budget in gap pixels or unlisted with gaps, name one under, and judge only what was measured verify:testExists(scripts/feel-corners.test.mjs::Ouro Feel's corner budgets fail a story over its budget in gap pixels or unlisted with gaps, name one under, and judge only what was measured)
[^corner-noise]: test:scripts/feel-corners.test.mjs::Ouro Feel's corner measure sees no difference between two pictures of the same corners, so every difference it reports is paint verify:testExists(scripts/feel-corners.test.mjs::Ouro Feel's corner measure sees no difference between two pictures of the same corners, so every difference it reports is paint)
[^corner-report]: test:scripts/feel-corners.test.mjs::Ouro Feel's corner measure names each differing corner's story, element, state, scheme and scale, with its crop, and fails on any verify:testExists(scripts/feel-corners.test.mjs::Ouro Feel's corner measure names each differing corner's story, element, state, scheme and scale, with its crop, and fails on any)
[^corner-cross]: feel/corners.mts verify:fileLine(feel/corners.mts, /const reference = await sweep\("webkit", own\.scale, \["own"\], pictured\);/)
[^corner-ci]: .github/workflows/feel-corners.yml verify:fileLine(.github/workflows/feel-corners.yml, /node feel\/corners\.mts --engine webkit/) verify:fileLine(.github/workflows/feel.yml, /node feel\/corners\.mts --engine wkwebview/)
[^fallback-build]: feel/fixture/vite.config.ts verify:fileLine(feel/fixture/vite.config.ts, /process\.env\.OURO_FEEL_FALLBACK === "1" \? \[fallback\]/)
[^inspection]: feel/probe/inspection.ts; scripts/feel-inspection.test.mjs verify:fileLine(feel/probe/inspection.ts, /offscreenOverlays/) verify:fileLine(feel/probe/inspection.ts, /unformattedLargeCounts/) verify:fileLine(feel/probe/inspection.ts, /text range boxes are not glyph ink/) verify:fileLine(scripts/feel-inspection.test.mjs, /revealable partial line at a vertical scroll edge/)
[^inspection-report]: feel/probe/inspection.ts; scripts/feel-report-details.test.mjs verify:testExists(scripts/feel-report-details.test.mjs::Ouro Feel's JSON report keeps each run's finding details in order) verify:fileLine(feel/probe/inspection.ts, /nth-of-type/)
[^built]: test:scripts/registry.test.mjs::ouro-feel-probe ships one plain script with the chrome measures, built from its source modules verify:testExists(scripts/registry.test.mjs::ouro-feel-probe ships one plain script with the chrome measures, built from its source modules)
[^chrome-evidence]: feel/probe/chrome/index.ts verify:fileLine(feel/probe/chrome/index.ts, /measures\[name\] = findings\.length/) verify:fileLine(feel/probe/chrome/index.ts, /const evidenceLimit = 50;/) verify:fileLine(feel/probe/chrome/index.ts, /findings\.length - evidenceLimit/) verify:fileLine(feel/probe/chrome/common.ts, /const attributes = \["data-ouro",/) verify:fileLine(feel/probe/chrome/common.ts, /return \{ x: px\(rect\.x\), y: px\(rect\.y\), width: px\(rect\.width\), height: px\(rect\.height\) \}/) verify:testExists(test/feel-chrome.test.tsx::chrome check fixtures > reports all six counts and the element-level evidence) verify:testExists(test/feel-chrome.test.tsx::chrome check fixtures > keeps the count exact when evidence is capped) verify:testExists(scripts/feel.test.mjs::Ouro Feel's report keeps chrome evidence in run order without page text)
[^chrome-clean]: test/feel-chrome.test.tsx verify:testExists(test/feel-chrome.test.tsx::chrome check fixtures > reports zero for every clean chrome fixture) verify:fileLine(feel/probe/chrome/index.ts, /measures\[name\] = findings\.length/)
[^chrome-limit]: feel/probe/chrome/index.ts verify:fileLine(feel/probe/chrome/index.ts, /const evidenceLimit = 50;/) verify:testExists(test/feel-chrome.test.tsx::chrome check fixtures > keeps the count exact when evidence is capped)
[^chrome-omitted]: feel/probe/chrome/index.ts verify:fileLine(feel/probe/chrome/index.ts, /findings\.length - evidenceLimit/) verify:testExists(test/feel-chrome.test.tsx::chrome check fixtures > keeps the count exact when evidence is capped)
[^chrome-tokens]: feel/probe/chrome/common.ts verify:fileLine(feel/probe/chrome/common.ts, /const tokenNames = \[/) verify:fileLine(feel/probe/chrome/common.ts, /tokenPx\(token: string\)/) verify:fileLine(feel/probe/chrome/nested-surface.ts, /tokenPx\("--ouro-size-2"\)/) verify:fileLine(feel/probe/chrome/pane-edge-mismatch.ts, /tokenPx\("--radius-ouro-sm"\)/)
[^chrome-pane]: feel/probe/chrome/pane-edge-mismatch.ts verify:fileLine(feel/probe/chrome/pane-edge-mismatch.ts, /const threshold = 1;/) verify:fileLine(feel/probe/chrome/pane-edge-mismatch.ts, /tokenPx\("--ouro-size-8"\)/) verify:fileLine(feel/probe/chrome/pane-edge-mismatch.ts, /tokenPx\("--radius-ouro-sm"\)/) verify:fileLine(test/feel-chrome.test.tsx, /"pane-edge-high"/) verify:fileLine(test/feel-chrome.test.tsx, /"pane-clean"/)
[^chrome-nested]: feel/probe/chrome/nested-surface.ts verify:fileLine(feel/probe/chrome/nested-surface.ts, /tokenPx\("--ouro-size-2"\)/) verify:fileLine(feel/probe/chrome/nested-surface.ts, /tokenPx\("--ouro-size-0_5"\)/) verify:fileLine(test/feel-chrome.test.tsx, /"nested-card"/) verify:fileLine(test/feel-chrome.test.tsx, /"nested-divider"/) verify:fileLine(test/feel-chrome.test.tsx, /"nested-band"/) verify:fileLine(test/feel-chrome.test.tsx, /"nested-clean"/)
[^chrome-label]: feel/probe/chrome/label-grouping.ts verify:fileLine(feel/probe/chrome/label-grouping.ts, /querySelectorAll\("label"\)/) verify:fileLine(feel/probe/chrome/label-grouping.ts, /selected\(iconControl\) && iconControl\.contains\(label\)/) verify:fileLine(feel/probe/chrome/label-grouping.ts, /LABEL_REACH_LIMIT = 0\.5/) verify:fileLine(test/feel-chrome.test.tsx, /"label-outside-active-item"/) verify:fileLine(test/feel-chrome.test.tsx, /"label-next-to-icon"/) verify:fileLine(test/feel-chrome.test.tsx, /"label-selected-icon-pair"/)
[^chrome-elevation]: feel/probe/chrome/elevation-mismatch.ts verify:fileLine(feel/probe/chrome/elevation-mismatch.ts, /if \(!hasElevationShadow\(outer\)\) continue;/) verify:fileLine(feel/probe/chrome/elevation-mismatch.ts, /hasElevationShadow\(a\) !== hasElevationShadow\(b\)/) verify:fileLine(test/feel-chrome.test.tsx, /"elevation-sibling-flat"/) verify:fileLine(test/feel-chrome.test.tsx, /"elevation-nested"/) verify:fileLine(test/feel-chrome.test.tsx, /"elevation-clean"/)
[^chrome-text]: feel/probe/chrome/text-off-center.ts verify:fileLine(feel/probe/chrome/text-off-center.ts, /const threshold = 0\.5;/) verify:fileLine(test/feel-chrome.test.tsx, /"text-high"/) verify:fileLine(test/feel-chrome.test.tsx, /"text-low"/) verify:fileLine(test/feel-chrome.test.tsx, /"text-clean"/)
[^chrome-agent]: feel/probe/chrome/agent-presence.ts verify:fileLine(feel/probe/chrome/agent-presence.ts, /data-shape="agent"/) verify:fileLine(feel/probe/chrome/agent-presence.ts, /HEAVY_BACKING = 0\.5/) verify:fileLine(test/feel-chrome.test.tsx, /"agent-heavy-backing"/) verify:fileLine(test/feel-chrome.test.tsx, /"agent-with-presence"/) verify:fileLine(test/feel-chrome.test.tsx, /"agent-clean"/)
[^seed]: test:scripts/feel.test.mjs::Ouro Feel's data is the same for the same seed, and made up verify:testExists(scripts/feel.test.mjs::Ouro Feel's data is the same for the same seed, and made up)
[^service]: test:scripts/feel.test.mjs::Ouro Feel's probe service puts the probe first in the page's head and drives the page by long-poll, page after page verify:testExists(scripts/feel.test.mjs::Ouro Feel's probe service puts the probe first in the page's head and drives the page by long-poll, page after page)
[^judge]: test:scripts/feel.test.mjs::Ouro Feel judges a count or distance on every run, and a time on the median of its runs verify:testExists(scripts/feel.test.mjs::Ouro Feel judges a count or distance on every run, and a time on the median of its runs)
[^jumps]: feel/probe/probe.ts verify:fileLine(feel/probe/probe.ts, /^const JUMP_PX = 100;$/)
[^shifts]: feel/probe/probe.ts verify:fileLine(feel/probe/probe.ts, /^const SHIFT_PX = 8;$/)
[^strict]: feel/probe/probe.ts verify:fileLine(feel/probe/probe.ts, /^const STRICT_JUMP_PX = 2;$/) verify:fileLine(feel/probe/probe.ts, /^const INPUT_WINDOW_MS = 300;$/)
[^blank-boxes]: test:scripts/feel.test.mjs::Ouro Feel's probe counts a blank frame by the rows' boxes, so a list that turns off pointer events while it scrolls is not blank, and a gap is verify:testExists(scripts/feel.test.mjs::Ouro Feel's probe counts a blank frame by the rows' boxes, so a list that turns off pointer events while it scrolls is not blank, and a gap is)
[^blank]: feel/probe/probe.ts verify:fileLine(feel/probe/probe.ts, /^const BLANK_PROBES = 5;$/)
[^inset]: feel/probe/probe.ts verify:fileLine(feel/probe/probe.ts, /^const BLANK_INSET_PX = 40;$/)
[^dead]: feel/probe/probe.ts verify:fileLine(feel/probe/probe.ts, /^const DEAD_INPUT_MS = 100;$/)
[^prepend]: feel/fixture/cases/history-prepend.tsx verify:fileLine(feel/fixture/cases/history-prepend.tsx, /^const LOADED = 200;$/) verify:fileLine(feel/fixture/cases/history-prepend.tsx, /^const PAGE = 200;$/)
[^runs]: test:scripts/feel.test.mjs::Ouro Feel judges a count or distance on every run, and a time on the median of its runs verify:testExists(scripts/feel.test.mjs::Ouro Feel judges a count or distance on every run, and a time on the median of its runs)
[^watch-selector]: test:scripts/feel.test.mjs::Ouro Feel's probe takes the list as a selector and finds it again each frame, so a list put in another's place is measured verify:testExists(scripts/feel.test.mjs::Ouro Feel's probe takes the list as a selector and finds it again each frame, so a list put in another's place is measured)
[^idle]: test:scripts/feel.test.mjs::Ouro Feel's probe asks for no frames while it watches nothing and nothing waits on a paint, so a page with it loaded idles as without it verify:testExists(scripts/feel.test.mjs::Ouro Feel's probe asks for no frames while it watches nothing and nothing waits on a paint, so a page with it loaded idles as without it)
[^rows-in-view]: scripts/feel.test.mjs; feel/probe/probe.ts verify:fileLine(scripts/feel.test.mjs, /reads only the rows in view each frame, and still follows the reader's row/) verify:fileLine(feel/probe/probe.ts, /function rowBoxes\(list: Element, rows: string, box: DOMRect\)/)
[^cost]: test:scripts/feel.test.mjs::Ouro Feel's probe, watching a scroll, adds no layout a frame and under half a millisecond of script verify:testExists(scripts/feel.test.mjs::Ouro Feel's probe, watching a scroll, adds no layout a frame and under half a millisecond of script)
[^poll]: test:scripts/feel.test.mjs::Ouro Feel's probe waits before polling again when its bridge answers at once with no command verify:testExists(scripts/feel.test.mjs::Ouro Feel's probe waits before polling again when its bridge answers at once with no command)
[^late]: test:scripts/feel.test.mjs::Ouro Feel's probe counts late frames against the refresh it measures, as a chat app's frame meter does, and long ones over 50 ms verify:testExists(scripts/feel.test.mjs::Ouro Feel's probe counts late frames against the refresh it measures, as a chat app's frame meter does, and long ones over 50 ms) verify:fileLine(feel/probe/probe.ts, /^const LATE_REFRESHES = 1\.5;$/) verify:fileLine(feel/probe/probe.ts, /^const REFRESH_GAPS = 30;$/) verify:fileLine(feel/probe/probe.ts, /^const LONG_FRAME_MS = 50;$/) verify:fileLine(feel/probe/probe.ts, /^const FRAME_60HZ_MS = 16\.7;$/)
[^motion]: test:scripts/feel.test.mjs::Ouro Feel's probe times each wheel event to the first frame that moved the list its way, and counts those it never moved verify:testExists(scripts/feel.test.mjs::Ouro Feel's probe times each wheel event to the first frame that moved the list its way, and counts those it never moved)
[^occasional]: test:scripts/feel.test.mjs::Ouro Feel judges a measure the probe reports only sometimes on the runs that reported it, and gives no verdict when none did verify:testExists(scripts/feel.test.mjs::Ouro Feel judges a measure the probe reports only sometimes on the runs that reported it, and gives no verdict when none did)
[^anchor-id]: test:scripts/feel.test.mjs::Ouro Feel's probe follows the reader's row by its id, or the attribute watch names, so a row drawn again as a new element that moved is still a jump verify:testExists(scripts/feel.test.mjs::Ouro Feel's probe follows the reader's row by its id, or the attribute watch names, so a row drawn again as a new element that moved is still a jump)
[^meter-blank]: test:scripts/feel.test.mjs::Ouro Feel's probe counts a blank frame as a chat app's frame meter does: no row with height in the view less 40 px at its top and bottom, or a placeholder anywhere in view, rows or none verify:testExists(scripts/feel.test.mjs::Ouro Feel's probe counts a blank frame as a chat app's frame meter does: no row with height in the view less 40 px at its top and bottom, or a placeholder anywhere in view, rows or none)
[^unfollowed]: test:scripts/feel.test.mjs::Ouro Feel's probe leaves out a wheel event no frame began after, as a chat app's frame meter does verify:testExists(scripts/feel.test.mjs::Ouro Feel's probe leaves out a wheel event no frame began after, as a chat app's frame meter does)
[^motion-frames]: test:scripts/feel.test.mjs::Ouro Feel's probe counts a wheel event's frames from the first frame that began after it, as a chat app's frame meter does verify:testExists(scripts/feel.test.mjs::Ouro Feel's probe counts a wheel event's frames from the first frame that began after it, as a chat app's frame meter does)
[^late-dispatch]: test:scripts/feel.test.mjs::Ouro Feel's probe times a wheel event dispatched after the frame it came before, to that frame's move, as a chat app's frame meter does verify:testExists(scripts/feel.test.mjs::Ouro Feel's probe times a wheel event dispatched after the frame it came before, to that frame's move, as a chat app's frame meter does)
[^list-back]: test:scripts/feel.test.mjs::Ouro Feel's probe judges no jump on the frame a list comes back to the page, after a wheel turned while it was gone verify:testExists(scripts/feel.test.mjs::Ouro Feel's probe judges no jump on the frame a list comes back to the page, after a wheel turned while it was gone)
[^unmeasured]: test:scripts/feel.test.mjs::Ouro Feel's probe reads a measure as unmeasured, never 0, when its source sees nothing that a second source saw, in Chromium and WebKit verify:testExists(scripts/feel.test.mjs::Ouro Feel's probe reads a measure as unmeasured, never 0, when its source sees nothing that a second source saw, in Chromium and WebKit)
[^unmeasured-report]: test:scripts/feel.test.mjs::Ouro Feel's report fails a case whose limited measure any run left unmeasured, and says why, never reading it as 0 or a pass verify:testExists(scripts/feel.test.mjs::Ouro Feel's report fails a case whose limited measure any run left unmeasured, and says why, never reading it as 0 or a pass)
[^frame-time]: test:scripts/feel.test.mjs::Ouro Feel's probe times a wheel event that waited behind a long task as the page's own frames do, in Chromium and WebKit verify:testExists(scripts/feel.test.mjs::Ouro Feel's probe times a wheel event that waited behind a long task as the page's own frames do, in Chromium and WebKit)
[^watch-scroll]: test:scripts/feel.test.mjs::Ouro Feel's probe still reads dead input when the page scrolled the list as it started watching, in Chromium and WebKit verify:testExists(scripts/feel.test.mjs::Ouro Feel's probe still reads dead input when the page scrolled the list as it started watching, in Chromium and WebKit)
[^settle-shift]: test:scripts/feel-settled.test.mjs::settled stillness: a box that changes by half a pixel or more is a move, and less is rounding verify:testExists(scripts/feel-settled.test.mjs::settled stillness: a box that changes by half a pixel or more is a move, and less is rounding)
[^settle-known]: test:scripts/feel-settled.test.mjs::settled stillness: a moved element's moved ancestor is the finding, and a listed finding passes while a stale entry fails verify:testExists(scripts/feel-settled.test.mjs::settled stillness: a moved element's moved ancestor is the finding, and a listed finding passes while a stale entry fails)
[^settle-fixture]: test:scripts/feel-settled.test.mjs::Ouro Feel's settled check reports a group that snaps after its motion ends, and passes the same group without the snap verify:testExists(scripts/feel-settled.test.mjs::Ouro Feel's settled check reports a group that snaps after its motion ends, and passes the same group without the snap)
[^stability-capsules]: feel/layout-stability.ts; scripts/feel-layout-stability.test.mjs verify:fileLine(feel/layout-stability.ts, /^const CAPSULE_OVERFLOW_THRESHOLD_PX = 1;$/) verify:testExists(scripts/feel-layout-stability.test.mjs::capsule overflow counts each non-visible computed axis without hiding clipping on the other axis)
[^stability-api]: feel/layout-stability.ts; feel/probe/probe.ts; registry/ouro/components/ouro/composer/composer.tsx verify:fileLine(feel/layout-stability.ts, /^const BOX_THRESHOLD_PX = 0\.5;$/) verify:fileLine(feel/layout-stability.ts, /^const CAPSULE_OVERFLOW_THRESHOLD_PX = 1;$/) verify:fileLine(feel/layout-stability.ts, /if \(old === undefined \|\| finding\.valuePx > old\.valuePx\)/) verify:fileLine(feel/layout-stability.ts, /before: beforeBox, after: afterBox/) verify:fileLine(feel/probe/probe.ts, /layoutStability\(\): LayoutStabilityWatch;/) verify:fileLine(registry/ouro/components/ouro/composer/composer.tsx, /data-ouro-part="resize-edge"/) verify:fileLine(registry/ouro/components/ouro/composer/composer.tsx, /data-ouro-part="editor"/) verify:testExists(scripts/feel-layout-stability.test.mjs::Ouro Feel's layout sampler measures boot, toggle, split and capsule changes, skips expected motion, and reports missing targets)
[^stability-sweep]: feel/stability.mts; feel/fixture/stability.tsx verify:testExists(scripts/feel-stability.test.mjs::layout stability sweeps the first painted boot and panel inputs in both browser engines) verify:testExists(scripts/feel-stability.test.mjs::layout stability shards the selected stories and rejects malformed shard specifications)
[^stability-limits]: feel/layout-stability.ts; feel/stability.mts; scripts/feel-layout-stability.test.mjs; scripts/feel-stability.test.mjs; registry/ouro/components/ouro/spinner/spinner.tsx verify:testExists(scripts/feel-layout-stability.test.mjs::Ouro Feel's layout sampler measures boot, toggle, split and capsule changes, skips expected motion, and reports missing targets) verify:fileLine(feel/layout-stability.ts, /the panel-toggle phase was not observed/) verify:fileLine(feel/layout-stability.ts, /no capsule-shaped element was measured/) verify:fileLine(feel/layout-stability.ts, /getBoundingClientRect\(\)/) verify:fileLine(feel/layout-stability.ts, /width <= 1 && height <= 1/) verify:fileLine(feel/layout-stability.ts, /radius > 0 && radius >= shortest \/ 2/) verify:fileLine(feel/layout-stability.ts, /scrollWidth - element\.clientWidth/) verify:fileLine(feel/layout-stability.ts, /scrollHeight - element\.clientHeight/) verify:fileLine(feel/layout-stability.ts, /if \(wasAnimated\.size > 0 \|\| nowAnimated\.size > 0\) return;/) verify:fileLine(registry/ouro/components/ouro/spinner/spinner.tsx, /animate-\[ouro-spin_0\.8s_linear_infinite\]/) verify:testExists(scripts/feel-stability.test.mjs::layout stability sweeps the first painted boot and panel inputs in both browser engines) verify:testExists(scripts/feel-stability.test.mjs::layout stability shards the selected stories and rejects malformed shard specifications)
[^stability-edge-eligibility]: feel/layout-stability.ts; scripts/feel-precision.test.mjs verify:testExists(scripts/feel-precision.test.mjs::layout precision excludes transparent and ancestor-transformed edges without excluding visible overrides or target transforms) verify:testExists(scripts/feel-precision.test.mjs::layout precision keeps excluded edges in drift comparisons and requires two eligible snapshots before reporting edges)
[^stability-precision]: feel/layout-stability.ts; scripts/feel-precision.test.mjs verify:testExists(scripts/feel-precision.test.mjs::layout precision detects a single-frame prepend drift and resting physical pixels at each device scale) verify:testExists(scripts/feel-precision.test.mjs::layout precision suppresses input, real scroll and active animation, then resumes after settling) verify:testExists(scripts/feel-precision.test.mjs::layout precision reports unavailable comparisons instead of a clean result) verify:testExists(scripts/feel-precision.test.mjs::resting off-pixel counts only a visible edge off the grid: a border, ring, outline or text line, never a bare box) verify:testExists(scripts/feel-precision.test.mjs::subpixel shifts count only visible content, and a panel toggle skips the panel's own subtree)

## Chrome measures

The chrome measures ([`checks/chrome/`](checks/chrome/index.ts)) read the page's frame as a person sees it. A measure returns a list of findings with the element, its bounds and the numbers behind it, and the list is empty on a clean page. Sizes come from the design tokens (`--ouro-size-*`, `--radius-ouro-*`), scaled by the device pixel ratio.

- `paneEdgeMismatch`: surfaces side by side whose top or bottom edges differ by more than a pixel, or whose meeting corners are square against round.
- `nestedSurface`: a framed or filled surface directly inside another with an inset of `--ouro-size-2` or less, and a divider with content on one side only.
- `labelGrouping`: a label nearer another control's icon than its own control.
- `elevationMismatch`: sibling surfaces where one is raised and the other is flat, and a raised surface directly inside a raised one.
- `genericTitle`: a heading, title or badge whose whole text names a kind of thing (`Untitled`, `Item`).
- `badgeInconsistent`: badges on sibling avatars or tabs that sit at a different offset or size.

The story-wide run (`test/feel-chrome-craft.test.tsx`) runs the measures over the stories and fails on a finding. A finding that stays for now goes in [`checks/chrome/known.ts`](checks/chrome/known.ts) with its reason and an open issue.[^chrome-craft]

[^chrome-craft]: test:test/feel-chrome-craft.test.tsx::chrome measures prove they can fail > faults a title that names a kind of thing and not the thing verify:testExists(test/feel-chrome-craft.test.tsx::chrome measures prove they can fail > faults a title that names a kind of thing and not the thing) verify:testExists(test/feel-chrome-craft.test.tsx::chrome measures prove they can fail > reads every measure as 0 on a clean page)
