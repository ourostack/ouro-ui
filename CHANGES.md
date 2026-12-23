# Changes in this release

- Fixed: Ouro check judges a panel it opened [once the panel has finished moving](scripts/check/check-pages.test.mts "verify:testExists(scripts/check/check-pages.test.mts::judges a panel once it has finished sliding in, however long that takes)"), so a sheet still sliding in on a busy machine is no `panel-off-screen` finding.
