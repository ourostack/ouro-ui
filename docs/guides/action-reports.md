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

Use the same name for the same action in every copy of your app, such as its web and iPhone versions, so that one question covers them all. A name is lower-case words joined by `-` or `_`, up to 40 characters with no run of three digits, so most [Ouro Action](agent-native.md) ids work as they stand.

## When the result arrives somewhere else

`reportAction` wraps a function that knows the result. It counts a thrown error, a rejected promise, `false` and an answer with `ok: false` as failed, and a stopped request as cancelled.[^outcome] When your answer says it another way, such as the errors an `EditSheet` shows, pass `worked`:

```tsx
<EditSheet onSubmit={(data) => reportAction("recipe-save", () => save(data), { worked: (errors) => !errors })} … />
```

Call it once the action really starts, after any check that turns a second press away. A dialog closed before its action started has nothing to report.

When the answer reaches another part of your code, start the report in the press's own handler, before any `await`, and finish it there. Only the first finish counts.[^once]

```ts
const finish = startActionReport("recipe-save");
// where the answer arrives
finish(answer.errors ? "failed" : "worked");
```

When success opens another page, finish with `worked` as you leave this one. An action still waiting when the page closes sends no report, so keep that in mind when a failure rate looks low.

## Trying two versions

Pass the version the person saw. Your app still picks it:

```ts
reportAction("recipe-save", () => save(recipe), { experiment: "save-words", version: "short" });
```

## Privacy

- **Nothing leaves until you plug something in.** Ouro UI has no collector and names no service.[^quiet] Unplug it, with the function `onActionReport` returns, and reports stop at once.[^stop]
- **Names come from your code.** TypeScript refuses an action's name that could hold any string, and an action, experiment or version that doesn't look like a code name is reported as `other`.[^names] A short word can still pass at run time, so never build one from what a person typed.
- **Nothing about the person or the screen.** A report has no field for an error's words, an address, an element or an identity.[^shape]
- **You choose what is shared.** An app about something private, such as health, can keep its reports as a count of its own and pass none on.

This doesn't cover how fast the app opens or whether it freezes. For how soon the page paints after a press, see [`onInteraction`](testing.md). For the moments a person got stuck, see [counts from real use](real-use-counts.md).

## Prior art

- **Borrow:** [Web Vitals](https://github.com/GoogleChrome/web-vitals) hands each measurement to your own function and leaves where it goes to you.
- **Borrow:** OpenTelemetry records an experiment as [a flag's key and the variant a person got](https://github.com/open-telemetry/semantic-conventions/blob/main/docs/feature-flags/feature-flags-events.md), which became `experiment` and `version`.
- **Ignore:** [Datadog](https://docs.datadoghq.com/real_user_monitoring/browser/tracking_user_actions/) can name an action from the text on the button that was pressed. That puts what is on screen in the report.

[^outcome]: test:registry/ouro/lib/ouro/action-reports.test.ts::action reports > says how an action ended: %s verify:testExists(registry/ouro/lib/ouro/action-reports.test.ts::action reports > says how an action ended: %s)
[^once]: test:registry/ouro/lib/ouro/action-reports.test.ts::action reports > counts only the first finish verify:testExists(registry/ouro/lib/ouro/action-reports.test.ts::action reports > counts only the first finish)
[^quiet]: test:registry/ouro/lib/ouro/action-reports.test.ts::action reports > nothing leaves an app that plugged nothing in verify:testExists(registry/ouro/lib/ouro/action-reports.test.ts::action reports > nothing leaves an app that plugged nothing in)
[^stop]: test:registry/ouro/lib/ouro/action-reports.test.ts::action reports > stops at once when unplugged, even for an action already under way verify:testExists(registry/ouro/lib/ouro/action-reports.test.ts::action reports > stops at once when unplugged, even for an action already under way)
[^names]: test:registry/ouro/lib/ouro/action-reports.test.ts::action reports > refuses a name that is any string, so typed text is a type error verify:testExists(registry/ouro/lib/ouro/action-reports.test.ts::action reports > refuses a name that is any string, so typed text is a type error) verify:testExists(registry/ouro/lib/ouro/action-reports.test.ts::action reports > never passes on text that looks typed: %s)
[^shape]: test:registry/ouro/lib/ouro/action-reports.test.ts::action reports > reports what was done, whether it worked and how long it took, and nothing else verify:testExists(registry/ouro/lib/ouro/action-reports.test.ts::action reports > reports what was done, whether it worked and how long it took, and nothing else)
