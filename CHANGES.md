# Changes in this release

- New: the Ouro check action checks an app that is served rather than built to a folder: with [`crawl`](.github/actions/check/action.yml "verify:testExists(scripts/workflows.test.mjs::the check action finds a served app's pages, and keeps an issue in place of failing on findings)") it finds the pages from one address inside the job, and with `issue` a scheduled run keeps one issue in place of failing.
