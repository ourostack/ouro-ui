# Changes in this release

- Fixed: [Skeleton defers discovery while its wave is still invisible, retaining pre-paint joins for imminent breaths](registry/ouro/components/ouro/skeleton/skeleton.tsx "verify:testExists(registry/ouro/components/ouro/skeleton/skeleton.test.tsx::Skeleton > defers still-wave discovery past paint, keeps only live rows, and corrects imminent breaths before paint)").
- Fixed: [Skeleton anchors each Bar's clock to the shared document timeline](registry/ouro/components/ouro/skeleton/skeleton.test.tsx "verify:fileLine(registry/ouro/components/ouro/skeleton/skeleton.test.tsx, /first painted animation frame/)"), avoiding a phase jump after a held mount while its pending play resolves.
