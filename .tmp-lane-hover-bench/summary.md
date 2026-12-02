### Ouro check: 1 page at 1 size, light, density 2 (1 above 3072px wide), shard 1/4, state shard 1/4

| | Page | overlap | not enough clearance | sideways scroll | clipped text | long lines | narrow text | blurry picture | stretched picture | picture fades | accessibility (axe) | broken picture | page did not load | page not ready | layout shift while loading | slow first content | swap after first paint | slow press | giant picture | cramped heading | frame in a frame | corners do not nest | paint outside a squircle | line drawn twice | content cut off mid-surface | pane edge without a surface step | count badge out of place | text off centre | icon or glyph off centre | corner shows through | type scale | text too large | shadow scale | grey on colour | heading hierarchy | plain corner where a squircle belongs | jank | repaints at rest | animates while invisible | jumping transition | transition goes back | transition reflows siblings | text re-wraps mid-transition | pops in mid-transition | transition overshoots | transition off its curve | opacity steps mid-transition | label clipped mid-transition | dropped frames | leaked value | odd timestamp | console error | failed request | off the screen | control twice | stray scrollbar | no focus ring | missed dark mode | off the theme | spacing off the scale | hero without night art | disabled, no reason | decision no longer holds | pointer on no control | surfaces nearly touching | card link dead zone | reveal moves the page | blank screen | dismissable required step | empty while signed out | lone last word | tall heading | one-word line | hard break in a heading | narrow heading | no dark art | focus lost to a link's place | popup drawn away from where it settles | mostly empty panel | short line wraps in a panel | boxed blurb in a panel | panel past the bottom of the screen | panel cuts off its words | no HTTPS |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|

This is a partial state sweep. Merge every shard before judging the full page or what was fixed.

| ✗ | `dist /docs/avatar-group/` |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  | 1 |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |  |

Corner checks were not run on every visit; set `cornerChecks: true` in ouro-check.json to run them.


This check proves the floor: states, focus, names, contrast, targets and motion work as measured. It can't tell you the screen is good for a person.

Before a person sees it, pass the beauty gate: https://ui.ouroboros.bot/docs/design-craft/#the-beauty-gate

✗ fails; · is waived, or known, in ouro-check.json. Each finding has a captioned close-up in `findings/`, and each page a contact sheet in `sheets/`.

Opted out on purpose: 10, each with its reason in `report.json` (`allowances`).

<details><summary>Every finding</summary>

| | Page | Rule | Element | At | Example |
|---|---|---|---|---|---|
| ✗ | `dist /docs/avatar-group/` | content cut off mid-surface | div.@container.box-content.flex | 390×844 light | on hover of li.relative.flex.snap-start "GitHub (ourostack)": content is clipped at the left into the same surface: use a step between theme surface tokens |

</details>

#### Needs a person

- Whether a person finishes the task without help, and how long it takes them.
- Whether the words on labels and buttons mean to them what they mean to you.
- Whether they trust what the screen tells them, and notice what it hides.
- Whether it works with the device, the assistive technology and the network they actually use.
