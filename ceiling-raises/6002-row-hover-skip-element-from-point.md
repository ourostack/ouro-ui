ceiling-raise: home initial JavaScript, gzip bytes +7 `listenOn` checks keyboard focus before hit-testing and guards `doc.elementFromPoint` behind `root.matches(":hover")` so freshly mounted lists skip forced synchronous layout when the pointer is outside the list (#6002): 298,531 bytes as CI job 150635293893 measured this pull request's tree, 7 over the base ceiling of 298,524 (298,172 + 352).[^hover]

ceiling-raise: nautilus initial JavaScript, gzip bytes +7 The same `root.matches(":hover")` mount guard on the nautilus page: 298,531 bytes in the same run, 7 over the base ceiling of 298,524.[^hover]

[^hover]: registry/ouro/lib/ouro/row-hover.ts verify:fileLine(registry/ouro/lib/ouro/row-hover.ts, /else if \(pointerAt !== null && root\.matches\(":hover"\)\)/)
