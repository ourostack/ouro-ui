# Changes in this release

- New: Ouro check's repository rules [find an app whose Ouro Feel tests never call `look()`](scripts/check/check-repository.test.mts "verify:testExists(scripts/check/check-repository.test.mts::Ouro check's repository rules > an app whose Ouro Feel tests never call look() is found with the tests named, and one call in any of them passes)"), as `no-feel-look`. Such an app misses the checks of that kind Ouro Feel adds later. To pass, call `feel.expect(feel.look())` on each main screen.
