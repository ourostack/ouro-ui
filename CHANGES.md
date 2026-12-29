# Changes in this release

- Fixed: Ouro check's log [says why it failed](scripts/check/check-command.test.mts "verify:testExists(scripts/check/check-command.test.mts::Ouro check's command > prints a line for each finding under its size, on one line each, ten to a size and then how many more)"): under each size, one line for each finding with its rule, element and what's wrong (`✗` gated, `·` waived, known or only reported; ten to a size, then how many more), and the last line names `ouro-check/summary.md` as well as `report.json`.
