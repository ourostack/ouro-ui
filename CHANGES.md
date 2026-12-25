# Changes in this release

- Fixed: Collapsible's shipped tests [check that a panel closes immediately without a transition](registry/ouro/components/ouro/collapsible/collapsible.test.tsx "verify:testExists(registry/ouro/components/ouro/collapsible/collapsible.test.tsx::Collapsible > hides the panel and drops aria-controls immediately when there is no closing transition)") even when an app runs the motion test separately.
