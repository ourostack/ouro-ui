ceiling-raise: dashboard-page JavaScript +102 The bytes let a Node process exit after the hook's task-end channel, fall back to a timer where MessageChannel is missing, and drop the lists when the page's visibility changes; CI measured 95,778 over a ceiling of 95,676.[^mq]
ceiling-raise: list-detail-page JavaScript +111 The same; CI measured 95,114 over a ceiling of 95,003.[^mq]
ceiling-raise: settings-page JavaScript +96 The same; CI measured 114,952 over a ceiling of 114,856.[^mq]

[^mq]: registry/ouro/lib/ouro/use-media-query.ts verify:fileLine(registry/ouro/lib/ouro/use-media-query.ts, /document\.addEventListener\("visibilitychange", dropLists/) verify:testExists(registry/ouro/lib/ouro/use-media-query.test.tsx::useMediaQuery > in a fresh module, as a process that has not made a list yet > asks again after the page's visibility changes within a task, and listens for it passively, once)
