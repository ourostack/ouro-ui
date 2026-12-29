# measureInteraction

Generated from the source beside it and installed with it, so the two match.

Runs `fn` in an event handler and names the interaction it belongs to, so the reports `onInteraction` sends carry `name`. The report measures from the input to the next paint: the Event Timing entry for this event, or, where none has arrived by the second animation frame after it (in a browser without Event Timing, or for an event quicker than 16 ms), the time from the event to that frame. Each labelled interaction is reported once, its other events included.

```tsx
import { measureInteraction } from "@/lib/ouro/measure-interaction";

<Button onClick={() => measureInteraction("open filters", () => setOpen(true))}>Filters</Button>
```

- Use `onInteraction` instead to measure every interaction without naming it.

Parameters (* is required):
- name*: string
- fn*: () => T

Returns `T`.

# onInteraction

Sends the page's interactions to `sink`, measured from the input to the next paint, so an app can hold them to a budget. It reads the browser's Event Timing (a `PerformanceObserver` of `event` entries, grouped by `interactionId`), and reports an interaction once it ends: at its `click` or `keyup`, or, for one with neither, when the next one starts. An interaction is named by its longest event's type unless `measureInteraction` labelled it. In a browser without Event Timing, only labelled interactions are reported. Returns the function that stops sending to `sink`.

```tsx
import { onInteraction } from "@/lib/ouro/measure-interaction";

const stop = onInteraction(({ name, durationMs }) => {
  if (durationMs > 100) analytics.track("slow interaction", { name, durationMs });
});
```

- Use `measureInteraction` instead when you want a name for one interaction, or a measurement in a browser without Event Timing.

It costs nothing at idle: no timer and no listener, only the observer, which it starts with the first sink and disconnects after the last one stops. Event Timing reports an event that took 16 ms or longer, so a quicker unlabelled interaction is not reported.

Parameters (* is required):
- sink*: InteractionSink

Returns `() => void`.

```ts
interface InteractionReport {
  name: string;
  durationMs: number;
  target: Element | null;
}
type InteractionSink = (report: InteractionReport) => void;
```
