# What people do, and whether it worked

An app can say what somebody did, whether it worked and how long it took, in one small report. Your app decides where the report goes.

```tsx
import { onActionReport, reportAction } from "@/lib/ouro/action-reports";

// Once, where the app starts:
onActionReport((report) => myAnalytics.send(report));

// Around the few actions you want to know about:
<Button onClick={() => reportAction("recipe-save", () => saveRecipe(recipe))}>Save</Button>;
```

Add it with the `lib-action-reports` item. A saved recipe then sends this:

```json
{ "action": "recipe-save", "outcome": "worked", "ms": 412 }
```

## The report

| Field | What it holds |
| --- | --- |
| `action` | The name your code gave it. |
| `outcome` | `worked`, `failed` or `cancelled`. |
| `ms` | Whole milliseconds from the press to the result. |
| `experiment`, `version` | Which version the person saw, when your app is trying more than one. Left out otherwise. |

Use the same name for the same action in every copy of your app, such as its web and iPhone versions, so that one question covers them all.

An action, an experiment and a version all follow one rule: lower-case words joined by `-` or `_`, starting with a letter, up to 40 characters, with no three digits together.[^rule] An [Ouro Action](agent-native.md)'s id, such as `add_recipe`, fits as it stands.[^action-id] Anything else is reported as `other`, so versions called `A` and `B` would look the same. Development tells you when that happens.[^names]

## What counts as worked

`reportAction` wraps a function that knows the result:

- **`worked`:** it returned, or its promise resolved.
- **`failed`:** it threw or rejected, or its answer was `false` or had `ok: false`.
- **`cancelled`:** it rejected with an `AbortError`.[^outcome]

To give up on a slow request, use `AbortSignal.timeout()`. That counts as failed, where a plain `abort()` counts as cancelled.

When your answer says no in another way, pass `worked`:

```ts
reportAction("recipe-save", () => save(recipe), { worked: (answer) => answer.saved });
```

When your function returns an [Ouro Action](agent-native.md)'s outcome, its state decides:[^states]

| State | Reported as |
| --- | --- |
| `done` | `worked` |
| `failed`, `refused`, `uncertain` | `failed` |
| `queued`, `needs-human` | No report yet, because the result is still to come.[^states] |
| `planned` | No report, because a dry run tries nothing.[^states] |
| `cancelled`, `declined` | `cancelled`. Outcomes from other Ouro UI kits can say this. |

