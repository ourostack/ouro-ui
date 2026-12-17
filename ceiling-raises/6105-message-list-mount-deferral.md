ceiling-raise: home initial JavaScript, gzip bytes +116 MessageList tracks mount state via ref, short-circuits createRowLayer when the layer module is already loaded, seeds wheelTop from taken, and defers mount open(true) endMark and keepWhole rounding writes past windowSync geometry reads (#6105): 300,737 bytes as CI job 151226451410 measured this pull request's tree, 119 over its base's 300,618 and 116 over the base ceiling of 300,621.[^mountdefer]

ceiling-raise: nautilus initial JavaScript, gzip bytes +116 The same MessageList mount deferral change on the nautilus page: 300,737 bytes in the same run, 116 over the base ceiling of 300,621.[^mountdefer]

[^mountdefer]: https://github.com/ourostack/ouro-ui/actions/runs/49159194618/job/151226451410 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/49159194618/job/151226451410) verify:fileLine(registry/ouro/components/ouro/message/message-list.tsx, /const pendingWholeRef = /)
