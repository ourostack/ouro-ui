# Changes in this release

- [AgentChangeTarget](registry/ouro/components/ouro/agent-change/agent-change.test.tsx "verify:testExists(registry/ouro/components/ouro/agent-change/agent-change.test.tsx::AgentChange > holds the old value long enough to read, then fades a highlight over the row)") marks the row with `data-ouro-replay-pending` while it shows the previous value.
- Fixed: Avatar draws its presence glyphs and agent marks once and reuses them, so a mounted or updated Avatar allocates no glyph component or SVG tree of its own ([test](registry/ouro/components/ouro/avatar/avatar.test.tsx "verify:testExists(registry/ouro/components/ouro/avatar/avatar.test.tsx::Avatar presence glyphs > draws a state's glyph once and hands the same element to every avatar showing it)")).
