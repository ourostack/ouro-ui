# Changes in this release

- Changed: [Ouro check writes `unjudged` in `report.json` and `summary.md` when its runner was too slow to judge a page, and says any finding beside it](scripts/check/check-command.test.mts "verify:testExists(scripts/check/check-command.test.mts::Ouro check's command > a runner too starved to judge a page makes the command fail with exit 1 and say it is unjudged)"). Merging the shares of such a run now fails too, instead of dropping it.
