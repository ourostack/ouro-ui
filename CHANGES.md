# Changes in this release

- Changed: a finding an Ouro Current update records in `ouro-check.json`'s `known` [now passes at every screen width](scripts/check/check.test.mts "verify:testExists(scripts/check/check.test.mts::Ouro check > a finding recorded at one width is known at every other width, and still says the size it is drawn at)"): one that says how large or how far apart things are drawn is recorded by its picture's file or its element, not by one width's numbers; `report.json` gives a finding's name as `knownAs`, and entries recorded before still pass.
