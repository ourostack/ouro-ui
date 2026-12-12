# Changes in this release

- Fixed: a Menu opened at a point keeps one anchor while the point holds, and useOptimisticAction keeps one value until a change or the base moves, so a parent that stores the value is not set again on each render ([test](registry/ouro/lib/ouro/use-optimistic-action.test.tsx "verify:testExists(registry/ouro/lib/ouro/use-optimistic-action.test.tsx::useOptimisticAction > keeps one value identity across renders until a change or the base moves)")).
