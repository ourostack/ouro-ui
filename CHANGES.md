# Changes in this release

- Changed: [ShowMore](registry/ouro/components/ouro/collapsible/show-more.tsx "verify:testExists(registry/ouro/components/ouro/collapsible/show-more.test.tsx::ShowMore as a row mounts again > leaves an unkeyed height fold unmeasured inside a pending region, and measures it once a key arrives)"), a height fold without a `measureKey` inside an element marked `data-ouro-fold-pending` is not measured, so a host that measures its folds itself avoids a ResizeObserver and a measuring frame.
