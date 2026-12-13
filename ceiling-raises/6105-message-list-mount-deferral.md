ceiling-raise: home initial JavaScript, gzip bytes +116 MessageList tracks mount state via ref, short-circuits createRowLayer when the layer module is already loaded, seeds wheelTop from taken, and defers mount open(true) endMark and keepWhole rounding writes past windowSync geometry reads (#6105): 300,430 bytes as CI job 151121250150 measured this pull request's tree, 116 over its base's 300,314 and 116 over the base ceiling of 300,314.[^mountdefer]

ceiling-raise: nautilus initial JavaScript, gzip bytes +116 The same MessageList mount deferral change on the nautilus page: 300,430 bytes in the same run, 116 over the base ceiling of 300,314.[^mountdefer]

[^mountdefer]: https://github.com/ourostack/ouro-ui/actions/runs/49126998450/job/151121250150 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/49126998450/job/151121250150) verify:fileLine(registry/ouro/components/ouro/message/message-list.tsx, /const pendingWholeRef = /)
