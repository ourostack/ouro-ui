# Changes in this release

- Fixed: a `Tooltip` that is open [closes when its content becomes empty](registry/ouro/components/ouro/tooltip/tooltip.test.tsx "verify:testExists(registry/ouro/components/ouro/tooltip/tooltip.test.tsx::Tooltip > closes an open tooltip when its content becomes empty, so no blank popup shows)"), so a trigger that stays mounted shows no blank popup.
