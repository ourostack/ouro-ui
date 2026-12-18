ceiling-raise: dashboard-page JavaScript +187 [Icon visibility is read only for changes that can reach a live icon](registry/ouro/lib/ouro/visible-animation.test.ts "verify:testExists(registry/ouro/lib/ouro/visible-animation.test.ts::visibleAnimation > ignores transitions unrelated to an icon's visibility)"), as CI measured it over the ceiling of 96,013 in merge queue job 154794998644.[^scope]
ceiling-raise: list-detail-page JavaScript +181 The same icon-visibility scoping, on the list-detail page, which loads the same module, as size job 154818960597 measured it.[^scope]
ceiling-raise: settings-page JavaScript +186 The same icon-visibility scoping, on the settings page, which loads the same module, as size job 154824731750 measured it.[^scope]

[^scope]: https://github.com/ourostack/ouro-ui/pull/6407 verify:fileLine(registry/ouro/lib/ouro/visible-animation.ts, /const affectsLiveIcon/)
