# Changes in this release

- Fixed: [Ouro check keys a known `heavy-image` or `uneven-padding` finding without the measures the window's width moves](scripts/check/check-rules.test.mts "verify:testExists(scripts/check/check-rules.test.mts::Ouro check's known findings > keys one picture, or one stretched chip, the same at every width)"), so one picture recorded in `ouro-check.json`'s `known` passes at every width, and entries recorded with the drawn size still match.
