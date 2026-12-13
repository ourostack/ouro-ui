ceiling-raise: home initial JavaScript, gzip bytes +200 MessageList adds optional per-key estimateItemHeight with React key unescaping, independent top/bottom overscan hysteresis, guarded scroll-time jump state updates, read-before-mark clearJump, and ancestor-walk topItems (#6098): 300,520 bytes as CI job 151148937756 measured this pull request's tree, 200 over its base's 300,320 and 200 over the base ceiling of 300,320.[^hysteresis]

ceiling-raise: nautilus initial JavaScript, gzip bytes +200 The same MessageList estimateItemHeight and overscan hysteresis change on the nautilus page: 300,520 bytes in the same run, 200 over the base ceiling of 300,320.[^hysteresis]

[^hysteresis]: https://github.com/ourostack/ouro-ui/actions/runs/49135455026/job/151148937756 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/49135455026/job/151148937756) verify:fileLine(registry/ouro/components/ouro/message/message-list.tsx, /estimateItemHeight\?:/)
