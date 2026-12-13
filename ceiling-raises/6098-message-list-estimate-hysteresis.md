ceiling-raise: home initial JavaScript, gzip bytes +209 MessageList adds optional per-key estimateItemHeight with React key unescaping, independent top/bottom overscan hysteresis, guarded scroll-time jump state updates, read-before-mark clearJump, and ancestor-walk topItems (#6098): 300,523 bytes as CI job 151127728571 measured this pull request's tree, 209 over its base's 300,314 and 209 over the base ceiling of 300,314.[^hysteresis]

ceiling-raise: nautilus initial JavaScript, gzip bytes +209 The same MessageList estimateItemHeight and overscan hysteresis change on the nautilus page: 300,523 bytes in the same run, 209 over the base ceiling of 300,314.[^hysteresis]

[^hysteresis]: https://github.com/ourostack/ouro-ui/actions/runs/49128640700/job/151127728571 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/49128640700/job/151127728571) verify:fileLine(registry/ouro/components/ouro/message/message-list.tsx, /estimateItemHeight\?:/)
