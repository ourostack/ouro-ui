# Changes in this release

- Fixed: a [Tooltip](registry/ouro/components/ouro/tooltip/tooltip.tsx) that opened at once, on keyboard focus or beside one already shown, now closes at once too, so the next one never draws over it as it fades ([test](registry/ouro/components/ouro/tooltip/tooltip.test.tsx "verify:testExists(registry/ouro/components/ouro/tooltip/tooltip.test.tsx::Tooltip > leaves at once, with no exit, when it opened at once)")).
