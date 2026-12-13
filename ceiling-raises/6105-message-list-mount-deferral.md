ceiling-raise: home initial JavaScript, gzip bytes +105 MessageList tracks mount state via ref, short-circuits createRowLayer when the layer module is already loaded, seeds wheelTop from taken, and defers mount open(true) endMark and keepWhole rounding writes past windowSync geometry reads (#6105): 300,425 bytes as CI job 151143503638 measured this pull request's tree, 105 over its base's 300,320 and 105 over the base ceiling of 300,320.[^mountdefer]

ceiling-raise: nautilus initial JavaScript, gzip bytes +105 The same MessageList mount deferral change on the nautilus page: 300,425 bytes in the same run, 105 over the base ceiling of 300,320.[^mountdefer]

[^mountdefer]: https://github.com/ourostack/ouro-ui/actions/runs/49133794045/job/151143503638 verify:urlOk(https://github.com/ourostack/ouro-ui/actions/runs/49133794045/job/151143503638) verify:fileLine(registry/ouro/components/ouro/message/message-list.tsx, /const pendingWholeRef = /)
