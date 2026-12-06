# Changes in this release

- New: ContextMeter, how much of the model's context window an agent's conversation takes, in the actions row of a `Composer`: [a quiet ring below 80%, the warning tone and its percentage from 80% and the destructive tone from 95%](registry/ouro/components/ouro/context-meter/context-meter.test.tsx "verify:testExists(registry/ouro/components/ouro/context-meter/context-meter.test.tsx::ContextMeter > at %i of 200K tokens it is %s, showing %s, by the percentage it shows)"), with its tokens, an optional breakdown and an `estimated` mark in details a press opens.
