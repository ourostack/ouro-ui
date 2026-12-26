# Changes in this release

- The Ouro AX guide's call example lets an agent [turn captions on for the person](registry/ouro/ax/xray.test.mts "verify:testExists(registry/ouro/ax/xray.test.mts::the call tool turns captions on when an agent asks, and says who sees them)"), with `call show-captions`. It used to mark captions person-only, though only the person sees them. If you copied that line, give your captions action `agent: true` and a twin under `actions`, and take its words out of `refuseAs` and the CLI's `personOnly`.
