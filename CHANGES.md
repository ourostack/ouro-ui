# Changes in this release

- Fixed: the shared workflow `feel-pages.yml` waits out the hourly GitHub limit its model sign-in counts against, where it gave up within a minute, and a rerun finds its own report. `feel/critic/pages.mts` takes `--wait` ([test](scripts/feel-pages-workflow.test.mjs "verify:testExists(scripts/feel-pages-workflow.test.mjs::pages against each other: the reading waits out an hourly limit within its time, and a rerun saves its report under its own name)")).
