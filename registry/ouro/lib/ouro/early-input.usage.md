# earlyInputScript

Generated from the source beside it and installed with it, so the two match.

Builds an inline script that keeps early input until its original control hydrates. Install `lib-early-input` using [Installing](https://ui.ouroboros.bot/docs/installing/#server-rendered-react-presses).

```tsx
import { earlyInputScript } from "@/lib/ouro/early-input";

<html>
  <head>
    <script nonce={nonce} dangerouslySetInnerHTML={{ __html: earlyInputScript() }} />
  </head>
  <body>{children}</body>
</html>
```

- Use nothing instead on a client-only page, where no server-rendered control is waiting for hydration.

Put it in `<head>` before the app's React content, as a classic inline script, not async or a module. If your Content Security Policy requires a nonce, pass that nonce to the script. Render the same script and options on the server and client.

Parameters (* is required):
- options: EarlyInputOptions & { scope?: string; patience?: number; answerWithin?: number } = {}

Returns `string`.

```ts
type EarlyInputMode = "last" | "fifo";
interface EarlyInputOptions {
  /** "fifo" keeps presses in the order a person made them; "last" keeps only the last press. */
  mode?: EarlyInputMode;
  /** Keep text entered before React hydrates. */
  keepText?: boolean;
  /** Keep pointer drags on sliders and swipe rows. */
  keepPoints?: boolean;
  /** Hold a form send while a choice or field in that form is still waiting for React. */
  holdFormSends?: boolean;
  /** Let native checkboxes and radios show their choice immediately, then synchronize it with React. Default false. */
  nativeChoices?: boolean;
}
```