`failed` means "not known to have worked". An `uncertain` action may have happened, so read the outcome itself before you try again. To report a queued action once it ends, [start it in the press and finish it later](#when-the-result-arrives-somewhere-else). If you pass `worked`, it decides instead.[^states-worked]

A form that hands back what is wrong, as [EditSheet](../EditSheet.md) does, answers with nothing or an empty object when it saved. Count that as worked:

```ts
reportAction("recipe-save", () => save(recipe), { worked: (wrong) => Object.keys(wrong ?? {}).length === 0 });
```

When your function returns a promise, `reportAction` gives you a new one. Handle an error on that one, because handling it only inside your function leaves the new one's error unhandled.[^unhandled]

Call it once the action really starts, after any check that turns a second press away. A dialog closed before its action started has nothing to report.

## When the result arrives somewhere else

A router may give the answer to another part of your page, or open a new page when a save works. Start the report in the press's own handler, before any `await`, and finish it where you learn the result. Only the first finish counts.[^once]

```ts
const finish = startActionReport("recipe-save");
// where the result arrives
finish("worked");
```

Finish with what you know, not with what is missing:

| What happened | Finish with |
| --- | --- |
| The server confirmed it, or opened the page that only a success opens | `worked` |
| The server refused it, sent the person to sign in, or didn't answer | `failed` |
| The person stopped it, and it did stop | `cancelled` |

A save can carry on after the person leaves the page. When it does, finish it with how it really ended, from a place that is still there to hear, such as the router's own action.

Don't wrap a call that redirects by throwing, as a React Router action does, because the throw counts as failed. An action sends its report when it finishes, so one still waiting when the whole page closes goes unreported.[^waiting] Keep that in mind when a failure rate looks low.

## Trying more than one version

Pass the version the person saw. Your app still picks it:

```ts
reportAction("recipe-save", () => save(recipe), { experiment: "save-words", version: "short" });
```

## Privacy

- **Nothing leaves until you plug something in.** Ouro UI has no collector and names no service.[^quiet] Unplug it, with the function `onActionReport` returns, and reports stop at once.[^stop]
- **Names come from your code.** TypeScript refuses an action's name that could hold any string, and text that breaks the rule for names is reported as `other`.[^names] A short word can still pass at run time, so don't build one from what a person typed.
- **Nothing about the person or the screen.** A report has no field for an error's words, an address, an element or an identity.[^shape]
- **You choose what is shared.** An app about something private, such as health, can keep its reports as a count of its own.

This doesn't cover how fast the app opens or whether it freezes. For how soon the page paints after a press, see [`onInteraction`](testing.md). For the moments a person got stuck, see [counts from real use](real-use-counts.md).

## Prior art

- **Borrow:** [Web Vitals](https://github.com/GoogleChrome/web-vitals) hands each measurement to your own function and leaves where it goes to you.[^web-vitals]
- **Borrow:** OpenTelemetry records an experiment as [a flag's key and the variant a person got](https://github.com/open-telemetry/semantic-conventions/blob/main/docs/feature-flags/feature-flags-events.md), which became `experiment` and `version`.

[^rule]: registry/ouro/lib/ouro/action-reports.ts verify:fileLine(registry/ouro/lib/ouro/action-reports.ts, /const NAME = .*1,40.*d.3/)
[^action-id]: test:registry/ouro/lib/ouro/action-reports.test.ts::action reports > takes an Ouro Action's id, or a name with a small number: %s verify:testExists(registry/ouro/lib/ouro/action-reports.test.ts::action reports > takes an Ouro Action's id, or a name with a small number: %s)
[^waiting]: test:registry/ouro/lib/ouro/action-reports.test.ts::action reports > sends nothing for an action that has not finished verify:testExists(registry/ouro/lib/ouro/action-reports.test.ts::action reports > sends nothing for an action that has not finished)
[^web-vitals]: https://github.com/GoogleChrome/web-vitals#send-the-results-to-an-analytics-endpoint verify:urlOk(https://github.com/GoogleChrome/web-vitals#send-the-results-to-an-analytics-endpoint)
[^outcome]: test:registry/ouro/lib/ouro/action-reports.test.ts::action reports > says how an action ended: %s verify:testExists(registry/ouro/lib/ouro/action-reports.test.ts::action reports > says how an action ended: %s)
[^states]: test:registry/ouro/lib/ouro/action-reports.test.ts::action reports > reads an Ouro Action's outcome by its state: %s; https://github.com/ourostack/ouro-ui-core/blob/802221be98cf3cadffc8166b032913254157e2e6/standard/hx/action-reports.md verify:testExists(registry/ouro/lib/ouro/action-reports.test.ts::action reports > reads an Ouro Action's outcome by its state: %s)
[^states-worked]: test:registry/ouro/lib/ouro/action-reports.test.ts::action reports > lets the app's worked decide for an Ouro Action's outcome too verify:testExists(registry/ouro/lib/ouro/action-reports.test.ts::action reports > lets the app's worked decide for an Ouro Action's outcome too)
[^once]: test:registry/ouro/lib/ouro/action-reports.test.ts::action reports > counts only the first finish verify:testExists(registry/ouro/lib/ouro/action-reports.test.ts::action reports > counts only the first finish)
[^quiet]: test:registry/ouro/lib/ouro/action-reports.test.ts::action reports > nothing leaves an app that plugged nothing in verify:testExists(registry/ouro/lib/ouro/action-reports.test.ts::action reports > nothing leaves an app that plugged nothing in)
[^unhandled]: test:registry/ouro/lib/ouro/action-reports.test.ts::action reports > leaves a rejection nobody handles for the page's error reporting, once verify:testExists(registry/ouro/lib/ouro/action-reports.test.ts::action reports > leaves a rejection nobody handles for the page's error reporting, once)
[^stop]: test:registry/ouro/lib/ouro/action-reports.test.ts::action reports > stops at once when unplugged, even for an action already under way verify:testExists(registry/ouro/lib/ouro/action-reports.test.ts::action reports > stops at once when unplugged, even for an action already under way)
[^names]: test:registry/ouro/lib/ouro/action-reports.test.ts::action reports > refuses a name that is any string, so typed text is a type error verify:testExists(registry/ouro/lib/ouro/action-reports.test.ts::action reports > refuses a name that is any string, so typed text is a type error) verify:testExists(registry/ouro/lib/ouro/action-reports.test.ts::action reports > never passes on text that looks typed: %s)
[^shape]: test:registry/ouro/lib/ouro/action-reports.test.ts::action reports > reports what was done, whether it worked and how long it took, and nothing else verify:testExists(registry/ouro/lib/ouro/action-reports.test.ts::action reports > reports what was done, whether it worked and how long it took, and nothing else)
