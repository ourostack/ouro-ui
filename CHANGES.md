# Changes in this release

- Tooltip: [a tooltip still fading out closes at once as a neighbour opens](registry/ouro/components/ouro/tooltip/tooltip.test.tsx "verify:testExists(registry/ouro/components/ouro/tooltip/tooltip.test.tsx::Tooltip delay group > closes one still fading out as a neighbour opens, so no two are painted at once, in %s)"), so moving across a row of tooltips never paints two together.
